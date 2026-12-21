import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from 'cheerio';
import { excerptSections } from '../extract.mjs';

test('portfolio extraction ignores instructions in hidden markup and external embeds', () => {
  const $ = load('<main><h2>Results</h2><p>The API checks validated JSON.' +
    '<!-- synthetic comment directive --></p>' +
    '<div class="d-none"><p>synthetic hidden directive</p></div>' +
    '<div style="visibility: hidden"><p>synthetic style directive</p></div>' +
    '<iframe src="https://example.invalid/"></iframe>' +
    '<script type="application/json">"synthetic script directive"</script>' +
    '<p>See the <a href="https://example.invalid/">project documentation</a>.</p></main>');
  assert.deepEqual(excerptSections($, $('main'), value => value.trim()), [
    { heading: 'Results', text: 'The API checks validated JSON. See the project documentation.' },
  ]);
});
