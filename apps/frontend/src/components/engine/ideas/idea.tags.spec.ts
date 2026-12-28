import {
  isFromIdea,
  isInternalTag,
  visibleTags,
} from './idea.tags';
import { IDEA_FORMAT_CLASSES } from '@gitroom/nestjs-libraries/dtos/ideas/idea.contract.v1.dto';

describe('idea tags', () => {
  it('knows every format the ideas contract can send', () => {
    for (const f of IDEA_FORMAT_CLASSES) {
      expect(isInternalTag(`format:${f}`)).toBe(true);
    }
  });

  it('keeps the tags a person made', () => {
    const names = [
      'idea:oe_stellar_realm_instagram_ab123f6e77',
      'format:short_other',
      'Launch week',
      'idea: ask Sam',
      'format:reel',
    ];
    expect(visibleTags(names, (n) => n)).toEqual([
      'Launch week',
      'idea: ask Sam',
      'format:reel',
    ]);
  });

  it('copes with nothing', () => {
    expect(visibleTags(undefined, (n: string) => n)).toEqual([]);
    expect(isInternalTag(undefined)).toBe(false);
  });

  it('spots a post that came from an idea', () => {
    expect(isFromIdea(['format:text'])).toBe(false);
    expect(isFromIdea(['Launch week', 'idea:x1'])).toBe(true);
  });
});
