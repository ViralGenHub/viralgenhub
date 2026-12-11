import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { MediaRetentionService } from './media.retention.service';

// Runs BEFORE multer starts reading a multipart upload (guards run before
// interceptors), so a full library is refused with the friendly 413 before the
// transfer, using the request's Content-Length as the size. When the length is
// missing or wrong, MediaService.saveFile checks the real size afterwards and
// removes the file again.
@Injectable()
export class MediaQuotaGuard implements CanActivate {
  constructor(private _retention: MediaRetentionService) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const org = req.org;
    if (!org?.id) {
      return true;
    }
    const length = Number(req.headers?.['content-length']) || 0;
    await this._retention.assertCanStore(org.id, length);
    return true;
  }
}
