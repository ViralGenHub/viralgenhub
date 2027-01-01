import {
  HttpException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import { OverviewService } from '@gitroom/nestjs-libraries/database/prisma/organizations/overview.service';
import { OverviewRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/overview.repository';
import { SecurityService } from '@gitroom/nestjs-libraries/database/prisma/security/security.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import { IdeaRepository } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.repository';
import { IdeaService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.service';
import { sameTopic } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.similar';
import { GetWorkspaceIdeasDto } from '@gitroom/nestjs-libraries/dtos/ideas/idea.dto';

const SISTER_DAYS = 14;
const COPY_SOURCE = 'workspace';

export type IdeaUser = {
  id: string;
  isSuperAdmin?: boolean | null;
  twoFactorEnabledAt?: Date | null;
};

export type SisterWarning = { workspaceName: string; topic: string };

const norm = (s: string | null | undefined) =>
  (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

// Ideas across the workspaces of the signed-in user. Which workspaces those are
// is worked out from the database on every call; an id sent by the client is
// only ever looked up inside that set, so a workspace outside it and one that
// does not exist get the same answer.
@Injectable()
export class IdeaWorkspacesService {
  constructor(
    private _ideaService: IdeaService,
    private _ideaRepository: IdeaRepository,
    private _overviewService: OverviewService,
    private _overviewRepository: OverviewRepository,
    private _securityService: SecurityService,
    private _engineFeatures: EngineFeatures
  ) {}

  // active membership (the Overview check), Ideas switched on for that
  // workspace, and its two-factor rule met: the sign-in middleware only applies
  // that rule to the workspace the session is in
  async allowed(user: IdeaUser) {
    const orgs = await this._overviewService.getMemberOrgs(user.id);
    const out: typeof orgs = [];
    for (const org of orgs) {
      if (!this._engineFeatures.isEnabled('ideas', org as any, user)) {
        continue;
      }
      if (
        org.requireTwoFactorSince &&
        (await this._securityService.policyFor(user, org)).blocked
      ) {
        continue;
      }
      out.push(org);
    }
    return out;
  }

  private pick<T extends { id: string }>(orgs: T[], id: string) {
    const org = orgs.find((o) => o.id === id);
    if (!org) {
      throw new NotFoundException({ code: 'workspace_not_found' });
    }
    return org;
  }

  async require(user: IdeaUser, workspaceId: string) {
    return this.pick(await this.allowed(user), workspaceId);
  }

  async workspaces(user: IdeaUser, now = new Date()) {
    const orgs = await this.allowed(user);
    const counts = await this._overviewRepository.newIdeaCounts(
      orgs.map((o) => o.id),
      now
    );
    return {
      workspaces: orgs.map((o) => ({
        id: o.id,
        name: o.name,
        newIdeas: counts.get(o.id) || 0,
      })),
    };
  }

  async list(user: IdeaUser, q: GetWorkspaceIdeasDto) {
    const orgs = await this.allowed(user);
    const scope = q.workspace ? [this.pick(orgs, q.workspace)] : orgs;
    const ids = scope.map((o) => o.id);
    if (
      !ids.length ||
      (q.cursor && !(await this._ideaRepository.isInOrgs(ids, q.cursor)))
    ) {
      return { ideas: [], nextCursor: null };
    }
    await this._ideaService.syncStatusAcross(ids);
    const { ideas, nextCursor } = await this._ideaService.page(
      (f) => this._ideaRepository.listAcross(ids, f),
      {
        status: q.status,
        feedback: q.feedback,
        changedSince: q.changedSince ? new Date(q.changedSince) : undefined,
        sort: q.sort,
        cursor: q.cursor,
        limit: q.limit || 100,
      },
      q.platform
    );
    const recent = await this.recent(orgs);
    const names = new Map(orgs.map((o) => [o.id, o.name]));
    const marked = await this._ideaService.withDraftMedia(ids, ideas);
    return {
      ideas: marked.map(({ organizationId, ...idea }) => ({
        ...idea,
        workspaceId: organizationId,
        workspaceName: names.get(organizationId)!,
        warning: this.warningFor({ ...idea, organizationId }, recent),
      })),
      nextCursor,
    };
  }

  // ---- sister-brand warning ------------------------------------------------

  private async recent(
    orgs: { id: string; name: string }[],
    now = new Date()
  ) {
    if (orgs.length < 2) {
      return [];
    }
    const names = new Map(orgs.map((o) => [o.id, o.name]));
    const rows = await this._ideaRepository.listRecentlyWorkedOn(
      orgs.map((o) => o.id),
      dayjs(now).subtract(SISTER_DAYS, 'day').toDate()
    );
    return rows.map((r) => ({
      organizationId: r.organizationId,
      topic: r.topic,
      workspaceName: names.get(r.organizationId)!,
    }));
  }

  // only an idea that can still be approved is worth warning about
  private warningFor(
    idea: { organizationId: string; topic: string; status: string },
    recent: (SisterWarning & { organizationId: string })[]
  ): SisterWarning | null {
    if (idea.status !== 'NEW' && idea.status !== 'APPROVED') {
      return null;
    }
    const hit = recent.find(
      (r) =>
        r.organizationId !== idea.organizationId &&
        sameTopic(r.topic, idea.topic)
    );
    return hit
      ? { workspaceName: hit.workspaceName, topic: hit.topic }
      : null;
  }

  // warnings for the open ideas of one workspace, keyed by idea id: used by
  // the "This workspace" view, whose own list route is left as it was
  async warnings(user: IdeaUser, workspaceId: string) {
    const orgs = await this.allowed(user);
    this.pick(orgs, workspaceId);
    const recent = await this.recent(orgs);
    const warnings: Record<string, SisterWarning> = {};
    if (!recent.length) {
      return { warnings };
    }
    for (const status of ['new', 'approved']) {
      const rows = await this._ideaRepository.list(workspaceId, {
        status,
        limit: 100,
      });
      for (const row of rows) {
        const w = this.warningFor(
          { ...row, organizationId: workspaceId },
          recent
        );
        if (w) {
          warnings[row.id] = w;
        }
      }
    }
    return { warnings };
  }

  async warning(user: IdeaUser, workspaceId: string, ideaId: string) {
    const orgs = await this.allowed(user);
    const idea = await this._ideaService.get(workspaceId, ideaId);
    return this.warningFor(
      { ...idea, organizationId: workspaceId },
      await this.recent(orgs)
    );
  }

  // ---- send to another workspace -------------------------------------------

  // A new, unscored idea in the target workspace. Only our own words and the
  // target platform names travel: nothing that came from, or was worked out
  // from, the source video (so the 30-day YouTube clean-up never applies to a
  // copy). One copy per original per workspace, however it gets there.
  // Not done yet: rewriting the words in the target brand's voice.
  async send(
    user: IdeaUser,
    fromId: string,
    ideaId: string,
    targetId: string,
    now = new Date()
  ) {
    const orgs = await this.allowed(user);
    const from = this.pick(orgs, fromId);
    const target = this.pick(orgs, targetId);
    if (from.id === target.id) {
      throw new HttpException({ code: 'same_workspace' }, 400);
    }
    const idea = await this._ideaService.get(from.id, ideaId);
    const origin = (idea.provenance as any)?.origin;
    // ids only: the target's members may not know the origin workspace
    const root =
      origin?.type === 'workspace_copy'
        ? origin
        : {
            type: 'workspace_copy',
            workspaceId: from.id,
            ideaId: idea.id,
          };
    // sent back to where it started: the original is already there
    if (
      root.workspaceId === target.id &&
      (await this._ideaRepository.getById(target.id, root.ideaId))
    ) {
      return { id: root.ideaId as string, workspaceId: target.id, existing: true };
    }
    const externalId = `copy:${root.ideaId}`;
    const done = (id: string, existing: boolean) => ({
      id,
      workspaceId: target.id,
      existing,
    });
    const existing = await this._ideaRepository.getByExternalId(
      target.id,
      externalId
    );
    if (existing) {
      if (existing.deletedAt) {
        await this._ideaRepository.update(
          target.id,
          existing.id,
          { deletedAt: null, status: 'NEW', statusChangedAt: now },
          true
        );
        return done(existing.id, false);
      }
      return done(existing.id, true);
    }

    // a topic or claim that just repeats the source's title is not ours
    const hook = norm(idea.sourceHook);
    const claim = hook && norm(idea.claim) === hook ? null : idea.claim;
    const topic = hook && norm(idea.topic) === hook ? claim : idea.topic;
    if (!topic) {
      throw new UnprocessableEntityException({ code: 'nothing_to_send' });
    }

    try {
      const created = await this._ideaRepository.create({
        organizationId: target.id,
        externalId,
        status: 'NEW',
        topic,
        claim,
        sourcePlatform: COPY_SOURCE,
        formatClass: idea.formatClass,
        targetPlatforms: ((idea.targetPlatforms as any[]) || []).map((t) => ({
          platform: t?.platform,
          transferProb: null,
          n: 0,
          note: '',
        })) as Prisma.InputJsonValue,
        why: [],
        provenance: { origin: root, generated_at: now.toISOString() },
      });
      return done(created.id, false);
    } catch (err) {
      // two sends at once: (organizationId, externalId) is unique
      if ((err as any)?.code !== 'P2002') {
        throw err;
      }
      const row = await this._ideaRepository.getByExternalId(
        target.id,
        externalId
      );
      return done(row!.id, true);
    }
  }
}
