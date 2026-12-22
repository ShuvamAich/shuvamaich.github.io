import { profileReplyFor } from './profile.js';

const panel = document.querySelector('#assistant-panel');
const launcher = document.querySelector('#assistant-launcher');
const form = document.querySelector('#assistant-form');
const question = document.querySelector('#assistant-question');
const messages = document.querySelector('#assistant-messages');
const status = document.querySelector('#assistant-status');
const privacy = document.querySelector('#assistant-privacy');
const storageKey = 'portfolio-assistant-context';
const expiry = 30 * 60 * 1000;
const maxMessages = 20;
let request;
let catalog;
let recent = [];
let contextUpdated = 0;

function loadContext() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    if (saved?.version === catalog.version && Number.isFinite(saved.updated) &&
        Date.now() - saved.updated < expiry && Array.isArray(saved.recent)) {
      contextUpdated = saved.updated;
      recent = saved.recent.filter(id => catalog.records.some(item => item.kind === 'project' && item.id === id)).slice(0, 4);
    }
  } catch {
    recent = [];
  }
}

function remember(projects) {
  const ids = projects.filter(project => catalog.records.some(item =>
    item.kind === 'project' && item.id === project?.id && item.path === project.path
  )).map(project => project.id);
  recent = [...new Set([...ids, ...recent])].slice(0, 4);
  contextUpdated = Date.now();
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ version: catalog.version, updated: contextUpdated, recent }));
  } catch {
    // Keep the context in memory when tab storage is unavailable.
  }
}

function safePath(path, projectOnly = false) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return null;
  if (projectOnly ? !catalog.records.some(record => record.kind === 'project' && record.path === path) :
    !catalog.paths.includes(path) && !catalog.records.some(record => record.path === path)) return null;
  const url = new URL(path, location.origin);
  return url.origin === location.origin ? url.pathname + url.hash : null;
}

function linkFor(item, projectOnly = false) {
  const path = safePath(item?.path, projectOnly);
  if (!path || typeof item.title !== 'string') return null;
  const link = document.createElement('a');
  link.href = path;
  link.textContent = item.title;
  return link;
}

function line(speaker) {
  const entry = document.createElement('div');
  entry.className = 'assistant-line';
  entry.dataset.speaker = speaker;
  entry.setAttribute('aria-label', speaker === 'visitor' ? 'You' : 'Portfolio assistant');
  messages.append(entry);
  while (messages.children.length > maxMessages) messages.firstElementChild.remove();
  return entry;
}

function paragraph(parent, value) {
  if (typeof value !== 'string' || !value) return;
  const node = document.createElement('p');
  node.textContent = value;
  parent.append(node);
}

function links(parent, items) {
  const list = document.createElement('ul');
  const seen = new Set();
  list.className = 'assistant-sources';
  for (const item of items) {
    const link = linkFor(item);
    if (!link || seen.has(link.href)) continue;
    seen.add(link.href);
    const li = document.createElement('li');
    li.append(link);
    list.append(li);
  }
  if (list.children.length) parent.append(list);
}

function render(reply) {
  const entry = line('assistant');
  paragraph(entry, reply.message);
  for (const block of reply.blocks || []) {
    const section = document.createElement('section');
    section.className = 'assistant-answer-block';
    if (typeof block.heading === 'string' && block.heading) {
      const heading = document.createElement('h3');
      heading.textContent = block.heading;
      section.append(heading);
    }
    paragraph(section, block.text);
    if (Array.isArray(block.bullets) && block.bullets.length) {
      const list = document.createElement('ul');
      list.className = 'assistant-details';
      for (const bullet of block.bullets) {
        if (typeof bullet !== 'string') continue;
        const item = document.createElement('li');
        item.textContent = bullet;
        list.append(item);
      }
      if (list.children.length) section.append(list);
    }
    links(section, block.sources || []);
    entry.append(section);
  }
  if (reply.status === 'clarify' || reply.status === 'search') links(entry, reply.projects || []);

  const action = linkFor(reply.action, true);
  if (reply.status === 'answer' && action) {
    action.className = 'btn btn-outline-primary btn-sm';
    action.textContent = 'Open ' + reply.action.title;
    entry.append(action);
  }
  if (reply.status === 'answer') remember(reply.projects || []);
  entry.scrollIntoView({ block: 'nearest' });
}

function localSearch(value, message) {
  const stop = new Set(['a', 'about', 'and', 'can', 'did', 'do', 'does', 'for', 'give', 'he', 'his', 'in',
    'is', 'me', 'my', 'of', 'on', 'open', 'project', 'projects', 'show', 'shuvam', 'the', 'to', 'use', 'what', 'which', 'with']);
  const tokenize = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const terms = [...new Set(tokenize(value).filter(term => term.length > 1 && !stop.has(term)))];
  const matches = catalog.records.map(record => {
    const title = new Set(tokenize([record.title, ...record.labels].join(' ')));
    const summary = new Set(tokenize(record.summary));
    const score = terms.reduce((sum, term) => sum + (title.has(term) ? 3 : Number(summary.has(term))), 0);
    return { record, score };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 4);
  return {
    status: 'search',
    message: message || (matches.length ? 'Matching portfolio pages' : 'No matching project or certificate. Use the portfolio links below to browse.'),
    projects: matches.map(item => item.record),
  };
}

async function submit(value) {
  value = value.trim();
  if (!value || value.length > 1000 || request) return;
  paragraph(line('visitor'), value);
  question.value = '';
  const profileReply = profileReplyFor(value, catalog.profile);
  if (profileReply) {
    render(profileReply);
    return;
  }
  const controller = new AbortController();
  request = controller;
  if (Date.now() - contextUpdated >= expiry) recent = [];
  form.querySelector('button').disabled = true;
  status.textContent = catalog.api ? 'Checking the portfolio…' : 'Searching the portfolio…';

  const timeout = setTimeout(() => controller.abort('timeout'), 22_000);
  try {
    let reply;
    if (catalog.api) {
      const response = await fetch(catalog.api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: catalog.version, message: value, page: panel.dataset.page || null, recent }),
        signal: controller.signal,
      });
      reply = await response.json();
      if (!['answer', 'off_topic', 'clarify', 'blocked', 'no_evidence', 'unavailable', 'limited', 'stale'].includes(reply.status)) {
        throw new Error('invalid assistant reply');
      }
      if (['unavailable', 'limited', 'stale'].includes(reply.status)) reply = localSearch(value, reply.message);
    } else {
      reply = localSearch(value);
    }
    if (request === controller) render(reply);
  } catch {
    if (request === controller) render(localSearch(value, 'The assistant is unavailable. You can still search the portfolio.'));
  } finally {
    clearTimeout(timeout);
    if (request === controller) {
      request = undefined;
      form.querySelector('button').disabled = false;
      status.textContent = '';
    }
  }
}

if (panel && launcher && typeof panel.showModal === 'function') {
  launcher.hidden = false;
  launcher.addEventListener('click', () => panel.showModal());
  panel.querySelector('[data-assistant-close]').addEventListener('click', () => panel.close());
  panel.addEventListener('close', () => launcher.focus());
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (catalog) void submit(question.value);
  });
  document.querySelector('#assistant-suggestions').addEventListener('click', event => {
    if (catalog && event.target instanceof HTMLButtonElement) void submit(event.target.textContent);
  });
  document.querySelector('#assistant-clear').addEventListener('click', () => {
    request?.abort();
    request = undefined;
    recent = [];
    contextUpdated = 0;
    try { sessionStorage.removeItem(storageKey); } catch { /* Tab storage can be disabled. */ }
    messages.replaceChildren();
    status.textContent = '';
    question.value = '';
    form.querySelector('button').disabled = !catalog;
    question.focus();
  });
  form.querySelector('button').disabled = true;
  fetch(panel.dataset.catalog).then(response => {
    if (!response.ok) throw new Error('missing catalog');
    return response.json();
  }).then(value => {
    catalog = value;
    loadContext();
    privacy.hidden = !catalog.api;
    form.querySelector('button').disabled = false;
  }).catch(() => {
    status.textContent = 'Portfolio search is unavailable. Use the portfolio links below to browse.';
  });
}
