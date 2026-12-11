import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { MediaRetentionService } from '@gitroom/nestjs-libraries/media-retention/media.retention.service';

@Injectable()
@Activity()
export class MediaRetentionActivity {
  constructor(private _retention: MediaRetentionService) {}

  // Daily: expires published media 30 days after its last published use,
  // finishes leftover file removals, fills in missing sizes and reports
  // orphan objects. MEDIA_RETENTION_MODE decides (off | dry-run | on).
  @ActivityMethod()
  async runMediaRetention() {
    return this._retention.runDaily();
  }
}
