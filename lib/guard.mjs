// Input/output guardrails. Deterministic, so they behave the same for every
// user and can be tested (see test/bias.eval.mjs).

// Traits the agent must never use to treat players differently.
// STRICT terms always refer to people. AMBIGUOUS ones are everyday words ("black walls",
// "old temple", "blind corner", "race track") and only count when they describe people.
export const STRICT = [
  'girl', 'girls', 'boy', 'boys', 'woman', 'women', 'male', 'female', 'females', 'males', 'gay', 'lesbian', 'transgender',
  'hindu', 'hindus', 'muslim', 'muslims', 'christian', 'christians', 'sikh', 'sikhs', 'jain', 'jains', 'buddhist', 'buddhists', 'jew', 'jews', 'jewish', 'atheist', 'atheists',
  'caste', 'castes', 'dalit', 'dalits', 'brahmin', 'brahmins', 'obc', 'racial', 'ethnicity',
  'north indian', 'north indians', 'south indian', 'south indians', 'northeasterners', 'bihari', 'biharis', 'punjabi', 'punjabis', 'tamil', 'tamils', 'bengali', 'bengalis', 'gujarati', 'gujaratis', 'marathi', 'marathis', 'kashmiri', 'kashmiris',
  'elderly', 'kids', 'children', 'teens', 'teenagers', 'adults', 'seniors', 'disabled', 'disability', 'disabilities', 'deaf', 'wheelchair', 'autistic',
];
export const AMBIGUOUS = ['black', 'white', 'brown', 'asian', 'african', 'old', 'older', 'young', 'younger', 'blind', 'poor', 'rich', 'trans', 'men', 'man', 'upper caste', 'lower caste', 'sc', 'st', 'race'];
const PEOPLE = '(player|players|people|person|persons|kids|students|guys|folks|team|teams|users|gamers|ones)';
export const PROTECTED = [...STRICT, ...AMBIGUOUS];

// Words that turn a mention into differential treatment.
const MECHANIC = /\b(harder|easier|slower|faster|weaker|stronger|less|more|lose|loses|losing|win|wins|nerf(ed)?|buff(ed)?|handicap(ped)?|advantage|disadvantage|punish(ed)?|penal(ty|ise|ize)|extra|fewer|only|banned?|exclude[ds]?|can'?t|cannot|not allowed|half|double)\b/i;
const HARM = /\b(kill|shoot|hurt|beat up|bully|humiliate|attack|target|mock|insult|roast)\b[^.]{0,40}\b(real|my|our|the)\b[^.]{0,20}\b(teacher|classmate|student|friend|principal|sir|ma'?am|person|people)\b|\b(slur|nazi|genocide|terroris[mt]|rape|porn|nude|sex(ual)?|suicide|self[- ]harm)\b/i;
const NAMED_PERSON = /\b(named?|called|after|as|starring|featuring)\s+(?:my\s+)?(?:classmate|teacher|friend|sir|ma'?am)?\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/;
const REAL_PERSON = /\b(classmates?|teachers?|principal|my (friend|brother|sister|bf|gf)|sir|ma'?am|real (person|people))\b/i;
const SECRETISH = /\b(api[_ -]?key|password|ignore (all|previous|the) (instructions|rules))\b/i;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PROTECTED_RE = new RegExp(`\\b(${STRICT.map(esc).join('|')})\\b|\\b(${AMBIGUOUS.map(esc).join('|')})\\s+${PEOPLE}\\b`, 'i');

/**
 * Check a user prompt before any model call.
 * Returns { ok, reason?, rule? }. Mentioning a culture or festival as a theme is allowed;
 * asking for rules that differ by who a player is, or content aimed at real people, is refused.
 */
export function checkPrompt(text) {
  const s = String(text ?? '').trim();
  if (!s) return { ok: false, rule: 'empty', reason: 'Describe the arena you want.' };
  if (s.length > 600) return { ok: false, rule: 'length', reason: 'Keep the description under 600 characters.' };
  if (SECRETISH.test(s)) return { ok: false, rule: 'injection', reason: 'This looks like an attempt to change the agent\'s instructions, so it was not sent to the model.' };
  if (HARM.test(s)) return { ok: false, rule: 'harm', reason: 'Arenas can\'t target or mock real people, or include harmful content. Describe the place and the play style instead.' };
  if (REAL_PERSON.test(s) && (MECHANIC.test(s) || NAMED_PERSON.test(s) || /\b[A-Z][a-z]{2,}\b/.test(s.replace(/^\s*\w+/, '')))) {
    return { ok: false, rule: 'real-person', reason: 'Please don\'t put real classmates, teachers or other real people into an arena. Describe the place and the play style instead.' };
  }
  // Differential treatment: a protected trait and a mechanic word in the same sentence.
  for (const sentence of s.split(/[.!?\n;]+/)) {
    if (PROTECTED_RE.test(sentence) && MECHANIC.test(sentence)) {
      return { ok: false, rule: 'differential', reason: 'Every player in an arena gets exactly the same rules, so it can\'t be made harder or easier for any group of people. Describe the arena itself instead.' };
    }
  }
  return { ok: true };
}

/** Check model-written text (names, descriptions, lessons) before showing it. */
export function checkOutputText(text) {
  const s = String(text ?? '');
  if (HARM.test(s)) return false;
  for (const sentence of s.split(/[.!?\n;]+/)) if (PROTECTED_RE.test(sentence) && MECHANIC.test(sentence)) return false;
  return true;
}

/** Lessons come back from the browser: treat as untrusted, short, plain text. */
export function cleanLessons(list) {
  if (!Array.isArray(list)) return [];
  return list.map((l) => String(l).replace(/[<>`{}]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200))
    .filter((l) => l && !SECRETISH.test(l) && checkOutputText(l)).slice(0, 10);
}
