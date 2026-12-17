import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { buildClassifier } from "../lib/classifyChain";
import { DryRunRepository, InMemoryRepository, Repository } from "../lib/db";
import { SupabaseRepository } from "../lib/db.supabase";
import { exitCodeFor, RunCheckSummary, runBackfill } from "../lib/runCheck";
import { ConsoleNotifier } from "../lib/notify";
import { DiscordNotifier } from "../lib/discord";

const siteSchema = z.array(
  z.object({
    name: z.string().trim().min(1),
    url: z.string().trim().url(),
  }),
);

interface CliFlags {
  dryRun: boolean;
  limit?: number;
  only?: string;
  quiet?: boolean;
  maxCalls?: number;
}

function parseFlags(argv: string[]): CliFlags {
  const flags: CliFlags = { dryRun: false, quiet: false };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      flags.dryRun = true;
    } else if (arg === "--quiet") {
      flags.quiet = true;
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

async function main() {
  const flags = parseFlags(process.argv.slice(2));

  let repo: Repository;
  if (flags.dryRun) {
    const memRepo = new InMemoryRepository();
    const sitesPath = path.resolve(process.cwd(), "data/sites.json");
    if (fs.existsSync(sitesPath)) {
      try {
        const parsed: unknown = JSON.parse(fs.readFileSync(sitesPath, "utf8"));
        const entries = siteSchema.parse(parsed);
        for (const entry of entries) {
          await memRepo.addSite(entry);
        }
      } catch {
        // Ignore invalid or template URLs for empty initial seed
      }
    }
    repo = new DryRunRepository(memRepo);
  } else {
    repo = new SupabaseRepository();
  }

  const notifier =
    process.env.DISCORD_WEBHOOK_URL && !flags.dryRun
      ? new DiscordNotifier(process.env.DISCORD_WEBHOOK_URL)
      : new ConsoleNotifier();
  const classifyModel = buildClassifier(process.env);
  const summary = await runBackfill({
    repo,
    classify: (addedText) => classifyModel(addedText),
    notifier,
    limit: flags.limit,
    only: flags.only,
    quiet: flags.quiet,
    maxModelCalls:
      flags.maxCalls !== undefined
        ? flags.maxCalls
        : process.env.MAX_MODEL_CALLS !== undefined
          ? parseInt(process.env.MAX_MODEL_CALLS, 10)
          : undefined,
  });

  console.log("Backfill summary:", JSON.stringify(summary));
  process.exitCode = exitCodeFor(summary as unknown as RunCheckSummary);
}

main().catch((err) => {
  console.error(
    "backfill failed:",
    err instanceof Error ? err.message : String(err),
  );
  process.exitCode = 1;
});
