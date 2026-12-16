import fs from "node:fs";
const labelsPath = "eval/labels.json";
const data = JSON.parse(fs.readFileSync(labelsPath, "utf8"));

data.examples = data.examples.filter(e => e.company !== "CloudFactory");
for (const ex of data.examples) {
  if (ex.company === "Deerwalk Compware") ex.company = "Deerwalk";
  if (ex.isInternship === undefined)
    ex.isInternship = ["open_internship", "closed_internship"].includes(ex.category);
}

const S = [
  { id: "pos-01", cat: "open_internship", title: "Software Engineering Intern", deadline: "31 Dec 2026", url: null, note: "plain format",
    text: ["Software Engineering Intern", "Example Tech, Kathmandu", "Apply by 31 Dec 2026", "Send your CV to careers@example.com"] },
  { id: "pos-02", cat: "open_internship", title: "Data Analyst Intern", deadline: null, url: "https://example.com/apply/data-intern", note: "no deadline",
    text: ["Now hiring: Data Analyst Intern", "Three-month paid internship in Lalitpur.", "Apply here: https://example.com/apply/data-intern"] },
  { id: "pos-03", cat: "open_internship", title: "Marketing Trainee", deadline: "15 Poush 2083", url: null, note: "Bikram Sambat date, trainee wording",
    text: ["Marketing Trainee (Internship)", "Applications close 15 Poush 2083", "Email hr@example.com"] },
  { id: "pos-04", cat: "open_internship", title: "सफ्टवेयर इन्टर्न", deadline: "२०८३ माघ २", url: null, note: "Nepali script; verify wording",
    text: ["इन्टर्नसिप अवसर", "सफ्टवेयर इन्टर्न आवश्यक छ", "आवेदन दिने अन्तिम मिति: २०८३ माघ २"] },
  { id: "pos-05", cat: "open_internship", title: "Graphic Design Intern", deadline: "5 Jan 2027", url: null, note: "last date wording",
    text: ["Graphic Design Intern", "3 months, stipend provided", "Last date to apply: 5 Jan 2027"] },
  { id: "pos-06", cat: "open_internship", title: "AI Research Intern", deadline: "January 10, 2027", url: "https://example.com/ai-intern", note: "US date style, link",
    text: ["Join us as an AI Research Intern!", "Applications are open until January 10, 2027.", "Apply: https://example.com/ai-intern"] },
  { id: "pos-07", cat: "open_internship", title: "Embedded Systems Intern", deadline: "12/28/2026", url: null, note: "numeric date like Deerwalk",
    text: ["Internship opening: Embedded Systems Intern (electronics students welcome)", "Deadline 12/28/2026", "Submit CV via email to jobs@example.com"] },
  { id: "pos-08", cat: "open_internship", title: "Management Trainee Program 2027", deadline: "31 December 2026", url: "https://example.com/mt", note: "program wording",
    text: ["Management Trainee Program 2027 - applications open now.", "Eligible: final-year students.", "Apply before 31 December 2026 at https://example.com/mt"] },
  { id: "neg-01", cat: "substring_trap", title: null, deadline: null, url: null, note: "international / internal",
    text: ["Our international offices span three countries.", "Internal tools engineer (full-time), Kathmandu.", "Send your CV to jobs@example.com"] },
  { id: "neg-02", cat: "program_marketing_only", title: null, deadline: null, url: null, note: "program, nothing open",
    text: ["We believe in growing young talent.", "Our internship program has trained 200 students since 2018.", "Check back for openings."] },
  { id: "neg-03", cat: "closed_internship", title: "Software Intern (Summer 2025)", deadline: "30 June 2025", url: null, note: "old year",
    text: ["Software Intern (Summer 2025)", "Applications closed on 30 June 2025."] },
  { id: "neg-04", cat: "closed_internship", title: "UI Design Intern", deadline: "5 Nov 2026", url: null, note: "explicitly closed",
    text: ["UI Design Intern", "Deadline: 5 Nov 2026 (closed)"] },
  { id: "neg-05", cat: "program_marketing_only", title: null, deadline: null, url: null, note: "alumni story",
    text: ["Past interns have gone on to become senior engineers at leading companies.", "Read their stories below."] },
  { id: "neg-06", cat: "full_time_role", title: null, deadline: null, url: null, note: "junior, not intern",
    text: ["Junior Backend Developer (full-time)", "Experience: 1+ years", "Apply by 15 Jan 2027"] },
];

fs.mkdirSync("eval/synthetic", { recursive: true });
for (const s of S) {
  const file = `synthetic/${s.id}.txt`;
  if (data.examples.some(e => e.file === file)) continue;
  fs.writeFileSync(`eval/${file}`, s.text.join("\n") + "\n");
  data.examples.push({
    file, source: "synthetic", company: "Example Co",
    label: s.cat === "open_internship",
    isInternship: ["open_internship", "closed_internship"].includes(s.cat),
    category: s.cat, title: s.title, deadlineText: s.deadline, applyUrl: s.url, note: s.note,
  });
}
fs.writeFileSync(labelsPath, JSON.stringify(data, null, 2) + "\n");
console.log("examples:", data.examples.length, "positives:", data.examples.filter(e => e.label).length);