// Sister-brand warning: do two ideas name the same topic? Plain word overlap,
// so the reason for a warning can always be explained: the topics share at
// least two meaningful words and at least 60% of all their words. English
// filler words are ignored; a plain plural "s" is dropped. It only ever warns.
const FILLER = new Set(
  (
    'a an and are as at be been but by can could did do does for from had has ' +
    'have how i if in into is it its just may might more most my no not now of ' +
    'on one or our out over so some than that the their them then there these ' +
    'they this those to too up us was we were what when where which who why ' +
    'will with would you your'
  ).split(' ')
);
const MIN_SHARED_WORDS = 2;
const MIN_OVERLAP = 0.6;

export const topicWords = (topic: string): Set<string> =>
  new Set(
    (topic || '')
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w && !FILLER.has(w))
      .map((w) => (w.length > 3 && !w.endsWith('ss') ? w.replace(/s$/, '') : w))
  );

export const sameTopic = (a: string, b: string) => {
  const x = topicWords(a);
  const y = topicWords(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return (
    shared >= MIN_SHARED_WORDS &&
    shared / (x.size + y.size - shared) >= MIN_OVERLAP
  );
};
