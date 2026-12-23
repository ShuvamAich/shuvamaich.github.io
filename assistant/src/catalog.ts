import MiniSearch from 'minisearch';
import { z } from 'zod';
import content from '../generated/corpus.json';
import { matchesEmployer } from './profile.mjs';

const query = z.string().trim().max(160);
const recordId = z.string().regex(/^project:[a-z0-9-]+$/).max(80);
export const openProjectCall = z.strictObject({ name: z.literal('open_project_page'), id: recordId });
export const toolCall = z.discriminatedUnion('name', [
  z.strictObject({ name: z.literal('search_projects'), query }),
  z.strictObject({ name: z.literal('get_project_details'), id: recordId, focus: query.optional() }),
  z.strictObject({ name: z.literal('get_profile') }),
  z.strictObject({ name: z.literal('get_skills'), query: query.optional() }),
  z.strictObject({ name: z.literal('get_experience'), company: query.optional(), focus: query.optional() }),
  z.strictObject({ name: z.literal('get_education') }),
  z.strictObject({ name: z.literal('search_certificates'), query: query.optional() }),
  openProjectCall,
]);
export type ToolCall = z.infer<typeof toolCall>;

type Record = (typeof content.records)[number];
export type Evidence = (typeof content.evidence)[number];
export type Link = { id: string; title: string; path: string };
const records = new Map(content.records.map(record => [record.id, record]));
const passages = new Map(content.evidence.map(entry => [entry.id, entry]));
let index: MiniSearch | undefined;

const stopWords = new Set([
  'a', 'about', 'and', 'any', 'are', 'can', 'did', 'do', 'does', 'for', 'have', 'he',
  'his', 'how', 'i', 'in', 'is', 'me', 'of', 'on', 'project', 'projects', 'shuvam',
  'show', 'tell', 'that', 'the', 'to', 'use', 'uses', 'was', 'what', 'which', 'with',
]);
function words(value: string) {
  const normal = value.toLowerCase().replace(/text[- ]to[- ]speech|\btts\b/g, 'tts text speech')
    .replace(/\bend[- ]to[- ]end\b/g, 'e2e end to end').replace(/cypress\.io/g, 'cypress');
  return (normal.match(/[\p{L}\p{N}]+/gu) || []).filter(word => !stopWords.has(word));
}

function findRecords(kind: string, value: string) {
  if (!value.trim()) return content.records.filter(record => record.kind === kind).slice(0, 4);
  const terms = [...new Set(words(value))];
  if (!terms.length) return [];
  index ??= MiniSearch.loadJSON(content.index, { fields: ['title', 'labels', 'summary', 'body'] });
  return index.search(terms.join(' '), {
    boost: { title: 5, labels: 4, summary: 2, body: 1 },
    fuzzy: term => term.length >= 5 ? 0.2 : false,
    prefix: term => term.length >= 4,
  }).flatMap(result => {
    const record = records.get(String(result.id));
    return record?.kind === kind ? [record] : [];
  }).slice(0, 4);
}

export function projectLink(id: string): Link | undefined {
  const record = records.get(id);
  if (record?.kind === 'project') return { id, title: record.title, path: record.path };
}

export function contextFor(page: string | null, recent: string[]) {
  const current = page ? content.records.find(record => record.path === page) : undefined;
  return {
    current: current ? { id: current.id, title: current.title } : null,
    recent: [...new Set(recent)].flatMap(id => {
      const link = projectLink(id);
      return link ? [{ id, title: link.title }] : [];
    }),
  };
}

export const scopeCatalog = content.records.filter(({ id }) => !id.startsWith('certificate:linkedin-'))
  .map(({ id, title }) => ({ id, title }));
export const site = { origin: content.origin, version: content.version };
export const profile = content.profile;

function pickEvidence(ids: string[]) {
  return ids.flatMap(id => {
    const evidence = passages.get(id);
    return evidence ? [evidence] : [];
  });
}

function scoreMatch(text: string, terms: Set<string>) {
  const tokens = new Set(words(text));
  return [...terms].filter(term => tokens.has(term)).length;
}

function details(record: Record, focus: string) {
  const [summary, ...sections] = pickEvidence(record.evidenceIds);
  const terms = new Set(words(focus));
  const ranked = sections.map(section => ({ section, score: scoreMatch(section.text, terms) }))
    .sort((a, b) => b.score - a.score);
  return [summary, ...ranked.slice(0, 3).map(result => result.section)].filter(Boolean);
}

export function lookup(call: Exclude<ToolCall, { name: 'open_project_page' }>): Evidence[] {
  switch (call.name) {
    case 'search_projects':
      return pickEvidence(findRecords('project', call.query).map(record => record.id));
    case 'get_project_details': {
      const record = records.get(call.id);
      return record ? details(record, call.focus || '') : [];
    }
    case 'get_profile':
      return pickEvidence([profile.source.id, profile.contact.source.id]);
    case 'get_skills': {
      const terms = words(call.query || '');
      return content.resume.skills.flatMap(({ id, keywords }) => {
        const matched = terms.length ? keywords.filter(keyword => {
          const tokens = words(keyword);
          return terms.some(term => tokens.some(token => token === term || token.startsWith(term)));
        }) : keywords;
        const entry = passages.get(id);
        return entry && matched.length ? [{ ...entry, text: matched.join(', ') }] : [];
      });
    }
    case 'get_experience': {
      const company = call.company;
      const terms = new Set(words(call.focus || ''));
      const employers = content.resume.experience.filter(entry =>
        !company || matchesEmployer(entry.title, company) || entry.title.toLowerCase().includes(company.toLowerCase())
      ).map(({ id }) => pickEvidence(company || terms.size ? [id, id + ':cv', id + ':linkedin'] : [id, id + ':cv']));
      if (company || !terms.size) return employers.flat();
      return employers.map(entries => ({ entries, score: scoreMatch(entries.map(entry => entry.text).join(' '), terms) }))
        .filter(result => result.score > 0).sort((a, b) => b.score - a.score)
        .slice(0, 3).flatMap(result => result.entries);
    }
    case 'get_education':
      return pickEvidence(content.resume.education.map(entry => entry.id));
    case 'search_certificates':
      return pickEvidence(findRecords('certificate', call.query || '').map(record => record.id));
  }
}
