import {
  AnalyticsData,
  NoPostNumbers,
  AuthTokenDetails,
  PendingCheckResponse,
  PostDetails,
  PostResponse,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import { setHeartbeatDetails } from '@gitroom/nestjs-libraries/temporal/temporal.heartbeat';
import {
  BadBody,
  RefreshToken,
  SocialAbstract,
  ValidityMedia,
  localUploadPath,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { createReadStream, statSync } from 'fs';
import {
  BskyAgent,
  RichText,
  AppBskyEmbedVideo,
  AppBskyVideoDefs,
  AtpAgent,
  BlobRef,
} from '@atproto/api';
import dayjs from 'dayjs';
import { Integration } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { isSafePublicHttpsUrl } from '@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator';
import {
  getSsrfSafeAxios,
  getSsrfSafeDispatcher,
} from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import sharp from 'sharp';
import { Plug } from '@gitroom/helpers/decorators/plug.decorator';
import { timer } from '@gitroom/helpers/utils/timer';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { Rules } from '@gitroom/nestjs-libraries/chat/rules.description.decorator';
import { hasExtension } from '@gitroom/helpers/utils/has.extension';

async function reduceImageBySize(url: string, maxSizeKB = 976) {
  try {
    // Fetch the image from the URL
    const response = await getSsrfSafeAxios().get(url, {
      responseType: 'arraybuffer',
    });
    let imageBuffer = Buffer.from(response.data);

    // Use sharp to get the metadata of the image
    const metadata = await sharp(imageBuffer).metadata();
    let width = metadata.width!;
    let height = metadata.height!;

    // Resize iteratively until the size is below the threshold
    while (imageBuffer.length / 1024 > maxSizeKB) {
      width = Math.floor(width * 0.9); // Reduce dimensions by 10%
      height = Math.floor(height * 0.9);

      // Resize the image
      const resizedBuffer = await sharp(imageBuffer)
        .resize({ width, height })
        .toBuffer();

      imageBuffer = resizedBuffer;

      if (width < 10 || height < 10) break; // Prevent overly small dimensions
    }

    return { width, height, buffer: imageBuffer };
  } catch (error) {
    console.error('Error processing image:', error);
    throw error;
  }
}

// What the video service (video.bsky.app) answers. Recorded 27 Oct 2026:
//  - errors come back as a flat job-shaped body with an EMPTY jobId, e.g.
//    400 {"did":"","error":"missing jobId","jobId":"","state":""}
//  - getUploadLimits for an account without a confirmed email:
//    401 {"canUpload":false,"error":"unconfirmed_email","message":"Confirm your email address to upload videos"}
//  - the same video bytes uploaded again: 409 with error "already_exists",
//    state JOB_STATE_COMPLETED and the earlier jobId (and possibly its blob).
// The lexicon wraps uploadVideo's output as {jobStatus}, while the service
// and Bluesky's own client read the fields at the top level: accept both.
export type BlueskyVideoJob = { jobId: string; blob?: any };

const BLUESKY_UNCONFIRMED_EMAIL =
  'Bluesky only accepts videos from accounts with a confirmed email address. Confirm the email in the Bluesky app (Settings > Account > Email), then post again. Nothing was published.';

export function blueskyVideoRefusal(
  httpStatus: number,
  error = '',
  message = '',
  raw = '{}',
  fromLimits = false
): Error {
  if (error === 'unconfirmed_email' || /confirm your email/i.test(message)) {
    return new BadBody('bluesky', raw, {} as any, BLUESKY_UNCONFIRMED_EMAIL);
  }
  // Bluesky caps video uploads per account per day; retrying inside the same
  // workflow cannot help, so this fails with the cause instead of looping.
  if (fromLimits || /limit|quota|exceed/i.test(`${error} ${message}`)) {
    return new BadBody(
      'bluesky',
      raw,
      {} as any,
      `Bluesky's daily video upload limit for this account has been reached${
        message ? ` ("${message}")` : ''
      }. Try again tomorrow. Nothing was published.`
    );
  }
  // 5xx, 429 or no answer: transient, let the activity retry.
  if (!httpStatus || httpStatus >= 500 || httpStatus === 429) {
    return new Error(
      `Bluesky video service unavailable (HTTP ${httpStatus || 'none'}${
        error ? `, ${error}` : ''
      })`
    );
  }
  return new BadBody(
    'bluesky',
    raw,
    {} as any,
    `Bluesky's video service refused the upload (${
      message || error || `HTTP ${httpStatus}`
    }). Nothing was published.`
  );
}

// Reads an uploadVideo answer. Returns the job to poll (or its blob when the
// service already has the video); throws a clear error when there is neither,
// instead of carrying an empty jobId into the status checks ("missing jobId").
export function parseVideoUploadResponse(
  httpStatus: number,
  text: string
): BlueskyVideoJob {
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  const raw = (text || '').slice(0, 1000);
  if (!body || typeof body !== 'object') {
    throw blueskyVideoRefusal(httpStatus, '', '', raw);
  }
  const job =
    body.jobStatus && typeof body.jobStatus === 'object' ? body.jobStatus : body;
  const jobId: string = job.jobId || body.jobId || '';
  const blob = job.blob || body.blob || undefined;
  const error: string = job.error || body.error || '';
  const message: string = job.message || body.message || '';

  if (blob) {
    return { jobId, blob };
  }
  if (jobId) {
    if (job.state === 'JOB_STATE_FAILED' && error !== 'already_exists') {
      throw new BadBody(
        'bluesky',
        raw,
        {} as any,
        `Bluesky could not process the video${
          message || error ? ` (${message || error})` : ''
        }. Nothing was published.`
      );
    }
    // already_exists included: the earlier job holds the processed blob.
    return { jobId };
  }
  throw blueskyVideoRefusal(httpStatus, error, message, raw);
}

// Bluesky's own client asks first whether the account may upload a video
// (getUploadLimits) - it names the cause (unconfirmed email, daily limit)
// before any bytes are sent. Only a definite "no" stops the upload; if the
// check itself cannot be made, the upload goes ahead and answers for itself.
async function checkVideoUploadLimits(agent: AtpAgent) {
  let httpStatus = 0;
  let body: any;
  try {
    const { data: limitsAuth } =
      await agent.com.atproto.server.getServiceAuth({
        aud: 'did:web:video.bsky.app',
        lxm: 'app.bsky.video.getUploadLimits',
      });
    const res = await fetch(
      'https://video.bsky.app/xrpc/app.bsky.video.getUploadLimits',
      { headers: { Authorization: `Bearer ${limitsAuth.token}` } }
    );
    httpStatus = res.status;
    body = await res.json().catch(() => undefined);
  } catch (err) {
    console.log(
      'Bluesky getUploadLimits unavailable, uploading anyway:',
      (err as any)?.message || err
    );
    return;
  }
  if (body && body.canUpload === false) {
    throw blueskyVideoRefusal(
      httpStatus,
      body.error,
      body.message,
      JSON.stringify(body),
      true
    );
  }
}

// Streams the video bytes to the Bluesky video service and returns the job
// - it does NOT wait for the processing. The blob only exists once the job
// completes (or straight away when the service already had the video);
// callers re-read it from getVideoJobStatus when needed.
async function startVideoUpload(
  agent: AtpAgent,
  videoPath: string
): Promise<BlueskyVideoJob> {
  setHeartbeatDetails('bluesky: upload limits');
  await checkVideoUploadLimits(agent);

  const { data: serviceAuth } = await agent.com.atproto.server.getServiceAuth({
    aud: `did:web:${agent.dispatchUrl.host}`,
    lxm: 'com.atproto.repo.uploadBlob',
    exp: Math.floor(Date.now() / 1000) + 60 * 30, // 30 minutes, integer
  });

  // The video is never buffered in memory: the size comes from a HEAD request
  // (statSync for our own uploads, see localUploadPath) and the bytes are
  // streamed straight from the source into the upload.
  const localPath = localUploadPath(videoPath);
  let videoSize: number;
  let videoBody: any;
  if (localPath) {
    videoSize = statSync(localPath).size;
    videoBody = createReadStream(localPath);
  } else {
    setHeartbeatDetails('bluesky: video size');
    const headResponse = await fetch(videoPath, {
      method: 'HEAD',
      // identity encoding so content-length matches the bytes the GET streams
      headers: { 'accept-encoding': 'identity' },
      // @ts-ignore - undici-only option; blocks SSRF to internal IPs
      dispatcher: getSsrfSafeDispatcher(),
    });
    videoSize = Number(headResponse.headers.get('content-length') || 0);
    if (!headResponse.ok || !videoSize) {
      throw new BadBody(
        'bluesky',
        '{}',
        {} as any,
        'Could not determine the video size for Bluesky upload'
      );
    }

    setHeartbeatDetails('bluesky: read video');
    const videoResponse = await fetch(videoPath, {
      headers: { 'accept-encoding': 'identity' },
      // @ts-ignore - undici-only option; blocks SSRF to internal IPs
      dispatcher: getSsrfSafeDispatcher(),
    });
    if (!videoResponse.ok || !videoResponse.body) {
      throw new Error(`Failed to fetch video: ${videoResponse.statusText}`);
    }
    videoBody = videoResponse.body;
  }

  console.log('Uploading video', videoPath, videoSize);

  const uploadUrl = new URL(
    'https://video.bsky.app/xrpc/app.bsky.video.uploadVideo'
  );
  uploadUrl.searchParams.append('did', agent.session!.did);
  uploadUrl.searchParams.append('name', videoPath.split('/').pop()!);

  setHeartbeatDetails('bluesky: upload video');
  const uploadResponse = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceAuth.token}`,
      'Content-Type': 'video/mp4',
      'Content-Length': videoSize.toString(),
    },
    body: videoBody,
    // Required by undici when streaming a request body.
    duplex: 'half',
  } as any);

  const text = await uploadResponse.text().catch(() => '');
  console.log(
    'Bluesky uploadVideo HTTP',
    uploadResponse.status,
    text.slice(0, 300)
  );

  return parseVideoUploadResponse(uploadResponse.status, text);
}

// Single read of the processing job - the endpoint is public (no login), so
// status checks never spend Bluesky's strict createSession rate limits.
async function getVideoJobStatus(
  jobId: string
): Promise<AppBskyVideoDefs.JobStatus> {
  const videoAgent = new AtpAgent({ service: 'https://video.bsky.app' });
  const { data: status } = await videoAgent.app.bsky.video.getJobStatus({
    jobId,
  });
  return status.jobStatus;
}

// Blocking upload+wait, used by the paths that still resolve everything inside
// one activity (comments, and post() for pre-v1.0.6 workflows).
async function uploadVideo(
  agent: AtpAgent,
  videoPath: string
): Promise<AppBskyEmbedVideo.Main> {
  const jobStatus = await startVideoUpload(agent, videoPath);
  let blob: BlobRef | undefined = jobStatus.blob;

  let attempts = 0;
  const maxAttempts = 18; // ~9 minutes at 30s interval
  while (!blob) {
    if (attempts++ >= maxAttempts) {
      throw new BadBody(
        'bluesky',
        JSON.stringify({}),
        {} as any,
        'Video upload timed out, job did not complete'
      );
    }

    const status = await getVideoJobStatus(jobStatus.jobId);
    console.log('Status:', status.state, status.progress || '');
    if (status.blob) {
      // a blob wins over the state: an already_exists job reports an error
      // but hands back the earlier processed video
      blob = status.blob;
      break;
    }

    if (status.state === 'JOB_STATE_FAILED') {
      throw new BadBody(
        'bluesky',
        JSON.stringify({}),
        {} as any,
        'Could not upload video, job failed'
      );
    }

    await timer(30000);
  }

  console.log('posting video...');

  return {
    $type: 'app.bsky.embed.video',
    video: blob,
  } satisfies AppBskyEmbedVideo.Main;
}

// Travels through the workflow history between postPending, checkPostStatus
// and finalizePost - keep it small JSON: the video job id and the post
// content, never a BlobRef (it does not survive JSON serialization).
type BlueskyPendingData = {
  jobId: string; // empty for image-only posts (no asynchronous processing)
  // The processed video's blob as plain JSON, when the video service already
  // had it (409 already_exists with a blob and no job to poll). Plain JSON,
  // never a BlobRef instance, so it survives the workflow history.
  videoBlob?: any;
  message: string;
  media: { path: string; alt?: string }[];
  // Arm -> confirm -> publish handshake (same as the Facebook story flow):
  // finalizePost arms without mutating, checkPostStatus witnesses, and only a
  // witnessed attempt runs the create - so a create that dies with an unknown
  // outcome is detected instead of run again.
  attempting?: boolean;
  confirmed?: boolean;
  // Consecutive finalize preparation failures (login, image upload): bounded
  // so a dead integration fails with an accurate error instead of burning the
  // whole check budget and ending in a misleading "couldn't confirm" warning.
  prepFailures?: number;
};

@Rules(
  'Bluesky can have maximum 1 video or 4 pictures in one post, it can also be without attachments'
)
export class BlueskyProvider extends SocialAbstract implements SocialProvider {
  override maxConcurrentJob = 6; // Bluesky limits are per account and per IP
  identifier = 'bluesky';
  name = 'Bluesky';
  toolTip =
    'We don’t currently support two-factor authentication. If it’s enabled on Bluesky, you’ll need to disable it.';
  isBetweenSteps = false;
  scopes = ['write:statuses', 'profile', 'write:media'];
  editor = 'normal' as const;
  maxLength() {
    return 300;
  }

  override async checkValidity(
    posts: Array<ValidityMedia[]>
  ): Promise<string | true> {
    if (
      posts?.some(
        (p) =>
          p?.some((a) => (a?.path?.indexOf?.('mp4') ?? -1) > -1) &&
          (p?.length ?? 0) > 1
      )
    ) {
      return 'You can only upload one video per post.';
    }

    if (posts?.some((p) => (p?.length ?? 0) > 4)) {
      return 'There can be maximum 4 pictures in a post.';
    }
    return true;
  }

  async customFields() {
    return [
      {
        key: 'service',
        label: 'Service',
        defaultValue: 'https://bsky.social',
        validation: `/^(https?:\\/\\/)?((([a-zA-Z0-9\\-_]{1,256}\\.[a-zA-Z]{2,6})|(([0-9]{1,3}\\.){3}[0-9]{1,3}))(:[0-9]{1,5})?)(\\/[^\\s]*)?$/`,
        type: 'text' as const,
      },
      {
        key: 'identifier',
        label: 'Identifier',
        validation: `/^.+$/`,
        type: 'text' as const,
      },
      {
        key: 'password',
        label: 'Password',
        validation: `/^.{3,}$/`,
        type: 'password' as const,
      },
    ];
  }

  async refreshToken(refreshToken: string): Promise<AuthTokenDetails> {
    return {
      refreshToken: '',
      expiresIn: 0,
      accessToken: '',
      id: '',
      name: '',
      picture: '',
      username: '',
    };
  }

  async generateAuthUrl() {
    const state = makeSecureId(6);
    return {
      url: state,
      codeVerifier: makeSecureId(10),
      state,
    };
  }

  async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }) {
    const body = JSON.parse(Buffer.from(params.code, 'base64').toString());

    // Bluesky talks to a user-supplied service URL via BskyAgent (not our
    // `this.fetch`), so the undici SSRF dispatcher can't intercept it. Validate
    // the URL here — the connection chokepoint — so an internal/private address
    // can never be saved as an integration. Opt-out matches the dispatcher env.
    if (
      process.env.DISABLE_SSRF_PROTECTION !== 'true' &&
      !(await isSafePublicHttpsUrl(body.service))
    ) {
      return 'Invalid service URL: must be a public HTTPS address';
    }

    try {
      const agent = new BskyAgent({
        service: body.service,
      });

      const {
        data: { accessJwt, refreshJwt, handle, did },
      } = await agent.login({
        identifier: body.identifier,
        password: body.password,
      });

      const profile = await agent.getProfile({
        actor: did,
      });

      return {
        refreshToken: refreshJwt,
        expiresIn: dayjs().add(100, 'years').unix() - dayjs().unix(),
        accessToken: accessJwt,
        id: did,
        name: profile.data.displayName!,
        picture: profile?.data?.avatar || '',
        username: profile.data.handle!,
      };
    } catch (e) {
      console.log(e);
      return 'Invalid credentials';
    }
  }

  private async getAgent(integration: Integration) {
    const body = JSON.parse(
      AuthService.fixedDecryption(integration.customInstanceDetails!)
    );
    const agent = new BskyAgent({
      service: body.service,
    });

    try {
      await agent.login({
        identifier: body.identifier,
        password: body.password,
      });
    } catch (err: any) {
      // Only a definite 4xx (bad password, account taken down) means the
      // credentials are broken. A 5xx or network error is Bluesky being
      // unavailable: let it propagate as a transient failure instead of
      // marking the channel as disconnected.
      const status = err?.status;
      if (
        typeof status === 'number' &&
        status >= 400 &&
        status < 500 &&
        status !== 429
      ) {
        throw new RefreshToken('bluesky', JSON.stringify(err), {} as BodyInit);
      }

      throw err;
    }

    return agent;
  }

  private async uploadMediaForPost(
    agent: BskyAgent,
    post: PostDetails
  ): Promise<{ embed: any; images: any[] }> {
    // Separate images and videos
    const imageMedia =
      post.media?.filter((p) => !hasExtension(p.path, 'mp4')) || [];
    const videoMedia =
      post.media?.filter((p) => hasExtension(p.path, 'mp4')) || [];

    // Upload images
    const images = await Promise.all(
      imageMedia.map(async (p) => {
        const { buffer, width, height } = await reduceImageBySize(p.path);
        return {
          width,
          height,
          buffer: await (async () => {
            setHeartbeatDetails('bluesky: upload blob');
            return agent.uploadBlob(new Blob([buffer]));
          })(),
        };
      })
    );

    // Upload videos (only one video per post is supported by Bluesky)
    let videoEmbed: AppBskyEmbedVideo.Main | null = null;
    if (videoMedia.length > 0) {
      videoEmbed = await uploadVideo(agent, videoMedia[0].path);
    }

    // Determine embed based on media types
    let embed: any = {};
    if (videoEmbed) {
      embed = videoEmbed;
    } else if (images.length > 0) {
      embed = {
        $type: 'app.bsky.embed.images',
        images: images.map((p, index) => ({
          alt: imageMedia?.[index]?.alt || '',
          image: p.buffer.data.blob,
          aspectRatio: {
            width: p.width,
            height: p.height,
          },
        })),
      };
    }

    return { embed, images };
  }

  async postPending(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const [firstPost] = postDetails;
    const videoMedia =
      firstPost.media?.filter((p) => hasExtension(p.path, 'mp4')) || [];

    // Only the video has an asynchronous processing step: start its upload job
    // now, the wait moves to checkPostStatus. Images are uploaded by
    // finalizePost (their BlobRefs can't survive JSON serialization through
    // the workflow history). Nothing here is irreversible - an unused video
    // job leaves no post behind.
    let jobId = '';
    let videoBlob: any;
    if (videoMedia.length > 0) {
      const agent = await this.getAgent(integration);
      // throws a clear error (unconfirmed email, daily limit, refusal) when
      // Bluesky gives neither a job nor a blob - never an empty jobId
      const job = await startVideoUpload(agent, videoMedia[0].path);
      jobId = job.jobId;
      videoBlob = job.blob;
    }

    return [
      {
        id: firstPost.id,
        releaseURL: '',
        postId: '',
        status: 'pending',
        pendingData: {
          jobId,
          ...(videoBlob ? { videoBlob } : {}),
          message: firstPost.message,
          media: (firstPost.media || []).map((m) => ({
            path: m.path,
            alt: m.alt || '',
          })),
        } as BlueskyPendingData,
      },
    ];
  }

  override async checkPostStatus(
    accessToken: string,
    pendingData: BlueskyPendingData,
    integration: Integration
  ): Promise<PendingCheckResponse> {
    // A confirmed create attempt died without reporting its result: never run
    // the create again - stop with an explicit warning instead.
    if (pendingData.attempting && pendingData.confirmed) {
      throw new BadBody(
        'bluesky',
        JSON.stringify({}),
        {} as any,
        'Bluesky may have already published this post, please check your account before posting again to avoid duplicates'
      );
    }

    // witness the armed create so finalizePost knows the attempt is uniquely
    // accounted for before it mutates anything
    const witness = (): PendingCheckResponse =>
      pendingData.attempting && !pendingData.confirmed
        ? {
            status: 'ready',
            pendingData: { ...pendingData, confirmed: true },
          }
        : { status: 'ready', pendingData };

    // Image-only posts have no asynchronous processing step, and a video the
    // service already had comes with its blob.
    if (!pendingData.jobId || pendingData.videoBlob) {
      return witness();
    }

    let status: AppBskyVideoDefs.JobStatus;
    try {
      status = await getVideoJobStatus(pendingData.jobId);
    } catch (err) {
      if (err instanceof RefreshToken) {
        throw err;
      }

      // Transient status-check error: the job may finish processing just
      // fine, keep polling - if the video service stays broken the workflow
      // exhausts its checks and warns the user properly.
      return { status: 'pending', pendingData };
    }

    // a blob wins over the state: an already_exists job reports an error but
    // hands back the earlier processed video
    if (status.blob) {
      return witness();
    }

    if (status.state === 'JOB_STATE_FAILED') {
      throw new BadBody(
        'bluesky',
        JSON.stringify(status),
        {} as any,
        `Could not upload video, job failed${
          status.message || status.error
            ? ` (${status.message || status.error})`
            : ''
        }`
      );
    }

    return { status: 'pending', pendingData };
  }

  override async finalizePost(
    accessToken: string,
    pendingData: BlueskyPendingData,
    integration: Integration
  ): Promise<PendingCheckResponse> {
    // Create with an arm -> confirm -> publish handshake: the create only runs
    // after checkPostStatus witnessed the intent, so a run that dies
    // mid-create is detectable and the post is never published twice.
    if (!pendingData.attempting || !pendingData.confirmed) {
      return {
        status: 'pending',
        pendingData: { ...pendingData, attempting: true, confirmed: false },
      };
    }

    // Everything up to the create itself is preparation: none of it mutates
    // the account, so a failure here must NOT leave the confirmed handshake
    // armed - the next check would report a false "may already be published"
    // warning. Disarm and hand back to the workflow to try again instead; the
    // only unknown-outcome window left is agent.post below.
    let agent: BskyAgent;
    let embed: any = {};
    let rt: RichText;
    try {
      agent = await this.getAgent(integration);

      if (pendingData.videoBlob) {
        embed = {
          $type: 'app.bsky.embed.video',
          video: pendingData.videoBlob,
        };
      } else if (pendingData.jobId) {
        // Re-read the blob from the job (a BlobRef never travels through the
        // workflow history).
        const status = await getVideoJobStatus(pendingData.jobId);

        if (status.state === 'JOB_STATE_FAILED' && !status.blob) {
          throw new BadBody(
            'bluesky',
            JSON.stringify(status),
            {} as any,
            'Could not upload video, job failed'
          );
        }

        if (!status.blob) {
          // The blob disappeared between the check and now (or the check was
          // skipped): hand back to the workflow to keep polling.
          return {
            status: 'pending',
            pendingData: {
              ...pendingData,
              attempting: false,
              confirmed: false,
            },
          };
        }

        embed = {
          $type: 'app.bsky.embed.video',
          video: status.blob,
        } satisfies AppBskyEmbedVideo.Main;
      } else {
        const built = await this.uploadMediaForPost(agent, {
          media: pendingData.media,
        } as PostDetails);
        embed = built.embed;
      }

      rt = new RichText({
        text: pendingData.message,
      });

      await rt.detectFacets(agent);
    } catch (err) {
      // Explicit verdicts keep their meaning: a failed video job fails the
      // post, an invalid login goes through the refresh-token flow.
      if (err instanceof BadBody || err instanceof RefreshToken) {
        throw err;
      }

      // Repeated preparation failures mean the integration is broken, not
      // flaky: fail with an accurate message - nothing was ever created, so
      // this is safe and beats exhausting the check budget into a misleading
      // "check your account" warning.
      if ((pendingData.prepFailures || 0) >= 4) {
        const reason = (err as any)?.message || String(err);
        throw new BadBody(
          'bluesky',
          JSON.stringify({ message: reason }),
          {} as any,
          `Could not prepare the post for Bluesky, nothing was published: ${reason}`
        );
      }

      // Transient preparation error, nothing was created: disarm so the
      // workflow keeps polling and a later cycle re-arms.
      return {
        status: 'pending',
        pendingData: {
          ...pendingData,
          attempting: false,
          confirmed: false,
          prepFailures: (pendingData.prepFailures || 0) + 1,
        },
      };
    }

    let uri: string;
    try {
      setHeartbeatDetails('bluesky: create post');
      // @ts-ignore
      const created = await agent.post({
        text: rt.text,
        facets: rt.facets,
        createdAt: new Date().toISOString(),
        ...(Object.keys(embed).length > 0 ? { embed } : {}),
      });
      uri = created.uri;
    } catch (err: any) {
      // A definite 4xx rejection (invalid record, payload too large) means
      // the post was NOT created: fail it properly instead of leaving the
      // armed handshake to report a false "may already be published" warning.
      // Ambiguous answers (network errors, 5xx, 429) stay on the conservative
      // unknown-outcome path. No 408 exclusion: the xrpc client maps every
      // status it does not know - including 408 - to 400 before we see it.
      const status = err?.status;
      if (
        typeof status === 'number' &&
        status >= 400 &&
        status < 500 &&
        status !== 429
      ) {
        throw new BadBody(
          'bluesky',
          JSON.stringify(err?.error || err?.message || {}),
          {} as any,
          'Bluesky rejected the post, nothing was published, please check the content and try again'
        );
      }

      throw err;
    }

    return {
      status: 'completed',
      postId: uri,
      releaseURL: `https://bsky.app/profile/${integration.internalId}/post/${uri
        .split('/')
        .pop()}`,
    };
  }

  // Old blocking behavior, kept for workflow versions before v1.0.6 that still
  // run and don't know how to resolve a `pending` response - they wait for the
  // processing and create the post inside the activity like before.
  async post(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const [response] = await this.postPending(
      id,
      accessToken,
      postDetails,
      integration
    );

    let pendingData = response.pendingData;
    const started = Date.now();

    // eslint-disable-next-line no-constant-condition
    while (true) {
      // Cap below the 10-minute activity timeout of the old workflows using
      // this method: failing here is safe (the post is only created once the
      // video is processed), timing the activity out is not - a retried
      // activity would upload and publish again.
      if (Date.now() - started > 8 * 60 * 1000) {
        throw new BadBody(
          'bluesky',
          JSON.stringify({}),
          {} as any,
          'Video upload timed out, job did not complete'
        );
      }

      const check = await this.checkPostStatus(
        accessToken,
        pendingData,
        integration
      );

      if (check.status === 'pending') {
        pendingData = check.pendingData;
        await timer(20000);
        continue;
      }

      const result =
        check.status === 'ready'
          ? await this.finalizePost(accessToken, check.pendingData, integration)
          : check;

      if (result.status === 'completed') {
        return [
          {
            id: response.id,
            postId: result.postId,
            status: 'completed',
            releaseURL: result.releaseURL,
          },
        ];
      }

      pendingData = result.pendingData;

      // An armed pending just loops into the witnessing check; a de-armed one
      // is a transient preparation failure (login, image upload) - back off
      // before retrying instead of hammering the login endpoint.
      if (!(result.pendingData as BlueskyPendingData)?.attempting) {
        await timer(20000);
      }
    }
  }

  async comment(
    id: string,
    postId: string,
    lastCommentId: string | undefined,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const agent = await this.getAgent(integration);
    const [commentPost] = postDetails;

    const { embed } = await this.uploadMediaForPost(agent, commentPost);

    const rt = new RichText({
      text: commentPost.message,
    });

    await rt.detectFacets(agent);

    // Get the parent post info to get its CID
    const parentUri = lastCommentId || postId;

    // Fetch the parent post to get its CID
    const parentThread = await agent.getPostThread({
      uri: parentUri,
      depth: 0,
    });

    // @ts-ignore
    const parentCid = parentThread.data.thread.post?.cid;
    // @ts-ignore
    const rootUri = parentThread.data.thread.post?.record?.reply?.root?.uri || postId;
    // @ts-ignore
    const rootCid = parentThread.data.thread.post?.record?.reply?.root?.cid || parentCid;

    setHeartbeatDetails('bluesky: create post');
    // @ts-ignore
    const { cid, uri, commit } = await agent.post({
      text: rt.text,
      facets: rt.facets,
      createdAt: new Date().toISOString(),
      ...(Object.keys(embed).length > 0 ? { embed } : {}),
      reply: {
        root: {
          uri: rootUri,
          cid: rootCid,
        },
        parent: {
          uri: parentUri,
          cid: parentCid,
        },
      },
    });

    return [
      {
        id: commentPost.id,
        postId: uri,
        status: 'completed',
        releaseURL: `https://bsky.app/profile/${id}/post/${uri
          .split('/')
          .pop()}`,
      },
    ];
  }

  @Plug({
    identifier: 'bluesky-autoRepostPost',
    title: 'Auto Repost Posts',
    description:
      'When a post reached a certain number of likes, repost it to increase engagement (1 week old posts)',
    runEveryMilliseconds: 21600000,
    totalRuns: 3,
    fields: [
      {
        name: 'likesAmount',
        type: 'number',
        placeholder: 'Amount of likes',
        description: 'The amount of likes to trigger the repost',
        validation: /^\d+$/,
      },
    ],
  })
  async autoRepostPost(
    integration: Integration,
    id: string,
    fields: { likesAmount: string }
  ) {
    const body = JSON.parse(
      AuthService.fixedDecryption(integration.customInstanceDetails!)
    );
    const agent = new BskyAgent({
      service: body.service,
    });

    await agent.login({
      identifier: body.identifier,
      password: body.password,
    });

    const getThread = await agent.getPostThread({
      uri: id,
      depth: 0,
    });

    // @ts-ignore
    if (getThread.data.thread.post?.likeCount >= +fields.likesAmount) {
      await timer(2000);
      await agent.repost(
        // @ts-ignore
        getThread.data.thread.post?.uri,
        // @ts-ignore
        getThread.data.thread.post?.cid
      );
      return true;
    }

    return true;
  }

  @Plug({
    identifier: 'bluesky-autoPlugPost',
    title: 'Auto plug post',
    description:
      'When a post reached a certain number of likes, add another post to it so you followers get a notification about your promotion',
    runEveryMilliseconds: 21600000,
    totalRuns: 3,
    fields: [
      {
        name: 'likesAmount',
        type: 'number',
        placeholder: 'Amount of likes',
        description: 'The amount of likes to trigger the repost',
        validation: /^\d+$/,
      },
      {
        name: 'post',
        type: 'richtext',
        placeholder: 'Post to plug',
        description: 'Message content to plug',
        validation: /^[\s\S]{3,}$/g,
      },
    ],
  })
  async autoPlugPost(
    integration: Integration,
    id: string,
    fields: { likesAmount: string; post: string }
  ) {
    const body = JSON.parse(
      AuthService.fixedDecryption(integration.customInstanceDetails!)
    );
    const agent = new BskyAgent({
      service: body.service,
    });

    await agent.login({
      identifier: body.identifier,
      password: body.password,
    });

    const getThread = await agent.getPostThread({
      uri: id,
      depth: 0,
    });

    // @ts-ignore
    if (getThread.data.thread.post?.likeCount >= +fields.likesAmount) {
      await timer(2000);
      const rt = new RichText({
        text: stripHtmlValidation('normal', fields.post, true),
      });

      await agent.post({
        text: rt.text,
        facets: rt.facets,
        createdAt: new Date().toISOString(),
        reply: {
          root: {
            // @ts-ignore
            uri: getThread.data.thread.post?.uri,
            // @ts-ignore
            cid: getThread.data.thread.post?.cid,
          },
          parent: {
            // @ts-ignore
            uri: getThread.data.thread.post?.uri,
            // @ts-ignore
            cid: getThread.data.thread.post?.cid,
          },
        },
      });
      return true;
    }

    return true;
  }

  override async mention(
    token: string,
    d: { query: string },
    id: string,
    integration: Integration
  ) {
    const body = JSON.parse(
      AuthService.fixedDecryption(integration.customInstanceDetails!)
    );

    const agent = new BskyAgent({
      service: body.service,
    });

    await agent.login({
      identifier: body.identifier,
      password: body.password,
    });

    const list = await agent.searchActors({
      q: d.query,
    });

    return list.data.actors.map((p) => ({
      label: p.displayName,
      id: p.handle,
      image: p.avatar,
    }));
  }

  // Per-post numbers from the public AppView (no login needed for public
  // posts). Bluesky has no view count, so there is no "Views" row: the Results
  // page shows the total of the rows below as "Engagements".
  async postAnalytics(
    integrationId: string,
    accessToken: string,
    postId: string,
    date: number
  ): Promise<AnalyticsData[]> {
    if (!postId || !postId.startsWith('at://')) {
      return [];
    }
    const today = dayjs().format('YYYY-MM-DD');
    const res = await fetch(
      `https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(
        postId
      )}`,
      { headers: { accept: 'application/json' } }
    );
    if (!res.ok) {
      throw new Error(`Bluesky post lookup failed (${res.status})`);
    }
    const { posts } = await res.json();
    const post = posts?.[0];
    if (!post) {
      // deleted, or not visible to the public AppView
      throw new NoPostNumbers('Bluesky no longer shows this post');
    }
    const rows: [string, number | undefined][] = [
      ['Likes', post.likeCount],
      ['Reposts', post.repostCount],
      ['Replies', post.replyCount],
      ['Quotes', post.quoteCount],
    ];
    return rows
      .filter(([, n]) => typeof n === 'number')
      .map(([label, n]) => ({
        label,
        percentageChange: 0,
        data: [{ total: String(n), date: today }],
      }));
  }

  mentionFormat(idOrHandle: string, name: string) {
    return `@${idOrHandle}`;
  }
}
