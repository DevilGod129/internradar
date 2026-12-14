import fs from 'node:fs';
import { classifyPosting } from '../lib/classify';
import { shouldAlert } from '../lib/deadline';
import { ModelError } from '../lib/errors';
import { internContext } from '../lib/internFilter';

type Classified = Awaited<ReturnType<typeof classifyPosting>>['postings'][number];

interface Example {
  file: string;
  source: 'real' | 'synthetic';
  company: string;
  label: boolean; // should an alert be sent on the evaluation date
  isInternship: boolean; // is it an internship at all (open or closed)
  category: string;
  title: string | null;
  deadlineText: string | null;
  applyUrl: string | null;
}

interface Result {
  ex: Example;
  filtered: boolean; // keyword filter skipped the model
  postings: Classified[];
  error: string | null;
  predAlert: boolean;
  predIntern: boolean;
}

interface Confusion {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
}

const args = process.argv.slice(2);
const has = (name: string): boolean => args.includes(name);
const val = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const norm = (s: string | null | undefined): string =>
  (s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const pct = (n: number, d: number): string => (d === 0 ? 'n/a' : `${((100 * n) / d).toFixed(1)}%`);

function confusion(rs: Result[], pick: (r: Result) => [boolean, boolean]): Confusion {
  const c: Confusion = { tp: 0, fp: 0, fn: 0, tn: 0 };
  for (const r of rs) {
    const [expected, got] = pick(r);
    if (expected && got) c.tp++;
    else if (!expected && got) c.fp++;
    else if (expected && !got) c.fn++;
    else c.tn++;
  }
  return c;
}

async function classifyWithRetry(text: string) {
  try {
    return await classifyPosting(text);
  } catch (e) {
    const retryable =
      e instanceof ModelError &&
      (e.code === 'MODEL_TIMEOUT' || (e.code === 'MODEL_HTTP_ERROR' && (e.status ?? 0) >= 500));
    if (!retryable) throw e;
    await sleep(3000);
    return await classifyPosting(text);
  }
}

function row(label: string, rs: Result[]): string {
  const a = confusion(rs, (r) => [r.ex.label, r.predAlert]);
  const i = confusion(rs, (r) => [r.ex.isInternship, r.predIntern]);
  return (
    `| ${label} | ${rs.length} | ${pct(a.tp, a.tp + a.fp)} | ${pct(a.tp, a.tp + a.fn)} | ` +
    `${a.tp}/${a.fp}/${a.fn}/${a.tn} | ${pct(i.tp, i.tp + i.fp)} | ${pct(i.tp, i.tp + i.fn)} |`
  );
}

async function main() {
  const today = new Date(`${val('--today') ?? '2026-12-09'}T00:00:00Z`);
  const delayMs = Number(val('--delay') ?? 6000);
  const raw = has('--raw'); // send whole examples to the model, skipping the keyword filter
  const only = val('--only'); // real | synthetic
  const limit = val('--limit') ? Number(val('--limit')) : Number.POSITIVE_INFINITY;

  const data = JSON.parse(fs.readFileSync('eval/labels.json', 'utf8')) as { examples: Example[] };
  const examples = data.examples.filter((e) => !only || e.source === only).slice(0, limit);

  const results: Result[] = [];
  let stoppedEarly = false;

  for (const [i, ex] of examples.entries()) {
    const text = fs.readFileSync(`eval/${ex.file}`, 'utf8');
    let input = text;
    let filtered = false;
    if (!raw) {
      const ctx = internContext(text);
      if (ctx.hits === 0) filtered = true;
      else input = ctx.text;
    }

    let postings: Classified[] = [];
    let error: string | null = null;
    if (!filtered) {
      try {
        postings = (await classifyWithRetry(input)).postings;
      } catch (e) {
        error = e instanceof ModelError ? e.code : e instanceof Error ? e.message : String(e);
        if (e instanceof ModelError && e.code === 'MODEL_RATE_LIMITED') stoppedEarly = true;
      }
      if (i < examples.length - 1) await sleep(delayMs);
    }

    results.push({
      ex,
      filtered,
      postings,
      error,
      predAlert: postings.some((p) => shouldAlert(p, today)),
      predIntern: postings.some((p) => p.isInternship),
    });
    const note = error ? `ERROR ${error}` : filtered ? 'skipped by keyword filter' : `${postings.length} posting(s)`;
    console.log(`${String(i + 1).padStart(2)}/${examples.length} ${ex.file}: ${note}`);
    if (stoppedEarly) break;
  }

  const scored = results.filter((r) => !r.error);
  const md: string[] = [];
  const out = (line = '') => {
    console.log(line);
    md.push(line);
  };

  out();
  out('# Evaluation results');
  out();
  out(`Model: ${process.env.GEMINI_MODEL ?? 'unset'}. Run: ${new Date().toISOString()}.`);
  out(`Deadlines judged as of ${today.toISOString().slice(0, 10)}. Pipeline: ${raw ? 'classifier only' : 'keyword filter, then classifier'}.`);
  out(`Examples scored: ${scored.length} of ${results.length}${stoppedEarly ? ' (stopped early: rate limit)' : ''}.`);
  out();
  out('| Group | Examples | Alert precision | Alert recall | TP/FP/FN/TN | Internship precision | Internship recall |');
  out('| --- | --- | --- | --- | --- | --- | --- |');
  out(row('All', scored));
  out(row('Real pages', scored.filter((r) => r.ex.source === 'real')));
  out(row('Synthetic', scored.filter((r) => r.ex.source === 'synthetic')));
  out();
  out('"Alert" means an internship that is still open on the evaluation date. "Internship" includes closed ones.');

  const skipped = scored.filter((r) => r.filtered);
  const lost = skipped.filter((r) => r.ex.isInternship);
  out();
  out(`Keyword filter: skipped ${skipped.length} examples without calling the model; internships wrongly skipped: ${lost.length} (should be 0).`);

  const truePos = scored.filter((r) => r.ex.label && r.predAlert);
  let titleExact = 0;
  let titleLenient = 0;
  let deadlineOk = 0;
  let urlExpected = 0;
  let urlOk = 0;
  let urlInvented = 0;
  for (const r of truePos) {
    const p = r.postings.find((x) => shouldAlert(x, today));
    if (!p) continue;
    const expectedTitle = norm(r.ex.title);
    const gotTitle = norm(p.title);
    if (expectedTitle === gotTitle) titleExact++;
    if (expectedTitle === gotTitle || (gotTitle && expectedTitle && (gotTitle.includes(expectedTitle) || expectedTitle.includes(gotTitle)))) {
      titleLenient++;
    }
    if (norm(r.ex.deadlineText) === norm(p.deadlineText)) deadlineOk++;
    if (r.ex.applyUrl) {
      urlExpected++;
      if (p.applyUrl === r.ex.applyUrl) urlOk++;
    } else if (p.applyUrl) {
      urlInvented++;
    }
  }
  out();
  out(`Field accuracy on ${truePos.length} correctly detected open internships:`);
  out(`- title exact ${pct(titleExact, truePos.length)}, title contains-match ${pct(titleLenient, truePos.length)}`);
  out(`- deadline text exact ${pct(deadlineOk, truePos.length)}`);
  out(`- apply link correct ${pct(urlOk, urlExpected)} (${urlExpected} expected), links invented where none existed: ${urlInvented}`);

  out();
  out('| Category | Examples | Correct alert decision |');
  out('| --- | --- | --- |');
  for (const c of [...new Set(scored.map((r) => r.ex.category))].sort()) {
    const rs = scored.filter((r) => r.ex.category === c);
    out(`| ${c} | ${rs.length} | ${pct(rs.filter((r) => r.predAlert === r.ex.label).length, rs.length)} |`);
  }

  const wrong = scored.filter((r) => r.predAlert !== r.ex.label || r.predIntern !== r.ex.isInternship);
  out();
  out(`Misclassified examples: ${wrong.length}`);
  for (const r of wrong) {
    out(`- ${r.ex.file}: expected alert ${r.ex.label}, got ${r.predAlert}; model returned ${JSON.stringify(r.postings)}`);
  }
  const errors = results.filter((r) => r.error);
  if (errors.length) out(`\nNot scored because of errors: ${errors.map((r) => `${r.ex.file} (${r.error})`).join(', ')}`);

  if (!has('--no-write') && scored.length > 0) {
    fs.mkdirSync('docs', { recursive: true });
    fs.writeFileSync('docs/EVAL-RESULTS.md', `${md.join('\n').trim()}\n`);
    fs.writeFileSync(
      'eval/results.json',
      JSON.stringify({ model: process.env.GEMINI_MODEL ?? null, ran: new Date().toISOString(), results }, null, 2),
    );
    console.log('\nWrote docs/EVAL-RESULTS.md and eval/results.json');
  }
}

main().catch((e) => {
  console.log('eval failed:', e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});