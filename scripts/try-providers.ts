import fs from "node:fs";
import { buildSteps } from "../lib/classifyChain";

async function main() {
  const text = fs.readFileSync("eval/synthetic/pos-01.txt", "utf8");
  const steps = buildSteps(process.env);
  console.log(
    `providers configured: ${steps.map((s) => s.name).join(", ") || "none"}`,
  );
  for (const step of steps) {
    try {
      const r = await step.run(text);
      console.log(step.name, "OK", JSON.stringify(r.postings));
    } catch (e) {
      console.log(
        step.name,
        "FAIL",
        e instanceof Error ? e.message : String(e),
      );
    }
  }
}

main();
