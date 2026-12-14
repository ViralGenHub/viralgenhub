import {
  continueAsNew,
  proxyActivities,
  sleep,
} from '@temporalio/workflow';
import { MediaRetentionActivity } from '@gitroom/orchestrator/activities/media.retention.activity';

const { runMediaRetention } = proxyActivities<MediaRetentionActivity>({
  startToCloseTimeout: '2 hour',
  retry: {
    maximumAttempts: 2,
    backoffCoefficient: 1,
    initialInterval: '15 minutes',
  },
});

// Media retention and quota policy: once a day. Started by
// InfiniteWorkflowRegister with a fixed id (one run at a time). A failed day is
// caught so the loop never ends; every step is idempotent and capped per run.
export async function mediaRetentionWorkflow() {
  for (let day = 0; day < 7; day++) {
    try {
      await runMediaRetention();
    } catch (err) {
      /** retried tomorrow */
    }
    await sleep('1 day');
  }

  // keep the history small
  return await continueAsNew<typeof mediaRetentionWorkflow>();
}
