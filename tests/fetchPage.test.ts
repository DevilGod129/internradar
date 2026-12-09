import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_USER_AGENT, fetchPage } from '@/lib/fetchPage';
import { FetchError, type FetchErrorCode } from '@/lib/errors';

const syntheticHtml = fs.readFileSync(path.join(__dirname, 'fixtures', 'synthetic.html'), 'utf-8');
const syntheticRobots = fs.readFileSync(path.join(__dirname, 'fixtures', 'robots.txt'), 'utf-8');

async function expectErrorCode(promise: Promise<unknown>, code: FetchErrorCode) {
  try {
    await promise;
    expect.unreachable(`Expected FetchError(${code})`);
  } catch (err) {
    expect(err).toBeInstanceOf(FetchError);
    expect((err as FetchError).code).toBe(code);
  }
}

describe('fetchPage', () => {
  it('fetches allowed page with identifiable User-Agent', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      const u = url.toString();
      if (u.endsWith('/robots.txt')) return new Response(syntheticRobots, { status: 200 });
      return new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    });

    const res = await fetchPage('https://example.com/careers', { fetchFn: mockFetch as unknown as typeof fetch });
    expect(res.status).toBe(200);
    expect(res.html).toContain('Careers &amp; Opportunities');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://example.com/careers',
      expect.objectContaining({
        redirect: 'manual',
        headers: expect.objectContaining({ 'User-Agent': DEFAULT_USER_AGENT }),
      })
    );
  });

  it('refuses non-HTTP/HTTPS protocols with BAD_PROTOCOL', async () => {
    const mockFetch = vi.fn();
    await expectErrorCode(
      fetchPage('ftp://example.com/careers', { fetchFn: mockFetch as unknown as typeof fetch }),
      'BAD_PROTOCOL'
    );
    await expectErrorCode(
      fetchPage('file:///etc/passwd', { fetchFn: mockFetch as unknown as typeof fetch }),
      'BAD_PROTOCOL'
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('handles robots.txt: disallowed=ROBOTS_DISALLOWED, 404=allowed, 5xx=HTTP_ERROR, timeout=TIMEOUT', async () => {
    const disallowedFetch = vi.fn().mockImplementation(async (url: string | URL) =>
      url.toString().endsWith('/robots.txt')
        ? new Response(syntheticRobots, { status: 200 })
        : new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } })
    );
    await expectErrorCode(
      fetchPage('https://example.com/disallowed-careers/', { fetchFn: disallowedFetch as unknown as typeof fetch }),
      'ROBOTS_DISALLOWED'
    );

    const notFoundRobotsFetch = vi.fn().mockImplementation(async (url: string | URL) =>
      url.toString().endsWith('/robots.txt')
        ? new Response('Not Found', { status: 404 })
        : new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } })
    );
    const ok = await fetchPage('https://example.com/disallowed-careers/', {
      fetchFn: notFoundRobotsFetch as unknown as typeof fetch,
    });
    expect(ok.status).toBe(200);

    const err500RobotsFetch = vi.fn().mockResolvedValue(new Response('Server Error', { status: 503 }));
    await expectErrorCode(
      fetchPage('https://example.com/careers', { fetchFn: err500RobotsFetch as unknown as typeof fetch }),
      'HTTP_ERROR'
    );

    const timeoutRobotsFetch = vi.fn().mockImplementation((_u: string | URL, init?: RequestInit) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        });
      })
    );
    await expectErrorCode(
      fetchPage('https://example.com/careers', { fetchFn: timeoutRobotsFetch as unknown as typeof fetch, timeoutMs: 25 }),
      'TIMEOUT'
    );
  });


  it('follows redirects manually, re-checks robots.txt and protocol, and fails over 5 hops', async () => {
    const disallowedRedirectFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      const u = url.toString();
      if (u === 'https://a.example/robots.txt') return new Response('', { status: 404 });
      if (u === 'https://a.example/go') {
        return new Response(null, { status: 302, headers: { location: 'https://b.example/blocked' } });
      }
      if (u === 'https://b.example/robots.txt') return new Response('User-agent: *\nDisallow: /', { status: 200 });
      return new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    });
    await expectErrorCode(
      fetchPage('https://a.example/go', { fetchFn: disallowedRedirectFetch as unknown as typeof fetch }),
      'ROBOTS_DISALLOWED'
    );

    const badProtocolRedirectFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      if (url.toString().endsWith('/robots.txt')) return new Response('', { status: 404 });
      return new Response(null, { status: 302, headers: { location: 'ftp://other.example/file' } });
    });
    await expectErrorCode(
      fetchPage('https://a.example/go', { fetchFn: badProtocolRedirectFetch as unknown as typeof fetch }),
      'BAD_PROTOCOL'
    );

    let hops = 0;
    const tooManyFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      if (url.toString().endsWith('/robots.txt')) return new Response('', { status: 404 });
      hops += 1;
      return new Response(null, { status: 302, headers: { location: `https://example.com/hop-${hops}` } });
    });
    await expectErrorCode(
      fetchPage('https://example.com/start', { fetchFn: tooManyFetch as unknown as typeof fetch }),
      'TOO_MANY_REDIRECTS'
    );
  });

  it('handles HTTP_ERROR, NOT_HTML, TOO_LARGE, and TIMEOUT on target page', async () => {
    const err404Fetch = vi.fn().mockImplementation(async (url: string | URL) =>
      url.toString().endsWith('/robots.txt')
        ? new Response('', { status: 404 })
        : new Response('Missing', { status: 404 })
    );
    await expectErrorCode(
      fetchPage('https://example.com/missing', { fetchFn: err404Fetch as unknown as typeof fetch }),
      'HTTP_ERROR'
    );

    const jsonFetch = vi.fn().mockImplementation(async (url: string | URL) =>
      url.toString().endsWith('/robots.txt')
        ? new Response('', { status: 404 })
        : new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    );
    await expectErrorCode(
      fetchPage('https://example.com/api', { fetchFn: jsonFetch as unknown as typeof fetch }),
      'NOT_HTML'
    );

    const bigHeaderFetch = vi.fn().mockImplementation(async (url: string | URL) =>
      url.toString().endsWith('/robots.txt')
        ? new Response('', { status: 404 })
        : new Response('ok', { status: 200, headers: { 'content-type': 'text/html', 'content-length': '3000000' } })
    );
    await expectErrorCode(
      fetchPage('https://example.com/big', { fetchFn: bigHeaderFetch as unknown as typeof fetch }),
      'TOO_LARGE'
    );

    const bigBodyFetch = vi.fn().mockImplementation(async (url: string | URL) =>
      url.toString().endsWith('/robots.txt')
        ? new Response('', { status: 404 })
        : new Response('x'.repeat(200), { status: 200, headers: { 'content-type': 'text/html' } })
    );
    await expectErrorCode(
      fetchPage('https://example.com/bigbody', { fetchFn: bigBodyFetch as unknown as typeof fetch, maxSizeBytes: 50 }),
      'TOO_LARGE'
    );

    const slowFetch = vi.fn().mockImplementation(async (url: string | URL, init?: RequestInit) => {
      if (url.toString().endsWith('/robots.txt')) return new Response('', { status: 404 });
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        });
      });
    });
    await expectErrorCode(
      fetchPage('https://example.com/slow', { fetchFn: slowFetch as unknown as typeof fetch, timeoutMs: 25 }),
      'TIMEOUT'
    );
  });
});
