import { BrandVoiceRepository } from './brand.voice.repository';
import { BrandVoiceService } from './brand.voice.service';
import { fakeTable, repo } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.test.fakes';

const make = () => {
  const table = fakeTable([], [['organizationId']]);
  return { table, service: new BrandVoiceService(new BrandVoiceRepository(repo('brandVoice', table))) };
};

describe('brand voice', () => {
  it('is kept and read per workspace', async () => {
    const { service } = make();
    await service.save('o1', 'u1', { voice: 'Warm.', facts: ['We post on Fridays.'], avoid: ['prices'] });
    expect(await service.forPrompt('o1')).toEqual({ voice: 'Warm.', facts: ['We post on Fridays.'], avoid: ['prices'] });
    expect(await service.forPrompt('o2')).toBeNull();
    await service.save('o2', 'u2', { facts: ['Other fact.'] });
    expect((await service.get('o1')).facts).toEqual(['We post on Fridays.']);
  });

  it('trims what is saved', async () => {
    const { service } = make();
    const out = await service.save('o1', 'u1', {
      voice: 'v'.repeat(900),
      facts: [...Array(40).fill(' a \n fact '), ''],
      avoid: ['t'.repeat(200), '   '],
    });
    expect(out.voice).toHaveLength(600);
    expect(out.facts).toHaveLength(30);
    expect(out.facts[0]).toBe('a fact');
    expect(out.avoid).toEqual(['t'.repeat(80)]);
  });

  it('counts an emptied record as nothing saved', async () => {
    const { service } = make();
    await service.save('o1', 'u1', { voice: ' ', facts: [], avoid: [] });
    expect(await service.forPrompt('o1')).toBeNull();
  });
});
