// @ts-check
/**
 * Frontend smoke tests for the CyberMinds student learning flow.
 *
 * These tests run against a local static server (no backend, Docker, or Go).
 * Mock-terminal mode (?mockTerminal=1) replaces all WebSocket/backend calls
 * with in-memory fixture data so every flow is self-contained.
 *
 * Flows covered:
 *   1. Home page renders and exposes the Get Started link.
 *   2. Home → Course Catalog navigation.
 *   3. CTF Catalog loads challenge cards and links to the terminal.
 *   4. CTF Catalog → Terminal page navigation.
 *   5. Browser terminal initialises without any backend connection.
 *   6. Challenge panel populates once the editor (Monaco CDN) has loaded.
 *   7. Completing a mock challenge updates the progress chip and shows a toast.
 */



const { test, expect } = require('./base-test');

test('Course page runs with automatic error monitoring', async ({ page }) => {
  await page.goto('/HTML/Courses and Activities/Course 11/Introductioncourse11.html');
  await expect(page.locator('.page-title')).toBeVisible();
  
});


const fs = require('node:fs');
const path = require('node:path');
const originAllowlist = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../scripts/qa-allowlist.json'), 'utf8')
);

// ─── helpers ────────────────────────────────────────────────────────────────

const TERMINAL_MOCK_URL =
  '/HTML/terminal/index.html?challenge=linux-basics';

const { stubTerminalCdn } = require('./helpers/terminal-stubs');

test.beforeEach(async ({ page }) => {
  await stubTerminalCdn(page);
});

/** Point the terminal's build sandbox meta tag at a stubbed local runtime. */
async function useBuildSandbox(page, url = 'http://127.0.0.1:9999') {
  await page.addInitScript((runtimeUrl) => {
    document.addEventListener('DOMContentLoaded', () => {
      const meta = document.querySelector('meta[name="terminal-runtime-url"]');
      if (meta) meta.content = runtimeUrl;
    });
  }, url);
}

const SANDBOX_STARTING = 'sandbox is starting, try again in a few seconds';

/** A build sandbox Worker reply for page.route().fulfill(). */
function sandboxReply(status, body) {
  return {
    status,
    headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
    body: JSON.stringify({ timedOut: false, files: {}, deleted: [], ...body }),
  };
}

/** Wait for the terminal to report "Ready" in the status bar. */
async function waitForMockReady(page) {
  await expect(page.locator('#statusText')).toHaveText('Ready', {
    timeout: 10_000,
  });
}

async function tabUntilFocused(page, selector, { reverse = false } = {}) {
  const target = page.locator(selector).first();
  for (let index = 0; index < 100; index += 1) {
    const isFocused = await target.evaluate((element) => element === document.activeElement);
    if (isFocused) {
      return target;
    }
    await page.keyboard.press(reverse ? 'Shift+Tab' : 'Tab');
  }
  throw new Error(`Unable to focus ${selector}`);
}

// ─── Home page ───────────────────────────────────────────────────────────────

test.describe('Home page', () => {
  test('loads with site title and Get Started link', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/CyberMinds/);
    await expect(
      page.getByRole('link', { name: /get started/i })
    ).toBeVisible();
  });
});

// ─── Navigation ──────────────────────────────────────────────────────────────

test.describe('Navigation', () => {
  test('home → course catalog', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: /get started/i }).click();
    await expect(page).toHaveURL(/course_Contents\.html/);
    await expect(page.locator('.page-title')).toContainText('Courses');
  });

  test('CTF catalog shows challenge cards', async ({ page }) => {
    await page.goto('/HTML/CTF.html');
    await expect(page.locator('.page-title')).toContainText('CTFs');

    const cards = page.locator('a.course-card[href*="terminal/index.html"]');
    await expect(cards.first()).toBeVisible();

    const count = await cards.count();
    expect(count).toBeGreaterThanOrEqual(3);
  });

  test('CTF catalog → terminal page', async ({ page }) => {
    await page.goto('/HTML/CTF.html');
    await page.locator('a[href*="challenge=linux-basics"]').click();
    await expect(page).toHaveURL(/terminal\/index\.html/);
    await expect(page).toHaveTitle('CyberMinds Terminal');
  });

  test('keyboard-only navigation reaches course and CTF links in reading order', async ({
    page,
  }) => {
    await page.goto('/HTML/course_Contents.html');

    const firstCourseCard = await tabUntilFocused(page, '.course-card');
    await expect(firstCourseCard).toBeFocused();
    await expect(firstCourseCard).toHaveCSS('outline-style', 'solid');

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/Introductioncourse1\.html/);

    await page.goto('/HTML/CTF.html');
    const firstCtfCard = await tabUntilFocused(page, 'a.course-card');
    await expect(firstCtfCard).toBeFocused();
    await expect(firstCtfCard).toHaveCSS('outline-style', 'solid');

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/terminal\/index\.html\?challenge=linux-basics/);
  });

  test('command palette and draft recovery overlays restore focus after Escape', async ({
    page,
  }) => {
    await page.goto(TERMINAL_MOCK_URL);
    await waitForMockReady(page);
    await page.waitForFunction(() => !!window.__cybermindsMonacoEditor, null, {
      timeout: 10_000,
    });

    const trigger = page.locator('#loadStarterBtn');
    await trigger.focus();
    await expect(trigger).toBeFocused();

    await page.keyboard.press('Control+KeyK');
    const palette = page.locator('#commandPaletteOverlay');
    await expect(palette).toBeVisible();
    await expect(page.locator('#commandPaletteInput')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
    await expect(trigger).toBeFocused();

    await page.evaluate(() => {
      window.__cybermindsMonacoEditor.setValue(
        '# saved draft\nprint("keep")\n'
      );
    });

    await page.waitForFunction(() => {
      const saved = window.localStorage.getItem(
        'cm_terminal_draft_v1:linux-basics:template:python'
      );
      return !!saved && saved.includes('saved draft');
    });
    await page.evaluate(() => {
      window.localStorage.setItem(
        'cm_terminal_draft_v1:linux-basics:template:javascript',
        '// second saved draft\nconsole.log("keep");\n'
      );
    });

    await page.reload();
    await waitForMockReady(page);
    await page.waitForFunction(() => !!window.__cybermindsMonacoEditor, null, {
      timeout: 10_000,
    });

    const banner = page.locator('#draftRecoveryBanner');
    await expect(banner).toBeVisible();

    const browseButton = await tabUntilFocused(page, '#draftBrowseBtn');
    await page.keyboard.press('Space');
    const draftOverlay = page.locator('#draftBrowseOverlay');
    await expect(draftOverlay).toBeVisible();
    await expect(page.locator('#draftBrowseCloseBtn')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(draftOverlay).toHaveCount(0);
    await expect(browseButton).toBeFocused();

    const dismissButton = await tabUntilFocused(page, '#draftDismissBtn');
    await expect(dismissButton).toBeFocused();
    await page.keyboard.press('Space');
    await expect(banner).toHaveCount(0);
  });

  test('terminal challenge navigation and hidden controls stay out of tab order', async ({
    page,
  }) => {
    await page.goto(TERMINAL_MOCK_URL);
    await waitForMockReady(page);
    await page.waitForFunction(() => !!window.__cybermindsMonacoEditor, null, {
      timeout: 10_000,
    });

    const firstNavButton = await tabUntilFocused(page, '#challengeNav button');
    await expect(firstNavButton).toBeFocused();
    await expect(firstNavButton).toHaveCSS('outline-style', 'solid');

    await page.keyboard.press('Enter');
    await expect(page.locator('#challengeTitle')).toContainText(/Linux Basics Warmup|Web Recon|Log Hunt/i);

    for (let index = 0; index < 10; index += 1) {
      await page.keyboard.press('Tab');
      const focusedControlIsOperable = await page.evaluate(() => {
        const focused = document.activeElement;
        return (
          focused instanceof HTMLElement &&
          !focused.hidden &&
          !focused.hasAttribute('disabled') &&
          !focused.closest('[hidden]')
        );
      });
      expect(focusedControlIsOperable).toBe(true);
    }
  });
});

test.describe('Content pages', () => {
  test('Live Help hides fallback after load and shows it when chat fails', async ({ page }) => {
    await page.goto('/HTML/LiveHelp.html');
    await expect(page.locator('#chatIframe')).toBeVisible();
    await expect(page.locator('#chatFallback')).toBeHidden();

    await page.evaluate(() => window.handleIframeError());
    await expect(page.locator('#chatIframe')).toBeHidden();
    await expect(page.locator('#chatFallback')).toBeVisible();
  });

  test('mission page exposes a clear h1 and responsive content cards', async ({
    page,
  }) => {
    await page.goto('/HTML/mission.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Our Mission'
    );

    const overflowing = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflowing).toBe(false);
  });

  test('more info page uses semantic headings and visible contact link', async ({
    page,
  }) => {
    await page.goto('/HTML/moreinfo.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'More Info'
    );
    await expect(
      page.getByRole('link', { name: /CYBER-MINDS@outlook\.com/i })
    ).toBeVisible();
  });
});

// ─── Learner progress ───────────────────────────────────────────────────────

test.describe('Learner progress dashboard', () => {
  test('visiting a course page records last visited lesson', async ({ page }) => {
    await page.goto(
      '/HTML/Courses and Activities/Course 3/SocialEngineeringcourse3.html'
    );
    await page.goto('/HTML/course_Contents.html');

    await expect(page.locator('#continueLearningLastVisited')).toContainText(
      'Course 3 - Social Engineering'
    );
    await expect(page.locator('#continueLearningLink')).toHaveAttribute(
      'href',
      /SocialEngineeringcourse3\.html/
    );
  });

  test('course catalog shows local progress, recommendation, and reset flow', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'cm_learning_progress_v1',
        JSON.stringify({
          lastVisited: {
            id: 'course-3-social-engineering',
            title: 'Course 3 - Social Engineering',
            href: '/HTML/Courses and Activities/Course 3/SocialEngineeringcourse3.html',
            type: 'course-page',
            visitedAt: '2026-06-21T12:00:00.000Z',
          },
          visitedPages: {
            'course-3-introduction': {
              id: 'course-3-introduction',
              title: 'Course 3 - Introduction',
              href: '/HTML/Courses and Activities/Course 3/Introductioncourse3.html',
              type: 'course-page',
              visitedAt: '2026-06-21T11:00:00.000Z',
            },
          },
          completedQuizzes: {
            'course-3-threat-actors-social-engineering': {
              score: 4,
              totalQuestions: 4,
              completedAt: '2026-06-21T12:05:00.000Z',
            },
          },
        })
      );
      window.localStorage.setItem(
        'cm_ctf_progress_v1',
        JSON.stringify({
          'linux-basics': {
            passed: true,
            passedAt: '2026-06-21T12:10:00.000Z',
          },
        })
      );
    });

    await page.goto('/HTML/course_Contents.html');

    await expect(page.locator('#continueLearningPanel')).toBeVisible();
    await expect(page.locator('#continueLearningLastVisited')).toContainText(
      'Course 3 - Social Engineering'
    );
    await expect(page.locator('#continueLearningQuizCount')).toContainText('1');
    await expect(page.locator('#continueLearningCtfCount')).toContainText('1');
    await expect(page.locator('#continueLearningLink')).toHaveAttribute(
      'href',
      /SocialEngineeringcourse3\.html/
    );
    await expect(page.locator('#continueLearningRecommendation')).toContainText(
      /Threat Actors and Social Engineering Quiz|resume/i
    );

    page.once('dialog', (dialog) => dialog.accept());
    await page.locator('#progressResetBtn').click();

    await expect(page.locator('#continueLearningQuizCount')).toContainText('0');
    await expect(page.locator('#continueLearningCtfCount')).toContainText('0');
    await expect(page.locator('#continueLearningLastVisited')).toContainText(
      /No course progress yet/i
    );
  });

  test('course catalog ignores unsafe persisted resume links', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'cm_learning_progress_v1',
        JSON.stringify({
          lastVisited: {
            id: 'bad-link',
            title: 'Injected link',
            href: 'javascript:alert(1)',
            type: 'course-page',
            visitedAt: '2026-06-21T12:00:00.000Z',
          },
          visitedPages: {},
          completedQuizzes: {},
        })
      );
    });

    await page.goto('/HTML/course_Contents.html');

    await expect(page.locator('#continueLearningLink')).toHaveAttribute(
      'href',
      /Introductioncourse1\.html/
    );
  });

  test('progress links resolve correctly for project pages paths', async ({
    page,
  }) => {
    await page.goto('/HTML/course_Contents.html');

    const resolved = await page.evaluate(() =>
      window.CyberMindsProgress.resolveSitePath(
        '/HTML/Courses and Activities/Course 1/Introductioncourse1.html',
        '/CyberMinds/HTML/course_Contents.html'
      )
    );

    expect(decodeURIComponent(resolved)).toBe(
      '/CyberMinds/HTML/Courses and Activities/Course 1/Introductioncourse1.html'
    );
  });

  test('progress links keep project-site paths and challenge query strings', async ({
    page,
  }) => {
    await page.goto('/HTML/course_Contents.html');

    const resolvedCourse = await page.evaluate(() =>
      window.CyberMindsProgress.resolveSitePath(
        '/CyberMinds/HTML/Courses%20and%20Activities/Course%203/SocialEngineeringcourse3.html',
        '/CyberMinds/HTML/course_Contents.html'
      )
    );
    const resolvedChallenge = await page.evaluate(() =>
      window.CyberMindsProgress.resolveSitePath(
        '/CyberMinds/HTML/terminal/index.html?challenge=linux-basics',
        '/CyberMinds/HTML/course_Contents.html'
      )
    );

    expect(decodeURIComponent(resolvedCourse)).toBe(
      '/CyberMinds/HTML/Courses and Activities/Course 3/SocialEngineeringcourse3.html'
    );
    expect(resolvedChallenge).toBe(
      '/CyberMinds/HTML/terminal/index.html?challenge=linux-basics'
    );
  });
});

// ─── Shared quiz engine ─────────────────────────────────────────────────────

test.describe('Shared quiz engine', () => {
  const migratedQuizCases = [
    {
      title: 'Course 3 Attacks',
      path: '/HTML/Courses and Activities/Course 3/AttacksQuizcourse3.html',
      quizId: 'course-3-attacksquizcourse3',
      answers: ['VS', 'verify', 'true', 'tail'],
    },
    {
      title: 'Course 4 Non-Technical Defense',
      path: '/HTML/Courses and Activities/Course 4/NonTechnicalDefenseMeasureQUIZ.html',
      quizId: 'course-4-nontechnicaldefensemeasurequiz',
      answers: ['SW', 'ignore', 'false', 'none'],
    },
    {
      title: 'Course 6 Linux',
      path: '/HTML/Courses and Activities/Course 6/QuizLinuxcourse6.html',
      quizId: 'course-6-quizlinuxcourse6',
      answers: ['VS', 'ignore', 'a3', 'phishing'],
    },
    {
      title: 'Course 7 Attacks',
      path: '/HTML/Courses and Activities/Course 7/AttacksQuizcourse7.html',
      quizId: 'course-7-attacksquizcourse7',
      answers: ['VW', 'grammar', 'false', 'false'],
    },
    {
      title: 'Course 8 Risks and Protecting',
      path: '/HTML/Courses and Activities/Course 8/QUIZrisks&protectingcourse8.html',
      quizId: 'course-8-quizrisks-protectingcourse8',
      answers: ['1.2', '2.3', '3.3', '4.4', '5.1', '6.2', '7.2', '8.4', '9.2'],
    },
    {
      title: 'Course 9 Pentesting',
      path: '/HTML/Courses and Activities/Course 9/PentestingQuizcourse9.html',
      quizId: 'course-9-pentestingquizcourse9',
      answers: ['false', 'green', 'none', 'false'],
    },
    {
      title: 'Course 10 Networking Quiz 1',
      path: '/HTML/Courses and Activities/Course 10/NetworkingQuiz1course10.html',
      quizId: 'course-10-networkingquiz1course10',
      answers: ['VW', 'open', 'true', 'dive'],
    },
    {
      title: 'Course 10 Networking Quiz 2',
      path: '/HTML/Courses and Activities/Course 10/NetworkingQuiz2.html',
      quizId: 'course-10-networkingquiz2',
      answers: ['ES', 'open', 'true', 'phishing'],
    },
    {
      title: 'Course 11 Cloud Quiz 1',
      path: '/HTML/Courses and Activities/Course 11/CybersecurityCloudQuiz1Course11.html',
      quizId: 'course-11-cybersecuritycloudquiz1course11',
      answers: ['ES', 'verify', 'dive', 'phishing'],
    },
    {
      title: 'Course 11 Cloud Quiz 2',
      path: '/HTML/Courses and Activities/Course 11/CybersecurityCloudQuiz2Course11.html',
      quizId: 'course-11-cybersecuritycloudquiz2course11',
      answers: ['ES', 'verify', 'phishing', 'phishing'],
    },
  ];

  for (const quizCase of migratedQuizCases) {
    test(`${quizCase.title} migrated quiz scores and persists locally`, async ({
      page,
    }) => {
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(quizCase.path);

      expect(await page.locator('body').getAttribute('data-quiz-id')).toBe(
        quizCase.quizId
      );
      await expect(page.locator('.submit:not(#retryQuizBtn)')).toHaveCount(1);
      await expect(page.locator('button[onclick*="submitQuiz"]')).toHaveCount(0);

      for (const [index, value] of quizCase.answers.entries()) {
        const input = page.locator(
          `input[name="q${index + 1}"][value="${value}"]`
        );
        const associatedLabel = input.locator('xpath=following-sibling::label');
        await associatedLabel.click();
        if (index === quizCase.answers.length - 1) {
          await page.getByRole('button', { name: 'Submit Quiz' }).click();
        }
        if (index === quizCase.answers.length - 1) {
          await expect(page.locator('#result')).toHaveText(
            `Your score is: ${quizCase.answers.length}/${quizCase.answers.length}`
          );
          await expect(associatedLabel.locator('.answer-detail')).toBeVisible();
        }
      }

      const saved = await page.evaluate(() =>
        JSON.parse(window.localStorage.getItem('cm_learning_progress_v1'))
      );
      expect(saved.completedQuizzes[quizCase.quizId]).toMatchObject({
        score: quizCase.answers.length,
        totalQuestions: quizCase.answers.length,
      });
      expect(pageErrors).toEqual([]);
    });
  }

  test('Course 3 attacks quiz scores, explains, persists, retries, and supports keyboard use', async ({
    page,
  }) => {
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(
      '/HTML/Courses and Activities/Course 3/AttacksQuizcourse3.html'
    );

    await page.locator('input[name="q1"]').first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#q1-ES')).toBeChecked();
    await page.locator('label[for="q2-verify"]').click();
    await page.locator('label[for="q3-false"]').click();
    await page.locator('label[for="q4-tail"]').click();
    await page.getByRole('button', { name: 'Submit Quiz' }).focus();
    await page.keyboard.press('Enter');

    await expect(page.locator('#result')).toHaveText('Your score is: 2/4');
    await expect(page.locator('#result')).toHaveAttribute('aria-live', 'polite');
    await expect(page.locator('#q1-VS-detail')).toBeVisible();
    await expect(page.locator('#q3-false-detail')).toBeVisible();
    await expect(page.locator('#q3-a2')).toHaveClass(/is-incorrect/);
    await expect(page.locator('#q3-a1')).toHaveClass(/is-correct/);

    let saved = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem('cm_learning_progress_v1'))
    );
    expect(saved.completedQuizzes['course-3-attacksquizcourse3'].score).toBe(2);
    await expect(page.getByRole('button', { name: /retry quiz/i })).toBeVisible();

    await page.getByRole('button', { name: /retry quiz/i }).click();
    await expect(page.locator('#result')).toHaveText('');
    await expect(page.locator('#q1-VS-detail')).toBeHidden();
    await expect(page.locator('#q1-ES')).not.toBeChecked();

    await page.locator('label[for="q1-VS"]').click();
    await page.locator('label[for="q2-verify"]').click();
    await page.locator('label[for="q3-true"]').click();
    await page.locator('label[for="q4-tail"]').click();
    await page.getByRole('button', { name: /submit quiz/i }).click();
    await expect(page.locator('#result')).toHaveText('Your score is: 4/4');
    saved = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem('cm_learning_progress_v1'))
    );
    expect(saved.completedQuizzes['course-3-attacksquizcourse3'].score).toBe(4);
    expect(pageErrors).toEqual([]);
  });

  test('Course 4 accepts both valid answers for question 2', async ({ page }) => {
    await page.goto(
      '/HTML/Courses and Activities/Course 4/NonTechnicalDefenseMeasureQUIZ.html'
    );
    await page.locator('label[for="q1-SW"]').click();
    await page.locator('label[for="q2-verify"]').click();
    await page.locator('label[for="q3-false"]').click();
    await page.locator('label[for="q4-none"]').click();
    await page.getByRole('button', { name: 'Submit Quiz' }).click();

    await expect(page.locator('#result')).toHaveText('Your score is: 4/4');
    await expect(page.locator('#q2-verify-detail')).toBeVisible();
  });

  test('migrated quiz shows explanations, score, and saves completion locally', async ({
    page,
  }) => {
    await page.goto(
      '/HTML/Courses and Activities/Course 3/TAandSEquizcourse3.html'
    );

    await page.locator('label[for="q1-ES"]').click();
    await page.locator('label[for="q2-ignore"]').click();
    await page.locator('label[for="q3-a1"]').click();
    await page.locator('label[for="q4-phishing"]').click();
    await page.getByRole('button', { name: /submit quiz/i }).click();

    await expect(page.locator('#result')).toContainText('4/4');
    await expect(page.locator('#q1-ES-detail')).toBeVisible();
    await expect(page.locator('#q1-SW-detail')).toBeVisible();

    const saved = await page.evaluate(() => {
      const raw = window.localStorage.getItem('cm_learning_progress_v1');
      return raw ? JSON.parse(raw) : null;
    });

    expect(saved.completedQuizzes).toHaveProperty(
      'course-3-threat-actors-social-engineering'
    );
    expect(
      saved.completedQuizzes['course-3-threat-actors-social-engineering'].score
    ).toBe(4);
  });

  test('second migrated quiz supports alternate correct answer and retry', async ({
    page,
  }) => {
    await page.goto(
      '/HTML/Courses and Activities/Course 4/TechnicalDefenseQUIZ.html'
    );

    await page.locator('label[for="q1-ES"]').click();
    await page.locator('label[for="q2-ignore"]').click();
    await page.locator('label[for="q3-false"]').click();
    await page.locator('label[for="q4-phishing"]').click();
    await page.getByRole('button', { name: /submit quiz/i }).click();

    await expect(page.locator('#result')).toContainText('4/4');

    const saved = await page.evaluate(() => {
      const raw = window.localStorage.getItem('cm_learning_progress_v1');
      return raw ? JSON.parse(raw) : null;
    });

    expect(saved.completedQuizzes).toHaveProperty(
      'course-4-technical-measures-quiz'
    );

    await page.getByRole('button', { name: /retry quiz/i }).click();
    await expect(page.locator('#result')).toHaveText('');
    await expect(page.locator('#retryQuizBtn')).toBeHidden();
  });
});

test.describe('Course 12', () => {
  test('course pages load cleanly and activities do not count as quizzes', async ({
    page,
  }) => {
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    for (const path of [
      '/HTML/Courses and Activities/Course 11/Introductioncourse11.html',
      '/HTML/Courses and Activities/Course 12/Introductioncourse12.html',
      '/HTML/Courses and Activities/Course 12/AISecuritycourse12.html',
      '/HTML/Courses and Activities/Course 12/IoTSecuritycourse12.html',
      '/HTML/Courses and Activities/Course 12/BlockchainSecuritycourse12.html',
      '/HTML/Courses and Activities/Course 12/QuantumComputingcourse12.html',
    ]) {
      await page.goto(path);
      await expect(page.locator('#site-header')).toBeVisible();
    }

    await page.goto(
      '/HTML/Courses and Activities/Course 12/EmergingTechActivitycourse12.html'
    );
    for (const id of [
      'q1-untrusted',
      'q2-change-creds',
      'q3-false',
      'q4-custody',
    ]) {
      await page.locator(`label[for="${id}"]`).click();
    }
    await page.locator('button.submit:not(.retry-submit)').click();
    await expect(page.locator('#result')).toContainText('4/4');

    const afterActivity = await page.evaluate(() => {
      const raw = window.localStorage.getItem('cm_learning_progress_v1');
      return raw ? JSON.parse(raw) : null;
    });
    expect(afterActivity.completedQuizzes).toEqual({});

    await page.goto(
      '/HTML/Courses and Activities/Course 12/EmergingTechQuizcourse12.html'
    );
    for (const id of ['q1-b', 'q2-b', 'q3-b', 'q4-b']) {
      await page.locator(`label[for="${id}"]`).click();
    }
    await page.locator('button.submit:not(.retry-submit)').click();
    await expect(page.locator('#result')).toContainText('4/4');

    const afterQuiz = await page.evaluate(() => {
      const raw = window.localStorage.getItem('cm_learning_progress_v1');
      return raw ? JSON.parse(raw) : null;
    });
    expect(afterQuiz.completedQuizzes).toHaveProperty(
      'course-12-emerging-tech-quiz'
    );
    expect(pageErrors).toEqual([]);
  });
});

test.describe('Legacy quiz progress', () => {
  test('legacy quiz submission updates local progress dashboard', async ({
    page,
  }) => {
    await page.goto(
      '/HTML/Courses and Activities/Course 6/QuizLinuxcourse6.html'
    );

    await page.locator('label[for="q1-VS"]').first().click();
    await page.locator('label[for="q2-ignore"]').first().click();
    await page.locator('label[for="q3-a3-radio"]').first().click();
    await page.locator('label[for="q4-phishing"]').first().click();
    await page.getByRole('button', { name: /submit quiz/i }).click();
    await expect(page.locator('#result')).toContainText('/4');

    await page.goto('/HTML/course_Contents.html');
    await expect(page.locator('#continueLearningQuizCount')).toContainText('1');
  });
});

// ─── Mock terminal ───────────────────────────────────────────────────────────

test.describe('Mock terminal', () => {
  test('default production path runs Web Recon locally with no backend', async ({
    page,
  }) => {
    const requests = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);

    await page.evaluate(() => {
      // Exercise the same local command engine used by terminal keystrokes.
      window.runMockCommand('ss -tulpen');
      window.runMockCommand('curl -I http://localhost:9090');
      window.runMockCommand(
        'echo "port 9090 server nginx PHP/7.4.3 InternalPortal content-type" > recon-notes.txt'
      );
    });
    await expect(page.locator('#terminal')).toContainText('0.0.0.0:9090');
    await expect(page.locator('#terminal')).toContainText('x-powered-by: PHP/7.4.3');
    await expect(page.locator('#terminal')).not.toContainText(/mock|simulated|no remote shell/i);
    await page.locator('#checkSolutionBtn').click();
    await expect(page.locator('#progressChip')).toContainText('1/');
    expect(requests.some((url) => /terminal\.egeuysal\.com|cloudapp\.azure\.com/.test(url))).toBe(false);
  });

  test('curl provides help and supports the Web Recon endpoint', async ({ page }) => {
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);
    await page.evaluate(() => handleMockTerminalInput('curl --help\r'));
    await expect(page.locator('#terminal')).toContainText('Usage: curl [options...] <url>');
    await page.evaluate(() => handleMockTerminalInput('curl -I http://localhost:9090\r'));
    await expect(page.locator('#terminal')).toContainText('x-powered-by: PHP/7.4.3');
  });

  test('curl reads public pages through the terminal proxy', async ({
    page,
  }) => {
    await page.route('https://egeuysal.com/api/terminal-curl*', (route) => {
      const { url: target } = JSON.parse(route.request().postData());
      const targetUrl = new URL(target);
      if (targetUrl.hostname === 'cors-enabled.test' && !targetUrl.port) {
        return route.fulfill({
          status: 200,
          headers: {
            'access-control-allow-origin': 'http://127.0.0.1:3939',
            'content-type': 'text/plain',
          },
          body: 'public page body',
        });
      }
      if (targetUrl.hostname === 'cors-enabled.test' && targetUrl.port === '8443') {
        return route.fulfill({
          status: 200,
          headers: {
            'access-control-allow-origin': 'http://127.0.0.1:3939',
            'content-type': 'text/plain',
          },
          body: 'custom port response',
        });
      }
      return route.abort();
    });
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);

    await page.evaluate(() => handleMockTerminalInput('curl cors-enabled.test\r'));
    await expect(page.locator('#terminal')).toContainText('public page body');
    await page.evaluate(() => handleMockTerminalInput('curl cors-enabled.test:8443\r'));
    await expect(page.locator('#terminal')).toContainText('custom port response');
    await page.evaluate(() => handleMockTerminalInput('curl cors-blocked.test\r'));
    await expect(page.locator('#terminal')).toContainText(
      'terminal proxy unavailable; try again later'
    );
  });

  test('java, go and npm say so when no build sandbox is configured', async ({ page }) => {
    await useBuildSandbox(page, '');
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);
    await page.evaluate(() => handleMockTerminalInput('javac Hello.java\r'));
    await expect(page.locator('#terminal')).toContainText('build sandbox is not configured');
    await expect(page.locator('#terminal')).not.toContainText('command not found');
  });

  test('java, go and npm run in the build sandbox and sync files back', async ({ page }) => {
    const calls = [];
    await page.route('http://127.0.0.1:9999/v1/exec', (route) => {
      const body = JSON.parse(route.request().postData());
      calls.push(body);
      return route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
        body: JSON.stringify({
          output: body.command.startsWith('go ') ? 'hi go\n' : 'hi java\n',
          exitCode: 0,
          timedOut: false,
          files: { 'go.mod': 'module hello\n' },
          deleted: [],
        }),
      });
    });
    await useBuildSandbox(page);
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);

    await page.evaluate(() => handleMockTerminalInput('javac Hello.java && java Hello\r'));
    await expect(page.locator('#terminal')).toContainText('hi java');
    await page.evaluate(() => handleMockTerminalInput('go run hello.go\r'));
    await expect(page.locator('#terminal')).toContainText('hi go');

    expect(calls).toHaveLength(2);
    expect(calls[0].command).toBe('javac Hello.java && java Hello');
    expect(calls[0].sessionId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(calls[0].sessionId).toBe(calls[1].sessionId);
    expect(Object.keys(calls[0].files)).toContain('Hello.java');
    expect(await page.evaluate(() => getMockFile('go.mod'))).toBe('module hello\n');

    // Single-file node stays in the browser until packages are installed.
    await page.evaluate(() => setMockFile('local.js', 'console.log("local node")'));
    await page.evaluate(() => handleMockTerminalInput('node local.js\r'));
    await expect(page.locator('#terminal')).toContainText('local node');
    expect(calls).toHaveLength(2);
  });

  test('build sandbox errors are shown without crashing the shell', async ({ page }) => {
    await page.route('http://127.0.0.1:9999/v1/exec', (route) => route.fulfill({
      status: 429,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({ error: 'too many commands, slow down' }),
    }));
    await useBuildSandbox(page);
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);
    await page.evaluate(() => handleMockTerminalInput('npm install\r'));
    await expect(page.locator('#terminal')).toContainText('build sandbox error: too many commands');
    await page.evaluate(() => handleMockTerminalInput('pwd\r'));
    await expect(page.locator('#terminal')).toContainText('/workspace');
  });

  test('build sandbox shows a running indicator with elapsed time', async ({ page }) => {
    let release;
    const released = new Promise((resolve) => { release = resolve; });
    await page.route('http://127.0.0.1:9999/v1/exec', async (route) => {
      await released;
      await route.fulfill(sandboxReply(200, { output: 'compiled\n', exitCode: 0 }));
    });
    await useBuildSandbox(page);
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);

    await page.evaluate(() => handleMockTerminalInput('javac Hello.java\r'));
    const terminalOutput = page.locator('#terminal');
    await expect(terminalOutput).toContainText('Running javac... 0s');
    await expect(terminalOutput).toContainText('Running javac... 1s', { timeout: 3_000 });
    await expect(terminalOutput).toContainText('Ctrl+C stops waiting');
    release();
    await expect(terminalOutput).toContainText('compiled');
    // The prompt comes back once the command finishes.
    await expect(terminalOutput).toHaveText(/compiled\r?\n.*cyberminds@workspace:\/workspace\$ $/s);
  });

  test('build sandbox retries a temporary "starting" 503 without retyping', async ({ page }) => {
    const calls = [];
    await page.route('http://127.0.0.1:9999/v1/exec', (route) => {
      calls.push(JSON.parse(route.request().postData()).command);
      if (calls.length < 3) return route.fulfill(sandboxReply(503, { error: SANDBOX_STARTING }));
      return route.fulfill(sandboxReply(200, { output: 'hi go\n', exitCode: 0 }));
    });
    await useBuildSandbox(page);
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);
    await page.evaluate(() => { remoteRuntime.retryDelaysMs = [50, 50, 50]; });

    await page.evaluate(() => handleMockTerminalInput('go run hello.go\r'));
    const terminalOutput = page.locator('#terminal');
    await expect(terminalOutput).toContainText('hi go');
    await expect(terminalOutput).toContainText('Sandbox is starting, retrying');
    await expect(terminalOutput).not.toContainText('build sandbox error');
    expect(calls).toEqual(['go run hello.go', 'go run hello.go', 'go run hello.go']);
  });

  test('build sandbox gives up on a permanent "starting" 503 with a clear message', async ({ page }) => {
    let calls = 0;
    await page.route('http://127.0.0.1:9999/v1/exec', (route) => {
      calls += 1;
      return route.fulfill(sandboxReply(503, { error: SANDBOX_STARTING }));
    });
    await useBuildSandbox(page);
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);
    await page.evaluate(() => { remoteRuntime.retryDelaysMs = [20, 20]; });

    await page.evaluate(() => handleMockTerminalInput('npm install\r'));
    const terminalOutput = page.locator('#terminal');
    await expect(terminalOutput).toContainText('still starting after 3 tries. The command was not run.');
    expect(calls).toBe(3);
    await page.evaluate(() => handleMockTerminalInput('pwd\r'));
    await expect(terminalOutput).toContainText('/workspace');
  });

  test('build sandbox never retries failures where the command may have run', async ({ page }) => {
    let calls = 0;
    await page.route('http://127.0.0.1:9999/v1/exec', (route) => {
      calls += 1;
      return route.fulfill(sandboxReply(503, { error: 'sandbox unavailable, try again' }));
    });
    await useBuildSandbox(page);
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);
    await page.evaluate(() => { remoteRuntime.retryDelaysMs = [20, 20]; });

    await page.evaluate(() => handleMockTerminalInput('npm install\r'));
    await expect(page.locator('#terminal')).toContainText('build sandbox error: sandbox unavailable');
    expect(calls).toBe(1);
  });

  test('Ctrl+C stops waiting for a sandbox that is still starting', async ({ page }) => {
    let calls = 0;
    await page.route('http://127.0.0.1:9999/v1/exec', (route) => {
      calls += 1;
      return route.fulfill(sandboxReply(503, { error: SANDBOX_STARTING }));
    });
    await useBuildSandbox(page);
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);
    await page.evaluate(() => { remoteRuntime.retryDelaysMs = [60_000]; });

    await page.evaluate(() => handleMockTerminalInput('java Hello\r'));
    const terminalOutput = page.locator('#terminal');
    await expect(terminalOutput).toContainText('Sandbox is starting, retrying in 60s');
    await page.evaluate(() => handleMockTerminalInput('\u0003'));
    await expect(terminalOutput).toContainText('Stopped waiting for the build sandbox. The command was not run.');
    expect(calls).toBe(1);
    await page.evaluate(() => handleMockTerminalInput('pwd\r'));
    await expect(terminalOutput).toContainText('/workspace');
  });

  test('Ctrl+C stops waiting for a sandbox command that is running', async ({ page }) => {
    let release;
    const released = new Promise((resolve) => { release = resolve; });
    await page.route('http://127.0.0.1:9999/v1/exec', async (route) => {
      await released;
      await route.fulfill(sandboxReply(200, { output: 'late output\n', exitCode: 0 })).catch(() => {});
    });
    await useBuildSandbox(page);
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);

    await page.evaluate(() => handleMockTerminalInput('go build ./...\r'));
    const terminalOutput = page.locator('#terminal');
    await expect(terminalOutput).toContainText('Running go...');
    await page.evaluate(() => handleMockTerminalInput('\u0003'));
    await expect(terminalOutput).toContainText('Stopped waiting. The command may still finish in the sandbox');
    await page.evaluate(() => handleMockTerminalInput('pwd\r'));
    await expect(terminalOutput).toContainText('/workspace');
    release();
    await page.waitForTimeout(200);
    await expect(terminalOutput).not.toContainText('late output');
  });

  test('fix-the-flaw challenge loads its files, links its course and checks in the sandbox', async ({ page }) => {
    const calls = [];
    let exitCode = 1;
    await page.route('http://127.0.0.1:9999/v1/exec', (route) => {
      const body = JSON.parse(route.request().postData());
      calls.push(body);
      return route.fulfill(sandboxReply(200, {
        output: exitCode === 0 ? 'ok all tests\n' : 'not ok security: a script tag\n',
        exitCode,
      }));
    });
    await useBuildSandbox(page);
    await page.goto('/HTML/terminal/index.html?challenge=patch-stored-xss');
    await waitForMockReady(page);

    // The starter files land in their own folder and the file to fix opens.
    await expect.poll(() => page.evaluate(() => activeEditorFile.path)).toBe('patch-stored-xss/comments.js');
    expect(await page.evaluate(() => getMockFile('patch-stored-xss/comments.test.js'))).toContain("require('./comments')");
    await expect(page.getByRole('tab', { name: 'patch-stored-xss/comments.js' })).toHaveAttribute('aria-selected', 'true');

    const courseLink = page.locator('#challengeCourseLink');
    await expect(courseLink).toBeVisible();
    await expect(courseLink).toHaveAttribute('href', /Course%204\/Introductioncourse4\.html$/);

    // A failing run is reported and leaves the challenge open.
    await page.evaluate(() => window.__cybermindsMonacoEditor.setValue('// my unfinished fix\n'));
    await page.locator('#checkSolutionBtn').click();
    const terminalOutput = page.locator('#terminal');
    await expect(terminalOutput).toContainText('FAIL: challenge checks did not pass yet.');
    expect(calls).toHaveLength(1);
    expect(calls[0].command).toBe(
      'cd patch-stored-xss && node --test --test-reporter=spec comments.test.js'
    );
    // The check saves the open editor before sending the workspace.
    expect(calls[0].files['patch-stored-xss/comments.js']).toBe('// my unfinished fix\n');
    expect(await page.evaluate(() => completedChallenges['patch-stored-xss'])).toBeUndefined();

    // Load Starter restores the vulnerable file.
    await page.locator('#loadStarterBtn').click();
    await expect.poll(() => page.evaluate(() => getMockFile('patch-stored-xss/comments.js')))
      .toContain('VULNERABLE');
    await expect.poll(() => page.evaluate(() => window.__cybermindsMonacoEditor.getValue()))
      .toContain('VULNERABLE');

    // A passing run marks the challenge complete in local progress.
    exitCode = 0;
    await page.locator('#checkSolutionBtn').click();
    await expect(terminalOutput).toContainText('PASS: challenge checks passed.');
    expect(await page.evaluate(() => completedChallenges['patch-stored-xss'].passed)).toBe(true);
  });

  test('fix-the-flaw check reports when the build sandbox is not configured', async ({ page }) => {
    await useBuildSandbox(page, '');
    await page.goto('/HTML/terminal/index.html?challenge=patch-sql-injection');
    await waitForMockReady(page);
    await expect.poll(() => page.evaluate(() => activeEditorFile.path)).toBe('patch-sql-injection/UserSearch.java');
    await page.locator('#checkSolutionBtn').click();
    await expect(page.locator('#terminal')).toContainText('build sandbox is not configured');
    await expect(page.locator('#terminal')).not.toContainText('PASS: challenge checks passed.');
    await page.evaluate(() => handleMockTerminalInput('pwd\r'));
    await expect(page.locator('#terminal')).toContainText('/workspace');
  });

  test('node runs workspace JavaScript from the shell and editor', async ({ page }) => {
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);
    const terminalOutput = page.locator('#terminal');
    await page.evaluate(() => handleMockTerminalInput('node hello.js\r'));
    await expect(terminalOutput).toContainText('Status: 200');
    await expect(terminalOutput).toContainText('"x-powered-by":"PHP/7.4.3"');

    await page.getByRole('tab', { name: 'hello.js', exact: true }).click();
    await page.evaluate(() => {
      window.__cybermindsMonacoEditor.setValue('console.log("Result", 6 * 7);');
    });
    await page.locator('#runBtn').click();
    await expect(terminalOutput).toContainText(
      'cyberminds@workspace:/workspace$ node hello.js'
    );
    await expect(terminalOutput).not.toContainText('$ $ node hello.js');
    await expect(terminalOutput).toContainText('Result 42');
  });

  test('node isolates workspace JavaScript and stops a stuck script', async ({ page }) => {
    let networkRequests = 0;
    await page.route('https://sandbox-check.test/**', async (route) => {
      networkRequests += 1;
      await route.abort();
    });
    await page.goto('/HTML/terminal/index.html?challenge=web-recon');
    await waitForMockReady(page);
    await page.getByRole('tab', { name: 'hello.js', exact: true }).click();
    await page.evaluate(() => {
      window.__cybermindsMonacoEditor.setValue(`
        console.log('DOM and storage', typeof document, typeof localStorage);
        try { indexedDB.open('sandbox-check'); } catch (error) {
          console.log('IndexedDB', error.name);
        }
        try { await fetch('https://sandbox-check.test/'); } catch (error) {
          console.log('Request blocked', error.name);
        }
      `);
    });
    const terminalOutput = page.locator('#terminal');
    await page.locator('#runBtn').click();
    await expect(terminalOutput).toContainText('DOM and storage undefined undefined');
    await expect(terminalOutput).toContainText('IndexedDB SecurityError');
    await expect(terminalOutput).toContainText('Request blocked TypeError');
    expect(networkRequests).toBe(0);

    await page.evaluate(() => {
      window.__cybermindsMonacoEditor.setValue('while (true) {}');
    });
    await page.locator('#runBtn').click();
    await expect(terminalOutput).toContainText('JavaScript exceeded the 5 second time limit');
    await page.evaluate(() => handleMockTerminalInput('whoami\r'));
    await expect(terminalOutput).toContainText(/whoami\s+cyberminds/);
  });

  test('Python Run Code executes against the workspace files', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/HTML/terminal/index.html?challenge=log-hunt');
    await waitForMockReady(page);
    await page.evaluate(() => {
      window.__cybermindsMonacoEditor.setValue(
        `with open('/workspace/sample.log') as log:
    print('LOG_LINES', sum(1 for line in log if 'Failed' in line))`
      );
    });
    await page.locator('#runBtn').click();
    await expect(page.locator('#terminal')).toContainText('LOG_LINES 21', {
      timeout: 75_000,
    });
    await page.evaluate(() => handleMockTerminalInput('python3 hello.py\r'));
    await expect(page.locator('#terminal')).toContainText('LOG_LINES 21');
  });

  test('browser shell pipelines real challenge fixtures into a graded report', async ({
    page,
  }) => {
    await page.goto('/HTML/terminal/index.html?challenge=log-hunt');
    await waitForMockReady(page);
    await page.evaluate(() => {
      window.runMockCommand(
        "grep 'Failed' /workspace/sample.log | awk '{print $11}' | sort | uniq -c | sort -rn > findings.txt"
      );
      window.runMockCommand(
        'echo "Summary: brute-force auth spike from 192.168.1.45" >> findings.txt'
      );
    });
    const findings = await page.evaluate(() => window.getMockFile('findings.txt'));
    expect(findings).toMatch(/12\s+192\.168\.1\.45/);
    expect(findings).toMatch(/brute-force auth spike/i);
    await page.locator('#checkSolutionBtn').click();
    await expect(page.locator('#progressChip')).toContainText('1/');
  });

  test('initialises without backend connection', async ({ page }) => {
    await page.goto(TERMINAL_MOCK_URL);

    // Status bar must show the local workspace is ready.
    await waitForMockReady(page);

    // Loading skeleton must be hidden once mock init completes.
    await expect(page.locator('#loading')).toHaveClass(/hidden/);
  });

  test('challenge panel populates after editor loads', async ({ page }) => {
    await page.goto(TERMINAL_MOCK_URL);

    // loadChallenge() runs inside the Monaco require() callback, so we allow
    // extra time for the CDN script to arrive and execute.
    await expect(page.locator('#challengeTitle')).toHaveText(
      'Linux Basics Warmup',
      { timeout: 30_000 }
    );
    await expect(page.locator('#challengeObjective')).not.toBeEmpty();
    await expect(page.locator('#challengeSteps li').first()).toBeVisible();
  });

  test('completing challenge updates progress chip and shows toast', async ({
    page,
  }) => {
    await page.goto(TERMINAL_MOCK_URL);
    await waitForMockReady(page);

    // Seed a passing answer directly via the mock file API.
    // setMockFile() is a global function declared in mock.js (non-module
    // sloppy-mode script), so it is accessible on window.
    await page.evaluate(() => {
      // eslint-disable-next-line no-undef
      window.setMockFile(
        'report.txt',
        'owner: cyberminds, group: staff, perms: 0755\n'
      );
    });

    await page.locator('#checkSolutionBtn').click();

    // Progress chip should immediately reflect the first completed challenge.
    await expect(page.locator('#progressChip')).toContainText('1/');

    // Toast text persists in the DOM even after the visible class is removed,
    // so toContainText() matches reliably within the retry window.
    await expect(page.locator('#toast')).toContainText(/completed/i);
  });

  test('completed mock challenge appears in learner progress dashboard', async ({
    page,
  }) => {
    await page.goto(TERMINAL_MOCK_URL);
    await waitForMockReady(page);

    await page.evaluate(() => {
      // eslint-disable-next-line no-undef
      window.setMockFile(
        'report.txt',
        'owner: cyberminds, group: staff, perms: 0755\n'
      );
    });

    await page.locator('#checkSolutionBtn').click();
    await expect(page.locator('#progressChip')).toContainText('1/');

    await page.goto('/HTML/course_Contents.html');
    await expect(page.locator('#continueLearningCtfCount')).toContainText('1');
  });

  test('phishing-header challenge loads mock email and passes checker with valid findings', async ({
    page,
  }) => {
    await page.goto(
      '/HTML/terminal/index.html?challenge=phishing-header&mockTerminal=1'
    );
    await waitForMockReady(page);

    await expect(page.locator('#challengeTitle')).toHaveText(
      'Phishing Header Analysis',
      { timeout: 30_000 }
    );

    // Confirm the mock .eml file was seeded
    const emlContent = await page.evaluate(
      () => window.getMockFile('phishing.eml') || ''
    );
    expect(emlContent).toContain('Return-Path');
    expect(emlContent).toContain('phish-mailer.invalid');
    expect(emlContent).toContain('spf=fail');
    expect(emlContent).toContain('dkim=fail');

    // Seed a passing findings file
    await page.evaluate(() => {
      window.setMockFile(
        'phishing-findings.txt',
        [
          'Impersonated domain: corporate-alerts.example.com (Security Team)',
          'Return-Path mismatch: envelope sender is bounces@phish-mailer.invalid',
          'SPF fail: 203.0.113.99 is not a permitted sender for corporate-alerts.example.com',
          'DKIM fail: signature verification failed for corporate-alerts.example.com',
          'Suspicious Received chain: mail relayed through phish-mailer.invalid',
        ].join('\n')
      );
    });

    await page.locator('#checkSolutionBtn').click();
    await expect(page.locator('#progressChip')).toContainText('1/');
    await expect(page.locator('#toast')).toContainText(/completed/i);
  });

  test('iam-least-privilege challenge seeds policy files and passes checker with scoped policy', async ({
    page,
  }) => {
    await page.goto(
      '/HTML/terminal/index.html?challenge=iam-least-privilege&mockTerminal=1'
    );
    await waitForMockReady(page);

    await expect(page.locator('#challengeTitle')).toHaveText(
      'IAM Least Privilege',
      { timeout: 30_000 }
    );

    // Confirm mock files were seeded
    const policyContent = await page.evaluate(
      () => window.getMockFile('policy.json') || ''
    );
    expect(policyContent).toContain('"Action": "*"');
    expect(policyContent).toContain('"Resource": "*"');

    const reqs = await page.evaluate(
      () => window.getMockFile('requirements.txt') || ''
    );
    expect(reqs).toContain('cm-backup-data-123456789012');
    expect(reqs).toContain('s3:GetObject');

    await page.evaluate(() => {
      window.setMockFile(
        'policy.json',
        JSON.stringify({
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Action: ['s3:GetObject', 's3:ListBucket', 's3:DeleteObject'],
              Resource: 'arn:aws:s3:::cm-backup-data-123456789012',
            },
          ],
        })
      );
    });
    await page.locator('#checkSolutionBtn').click();
    await expect(page.locator('#progressChip')).toContainText('0/');

    // Seed a passing least-privilege policy
    await page.evaluate(() => {
      const passing = JSON.stringify(
        {
          Version: '2012-10-17',
          Statement: [
            {
              Sid: 'S3BackupRead',
              Effect: 'Allow',
              Action: 's3:GetObject',
              Resource:
                'arn:aws:s3:::cm-backup-data-123456789012/prod/daily/*',
            },
            {
              Sid: 'S3BackupList',
              Effect: 'Allow',
              Action: 's3:ListBucket',
              Resource: 'arn:aws:s3:::cm-backup-data-123456789012',
            },
            {
              Sid: 'CWLWrite',
              Effect: 'Allow',
              Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
              Resource: [
                'arn:aws:logs:us-east-1:123456789012:log-group:/backup/cm-agent:*',
              ],
            },
          ],
        },
        null,
        2
      );
      window.setMockFile('policy.json', passing);
    });

    await page.locator('#checkSolutionBtn').click();
    await expect(page.locator('#progressChip')).toContainText('1/');
    await expect(page.locator('#toast')).toContainText(/completed/i);
  });

  test('draft autosaves before a fast reload and restores the edit', async ({
    page,
  }) => {
    await page.goto(TERMINAL_MOCK_URL);
    await waitForMockReady(page);
    await page.waitForFunction(
      () => !!window.__cybermindsMonacoEditor,
      null,
      { timeout: 10_000 }
    );

    await page.evaluate(() => {
      window.__cybermindsMonacoEditor.setValue(
        '# recovered draft\nprint("keep this after reload")\n'
      );
    });

    const savedDraftKeys = await page.evaluate(() =>
      Object.keys(window.localStorage).filter((key) =>
        key.startsWith('cm_terminal_draft_v1')
      )
    );

    expect(savedDraftKeys).toContain(
      'cm_terminal_draft_v1:linux-basics:template:python'
    );

    await page.reload();
    await waitForMockReady(page);
    await page.waitForFunction(
      () => !!window.__cybermindsMonacoEditor,
      null,
      { timeout: 10_000 }
    );

    const restoredDraft = await page.evaluate(() =>
      window.localStorage.getItem(
        'cm_terminal_draft_v1:linux-basics:template:python'
      )
    );

    expect(restoredDraft).toContain('keep this after reload');
    await expect(page.locator('#draftRecoveryBanner')).toHaveCount(1);

    await expect(page.locator('#editor')).toContainText(
      'keep this after reload'
    );

    page.once('dialog', (dialog) => dialog.accept());
    await page.locator('#draftDiscardBtn').click();

    const clearedDraft = await page.evaluate(() =>
      window.localStorage.getItem(
        'cm_terminal_draft_v1:linux-basics:template:python'
      )
    );
    expect(clearedDraft).toBeNull();

    await expect(page.locator('#editor')).toContainText(
      'Linux Basics Warmup'
    );

    await page.reload();
    await waitForMockReady(page);
    await page.waitForFunction(
      () => !!window.__cybermindsMonacoEditor,
      null,
      { timeout: 10_000 }
    );

    await expect(page.locator('#draftRecoveryBanner')).toHaveCount(0);
    await expect(page.locator('#editor')).not.toContainText(
      'keep this after reload'
    );
  });
});

// ─── Security: External Origins & CSP ───────────────────────────────────────

test.describe('Security: External Origins & CSP', () => {
  // Static QA owns the external-origin list; the terminal API is not an HTML
  // resource, so keep its browser connection origin explicit here.
  const APPROVED_ORIGINS = new Set([
    ...originAllowlist.externalUrls,
    'https://cyberminds-terminal-20260621-ncus.northcentralus.cloudapp.azure.com',
  ].map((origin) => new URL(origin).origin));

  test('home page loads only from approved external origins', async ({
    page,
  }) => {
    const externalRequests = [];

    // Intercept all external requests
    page.on('request', (request) => {
      const url = request.url();
      if (
        url.startsWith('http://') ||
        url.startsWith('https://')
      ) {
        try {
          const origin = new URL(url).origin;
          if (
            !url.startsWith('http://localhost') &&
            !url.startsWith('http://127.0.0.1')
          ) {
            externalRequests.push({ url, origin });
          }
        } catch {
          // Ignore malformed URLs
        }
      }
    });

    await page.goto('/');

    // Extract unique origins
    const uniqueOrigins = new Set(
      externalRequests.map((r) => r.origin)
    );

    // Check that all origins are approved (or internal localhost)
    for (const origin of uniqueOrigins) {
      if (
        !origin.startsWith('http://localhost') &&
        !origin.startsWith('http://127.0.0.1')
      ) {
        expect(
          APPROVED_ORIGINS.has(origin),
          `Unexpected external origin: ${origin}`
        ).toBe(true);
      }
    }
  });

  test('terminal page loads only from approved external origins', async ({
    page,
  }) => {
    const externalRequests = [];

    page.on('request', (request) => {
      const url = request.url();
      if (
        url.startsWith('http://') ||
        url.startsWith('https://')
      ) {
        try {
          const origin = new URL(url).origin;
          if (
            !url.startsWith('http://localhost') &&
            !url.startsWith('http://127.0.0.1')
          ) {
            externalRequests.push({ url, origin });
          }
        } catch {
          // Ignore malformed URLs
        }
      }
    });

    await page.goto(TERMINAL_MOCK_URL);
    await waitForMockReady(page);

    const uniqueOrigins = new Set(
      externalRequests.map((r) => r.origin)
    );

    for (const origin of uniqueOrigins) {
      if (
        !origin.startsWith('http://localhost') &&
        !origin.startsWith('http://127.0.0.1')
      ) {
        expect(
          APPROVED_ORIGINS.has(origin),
          `Unexpected external origin on terminal page: ${origin}`
        ).toBe(true);
      }
    }
  });

  test('no external resource requests use HTTP (insecure)', async ({
    page,
  }) => {
    const insecureRequests = [];

    page.on('request', (request) => {
      const url = request.url();
      if (url.startsWith('http://') && !url.startsWith('http://localhost') && !url.startsWith('http://127.0.0.1')) {
        insecureRequests.push(url);
      }
    });

    await page.goto('/');
    await page.goto('/HTML/course_Contents.html');

    expect(
      insecureRequests.length,
      `Found ${insecureRequests.length} insecure (HTTP) external resource(s): ${insecureRequests.join(', ')}`
    ).toBe(0);
  });

  test('analytics script (Umami) does not send credentials or learner PII', async ({
    page,
  }) => {
    const analyticsRequests = [];

    page.on('request', (request) => {
      if (request.url().includes('cloud.umami.is')) {
        analyticsRequests.push({
          url: request.url(),
          method: request.method(),
          postData: request.postDataJSON?.() || null,
        });
      }
    });

    await page.goto('/');

    // Verify that any analytics requests do not include sensitive data
    for (const req of analyticsRequests) {
      const url = req.url;
      const data = req.postData || {};

      // Check URL for blocked keys (token, sessionid, password, etc.)
      const blockedKeys = ['token', 'sessionid', 'session_id', 'userid', 'user_id', 'email', 'password', 'key', 'secret', 'auth'];
      for (const key of blockedKeys) {
        expect(
          url.toLowerCase().includes(key),
          `Analytics request URL contains blocked key: ${key}`
        ).toBe(false);

        if (data.payload) {
          expect(
            JSON.stringify(data.payload).toLowerCase().includes(key),
            `Analytics payload contains blocked key: ${key}`
          ).toBe(false);
        }
      }
    }
  });
});
