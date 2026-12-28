import {
  continueAsNew,
  proxyActivities,
  sleep,
} from '@temporalio/workflow';
import { IdeaPurgeActivity } from '@gitroom/orchestrator/activities/idea.purge.activity';

const { purgeStaleIdeas } = proxyActivities<IdeaPurgeActivity>({
  startToCloseTimeout: '30 minute',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 1,
    initialInterval: '5 minutes',
  },
});

// YouTube 30-day rule: once a day, clear the source data of ideas the engine
// has not synced for 30 days. Started by InfiniteWorkflowRegister with a fixed
// id. A failed day is retried the next day: the failure is caught so the loop
// never ends, and a purged row is not purged again.
export async function ideaPurgeWorkflow() {
  for (let day = 0; day < 7; day++) {
    try {
      await purgeStaleIdeas();
    } catch (err) {
      /** retried tomorrow */
    }
    await sleep('1 day');
  }

  // keep the history small
  return await continueAsNew<typeof ideaPurgeWorkflow>();
}
