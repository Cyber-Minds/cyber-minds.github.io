# Link and asset audit

## HTML structure check

`scripts/structure-check.js` tokenizes repository HTML locally and rejects
duplicate `<html>` roots, misplaced or repeated `<head>`/`<body>` tags,
nested anchors, and repeated script `src` inclusions. It does not execute
scripts or fetch URLs. It reports the first structural violation in each
file with a repository-relative path and line number.

```bash
# Full local HTML corpus
node scripts/structure-check.js

# Only added or changed HTML files since a git ref
node scripts/structure-check.js --changed-from origin/main
```

The check supports legacy documents that omit a doctype or optional document
wrappers, case-insensitive HTML tag names, ordinary whitespace variation,
root-relative GitHub Pages URLs, and markup-like text inside comments and
script/style content. It checks malformed structure rather than requiring a
particular formatting or URL style.

Repair the reported tag or repeated script inclusion, then rerun the check;
the first diagnostic in a file is reported first so fixes can be made in
document order. Do not suppress a new violation with an exception. Existing
exceptions are listed in `scripts/structure-allowlist.json` with an owner,
reason, exact file/rule/script signature, and expected occurrence count.
Stale exceptions fail the check. Add an exception only in a separate reviewed
change when repair would disrupt required behavior, and cover it with a test.

`scripts/link-audit.js` scans learner-facing HTML for local `href`, `src`,
and form `action` references and flags ones that don't resolve to a real
file in the repo. It never fetches external URLs — external links are
recorded for visibility only, never validated.

## Running it

```bash
# Every learner HTML page, with no baseline entries allowed. PRs and the
# scheduled workflow both run this.
npm run qa:links

# Only files changed since some git ref, for a quick local check
node scripts/link-audit.js --changed-from origin/main
```

Reports are written to `reports/link-audit.json` and `reports/link-audit.txt`.
Query strings are removed from report targets so accidental tokens in markup
are not copied into CI artifacts.

## Finding classes

| Class | Meaning | Fails the gate? |
|---|---|---|
| `broken-local` | Local reference does not resolve to a file in the repo | Yes |
| `invalid-ignore-directive` | `data-qa-ignore-link` present with no reason text | Always yes — cannot be baselined |
| `ignored` | `data-qa-ignore-link="reason"` present, excluded intentionally | No |
| `runtime-generated` | Target contains `&#123;&#123;` or `${` (template syntax) | No |
| `external` | `http(s)://` URL — classified only, never fetched or checked | No |
| `ok` | Local reference resolves | No |

## The baseline (`scripts/link-baseline.json`)

The baseline is empty and has to stay that way. It used to list known broken
links that did not fail the build; the last ones were cleared in #238.

`npm run qa:links` passes `--require-empty-baseline`, so CI fails on any
broken link and on any entry added to the baseline. If a link breaks, fix it
or remove it. If a reference is broken on purpose, use the ignore directive
below with a real reason.

## Published course navigation contract

`scripts/course-navigation-contract.json` is the versioned source of truth for
the published lesson IDs and order in each course. The checker verifies the
catalog cards, every lesson page's table of contents, previous/next links, and
next-course handoffs against that order. It also fails if a course directory
contains an uncontracted lesson page or is missing a contracted one.

Run the check locally with:

```bash
npm run qa:course-navigation
```

The check reads only repository files and runs in static QA CI. A finding
includes the owning page and line. If a mismatch must remain intentionally,
add an exception to the contract with the exact course, navigation surface,
file, expected and actual values, an owner, and a reason. Exceptions are
exact-match only and fail when they become stale.

## Marking an intentional non-repo reference: `data-qa-ignore-link`

Some references are correct even though they don't point at a file in the
repo — a backend API route in a `<form action>`, a link built at runtime
from data the scanner can't see, etc. Mark these explicitly on the tag
itself, with a real reason:

```html
<form
  action="/api/session"
  method="post"
  data-qa-ignore-link="backend API route served by the terminal backend, not a repo file"
></form>
```

`data-qa-ignore-link=""` (present but empty) is treated as a bug in the
markup, not a valid exclusion — it will fail the gate as
`invalid-ignore-directive` until it has an actual reason. This is
intentionally narrow and per-reference: it does not create a blanket
allowlist for a file, a directory, or a URL pattern.
