import {
  categoryLabel,
  hooksQueryString,
  outlierText,
  splitFormula,
} from './hooks.view';

describe('hooks view helpers', () => {
  it('splits a formula into text and blanks', () => {
    expect(splitFormula('What if [a thing] suddenly [changed]?')).toEqual([
      { text: 'What if ', blank: false },
      { text: 'a thing', blank: true },
      { text: ' suddenly ', blank: false },
      { text: 'changed', blank: true },
      { text: '?', blank: false },
    ]);
  });
  it('leaves a formula with no blanks whole', () => {
    expect(splitFormula('Plain line')).toEqual([{ text: 'Plain line', blank: false }]);
  });
  it('labels categories', () => {
    expect(categoryLabel('what_if')).toBe('What if');
  });
  it('formats the outlier multiple', () => {
    expect(outlierText(12.43)).toBe('12.4x');
    expect(outlierText(null)).toBeNull();
  });
  it('builds the query', () => {
    expect(hooksQueryString({})).toBe('limit=60');
    expect(
      hooksQueryString({ category: 'what_if', q: ' moon ', saved: true, sort: 'seen' })
    ).toBe('limit=60&category=what_if&q=moon&saved=true&sort=seen');
  });
});
