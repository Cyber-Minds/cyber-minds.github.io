const fs = require('fs');
const path = require('path');

const ROOT_DIR = process.cwd();

// Directory containing published course lessons
const LESSON_DIRS = ['HTML/Courses and Activities'];

// Shared scripts required on every lesson page (relative to repo root)
const REQUIRED_SCRIPTS = [
  'Javascript/header.js',
  'Javascript/footer.js',
  'Javascript/analytics.js',
];

// Explicit, owned exceptions with documented reasons
// Key: POSIX-style relative path from repo root
const ALLOWED_EXCEPTIONS = {
  // Example:
  // 'HTML/Courses and Activities/Course 1/SpecialStandalone.html': {
  //   missing: ['Javascript/footer.js'],
  //   reason: 'Embedded standalone activity without standard footer.'
  // }
};

function walkHtmlFiles(dir, fileList = []) {
  if (!fs.existsSync(dir)) return fileList;
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkHtmlFiles(fullPath, fileList);
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      fileList.push(fullPath);
    }
  }
  return fileList;
}

function findInsertionHintLine(lines) {
  const bodyCloseIdx = lines.findIndex((line) => /<\/body>/i.test(line));
  if (bodyCloseIdx !== -1) return bodyCloseIdx + 1;

  const headCloseIdx = lines.findIndex((line) => /<\/head>/i.test(line));
  if (headCloseIdx !== -1) return headCloseIdx + 1;

  return 1;
}

function runCheck() {
  const htmlFiles = LESSON_DIRS.flatMap((subDir) =>
    walkHtmlFiles(path.join(ROOT_DIR, subDir))
  );

  const failures = [];

  for (const fullPath of htmlFiles) {
    const relFile = path.relative(ROOT_DIR, fullPath).split(path.sep).join('/');
    const content = fs.readFileSync(fullPath, 'utf8');
    const lines = content.split(/\r?\n/);
    const fileDir = path.dirname(fullPath);
    const exception = ALLOWED_EXCEPTIONS[relFile];

    for (const targetScript of REQUIRED_SCRIPTS) {
      if (exception && exception.missing.includes(targetScript)) {
        continue;
      }

      // Compute expected relative path based on depth (e.g., "../../../Javascript/header.js")
      const targetFullPath = path.join(ROOT_DIR, targetScript);
      const expectedRelativeSrc = path
        .relative(fileDir, targetFullPath)
        .split(path.sep)
        .join('/');

      const escapedSrc = expectedRelativeSrc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const scriptTagRegex = new RegExp(
        `<script\\b[^>]*\\bsrc=["'](?:\\.\\/)?${escapedSrc}["'][^>]*>`,
        'i'
      );

      if (!scriptTagRegex.test(content)) {
        const lineNum = findInsertionHintLine(lines);
        failures.push({
          file: relFile,
          line: lineNum,
          expectedSrc: expectedRelativeSrc,
        });
      }
    }
  }

  if (failures.length > 0) {
    console.error(' Shared-script drift detected!\n');
    for (const fail of failures) {
      console.error(
        `::error file=${fail.file},line=${fail.line}::Missing required shared script "${fail.expectedSrc}"`
      );
      console.error(
        `  - ${fail.file}:${fail.line} -> Expected <script src="${fail.expectedSrc}"></script>`
      );
    }
    process.exit(1);
  }

  console.log(` Checked ${htmlFiles.length} lesson pages: all required shared scripts are present.`);
}

runCheck();