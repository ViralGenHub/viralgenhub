import { checkYoutubeUpload, pacificDay, recordYoutubeUsage, youtubeQuotaUsage } from './youtube.quota';

const fake = () => {
  const m = new Map<string, number>();
  return {
    m,
    incrby: async (k: string, n: number) => { m.set(k, (m.get(k) || 0) + n); return m.get(k)!; },
    expire: async () => 1,
    get: async (k: string) => (m.has(k) ? String(m.get(k)) : null),
  };
};
const T = new Date('2026-12-07T20:00:00Z');

describe('YouTube quota meter', () => {
  afterEach(() => { for (const k of Object.keys(process.env)) if (k.startsWith('YT_')) delete process.env[k]; });

  it('uses the Pacific day, with the reset at Pacific midnight (winter and summer)', () => {
    expect(pacificDay(new Date('2026-12-08T07:59:00Z'))).toBe('2026-12-07');
    expect(pacificDay(new Date('2026-12-08T08:00:00Z'))).toBe('2026-12-08');
    expect(pacificDay(new Date('2027-06-02T06:59:00Z'))).toBe('2027-06-01');
    expect(pacificDay(new Date('2027-06-02T07:00:00Z'))).toBe('2027-06-02');
  });

  it('allows an upload when nothing is used and counts it', async () => {
    const r = fake();
    expect((await checkYoutubeUpload(r, 'o1', false, T)).ok).toBe(true);
    const u = await recordYoutubeUsage(r, 'o1', { uploads: 1, units: 1 }, T);
    expect(u).toMatchObject({ uploads: 1, units: 1, alert: false });
  });

  it('caps one organisation at its fair share (80 uploads share 10% = 50 max, min 5)', async () => {
    const r = fake();
    process.env.YT_ORG_SHARE = '0.01'; // 8 of 800
    for (let i = 0; i < 8; i++) await recordYoutubeUsage(r, 'o1', { uploads: 1, units: 1 }, T);
    const d = await checkYoutubeUpload(r, 'o1', false, T);
    expect(d).toMatchObject({ ok: false, reason: 'org' });
    expect((d as any).message).toMatch(/midnight Pacific/);
    expect((await checkYoutubeUpload(r, 'o2', false, T)).ok).toBe(true); // another org is unaffected
    expect((await checkYoutubeUpload(r, 'o1', true, T)).ok).toBe(true); // exempt company workspace
  });

  it('refuses when the day-wide upload bucket is full', async () => {
    const r = fake();
    process.env.YT_DAILY_UPLOADS = '3';
    for (let i = 0; i < 3; i++) await recordYoutubeUsage(r, `o${i}`, { uploads: 1, units: 1 }, T);
    expect(await checkYoutubeUpload(r, 'o9', true, T)).toMatchObject({ ok: false, reason: 'uploads' });
  });

  it('refuses when the units bucket would overflow', async () => {
    const r = fake();
    process.env.YT_DAILY_DEFAULT_UNITS = '100';
    await recordYoutubeUsage(r, 'o1', { units: 100 }, T);
    expect(await checkYoutubeUpload(r, 'o1', true, T)).toMatchObject({ ok: false, reason: 'units' });
  });

  it('alerts once per day at 80% and not again', async () => {
    const r = fake();
    process.env.YT_DAILY_UPLOADS = '10';
    let alerts = 0;
    for (let i = 0; i < 10; i++) if ((await recordYoutubeUsage(r, 'o1', { uploads: 1, units: 1 }, T)).alert) alerts++;
    expect(alerts).toBe(1);
    // a new Pacific day alerts again
    const next = new Date('2026-12-08T20:00:00Z');
    let a2 = 0;
    for (let i = 0; i < 9; i++) if ((await recordYoutubeUsage(r, 'o1', { uploads: 1 }, next)).alert) a2++;
    expect(a2).toBe(1);
  });

  it('never blocks posting if Redis is down', async () => {
    const bad = { incrby: async () => { throw new Error('x'); }, expire: async () => 0, get: async () => { throw new Error('x'); } };
    expect((await checkYoutubeUpload(bad as any, 'o1', false, T)).ok).toBe(true);
    expect((await recordYoutubeUsage(bad as any, 'o1', { uploads: 1 }, T)).alert).toBe(false);
  });

  it('reports usage', async () => {
    const r = fake();
    await recordYoutubeUsage(r, 'o1', { uploads: 2, units: 52 }, T);
    expect(await youtubeQuotaUsage(r, T)).toMatchObject({ units: 52, uploads: 2, unitsLimit: 16000, uploadsLimit: 800 });
  });
});
