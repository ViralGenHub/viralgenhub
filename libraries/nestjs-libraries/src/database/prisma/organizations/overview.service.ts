import { Injectable } from '@nestjs/common';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { engineUiOrgs } from '@gitroom/nestjs-libraries/services/engine.features';
import { OverviewRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/overview.repository';

export interface OverviewRow {
  id: string;
  name: string;
  plan: string;
  channels: number;
  disconnectedChannels: number;
  nextScheduledAt: string | null;
  publishedLast7Days: number;
  failedLast24Hours: number;
  drafts: number;
  newIdeas: number;
  ownWinsLast7Days: number;
}

export interface OverviewResponse {
  workspaces: OverviewRow[];
}

@Injectable()
export class OverviewService {
  constructor(
    private _organizationRepository: OrganizationRepository,
    private _overviewRepository: OverviewRepository
  ) {}

  // Visible to a platform admin, or from a workspace listed in ENGINE_UI_ORGS
  // (falls back to PREVIEW_ORGS), and only when the user belongs to 2+ workspaces.
  isAllowed(
    user: { isSuperAdmin?: boolean | null },
    currentOrgId: string | undefined,
    workspaceCount: number
  ) {
    if (workspaceCount < 2) {
      return false;
    }
    return (
      !!user.isSuperAdmin ||
      (!!currentOrgId && engineUiOrgs().includes(currentOrgId))
    );
  }

  // Only workspaces the user is an active member of: getOrgsByUserId already
  // filters on membership, and a disabled membership is dropped here.
  async getMemberOrgs(userId: string) {
    const orgs = await this._organizationRepository.getOrgsByUserId(userId);
    return orgs.filter((o) => o.users?.[0] && !o.users[0].disabled);
  }

  async canView(
    user: { id: string; isSuperAdmin?: boolean | null },
    currentOrgId?: string
  ) {
    const orgs = await this.getMemberOrgs(user.id);
    return this.isAllowed(user, currentOrgId, orgs.length);
  }

  async getOverview(userId: string, now = new Date()): Promise<OverviewResponse> {
    const orgs = await this.getMemberOrgs(userId);
    const counts = await this._overviewRepository.getCounts(
      orgs.map((o) => o.id),
      now
    );
    return {
      workspaces: orgs.map((o) => ({
        id: o.id,
        name: o.name,
        plan: o.subscription?.subscriptionTier || 'FREE',
        channels: counts.channelsTotal.get(o.id) || 0,
        disconnectedChannels: counts.channelsDisconnected.get(o.id) || 0,
        nextScheduledAt: counts.nextScheduled.get(o.id)?.toISOString() || null,
        publishedLast7Days: counts.published7d.get(o.id) || 0,
        failedLast24Hours: counts.failed24h.get(o.id) || 0,
        drafts: counts.drafts.get(o.id) || 0,
        newIdeas: counts.newIdeas.get(o.id) || 0,
        ownWinsLast7Days: counts.ownWins7d.get(o.id) || 0,
      })),
    };
  }
}
