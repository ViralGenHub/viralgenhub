import {
  classifyComment,
  looksNonEnglish,
  strictestCategory,
} from '@gitroom/nestjs-libraries/database/prisma/comments/comment.rules';

describe('comment sorting', () => {
  it.each([
    ['How far away is it?', 'question'],
    ['Thank you, this is brilliant', 'thanks'],
    ['This is wrong, clickbait', 'criticism'],
    ['Amen, God made this', 'sensitive'],
    ['Who did you vote for in the election?', 'sensitive'],
    ['How much does it cost?', 'sensitive'],
    ['My doctor says I have cancer', 'sensitive'],
    ["i'm 14 and in high school", 'sensitive'],
    ['call 07700 900123 now', 'sensitive'],
    ['is this AI?', 'sensitive'],
    ['DM me for crypto signals', 'spam'],
    ['see www.example.com', 'spam'],
    ['Saturn again', 'other'],
    ['Great but the sound is off', 'other'],
  ])('%s -> %s', (text, expected) => {
    expect(classifyComment(text)).toBe(expected);
  });

  it('spots comments the English rules cannot read', () => {
    expect(looksNonEnglish('¿Qué tan lejos está el planeta?')).toBe(true);
    expect(looksNonEnglish('چقدر زیباست این ویدیو')).toBe(true);
    expect(looksNonEnglish('How far is it?')).toBe(false);
  });

  it('only lets a model move a comment towards a person', () => {
    expect(strictestCategory('sensitive', 'thanks')).toBe('sensitive');
    expect(strictestCategory('question', 'criticism')).toBe('criticism');
    expect(strictestCategory('criticism', 'question')).toBe('criticism');
    expect(strictestCategory('other', 'question')).toBe('other');
  });
});
