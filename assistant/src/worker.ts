import { DurableObject } from 'cloudflare:workers';
import { answerTurn, directReply, fixedReply, requestSchema, type Model, type TurnReply } from './agent.ts';
import { site } from './catalog.ts';

interface Env {
  AI: Ai;
  VISITOR_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
  TURN_LIMIT: DurableObjectNamespace<DailyTurnLimit>;
  ALLOWED_ORIGIN?: string;
  ASSISTANT_DISABLED?: string;
  PROFILE_BIRTH_DATE?: string;
}

const dailyLimit = 30;
const bodyLimit = 4096;
const assistantModel = '@cf/google/gemma-4-26b-a4b-it';
const guardModel = '@cf/meta/llama-guard-3-8b';

export class DailyTurnLimit extends DurableObject<Env> {
  async reserve(): Promise<boolean> {
    const sql = this.ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS budget (id INTEGER PRIMARY KEY, day TEXT NOT NULL, used INTEGER NOT NULL)');
    const day = new Date().toISOString().slice(0, 10);
    return sql.exec(
      'INSERT INTO budget VALUES (1, ?, 1) ON CONFLICT(id) DO UPDATE SET day = excluded.day, ' +
      'used = CASE WHEN budget.day = excluded.day THEN budget.used + 1 ELSE 1 END ' +
      'WHERE budget.day <> excluded.day OR budget.used < ? RETURNING used',
      day, dailyLimit,
    ).toArray().length === 1;
  }
}

function responseText(result: unknown): string {
  if (!result || typeof result !== 'object') return '';
  const output = result as { response?: unknown; choices?: Array<{ message?: { content?: unknown } }> };
  const value = output.choices?.[0]?.message?.content ?? output.response;
  return typeof value === 'string' ? value : '';
}

function cloudModel(ai: Ai, deadline: number): Model {
  async function withinDeadline<T>(stage: string, run: () => Promise<T>): Promise<T> {
    const started = Date.now();
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('inference deadline');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        run(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('inference deadline')), remaining);
        }),
      ]);
    } catch (error) {
      console.warn('portfolio_inference_failed', { stage, ms: Date.now() - started });
      throw error;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  return {
    async json(instructions, data, { name, schema, maxTokens }) {
      const result = await withinDeadline(name, () => ai.run(assistantModel, {
        messages: [{ role: 'system', content: instructions }, { role: 'user', content: JSON.stringify(data) }],
        response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
        chat_template_kwargs: { enable_thinking: false },
        temperature: 0.1,
        max_completion_tokens: maxTokens,
        store: false,
        stream: false,
      }));
      if (result && typeof result === 'object' && 'response' in result &&
          result.response && typeof result.response === 'object') return result.response;
      const raw = responseText(result).trim();
      if (!raw || raw.length > 10_000) throw new Error('invalid model response');
      return JSON.parse(raw);
    },
    async safe(messages) {
      const result = await withinDeadline('moderation', () => ai.run(guardModel, { messages, max_tokens: 32, temperature: 0 }));
      return responseText(result).trim().toLowerCase() === 'safe';
    },
  };
}

async function readJson(request: Request) {
  if (!request.body) throw new Error('missing body');
  const reader = request.body.getReader();
  const buffer = new Uint8Array(bodyLimit);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > bodyLimit) {
        await reader.cancel();
        throw new Error('body too large');
      }
      buffer.set(value, length);
      length += value.byteLength;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)));
  } finally {
    reader.releaseLock();
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    if (new URL(request.url).pathname !== '/api/assistant') return new Response(null, { status: 404 });
    const origin = request.headers.get('Origin');
    if (!origin || origin !== (env.ALLOWED_ORIGIN || site.origin)) return new Response(null, { status: 403 });
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...headers, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' },
      });
    }
    const reply = (body: TurnReply, status = 200) => Response.json(body, { status, headers });
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST, OPTIONS' } });
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) {
      return reply(fixedReply('unavailable'), 415);
    }
    const started = Date.now();
    try {
      const ip = request.headers.get('CF-Connecting-IP') || 'local';
      if (!(await env.VISITOR_LIMIT.limit({ key: ip })).success) return reply(fixedReply('limited'), 429);
      const input = requestSchema.safeParse(await readJson(request).catch(() => undefined));
      if (!input.success) return reply(fixedReply('unavailable'), 400);
      if (input.data.version !== site.version) return reply(fixedReply('stale'), 409);
      const direct = directReply(input.data.message, env.PROFILE_BIRTH_DATE);
      if (direct) return reply(direct);
      if (env.ASSISTANT_DISABLED === 'true') return reply(fixedReply('unavailable'), 503);
      if (!await env.TURN_LIMIT.getByName('portfolio-daily-turns').reserve()) return reply(fixedReply('limited'), 429);

      const result = await answerTurn(input.data, cloudModel(env.AI, started + 20_000));
      console.info('portfolio_assistant', { result: result.status, ms: Date.now() - started });
      return reply(result);
    } catch {
      console.warn('portfolio_assistant', { result: 'unavailable', ms: Date.now() - started });
      return reply(fixedReply('unavailable'), 503);
    }
  },
} satisfies ExportedHandler<Env>;
