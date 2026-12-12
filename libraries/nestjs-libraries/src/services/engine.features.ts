import { Injectable } from '@nestjs/common';
import { envList } from '@gitroom/nestjs-libraries/services/env.list';

export type EngineFeature =
  | 'overview'
  | 'ideas'
  | 'results'
  | 'brand'
  | 'autopilot_schedule';

// One place that decides whether an engine screen or route is on.
// Mode "staff" (ENGINE_UI_MODE=staff, the default): on for the organizations in
// ENGINE_UI_ORGS (comma list of organization ids, separate from PREVIEW_ORGS so
// provider previews and engine screens switch independently) and for super
// admins. The plan-based "tiers" mode is not built yet, it behaves like staff.
@Injectable()
export class EngineFeatures {
  mode(): 'staff' | 'tiers' {
    return process.env.ENGINE_UI_MODE === 'tiers' ? 'tiers' : 'staff';
  }

  staffOrgIds(): string[] {
    return envList('ENGINE_UI_ORGS');
  }

  isEnabled(
    _feature: EngineFeature,
    org?: { id: string } | null,
    user?: { isSuperAdmin?: boolean } | null
  ): boolean {
    if (user?.isSuperAdmin) {
      return true;
    }
    return !!org?.id && this.staffOrgIds().includes(org.id);
  }
}
