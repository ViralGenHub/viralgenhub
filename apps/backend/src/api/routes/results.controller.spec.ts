import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/database/prisma/outcomes/outcomes.service', () => ({
  OutcomesService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/outcomes/followups.service', () => ({
  FollowupsService: class {},
}));

import { ResultsController } from './results.controller';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';

const make = () => {
  const outcomes: any = {
    getResults: jest.fn().mockResolvedValue({ posts: [] }),
    getWins: jest.fn().mockResolvedValue({ wins: [] }),
  };
  const followups: any = { create: jest.fn().mockResolvedValue({}) };
  return {
    outcomes,
    followups,
    controller: new ResultsController(outcomes, followups, new EngineFeatures()),
  };
};

describe('ResultsController', () => {
  const prev = { ...process.env };
  afterEach(() => {
    process.env = { ...prev };
  });

  it('answers 403 engine_feature_off on every route when the org is not listed', () => {
    delete process.env.ENGINE_UI_ORGS;
    const { controller, outcomes, followups } = make();
    const org: any = { id: 'o1' };
    const user: any = { isSuperAdmin: false };
    const calls = [
      () => controller.getResults(org, user, {} as any),
      () => controller.getWins(org, user, {} as any),
      () => controller.createFollowup(org, user, 'p1', { kind: 'repeat', days: 7 }),
    ];
    for (const call of calls) {
      try {
        call();
        throw new Error('should have thrown');
      } catch (e: any) {
        expect(e.getStatus()).toBe(403);
        expect(e.getResponse()).toEqual({ code: 'engine_feature_off' });
      }
    }
    expect(outcomes.getResults).not.toHaveBeenCalled();
    expect(followups.create).not.toHaveBeenCalled();
  });

  it('uses the session org, never one from the query, for any role', () => {
    process.env.ENGINE_UI_ORGS = 'o1';
    const { controller, outcomes, followups } = make();
    controller.getResults({ id: 'o1' } as any, { isSuperAdmin: false } as any, {
      customer: 'c',
    } as any);
    controller.createFollowup(
      { id: 'o1' } as any,
      { isSuperAdmin: false } as any,
      'p1',
      { kind: 'sequel_idea' }
    );
    expect(outcomes.getResults.mock.calls[0][0]).toBe('o1');
    expect(followups.create.mock.calls[0][0]).toBe('o1');
  });
});
