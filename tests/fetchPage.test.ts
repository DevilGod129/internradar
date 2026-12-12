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

  it('refuses redirect to a disallowed host with ROBOTS_DISALLOWED', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      const u = url.toString();
      if (u === 'https://a.example/robots.txt') return new Response('', { status: 404 });
      if (u === 'https://a.example/start') {
        return new Response(null, { status: 302, headers: { location: 'https://b.example/blocked' } });
      }
      if (u === 'https://b.example/robots.txt') {
        return new Response('User-agent: *\nDisallow: /blocked', { status: 200 });
      }
      return new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    });

    await expectErrorCode(
      fetchPage('https://a.example/start', { fetchFn: mockFetch as unknown as typeof fetch }),
      'ROBOTS_DISALLOWED'
    );
  });

  it('refuses more than 5 redirects with TOO_MANY_REDIRECTS', async () => {
    let count = 0;
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      if (url.toString().endsWith('/robots.txt')) return new Response('', { status: 404 });
      count += 1;
      return new Response(null, { status: 302, headers: { location: `https://example.com/hop-${count}` } });
    });

    await expectErrorCode(
      fetchPage('https://example.com/start', { fetchFn: mockFetch as unknown as typeof fetch }),
      'TOO_MANY_REDIRECTS'
    );
  });

  it('resolves relative Location header on redirect', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      const u = url.toString();
      if (u.endsWith('/robots.txt')) return new Response('', { status: 404 });
      if (u === 'https://example.com/start') {
        return new Response(null, { status: 302, headers: { location: '/target-page' } });
      }
      if (u === 'https://example.com/target-page') {
        return new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } });
      }
      return new Response('Not Found', { status: 404 });
    });

    const res = await fetchPage('https://example.com/start', { fetchFn: mockFetch as unknown as typeof fetch });
    expect(res.url).toBe('https://example.com/target-page');
    expect(res.status).toBe(200);
    expect(res.html).toContain('Careers &amp; Opportunities');
  });

  it('refuses fetch when robots.txt returns 5xx status with HTTP_ERROR', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      if (url.toString().endsWith('/robots.txt')) {
        return new Response('Server Error', { status: 500 });
      }
      return new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    });

    await expectErrorCode(
      fetchPage('https://example.com/careers', { fetchFn: mockFetch as unknown as typeof fetch }),
      'HTTP_ERROR'
    );
  });

  it('refuses fetch when robots.txt times out with TIMEOUT', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL, init?: RequestInit) => {
      if (url.toString().endsWith('/robots.txt')) {
        return new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }
      return new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    });

    await expectErrorCode(
      fetchPage('https://example.com/careers', {
        fetchFn: mockFetch as unknown as typeof fetch,
        timeoutMs: 25,
      }),
      'TIMEOUT'
    );
  });

  it('allows fetch when robots.txt returns 404', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      if (url.toString().endsWith('/robots.txt')) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    });

    const res = await fetchPage('https://example.com/careers', { fetchFn: mockFetch as unknown as typeof fetch });
    expect(res.status).toBe(200);
    expect(res.html).toContain('Careers &amp; Opportunities');
  });

  it('refuses target page 404 with HTTP_ERROR', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      if (url.toString().endsWith('/robots.txt')) return new Response('', { status: 404 });
      return new Response('Not Found', { status: 404 });
    });

    await expectErrorCode(
      fetchPage('https://example.com/notfound', { fetchFn: mockFetch as unknown as typeof fetch }),
      'HTTP_ERROR'
    );
  });

  it('refuses application/json with NOT_HTML', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      if (url.toString().endsWith('/robots.txt')) return new Response('', { status: 404 });
      return new Response('{"key": "value"}', { status: 200, headers: { 'content-type': 'application/json' } });
    });

    await expectErrorCode(
      fetchPage('https://example.com/api', { fetchFn: mockFetch as unknown as typeof fetch }),
      'NOT_HTML'
    );
  });

  it('refuses oversized body with Content-Length header with TOO_LARGE', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      if (url.toString().endsWith('/robots.txt')) return new Response('', { status: 404 });
      return new Response('ok', { status: 200, headers: { 'content-type': 'text/html', 'content-length': '3000000' } });
    });

    await expectErrorCode(
      fetchPage('https://example.com/big-header', { fetchFn: mockFetch as unknown as typeof fetch, maxSizeBytes: 1000 }),
      'TOO_LARGE'
    );
  });

  it('refuses oversized body without Content-Length header with TOO_LARGE', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      if (url.toString().endsWith('/robots.txt')) return new Response('', { status: 404 });
      return new Response('a'.repeat(200), { status: 200, headers: { 'content-type': 'text/html' } });
    });

    await expectErrorCode(
      fetchPage('https://example.com/big-body', { fetchFn: mockFetch as unknown as typeof fetch, maxSizeBytes: 50 }),
      'TOO_LARGE'
    );
  });

  it('times out when headers arrive but body stalls with TIMEOUT', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL, init?: RequestInit) => {
      if (url.toString().endsWith('/robots.txt')) {
        return new Response('', { status: 404 });
      }

      const stream = new ReadableStream({
        pull() {
          return new Promise((_, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          });
        },
      });

      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    });

    await expectErrorCode(
      fetchPage('https://example.com/stalled-body', {
        fetchFn: mockFetch as unknown as typeof fetch,
        timeoutMs: 25,
      }),
      'TIMEOUT'
    );
  });

  it('cancels body of intermediate redirect response and unused robots.txt response', async () => {
    let robotsCancelCalled = false;
    let redirectCancelCalled = false;

    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      const u = url.toString();
      if (u === 'https://example.com/robots.txt') {
        const bodyStream = new ReadableStream({
          cancel() {
            robotsCancelCalled = true;
          },
        });
        return new Response(bodyStream, { status: 404 });
      }
      if (u === 'https://example.com/start') {
        const bodyStream = new ReadableStream({
          cancel() {
            redirectCancelCalled = true;
          },
        });
        return new Response(bodyStream, { status: 302, headers: { location: 'https://example.com/target' } });
      }
      return new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    });

    const res = await fetchPage('https://example.com/start', { fetchFn: mockFetch as unknown as typeof fetch });
    expect(res.status).toBe(200);
    expect(robotsCancelCalled).toBe(true);
    expect(redirectCancelCalled).toBe(true);
  });

  it('wraps page-fetch connection failures as FetchError NETWORK_ERROR including the cause code', async () => {
    const underlying = new Error('connect ECONNREFUSED 127.0.0.1:443') as Error & { code?: string };
    underlying.code = 'ECONNREFUSED';
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      if (url.toString().endsWith('/robots.txt')) return new Response('', { status: 404 });
      throw Object.assign(new TypeError('fetch failed'), { cause: underlying });
    });

    let caught: FetchError | null = null;
    try {
      await fetchPage('https://example.com/careers', {
        fetchFn: mockFetch as unknown as typeof fetch,
      });
    } catch (err) {
      caught = err as FetchError;
    }
    expect(caught).not.toBeNull();
    expect(caught?.code).toBe('NETWORK_ERROR');
    expect(caught?.message).toContain('ECONNREFUSED');
  });

  it('rejects localhost with UNSAFE_URL before any fetch', async () => {
    const mockFetch = vi.fn();
    await expectErrorCode(
      fetchPage('http://localhost/', { fetchFn: mockFetch as unknown as typeof fetch }),
      'UNSAFE_URL'
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rejects 127.0.0.1 with UNSAFE_URL before any fetch', async () => {
    const mockFetch = vi.fn();
    await expectErrorCode(
      fetchPage('http://127.0.0.1/', { fetchFn: mockFetch as unknown as typeof fetch }),
      'UNSAFE_URL'
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rejects redirect hop into localhost with UNSAFE_URL', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string | URL) => {
      const u = url.toString();
      if (u.endsWith('/robots.txt')) return new Response('', { status: 404 });
      if (u === 'https://example.com/start') {
        return new Response(null, { status: 302, headers: { location: 'http://localhost/blocked' } });
      }
      return new Response(syntheticHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    });

    await expectErrorCode(
      fetchPage('https://example.com/start', { fetchFn: mockFetch as unknown as typeof fetch }),
      'UNSAFE_URL'
    );
  });
});
