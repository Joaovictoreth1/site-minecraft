import { expect, test } from '@playwright/test';
import axe from 'axe-core';

const menu = '/behemoth_voxel_engine%20(1).html';
const worldKey = 'behemoth.save.v1';

async function audit(page) {
    const violations = await page.evaluate(async script => {
        window.eval(script);
        const results = await window.axe.run();
        return results.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }));
    }, axe.source);
    expect(violations).toEqual([]);
}

test('landing, guide and keyboard-accessible menu panels do not fetch the engine', async ({ page }) => {
    const requests = [];
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    await page.goto('/');
    await audit(page);
    await page.getByRole('link', { name: 'Consultar controles' }).click();
    await expect(page.getByRole('heading', { name: 'Controles', exact: true })).toBeVisible();
    await audit(page);
    await page.getByRole('link', { name: 'Menu do jogo' }).click();
    await expect(page.getByRole('heading', { name: 'Mundo de blocos.' })).toBeVisible();
    await audit(page);
    const settings = page.locator('#btn-settings-main');
    await settings.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Configurações' })).toBeVisible();
    await audit(page);
    await page.locator('#setting-volume').fill('0');
    await page.keyboard.press('Escape');
    await expect(settings).toBeFocused();
    await page.reload();
    await settings.click();
    await expect(page.locator('#setting-volume')).toHaveValue('0');
    await page.keyboard.press('Escape');
    await page.locator('#btn-open-achv').click();
    await expect(page.getByText('Caça ao baú')).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#achv-list-container')).toBeFocused();
    await audit(page);
    await page.keyboard.press('Escape');
    await page.locator('#btn-how-to').click();
    await expect(page.getByRole('dialog', { name: 'Como jogar' })).toBeVisible();
    await audit(page);
    expect(requests.filter(path => /\/(engine|three\.min)\.js$/.test(path))).toEqual([]);
});

test('an unavailable engine leaves the menu and guide usable', async ({ page }) => {
    await page.route('**/assets/engine.js', route => route.abort());
    await page.goto(menu);
    await page.locator('#btn-start').click();
    await expect(page.locator('#menu-status')).toContainText('Não foi possível iniciar o jogo');
    await expect(page.locator('#btn-start')).toBeFocused();
    await page.getByRole('link', { name: 'Guia de campo' }).click();
    await expect(page.getByRole('heading', { name: 'Guia de campo.' })).toBeVisible();
});

test('keeps game panels readable at 360 px with 200% document text', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await page.addInitScript(() => localStorage.setItem('behemoth.settings', JSON.stringify({ shaders: 'off', renderDistance: 2 })));
    await page.goto(menu);
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await page.evaluate(() => document.fonts.ready);

    async function checkPanel(selector, textSelector) {
        const panel = page.locator(selector);
        await expect(panel).toBeVisible();
        const issues = await panel.evaluate((element, labels) => {
            const issues = [];
            const bounds = element.getBoundingClientRect();
            if (element.scrollWidth > element.clientWidth) issues.push('horizontal overflow');
            for (const label of element.querySelectorAll(labels)) {
                if (!label.getClientRects().length) continue;
                const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
                for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                    for (const word of node.textContent.matchAll(/\S+/g)) {
                        const range = new Range();
                        range.setStart(node, word.index);
                        range.setEnd(node, word.index + word[0].length);
                        const rects = range.getClientRects();
                        if (rects.length !== 1 || rects[0].left < Math.max(0, bounds.left) - 1 ||
                            rects[0].right > Math.min(innerWidth, bounds.right) + 1) issues.push(word[0]);
                    }
                }
            }
            for (const row of element.querySelectorAll('.settings-row')) {
                const label = row.firstElementChild.getBoundingClientRect();
                const control = row.querySelector('input, select').getBoundingClientRect();
                const value = row.querySelector('.settings-value')?.getBoundingClientRect();
                if (label.bottom > control.top || (value && control.bottom > value.top) ||
                    control.left < bounds.left || control.right > bounds.right) issues.push(row.textContent.trim());
            }
            return issues;
        }, textSelector);
        expect(issues, selector).toEqual([]);
    }

    await checkPanel('#main-menu', 'h1, p, a, button, figcaption, footer');
    await page.locator('#btn-settings-main').click();
    await expect(page.locator('#settings-title')).toBeFocused();
    await checkPanel('#settings-modal', 'h2, label span, button');
    await page.keyboard.press('Escape');
    await page.locator('#btn-start').click();
    await page.locator('#mob-btn-pause').click();
    await checkPanel('#pause-menu', 'h2, p, button');
    await page.locator('#btn-settings-pause').click();
    await checkPanel('#settings-modal', 'h2, label span, button');
    await page.keyboard.press('Escape');
    await page.locator('#btn-resume').click();
    await page.locator('#mob-btn-craft').click();
    await checkPanel('.xb-window', '.xb-panel-title, .xb-req-badge, button, .xb-footer .text-zinc-300, .xb-hint');
});

test('fits the settings title when each element’s computed font size is doubled', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    await page.goto(menu);
    await page.locator('#btn-settings-main').click();
    await page.evaluate(() => document.fonts.ready);

    const title = page.locator('#settings-title');
    const originalSize = await title.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
    await page.evaluate(() => {
        const fonts = [...document.querySelectorAll('*')].map(element => [element, parseFloat(getComputedStyle(element).fontSize)]);
        for (const [element, size] of fonts) element.style.setProperty('font-size', `${size * 2}px`, 'important');
    });

    const { fontSize, fragments, wordLeft, wordRight, contentLeft, contentRight } = await title.evaluate(element => {
        const word = new Range();
        word.selectNodeContents(element);
        const rect = word.getBoundingClientRect();
        const heading = element.getBoundingClientRect();
        const panel = element.parentElement;
        return {
            fontSize: parseFloat(getComputedStyle(element).fontSize),
            fragments: word.getClientRects().length,
            wordLeft: rect.left,
            wordRight: rect.right,
            contentLeft: Math.max(0, heading.left),
            contentRight: Math.min(innerWidth, heading.right, panel.getBoundingClientRect().left + panel.clientWidth),
        };
    });
    expect(fontSize).toBeCloseTo(originalSize * 2);
    expect(fragments).toBe(1);
    expect(wordLeft).toBeGreaterThanOrEqual(contentLeft);
    expect(wordRight).toBeLessThanOrEqual(contentRight);
});

test('keeps the hotbar and pause control usable on a phone', async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
        await page.addInitScript(() => localStorage.setItem('behemoth.settings', JSON.stringify({ shaders: 'off', renderDistance: 2 })));
        await page.goto(menu);
        await page.locator('#btn-start').tap();
        await expect(page.locator('#mob-btn-pause')).toBeVisible();
        expect(await page.evaluate(() => innerWidth)).toBe(390);
        const hotbar = await page.locator('#hotbar-wrap').boundingBox();
        expect(hotbar.x).toBeGreaterThanOrEqual(0);
        expect(hotbar.x + hotbar.width).toBeLessThanOrEqual(390);
        await page.locator('#mob-btn-pause').tap();
        await expect(page.locator('#btn-resume')).toBeVisible();
    } finally {
        await page.close();
    }
});

test('loads the local game, holds pause without toggling, saves and restores the world', async ({ page }) => {
    await page.setViewportSize({ width: 780, height: 700 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
        Object.defineProperty(Document.prototype, 'exitPointerLock', { value: undefined });
        localStorage.setItem('behemoth.settings', JSON.stringify({ shaders: 'off', renderDistance: 2 }));
    });
    const engine = page.waitForResponse('**/assets/engine.js');
    const three = page.waitForResponse('**/assets/three.min.js');
    await page.goto(menu);
    await page.locator('#btn-start').click();
    expect((await engine).ok()).toBeTruthy();
    expect((await three).ok()).toBeTruthy();
    await expect(page.locator('#tutorial-box')).toContainText('baú inicial');
    await expect(page.locator('#mob-btn-use')).toBeVisible();
    await page.keyboard.down('p');
    await page.keyboard.down('p');
    await page.keyboard.up('p');
    await expect(page.locator('#pause-menu')).toBeVisible();
    await expect(page.locator('#btn-resume')).toBeFocused();
    await page.locator('#btn-save-world').click();
    await expect(page.locator('#toast-container')).toContainText('Mundo salvo');
    await page.locator('#btn-settings-pause').click();
    await expect(page.getByRole('dialog', { name: 'Configurações' })).toBeVisible();
    await page.locator('#setting-fov').fill('88');
    await page.keyboard.press('Escape');
    await expect(page.locator('#btn-settings-pause')).toBeFocused();
    expect(await page.evaluate(() => window.App.player.cam.fov)).toBe(88);
    await page.locator('#btn-resume').click();
    await page.keyboard.down('w');
    await expect.poll(() => page.evaluate(() => window.App.player.keys.KeyW)).toBe(true);
    await page.evaluate(() => {
        const player = window.App.player;
        const use = player.interactRightClick.bind(player);
        player.interactRightClick = () => {
            window.useWhileMoving = player.keys.KeyW;
            return use();
        };
    });
    await page.locator('#mob-btn-use').click();
    expect(await page.evaluate(() => window.useWhileMoving)).toBe(true);
    await page.locator('#mob-btn-craft').click();
    await page.keyboard.up('w');
    await expect(page.locator('#ui-crafting')).toBeVisible();
    await page.locator('#btn-close-inv').click();
    await page.locator('#mob-btn-pause').click();
    await page.locator('#btn-main-menu').click();
    await expect(page.locator('#btn-start')).toHaveText('Continuar mundo');
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).v, worldKey)).toBe(1);
    await page.reload();
    await expect(page.locator('#btn-start')).toHaveText('Continuar mundo');
    await page.locator('#btn-start').click();
    await expect.poll(() => page.evaluate(() => Boolean(window.App?.started && window.App.loadedSave))).toBe(true);
    await page.keyboard.press('p');
    await page.locator('#btn-pause-achv').click();
    await expect(page.locator('.achievement-row.unlocked').filter({ hasText: 'Abrindo o inventário' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('#btn-main-menu').click();
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#btn-new-world').click();
    await expect(page.locator('#btn-start')).toHaveText('Jogar tutorial e mundo');
    expect(await page.evaluate(key => localStorage.getItem(key), worldKey)).toBeNull();
    expect(errors).toEqual([]);
});
