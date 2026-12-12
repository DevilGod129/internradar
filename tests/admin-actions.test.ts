import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { addSiteAction, type AddSiteState } from '@/app/admin/actions';
import { SupabaseRepository } from '@/lib/db.supabase';

const originalEnv: Record<string, string> = {
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD ?? '',
  SUPABASE_URL: process.env.SUPABASE_URL ?? '',
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
};
const originalSupaBase = {
  supaUrl: originalEnv.SUPABASE_URL,
  supaKey: originalEnv.SUPABASE_SERVICE_ROLE_KEY,
};

beforeEach(() => {
  vi.restoreAllMocks();
  process.env.ADMIN_PASSWORD = 'test-password-123';
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
});

afterEach(() => {
  process.env.ADMIN_PASSWORD = originalEnv.ADMIN_PASSWORD;
  process.env.SUPABASE_URL = originalSupaBase.supaUrl;
  process.env.SUPABASE_SERVICE_ROLE_KEY = originalSupaBase.supaKey;
});

function formDataWith(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set('name', overrides.name ?? 'Test Site');
  fd.set('url', overrides.url ?? 'https://example.com/careers');
  fd.set('password', overrides.password ?? 'test-password-123');
  return fd;
}

describe('addSiteAction', () => {
  it('rejects wrong password with 1s delay and generic error', async () => {
    const start = Date.now();
    const result = (await addSiteAction(null, formDataWith({ password: 'wrong' }))) as AddSiteState;
    const elapsed = Date.now() - start;

    expect(result.status).toBe('error');
    expect(result.message).toBe('Invalid password.');
    expect(elapsed).toBeGreaterThanOrEqual(950); // ~1s delay
  });

  it('does not echo password or env values in error messages', async () => {
    const result = (await addSiteAction(null, formDataWith({ password: 'secret123' }))) as AddSiteState;
    expect(result.status).toBe('error');
    expect(result.message).not.toContain('secret123');
    expect(result.message).not.toContain('test-password-123');
  });

  it('rejects missing name', async () => {
    const result = (await addSiteAction(null, formDataWith({ name: '' }))) as AddSiteState;
    expect(result.status).toBe('error');
    expect(result.fieldErrors?.name).toBeDefined();
  });

  it('rejects name longer than 60 chars', async () => {
    const result = (await addSiteAction(null, formDataWith({ name: 'a'.repeat(61) }))) as AddSiteState;
    expect(result.status).toBe('error');
    expect(result.fieldErrors?.name).toBeDefined();
  });

  it('rejects non-http URL', async () => {
    const result = (await addSiteAction(null, formDataWith({ url: 'ftp://example.com/' }))) as AddSiteState;
    expect(result.status).toBe('error');
    expect(result.fieldErrors?.url).toBeDefined();
  });

  it('rejects URL longer than 200 chars', async () => {
    const result = (await addSiteAction(null, formDataWith({ url: 'https://' + 'a'.repeat(200) + '.com/' }))) as AddSiteState;
    expect(result.status).toBe('error');
    expect(result.fieldErrors?.url).toBeDefined();
  });

  it('rejects localhost URL via isSafePublicUrl', async () => {
    const result = (await addSiteAction(null, formDataWith({ url: 'http://localhost/careers' }))) as AddSiteState;
    expect(result.status).toBe('error');
    expect(result.message).toBe('That URL is not safe to fetch.');
    expect(result.fieldErrors).toBeUndefined();
  });

  it('rejects private IP URL via isSafePublicUrl', async () => {
    const result = (await addSiteAction(null, formDataWith({ url: 'http://10.0.0.1/' }))) as AddSiteState;
    expect(result.status).toBe('error');
    expect(result.message).toBe('That URL is not safe to fetch.');
  });

  it('adds site on valid input', async () => {
    const listSitesSpy = vi.spyOn(SupabaseRepository.prototype, 'listSites').mockResolvedValue([]);
    const addSiteSpy = vi.spyOn(SupabaseRepository.prototype, 'addSite').mockResolvedValue({
      id: '00000000-0000-0000-0000-000000000001' as string,
      name: 'Test Site' as string,
      url: 'https://example.com/careers' as string,
      active: true as boolean,
      created_at: '2026-01-01T00:00:00Z' as string,
    });

    const result = (await addSiteAction(null, formDataWith())) as AddSiteState;

    expect(result.status).toBe('success');
    expect(result.message).toBe('Site added.');
    expect(addSiteSpy).toHaveBeenCalledWith({ name: 'Test Site', url: 'https://example.com/careers' });

    listSitesSpy.mockRestore();
    addSiteSpy.mockRestore();
  });

  it('rejects when site limit (30) is reached', async () => {
    const thirtySites = Array.from({ length: 30 }, (_, i) => ({
      id: `00000000-0000-0000-0000-000000000${i.toString().padStart(3, '0')}`,
      name: `Site ${i}`,
      url: `https://site${i}.com`,
      active: true,
      created_at: '2026-01-01T00:00:00Z',
    }));
    vi.spyOn(SupabaseRepository.prototype, 'listSites').mockResolvedValue(thirtySites);

    const result = (await addSiteAction(null, formDataWith())) as AddSiteState;
    expect(result.status).toBe('error');
    expect(result.message).toBe('Site limit reached.');
  });

  it('returns error when ADMIN_PASSWORD is not configured', async () => {
    delete process.env.ADMIN_PASSWORD;
    const result = (await addSiteAction(null, formDataWith())) as AddSiteState;
    expect(result.status).toBe('error');
    expect(result.message).toBe('Server is not configured for admin access.');
    expect(result.message).not.toContain('ADMIN_PASSWORD');
  });
});
