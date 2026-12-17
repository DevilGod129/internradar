import { describe, expect, it, vi } from 'vitest';
import { classifyOpenAICompatible } from '@/lib/classifyOpenAI';

const base = { baseUrl: 'https://api.example.test/v1', apiKey: 'sk-secret-123', model: 'm' };
const reply = (content: string, status = 200) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const good = JSON.stringify({
  postings: [{ isInternship: true, title: 'Data Intern', deadlineText: '5 Jan 2027', applyUrl: 'https://example.com/apply' }],
});
const sequence = (...responses: Response[]) => vi.fn(async () => responses.shift() as Response);
const asFetch = (fn: unknown) => fn as typeof fetch;

describe('classifyOpenAICompatible', () => {
  it('parses a valid reply and sends auth, JSON mode and the right URL', async () => {
    const fetchFn = sequence(reply(good));
    const r = await classifyOpenAICompatible('Data Intern\nApply', { ...base, fetchFn: asFetch(fetchFn) });
    expect(r.postings).toEqual([
      { isInternship: true, title: 'Data Intern', deadlineText: '5 Jan 2027', applyUrl: 'https://example.com/apply' },
    ]);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-secret-123');
    expect(JSON.parse(init.body as string).response_format).toEqual({ type: 'json_object' });
  });

  it('accepts JSON wrapped in code fences', async () => {
    const fetchFn = sequence(reply('```json\n' + good + '\n```'));
    const r = await classifyOpenAICompatible('x', { ...base, fetchFn: asFetch(fetchFn) });
    expect(r.postings).toHaveLength(1);
  });

  it('retries once on invalid output, then succeeds', async () => {
    const fetchFn = sequence(reply('not json'), reply(good));
    const r = await classifyOpenAICompatible('x', { ...base, fetchFn: asFetch(fetchFn) });
    expect(r.postings).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('throws MODEL_INVALID_OUTPUT after two bad replies', async () => {
    const fetchFn = sequence(reply('nope'), reply('still nope'));
    await expect(classifyOpenAICompatible('x', { ...base, fetchFn: asFetch(fetchFn) })).rejects.toMatchObject({
      code: 'MODEL_INVALID_OUTPUT',
    });
  });

  it('maps 429 to MODEL_RATE_LIMITED without retrying', async () => {
    const fetchFn = sequence(reply('', 429));
    await expect(classifyOpenAICompatible('x', { ...base, fetchFn: asFetch(fetchFn) })).rejects.toMatchObject({
      code: 'MODEL_RATE_LIMITED',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('maps 503 to MODEL_HTTP_ERROR with status and never leaks the key', async () => {
    const fetchFn = sequence(reply('', 503));
    const err = await classifyOpenAICompatible('x', { ...base, fetchFn: asFetch(fetchFn) }).catch((e) => e);
    expect(err).toMatchObject({ code: 'MODEL_HTTP_ERROR', status: 503 });
    expect(String(err.message)).not.toContain('sk-secret-123');
  });

  it('drops non-http apply links', async () => {
    const bad = JSON.stringify({ postings: [{ isInternship: true, title: 'A', deadlineText: null, applyUrl: 'javascript:alert(1)' }] });
    const fetchFn = sequence(reply(bad));
    const r = await classifyOpenAICompatible('x', { ...base, fetchFn: asFetch(fetchFn) });
    expect(r.postings[0].applyUrl).toBeNull();
  });

  it('makes no call for empty input', async () => {
    const fetchFn = sequence();
    const r = await classifyOpenAICompatible('   ', { ...base, fetchFn: asFetch(fetchFn) });
    expect(r.postings).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('times out with MODEL_TIMEOUT', async () => {
    const fetchFn = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
    );
    await expect(
      classifyOpenAICompatible('x', { ...base, timeoutMs: 20, fetchFn: asFetch(fetchFn) }),
    ).rejects.toMatchObject({ code: 'MODEL_TIMEOUT' });
  });
});