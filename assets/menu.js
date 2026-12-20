import { XboxAchv } from './achievements.js';
import { loadSettings, normalizeSettings, readWorld, saveSettings, ranges, WORLD_KEY } from './profile.js';
import { mountRooms } from './room-view.js';

const byId = id => document.getElementById(id);
const menu = byId('main-menu');
const start = byId('btn-start');
const loading = byId('loading-screen');
let loadingGame = false;

function updateWorldButton() {
    const saved = Boolean(readWorld());
    start.textContent = saved ? 'Continuar mundo' : 'Jogar tutorial e mundo';
    byId('btn-new-world').style.display = saved ? 'block' : 'none';
}

function bindPanel(panelId, closeId, ...openIds) {
    const panel = byId(panelId);
    const close = byId(closeId);
    let opener;
    for (const openId of openIds) {
        const trigger = byId(openId);
        trigger.addEventListener('click', () => {
            if (panelId === 'settings-modal') updateSettings();
            window.App?.audio.playUI();
            opener = trigger;
            panel.showModal();
            (panelId === 'settings-modal' ? byId('settings-title') : close).focus();
        });
    }
    close.addEventListener('click', () => panel.close());
    panel.addEventListener('close', () => opener?.focus());
}

let settings = loadSettings();
function updateSettings() {
    settings = window.App?.settings ?? settings;
    for (const [key, [, , , id, format]] of Object.entries(ranges)) {
        byId(`setting-${id}`).value = settings[key];
        byId(`setting-${id}-value`).textContent = format(settings[key]);
    }
    byId('setting-shaders').value = settings.shaders;
    byId('setting-invert-y').checked = settings.invertY;
    byId('setting-show-debug').checked = settings.showDebug;
}

function changeSetting(key, value) {
    settings = normalizeSettings({ ...settings, [key]: value }, matchMedia('(pointer: coarse)').matches);
    if (window.App) {
        window.App.settings = settings;
        window.App.applySettings(key === 'renderDistance' && window.App.started);
    }
    saveSettings(settings);
    updateSettings();
}

for (const [key, [, , , id]] of Object.entries(ranges)) {
    byId(`setting-${id}`).addEventListener('input', event => changeSetting(key, Number(event.target.value)));
}
byId('setting-shaders').addEventListener('change', event => changeSetting('shaders', event.target.value));
byId('setting-invert-y').addEventListener('change', event => changeSetting('invertY', event.target.checked));
byId('setting-show-debug').addEventListener('change', event => changeSetting('showDebug', event.target.checked));

bindPanel('settings-modal', 'btn-close-settings', 'btn-settings-main', 'btn-settings-pause');
bindPanel('help-modal', 'btn-close-help', 'btn-how-to');
bindPanel('achv-modal', 'btn-close-achv', 'btn-open-achv', 'btn-pause-achv');

byId('btn-new-world').addEventListener('click', () => {
    if (!confirm('Excluir o mundo salvo e começar um novo?')) return;
    try {
        localStorage.removeItem(WORLD_KEY);
        location.reload();
    } catch {
        byId('menu-status').textContent = 'Não foi possível excluir o mundo salvo.';
    }
});

async function launchGame(room = null) {
    if (loadingGame) return false;
    loadingGame = true;
    menu.inert = true;
    loading.style.display = 'flex';
    byId('menu-status').textContent = '';
    try {
        if (!window.App) {
            const { createGame } = await import('./engine.js');
            window.App = createGame(settings, room);
        }
        window.App.startGame();
        byId('pointer-lock-banner').focus();
        return true;
    } catch (error) {
        byId('menu-status').textContent = 'Não foi possível iniciar o jogo. Confira se o navegador oferece suporte a WebGL.';
        console.error(error);
        return false;
    } finally {
        loading.style.display = 'none';
        menu.inert = false;
        loadingGame = false;
        if (!window.App?.started) start.focus();
    }
}
start.addEventListener('click', () => launchGame());
mountRooms(launchGame);

document.addEventListener('behemoth:menu', () => {
    updateWorldButton();
    start.focus();
});

XboxAchv.loadProfile();
XboxAchv.updateUI();
updateWorldButton();
for (const id of ['btn-start', 'btn-settings-main', 'btn-open-achv', 'btn-how-to', 'btn-friends']) {
    byId(id).disabled = false;
}
