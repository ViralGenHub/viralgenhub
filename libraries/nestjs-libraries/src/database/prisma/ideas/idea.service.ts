import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { CreationMethod, Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { sanitizePostContent } from '@gitroom/helpers/utils/sanitize.post.content';
import {
  IdeaListFilter,
  IdeaRepository,
  IdeaRow,
} from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.repository';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { SetsService } from '@gitroom/nestjs-libraries/database/prisma/sets/sets.service';
import { SignatureService } from '@gitroom/nestjs-libraries/database/prisma/signatures/signature.service';
import { providersForPlatform } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.platform.map';
import { IdeaContractV1Dto } from '@gitroom/nestjs-libraries/dtos/ideas/idea.contract.v1.dto';
import {
  ApproveIdeaDto,
  GetIdeasDto,
  UpdateIdeaDto,
} from '@gitroom/nestjs-libraries/dtos/ideas/idea.dto';

const IDEA_TAG_COLOR = '#612bd3';
const YOUTUBE_RETENTION_DAYS = 30;
const PURGE_BATCH = 100;
const PLATFORM_SCAN_PAGE = 200;
const APPROVE_LOCK_SECONDS = 120;
const PURGED_TOPIC = 'Idea from a YouTube video';

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const norm = (s: string | null | undefined) =>
  (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

// Our draft text is never the source's own caption. Older engine data used the
// source caption as the claim, so a claim equal to the hook gets a neutral
// starter instead.
export const starterText = (idea: {
  claim: string | null;
  topic: string;
  sourceHook?: string | null;
}) => {
  const claim = (idea.claim || '').trim();
  if (claim && idea.sourceHook && norm(claim) === norm(idea.sourceHook)) {
    return `Write our angle on: ${idea.topic}`;
  }
  return claim || idea.topic;
};

// What is left of a YouTube idea after 30 days without a sync: every field that
// came from the API, or was worked out from it, goes. Our own topic and claim
// stay unless they are the source's title repeated.
export const purgedIdeaData = (
  idea: IdeaRow & { deletedAt?: Date | null },
  now: Date
): Prisma.IdeaUncheckedUpdateManyInput => {
  const hook = norm(idea.sourceHook);
  const provenance = (idea.provenance || {}) as Record<string, any>;
  return {
    sourceUrl: null,
    sourceChannel: null,
    sourceOutlier: null,
    sourcePercentile: null,
    sourcePublishedAt: null,
    sourceThumbnailUrl: null,
    sourceEmbedUrl: null,
    sourceHook: null,
    score: null,
    why: [],
    factors: Prisma.DbNull,
    analysis: Prisma.DbNull,
    sound: Prisma.DbNull,
    provenance: {
      ...(provenance.engine ? { engine: provenance.engine } : {}),
      ...(provenance.generated_at
        ? { generated_at: provenance.generated_at }
        : {}),
    },
    // the platform names are needed to approve; the odds came from view counts
    targetPlatforms: ((idea.targetPlatforms as any[]) || []).map((t) => ({
      platform: t?.platform,
      transferProb: null,
      n: 0,
      note: '',
    })),
    ...(hook && norm(idea.topic) === hook ? { topic: PURGED_TOPIC } : {}),
    ...(hook && norm(idea.claim) === hook ? { claim: null } : {}),
    // nothing of the user's in an untouched or dropped idea: off the board
    ...(!idea.deletedAt && (idea.status === 'NEW' || idea.status === 'DROPPED')
      ? { deletedAt: now }
      : {}),
  };
};

// Post.image is a JSON list kept as text
const postHasMedia = (post: { image: string | null }) => {
  const img = (post.image || '').trim();
  return !!img && img !== '[]' && img !== 'null';
};

export type IdeaUpsertResult = {
  id: string | null;
  externalId: string;
  action: 'created' | 'updated' | 'skipped';
  reason?: string;
};

@Injectable()
export class IdeaService {
  constructor(
    private _ideaRepository: IdeaRepository,
    private _postsService: PostsService,
    private _setsService: SetsService,
    private _signatureService: SignatureService
  ) {}

  // ---- reads -------------------------------------------------------------

  // sync = true only for the board (it moves ideas to Made / Posted); reads
  // from the public API and MCP never write
  async list(orgId: string, q: GetIdeasDto, sync = false) {
    if (sync) {
      await this.syncStatusFromPosts(orgId);
    }
    const limit = q.limit || 100;
    const filter: IdeaListFilter = {
      status: q.status,
      customerId: q.customer && q.customer !== 'all' ? q.customer : undefined,
      feedback: q.feedback,
      changedSince: q.changedSince ? new Date(q.changedSince) : undefined,
      sort: q.sort,
      cursor: q.cursor,
      limit,
    };
    const res = await this.page(
      (f) => this._ideaRepository.list(orgId, f),
      filter,
      q.platform
    );
    // the board only, like the status sync above
    return sync
      ? { ...res, ideas: await this.withDraftMedia([orgId], res.ideas) }
      : res;
  }

  // marks an approved idea whose draft is still words only
  async withDraftMedia<T extends IdeaRow>(
    orgIds: string[],
    ideas: T[]
  ): Promise<(T & { draftNeedsMedia?: boolean })[]> {
    const groups = ideas
      .filter((i) => i.status === 'APPROVED' && i.draftGroup)
      .map((i) => i.draftGroup!);
    if (!groups.length) {
      return ideas;
    }
    const posts = await this._ideaRepository.postsInGroups(orgIds, groups);
    return ideas.map((idea) => {
      const drafts = posts.filter((p) => p.group === idea.draftGroup);
      return idea.status === 'APPROVED' && drafts.length
        ? { ...idea, draftNeedsMedia: !drafts.some(postHasMedia) }
        : idea;
    });
  }

  // one page of whatever `read` returns, with the platform filter applied
  // before the limit. targetPlatforms is a Json array the database cannot match
  // ignoring case, so rows are read in pages until `limit` matching ideas (and
  // one more, to know whether there is a next page) are found or rows run out
  async page<T extends IdeaRow>(
    read: (f: IdeaListFilter) => Promise<T[]>,
    filter: IdeaListFilter,
    platformFilter?: string
  ): Promise<{ ideas: T[]; nextCursor: string | null }> {
    const platform = platformFilter?.toLowerCase();
    if (!platform) {
      const ideas = await read(filter);
      return {
        ideas,
        nextCursor:
          ideas.length === filter.limit ? ideas[ideas.length - 1].id : null,
      };
    }
    const found: T[] = [];
    let cursor = filter.cursor;
    while (found.length <= filter.limit) {
      const rows = await read({ ...filter, cursor, limit: PLATFORM_SCAN_PAGE });
      found.push(
        ...rows.filter((r) =>
          ((r.targetPlatforms as any[]) || []).some(
            (t) => String(t?.platform || '').toLowerCase() === platform
          )
        )
      );
      if (rows.length < PLATFORM_SCAN_PAGE) {
        break;
      }
      cursor = rows[rows.length - 1].id;
    }
    const ideas = found.slice(0, filter.limit);
    return {
      ideas,
      nextCursor:
        found.length > filter.limit ? ideas[ideas.length - 1].id : null,
    };
  }

  async get(orgId: string, id: string) {
    const idea = await this._ideaRepository.getById(orgId, id);
    if (!idea) {
      throw new NotFoundException({ code: 'idea_not_found' });
    }
    return idea;
  }

  // ---- ingestion (engine to VGH) -------------------------------------------

  async upsertContracts(
    orgId: string,
    contracts: IdeaContractV1Dto[]
  ): Promise<IdeaUpsertResult[]> {
    const results: IdeaUpsertResult[] = [];
    for (const c of contracts) {
      results.push(await this.upsertContract(orgId, c));
    }
    return results;
  }

  async upsertContract(
    orgId: string,
    c: IdeaContractV1Dto
  ): Promise<IdeaUpsertResult> {
    const existing = await this._ideaRepository.getByExternalId(orgId, c.id);
    const refreshed = {
      score: c.score,
      why: c.why as Prisma.InputJsonValue,
      factors: (c.factors ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      expiresAt: c.expires_at ? new Date(c.expires_at) : null,
      targetPlatforms: c.target_platforms.map((t) => ({
        platform: t.platform,
        transferProb: t.transfer_prob,
        n: t.n,
        note: t.note,
      })) as Prisma.InputJsonValue,
      sourceOutlier: c.source.outlier_score ?? null,
      sourcePercentile: c.source.percentile ?? null,
      provenance: c.provenance as unknown as Prisma.InputJsonValue,
      sound: (c.sound ?? Prisma.JsonNull) as unknown as Prisma.InputJsonValue,
      analysis: (c.analysis ?? Prisma.JsonNull) as unknown as Prisma.InputJsonValue,
      sourceThumbnailUrl: c.source.thumbnail_url || null,
      sourceEmbedUrl: c.source.embed_url || null,
      sourceHook: c.source.hook || null,
      lastSyncedAt: new Date(),
    };
    const sourceData = {
      sourceUrl: c.source.url,
      sourceChannel: c.source.channel,
      sourcePublishedAt: c.source.published
        ? new Date(c.source.published)
        : null,
    };

    if (existing) {
      if (existing.status !== 'NEW' && !existing.deletedAt) {
        // the board belongs to the user: once an idea has moved on (approved,
        // made, posted, dropped) the engine leaves topic, claim, score and
        // targets alone. The sync clock moves so the stale-purge does not take
        // it, so for YouTube the source data is renewed with it (30-day rule)
        const { score, expiresAt, targetPlatforms, ...apiData } = refreshed;
        await this._ideaRepository.update(
          orgId,
          existing.id,
          c.source.platform.toLowerCase() === 'youtube'
            ? { ...apiData, ...sourceData }
            : { lastSyncedAt: refreshed.lastSyncedAt }
        );
        return {
          id: existing.id,
          externalId: c.id,
          action: 'skipped',
          reason:
            existing.status === 'DROPPED' ? 'dropped_by_user' : 'already_actioned',
        };
      }
      // still NEW (or revived): the engine's latest wording and numbers win.
      // never overwrites status, feedback or dropReason
      await this._ideaRepository.update(
        orgId,
        existing.id,
        {
          ...refreshed,
          ...sourceData,
          topic: c.topic,
          claim: c.claim,
          formatClass: c.format_class,
          blueprintRef: c.blueprint_ref,
          deletedAt: null,
        },
        true
      );
      return { id: existing.id, externalId: c.id, action: 'updated' };
    }

    const customer = await this._ideaRepository.findCustomerByName(
      orgId,
      c.brand
    );
    const created = await this._ideaRepository.create({
      organizationId: orgId,
      customerId: customer?.id ?? null,
      externalId: c.id,
      contractVersion: Number(c.contract_version) === 1 ? 1 : 2,
      // the engine cannot create pre-approved ideas
      status: 'NEW',
      topic: c.topic,
      claim: c.claim,
      sourcePlatform: c.source.platform.toLowerCase(),
      ...sourceData,
      formatClass: c.format_class,
      blueprintRef: c.blueprint_ref,
      ...refreshed,
    });
    return { id: created.id, externalId: c.id, action: 'created' };
  }

  // ---- board actions -------------------------------------------------------

  async updateStatus(orgId: string, id: string, body: UpdateIdeaDto) {
    const idea = await this.get(orgId, id);
    if (body.status === 'approved') {
      throw new HttpException({ code: 'approve_requires_approve_route' }, 400);
    }
    if (body.status === 'posted') {
      // set by the sync from published posts only
      throw new HttpException({ code: 'status_not_settable' }, 400);
    }
    if (body.status === 'made' && idea.status !== 'APPROVED') {
      throw new ConflictException({ code: 'idea_not_approved' });
    }
    const status = body.status.toUpperCase() as 'NEW' | 'MADE' | 'DROPPED';
    await this._ideaRepository.update(orgId, id, {
      status,
      statusChangedAt: new Date(),
      dropReason: status === 'DROPPED' ? body.reason || 'other' : null,
    });
    return this.get(orgId, id);
  }

  // public API: an agent may only mark made / posted / dropped
  async updateStatusFromAgent(orgId: string, id: string, status: string) {
    await this.get(orgId, id);
    const next = status.toUpperCase() as 'MADE' | 'POSTED' | 'DROPPED';
    await this._ideaRepository.update(orgId, id, {
      status: next,
      statusChangedAt: new Date(),
    });
    return this.get(orgId, id);
  }

  async feedback(orgId: string, id: string, kind: 'more') {
    await this.get(orgId, id);
    await this._ideaRepository.update(orgId, id, { feedback: kind });
    return this.get(orgId, id);
  }

  // A post tagged idea:<externalId>: PUBLISHED moves the idea to POSTED once;
  // a draft that gained media moves APPROVED to MADE.
  async syncStatusFromPosts(orgId: string) {
    const open = await this._ideaRepository.listForSync(orgId);
    for (const idea of open) {
      await this.syncOne(orgId, idea);
    }
  }

  // the same for several workspaces; each idea is checked against its own posts
  async syncStatusAcross(orgIds: string[]) {
    const open = await this._ideaRepository.listForSyncAcross(orgIds);
    for (const idea of open) {
      await this.syncOne(idea.organizationId, idea);
    }
  }

  private async syncOne(orgId: string, idea: IdeaRow) {
      const posts = await this._ideaRepository.postsWithTag(
        orgId,
        `idea:${idea.externalId}`
      );
      const published = posts.find((p) => p.state === 'PUBLISHED');
      if (published) {
        await this._ideaRepository.update(orgId, idea.id, {
          status: 'POSTED',
          postedPostId: published.id,
          statusChangedAt: new Date(),
        });
        return;
      }
      const hasMedia = posts.some(postHasMedia);
      if (idea.status === 'APPROVED' && hasMedia) {
        await this._ideaRepository.update(orgId, idea.id, {
          status: 'MADE',
          statusChangedAt: new Date(),
        });
      }
  }

  // run daily by ideaPurgeWorkflow
  async purgeStaleIdeas(now = new Date()) {
    const before = dayjs(now).subtract(YOUTUBE_RETENTION_DAYS, 'day').toDate();
    let purged = 0;
    let afterId = '';
    for (;;) {
      const rows = await this._ideaRepository.listStaleYoutube(
        before,
        afterId,
        PURGE_BATCH
      );
      for (const row of rows) {
        purged += await this._ideaRepository.purgeRow(
          row,
          before,
          purgedIdeaData(row, now)
        );
      }
      if (rows.length < PURGE_BATCH) {
        return purged;
      }
      afterId = rows[rows.length - 1].id;
    }
  }

  // ---- approve > draft -----------------------------------------------------

  private async tagsFor(orgId: string, names: string[]) {
    const existing = await this._postsService.getTags(orgId);
    const out: { value: string; label: string }[] = [];
    for (const name of names) {
      let tag = existing.find((t: any) => t.name === name);
      if (!tag) {
        tag = await this._postsService.createTag(orgId, {
          name,
          color: IDEA_TAG_COLOR,
        });
      }
      out.push({ value: tag.id, label: name });
    }
    return out;
  }

  // One approval of an idea at a time, so two at once cannot both make drafts
  async approve(
    orgId: string,
    user: { id: string },
    id: string,
    body: ApproveIdeaDto
  ) {
    const lock = `idea:approve:${orgId}:${id}`;
    if (
      !(await ioRedis.set(lock, '1', 'EX', APPROVE_LOCK_SECONDS, 'NX'))
    ) {
      throw new ConflictException({ code: 'approve_in_progress' });
    }
    try {
      return await this.makeDraft(orgId, user, id, body);
    } finally {
      await ioRedis.del(lock);
    }
  }

  // Creates DRAFT posts only. `type` is hard-coded 'draft': there is no
  // parameter that can change it, so this method can never schedule or publish.
  private async makeDraft(
    orgId: string,
    user: { id: string },
    id: string,
    body: ApproveIdeaDto
  ) {
    const idea = await this.get(orgId, id);
    if (idea.status !== 'NEW' && idea.status !== 'APPROVED') {
      throw new ConflictException({ code: 'invalid_status' });
    }
    const existingDraft = (group: string) => ({
      ideaId: id,
      group,
      postIds: [] as string[],
      platforms: [] as string[],
      skippedPlatforms: [] as string[],
      existing: true,
    });
    // already drafted: create nothing, hand back the existing draft group.
    // If every post in it has been deleted, make a new draft
    if (
      idea.status === 'APPROVED' &&
      idea.draftGroup &&
      (await this._ideaRepository.hasPostsInGroup(orgId, idea.draftGroup))
    ) {
      return existingDraft(idea.draftGroup);
    }
    if (idea.expiresAt && idea.expiresAt < new Date() && !body.force) {
      throw new ConflictException({
        code: 'idea_expired',
        expiresAt: idea.expiresAt,
      });
    }

    const tagged = await this._ideaRepository.postsWithTag(
      orgId,
      `idea:${idea.externalId}`
    );
    const already = new Set(tagged.map((p) => p.integrationId));

    const skippedPlatforms: string[] = [];
    let channels: {
      id: string;
      name: string;
      providerIdentifier: string;
      customerId: string | null;
    }[];

    if (body.integrationIds?.length) {
      const ids = Array.from(new Set(body.integrationIds));
      channels = await this._ideaRepository.findIntegrations(orgId, { ids });
      if (channels.length !== ids.length) {
        // an id of another org, disabled or deleted
        throw new UnprocessableEntityException({ code: 'invalid_channel' });
      }
    } else {
      const pool = await this._ideaRepository.findIntegrations(orgId, {
        customerId: idea.customerId,
      });
      channels = [];
      for (const t of (idea.targetPlatforms as any[]) || []) {
        const providers = providersForPlatform(t?.platform);
        if (!providers.length) {
          skippedPlatforms.push(String(t?.platform));
          continue;
        }
        const match = pool.filter((p) => providers.includes(p.providerIdentifier));
        if (!match.length) {
          skippedPlatforms.push(String(t?.platform));
        }
        for (const m of match) {
          if (!channels.find((c) => c.id === m.id)) {
            channels.push(m);
          }
        }
      }
    }
    channels = channels.filter((c) => !already.has(c.id));
    if (!channels.length) {
      // the first channel's draft was deleted but another channel's is there
      if (idea.status === 'APPROVED' && tagged[0]?.group) {
        await this._ideaRepository.update(orgId, id, {
          draftGroup: tagged[0].group,
        });
        return existingDraft(tagged[0].group);
      }
      throw new UnprocessableEntityException({ code: 'no_matching_channels' });
    }

    const customer = idea.customerId
      ? await this._ideaRepository.getCustomer(orgId, idea.customerId)
      : null;
    const sets = await this._setsService.getSets(orgId);
    const set =
      (customer &&
        sets.find(
          (s) => s.name.toLowerCase() === customer.name.toLowerCase()
        )) ||
      (sets.length === 1 ? sets[0] : undefined);
    let setPosts: any[] = [];
    if (set) {
      try {
        setPosts = JSON.parse(set.content)?.posts || [];
      } catch (err) {
        setPosts = [];
      }
    }
    const signature = await this._signatureService.getDefaultSignature(orgId);

    const starter = `<p>${escapeHtml(starterText(idea))}</p>`;
    const content = sanitizePostContent(
      signature?.content ? `${starter}<p></p>${signature.content}` : starter
    );
    const tags = await this.tagsFor(orgId, [
      `idea:${idea.externalId}`,
      `format:${idea.formatClass}`,
    ]);

    const date = body.publishDate
      ? new Date(body.publishDate).toISOString()
      : dayjs().add(7, 'day').toISOString();

    // one createPost call per channel, so a failure tells us exactly which
    // drafts exist and they can be rolled back
    const created: any[] = [];
    const groups: string[] = [];
    try {
      for (const c of channels) {
        const res = await this._postsService.createPost(
          orgId,
          {
            type: 'draft',
            date,
            tags,
            shortLink: false,
            posts: [
              {
                integration: { id: c.id },
                group: makeId(10),
                settings: {
                  ...(setPosts.find((p: any) => p?.integration?.id === c.id)
                    ?.settings || {}),
                  __type: c.providerIdentifier,
                } as any,
                value: [{ content, id: makeId(10), delay: 0, image: [] }],
              },
            ],
          },
          CreationMethod.WEB
        );
        for (const r of res || []) {
          created.push(r);
          const g = (await this._ideaRepository.postGroup(orgId, r.postId))
            ?.group;
          if (g) {
            groups.push(g);
          }
        }
      }
    } catch (err) {
      // soft-delete (deletedAt) the drafts this call already made; idea stays NEW
      for (const g of groups) {
        try {
          await this._postsService.deletePost(orgId, g);
        } catch (e) {}
      }
      throw new UnprocessableEntityException({
        code: 'draft_creation_failed',
      });
    }

    const group = groups[0] || null;

    await this._ideaRepository.update(orgId, id, {
      status: 'APPROVED',
      approvedByType: 'user',
      approvedByUserId: user.id,
      draftGroup: group || idea.draftGroup,
      statusChangedAt: new Date(),
    });

    return {
      ideaId: id,
      group: group || null,
      postIds: (created || []).map((c: any) => c.postId),
      platforms: Array.from(new Set(channels.map((c) => c.providerIdentifier))),
      skippedPlatforms,
    };
  }
}
