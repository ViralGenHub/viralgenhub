import { EngineFeatures } from './engine.features';

describe('EngineFeatures', () => {
  const prev = { ...process.env };
  afterEach(() => {
    process.env = { ...prev };
  });

  it('is off for everyone when ENGINE_UI_ORGS is unset (PREVIEW_ORGS does not count)', () => {
    delete process.env.ENGINE_UI_ORGS;
    process.env.PREVIEW_ORGS = 'o1';
    expect(new EngineFeatures().isEnabled('results', { id: 'o1' })).toBe(false);
  });

  it('is on for listed organizations only', () => {
    process.env.ENGINE_UI_ORGS = ' o1 , o2 ';
    const f = new EngineFeatures();
    expect(f.isEnabled('results', { id: 'o1' })).toBe(true);
    expect(f.isEnabled('results', { id: 'o3' })).toBe(false);
    expect(f.isEnabled('results', null)).toBe(false);
  });

  it('super admins always pass', () => {
    delete process.env.ENGINE_UI_ORGS;
    expect(
      new EngineFeatures().isEnabled('results', { id: 'x' }, { isSuperAdmin: true })
    ).toBe(true);
  });
});
