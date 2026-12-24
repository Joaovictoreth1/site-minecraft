import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { randomInt, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { WebSocketServer, WebSocket } from 'ws';
import { BLOCKS, CHUNK_SIZE, generateTerrain } from './assets/terrain.js';
import { decode, SPAWN } from './assets/room-protocol.js';

const defaultLimits = { players: 8, rooms: 32, edits: 4096, grace: 60_000, sockets: 128 };
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const game = '/behemoth_voxel_engine (1).html';
const contentTypes = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml' };

async function serve(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
    }
    let path;
    try {
        path = decodeURIComponent(req.url.split('?')[0]);
    } catch {
        res.writeHead(400).end();
        return;
    }
    if (path === '/') path = '/index.html';
    if (![game, '/index.html', '/guia.html'].includes(path) && !/^\/assets\/[a-z0-9-]+\.(js|css|svg)$/i.test(path) && path !== '/assets/three.min.js') {
        res.writeHead(404).end();
        return;
    }
    const file = fileURLToPath(new URL('.' + path, import.meta.url));
    try {
        const { size } = await stat(file);
        res.writeHead(200, { 'Content-Type': contentTypes[path.split('.').at(-1)], 'Content-Length': size });
        if (req.method === 'HEAD') res.end();
        else createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch {
        res.writeHead(404).end();
    }
}

function baseTerrain() {
    const chunks = new Map();
    return (x, y, z) => {
        const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
        const key = cx + ',' + cz;
        const data = chunks.get(key) ?? generateTerrain(cx, cz);
        const offset = x - cx * CHUNK_SIZE + (z - cz * CHUNK_SIZE) * CHUNK_SIZE;
        chunks.delete(key);
        chunks.set(key, data);
        if (chunks.size > 96) chunks.delete(chunks.keys().next().value);
        return data[offset + y * CHUNK_SIZE ** 2];
    };
}

function broadcast(room, data, except) {
    const text = JSON.stringify(data);
    for (const player of room.players.values()) {
        if (player !== except) send(player.ws, text);
    }
}

function send(ws, text) {
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 512 * 1024) ws.terminate();
    else ws.send(typeof text === 'string' ? text : JSON.stringify(text));
}

function publicPlayer(player) {
    return { id: player.id, nickname: player.nickname, pose: player.pose };
}

function atReach(pose, block) {
    return Math.hypot(pose.x - block.x - 0.5, pose.y - block.y - 0.5, pose.z - block.z - 0.5) <= 8;
}

export function applyEdit(room, block, pose, readBase, limit) {
    if (!atReach(pose, block)) return { error: 'fora do alcance' };
    const key = [block.x, block.y, block.z].join(',');
    const baseline = readBase(block.x, block.y, block.z);
    const current = room.edits.get(key)?.id ?? baseline;
    if (current !== block.before || current === block.id) return { error: 'o bloco mudou' };
    if (block.id !== BLOCKS.AIR && ![BLOCKS.AIR, BLOCKS.TALL_GRASS].includes(current)) {
        return { error: 'espaço ocupado' };
    }
    if (current === BLOCKS.WATER || current === BLOCKS.BEDROCK) return { error: 'bloco protegido' };
    const edit = { x: block.x, y: block.y, z: block.z, id: block.id };
    const reverted = block.id === baseline;
    if (reverted) room.edits.delete(key);
    else {
        if (!room.edits.has(key) && room.edits.size >= limit) return { error: 'limite de alterações da sala' };
        room.edits.set(key, edit);
    }
    return { edit, reverted };
}

export function createHost(overrides = {}) {
    const limits = { ...defaultLimits, ...overrides };
    const rooms = new Map();
    const readBase = baseTerrain();
    const server = createServer(serve);
    const hub = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
    let shutdown;
    const cleanup = setInterval(() => {
        for (const ws of hub.clients) {
            if (ws.alive === false) ws.terminate();
            else { ws.alive = false; ws.ping(); }
        }
    }, 15_000).unref();

    server.on('upgrade', (req, socket, head) => {
        const origin = req.headers.origin;
        let allowed = !origin;
        try {
            const url = new URL(origin);
            allowed = ['https:', 'http:'].includes(url.protocol) && url.host === req.headers.host;
        } catch {}
        if (shutdown || req.url !== '/room' || !allowed || hub.clients.size >= limits.sockets) {
            socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
            return;
        }
        hub.handleUpgrade(req, socket, head, ws => hub.emit('connection', ws));
    });

    hub.on('connection', ws => {
        let room, player;
        let tokens = 35, last = performance.now();
        const timeout = setTimeout(() => ws.close(1008, 'Sala obrigatória'), 10_000).unref();
        const error = (message, request) => send(ws, { type: 'error', message, request });
        ws.on('error', () => {});
        ws.on('pong', () => { ws.alive = true; });
        ws.on('message', (raw, binary) => {
            const now = performance.now();
            tokens = Math.min(35, tokens + (now - last) * 0.02);
            last = now;
            if (tokens < 1) { ws.close(1008, 'Limite de mensagens'); return; }
            tokens--;
            const event = binary ? null : decode(raw.toString());
            if (!event) { error('Mensagem inválida.'); return; }

            if (!player) {
                if (!['create', 'join', 'resume'].includes(event.type)) {
                    error('Entre em uma sala primeiro.');
                    return;
                }
                if (event.type === 'create') {
                    if (rooms.size >= limits.rooms) { error('Servidor cheio.'); return; }
                    let code;
                    do {
                        code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
                    } while (rooms.has(code));
                    room = { code, players: new Map(), edits: new Map() };
                    rooms.set(code, room);
                } else {
                    room = rooms.get(event.code);
                    if (!room) {
                        send(ws, { type: 'error', code: 'room-not-found', message: 'Sala não encontrada.' });
                        return;
                    }
                }
                if (event.type === 'resume') {
                    player = room.players.get(event.token);
                    if (!player || player.ws) { player = null; error('Reconexão indisponível.'); return; }
                    clearTimeout(player.expiry);
                    player.ws = ws;
                } else {
                    if (room.players.size >= limits.players) { error('Sala cheia.'); return; }
                    player = { token: randomUUID(), id: randomUUID(), nickname: event.nickname, pose: { ...SPAWN }, ws };
                    room.players.set(player.token, player);
                }
                clearTimeout(timeout);
                send(ws, { type: 'welcome', code: room.code, token: player.token, self: publicPlayer(player),
                    players: [...room.players.values()].filter(p => p.ws && p !== player).map(publicPlayer),
                    edits: [...room.edits.values()] });
                broadcast(room, { type: 'join', player: publicPlayer(player) }, player);
                return;
            }
            if (event.type === 'pose') {
                player.pose = event.pose;
                broadcast(room, { type: 'pose', id: player.id, pose: player.pose }, player);
            } else if (event.type === 'chat') {
                broadcast(room, { type: 'chat', nickname: player.nickname, text: event.text });
            } else if (event.type === 'block') {
                const { edit, reverted, error: reason } = applyEdit(room, event, player.pose, readBase, limits.edits);
                if (!edit) { error('Alteração rejeitada: ' + reason + '.', event.request); return; }
                broadcast(room, { type: 'block', block: edit, reverted, by: player.id, request: event.request });
            } else if (event.type === 'leave') {
                ws.close(1000);
                detach(false);
            } else error('A conexão já está em uma sala.');
        });
        function detach(resumable) {
            clearTimeout(timeout);
            if (!player || player.ws !== ws) return;
            const departed = player;
            const previousRoom = room;
            departed.ws = null;
            broadcast(previousRoom, { type: 'leave', id: departed.id, nickname: departed.nickname });
            const remove = () => {
                previousRoom.players.delete(departed.token);
                if (!previousRoom.players.size) rooms.delete(previousRoom.code);
            };
            if (resumable) departed.expiry = setTimeout(remove, limits.grace).unref();
            else remove();
            player = null;
        }
        ws.on('close', () => detach(!shutdown));
    });

    return {
        server,
        close() {
            if (shutdown) return shutdown;
            shutdown = new Promise(resolve => server.close(resolve));
            clearInterval(cleanup);
            for (const room of rooms.values()) for (const player of room.players.values()) {
                clearTimeout(player.expiry);
            }
            for (const ws of hub.clients) ws.terminate();
            hub.close();
            return shutdown;
        },
    };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const port = Number(process.env.PORT ?? 8080);
    const host = process.env.HOST ?? '0.0.0.0';
    createHost().server.listen(port, host, () => console.log(`Behemoth: http://${host}:${port}/`));
}
