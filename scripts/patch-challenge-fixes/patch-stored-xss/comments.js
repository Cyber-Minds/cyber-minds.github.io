/**
 * Renders the guestbook comments a visitor sees.
 *
 * Reference fix used by CI. Every stored field is HTML-encoded where it is
 * written into the page, and websites are linked only when they parse as
 * http or https URLs.
 */

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

/** The URL to link to, or '' when it is not a plain http(s) address. */
function safeWebsite(value) {
  try {
    const url = new URL(String(value).trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function renderComment(comment) {
  const author = escapeHtml(comment.author);
  const website = comment.website ? safeWebsite(comment.website) : '';
  const name = website ? `<a href="${escapeHtml(website)}">${author}</a>` : author;
  return `<li class="comment"><strong>${name}</strong>: ${escapeHtml(comment.text)}</li>`;
}

function renderComments(comments) {
  return `<ul class="comments">${comments.map(renderComment).join('')}</ul>`;
}

module.exports = { renderComments };
