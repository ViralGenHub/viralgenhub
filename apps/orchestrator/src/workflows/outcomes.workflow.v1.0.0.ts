import { continueAsNew, proxyActivities, sleep } from '@temporalio/workflow';
import { OutcomesActivity } from '@gitroom/orchestrator/activities/outcomes.activity';

const { findDueOutcomes, snapshotOutcome } = proxyActivities<OutcomesActivity>({
  startToCloseTimeout: '5 minutes',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 1,
    initialInterval: '1 minute',
  },
});

// Results: every 15 minutes, snapshot the published posts that just reached
// 1 h, 24 h, 72 h or 7 d. Started by InfiniteWorkflowRegister with a fixed id
// (OUTCOMES_SWEEP=on). A failed sweep or snapshot is caught so the loop never
// ends; the work is idempotent (unique post + age).
export async function outcomesSweepWorkflowV100() {
  for (let i = 0; i < 96; i++) {
    try {
      const due = await findDueOutcomes(100);
      for (const { postId, ageHours } of due) {
        try {
          await snapshotOutcome(postId, ageHours);
        } catch (err) {
          /** retried on the next sweep */
        }
      }
    } catch (err) {
      /** retried on the next sweep */
    }
    await sleep('15 minutes');
  }

  // keep the history small
  return await continueAsNew<typeof outcomesSweepWorkflowV100>();
}
