/** @typedef {{id: string, title: string, path: string}} Source */
/** @typedef {{name: string, introduction: string, education: {text: string, source: Source}[], source: Source}} Profile */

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
 * @param {string} message
 * @param {string} owner
 */
export function isAgeQuestion(message, owner) {
  const prompt = normalize(message);
  const subject = /^how old is (.+)$/.exec(prompt)?.[1] ?? /^what is (.+)'s age$/.exec(prompt)?.[1];
  return isOwner(subject, owner);
}

/**
 * @param {string} message
 * @param {Profile | undefined} profile
 * @returns {{ status: 'answer', blocks: { text: string, sources: Source[] }[] } | undefined}
 */
export function profileReplyFor(message, profile) {
  if (!profile) return;
  const prompt = normalize(message);
  const introSubject = /^(?:(?:can|could) you |please )?(?:who is |who's |tell me about |introduce |what (?:kind|sort|type) of engineer is )(.+)$/.exec(prompt)?.[1]
    ?? /^what does (.+) do(?: for (?:work|a living))?$/.exec(prompt)?.[1]
    ?? /^what is (.+)'s (?:professional )?background$/.exec(prompt)?.[1];
  if (isOwner(introSubject, profile.name)) {
    return { status: 'answer', blocks: [{ text: profile.introduction, sources: [profile.source] }] };
  }

  const educationSubject = /^where did (.+) (?:study|go to school|go to university|go to college)$/.exec(prompt)?.[1]
    ?? /^which (?:school|college|university) did (.+) attend$/.exec(prompt)?.[1]
    ?? /^what is (.+)'s (?:education|educational background)$/.exec(prompt)?.[1];
  if (isOwner(educationSubject, profile.name) && profile.education?.length) {
    return { status: 'answer', blocks: profile.education.map(({ text, source }) => ({ text, sources: [source] })) };
  }
}
