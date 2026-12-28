// What the brand voice form accepts. Nothing is ever cut to fit: whatever is
// over a limit is listed and Save stays off. The server has the same limits.
export const LIMITS = {
  voice: 600,
  facts: 30,
  fact: 200,
  avoid: 20,
  topic: 80,
};

export interface OverLine {
  line: number; // as counted in the box, from 1
  length: number;
  reason: 'long' | 'extra';
}

// the server folds runs of white space the same way
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

export const readLines = (text: string, count: number, max: number) => {
  const lines: string[] = [];
  const over: OverLine[] = [];
  text.split('\n').forEach((raw, index) => {
    const value = tidy(raw);
    if (!value) {
      return;
    }
    lines.push(value);
    const reason = lines.length > count ? 'extra' : value.length > max ? 'long' : null;
    if (reason) {
      over.push({ line: index + 1, length: value.length, reason });
    }
  });
  return { lines, over };
};

export const readForm = (voice: string, facts: string, avoid: string) => {
  const said = tidy(voice);
  const f = readLines(facts, LIMITS.facts, LIMITS.fact);
  const a = readLines(avoid, LIMITS.avoid, LIMITS.topic);
  return {
    body: { voice: said, facts: f.lines, avoid: a.lines },
    voiceLength: said.length,
    factsOver: f.over,
    avoidOver: a.over,
    ok: said.length <= LIMITS.voice && !f.over.length && !a.over.length,
  };
};
