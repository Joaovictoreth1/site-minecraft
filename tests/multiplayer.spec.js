import { once } from 'node:events';
import { expect, test } from '@playwright/test';
import { createHost } from '../multiplayer-server.js';

const menu = '/behemoth_voxel_engine%20(1).html';

async function open(browser, baseURL) {
    const context = await browser.newContext({ baseURL, viewport: { width: 920, height: 650 }, hasTouch: true });
    const page = await context.newPage();
    await page.goto(menu);
    await page.getByRole('button', { name: 'Jogar com amigos' }).click();
    return { context, page, lobby: page.getByRole('dialog', { name: 'Jogar com amigos' }) };
}

async function voxel(page) {
    return page.evaluate(() => window.App.world.getG(8, 23, 9));
}

test('two browser contexts join a room, see avatars and a placed/removed block, and chat without saving over solo', async ({ browser, baseURL }) => {
    test.setTimeout(90_000);
    const alice = await open(browser, baseURL);
    const bob = await open(browser, baseURL);
    const bobErrors = [];
    bob.page.on('pageerror', error => bobErrors.push(error.message));
    try {
        await alice.page.evaluate(() => localStorage.setItem('behemoth.save.v1', 'solo sentinel'));
        await alice.lobby.getByLabel('Apelido').fill('Alice');
        await alice.lobby.getByRole('button', { name: 'Criar sala' }).click();
        await expect(alice.page.locator('#hud')).toBeVisible();
        await expect(alice.page.locator('#room-hud-status')).toContainText(/Conectado · Sala [A-Z2-9]{6}/);
        const code = (await alice.page.locator('#room-hud-status').textContent()).split(' ').at(-1);

        await bob.lobby.getByLabel('Apelido').fill('Bob');
        await bob.lobby.getByLabel('Código da sala').fill(code);
        await bob.lobby.getByRole('button', { name: 'Entrar na sala' }).click();
        await expect(bob.page.locator('#hud')).toBeVisible({ timeout: 15_000 });
        await expect(bob.page.locator('#room-hud-status')).toContainText(code);
        await expect.poll(() => bob.page.evaluate(() => window.App?.roomScene.avatars.size)).toBe(1);
        await expect.poll(() => alice.page.evaluate(() => window.App?.roomScene.avatars.size)).toBe(1);

        await alice.page.evaluate(() => {
            const player = window.App.player;
            player.pos.x = 7.5;
            player.yaw = 0.5;
        });
        await expect.poll(() => bob.page.evaluate(() => {
            const avatar = [...window.App.roomScene.avatars.values()][0];
            return [Math.round(avatar.position.x * 10), Math.round(avatar.rotation.y * 10)];
        })).toEqual([75, 5]);

        await expect.poll(() => voxel(bob.page)).toBe(0);
        await alice.page.evaluate(() => {
            const player = window.App.player;
            player.selectedSlot = 0;
            player.inv[0] = { id: 4, count: 2 };
            player.cam.position.set(8.5, 25, 9.5);
            player.cam.rotation.set(-Math.PI / 2, 0, 0);
            player.interactRightClick();
        });
        await expect.poll(() => voxel(bob.page)).toBe(4);
        await expect.poll(() => alice.page.evaluate(() => window.App.player.inv[0].count)).toBe(1);
        await bob.page.evaluate(() => window.App.editBlock(8, 23, 9, 0, () => {}));
        await expect.poll(() => voxel(alice.page)).toBe(0);

        for (const player of [alice, bob]) {
            await player.page.evaluate(() => window.App.setPaused(true));
            await player.page.getByRole('button', { name: 'Chat da sala' }).click();
        }
        await alice.page.getByLabel('Mensagem', { exact: true }).fill('Vamos construir!');
        await alice.page.getByRole('button', { name: 'Enviar' }).click();
        await expect(bob.page.getByRole('log')).toContainText('Alice: Vamos construir!');
        await alice.page.getByRole('button', { name: 'Fechar chat' }).click();
        await alice.page.getByRole('button', { name: 'Voltar ao menu principal' }).click();
        await expect(alice.page.getByRole('button', { name: 'Jogar com amigos' })).toBeVisible();
        expect(await alice.page.evaluate(() => localStorage.getItem('behemoth.save.v1'))).toBe('solo sentinel');
        await expect(bob.page.getByRole('log')).toContainText('Alice saiu.');
        await bob.page.getByRole('button', { name: 'Fechar chat' }).click();
        await bob.page.getByRole('button', { name: 'Continuar jogo' }).click();
        await expect.poll(async () => ({
            avatars: await bob.page.evaluate(() => window.App.roomScene.avatars.size),
            error: bobErrors[0],
        })).toEqual({ avatars: 0, error: undefined });
    } finally {
        await Promise.all([alice.context.close(), bob.context.close()]);
    }
});

test('unavailable multiplayer leaves the solo button and menu usable', async ({ page }) => {
    await page.routeWebSocket('**/room', socket => socket.close());
    await page.goto(menu);
    await page.getByRole('button', { name: 'Jogar com amigos' }).click();
    await page.getByLabel('Apelido').fill('Alice');
    await page.getByRole('button', { name: 'Criar sala' }).click();
    await expect(page.locator('#room-status')).toContainText('Não foi possível conectar.');
    await page.getByRole('dialog').getByRole('button', { name: 'Voltar', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Jogar com amigos' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Jogar tutorial e mundo' })).toBeEnabled();
});

test('reconnecting after a server restart stops with room not found', async ({ page }) => {
    let host = createHost();
    try {
        host.server.listen(0, '127.0.0.1');
        await once(host.server, 'listening');
        const { port } = host.server.address();
        await page.addInitScript(() => {
            localStorage.setItem('behemoth.settings', JSON.stringify({ shaders: 'off', renderDistance: 2 }));
        });
        await page.goto('http://127.0.0.1:' + port + menu);
        await page.getByRole('button', { name: 'Jogar com amigos' }).click();
        await page.getByLabel('Apelido').fill('Alice');
        await page.getByRole('button', { name: 'Criar sala' }).click();
        await expect(page.locator('#hud')).toBeVisible();
        const status = page.locator('#room-hud-status');
        await expect(status).toContainText(/Conectado · Sala [A-Z2-9]{6}/);
        const code = (await status.textContent()).split(' ').at(-1);

        await host.close();
        host = createHost();
        host.server.listen(port, '127.0.0.1');
        await once(host.server, 'listening');

        await expect.poll(() => page.evaluate(() => window.App.room.ws === null)).toBe(true);
        await expect(status).toHaveText('Sala ' + code + ' · Sala não encontrada.');
    } finally {
        await host.close();
    }
});

test('creating a room after cancelling the lobby and continuing solo starts a multiplayer engine', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 920, height: 650 }, hasTouch: true });
    try {
        const page = await context.newPage();
        await page.addInitScript(() => {
            localStorage.setItem('behemoth.settings', JSON.stringify({ shaders: 'off', renderDistance: 2 }));
        });
        await page.goto(menu);
        const start = page.locator('#btn-start');
        const friends = page.getByRole('button', { name: 'Jogar com amigos' });
        const lobby = page.getByRole('dialog', { name: 'Jogar com amigos' });
        const playSoloAndReturn = async () => {
            await start.click();
            await page.locator('#mob-btn-pause').click();
            await expect(page.locator('#btn-save-world')).toBeVisible();
            await page.getByRole('button', { name: 'Voltar ao menu principal' }).click();
            await expect(start).toHaveText('Continuar mundo');
        };

        await playSoloAndReturn();
        await friends.click();
        await expect(lobby).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(friends).toBeFocused();
        await playSoloAndReturn();
        const soloSave = await page.evaluate(() => localStorage.getItem('behemoth.save.v1'));

        await friends.click();
        await lobby.getByLabel('Apelido').fill('Alice');
        await lobby.getByRole('button', { name: 'Criar sala' }).click();
        await expect(page.locator('#hud')).toBeVisible();
        await expect(page.locator('#room-hud-status')).toContainText(/Conectado · Sala [A-Z2-9]{6}/);
        expect(await page.evaluate(() => Boolean(window.App?.room?.ready && window.App.roomScene))).toBe(true);
        await page.locator('#mob-btn-pause').click();
        await page.getByRole('button', { name: 'Voltar ao menu principal' }).click();
        await expect(start).toHaveText('Continuar mundo');
        expect(await page.evaluate(() => localStorage.getItem('behemoth.save.v1'))).toBe(soloSave);
    } finally {
        await context.close();
    }
});
