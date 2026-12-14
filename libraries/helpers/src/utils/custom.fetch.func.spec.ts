import { customFetch } from './custom.fetch.func';

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('customFetch: step-up retry (security phase B5a)', () => {
  const original = global.fetch;
  afterEach(() => {
    global.fetch = original;
  });

  const make = (onStepUp: () => Promise<boolean>) =>
    customFetch({ baseUrl: 'https://api.test', onStepUp } as any, undefined, undefined, true);

  it('shows the dialog on 403 STEP_UP_REQUIRED, then retries the request once', async () => {
    const calls: number[] = [];
    global.fetch = jest.fn(async () => {
      calls.push(1);
      return calls.length === 1
        ? reply(403, { code: 'STEP_UP_REQUIRED' })
        : reply(200, { ok: true });
    }) as any;
    const onStepUp = jest.fn(async () => true);
    const res = await make(onStepUp)('/user/api-key/rotate', { method: 'POST' });
    expect(onStepUp).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
    expect(res.status).toBe(200);
  });

  it('does not retry when the person closes the dialog', async () => {
    global.fetch = jest.fn(async () => reply(403, { code: 'STEP_UP_REQUIRED' })) as any;
    const res = await make(async () => false)('/x', { method: 'POST' });
    expect((global.fetch as jest.Mock).mock.calls).toHaveLength(1);
    expect(res.status).toBe(403);
  });

  it('retries only once even if the second answer is the same 403', async () => {
    global.fetch = jest.fn(async () => reply(403, { code: 'STEP_UP_REQUIRED' })) as any;
    const onStepUp = jest.fn(async () => true);
    await make(onStepUp)('/x', { method: 'POST' });
    expect(onStepUp).toHaveBeenCalledTimes(1);
    expect((global.fetch as jest.Mock).mock.calls).toHaveLength(2);
  });

  it('leaves any other 403 alone', async () => {
    global.fetch = jest.fn(async () => reply(403, { code: 'SOMETHING_ELSE' })) as any;
    const onStepUp = jest.fn(async () => true);
    const res = await make(onStepUp)('/x');
    expect(onStepUp).not.toHaveBeenCalled();
    expect(res.status).toBe(403);
  });
});
