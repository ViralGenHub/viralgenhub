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

// one attempt only: a repeated activity must never mean a repeated reply
const { runAutoReplies } = proxyActivities<CommentsActivity>({
  startToCloseTimeout: '10 minutes',
  retry: { maximumAttempts: 1 },
});

// Every 15 minutes: delete expired comment text, then automatic replies. Always running (retention must
// not depend on a setting). Fixed id: one run only.
export async function commentsSweepWorkflowV100() {
  for (let i = 0; i < 96; i++) {
    try {
      await purgeComments();
    } catch (err) {
      /** retried on the next sweep */
    }
    try {
      await runAutoReplies();
    } catch (err) {
      /** next sweep */
    }
    await sleep('15 minutes');
  }
  return await continueAsNew<typeof commentsSweepWorkflowV100>();
}
