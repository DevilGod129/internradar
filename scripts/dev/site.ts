import { SupabaseRepository } from "@/lib/db.supabase";

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const query = rest.join(" ").trim().toLowerCase();
  const repo = new SupabaseRepository();
  const sites = await repo.listSites();

  if (!cmd || cmd === "list") {
    for (const s of sites)
      console.log(`${s.active ? "active" : "paused"}  ${s.name}  ${s.url}`);
    return;
  }
  if ((cmd !== "pause" && cmd !== "resume") || !query) {
    console.log("usage: site.ts list | pause <name> | resume <name>");
    process.exitCode = 1;
    return;
  }
  const matches = sites.filter((s) => s.name.toLowerCase().includes(query));
  if (matches.length === 0) {
    console.log("no site matches");
    process.exitCode = 1;
    return;
  }
  for (const s of matches) {
    await repo.setSiteActive(s.id, cmd === "resume");
    console.log(`${cmd}d: ${s.name}`);
  }
}

main().catch((e) => {
  console.log("failed:", e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});
