import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';

// In-app "create a new agent for me" for Moltbook.
// Endpoints follow https://www.moltbook.com/skill.md (v1.12.0):
//   POST /agents/register {name, description} -> {agent:{api_key, claim_url, verification_code}}
//   GET  /agents/status (Bearer key)          -> {status:'pending_claim'|'claimed'}
// The api_key is never returned to the browser and never logged: it is written
// (encrypted) to the pending table before anything is shown, and only read back
// server-side when the connect finishes.
const API = 'https://www.moltbook.com/api/v1';

export type MoltbookRegisterErrorKind =
  | 'invalid_name'
  | 'name_taken'
  | 'rate_limited'
  | 'unavailable'
  | 'bad_response'
  | 'not_saved';

export class MoltbookRegisterError extends Error {
  constructor(
    public kind: MoltbookRegisterErrorKind,
    message: string,
    public retryAfterSeconds?: number
  ) {
    super(message);
  }
}

// Conservative rule of ours (skill.md gives none): letters, digits, _ and -.
const NAME_RE = /^[A-Za-z0-9_-]{3,30}$/;

export const validateAgentName = (name: string): string | null => {
  const n = (name || '').trim();
  if (!n) return 'Give your agent a name.';
  if (n.length < 3 || n.length > 30) {
    return 'The agent name must be 3 to 30 characters long.';
  }
  if (!NAME_RE.test(n)) {
    return 'The agent name can only use letters, numbers, dashes and underscores (no spaces).';
  }
  return null;
};

// Turns a workspace name into a valid agent name suggestion.
export const suggestAgentName = (workspaceName?: string): string => {
  const base = (workspaceName || '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const name = base.length >= 3 ? `${base}_agent` : 'my_agent';
  return name.slice(0, 30);
};

export const cleanDescription = (description: string, workspaceName?: string) => {
  const d = (description || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, 300);
  if (d) return d;
  return `AI-assisted agent for ${workspaceName?.trim() || 'my workspace'}, posting via ViralGenHub`.slice(
    0,
    300
  );
};

// Moltbook has been seen to send raw control characters (newlines, tabs)
// inside JSON strings, which JSON.parse rejects. Escape them inside strings
// and parse again; as a last resort pull the three fields out with a regex.
export const parseLenient = (raw: string): any => {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (err) {
    // fall through
  }
  let out = '';
  let inString = false;
  let escaped = false;
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (code < 0x20 || code === 0x7f) {
        out +=
          ch === '\n'
            ? '\\n'
            : ch === '\r'
            ? '\\r'
            : ch === '\t'
            ? '\\t'
            : `\\u${code.toString(16).padStart(4, '0')}`;
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  try {
    return JSON.parse(out);
  } catch (err) {
    // fall through
  }
  const pick = (field: string) =>
    new RegExp(`"${field}"\\s*:\\s*"([^"]*)"`).exec(raw)?.[1];
  const api_key = pick('api_key');
  if (!api_key) return {};
  return {
    agent: {
      api_key,
      claim_url: pick('claim_url'),
      verification_code: pick('verification_code'),
    },
  };
};

const call = async (
  path: string,
  init: { method: string; apiKey?: string; body?: object }
) => {
  const response = await fetch(`${API}${path}`, {
    method: init.method,
    headers: {
      ...(init.apiKey ? { Authorization: `Bearer ${init.apiKey}` } : {}),
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    // @ts-ignore - undici-only option, as elsewhere
    dispatcher: getSsrfSafeDispatcher(),
  });
  const raw = await response.text().catch(() => '');
  return { status: response.status, body: parseLenient(raw) || {} };
};

const NAME_TAKEN_RE = /taken|already (exists?|registered|in use|used)|in use|not available|unavailable name|duplicate/i;

export type RegisteredAgent = {
  apiKey: string;
  claimUrl: string;
  verificationCode: string;
};

export const registerAgent = async (
  name: string,
  description: string
): Promise<RegisteredAgent> => {
  const invalid = validateAgentName(name);
  if (invalid) throw new MoltbookRegisterError('invalid_name', invalid);

  let res: { status: number; body: any };
  try {
    res = await call('/agents/register', {
      method: 'POST',
      body: { name: name.trim(), description },
    });
  } catch (err) {
    throw new MoltbookRegisterError(
      'unavailable',
      'Could not reach Moltbook. Try again in a moment.'
    );
  }

  const b = res.body || {};
  if (res.status === 429) {
    const secs = Number(b.retry_after_seconds ?? (b.retry_after_minutes ? b.retry_after_minutes * 60 : NaN));
    const wait = Number.isFinite(secs) && secs > 0 ? Math.ceil(secs / 60) : 0;
    throw new MoltbookRegisterError(
      'rate_limited',
      `Moltbook is limiting new agent sign-ups right now. Try again ${
        wait ? `in about ${wait} minute(s)` : 'in a little while'
      }.`,
      Number.isFinite(secs) ? secs : undefined
    );
  }

  const text = `${b.error || ''} ${b.message || ''} ${b.hint || ''}`;
  if (res.status === 409 || (res.status >= 400 && res.status < 500 && NAME_TAKEN_RE.test(text))) {
    throw new MoltbookRegisterError(
      'name_taken',
      'That agent name is already taken on Moltbook. Pick a different name.'
    );
  }
  if (res.status >= 500) {
    throw new MoltbookRegisterError(
      'unavailable',
      'Moltbook is having trouble right now. Try again in a moment.'
    );
  }
  if (res.status >= 400 || b.success === false) {
    const msg = [b.error || b.message, b.hint].filter(Boolean).join(' ');
    throw new MoltbookRegisterError(
      'bad_response',
      msg ? `Moltbook said: ${msg}` : `Moltbook refused the sign-up (HTTP ${res.status}).`
    );
  }

  const agent = b.agent ?? b.data?.agent ?? b.data ?? b;
  const apiKey = agent?.api_key;
  if (typeof apiKey !== 'string' || !apiKey) {
    throw new MoltbookRegisterError(
      'bad_response',
      'Moltbook answered but did not return an agent key. Nothing was saved; try again.'
    );
  }
  return {
    apiKey,
    claimUrl: String(agent.claim_url || ''),
    verificationCode: String(agent.verification_code || ''),
  };
};

export type AgentStatus = 'pending_claim' | 'claimed' | 'rejected' | 'unknown';

export const checkAgentStatus = async (apiKey: string): Promise<AgentStatus> => {
  try {
    const res = await call('/agents/status', { method: 'GET', apiKey });
    if (res.status === 401 || res.status === 403) return 'rejected';
    if (res.status !== 200) return 'unknown';
    const s = res.body?.data?.status ?? res.body?.status;
    return s === 'claimed' || s === 'pending_claim' ? s : 'unknown';
  } catch (err) {
    return 'unknown';
  }
};

// ---- pending registration, one per organization ----

export type PendingRecord = {
  name: string;
  description: string;
  apiKey: string;
  claimUrl: string;
  verificationCode: string;
  createdAt: number;
};

export type PendingView = {
  pending: boolean;
  name?: string;
  claimUrl?: string;
  verificationCode?: string;
  status?: AgentStatus;
};

export type PendingStoreRow = {
  orgId: string;
  name: string;
  description: string;
  encryptedApiKey: string;
  claimUrl: string;
  verificationCode: string;
  createdAt?: Date;
};

// Satisfied by MoltbookPendingRepository (database table).
export type PendingStore = {
  get(orgId: string): Promise<PendingStoreRow | null | undefined>;
  save(row: PendingStoreRow): Promise<any>;
  delete(orgId: string): Promise<any>;
};

export type PendingDeps = {
  store: PendingStore;
  encrypt: (v: string) => string;
  decrypt: (v: string) => string;
};

export const createMoltbookRegistration = (deps: PendingDeps) => {
  const read = async (orgId: string): Promise<PendingRecord | undefined> => {
    const row = await deps.store.get(orgId);
    if (!row) return undefined;
    try {
      return {
        name: row.name,
        description: row.description,
        apiKey: deps.decrypt(row.encryptedApiKey),
        claimUrl: row.claimUrl,
        verificationCode: row.verificationCode,
        createdAt: row.createdAt ? new Date(row.createdAt).getTime() : Date.now(),
      };
    } catch (err) {
      return undefined;
    }
  };

  const view = (r: PendingRecord, status: AgentStatus): PendingView => ({
    pending: true,
    name: r.name,
    claimUrl: r.claimUrl,
    verificationCode: r.verificationCode,
    status,
  });

  return {
    // Registers an agent and stores its key BEFORE returning anything.
    // If this organization already has a pending agent, that one is returned
    // instead of making a second.
    async start(orgId: string, name: string, description: string): Promise<PendingView> {
      const existing = await read(orgId);
      if (existing) {
        const status = await checkAgentStatus(existing.apiKey);
        if (status !== 'rejected') return view(existing, status);
        await deps.store.delete(orgId);
      }

      const agent = await registerAgent(name, description);
      const record: PendingRecord = {
        name: name.trim(),
        description,
        ...agent,
        createdAt: Date.now(),
      };
      let saved = false;
      for (let attempt = 0; attempt < 3 && !saved; attempt++) {
        try {
          // No expiry: the key must outlive a closed tab (and a Redis restart).
          await deps.store.save({
            orgId,
            name: record.name,
            description: record.description,
            encryptedApiKey: deps.encrypt(record.apiKey),
            claimUrl: record.claimUrl,
            verificationCode: record.verificationCode,
          });
          saved = (await read(orgId))?.apiKey === agent.apiKey;
        } catch (err) {
          saved = false;
        }
      }
      if (!saved) {
        throw new MoltbookRegisterError(
          'not_saved',
          'The agent was created on Moltbook but we could not save it. Please contact support before trying again.'
        );
      }
      return view(record, 'pending_claim');
    },

    async view(orgId: string): Promise<PendingView> {
      const r = await read(orgId);
      if (!r) return { pending: false };
      const status = await checkAgentStatus(r.apiKey);
      if (status === 'rejected') {
        // The key no longer works, so keeping it protects nothing.
        await deps.store.delete(orgId);
        return { pending: false };
      }
      return view(r, status);
    },

    // Server-side only: swaps the placeholder code for the stored key, but only
    // once Moltbook says the agent is claimed.
    async codeForConnect(orgId: string): Promise<string | undefined> {
      const r = await read(orgId);
      if (!r) return undefined;
      if ((await checkAgentStatus(r.apiKey)) !== 'claimed') return undefined;
      return Buffer.from(JSON.stringify({ apiKey: r.apiKey })).toString('base64');
    },

    async clear(orgId: string) {
      await deps.store.delete(orgId);
    },
  };
};

export const PENDING_CONNECT_CODE = Buffer.from(
  JSON.stringify({ pendingRegistration: true })
).toString('base64');

export const isPendingConnectCode = (code: string) => {
  try {
    return JSON.parse(Buffer.from(code, 'base64').toString())?.pendingRegistration === true;
  } catch (err) {
    return false;
  }
};
