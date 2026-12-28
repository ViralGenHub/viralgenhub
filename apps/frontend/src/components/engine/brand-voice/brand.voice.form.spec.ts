import { BRAND_LIMITS } from '@gitroom/nestjs-libraries/database/prisma/brand-voice/brand.voice.service';
import { LIMITS, readForm } from './brand.voice.form';

describe('brand voice form limits', () => {
  it('matches the server', () => {
    expect(LIMITS).toEqual(BRAND_LIMITS);
  });

  it('marks what is over and blocks saving, cutting nothing', () => {
    const facts = ['short', '', 'x'.repeat(201), ...Array(29).fill('more')].join('\n');
    const out = readForm('v'.repeat(601), facts, 'ok');
    expect(out.ok).toBe(false);
    expect(out.voiceLength).toBe(601);
    expect(out.factsOver).toEqual([
      { line: 3, length: 201, reason: 'long' },
      { line: 32, length: 4, reason: 'extra' },
    ]);
    expect(out.body.facts).toHaveLength(31);
    expect(out.body.facts[1]).toHaveLength(201);
  });

  it('accepts what fits', () => {
    expect(readForm(' Warm. ', 'a  fact\n\n', '')).toMatchObject({
      ok: true,
      body: { voice: 'Warm.', facts: ['a fact'], avoid: [] },
    });
  });
});
