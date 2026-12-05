import {expect, test} from '@playwright/test';

for (const mode of ['guided', 'duel'] as const) {
  test(`${mode}: swapped mouse buttons keep spraying until primary is released`, async ({page}, info) => {
    test.skip(info.project.name !== 'chromium', 'Uses Chromium input dispatch to reproduce Windows raw movement packets.');
    test.setTimeout(120000);
    await page.addInitScript(mode => {
      localStorage.setItem('spraylab.range.v2', JSON.stringify({mode, weapon: 'ak47', burst: 0, quality: 'performance',
        volume: 0, autoFullscreen: false, protectShortcuts: false}));
      localStorage.setItem('spraylab.duel.v1', JSON.stringify({botCount: 1, skill: 1, shortcutProtection: false}));
    }, mode);
    await page.goto('/');
    const canvas = page.locator(mode === 'duel' ? 'canvas[data-duel]' : 'canvas[data-range]');
    await page.getByRole('button', {name: mode === 'duel' ? 'Enter duel' : 'Enter range', exact: true}).click();
    await expect.poll(() => canvas.evaluate(el => document.pointerLockElement === el)).toBe(true);
    const counter = mode === 'duel' ? page.locator('.duel-ammo strong') : page.getByTestId('ammo');
    const ammo = async () => parseInt(await counter.innerText(), 10);
    await expect.poll(ammo).toBe(30);

    const mouse = await page.context().newCDPSession(page);
    const box = (await canvas.boundingBox())!;
    let x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    const send = (type: 'mousePressed' | 'mouseReleased' | 'mouseMoved', button: 'left' | 'right' | 'none', buttons: number) =>
      mouse.send('Input.dispatchMouseEvent', {type, button, buttons, x: ++x, y, clickCount: type === 'mouseMoved' ? 0 : 1});
    try {
      // The logical primary press is followed by raw motion reporting the physical
      // right button, or no buttons at all. Neither movement is a release.
      await send('mousePressed', 'left', 1);
      await send('mouseMoved', 'none', 2);
      await send('mouseMoved', 'none', 0);
      await expect.poll(ammo, {intervals: [50], timeout: 4000}).toBeLessThanOrEqual(26);

      // Release primary first in a two-button chord. While secondary remains down,
      // a physical left-button mask must neither hold nor restart primary fire.
      await send('mousePressed', 'right', 3);
      await send('mouseReleased', 'left', 2);
      await page.waitForTimeout(250); // Allow the 10 Hz HUD to publish the release.
      const remaining = await ammo();
      await send('mouseMoved', 'none', 1);
      await page.waitForTimeout(350);
      expect(await ammo()).toBe(remaining);
      expect(remaining).toBeGreaterThan(0);
      await send('mouseReleased', 'right', 0);

      // A standard hold still fires on a fresh press after the chord.
      await send('mousePressed', 'left', 1);
      await send('mouseMoved', 'none', 1);
      await expect.poll(ammo, {intervals: [50], timeout: 4000}).toBeLessThanOrEqual(remaining - 2);
      await send('mouseReleased', 'left', 0);
    } finally {
      await mouse.detach();
    }
  });
}
