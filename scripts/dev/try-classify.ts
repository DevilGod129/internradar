import fs from "node:fs";
import { classifyPosting } from "../../lib/classify";
import { shouldAlert } from "../../lib/deadline";

type Ex = { file: string; label: boolean };

async function main() {
  const all: Ex[] = JSON.parse(fs.readFileSync("eval/labels.json", "utf8")).examples;
  const args = process.argv.slice(2);
  const wanted = args.length ? args : ["pos-01", "pos-04", "neg-02", "deerwalk-01"];
  const chosen = all.filter((e) => wanted.some((w) => e.file.includes(w)));
  for (const ex of chosen) {
    const text = fs.readFileSync(`eval/${ex.file}`, "utf8");
    try {
      const { postings } = await classifyPosting(text);
      const alert = postings.some((p) => shouldAlert(p, new Date()));
      console.log(ex.file, "expected:", ex.label, "got:", alert, JSON.stringify(postings));
    } catch (e) {
      console.log(ex.file, "ERROR", (e as Error).message);
    }
    await new Promise((r) => setTimeout(r, 13000));
  }
}
main();