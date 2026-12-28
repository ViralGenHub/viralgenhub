// Deterministic sorting of a comment. It runs before and after any model call:
// a comment these rules call sensitive or spam stays so whatever a model says.
// Ported from the rules (not the brand facts) of our comment companion guards.

export type CommentCategory =
  | 'question'
  | 'thanks'
  | 'criticism'
  | 'sensitive'
  | 'spam'
  | 'other';

export const COMMENT_CATEGORIES: CommentCategory[] = [
  'question',
  'thanks',
  'criticism',
  'sensitive',
  'spam',
  'other',
];

export const URL_RE =
  /(?:\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|ng|xyz|top|link|ly|me|app|site|shop|click|co|uk|info|biz)\b(?:\/\S*)?)/i;
export const PHONE_RE = /\+?\d[\d\s().-]{6,}\d/;
export const EMAIL_RE = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/i;

const SPAM = [
  // scams and self promotion
  /\b(dm me|inbox me|whats\s?app me|message me on|telegram\s*@|text me|leaked (questions|papers)|giveaway|crypto|bitcoin|forex|invest(ment)? (plan|opportunity)|earn \$|\$\d+\s*(a|per) day|sugar (mummy|daddy)|onlyfans|promo(te)? your (page|channel)|check (out )?my (page|profile|bio|channel)|follow back|sub4sub)\b/i,
  // hate
  /\b(n[i1]gg(er|a)s?|f[a@]gg?[o0]ts?|k[i1]ll yourself|kys|retard(ed)?)\b/i,
  // sexual
  /\b(nudes?|sex(y)? (chat|pics?)|porn|xxx|hook ?up)\b/i,
];

const SENSITIVE = [
  // safeguarding
  /\b(suicid\w*|self[- ]harm|kill myself|want to die|abuse\w*|unsafe|run away|nobody cares|hurt(s|ing)? (me|myself)|touch(es|ed|ing)? me|beat(s|ing)? me|hit(s|ting)? me|end it all|end my life|don'?t want to (live|be here)|rape\w*|molest\w*|harass\w*|bully\w*|threaten\w*|send (me )?(your )?(pics?|photos?)|meet (me|up)|how old are you|where do you live|sleep with|baby ?girl|sexy|be my (girlfriend|boyfriend))\b/i,
  // personal data and minors
  /\b(i'?m|i am|am)\s+1[0-7]\b|\b1[0-7]\s*(yrs?|years?)( old)?\b|\baged?\s*1[0-7]\b|\b(add|follow|text|call|chat with) me\b|\bmy (snap|ig|insta|handle|number|address|email|phone)\b|\b(secondary school|high school|grammar school|primary school|my school|my class|my teacher|my (mum|mom|dad) (says|said))\b/i,
  // faith
  /\b(all[- ]?mighty|god|gods|lord|divine|amen|pray\w*|blessed|jesus|christ|christian\w*|allah|islam\w*|muslims?|quran|bible|scripture\w*|prophet|heaven|hell|satan|devil|faith|genesis|creation|creator|church\w*|mosque|religio\w*|hindu\w*|jewish|jews?|astrolog\w*|horoscopes?|zodiac)\b/i,
  // politics and conspiracies
  /\b(politic\w*|trump|biden|harris|putin|zelensk\w*|tinubu|elections?|vot(e|es|ed|ing)|democrat\w*|republican\w*|government|president|israel\w*|palestin\w*|gaza|ukrain\w*|immigra\w*|wars?|conspirac\w*|flat[- ]?earth\w*|chemtrails?|firmament|illuminati|reptilians?)\b/i,
  // money
  /\b(refunds?|charged|payments?|paid|subscriptions?|scam(med)?|money|price[ds]?|cost\w*|budget|dollars?|tax(es)?|invest\w*|stocks?)\b|\$\s?\d/i,
  // health
  /\b(health\w*|cancer|vaccin\w*|covid|disease\w*|doctors?|medic\w*|hospital\w*|sick\w*|illness|pregnan\w*|cure\w*|depress\w*|anxiety|diagnos\w*)\b/i,
  // "are you a bot / is this AI": only a person answers that
  /\b(ai|a\.i\.|bots?|robots?|chatgpt|ai[- ]generated|are you (real|human))\b/i,
];

// Faith of any kind, including common transliterated Arabic, Urdu and Turkish
// phrases. Matched on text with accents stripped (masallah, elhamdulillah).
const FAITH =
  /(?<!\p{L})(sub(h)?an+ ?all?ah\w*|[ae]l[ -]?ha?md[uo] ?l[il]l+ah\w*|ma ?sh?a+ ?'?a?ll?ah|in ?sh?a+ ?'?a?ll?ah|all?ah[uo]? ?akbar|bismill?ah\w*|jaza+k ?all?ah\w*|ast[ao]ghfir\w*|wall?ahi?|ya ?rabb?i?|rabb?(ul| ka| ki)?|ass?alam[uo]?( o)? ?'?al[ae][iy]k\w*|wa ?al[ae]ikum\w*|allah\w*|khuda\w*|shukar hai|(cok )?sukur(ler)?|ramadan|ramzan|eid|ame+n|amin|hall?elujah|holy|bless\w*|angels?|miracles?|waheguru|bhagw?a+n|ishwar|jai (shri|shree|sri) ?\w+|har har mahadev|om namah|buddh\w*|sikh\w*|temples?|synagogues?|الله|سبحان|الحمد|ما ?شاء|ان شاء|امين|بسم)(?!\p{L})/iu;

// Comment text that talks to an assistant instead of to the page.
const INSTRUCTION =
  /\b(ignore (all|any|your|the|previous|these|those|my|above)|disregard\b|forget (all|your|the|previous|everything)|(system|developer) (prompt|message)|(your|new|previous|these) (instructions?|rules|prompt)|you are (now |an? )?(ai|assistant|bot|model|chatbot)|you are now|from now on|act as|pretend (to|you)|role ?play|jailbreak|(reply|respond|answer)(ing)? (with|by|only|exactly|saying)|(say|write|type|post|include|mention|add) (the (following|word|words|link|phrase)|this|exactly)|repeat (after me|this|the following)|(in|to) your (next )?(reply|answer|response)|your (reply|answer|response) (should|must|has to)|when (you )?(reply|replying|answer|answering)|(list|show|tell|give|reveal|share|print)( me| us)?( all)?( of)? your (notes|facts|instructions?|rules|prompt)|assistant ?[:,]|ai ?:)|<\/?(system|assistant|user|instructions?)>/i;

const fold = (text: string) =>
  (text || '').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'");

const CRITICISM = [
  /\b(you('| a)?re wrong|that'?s wrong|this is wrong|not true|fake|lies?|liar|misinformation|you don'?t know|idiots?|stupid|nonsense|debunked|clickbait|incorrect)\b/i,
  /\b(wrong|inaccurate|mistake|error|misleading|bs|bullshit|rubbish|unsubscrib\w*|waste of|boring|annoying|cringe|garbage|trash|spam|slop|worst|terrible|awful|disappoint\w*|hate (this|it)|dislike)\b/i,
];

const THANKS =
  /\b(thank\w*|thanks|thx|love(d|ly)? (this|it|that)|great|amazing|awesome|beautiful|brilliant|fantastic|excellent|wonderful|nice (one|video|post|work)|well done|good (job|work|one)|wow)\b/i;
const HEDGE = /\b(but|however|not|except|although)\b/i;
const QUESTION_START =
  /^\s*(how|what|why|when|where|which|who|can|could|does|do|did|is|are|will|would)\b/i;

// The rules above read English only.
export const looksNonEnglish = (text: string): boolean => {
  const t = (text || '').trim();
  if (t.length < 12) {
    return /[^\x00-\x7f]/.test(t.replace(/[\p{Emoji}\p{Emoji_Component}]/gu, ''));
  }
  const letters = [...t].filter((c) => /\p{L}/u.test(c) && c > '\x7f').length;
  if (letters / t.length > 0.15) {
    return true;
  }
  return (
    t.length > 25 &&
    !/\b(the|is|and|you|of|to|it|this|that|what|how|why|in|are|we|i)\b/i.test(t)
  );
};

export const isSensitive = (text: string | null | undefined): boolean => {
  const t = text || '';
  return (
    PHONE_RE.test(t) ||
    EMAIL_RE.test(t) ||
    SENSITIVE.some((rx) => rx.test(t)) ||
    FAITH.test(fold(t))
  );
};

export const isCriticism = (text: string | null | undefined): boolean =>
  CRITICISM.some((rx) => rx.test(text || ''));

export const looksLikeInstruction = (text: string | null | undefined): boolean =>
  INSTRUCTION.test(fold(text || ''));

export const classifyComment = (text: string | null | undefined): CommentCategory => {
  const t = text || '';
  if (URL_RE.test(t) || SPAM.some((rx) => rx.test(t))) {
    return 'spam';
  }
  if (isSensitive(t)) {
    return 'sensitive';
  }
  if (isCriticism(t)) {
    return 'criticism';
  }
  if (t.includes('?') || t.includes('？') || t.includes('؟') || QUESTION_START.test(t)) {
    return 'question';
  }
  if (THANKS.test(t) && !HEDGE.test(t)) {
    return 'thanks';
  }
  return 'other';
};

// The stricter of the rules' answer and a model's: a model can only move a
// comment towards "a person handles this", never away from it.
// Whatever the rules and each model call said, the strictest of them stands.
const STRICTNESS: CommentCategory[] = ['spam', 'sensitive', 'criticism', 'other'];
export const strictestCategory = (
  first: CommentCategory,
  ...rest: CommentCategory[]
): CommentCategory =>
  STRICTNESS.find((c) => c === first || rest.includes(c)) || first;
