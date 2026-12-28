import { continueAsNew, proxyActivities, sleep } from '@temporalio/workflow';
import { CommentsActivity } from '@gitroom/orchestrator/activities/comments.activity';

const { purgeComments } = proxyActivities<CommentsActivity>({
  startToCloseTimeout: '5 minutes',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 1,
    initialInterval: '1 minute',
  },
});

// Every 15 minutes: delete expired comment text. Always running (retention must
// not depend on a setting). Fixed id: one run only.
export async function commentsSweepWorkflowV100() {
  for (let i = 0; i < 96; i++) {
    try {
      await purgeComments();
    } catch (err) {
      /** retried on the next sweep */
    }
    await sleep('15 minutes');
  }
  return await continueAsNew<typeof commentsSweepWorkflowV100>();
}
