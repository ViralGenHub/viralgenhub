import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
  UseGuards,
} from '@nestjs/common';
import { SecurityService } from '@gitroom/nestjs-libraries/database/prisma/security/security.service';

// Security phase B5a: sensitive actions (rotate the API key, delete the account,
// change billing, change team members, turn 2FA off) need the user to have
// re-proved who they are in the last 10 minutes (the sign-in counts). When
// they have not, the reply is a 403 with a code the frontend turns into a
// "confirm it is you" dialog, then retries the request.
export const STEP_UP_REQUIRED_CODE = 'STEP_UP_REQUIRED';

@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(private _securityService: SecurityService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    if (!(await this._securityService.isStepUpFresh(request.sessionKey))) {
      throw new HttpException(
        {
          code: STEP_UP_REQUIRED_CODE,
          msg: 'Confirm it is you to continue.',
        },
        403
      );
    }
    return true;
  }
}

export const RequireStepUp = () => UseGuards(StepUpGuard);
