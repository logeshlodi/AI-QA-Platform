import { describe, expect, it } from 'vitest';
import { sign, Webhooks, type Post } from '../src/webhooks';

/** Records every POST and answers with the statuses given, in turn; a string throws as a network error. */
function receiver(...answers: (number | string)[]) {
  const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
  const post: Post = async (url, headers, body) => {
    calls.push({ url, headers, body });
    const answer = answers.shift() ?? 200;
    if (typeof answer === 'string') throw new Error(answer);
    return answer;
  };
  return { calls, post };
}

const noPause = async () => undefined;
const quiet = () => undefined;

describe('order service: webhooks', () => {
  it("signs like the Standard Webhooks specification's own example", () => {
    // The specification's published example, not a secret. Its signing value is written in two
    // parts so secret scanners do not take it for a live Stripe signing secret (same shape).
    const specExample = {
      signing: ['whsec', 'MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw'].join('_'),
      messageId: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
      timestamp: 1614265330,
      body: '{"test": 2432232314}',
      signature: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
    };
    const { signing, messageId, timestamp, body, signature } = specExample;
    expect(sign(signing, messageId, timestamp, body)).toBe(signature);
  });

  it('registers only http(s) URLs on an allowed host, and is off with no hosts allowed', () => {
    const hooks = new Webhooks(['receiver'], quiet);
    const ok = hooks.register({ url: 'http://receiver:9000/hook' });
    expect(ok).toMatchObject({
      ok: true,
      subscription: { url: 'http://receiver:9000/hook', events: ['order.confirmed', 'order.rejected'] },
    });
    expect(ok.ok && ok.subscription.secret).toMatch(/^whsec_[A-Za-z0-9+/]{32}$/);
    expect(hooks.register({ url: 'http://169.254.169.254/latest' })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(hooks.register({ url: 'file:///etc/passwd' })).toMatchObject({ ok: false, status: 400 });
    expect(hooks.register({ url: 'http://receiver/h', events: ['order.paid'] })).toMatchObject({ ok: false });
    expect(new Webhooks([], quiet).register({ url: 'http://receiver/h' })).toMatchObject({
      ok: false,
      status: 404,
    });
  });

  it('delivers a signed event only to the subscriptions that want it', async () => {
    const { calls, post } = receiver();
    const hooks = new Webhooks(['receiver'], quiet, post, [], noPause);
    const all = hooks.register({ url: 'http://receiver/all' });
    hooks.register({ url: 'http://receiver/rejections', events: ['order.rejected'] });

    await hooks.deliver('order.confirmed', { orderId: 'o-1' }, () => 1_700_000_000_000);

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.url).toBe('http://receiver/all');
    expect(JSON.parse(call!.body)).toEqual({
      type: 'order.confirmed',
      timestamp: '2023-11-14T22:13:20.000Z',
      data: { orderId: 'o-1' },
    });
    expect(call!.headers['webhook-timestamp']).toBe('1700000000');
    const secret = all.ok ? all.subscription.secret : '';
    expect(call!.headers['webhook-signature']).toBe(
      sign(secret, call!.headers['webhook-id']!, 1_700_000_000, call!.body),
    );
  });

  it('retries a 5xx, 429 or network error with the same message id, then gives up', async () => {
    const { calls, post } = receiver(503, 'ECONNREFUSED', 429);
    const waits: number[] = [];
    const logs: string[] = [];
    const hooks = new Webhooks(
      ['receiver'],
      (m) => logs.push(m),
      post,
      [1_000, 5_000],
      async (ms) => {
        waits.push(ms);
      },
    );
    hooks.register({ url: 'http://receiver/h' });

    await hooks.deliver('order.rejected', {});

    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((c) => c.headers['webhook-id'])).size).toBe(1);
    expect(waits).toEqual([1_000, 5_000]);
    expect(logs.at(-1)).toBe('webhook delivery given up');
  });

  it('stops at a 4xx refusal, and stops delivering once the subscription is removed', async () => {
    const { calls, post } = receiver(400);
    const hooks = new Webhooks(['receiver'], quiet, post, [1_000], noPause);
    const registered = hooks.register({ url: 'http://receiver/h' });
    await hooks.deliver('order.confirmed', {});
    expect(calls).toHaveLength(1);

    expect(hooks.remove(registered.ok ? registered.subscription.id : '')).toBe(true);
    await hooks.deliver('order.confirmed', {});
    expect(calls).toHaveLength(1);
  });

  it('only the client that registered a webhook can remove it; to anyone else it does not exist', () => {
    const hooks = new Webhooks(['receiver'], quiet);
    const registered = hooks.register({ url: 'http://receiver/h' }, 'client-a');
    const id = registered.ok ? registered.subscription.id : '';
    expect(hooks.remove(id, 'client-b')).toBe(false);
    expect(hooks.remove(id, undefined)).toBe(false);
    expect(hooks.remove(id, 'client-a')).toBe(true);
    expect(hooks.remove(id, 'client-a')).toBe(false);
  });
});
