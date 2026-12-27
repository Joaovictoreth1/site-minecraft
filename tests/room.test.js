import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { BLOCKS } from '../assets/terrain.js';
import { decode, SPAWN } from '../assets/room-protocol.js';
import { applyEdit, createHost } from '../multiplayer-server.js';

test('protocol rejects malformed, oversized text, tools, bedrock and out-of-range coordinates', () => {
    for (const message of ['{', '[]', '{"type":"block","x":0}', '{"type":"pose","x":"8"}']) assert.equal(decode(message), null);
    for (const patch of [{ id: BLOCKS.AXE }, { id: BLOCKS.BEDROCK }, { y: 0 }, { x: 10000 }, { z: 1.5 }, { request: 0 }]) {
        assert.equal(decode(JSON.stringify({ type: 'block', x: 8, y: 23, z: 9, before: 0, id: 4, request: 1, ...patch })), null);
    }
    assert.equal(decode(JSON.stringify({ type: 'chat', text: 'a'.repeat(181) })), null);
    assert.deepEqual(decode('{"type":"create","nickname":"  João  "}'), { type: 'create', nickname: 'João', code: undefined });
});

test('chat accepts the maximum length after trimming surrounding spaces', () => {
    const text = 'a'.repeat(180);
    assert.deepEqual(decode(JSON.stringify({ type: 'chat', text: ' ' + text + ' ' })), { type: 'chat', text });
    assert.equal(decode(JSON.stringify({ type: 'chat', text: '   ' })), null);
});

test('protocol trims nicknames and enforces their length and room code', () => {
    const code = 'ABC234';
    const nickname = 'a'.repeat(24);
    assert.deepEqual(decode(JSON.stringify({ type: 'join', nickname: ' ' + nickname + ' ', code })),
        { type: 'join', nickname, code });
    for (const patch of [{ nickname: '' }, { nickname: 'a'.repeat(25) }, { code: 'abc234' }]) {
        assert.equal(decode(JSON.stringify({ type: 'join', nickname, code, ...patch })), null);
    }
});

test('authority rejects stale edits, invalid replacement, reach and limits, and frees reverted cells', () => {
    const room = { edits: new Map() };
    const air = () => BLOCKS.AIR;
    const change = { x: 8, y: 23, z: 9, before: 0, id: 4 };
    assert.ok(applyEdit(room, change, SPAWN, air, 1).edit);
    assert.equal(applyEdit(room, change, SPAWN, air, 1).error, 'o bloco mudou');
    assert.equal(applyEdit(room, { ...change, before: 4, id: 5 }, SPAWN, air, 1).error, 'espaço ocupado');
    assert.equal(applyEdit(room, { ...change, x: 100 }, SPAWN, air, 1).error, 'fora do alcance');
    assert.equal(applyEdit(room, { ...change, x: 9 }, SPAWN, air, 1).error, 'limite de alterações da sala');
    assert.ok(applyEdit(room, { ...change, before: 4, id: 0 }, SPAWN, air, 1).edit);
    assert.equal(room.edits.size, 0);
});

async function setup(t) {
    const host = createHost({ players: 2 });
    host.server.listen(0, '127.0.0.1');
    await once(host.server, 'listening');
    const base = '127.0.0.1:' + host.server.address().port;
    t.after(() => host.close());
    return base;
}

async function connect(base) {
    const ws = new WebSocket('ws://' + base + '/room');
    const events = [];
    ws.on('message', raw => events.push(JSON.parse(raw)));
    await once(ws, 'open');
    return {
        send(event) { ws.send(JSON.stringify(event)); },
        async next(type) {
            const deadline = Date.now() + 1500;
            while (Date.now() < deadline) {
                const i = events.findIndex(event => event.type === type);
                if (i >= 0) return events.splice(i, 1)[0];
                await new Promise(resolve => setTimeout(resolve, 5));
            }
            assert.fail('No ' + type + ' event: ' + JSON.stringify(events));
        },
        async close() {
            const closed = once(ws, 'close');
            ws.close();
            return closed;
        },
    };
}

test('two clients sync place/break, rotation, chat, leave and resume across a socket replacement', async t => {
    const base = await setup(t);
    const alice = await connect(base);
    alice.send({ type: 'create', nickname: 'Alice' });
    const room = await alice.next('welcome');
    const bob = await connect(base);
    bob.send({ type: 'join', nickname: 'Bob', code: room.code });
    const second = await bob.next('welcome');
    assert.deepEqual(second.players, [room.self]);
    assert.deepEqual((await alice.next('join')).player, second.self);

    const extra = await connect(base);
    extra.send({ type: 'join', nickname: 'Extra', code: room.code });
    assert.equal((await extra.next('error')).message, 'Sala cheia.');

    alice.send({ type: 'pose', ...SPAWN, yaw: 0.5, pitch: -0.1 });
    assert.equal((await bob.next('pose')).pose.yaw, 0.5);
    const change = { type: 'block', x: 8, y: 23, z: 9, before: 0, id: 4, request: 1 };
    alice.send(change);
    const placed = await bob.next('block');
    assert.deepEqual(placed.block, { x: 8, y: 23, z: 9, id: 4 });
    assert.deepEqual(await alice.next('block'), placed);
    bob.send(change);
    assert.match((await bob.next('error')).message, /bloco mudou/);
    bob.send({ type: 'chat', text: 'Olá!', nickname: 'not Bob' });
    assert.deepEqual(await alice.next('chat'), { type: 'chat', nickname: 'Bob', text: 'Olá!' });

    await bob.close();
    assert.equal((await alice.next('leave')).id, second.self.id);
    const resumed = await connect(base);
    resumed.send({ type: 'resume', code: room.code, token: second.token });
    const again = await resumed.next('welcome');
    assert.equal(again.self.id, second.self.id);
    assert.deepEqual(again.edits, [placed.block]);
    resumed.send({ ...change, before: 4, id: 0 });
    assert.equal((await alice.next('block')).block.id, 0);
    resumed.send({ type: 'leave' });
    await alice.next('leave');
    const replacement = await connect(base);
    replacement.send({ type: 'join', code: room.code, nickname: 'Carol' });
    assert.deepEqual((await replacement.next('welcome')).edits, []);
});

test('the host serves public assets but not source internals and rejects cross-origin browsers', async t => {
    const base = await setup(t);
    for (const [path, status] of [['/', 200], ['/assets/terrain.js', 200], ['/multiplayer-server.js', 404], ['/package.json', 404]]) {
        assert.equal((await fetch('http://' + base + path)).status, status);
    }
    const foreign = new WebSocket('ws://' + base + '/room', { origin: 'https://elsewhere.example' });
    assert.match((await once(foreign, 'error'))[0].message, /403/);
});

test('joining a missing room reports a retryable state on the same connection', async t => {
    const base = await setup(t);
    const player = await connect(base);
    player.send({ type: 'join', code: 'ABC234', nickname: 'Alice' });
    assert.equal((await player.next('error')).code, 'room-not-found');
    player.send({ type: 'create', nickname: 'Alice' });
    assert.equal((await player.next('welcome')).self.nickname, 'Alice');
    await player.close();
});

test('host shutdown is shared by concurrent callers and disconnects active rooms', async t => {
    const host = createHost();
    t.after(() => host.close());
    host.server.listen(0, '127.0.0.1');
    await once(host.server, 'listening');
    const ws = new WebSocket('ws://127.0.0.1:' + host.server.address().port + '/room');
    await once(ws, 'open');
    const welcome = once(ws, 'message');
    ws.send(JSON.stringify({ type: 'create', nickname: 'Alice' }));
    assert.equal(JSON.parse((await welcome)[0]).type, 'welcome');
    const closed = once(ws, 'close');
    const shutdown = host.close();
    assert.equal(host.close(), shutdown);
    await Promise.all([shutdown, closed]);
    assert.equal(host.server.listening, false);
});

test('the static host advertises the supported methods on an unsupported request', async t => {
    const base = await setup(t);
    const response = await fetch('http://' + base + '/', { method: 'POST' });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
});

test('static responses identify their content and prevent MIME sniffing', async t => {
    const base = await setup(t);
    for (const [path, type] of [['/', 'text/html'], ['/assets/terrain.js', 'text/javascript']]) {
        const response = await fetch('http://' + base + path);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-type'), type + '; charset=utf-8');
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
        await response.body.cancel();
    }
});

test('asset HEAD preserves GET metadata without returning the file body', async t => {
    const base = await setup(t);
    const url = 'http://' + base + '/assets/terrain.js';
    const get = await fetch(url);
    const size = (await get.arrayBuffer()).byteLength;
    const head = await fetch(url, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-length'), String(size));
    assert.equal(head.headers.get('content-type'), get.headers.get('content-type'));
    assert.equal(await head.text(), '');
});
