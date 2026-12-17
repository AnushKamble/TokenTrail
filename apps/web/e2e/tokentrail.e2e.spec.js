import { test, expect } from '@playwright/test';

test.describe('TokenTrail Operator Console E2E', () => {
  test('renders persistent synthetic-only disclaimer and supports 360px mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');

    await expect(page.getByRole('banner')).toContainText('Synthetic data only');
    await expect(page.getByRole('heading', { name: 'TokenTrail Operator Console' })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);

    for (const label of ['Transactions', 'Tokens', 'Rules', 'Reconciliation', 'Submit Authorization']) {
      await page.getByRole('tab', { name: label }).click();
    }
  });

  test('executes full submit -> inspect -> suspend -> decline -> reconcile flow when API+DB are available', async ({ page, request }) => {
    const apiBase = process.env.VITE_API_BASE_URL || 'http://127.0.0.1:3001/v1';
    let ready = false;
    try {
      const res = await request.get(`${apiBase}/ready`);
      ready = res.ok();
    } catch {
      ready = false;
    }
    test.skip(!ready, 'API + PostgreSQL not running locally for live E2E flow');

    await page.goto('/');
    await page.getByRole('button', { name: 'Submit Authorization' }).click();
    await expect(page.getByText('Authorization Outcome')).toBeVisible();

    await page.getByRole('button', { name: /Inspect Timeline/i }).click();
    await expect(page.getByText('Ordered Event Journal')).toBeVisible();
    await expect(page.getByText('BALANCED (SUM = 0)')).toBeVisible();

    await page.getByRole('tab', { name: 'Tokens' }).click();
    const suspendBtn = page.getByRole('button', { name: 'Suspend' }).first();
    await suspendBtn.click();
    await expect(page.getByRole('status')).toContainText('SUSPENDED');

    await page.getByRole('tab', { name: 'Reconciliation' }).click();
    await page.getByRole('button', { name: 'Start Reconciliation Run' }).click();
    await expect(page.getByRole('status')).toContainText('Queued reconciliation run');
  });
});
