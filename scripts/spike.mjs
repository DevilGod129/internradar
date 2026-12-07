import fs from "node:fs";
fs.mkdirSync("snapshots", { recursive: true });

const sites = [
  ["LogPoint", "https://logpoint.com"], // Greenhouse board deprecated; check main domain or JobAxle
  ["CloudFactory", "https://apply.workable.com/cloudfactory/"],
  ["Fusemachines", "https://fusemachines.applytojob.com/"],
  ["EB Pearls", "https://ebpearls.com.au/careers"],
  ["Deerwalk Inc.", "https://deerwalktrainingcenter.com"], // Corporate dev center merged into Cedar Gate
  ["Cotiviti Nepal", "https://careers-cotiviti.icims.com/jobs/intro"],
  ["Bajra Technologies", "https://bajratechnologies.com/jobs"],
  ["Cedar Gate Tech", "https://www.cedargate.com/careers/"],
  ["Javra Software", "https://javra.com/careers"],
  ["InfoDevelopers", "https://infodev.com.np/careers"],
  ["Nabil Bank", "https://www.nabilbank.com/ne/career"],
  ["Global IME Bank", "https://globalimebank.com/career"],
  ["Ncell", "https://www.ncell.com.np/en/about/career"],
  ["Nepal Telecom (NTC)", "https://www.ntc.net.np/post/new-career"],
  ["Leapfrog Technology", "https://career.lftechnology.com/"],
  ["eSewa", "https://career.esewa.com.np/jobs"],
  ["Khalti", "https://khalti.com/careers/"],
  ["Daraz Nepal", "https://careers.daraz.com/"],
  ["Verisk Nepal", "https://www.verisk.com/company/careers/"],
  ["IME Limited / Pay", "https://imeremit.com.np/career/"],
];

const strip = h => h
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const words = t => new Set(t.toLowerCase().split(" "));

for (const [name, url] of sites) {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      redirect: "follow",
      headers: { "User-Agent": "internwatch-spike/0.1 (student project)" },
    });
    const text = strip(await res.text());
    const file = `snapshots/${name.replace(/\W+/g, "_")}.txt`;
    const prev = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    const interns = (text.match(/intern/gi) || []).length;
    let drift = "first run";
    if (prev) {
      const a = words(prev), b = words(text);
      drift = [...b].filter(w => !a.has(w)).length + [...a].filter(w => !b.has(w)).length;
    }
    fs.writeFileSync(file, text);
    console.log(`${name.padEnd(22)} ${res.status} text=${text.length} intern=${interns} drift=${drift}`);
  } catch (e) {
    console.log(`${name.padEnd(22)} ERROR ${e.message}`);
  }
  await new Promise(r => setTimeout(r, 1500));
}
