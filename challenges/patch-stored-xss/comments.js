/**
 * Renders the guestbook comments a visitor sees.
 *
 * Comments are saved exactly as people typed them, so every field here
 * (author, text and website) could have been written by an attacker.
 * Fix renderComments so stored text always shows up as text and can never
 * become HTML, an attribute or a script link.
 */

function renderComment(comment) {
  // VULNERABLE: stored fields are pasted straight into the HTML.
  const name = comment.website
    ? `<a href="${comment.website}">${comment.author}</a>`
    : comment.author;
  return `<li class="comment"><strong>${name}</strong>: ${comment.text}</li>`;
}

function renderComments(comments) {
  return `<ul class="comments">${comments.map(renderComment).join('')}</ul>`;
}

module.exports = { renderComments };
