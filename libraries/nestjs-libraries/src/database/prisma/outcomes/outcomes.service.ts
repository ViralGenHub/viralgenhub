import { Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { OutcomesRepository } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcomes.repository';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import {
  engagementsOf,
  FIT_AGE,
  isStorySettings,
  noNumbersReason,
  normaliseMetrics,
  OUTCOME_AGES,
} from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcome.metrics';
import { isCompanionEnabled } from '@gitroom/nestjs-libraries/services/companion.features';

export const MIN_BASELINE_N = 5;
export const OWN_WIN_RATIO = 3;
export const BASELINE_DAYS = 90;
const HOUR = 3600000;

export const graceHours = (ageHours: number) => (ageHours === 1 ? 3 : 12);

export const median = (values: number[]): number | null => {
  if (!values.length) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// ratio = this post / median of the channel's other posts at the same age.
// Fewer than MIN_BASELINE_N others, or a zero median, gives no ratio (shown as
// "Not enough history"), never a made-up number.
export const computeRatio = (value: number, others: number[]) => {
  const n = others.length;
  const med = median(others);
  if (n < MIN_BASELINE_N || med === null || med <= 0) {
    return { baselineMedian: med, baselineN: n, ratio: null as number | null };
  }
  return {
    baselineMedian: med,
    baselineN: n,
    ratio: Math.round((value / med) * 100) / 100,
  };
};

// Same rule as outlier/ownwin.py: 3x or more, at 24 h or 72 h.
export const isOwnWin = (ageHours: number, ratio: number | null) =>
  (ageHours === 24 || ageHours === 72) &&
  ratio !== null &&
  ratio >= OWN_WIN_RATIO;

// Which (age) windows of a post still need a snapshot right now.
export const dueAges = (
  publishDate: Date,
  now: Date,
  existing: { ageHours: number; status: string }[],
  ages: readonly number[] = OUTCOME_AGES
) => {
  const due: number[] = [];
  for (const age of ages) {
    const at = publishDate.getTime() + age * HOUR;
    if (at > now.getTime()) {
      continue;
    }
    const row = existing.find((e) => e.ageHours === age);
    const withinGrace = now.getTime() <= at + graceHours(age) * HOUR;
    if (!row || (row.status === 'ERROR' && withinGrace)) {
      due.push(age);
    }
  }
  return due;
};

// Strips anything that looks like a token before an error is stored.
const shortMessage = (e: unknown) =>
  String((e as any)?.message || e || 'error')
    .replace(/[A-Za-z0-9_\-.]{30,}/g, '[removed]')
    .slice(0, 200);

const isQuotaError = (message: string) =>
  /quota|rate.?limit|too many|429/i.test(message);

export const isAllZero = (n: Record<string, number | null>) => {
  const values = Object.values(n).filter((v) => v !== null && v !== undefined);
  return values.length > 0 && values.every((v) => v === 0);
};

const metricValue = (
  row: {
    views: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
  },
  metric: string | null
) =>
  metric === 'views'
    ? row.views
    : metric === 'likes'
      ? row.likes
      : metric === 'engagements'
        ? engagementsOf(row)
        : null;

@Injectable()
export class OutcomesService {
  // integration id -> time before which it is not called again (quota errors)
  private _backoff = new Map<string, number>();

  constructor(
    private _outcomesRepository: OutcomesRepository,
    private _postsService: PostsService,
    private _engineFeatures: EngineFeatures
  ) {}

  // The (post, age) pairs that are due, bounded per run and per provider so one
  // platform's quota is never drained by a sweep.
  async findDue(limit = 100, perProviderCap = 25, now = new Date()) {
    const orgIds =
      this._engineFeatures.mode() === 'staff'
        ? this._engineFeatures.staffOrgIds()
        : null;
    if (orgIds && !orgIds.length) {
      return [];
    }
    const posts = await this._outcomesRepository.findCandidates({
      orgIds,
      from: dayjs(now).subtract(8, 'day').toDate(),
      to: dayjs(now).subtract(1, 'hour').toDate(),
      limit: 2000,
    });
    const perProvider = new Map<string, number>();
    const due: { postId: string; ageHours: number }[] = [];
    for (const post of posts) {
      const provider = post.integration.providerIdentifier;
      const ages = isCompanionEnabled('audience_fit', {
        id: post.organizationId,
        subscription: post.organization?.subscription,
      })
        ? [...OUTCOME_AGES, FIT_AGE]
        : OUTCOME_AGES;
      for (const ageHours of dueAges(post.publishDate, now, post.outcomes, ages)) {
        if (due.length >= limit) {
          return due;
        }
        const used = perProvider.get(provider) || 0;
        if (used >= perProviderCap) {
          continue;
        }
        perProvider.set(provider, used + 1);
        due.push({ postId: post.id, ageHours });
      }
    }
    return due;
  }

  async snapshot(postId: string, ageHours: number, now = new Date()) {
    const post = await this._outcomesRepository.getPostForSnapshot(postId);
    if (
      !post ||
      !([...OUTCOME_AGES, FIT_AGE] as number[]).includes(ageHours)
    ) {
      return 'skipped';
    }
    const existing = await this._outcomesRepository.findOutcome(
      postId,
      ageHours
    );
    if (existing && existing.status !== 'ERROR') {
      return 'skipped';
    }
    const isStory = isStorySettings(post.settings);
    const base = {
      organizationId: post.organizationId,
      postId,
      integrationId: post.integrationId,
      providerIdentifier: post.integration.providerIdentifier,
      ageHours,
    };
    const dueAt = post.publishDate.getTime() + ageHours * HOUR;
    if (now.getTime() > dueAt + graceHours(ageHours) * HOUR) {
      // past the window: an ERROR row stays as it is, a missing row is MISSED
      if (existing) {
        return 'skipped';
      }
      await this._outcomesRepository.save({
        ...base,
        status: 'MISSED',
        reason: 'window passed',
      });
      return 'missed';
    }
    if ((this._backoff.get(post.integrationId) || 0) > now.getTime()) {
      return 'backoff';
    }

    if (isStory && post.integration.providerIdentifier === 'facebook') {
      await this._outcomesRepository.save({
        ...base,
        status: 'NO_NUMBERS',
        reason: "Facebook doesn't share numbers for stories",
      });
      return 'no_numbers';
    }

    let fetched;
    try {
      fetched = await this._postsService.fetchPostMetrics(
        post.organizationId,
        postId
      );
    } catch (e) {
      const reason = shortMessage(e);
      if (isQuotaError(reason)) {
        this._backoff.set(post.integrationId, now.getTime() + HOUR);
      }
      await this._outcomesRepository.save({ ...base, status: 'ERROR', reason });
      return 'error';
    }

    const noNumbers = async (reason: string) => {
      await this._outcomesRepository.save({
        ...base,
        status: 'NO_NUMBERS',
        reason,
      });
      return 'no_numbers';
    };
    if (fetched.missing) {
      return noNumbers('The post is no longer on the platform');
    }
    if (!fetched.supported) {
      return noNumbers(noNumbersReason(base.providerIdentifier, false));
    }
    if (fetched.reason) {
      return noNumbers(fetched.reason);
    }
    const { numbers, metrics, metric } = normaliseMetrics(
      base.providerIdentifier,
      fetched.data
    );
    if (!metric) {
      return noNumbers(noNumbersReason(base.providerIdentifier, true));
    }
    // A post that is live cannot have zero views and zero of everything else:
    // providers answer like that when the figures are not ready (a Threads post
    // was stored as OK with 0/0/0/0). Never keep an all-zero set as a number.
    if (isAllZero(numbers)) {
      return noNumbers(
        'The platform reported zero for every number, so it is not counted'
      );
    }

    // Stories vanish after 24 h and have no lasting views: they are shown with
    // their own numbers but never compared, and never feed anyone's baseline.
    if (isStory) {
      await this._outcomesRepository.save({
        ...base,
        status: 'OK',
        reason: null,
        ...numbers,
        metrics,
        metric,
        baselineMedian: null,
        baselineN: null,
        ratio: null,
        ownWin: false,
      });
      return 'ok';
    }

    const others = await this._outcomesRepository.baselineValues({
      integrationId: post.integrationId,
      ageHours,
      metric,
      excludePostId: postId,
      since: dayjs(now).subtract(BASELINE_DAYS, 'day').toDate(),
    });
    const value = metricValue(numbers, metric) as number;
    const { baselineMedian, baselineN, ratio } = computeRatio(value, others);
    await this._outcomesRepository.save({
      ...base,
      status: 'OK',
      reason: null,
      ...numbers,
      metrics,
      metric,
      baselineMedian,
      baselineN,
      ratio,
      ownWin: isOwnWin(ageHours, ratio),
    });
    return 'ok';
  }

  private present(post: any) {
    const rows: any[] = post.outcomes || [];
    const isStory = isStorySettings(post.settings);
    // One basis for the comparison and the badge: the row that met the own-win
    // rule (3x or more at 24 h or 72 h, best ratio first), else 24 h, else
    // 72 h, else 7 d. The badge shows only when that same row meets the rule.
    const ok = rows.filter((r) => r.status === 'OK');
    const winRow = ok
      .filter((r) => isOwnWin(r.ageHours, r.ratio))
      .sort((a, b) => b.ratio - a.ratio)[0];
    const shown =
      winRow ||
      [24, 72, 168]
        .map((age) => ok.find((r) => r.ageHours === age))
        .find((r) => r);
    return {
      postId: post.id,
      content: String(post.content || '').slice(0, 140),
      publishDate: post.publishDate,
      releaseURL: post.releaseURL,
      channel: post.integration,
      isStory,
      // TikTok posts sent to the TikTok inbox are finished in the TikTok app,
      // so they never get a post id here and no numbers can be read
      postedOutside:
        post.releaseId === 'missing' &&
        String(post.integration?.providerIdentifier || '').startsWith('tiktok'),
      outcomes: rows,
      comparison: shown && !isStory
        ? {
            ageHours: shown.ageHours,
            metric: shown.metric,
            ratio: shown.ratio,
            value: metricValue(shown, shown.metric),
            baselineMedian: shown.baselineMedian,
            baselineN: shown.baselineN,
          }
        : null,
      ownWin: !isStory && !!winRow,
    };
  }

  async getResults(
    orgId: string,
    q: {
      customer?: string;
      integrationId?: string;
      days?: number;
      cursor?: string;
    }
  ) {
    const limit = 50;
    const posts = await this._outcomesRepository.listResults(orgId, {
      since: dayjs()
        .subtract(q.days || 30, 'day')
        .toDate(),
      customerId: q.customer || undefined,
      integrationId: q.integrationId || undefined,
      cursor: q.cursor || undefined,
      limit,
    });
    return {
      posts: posts.map((p) => this.present(p)),
      nextCursor: posts.length === limit ? posts[posts.length - 1].id : null,
    };
  }

  async getWins(orgId: string, days = 7) {
    const rows = await this._outcomesRepository.listWins(
      orgId,
      dayjs().subtract(days, 'day').toDate()
    );
    const seen = new Set<string>();
    const wins = [];
    for (const { post, ...row } of rows) {
      // the stored flag is not trusted on its own: the rule is checked again
      if (!isOwnWin(row.ageHours, row.ratio) || seen.has(row.postId)) {
        continue;
      }
      seen.add(row.postId);
      wins.push({
        postId: row.postId,
        content: String(post.content || '').slice(0, 140),
        publishDate: post.publishDate,
        releaseURL: post.releaseURL,
        channel: post.integration,
        ageHours: row.ageHours,
        metric: row.metric,
        value: metricValue(row, row.metric),
        ratio: row.ratio,
        baselineN: row.baselineN,
      });
    }
    return { wins };
  }

  // Public API rows (read-only, scoped to the key's organization).
  async listPublic(
    orgId: string,
    q: { since?: string; postId?: string; cursor?: string; limit?: number }
  ) {
    const limit = Math.min(Math.max(q.limit || 100, 1), 200);
    const since = q.since && dayjs(q.since).isValid() ? dayjs(q.since).toDate() : undefined;
    const rows = await this._outcomesRepository.listForOrg(orgId, {
      since,
      postId: q.postId,
      cursor: q.cursor,
      limit,
    });
    return {
      outcomes: rows.map((r) => ({
        postId: r.postId,
        integrationId: r.integrationId,
        platform: r.providerIdentifier,
        ageHours: r.ageHours,
        status: r.status,
        reason: r.reason,
        views: r.views,
        likes: r.likes,
        comments: r.comments,
        shares: r.shares,
        ratio: r.ratio,
        ownWin: r.ownWin,
        takenAt: r.takenAt,
      })),
      nextCursor: rows.length === limit ? rows[rows.length - 1].id : null,
    };
  }
}
