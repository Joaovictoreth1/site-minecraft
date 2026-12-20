import { BLOCKS, CHUNK_HEIGHT } from './terrain.js';

export const WORLD_EDGE = 2048;
export const SPAWN = Object.freeze({ x: 8.5, y: 25, z: 10.5, yaw: 0, pitch: -0.15 });

const blocks = new Set(Object.values(BLOCKS).filter(id => id < 100));
const number = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const integer = (value, min, max) => Number.isInteger(value) && number(value, min, max);
const roomCode = value => typeof value === 'string' && /^[A-HJ-NP-Z2-9]{6}$/.test(value);
const token = value => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value);

function plain(value, max) {
    if (typeof value !== 'string' || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
    const text = value.trim();
    return text.length >= 1 && text.length <= max ? text : null;
}

export function decode(text) {
    let m;
    try { m = JSON.parse(text); } catch { return null; }
    if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
    const { type } = m;
    if (type === 'leave') return { type };
    if (type === 'create' || type === 'join') {
        const nickname = plain(m.nickname, 24);
        if (nickname && (type === 'create' || roomCode(m.code))) return { type, nickname, code: m.code };
    } else if (type === 'resume') {
        if (roomCode(m.code) && token(m.token)) return { type, code: m.code, token: m.token };
    } else if (type === 'chat') {
        const text = plain(m.text, 180);
        if (text) return { type, text };
    } else if (type === 'pose') {
        const { x, y, z, yaw, pitch } = m;
        if ([x, z].every(value => number(value, -WORLD_EDGE, WORLD_EDGE)) &&
            number(y, -8, CHUNK_HEIGHT + 16) && number(yaw, -Math.PI, Math.PI) && number(pitch, -Math.PI / 2, Math.PI / 2)) {
            return { type, pose: { x, y, z, yaw, pitch } };
        }
    } else if (type === 'block') {
        const { x, y, z, id, before, request } = m;
        if ([x, z].every(value => integer(value, -WORLD_EDGE, WORLD_EDGE)) && integer(y, 1, CHUNK_HEIGHT - 1) &&
            blocks.has(before) && blocks.has(id) && id !== BLOCKS.BEDROCK && id !== BLOCKS.WATER &&
            integer(request, 1, Number.MAX_SAFE_INTEGER)) {
            return { type, x, y, z, id, before, request };
        }
    }
    return null;
}
