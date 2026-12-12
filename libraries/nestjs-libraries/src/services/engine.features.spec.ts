import {
  engineUiForSelf,
  isEngineFeatureEnabled,
} from './engine.features';

const ENV = { ...process.env };
afterEach(() => {
  process.env = { ...ENV };
});

describe('EngineFeatures gate', () => {
  it('staff mode: only orgs in ENGINE_UI_ORGS and superadmins', () => {
    process.env.ENGINE_UI_ORGS = 'org1, org2';
    expect(isEngineFeatureEnabled('ideas', { id: 'org1' })).toBe(true);
    expect(isEngineFeatureEnabled('ideas', { id: 'org3' })).toBe(false);
    expect(isEngineFeatureEnabled('ideas', { id: 'org3' }, { isSuperAdmin: true })).toBe(true);
  });

  it('ENGINE_UI_ORGS is separate from PREVIEW_ORGS; PREVIEW_ORGS is only the fallback when unset', () => {
    process.env.PREVIEW_ORGS = 'orgP';
    process.env.ENGINE_UI_ORGS = 'orgE';
    expect(isEngineFeatureEnabled('ideas', { id: 'orgP' })).toBe(false);
    delete process.env.ENGINE_UI_ORGS;
    expect(isEngineFeatureEnabled('ideas', { id: 'orgP' })).toBe(true);
  });

  it('a missing org is never enabled', () => {
    expect(isEngineFeatureEnabled('ideas', null, { isSuperAdmin: true })).toBe(false);
  });

  it('tiers mode follows the plan flags (Creator+ for ideas, FREE locked)', () => {
    process.env.ENGINE_UI_ORGS = '';
    process.env.ENGINE_UI_MODE = 'tiers';
    const free = { id: 'o', subscription: { subscriptionTier: 'FREE' } };
    const creator = { id: 'o', subscription: { subscriptionTier: 'STANDARD' } };
    expect(isEngineFeatureEnabled('ideas', free)).toBe(false);
    expect(isEngineFeatureEnabled('ideas', creator)).toBe(true);
    expect(isEngineFeatureEnabled('overview', creator)).toBe(false);
    expect(isEngineFeatureEnabled('autopilot_schedule', creator)).toBe(false);
    expect(engineUiForSelf(free, {}).locked).toEqual({ ideas: true, results: true, brand: true });
  });

  it('staff mode has no locked block in the self payload', () => {
    process.env.ENGINE_UI_ORGS = 'o';
    expect(engineUiForSelf({ id: 'o' }, {})).toEqual({ ideas: true, results: true, brand: true });
  });
});
