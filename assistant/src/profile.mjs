/** @typedef {{id: string, title: string, path: string}} Source */
/** @typedef {{company: string, role: string, dates: string, highlights: string[], sources: Source[]}} Employer */
/** @typedef {{country: string, email: string, phone: string, source: Source}} Contact */
/** @typedef {{name: string, introduction: string, education: {text: string, source: Source}[], experience?: Employer[], contact?: Contact, source: Source}} Profile */
/** @typedef {{heading?: string, text: string, bullets?: string[], sources: Source[]}} ReplyBlock */

/** @param {string} value */
function normalize(value) {
  return value.trim().toLowerCase().replace(/’/g, "'").replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
}

/**
 * @param {string | undefined} subject
 * @param {string} owner
 */
function isOwner(subject, owner) {
  const name = normalize(owner);
  return subject === name || subject === name.split(' ')[0];
}

/**
 * @param {string} employer
 * @param {string} query
 */
export function matchesEmployer(employer, query) {
  const normalizeEmployer = (value) => normalize(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const name = normalizeEmployer(employer);
  const candidate = normalizeEmployer(query);
  return Boolean(candidate && (' ' + name + ' ').includes(' ' + candidate + ' '));
}

/**
 * @param {Employer} entry
 * @param {boolean} brief
 * @returns {ReplyBlock}
 */
function employerBlock(entry, brief) {
  return {
    heading: entry.company,
    text: [entry.role, entry.dates].filter(Boolean).join(' · '),
    bullets: brief ? entry.highlights.slice(0, 1) : entry.highlights,
    sources: brief ? entry.sources.filter(source => !source.id.endsWith(':linkedin')) : entry.sources,
  };
}

/**
 * @param {string} message
 * @param {string} owner
 */
export function isAgeQuestion(message, owner) {
  const prompt = normalize(message);
  const subject = /^how old is (.+)$/.exec(prompt)?.[1] ?? /^what is (.+)'s age$/.exec(prompt)?.[1];
  return isOwner(subject, owner);
}

/**
 * @param {string} prompt
 * @param {string} name
 * @param {Contact} contact
 * @returns {ReplyBlock[]}
 */
function contactBlocks(prompt, name, contact) {
  const locationSubject = /^where(?: is|'s) (.+?) (?:(?:currently )?(?:located|based)(?: now)?|right now)$/.exec(prompt)?.[1]
    ?? /^where does (.+) (?:currently )?live$/.exec(prompt)?.[1]
    ?? /^which country is (.+?) (?:currently )?(?:based|located) in$/.exec(prompt)?.[1]
    ?? /^what(?: is|'s) (.+)'s (?:current )?location$/.exec(prompt)?.[1]
    ?? /^where(?: is|'s) (.+)$/.exec(prompt)?.[1];
  if (contact.country && isOwner(locationSubject, name)) {
    return [{ text: name + ' is based in ' + contact.country + '.', sources: [contact.source] }];
  }

  const reach = /^how (?:can|do) i (contact|reach|email|call) (.+)$/.exec(prompt);
  const possessive = /^(?:(?:what (?:is|are)|what's|give me|show me|tell me|can i have|may i have) )?(.+?)'s (.+)$/.exec(prompt);
  if (!isOwner(reach?.[2] ?? possessive?.[1], name)) return [];

  const requested = reach?.[1] ?? possessive?.[2] ?? '';
  const methods = /^(?:contact|reach|contact (?:details|info(?:rmation)?))$/.test(requested)
    ? ['email', 'phone'] : requested.split(' and ');
  if (methods.length > 2) return [];
  const blocks = methods.map(method => {
    if (/^e-?mail(?: address| id)?$/.test(method)) return { heading: 'Email', text: contact.email };
    if (/^(?:call|(?:phone|mobile)(?: number)?)$/.test(method)) return { heading: 'Phone', text: contact.phone };
  });
  if (blocks.some(block => !block)) return [];
  return blocks.flatMap(block => block?.text ? [{ ...block, sources: [contact.source] }] : []);
}

/**
 * @param {string} message
 * @param {Profile | undefined} profile
 * @returns {{ status: 'answer', message?: string, blocks: ReplyBlock[] } | undefined}
 */
export function profileReplyFor(message, profile) {
  if (!profile) return;
  const prompt = normalize(message).replace(/^(?:please |(?:can|could|would) you )/, '');
  if (profile.contact) {
    const blocks = contactBlocks(prompt, profile.name, profile.contact);
    if (blocks.length) return { status: 'answer', blocks };
  }
  const introSubject = /^(?:who is |who's |tell me about |introduce |what (?:kind|sort|type) of engineer is )(.+)$/.exec(prompt)?.[1]
    ?? /^what does (.+) do(?: for (?:work|a living))?$/.exec(prompt)?.[1]
    ?? /^what is (.+)'s (?:professional )?background$/.exec(prompt)?.[1];
  if (isOwner(introSubject, profile.name)) {
    return { status: 'answer', blocks: [{ text: profile.introduction, sources: [profile.source] }] };
  }

  const experienceSubject = /^how (?:many years of|much) (?:total )?(?:(?:professional|work) )?experience does (.+) have$/.exec(prompt)?.[1]
    ?? /^what is (.+)'s total (?:years of )?(?:(?:professional|work) )?experience$/.exec(prompt)?.[1];
  if (isOwner(experienceSubject, profile.name)) {
    const duration = /\bwith ([\w.-]+(?: [\w.-]+)? years? of experience)\b/i.exec(profile.introduction)?.[1];
    if (duration) {
      return {
        status: 'answer',
        blocks: [{ text: 'According to his portfolio, ' + profile.name + ' has ' + duration + '.', sources: [profile.source] }],
      };
    }
  }

  const educationSubject = /^where did (.+) (?:study|go to school|go to university|go to college)$/.exec(prompt)?.[1]
    ?? /^which (?:school|college|university) did (.+) attend$/.exec(prompt)?.[1]
    ?? /^what (?:qualifications?|degrees?) does (.+) have$/.exec(prompt)?.[1]
    ?? /^what (?:is|are) (.+)'s (?:education|educational background|degrees?|(?:academic )?qualifications?)$/.exec(prompt)?.[1];
  if (isOwner(educationSubject, profile.name) && profile.education?.length) {
    return { status: 'answer', blocks: profile.education.map(({ text, source }) => ({ text, sources: [source] })) };
  }

  const careerSubject = /^summari[sz]e (.+)'s (?:career|work history|work experience)$/.exec(prompt)?.[1]
    ?? /^(?:give me |show me )?(?:a )?career summary (?:for|of) (.+)$/.exec(prompt)?.[1]
    ?? /^(?:which|what) companies has (.+) worked (?:for|at)$/.exec(prompt)?.[1]
    ?? /^where has (.+) worked$/.exec(prompt)?.[1]
    ?? /^(?:(?:what is|give me|show me|tell me about) )?(.+)'s (?:careers? summary|career|work history|work experience|professional experience)$/.exec(prompt)?.[1];
  if (isOwner(careerSubject, profile.name) && profile.experience?.length) {
    return {
      status: 'answer', message: profile.introduction,
      blocks: profile.experience.map(entry => employerBlock(entry, true)),
    };
  }

  const companyQuestion = /^what (?:did|does) (.+?) (?:work on|do) at (.+)$/.exec(prompt);
  if (companyQuestion && isOwner(companyQuestion[1], profile.name)) {
    const matches = profile.experience?.filter(entry => matchesEmployer(entry.company, companyQuestion[2]));
    if (matches?.length === 1) return { status: 'answer', blocks: [employerBlock(matches[0], false)] };
  }

  const comparison = /^compare (.+?)'s (?:work|experience|roles) at (.+?) and (.+)$/.exec(prompt);
  if (comparison && isOwner(comparison[1], profile.name) && profile.experience) {
    const first = profile.experience.filter(entry => matchesEmployer(entry.company, comparison[2]));
    const second = profile.experience.filter(entry => matchesEmployer(entry.company, comparison[3]));
    if (first.length === 1 && second.length === 1 && first[0] !== second[0]) {
      const entries = profile.experience.filter(entry => entry === first[0] || entry === second[0]);
      return { status: 'answer', blocks: entries.map(entry => employerBlock(entry, false)) };
    }
  }
}
