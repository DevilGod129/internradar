import robotsParser from 'robots-parser';
import { FetchError } from '@/lib/errors';
import { isSafePublicUrl } from '@/lib/urlSafety';

export interface FetchPageOptions {
  fetchFn?: typeof fetch;
  userAgent?: string;
  timeoutMs?: number;
  maxSizeBytes?: number;
}

export interface FetchPageResult {
  url: string;
  html: string;
  status: number;
}

export const DEFAULT_USER_AGENT =
  'InternRadarBot/1.0 (+https://github.com/DevilGod129/internradar)';
const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_MAX_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_REDIRECTS = 5;

function validateHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new FetchError('BAD_PROTOCOL', `Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new FetchError(
      'BAD_PROTOCOL',
      `Unsupported protocol: ${parsed.protocol}. Only http and https are allowed.`
    );
  }
  return parsed;
}

async function checkRobotsTxt(
  fetchFn: typeof fetch,
  targetUrl: URL,
  userAgent: string,
  timeoutMs: number
): Promise<void> {
  const robotsUrl = `${targetUrl.origin}/robots.txt`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const robotsRes = await fetchFn(robotsUrl, {
      headers: { 'User-Agent': userAgent },
      redirect: 'follow',
      signal: controller.signal,
    });

    if (robotsRes.status === 404) {
      robotsRes.body?.cancel();
      return;
    }

    if (robotsRes.status >= 500) {
      robotsRes.body?.cancel();
      throw new FetchError(
        'HTTP_ERROR',
        `robots.txt returned HTTP ${robotsRes.status}`,
        robotsRes.status
      );
    }

    if (robotsRes.ok) {
      const robotsTxt = await robotsRes.text();
      const robots = robotsParser(robotsUrl, robotsTxt);
      if (robots.isAllowed(targetUrl.toString(), userAgent) === false) {
        throw new FetchError(
          'ROBOTS_DISALLOWED',
          `Fetch disallowed by robots.txt for URL: ${targetUrl.toString()}`
        );
      }
    } else {
      robotsRes.body?.cancel();
    }
  } catch (err: unknown) {
    if (err instanceof FetchError) {
      throw err;
    }
    if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw new FetchError('TIMEOUT', `robots.txt request timed out after ${timeoutMs}ms`);
    }
    const underlying = ((err as { cause?: { code?: unknown; message?: unknown } })?.cause ?? err) as { code?: unknown; message?: unknown };
    throw new FetchError('NETWORK_ERROR', `${underlying.code ?? ''} ${underlying.message ?? String(err)}`.trim());
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPage(
  url: string,
  opts: FetchPageOptions = {}
): Promise<FetchPageResult> {
  const fetchFn = opts.fetchFn || globalThis.fetch;
  const userAgent = opts.userAgent || DEFAULT_USER_AGENT;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxSizeBytes = opts.maxSizeBytes ?? DEFAULT_MAX_SIZE_BYTES;

  let currentUrl = url;
  let redirectCount = 0;

  while (true) {
    const parsedUrl = validateHttpUrl(currentUrl);
    if (!isSafePublicUrl(currentUrl)) {
      throw new FetchError(
        'UNSAFE_URL',
        `Refusing to fetch unsafe URL: ${currentUrl}`
      );
    }
    await checkRobotsTxt(fetchFn, parsedUrl, userAgent, timeoutMs);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(parsedUrl.toString(), {
        headers: { 'User-Agent': userAgent },
        redirect: 'manual',
        signal: controller.signal,
      });

      const isRedirect = response.status >= 300 && response.status < 400;
      const location = response.headers.get('location');

      if (isRedirect && location) {
        response.body?.cancel();
        redirectCount += 1;
        if (redirectCount > MAX_REDIRECTS) {
          throw new FetchError(
            'TOO_MANY_REDIRECTS',
            `Exceeded maximum of ${MAX_REDIRECTS} redirects`
          );
        }
        currentUrl = new URL(location, parsedUrl).toString();
        continue;
      }

      if (!response.ok) {
        response.body?.cancel();
        throw new FetchError(
          'HTTP_ERROR',
          `HTTP ${response.status}: ${response.statusText || 'Fetch failed'}`,
          response.status
        );
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
        response.body?.cancel();
        throw new FetchError(
          'NOT_HTML',
          `Unsupported content-type: "${contentType}". Expected text/html`
        );
      }

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader) {
        const contentLength = parseInt(contentLengthHeader, 10);
        if (!isNaN(contentLength) && contentLength > maxSizeBytes) {
          response.body?.cancel();
          throw new FetchError(
            'TOO_LARGE',
            `Response size (${contentLength} bytes) exceeds cap of ${maxSizeBytes} bytes`
          );
        }
      }

      let html = '';
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let totalBytes = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            totalBytes += value.length;
            if (totalBytes > maxSizeBytes) {
              await reader.cancel();
              throw new FetchError(
                'TOO_LARGE',
                `Response body exceeded max size of ${maxSizeBytes} bytes`
              );
            }
            html += decoder.decode(value, { stream: true });
          }
        }
        html += decoder.decode();
      } else {
        html = await response.text();
        if (Buffer.byteLength(html, 'utf-8') > maxSizeBytes) {
          throw new FetchError(
            'TOO_LARGE',
            `Response body exceeded max size of ${maxSizeBytes} bytes`
          );
        }
      }

      return {
        url: currentUrl,
        html,
        status: response.status,
      };
    } catch (err: unknown) {
      if (err instanceof FetchError) {
        throw err;
      }
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw new FetchError('TIMEOUT', `Request timed out after ${timeoutMs}ms`);
      }
      const underlying = ((err as { cause?: { code?: unknown; message?: unknown } })?.cause ?? err) as { code?: unknown; message?: unknown };
      throw new FetchError('NETWORK_ERROR', `${underlying.code ?? ''} ${underlying.message ?? String(err)}`.trim());
    } finally {
      clearTimeout(timer);
    }
  }
}
