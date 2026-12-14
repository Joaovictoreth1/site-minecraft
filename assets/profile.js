export const WORLD_KEY = 'behemoth.save.v1';
const SETTINGS_KEY = 'behemoth.settings';

export const ranges = {
    renderDistance: [2, 6, 3, 'render-distance', value => `${value} blocos de terreno`],
    fov: [60, 100, 78, 'fov', value => `${value}°`],
    sensitivity: [0.5, 2, 1, 'sensitivity', value => `${value.toFixed(1)}×`],
    volume: [0, 100, 80, 'volume', value => `${value}%`],
    music: [0, 100, 60, 'music', value => `${value}%`],
};

export const shaderPresets = ['off', 'fast', 'ultra'];

export function normalizeSettings(stored, coarse) {
    const settings = {};
    for (const [key, [min, max, fallback]] of Object.entries(ranges)) {
        const raw = Number(stored?.[key] ?? fallback);
        const value = Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : fallback;
        settings[key] = key === 'sensitivity' ? value : Math.round(value);
    }
    settings.shaders = shaderPresets.includes(stored?.shaders) ? stored.shaders : coarse ? 'fast' : 'ultra';
    settings.invertY = stored?.invertY === true;
    settings.showDebug = stored?.showDebug === true;
    return settings;
}

export function loadSettings() {
    let stored;
    try {
        stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    } catch {}
    return normalizeSettings(stored, matchMedia('(pointer: coarse)').matches);
}

export function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {}
}

export function readWorld() {
    try {
        const saved = JSON.parse(localStorage.getItem(WORLD_KEY) || 'null');
        return saved?.v === 1 ? saved : null;
    } catch {
        return null;
    }
}
