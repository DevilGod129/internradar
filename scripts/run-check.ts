import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { buildClassifier } from "../lib/classifyChain";
import { InMemoryRepository, Repository } from "../lib/db";
import { SupabaseRepository } from "../lib/db.supabase";
import { fetchPage } from "../lib/fetchPage";
import { ConsoleNotifier } from "../lib/notify";
import { DiscordNotifier } from "../lib/discord";
import { runCheck, exitCodeFor, RunCheckSummary } from "../lib/runCheck";

const dryRunSiteSchema = z.array(
  z.object({
    name: z.string().trim().min(1),
    url: z.string().trim().url(),
  }),
);

interface CliFlags {
  dryRun: boolean;
  limit?: number;
  only?: string;
  injectFile?: string;
  maxCalls?: number;
}

function parseFlags(argv: string[]): CliFlags {
  const flags: CliFlags = { dryRun: false };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      flags.dryRun = true;
    } else if (arg === "--limit") {
      const next = argv[++i];
      if (!next || !/^\d+$/.test(next)) {
        throw new Error("Invalid --limit value; expected a positive integer");
      }
      flags.limit = parseInt(next, 10);
    } else if (arg.startsWith("--limit=")) {
      const val = arg.slice("--limit=".length);
      if (!/^\d+$/.test(val)) {
        throw new Error("Invalid --limit value; expected a positive integer");
      }
      flags.limit = parseInt(val, 10);
    } else if (arg === "--only") {
      const next = argv[++i];
      if (!next) {
        throw new Error("Missing value for --only");
      }
      flags.only = next;
    } else if (arg.startsWith("--only=")) {
      const val = arg.slice("--only=".length);
      if (!val) {
        throw new Error("Missing value for --only");
      }
      flags.only = val;
    } else if (arg === "--inject") {
      const next = argv[++i];
      if (!next) {
        throw new Error("Missing value for --inject");
      }
      flags.injectFile = next;
    } else if (arg.startsWith("--inject=")) {
      const val = arg.slice("--inject=".length);
      if (!val) {
        throw new Error("Missing value for --inject");
      }
      flags.injectFile = val;
    } else if (arg === "--max-calls") {
      const next = argv[++i];
      if (!next || !/^\d+$/.test(next)) {
        throw new Error(
          "Invalid --max-calls value; expected a non-negative integer",
        );
      }
      flags.maxCalls = parseInt(next, 10);
    } else if (arg.startsWith("--max-calls=")) {
      const val = arg.slice("--max-calls=".length);
      if (!/^\d+$/.test(val)) {
        throw new Error(
          "Invalid --max-calls value; expected a non-negative integer",
        );
      }
      flags.maxCalls = parseInt(val, 10);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return flags;
}

async function loadDryRunRepo(): Promise<{
  repo: InMemoryRepository;
  baselineExistedBeforeRun: Set<string>;
}> {
  const statePath = path.resolve(process.cwd(), ".dry-run-state.json");
  const baselineExistedBeforeRun = new Set<string>();

  if (fs.existsSync(statePath)) {
    const stateJson = fs.readFileSync(statePath, "utf8");
    const repo = InMemoryRepository.deserialize(stateJson);
    const sites = await repo.listSites();
    for (const site of sites) {
      const snap = await repo.getSnapshot(site.id);
      if (snap) {
        baselineExistedBeforeRun.add(site.name);
      }
    }
    return { repo, baselineExistedBeforeRun };
  }

  const repo = new InMemoryRepository();
  const sitesPath = path.resolve(process.cwd(), "data/sites.json");
  if (fs.existsSync(sitesPath)) {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(sitesPath, "utf8"));
      const entries = dryRunSiteSchema.parse(parsed);
      for (const entry of entries) {
        await repo.addSite(entry);
      }
    } catch {
      // Ignore invalid or template URLs for empty initial seed
    }
  }
  return { repo, baselineExistedBeforeRun };
}

function writeStepSummary(summary: RunCheckSummary): void {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const rows = [
    ["Sites checked", summary.sitesChecked],
    ["Baselines", summary.baseline],
    ["Unchanged", summary.unchanged],
    ["Changed", summary.changed],
    ["Removals only", summary.removalsOnly],
    ["Errors", summary.errors],
    ["Postings inserted", summary.postingsInserted],
    ["Notifications sent", summary.notificationsSent],
    ["No intern signal", summary.noInternSignal],
    ["Skipped budget", summary.skippedBudget],
  ]
    .map(([name, value]) => `| ${name} | ${value} |`)
    .join("\n");
  const md = `## internradar check run\n\n| Metric | Value |\n| --- | --- |\n${rows}\n`;
  try {
    fs.appendFileSync(summaryPath, md, "utf8");
  } catch {
    // Best-effort; never fail the run over the step summary.
  }
}

async function main() {
  const flags = parseFlags(process.argv.slice(2));

  if (flags.injectFile && !flags.dryRun) {
    console.error("Error: --inject can only be used with --dry-run");
    process.exit(1);
  }

  let injectedLines = "";
  if (flags.injectFile) {
    const injectPath = path.resolve(process.cwd(), flags.injectFile);
    if (!fs.existsSync(injectPath)) {
      console.error(`Error: injection file not found: ${injectPath}`);
      process.exit(1);
    }
    injectedLines = fs.readFileSync(injectPath, "utf8");
  }

  let repo: Repository;
  let memRepo: InMemoryRepository | null = null;
  let baselineExistedBeforeRun = new Set<string>();

  if (flags.dryRun) {
    console.log(
      "[dry-run] Using InMemoryRepository (persisted to .dry-run-state.json)",
    );
    const loaded = await loadDryRunRepo();
    memRepo = loaded.repo;
    baselineExistedBeforeRun = loaded.baselineExistedBeforeRun;
    repo = memRepo;
  } else {
    repo = new SupabaseRepository();
  }

  const notifier =
    process.env.DISCORD_WEBHOOK_URL && !flags.dryRun
      ? new DiscordNotifier(process.env.DISCORD_WEBHOOK_URL)
      : new ConsoleNotifier();

  const classifyModel = buildClassifier(process.env);
  const summary = await runCheck({
    repo,
    fetchPage: (url) => fetchPage(url),
    classify: (addedText) => classifyModel(addedText),
    notifier,
    limit: flags.limit,
    only: flags.only,
    maxModelCalls:
      flags.maxCalls !== undefined
        ? flags.maxCalls
        : process.env.MAX_MODEL_CALLS !== undefined
          ? parseInt(process.env.MAX_MODEL_CALLS, 10)
          : undefined,
    transformText: flags.injectFile
      ? (siteName, text) => {
          if (baselineExistedBeforeRun.has(siteName)) {
            return `${text}\n${injectedLines}`;
          }
          return text;
        }
      : undefined,
  });

  if (memRepo) {
    const statePath = path.resolve(process.cwd(), ".dry-run-state.json");
    fs.writeFileSync(statePath, memRepo.serialize(), "utf8");
    console.log("[dry-run] Saved state to .dry-run-state.json");
  }

  console.log("Run summary:", JSON.stringify(summary));
  writeStepSummary(summary);
  process.exitCode = exitCodeFor(summary);
}

main().catch((err) => {
  console.error(
    "run-check failed:",
    err instanceof Error ? err.message : String(err),
  );
  process.exitCode = 1;
});
