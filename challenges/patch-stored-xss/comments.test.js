/**
 * Tests for renderComments. Run them with:
 *
 *   node --test --test-reporter=spec comments.test.js
 *
 * The first tests check that comments still render. The "security:" tests
 * check that stored input cannot become markup. All of them must pass.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { renderComments } = require('./comments');

function render(comment) {
  return renderComments([{ author: 'Ada', text: 'Hello', ...comment }]);
}

/** The attributes of the first <a> tag, or null when there is no link. */
function linkAttributes(html) {
  const match = /<a\s([^>]*)>/i.exec(html);
  return match ? match[1] : null;
}

test('renders the author and the comment text', () => {
  const html = render({ author: 'Ada', text: 'Great workshop!' });
  assert.match(html, /<strong>Ada<\/strong>: Great workshop!/);
});

test('keeps comments in the order they were posted', () => {
  const html = renderComments([
    { author: 'Ada', text: 'first' },
    { author: 'Grace', text: 'second' },
  ]);
  assert.ok(html.indexOf('first') < html.indexOf('second'), html);
  assert.equal((html.match(/<li /g) || []).length, 2, html);
});

test('shows special characters as text', () => {
  const html = render({ text: 'Fish & chips < pizza' });
  assert.match(html, /Fish &amp; chips &lt; pizza/);
});

test('links the author to their https website', () => {
  const html = render({ author: 'Ada', website: 'https://ada.example.test/' });
  assert.equal(linkAttributes(html), 'href="https://ada.example.test/"');
  assert.match(html, />Ada<\/a>/);
});

test('security: a script tag in the text is shown as text', () => {
  const html = render({ text: '<script>alert(1)</script>' });
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('security: HTML in the author name is not rendered', () => {
  const html = render({ author: '<img src=x onerror=alert(1)>' });
  assert.doesNotMatch(html, /<img/i);
});

test('security: a quote in the website cannot add an attribute', () => {
  const html = render({ website: 'https://ada.example.test/" onmouseover="alert(1)' });
  const attributes = linkAttributes(html);
  if (attributes !== null) {
    assert.match(attributes, /^href="[^"]*"$/, `the link has extra attributes: <a ${attributes}>`);
  }
});

test('security: a javascript: website is never linked', () => {
  for (const website of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,<b>hi</b>']) {
    const html = render({ author: 'Ada', website });
    const attributes = linkAttributes(html);
    assert.ok(
      attributes === null || /^href="https?:/i.test(attributes),
      `unsafe link for ${JSON.stringify(website)}: <a ${attributes}>`
    );
    assert.match(html, /Ada/, 'the author name should still appear');
  }
});
