export function excerptSections($, body, clean) {
  body.find('script, style, template, noscript, iframe, svg, object, embed, [hidden], [aria-hidden="true"], .visually-hidden, .sr-only, .d-none').remove();
  body.find('[style]').filter((_, node) =>
    /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test($(node).attr('style') || '')
  ).remove();
  const sections = [];
  let heading = '';
  let blocks = [];
  function flush() {
    if (blocks.length) sections.push({ heading, text: blocks.join(' ') });
    blocks = [];
  }
  // Keep the text visitors can read, without URLs, markup, or HTML comments.
  body.find('h1,h2,h3,h4,h5,h6,p,li,pre,blockquote').each((_, node) => {
    const item = $(node);
    if (item.parents('p,li,pre,blockquote').length) return;
    const text = clean(item.text());
    if (!text) return;
    if (/^h[1-6]$/.test(node.name)) {
      flush();
      heading = text;
      return;
    }
    for (const part of text.match(/.{1,850}(?:\s|$)|.{1,850}/gu) || []) {
      const paragraph = part.trim();
      if (blocks.join(' ').length + paragraph.length > 900) flush();
      blocks.push(paragraph);
    }
  });
  flush();
  return sections;
}
