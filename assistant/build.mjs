import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'cheerio';
import MiniSearch from 'minisearch';
import { excerptSections } from './extract.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const site = resolve(process.env.JEKYLL_DESTINATION || resolve(root, '_site'));
const manifestPath = resolve(site, 'portfolio-index-build.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const bio = JSON.parse(await readFile(resolve(root, '_data/bio.json'), 'utf8'));
const linkedin = JSON.parse(await readFile(resolve(root, '_data/linkedin.json'), 'utf8'));
const cvWork = await readFile(new URL('./content/cv-work.md', import.meta.url), 'utf8');
const origin = new URL(manifest.siteUrl).origin;
const base = manifest.baseUrl.replace(/\/$/, '');
const emailPattern = /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi;
const excludedContentValues = [
  bio.basics?.email, bio.basics?.phone, bio.basics?.location?.address,
  ...(bio.references || []).map(({ name }) => name?.split(',')[0].trim()),
].filter(Boolean).map(value => value.toLocaleLowerCase('en'));

function clean(value) {
  const text = String(value ?? '').replace(emailPattern, '').replace(/\s+/g, ' ').trim();
  if (excludedContentValues.some(value => text.toLocaleLowerCase('en').includes(value))) {
    throw new Error('Excluded résumé data appeared in assistant content.');
  }
  return text;
}

const pages = new Map();
async function page(path) {
  if (!/^\/[a-z\d/_.-]*$/i.test(path) || path.includes('//') || path.split('/').includes('..')) {
    throw new Error('Invalid Jekyll path for the assistant index.');
  }
  if (!pages.has(path)) {
    const file = resolve(site, '.' + path + (path.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(site + sep)) throw new Error('Jekyll path leaves the build directory.');
    pages.set(path, load(await readFile(file, 'utf8')));
  }
  return pages.get(path);
}

async function checkAnchor(path, id) {
  const $ = await page(path);
  if ($('[id]').filter((_, node) => $(node).attr('id') === id).length !== 1) {
    throw new Error('Missing or duplicate portfolio anchor: ' + path + '#' + id);
  }
}

const records = [];
const evidence = [];
const evidenceMap = new Map();
function addEvidence(entry) {
  evidence.push(entry);
  evidenceMap.set(entry.id, entry);
}

const linkedinPath = '/linkedin-profile.html';
async function addLinkedInEvidence(id, title, anchor, text) {
  await checkAnchor(linkedinPath, anchor);
  const source = { id, title: 'LinkedIn · ' + title, path: base + linkedinPath + '#' + anchor };
  addEvidence({ ...source, text });
  return source;
}

await checkAnchor('/', 'about');
await checkAnchor('/resume.html', 'contact');
const name = clean(bio.basics?.name);
const label = clean(bio.basics?.label);
const bioSummary = clean(bio.basics?.summary);
if (!name || !label) throw new Error('Missing published portfolio name or role.');
const firstSentence = new Intl.Segmenter('en', { granularity: 'sentence' })
  .segment(bioSummary)[Symbol.iterator]().next().value?.segment.trim();
const introduction = firstSentence && /^an?\s/i.test(firstSentence)
  ? name + ' is ' + firstSentence.replace(/^A/i, 'a')
  : [name + ' — ' + label + '.', firstSentence].filter(Boolean).join(' ');
const profile = {
  name, introduction, education: [], experience: [],
  source: { id: 'profile:about', title: 'About ' + name, path: base + '/#about' },
  contact: {
    country: clean(bio.basics?.location?.countryCode),
    email: String(bio.basics?.email ?? '').trim(),
    phone: String(bio.basics?.phone ?? '').trim(),
    source: { id: 'profile:contact', title: 'Résumé contact information', path: base + '/resume.html#contact' },
  },
};
addEvidence({ ...profile.source, text: ['# ' + name, '**Role** ' + label, bioSummary].filter(Boolean).join('\n\n') });
if (profile.contact.country) {
  addEvidence({ ...profile.contact.source, text: name + ' is based in ' + profile.contact.country + '.' });
}

for (const item of manifest.pages) {
  if (!/^[a-z0-9-]+$/.test(item.id)) throw new Error('Invalid portfolio record ID.');
  const kind = item.kind === 'project' ? 'project' : 'certificate';
  const id = kind + ':' + item.id;
  const path = base + item.path;
  const title = clean(item.title);
  const labels = (item.labels || []).map(clean);
  const $ = await page(item.path);
  const body = $('[data-assistant-body]');
  if (body.length !== 1) throw new Error('Missing project or certificate content: ' + path);
  const parts = excerptSections($, body, clean);
  const summary = clean(item.summary) || (parts[0]?.text.slice(0, 230) ?? '');
  if (!title || !summary) throw new Error('Missing title or summary: ' + path);
  let source = path;
  if (kind === 'project') {
    await checkAnchor('/projects/', 'project-' + item.id);
    source = base + '/projects/#project-' + item.id;
  }
  const date = clean(item.date).replace(/T00:00:00(?:\.000)?Z$/, '');
  const evidenceIds = [id];
  addEvidence({
    id, title, path: source,
    text: [title, date, labels.join(', '), summary].filter(Boolean).join('\n'),
  });
  for (const [index, section] of parts.entries()) {
    const sectionId = id + ':' + (index + 1);
    evidenceIds.push(sectionId);
    addEvidence({ id: sectionId, title, path, text: [section.heading, section.text].filter(Boolean).join('\n') });
  }
  records.push({ id, kind, path, title, labels, summary, date, sortDate: clean(item.sortDate), evidenceIds });
}

const resume = { skills: [], experience: [], education: [] };
function resumeEntry(kind, title, text, keywords = []) {
  const id = kind + ':' + (resume[kind].length + 1);
  const source = { id, title, path: base + '/resume.html#' + kind };
  resume[kind].push({ id, title, keywords });
  addEvidence({ ...source, text });
  return source;
}
for (const kind of Object.keys(resume)) await checkAnchor('/resume.html', kind);
await checkAnchor('/resume.html', 'download-cv');

const cvHighlightsByCompany = new Map();
for (const section of cvWork.split(/^## /m).slice(1)) {
  const [heading, ...lines] = section.trim().split(/\r?\n/);
  const company = clean(heading);
  const facts = lines.map(line => line.trim()).filter(Boolean);
  if (!company || !facts.length || facts.some(line => !line.startsWith('- ')) || cvHighlightsByCompany.has(company)) {
    throw new Error('Invalid employer section in the curated CV work history.');
  }
  cvHighlightsByCompany.set(company, facts.map(line => clean(line.slice(2))));
}

const dateLabel = new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' });
function displayWorkDate(value) {
  if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(value)) {
    return dateLabel.format(new Date(value.slice(0, 7) + '-01T00:00:00Z'));
  }
  return value;
}

for (const entry of bio.skills || []) {
  const keywords = (entry.keywords || []).map(clean);
  resumeEntry('skills', clean(entry.name), keywords.join(', '), keywords);
}
const linkedinSkills = linkedin.skills.map(clean);
const linkedinSkillsId = 'skills:linkedin';
await addLinkedInEvidence(linkedinSkillsId, 'Skills', 'linkedin-skills', linkedinSkills.join(', '));
resume.skills.push({ id: linkedinSkillsId, title: 'Skills listed on LinkedIn', keywords: linkedinSkills });

const linkedinWork = new Map(linkedin.experience.map(entry => [clean(entry.company), entry]));
const work = [...(bio.work || [])].sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || ''), 'en'));
for (const entry of work) {
  const company = clean(entry.company);
  const position = clean(entry.position);
  const focus = clean(entry.summary);
  const dates = [entry.startDate, entry.endDate].map(clean).filter(Boolean);
  const portfolioHighlights = (entry.highlights || []).map(clean).filter(Boolean);
  const text = [
    '## ' + company,
    position && '**Role** ' + position,
    dates.length && '**Dates** ' + dates.join(' to '),
    focus && '**Focus** ' + focus,
    ...portfolioHighlights.map(highlight => '- ' + highlight),
  ].filter(Boolean).join('\n');
  const source = resumeEntry('experience', company, text);
  const cvHighlights = cvHighlightsByCompany.get(company);
  const sources = [source];
  if (cvHighlights) {
    const cvSource = { id: source.id + ':cv', title: 'CV PDF · Work experience, p. 1', path: base + '/resume.html#download-cv' };
    addEvidence({ ...cvSource, text: ['## ' + company, ...cvHighlights.map(fact => '- ' + fact)].join('\n') });
    sources.push(cvSource);
    cvHighlightsByCompany.delete(company);
  }
  const linkedinEntry = linkedinWork.get(company);
  const linkedinHighlights = linkedinEntry?.highlights.map(clean) || [];
  if (linkedinEntry) {
    sources.push(await addLinkedInEvidence(source.id + ':linkedin', company, 'experience-' + linkedinEntry.id,
      ['## ' + company, ...linkedinHighlights.map(fact => '- ' + fact)].join('\n')));
    linkedinWork.delete(company);
  }
  const label = /\b(?:engineer|analyst|lead)\b/i.test(focus) ? [position, focus].filter(Boolean).join(' · ') : position;
  const highlights = cvHighlights || (portfolioHighlights.length ? portfolioHighlights : [focus].filter(Boolean));
  profile.experience.push({ company, role: label, dates: dates.map(displayWorkDate).join(' to '),
    highlights: [...highlights, ...linkedinHighlights], sources });
}
if (cvHighlightsByCompany.size) throw new Error('CV employer headings must match the website résumé.');
for (const [company, entry] of linkedinWork) {
  const role = clean(entry.role);
  const dates = clean(entry.dates);
  if (!role || !dates) throw new Error('A LinkedIn-only role needs a title and dates.');
  const highlights = entry.highlights.map(clean);
  const id = 'experience:linkedin-' + entry.id;
  const source = await addLinkedInEvidence(id, company, 'experience-' + entry.id,
    ['## ' + company, role, dates, ...highlights.map(fact => '- ' + fact)].join('\n'));
  resume.experience.push({ id, title: company, keywords: [] });
  profile.experience.push({ company, role, dates, highlights, sources: [source] });
}
for (const entry of bio.education || []) {
  const institution = clean(entry.institution);
  const degree = clean(entry.studyType);
  const area = clean(entry.area);
  const dates = [entry.startDate, entry.endDate].map(clean).filter(Boolean).join(' to ');
  const text = ['## ' + institution, degree, area, dates, ...(entry.courses || []).map(course => '- ' + clean(course))]
    .filter(Boolean).join('\n');
  const source = resumeEntry('education', institution, text);
  const displayDegree = /^[A-Z](?:\.[A-Z])+$/.test(degree) ? degree + '.' : degree;
  const program = [displayDegree, area].filter(Boolean).join(' in ');
  profile.education.push({ text: program ? institution + ' (' + program + ')' : institution, source });
}
for (const entry of linkedin.education) {
  const title = clean(entry.institution);
  const id = 'education:linkedin-' + entry.id;
  await addLinkedInEvidence(id, title, 'education-' + entry.id,
    [title, clean(entry.qualification), clean(entry.dates)].join('\n'));
  resume.education.push({ id, title, keywords: [] });
}
for (const entry of linkedin.certifications) {
  const id = 'certificate:linkedin-' + entry.id;
  const title = clean(entry.title);
  const issuer = clean(entry.issuer);
  const date = clean(entry.issued);
  const expires = clean(entry.expires);
  const summary = ['Listed on LinkedIn.', issuer && 'Issuer ' + issuer + '.', 'Issued ' + date + '.',
    expires && 'Listed expiration ' + expires + '.'].filter(Boolean).join(' ');
  const source = await addLinkedInEvidence(id, title, 'certification-' + entry.id, title + '\n' + summary);
  records.push({
    id, kind: 'certificate', path: source.path, title, labels: issuer ? [issuer] : [], summary, date,
    sortDate: new Date('1 ' + date + ' UTC').toISOString().slice(0, 10), evidenceIds: [id],
  });
}

if (records.length !== new Set(records.map(record => record.id)).size) throw new Error('Duplicate portfolio record ID.');
records.sort((a, b) => b.sortDate.localeCompare(a.sortDate) || a.id.localeCompare(b.id));
const index = new MiniSearch({ fields: ['title', 'labels', 'summary', 'body'] });
index.addAll(records.map(record => ({
  ...record,
  labels: record.labels.join(' '),
  body: record.evidenceIds.slice(1).map(id => evidenceMap.get(id).text).join(' '),
})));

const payload = { origin, profile, records, resume, evidence, index: JSON.stringify(index) };
const version = createHash('sha256').update(JSON.stringify({ schema: 1, ...payload })).digest('hex').slice(0, 16);
const api = process.env.PORTFOLIO_ASSISTANT_API?.trim() || '';
if (api) {
  const url = new URL(api);
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password ||
      url.pathname !== '/api/assistant' || url.search || url.hash) {
    throw new Error('Expected an HTTPS assistant endpoint ending in /api/assistant.');
  }
}

const generated = fileURLToPath(new URL('generated/', import.meta.url));
const assets = resolve(site, 'assets/assistant');
await mkdir(generated, { recursive: true });
await mkdir(assets, { recursive: true });
await copyFile(new URL('./src/profile.mjs', import.meta.url), resolve(assets, 'profile.js'));
await writeFile(resolve(generated, 'corpus.json'), JSON.stringify({ version, ...payload }));
await writeFile(resolve(assets, 'catalog.json'), JSON.stringify({
  api, version, profile,
  records: records.map(({ id, kind, path, title, labels, summary }) => ({ id, kind, path, title, labels, summary })),
  paths: [...new Set(evidence.map(entry => entry.path))],
}));
await unlink(manifestPath);
console.log('Indexed ' + records.filter(record => record.kind === 'project').length + ' projects, ' +
  records.filter(record => record.kind === 'certificate').length + ' certificates and ' +
  evidence.length + ' evidence records (' + version + ').');
