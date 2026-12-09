import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanText } from '@/lib/cleanText';

describe('cleanText', () => {
  it('strips script, style, noscript, svg, and template tags', () => {
    const rawHtml = `
      <html>
        <head>
          <style>body { color: red; }</style>
          <script>console.log('hello');</script>
        </head>
        <body>
          <noscript>JavaScript disabled</noscript>
          <svg><title>Logo</title><text>SVG text</text></svg>
          <template><p>Template content</p></template>
          <h1>Careers</h1>
        </body>
      </html>
    `;

    const cleaned = cleanText(rawHtml);
    expect(cleaned).toBe('Careers');
  });

  it('places each block element and br on its own line and tests two li items', () => {
    const listHtml = '<ul><li>Frontend Intern</li><li>Backend Intern</li></ul>';
    expect(cleanText(listHtml)).toBe('Frontend Intern\nBackend Intern');

    const blocksHtml = `
      <section>
        <h1>  Heading   One  </h1>
        <h2>Subheading</h2>
        <div>   Div   Line   </div>
        <p>
          Paragraph   with
          wrapped   spaces<br>After break
        </p>
        <table><tr><td>Row 1</td></tr><tr><td>Row 2</td></tr></table>
      </section>
    `;

    expect(cleanText(blocksHtml)).toBe(
      'Heading One\nSubheading\nDiv Line\nParagraph with wrapped spaces\nAfter break\nRow 1\nRow 2'
    );
  });

  it('decodes HTML entities correctly', () => {
    const rawHtml = '<p>Engineers &amp; Designers &gt; Leaders &quot;2026&quot; &#39;Nepal&#39; &excl;</p>';
    expect(cleanText(rawHtml)).toBe('Engineers & Designers > Leaders "2026" \'Nepal\' !');
  });

  it('correctly processes synthetic fixture html file', () => {
    const fixtureHtml = fs.readFileSync(
      path.join(__dirname, 'fixtures', 'synthetic.html'),
      'utf-8'
    );

    const cleaned = cleanText(fixtureHtml);
    expect(cleaned).toContain('Careers & Opportunities');
    expect(cleaned).toContain('Welcome to our careers page !');
    expect(cleaned).toContain('Software Engineering Intern');
    expect(cleaned).toContain('Location: Kathmandu, Nepal & Remote');
    expect(cleaned).toContain('Deadline: 2026-12-31');
    expect(cleaned).toContain('Apply Now >');
    expect(cleaned).not.toContain('Analytics script');
    expect(cleaned).not.toContain('Please enable JavaScript');
    expect(cleaned).not.toContain('font-family');
  });

  it('returns empty string for empty or invalid input', () => {
    expect(cleanText('')).toBe('');
    // @ts-expect-error testing invalid input types
    expect(cleanText(null)).toBe('');
    // @ts-expect-error testing invalid input types
    expect(cleanText(undefined)).toBe('');
  });
});
