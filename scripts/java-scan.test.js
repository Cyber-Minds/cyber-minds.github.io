'use strict';

/**
 * Keeps every .java file in the repo visible to CodeQL. See docs/CODEQL.md.
 *
 * CodeQL scans Java here without building it. When two files declare the
 * same fully-qualified class, it scans one, drops the other, and still
 * reports success.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');

const repoRoot = path.join(__dirname, '..');

/** The class a .java file defines, as package.ClassName. */
function qualifiedName(file, source) {
  const declared = /^\s*package\s+([\w.]+)\s*;/m.exec(source);
  const className = path.basename(file, '.java');
  return declared ? `${declared[1]}.${className}` : className;
}

/** Groups of files that declare the same class. */
function findClashes(files) {
  const byName = new Map();
  files.forEach(({ file, source }) => {
    const name = qualifiedName(file, source);
    byName.set(name, [...(byName.get(name) || []), file]);
  });
  return [...byName.values()].filter((group) => group.length > 1);
}

test('findClashes compares package and class name', () => {
  assert.deepEqual(
    findClashes([
      { file: 'a/User.java', source: 'class User {}' },
      { file: 'b/User.java', source: 'class User {}' },
      { file: 'c/User.java', source: 'package c;\nclass User {}' },
    ]),
    [['a/User.java', 'b/User.java']]
  );
});

test('no two Java files declare the same class, so CodeQL scans them all', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--', '*.java'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).split('\0').filter(Boolean);
  const clashes = findClashes(files.map((file) => ({
    file,
    source: fs.readFileSync(path.join(repoRoot, file), 'utf8'),
  })));
  assert.deepEqual(clashes, [], 'CodeQL would silently skip one file of each pair; see docs/CODEQL.md');
});
