import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SupabaseRepository } from '@/lib/db.supabase';

const KEYS = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'] as const;

describe('SupabaseRepository constructor', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });

  afterEach(() => {
    for (const k of KEYS) {
      const v = saved[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('throws when SUPABASE_URL is missing', () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
    expect(() => new SupabaseRepository()).toThrow(/SUPABASE/);
  });

  it('throws when SUPABASE_SERVICE_ROLE_KEY is missing', () => {
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    expect(() => new SupabaseRepository()).toThrow(/SUPABASE/);
  });
});