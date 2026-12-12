'use server'

import { z } from 'zod';
import { createHash, timingSafeEqual } from 'crypto';
import { SupabaseRepository } from '@/lib/db.supabase';
import { isSafePublicUrl } from '@/lib/urlSafety';

const MAX_SITES = 30;

const addSiteSchema = z.object({
  name: z.string().min(1, 'Name is required').max(60, 'Name is too long'),
  url: z
    .string()
    .max(200, 'URL is too long')
    .refine((u) => {
      try {
        const parsed = new URL(u);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    }, 'URL must use http or https'),
  password: z.string().min(1, 'Password is required'),
});

export type AddSiteState = {
  status: 'idle' | 'error' | 'success';
  message: string;
  fieldErrors?: Record<string, string[]>;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function addSiteAction(
  _prevState: AddSiteState | null,
  formData: FormData
): Promise<AddSiteState> {
  const raw = {
    name: formData.get('name') as string,
    url: formData.get('url') as string,
    password: formData.get('password') as string,
  };

  const parsed = addSiteSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const [key, issues] of Object.entries(
      parsed.error.flatten().fieldErrors
    )) {
      fieldErrors[key] = issues as string[];
    }
    return { status: 'error', message: 'Invalid input.', fieldErrors };
  }

  const { name, url, password } = parsed.data;

  // --- Password check -------------------------------------------------------
  // Compare SHA-256 digests (equal length) with timingSafeEqual so the check
  // does not leak password length. Never echo the password or env values.
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) {
    return { status: 'error', message: 'Server is not configured for admin access.' };
  }

  const expectedDigest = Buffer.from(createHash('sha256').update(expected).digest('hex'));
  const submittedDigest = Buffer.from(createHash('sha256').update(password).digest('hex'));

  const passwordOK = timingSafeEqual(expectedDigest, submittedDigest);
  if (!passwordOK) {
    // Delay on wrong password to slow brute-force attempts.
    await sleep(1000);
    return { status: 'error', message: 'Invalid password.' };
  }

  // --- URL safety -----------------------------------------------------------
  // Rejects localhost, *.local/*.internal, single-label hosts, private /
  // loopback / link-local IPv4/IPv6, embedded credentials, non-web schemes.
  if (!isSafePublicUrl(url)) {
    return { status: 'error', message: 'That URL is not safe to fetch.' };
  }

  // --- Site cap -------------------------------------------------------------
  const repo = new SupabaseRepository();
  const existingCount = (await repo.listSites()).length;
  if (existingCount >= MAX_SITES) {
    return { status: 'error', message: 'Site limit reached.' };
  }

  try {
    await repo.addSite({ name, url });
  } catch {
    // Do not surface database internals to the client.
    return { status: 'error', message: 'Could not add site. Please try again.' };
  }

  return { status: 'success', message: 'Site added.' };
}
