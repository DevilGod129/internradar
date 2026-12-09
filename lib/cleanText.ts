import * as cheerio from 'cheerio';

const STRIP_SELECTOR = 'script, style, noscript, svg, template';
const BLOCK_SELECTOR = 'p, div, li, h1, h2, h3, h4, h5, h6, tr, section';

/**
 * Strips script/style/noscript/svg/template tags, places each block element and <br>
 * on its own line, decodes HTML entities, collapses spaces inside a line, and drops blank lines.
 */
export function cleanText(html: string): string {
  if (!html || typeof html !== 'string') {
    return '';
  }

  const $ = cheerio.load(html);

  $(STRIP_SELECTOR).remove();

  $('*')
    .contents()
    .each((_, node) => {
      if (node.type === 'text') {
        node.data = node.data.replace(/\s+/g, ' ');
      }
    });

  $('br').replaceWith('\n');
  $(BLOCK_SELECTOR).each((_, el) => {
    $(el).before('\n').after('\n');
  });

  const rawText = $('body').length > 0 ? $('body').text() : $.text();

  return rawText
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}
