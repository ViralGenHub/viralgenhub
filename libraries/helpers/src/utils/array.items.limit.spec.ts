import { hasMoreArrayItemsThan } from './array.items.limit';

describe('hasMoreArrayItemsThan', () => {
  it('counts the items of nested arrays together', () => {
    expect(hasMoreArrayItemsThan({ a: [1, 2], b: { c: [3] } }, 3)).toBe(false);
    expect(hasMoreArrayItemsThan({ a: [1, 2], b: { c: [3, 4] } }, 3)).toBe(
      true
    );
  });

  it('ignores strings, however long', () => {
    expect(hasMoreArrayItemsThan({ file: 'x'.repeat(100000) }, 1)).toBe(false);
  });
});
