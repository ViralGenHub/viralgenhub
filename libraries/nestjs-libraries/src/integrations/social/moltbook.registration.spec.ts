import 'reflect-metadata';
import {
  createMoltbookRegistration,
  isPendingConnectCode,
  MoltbookRegisterError,
  parseLenient,
  PENDING_CONNECT_CODE,
  registerAgent,
  suggestAgentName,
  validateAgentName,
} from './moltbook.registration';

// No network: global fetch is replaced per test.
describe('Moltbook in-app registration', () => {
  let fetchMock: jest.SpyInstance;
  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
  });
  afterEach(() => {
    fetchMock.mockRestore();
  });

  const ok = {
    agent: {
      api_key: 'moltbook_secret123',
      claim_url: 'https://www.moltbook.com/claim/moltbook_claim_x',
      verification_code: 'reef-X4B2',
    },
    important: 'SAVE YOUR API KEY',
  };
  const json = (body: object, status = 200) =>
    new Response(JSON.stringify(body), { status });
  const raw = (text: string, status = 200) => new Response(text, { status });

  const memory = () => {
    const data = new Map<string, any>();
    return {
      data,
      store: {
        get: async (orgId: string) => data.get(orgId) ?? null,
        save: async (row: any) => (
          data.set(row.orgId, { ...row, createdAt: new Date() }), row
        ),
        delete: async (orgId: string) => (data.delete(orgId), undefined),
      },
      encrypt: (v: string) => Buffer.from(v).toString('hex'),
      decrypt: (v: string) => Buffer.from(v, 'hex').toString(),
    };
  };

  describe('input rules', () => {
    it('validates names', () => {
      expect(validateAgentName('good_name-1')).toBeNull();
      expect(validateAgentName('')).toMatch(/name/);
      expect(validateAgentName('ab')).toMatch(/3 to 30/);
      expect(validateAgentName('has space')).toMatch(/letters, numbers/);
      expect(validateAgentName('emoji😀name')).toMatch(/letters, numbers/);
      expect(validateAgentName('x'.repeat(31))).toMatch(/3 to 30/);
    });
    it('suggests a valid name from a workspace name', () => {
      expect(validateAgentName(suggestAgentName('Acme Co. Ltd!'))).toBeNull();
      expect(validateAgentName(suggestAgentName('日本'))).toBeNull();
      expect(validateAgentName(suggestAgentName(undefined))).toBeNull();
    });
    it('does not call Moltbook for an invalid name', async () => {
      await expect(registerAgent('no good', 'd')).rejects.toMatchObject({
        kind: 'invalid_name',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('registerAgent', () => {
    it('registers and returns key, claim url and code', async () => {
      fetchMock.mockResolvedValueOnce(json(ok));
      await expect(registerAgent('my_agent', 'does things')).resolves.toEqual({
        apiKey: 'moltbook_secret123',
        claimUrl: 'https://www.moltbook.com/claim/moltbook_claim_x',
        verificationCode: 'reef-X4B2',
      });
      expect(fetchMock.mock.calls[0][0]).toBe(
        'https://www.moltbook.com/api/v1/agents/register'
      );
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
        name: 'my_agent',
        description: 'does things',
      });
    });

    it('says plainly when the name is taken (409 and by text)', async () => {
      fetchMock.mockResolvedValueOnce(json({ success: false, error: 'x' }, 409));
      await expect(registerAgent('my_agent', 'd')).rejects.toMatchObject({
        kind: 'name_taken',
        message: expect.stringMatching(/already taken/),
      });
      fetchMock.mockResolvedValueOnce(
        json({ success: false, error: 'Agent name already exists', hint: 'x' }, 400)
      );
      await expect(registerAgent('my_agent', 'd')).rejects.toMatchObject({
        kind: 'name_taken',
      });
    });

    it('turns a 429 into a wait message', async () => {
      fetchMock.mockResolvedValueOnce(
        json({ message: 'Rate limit exceeded', retry_after_seconds: 600 }, 429)
      );
      const err: MoltbookRegisterError = await registerAgent('my_agent', 'd').catch(
        (e) => e
      );
      expect(err.kind).toBe('rate_limited');
      expect(err.message).toMatch(/about 10 minute/);
      expect(err.retryAfterSeconds).toBe(600);
    });

    it('survives control characters inside JSON strings', async () => {
      const text =
        '{"agent":{"api_key":"moltbook_k1","claim_url":"https://www.moltbook.com/claim/c","verification_code":"reef-AAAA"},"important":"line one\nline\ttwo\u0001"}';
      expect(() => JSON.parse(text)).toThrow();
      fetchMock.mockResolvedValueOnce(raw(text));
      await expect(registerAgent('my_agent', 'd')).resolves.toMatchObject({
        apiKey: 'moltbook_k1',
        verificationCode: 'reef-AAAA',
      });
    });

    it('falls back to field extraction for badly broken JSON', () => {
      const broken =
        '{"agent":{"api_key":"moltbook_k2","claim_url":"u","verification_code":"c"}, "important": "oops';
      expect(parseLenient(broken).agent.api_key).toBe('moltbook_k2');
    });

    it('reports a response without a key, and server errors', async () => {
      fetchMock.mockResolvedValueOnce(json({ success: true }));
      await expect(registerAgent('my_agent', 'd')).rejects.toMatchObject({
        kind: 'bad_response',
      });
      fetchMock.mockResolvedValueOnce(raw('boom', 502));
      await expect(registerAgent('my_agent', 'd')).rejects.toMatchObject({
        kind: 'unavailable',
      });
      fetchMock.mockRejectedValueOnce(new Error('down'));
      await expect(registerAgent('my_agent', 'd')).rejects.toMatchObject({
        kind: 'unavailable',
      });
    });
  });

  describe('pending registration per organization', () => {
    it('writes the key before returning and never exposes it', async () => {
      const m = memory();
      const reg = createMoltbookRegistration(m);
      fetchMock.mockResolvedValueOnce(json(ok));
      const view = await reg.start('org1', 'my_agent', 'd');

      expect(JSON.stringify(view)).not.toContain('moltbook_secret123');
      expect(view).toMatchObject({
        pending: true,
        name: 'my_agent',
        status: 'pending_claim',
        verificationCode: 'reef-X4B2',
      });
      // stored encrypted, key present only in the decrypted record
      const stored = m.data.get('org1')!;
      expect(JSON.stringify(stored)).not.toContain('moltbook_secret123');
      expect(m.decrypt(stored.encryptedApiKey)).toBe('moltbook_secret123');
      expect(stored).toMatchObject({
        name: 'my_agent',
        claimUrl: 'https://www.moltbook.com/claim/moltbook_claim_x',
        verificationCode: 'reef-X4B2',
      });
    });

    it('fails loudly if the key cannot be saved', async () => {
      const m = memory();
      m.store.save = async () => {
        throw new Error('db down');
      };
      fetchMock.mockResolvedValueOnce(json(ok));
      await expect(
        createMoltbookRegistration(m).start('org1', 'my_agent', 'd')
      ).rejects.toMatchObject({ kind: 'not_saved' });
    });

    it('stays pending, then moves on when claimed; resume shows the link again', async () => {
      const m = memory();
      const reg = createMoltbookRegistration(m);
      fetchMock.mockResolvedValueOnce(json(ok));
      await reg.start('org1', 'my_agent', 'd');

      // modal closed and reopened: pending, claim link shown again
      fetchMock.mockResolvedValueOnce(json({ status: 'pending_claim' }));
      await expect(reg.view('org1')).resolves.toMatchObject({
        pending: true,
        status: 'pending_claim',
        claimUrl: 'https://www.moltbook.com/claim/moltbook_claim_x',
      });
      expect(fetchMock.mock.calls[1][0]).toBe(
        'https://www.moltbook.com/api/v1/agents/status'
      );
      expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(
        'Bearer moltbook_secret123'
      );

      // not claimed yet: the connect step gets no key
      fetchMock.mockResolvedValueOnce(json({ status: 'pending_claim' }));
      await expect(reg.codeForConnect('org1')).resolves.toBeUndefined();

      // claimed
      fetchMock.mockResolvedValueOnce(json({ status: 'claimed' }));
      await expect(reg.view('org1')).resolves.toMatchObject({ status: 'claimed' });

      fetchMock.mockResolvedValueOnce(json({ status: 'claimed' }));
      const code = await reg.codeForConnect('org1');
      expect(JSON.parse(Buffer.from(code!, 'base64').toString())).toEqual({
        apiKey: 'moltbook_secret123',
      });

      await reg.clear('org1');
      await expect(reg.view('org1')).resolves.toEqual({ pending: false });
    });

    it('does not register a second agent while one is pending', async () => {
      const m = memory();
      const reg = createMoltbookRegistration(m);
      fetchMock.mockResolvedValueOnce(json(ok));
      await reg.start('org1', 'my_agent', 'd');
      fetchMock.mockResolvedValueOnce(json({ status: 'pending_claim' }));
      const again = await reg.start('org1', 'other_name', 'd');
      expect(again.name).toBe('my_agent');
      expect(fetchMock).toHaveBeenCalledTimes(2); // register + one status
    });

    it('drops a pending agent whose key Moltbook rejects', async () => {
      const m = memory();
      const reg = createMoltbookRegistration(m);
      fetchMock.mockResolvedValueOnce(json(ok));
      await reg.start('org1', 'my_agent', 'd');
      fetchMock.mockResolvedValueOnce(json({ error: 'bad key' }, 401));
      await expect(reg.view('org1')).resolves.toEqual({ pending: false });
      expect(m.data.size).toBe(0);
    });

    it('recognises the connect placeholder', () => {
      expect(isPendingConnectCode(PENDING_CONNECT_CODE)).toBe(true);
      expect(
        isPendingConnectCode(
          Buffer.from(JSON.stringify({ apiKey: 'moltbook_x' })).toString('base64')
        )
      ).toBe(false);
      expect(isPendingConnectCode('%%%')).toBe(false);
    });
  });
});
