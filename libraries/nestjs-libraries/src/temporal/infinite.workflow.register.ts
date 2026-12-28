import { Global, Injectable, Module, OnModuleInit } from '@nestjs/common';
import { TemporalService } from 'nestjs-temporal-core';

@Injectable()
export class InfiniteWorkflowRegister implements OnModuleInit {
  constructor(private _temporalService: TemporalService) {}

  async onModuleInit(): Promise<void> {
    if (!!process.env.RUN_CRON) {
      try {
        await this._temporalService.client
          ?.getRawClient()
          ?.workflow?.start('missingPostWorkflow', {
            workflowId: 'missing-post-workflow',
            taskQueue: 'main',
          });
      } catch (err) {}
    }

    // Account deletion (#393): the daily purge of deleted accounts'
    // workspaces runs whether or not RUN_CRON is set (the privacy policy
    // promises it). The fixed workflow id keeps it to one run; starting it
    // again while it runs fails and is ignored. ACCOUNT_PURGE=off stops it
    // from being started.
    if (process.env.ACCOUNT_PURGE !== 'off') {
      try {
        await this._temporalService.client
          ?.getRawClient()
          ?.workflow?.start('accountPurgeWorkflow', {
            workflowId: 'account-purge-workflow',
            taskQueue: 'main',
          });
      } catch (err) {}
    }

    // YouTube 30-day rule: the daily clean-up of stored idea data. Always
    // started (the API terms require it); the fixed id keeps it to one run.
    try {
      await this._temporalService.client
        ?.getRawClient()
        ?.workflow?.start('ideaPurgeWorkflow', {
          workflowId: 'idea-purge-workflow',
          taskQueue: 'main',
        });
    } catch (err) {}

    // Media retention and quota (11 Dec 2026): the daily expiry of published
    // media. Starts in dry-run (logs only, deletes nothing) unless
    // MEDIA_RETENTION_MODE=on; =off stops it from being started.
    if ((process.env.MEDIA_RETENTION_MODE || 'dry-run') !== 'off') {
      try {
        await this._temporalService.client
          ?.getRawClient()
          ?.workflow?.start('mediaRetentionWorkflow', {
            workflowId: 'media-retention-workflow',
            taskQueue: 'main',
          });
      } catch (err) {}
    }

    // Comments: deletes stored comment text after 30 days. Always started.
    try {
      await this._temporalService.client
        ?.getRawClient()
        ?.workflow?.start('commentsSweepWorkflowV100', {
          workflowId: 'comments-sweep',
          taskQueue: 'main',
        });
    } catch (err) {}

    // Results: the outcome sweeper (1 h / 24 h / 72 h / 7 d numbers per
    // published post). Off unless OUTCOMES_SWEEP=on; it only reads the
    // organizations in ENGINE_UI_ORGS. Fixed id: one run only.
    if (process.env.OUTCOMES_SWEEP === 'on') {
      try {
        await this._temporalService.client
          ?.getRawClient()
          ?.workflow?.start('outcomesSweepWorkflowV100', {
            workflowId: 'outcomes-sweep',
            taskQueue: 'main',
          });
      } catch (err) {}
    }
  }
}

@Global()
@Module({
  imports: [],
  controllers: [],
  providers: [InfiniteWorkflowRegister],
  get exports() {
    return this.providers;
  },
})
export class InfiniteWorkflowRegisterModule {}
