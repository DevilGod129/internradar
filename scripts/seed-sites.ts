import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { InMemoryRepository, Repository } from '../lib/db';
import { SupabaseRepository } from '../lib/db.supabase';

const siteEntrySchema = z.object({
  name: z.string().trim().min(1),
  url: z
    .string()
    .trim()
    .refine(
      (val) => {
        if (val.includes('REPLACE-ME')) {
          return false;
        }
        try {
          const parsed = new URL(val);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'URL must be a valid http or https URL and cannot contain REPLACE-ME' }
    ),
});

const sitesFileSchema = z.array(siteEntrySchema);

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const sitesPath = path.resolve(process.cwd(), 'data/sites.json');

  if (!fs.existsSync(sitesPath)) {
    console.error(`Missing sites file: ${sitesPath}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(sitesPath, 'utf8');
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (err) {
    console.error('Invalid JSON in data/sites.json:', err);
    process.exit(1);
  }

  const validation = sitesFileSchema.safeParse(parsedJson);

  if (!validation.success) {
    console.error('seed-sites refused: found URL containing REPLACE-ME or invalid URL:', validation.error.message);
    process.exit(1);
  }

  const entries = validation.data;
  const repo: Repository = dryRun ? new InMemoryRepository() : new SupabaseRepository();

  const existingSites = await repo.listSites();
  const seenUrls = new Set(existingSites.map((s) => s.url));

  let inserted = 0;
  let skipped = 0;

  for (const entry of entries) {
    if (seenUrls.has(entry.url)) {
      console.log(`SKIP (exists): ${entry.name} (${entry.url})`);
      skipped += 1;
      continue;
    }

    await repo.addSite({ name: entry.name, url: entry.url });
    seenUrls.add(entry.url);
    console.log(`${dryRun ? '[dry-run] ADD' : 'ADD'}: ${entry.name} (${entry.url})`);
    inserted += 1;
  }

  console.log(`Done. Inserted: ${inserted}, Skipped: ${skipped}, Total in file: ${entries.length}`);
}

main().catch((err) => {
  console.error('seed-sites failed:', err);
  process.exit(1);
});
