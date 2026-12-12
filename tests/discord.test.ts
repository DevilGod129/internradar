import { describe, expect, it, vi } from 'vitest';
import { DiscordNotifier } from '../lib/discord';
import { NotifyError } from '../lib/errors';

const WEBHOOK_URL = 'https://discord.com/api/webhooks/1234567890/abcdefghijklmnop';
const base: Parameters<DiscordNotifier['send']>[0] = {
  siteName: 'Acme', title: 'Backend Intern', deadlineText: '2026-07-01',
  applyUrl: 'https://acme.test/apply', pageUrl: 'https://acme.test/careers',
};

function makeFetch(responder: (n: number) => Response | Promise<Response>) {
  let calls = 0;
  const fn = vi.fn<(url: string | URL, init?: RequestInit) => Promise<Response>>(
    async () => {
      calls += 1;
      return responder(calls);
    }
  );
  return { fn, calls: () => calls };
}

function bodyOf(init: { body: string | null } | undefined) {
  return JSON.parse((init?.body ?? '') as string);
}

describe('DiscordNotifier', () => {
  it('POSTs one embed with fields and allowed_mentions', async () => {
    const { fn } = makeFetch(() => new Response(null, { status: 204 }));
    const notifier = new DiscordNotifier(WEBHOOK_URL, fn as unknown as typeof fetch);
    await notifier.send(base);
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe(WEBHOOK_URL);
    expect(init?.method).toBe('POST');
    const p = bodyOf(init as unknown as { body: string | null });
    const e = ((p as { embeds: unknown[] }).embeds[0] as { title: string; url: string; fields: unknown[] });
    expect(p).toMatchObject({ allowed_mentions: { parse: [] } });
    expect(e.title).toBe('Backend Intern');
    expect(e.url).toBe('https://acme.test/careers');
    expect(e.fields).toEqual([
      { name: 'Company', value: 'Acme', inline: true },
      { name: 'Deadline', value: '2026-07-01', inline: true },
      { name: 'Apply link', value: 'https://acme.test/apply', inline: true },
    ]);
  });

  it('falls back to "Not specified" deadline and pageUrl apply link', async () => {
    const { fn } = makeFetch(() => new Response(null, { status: 204 }));
    const notifier = new DiscordNotifier(WEBHOOK_URL, fn as unknown as typeof fetch);
    await notifier.send({ ...base, deadlineText: null, applyUrl: null });
    const p = bodyOf(fn.mock.calls[0][1] as unknown as { body: string | null }) as { embeds: unknown[] };
    const fields = (p.embeds[0] as { fields: { name: string; value: string }[] }).fields;
    expect(fields).toEqual([
      { name: 'Company', value: 'Acme', inline: true },
      { name: 'Deadline', value: 'Not specified', inline: true },
      { name: 'Apply link', value: 'https://acme.test/careers', inline: true },
    ]);
  });

  it('truncates title to 256 and field values to 1024', async () => {
    const { fn } = makeFetch(() => new Response(null, { status: 204 }));
    const notifier = new DiscordNotifier(WEBHOOK_URL, fn as unknown as typeof fetch);
    await notifier.send({ ...base, title: 'A'.repeat(300), siteName: 'B'.repeat(2000), applyUrl: 'C'.repeat(2000) });
    const p = bodyOf(fn.mock.calls[0][1] as unknown as { body: string | null });
    const e = ((p as { embeds: unknown[] }).embeds[0] as { title: string; fields: { value: string }[] });
    expect(e.title).toHaveLength(256);
    expect(e.fields[0].value).toHaveLength(1024);
    expect(e.fields[2].value).toHaveLength(1024);
  });

  it('throws NOTIFY_HTTP_ERROR on non-2xx and never leaks the webhook URL', async () => {
    const { fn } = makeFetch(() => new Response('bad', { status: 400 }));
    const notifier = new DiscordNotifier(WEBHOOK_URL, fn as unknown as typeof fetch);
    let msg = '';
    try { await notifier.send(base); } catch (err) { msg = (err as Error).message; }
    expect(msg).not.toContain(WEBHOOK_URL);
    await expect(notifier.send(base)).rejects.toMatchObject({ code: 'NOTIFY_HTTP_ERROR', status: 400 });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('retries once after 429 using retry_after seconds then succeeds', async () => {
    const sleep = vi.fn(async () => {});
    const { fn } = makeFetch((n) => (n === 1 ? new Response(JSON.stringify({ retry_after: 0.5 }), { status: 429 }) : new Response(null, { status: 204 })));
    const notifier = new DiscordNotifier(WEBHOOK_URL, fn as unknown as typeof fetch, sleep);
    await notifier.send(base);
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(500);
  });

  it('caps fractional retry_after seconds wait at 5 seconds', async () => {
    const sleep = vi.fn(async () => {});
    const { fn } = makeFetch((n) => (n === 1 ? new Response(JSON.stringify({ retry_after: 12 }), { status: 429 }) : new Response(null, { status: 204 })));
    const notifier = new DiscordNotifier(WEBHOOK_URL, fn as unknown as typeof fetch, sleep);
    await notifier.send(base);
    expect(sleep).toHaveBeenCalledWith(5000);
  });

  it('sends title containing @everyone with allowed_mentions parse empty', async () => {
    const { fn } = makeFetch(() => new Response(null, { status: 204 }));
    const notifier = new DiscordNotifier(WEBHOOK_URL, fn as unknown as typeof fetch);
    await notifier.send({ ...base, title: 'Notice @everyone here' });
    const p = bodyOf(fn.mock.calls[0][1] as unknown as { body: string | null });
    expect(p).toMatchObject({ allowed_mentions: { parse: [] } });
  });

  it('uses retry-after header when body lacks retry_after', async () => {
    const sleep = vi.fn(async () => {});
    const { fn } = makeFetch((n) => (n === 1 ? new Response(null, { status: 429, headers: { 'retry-after': '3' } }) : new Response(null, { status: 204 })));
    const notifier = new DiscordNotifier(WEBHOOK_URL, fn as unknown as typeof fetch, sleep);
    await notifier.send(base);
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  it('throws NOTIFY_HTTP_ERROR when retry after 429 still fails', async () => {
    const { fn } = makeFetch(() => new Response(JSON.stringify({ retry_after: 1 }), { status: 429 }));
    const notifier = new DiscordNotifier(WEBHOOK_URL, fn as unknown as typeof fetch);
    await expect(notifier.send(base)).rejects.toMatchObject({ code: 'NOTIFY_HTTP_ERROR', status: 429 });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid webhook URLs in the constructor', () => {
    for (const bad of ['http://discord.com/api/webhooks/1/a', 'https://discordapp.net/api/webhooks/1/a', 'https://example.com/a', 'not-a-url', '']) {
      expect(() => new DiscordNotifier(bad)).toThrow(NotifyError);
    }
    expect(() => new DiscordNotifier('https://discord.com/api/webhooks/1/a')).not.toThrow();
    expect(() => new DiscordNotifier('https://discordapp.com/api/webhooks/1/a')).not.toThrow();
  });

  it('wraps transport failure as NOTIFY_NETWORK_ERROR without leaking the URL', async () => {
    const fn = vi.fn(async (): Promise<Response> => { throw new TypeError('getaddrinfo ENOTFOUND'); });
    const notifier = new DiscordNotifier(WEBHOOK_URL, fn as unknown as typeof fetch);
    let msg = '';
    try { await notifier.send(base); } catch (err) { msg = (err as Error).message; }
    expect(msg).not.toContain(WEBHOOK_URL);
    await expect(notifier.send(base)).rejects.toMatchObject({ code: 'NOTIFY_NETWORK_ERROR' });
  });
});

