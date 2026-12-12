import { NotifyError } from './errors';
import { type Notifier, type NotificationPayload } from './notify';

const EMBED_TITLE_MAX = 256;
const FIELD_VALUE_MAX = 1024;
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RETRY_WAIT_MS = 5000;

function truncate(str: string, max: number): string {
  return str.length > max ? str.slice(0, max) : str;
}

function isValidWebhookUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'discord.com' || parsed.hostname === 'discordapp.com') &&
      parsed.pathname.startsWith('/api/webhooks/')
    );
  } catch {
    return false;
  }
}

export class DiscordNotifier implements Notifier {
  private readonly webhookUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(webhookUrl: string, fetchFn?: typeof fetch, sleep?: (ms: number) => Promise<void>) {
    if (!isValidWebhookUrl(webhookUrl)) {
      throw new NotifyError('NOTIFY_INVALID_URL', 'Invalid Discord webhook URL');
    }
    this.webhookUrl = webhookUrl;
    this.fetchFn = fetchFn ?? globalThis.fetch;
    this.sleep = sleep ?? defaultSleep;
  }

  async send(n: NotificationPayload): Promise<void> {
    const deadline = n.deadlineText ?? 'Not specified';
    const link = n.applyUrl ?? n.pageUrl;

    const payload = {
      embeds: [
        {
          title: truncate(n.title, EMBED_TITLE_MAX),
          url: n.pageUrl,
          fields: [
            { name: 'Company', value: truncate(n.siteName, FIELD_VALUE_MAX), inline: true },
            { name: 'Deadline', value: truncate(deadline, FIELD_VALUE_MAX), inline: true },
            { name: 'Apply link', value: truncate(link, FIELD_VALUE_MAX), inline: true },
          ],
        },
      ],
      allowed_mentions: { parse: [] },
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        const res = await this.fetchFn(this.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          redirect: 'error',
          signal: controller.signal,
        });

        if (res.ok) {
          return;
        }

        if (res.status === 429 && attempt === 0) {
          const retryAfterSec = await parseRetryAfter(res);
          await this.sleep(Math.min(retryAfterSec * 1000, MAX_RETRY_WAIT_MS));
          continue;
        }

        throw new NotifyError(
          'NOTIFY_HTTP_ERROR',
          `Discord webhook returned HTTP ${res.status}`,
          res.status
        );
      } catch (err: unknown) {
        if (err instanceof NotifyError) {
          throw err;
        }
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          throw new NotifyError('NOTIFY_NETWORK_ERROR', 'Discord webhook request timed out');
        }
        throw new NotifyError('NOTIFY_NETWORK_ERROR', err instanceof Error ? err.message : String(err));
      } finally {
        clearTimeout(timer);
      }
    }
  }
}

async function parseRetryAfter(res: Response): Promise<number> {
  try {
    const body = (await res.json().catch(() => null)) as { retry_after?: unknown } | null;
    if (body && typeof body.retry_after === 'number') {
      return body.retry_after;
    }
  } catch {
    // Ignore parse errors; fall back to header/default below.
  }
  const header = res.headers.get('retry-after');
  if (header) {
    const v = Number(header);
    if (!isNaN(v)) {
      return v;
    }
  }
  return MAX_RETRY_WAIT_MS / 1000;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
