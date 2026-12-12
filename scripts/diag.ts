import { fetchPage } from "../lib/fetchPage";
const url = process.argv[2] ?? "https://javra.com/careers";
fetchPage(url)
  .then((r) => console.log("OK", r.status, r.html.length))
  .catch((e) => console.log("ERR", e?.code, e?.message, "| cause:", e?.cause?.code ?? e?.cause));