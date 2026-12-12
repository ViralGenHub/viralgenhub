import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { OutcomesService } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcomes.service';

@Injectable()
@Activity()
export class OutcomesActivity {
  constructor(private _outcomesService: OutcomesService) {}

  // The (post, age) pairs that are due: at most `limit`, and at most 25 per
  // provider so one platform's quota is never drained by one sweep.
  @ActivityMethod()
  async findDueOutcomes(limit: number) {
    return this._outcomesService.findDue(limit);
  }

  // One snapshot of a post at an age. Provider failures are recorded as an
  // ERROR row inside the service, they do not fail the activity.
  @ActivityMethod()
  async snapshotOutcome(postId: string, ageHours: number) {
    return this._outcomesService.snapshot(postId, ageHours);
  }
}
