import { fetchPage } from '../lib/fetchPage';
import { cleanText } from '../lib/cleanText';

const url = process.argv[2];
if (!url) {
  console.log('usage: npx tsx scripts/inspect-site.ts <url>');
  process.exit(1);
}

const PATTERN = /\b(?:interns?|internships?|trainees?|traineeships?|apprentices?|apprenticeships?)\b|इन्टर्न|प्रशिक्षार्थी/iu;

fetchPage(url)
  .then((page) => {
    const lines = cleanText(page.html).split('\n');
    const hits = lines.map((text, i) => ({ text, i })).filter(({ text }) => PATTERN.test(text));
    console.log(`status ${page.status}, ${lines.length} lines, ${hits.length} lines mention internships`);
    for (const { text, i } of hits.slice(0, 15)) console.log(`${i}: ${text.slice(0, 160)}`);
    if (hits.length === 0) {
      console.log('No internship wording in the fetched HTML. The page may load jobs with JavaScript, or the posting is on another URL.');
    }
  })
  .catch((e) => console.log('FAILED', e?.code ?? '', e?.message ?? e));