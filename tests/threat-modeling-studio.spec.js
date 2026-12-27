// @ts-check
const { test, expect } = require('@playwright/test');

test.describe('Threat Modeling Studio', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/HTML/threat-modeling-studio.html');
    await page.evaluate(() => localStorage.removeItem('cm_threat_modeling_studio_v1'));
    await page.reload();
  });

  test('catalog links to the studio and its relative assets load under the project path', async ({
    page,
  }) => {
    await page.goto('/HTML/course_Contents.html');
    await page.getByRole('link', { name: 'Open the studio' }).click();
    await expect(page).toHaveURL(/\/HTML\/threat-modeling-studio\.html$/);
    await expect(page).toHaveTitle(/Threat Modeling Studio/);
    await expect(page.getByRole('heading', { name: 'Northstar Library' })).toBeVisible();
    await expect(page.locator('#guidedWorkspace')).toBeVisible();
  });

  test('guided scenario feedback and completion prioritize risks and show remaining review items', async ({
    page,
  }) => {
    const answers = [
      ['S', 'high', 'likely', 'secure-session', 'A copied session token could impersonate a library member.'],
      ['T', 'high', 'possible', 'server-prices', 'A member could alter the submitted reservation total.'],
      ['R', 'medium', 'unlikely', 'immutable-audit', 'A staff member could deny authorizing a refund.'],
      ['I', 'critical', 'possible', 'scoped-queries', 'An order lookup could expose another member’s private history.'],
      ['D', 'high', 'likely', 'bounded-files', 'Many large return-label uploads could exhaust processing capacity.'],
      ['E', 'critical', 'unlikely', 'mfa-admin', 'A member could gain staff-only refund permissions.'],
    ];

    for (let index = 0; index < answers.length; index += 1) {
      const [stride, impact, likelihood, mitigation, note] = answers[index];
      await page.locator('#threatNote').fill(note);
      await page.locator('#strideChoice').selectOption(stride);
      await page.locator('#impactChoice').selectOption(impact);
      await page.locator('#likelihoodChoice').selectOption(likelihood);
      await page.locator('#mitigationChoice').selectOption(mitigation);
      await page.getByRole('button', { name: 'Check this threat' }).click();
      await expect(page.locator('#feedback')).toContainText('Strong match to the reference model');
      if (index < answers.length - 1) {
        await page.getByRole('button', { name: 'Next scenario' }).click();
      } else {
        await page.getByRole('button', { name: 'View completion summary' }).click();
      }
    }

    await expect(page.locator('#completionSummary')).toBeVisible();
    await expect(page.locator('#summaryMetrics')).toContainText('100%');
    await expect(page.locator('#summaryMetrics')).toContainText('6 / 6');
    await expect(page.locator('#prioritizedRisks')).toContainText('critical impact');
    await expect(page.locator('#remainingRisks')).toContainText('No reference mismatches');
  });

  test('a mismatch explains the reference and persists for resume', async ({ page }) => {
    await page.locator('#threatNote').fill('A copied session token could impersonate a library member.');
    await page.locator('#strideChoice').selectOption('I');
    await page.locator('#mitigationChoice').selectOption('server-prices');
    await page.getByRole('button', { name: 'Check this threat' }).click();
    await expect(page.locator('#feedback')).toContainText('Spoofing');
    await expect(page.locator('#feedback')).toContainText('secure, HttpOnly, SameSite cookies');
    await expect(page.locator('#feedback')).toContainText('Medium impact × Possible likelihood');

    await page.reload();
    await expect(page.locator('#feedback')).toBeVisible();
    await expect(page.locator('#feedback')).toContainText('Compare your choices');
    await expect(page.locator('#threatNote')).toHaveValue(
      'A copied session token could impersonate a library member.',
    );
    await page.getByRole('button', { name: 'Reset progress' }).click();
    await expect(page.locator('#threatNote')).toHaveValue('');
    await expect(page.locator('#feedback')).toBeHidden();
  });

  test('open-ended annotations receive reference feedback and the model works by keyboard', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Open-ended' }).click();
    await page.getByRole('button', { name: /Orders database/ }).focus();
    await expect(page.getByRole('button', { name: /Orders database/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#referenceChoice')).toHaveValue('order-db');
    await expect(page.locator('#modelSelection')).toContainText('Orders database');

    await page.locator('#openThreatTitle').fill('Cross-member order lookup');
    await page.locator('#openThreatNote').fill('An order query could reveal another member’s private history.');
    await page.locator('#openStride').selectOption('I');
    await page.locator('#openMitigation').selectOption('scoped-queries');
    await page.getByRole('button', { name: 'Review annotation' }).click();
    await expect(page.locator('#openFeedback')).toContainText('Strong match to the reference model');
    await expect(page.locator('#annotationList')).toContainText('Cross-member order lookup');

    await page.reload();
    await page.getByRole('button', { name: 'Open-ended' }).click();
    await expect(page.locator('#annotationList')).toContainText('Cross-member order lookup');
  });
});
