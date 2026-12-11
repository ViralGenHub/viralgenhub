import { cleanupSelector } from './cleanup.dto';

describe('cleanupSelector', () => {
  it('accepts a preset or ids, never both or neither', () => {
    expect(cleanupSelector({ preset: 'unused' } as any)).toEqual({ preset: 'unused' });
    expect(cleanupSelector({ ids: ['a', 'b'] } as any)).toEqual({ ids: ['a', 'b'] });
    expect(() => cleanupSelector({} as any)).toThrow();
    expect(() => cleanupSelector({ ids: [] } as any)).toThrow();
    expect(() => cleanupSelector({ preset: 'unused', ids: ['a'] } as any)).toThrow();
  });
});
