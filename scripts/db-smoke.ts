import { SupabaseRepository } from '../lib/db.supabase';
import { createClient } from '@supabase/supabase-js';

async function main() {
  console.log('Running Supabase DB Smoke Test...');

  try {
    const repo = new SupabaseRepository();
    const testUrl = `https://example.com/smoke-test-${Date.now()}`;

    // 1. Add site
    const site = await repo.addSite({ name: 'Smoke Test Site', url: testUrl });
    console.log('Site added:', site.id);

    // 2. Upsert snapshot
    const snapshot = await repo.upsertSnapshot(site.id, 'hash-smoke-1', 'Smoke test text content');
    console.log('Snapshot upserted:', snapshot.hash);

    // 3. Insert posting 1st time
    const res1 = await repo.insertPostingIfNew(site.id, {
      title: 'Frontend Intern',
      deadline_text: '2026-12-31',
      apply_url: 'https://example.com/apply',
    });
    console.log('Posting 1st insert:', res1.inserted ? 'INSERTED' : 'EXISTS');
    if (!res1.inserted) throw new Error('Expected 1st insert to return inserted: true');

    // 4. Insert posting 2nd time (duplicate)
    const res2 = await repo.insertPostingIfNew(site.id, {
      title: 'Frontend Intern',
      deadline_text: '2026-12-31',
      apply_url: 'https://example.com/apply',
    });
    console.log('Posting 2nd insert:', res2.inserted ? 'INSERTED' : 'EXISTS');
    if (res2.inserted) throw new Error('Expected 2nd insert to return inserted: false');

    // 5. Read back site & snapshot
    const fetchedSite = await repo.getSite(site.id);
    const fetchedSnapshot = await repo.getSnapshot(site.id);
    if (!fetchedSite || fetchedSite.url !== testUrl) throw new Error('Failed to fetch site');
    if (!fetchedSnapshot || fetchedSnapshot.hash !== 'hash-smoke-1') throw new Error('Failed to fetch snapshot');

    // 6. Cleanup: Delete test site directly via supabase client
    const supabaseUrl = process.env.SUPABASE_URL!;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const adminClient = createClient(supabaseUrl, supabaseKey);
    await adminClient.from('sites').delete().eq('id', site.id);
    console.log('Test site cleaned up');

    console.log('PASS');
  } catch (err) {
    console.error('FAIL:', err);
    process.exit(1);
  }
}

main();
