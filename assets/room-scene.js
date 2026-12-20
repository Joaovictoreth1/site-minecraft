import { generateTerrain, CHUNK_SIZE } from './terrain.js';
import { WORLD_EDGE } from './room-protocol.js';

const keyOf = ({ x, y, z }) => [x, y, z].join(',');

function avatar(THREE, nickname, id) {
    const group = new THREE.Group();
    const shade = parseInt(id.slice(0, 6), 16) % 360;
    const body = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(shade / 360, 0.55, 0.47) });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd7a37c });
    const legs = new THREE.MeshStandardMaterial({ color: 0x263f58 });
    const parts = [
        [0.48, 0.48, 0.48, 0, 1.55, skin],
        [0.55, 0.65, 0.3, 0, 1.02, body],
        [0.19, 0.62, 0.24, -0.37, 1.02, body],
        [0.19, 0.62, 0.24, 0.37, 1.02, body],
        [0.23, 0.69, 0.26, -0.14, 0.35, legs],
        [0.23, 0.69, 0.26, 0.14, 0.35, legs],
    ];
    for (const [w, h, d, x, y, mat] of parts) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.set(x, y, 0);
        group.add(mesh);
    }
    const label = document.createElement('canvas');
    label.width = 384;
    label.height = 70;
    const ctx = label.getContext('2d');
    ctx.fillStyle = '#101415';
    ctx.fillRect(0, 0, label.width, label.height);
    ctx.font = 'bold 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'white';
    ctx.fillText(nickname, label.width / 2, label.height / 2, label.width - 20);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(label) }));
    sprite.position.y = 2.13;
    sprite.scale.set(2.3, 0.42, 1);
    group.add(sprite);
    return group;
}

function dispose(group) {
    group.parent?.remove(group);
    const materials = new Set();
    for (const part of group.children) {
        if (part.isMesh) part.geometry.dispose();
        materials.add(part.material);
    }
    for (const mat of materials) {
        mat.map?.dispose();
        mat.dispose();
    }
}

export function mountRoomScene(game, client, THREE) {
    const avatars = new Map();
    const applied = new Map();
    let nextPose = 0;

    function apply(block, reverted = false) {
        game.world.setG(block.x, block.y, block.z, block.id, true, reverted);
        if (reverted) applied.delete(keyOf(block));
        else applied.set(keyOf(block), block);
    }

    function snap() {
        const cache = new Map();
        for (const [key, { x, y, z }] of applied) {
            if (client.edits.has(key)) continue;
            const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
            const chunk = cx + ',' + cz;
            if (!cache.has(chunk)) cache.set(chunk, generateTerrain(cx, cz));
            const lx = x - cx * CHUNK_SIZE, lz = z - cz * CHUNK_SIZE;
            const index = lx + lz * CHUNK_SIZE + y * CHUNK_SIZE ** 2;
            game.world.setG(x, y, z, cache.get(chunk)[index], true, true);
        }
        applied.clear();
        for (const block of client.edits.values()) apply(block);
        const { x, y, z, yaw, pitch } = client.self.pose;
        game.player.pos.set(x, y, z);
        game.player.vel.set(0, 0, 0);
        game.player.yaw = yaw;
        game.player.pitch = pitch;
    }

    client.addEventListener('block', ({ detail }) => apply(detail.block, detail.reverted));
    client.addEventListener('snapshot', snap);
    snap();

    return {
        avatars,
        sendPose() {
            const { pos, yaw, pitch } = game.player;
            const wrapped = Math.atan2(Math.sin(yaw), Math.cos(yaw));
            return client.send({ type: 'pose', x: pos.x, y: pos.y, z: pos.z, yaw: wrapped, pitch });
        },
        update(now, dt) {
            const { pos } = game.player;
            pos.x = Math.max(-WORLD_EDGE, Math.min(WORLD_EDGE, pos.x));
            pos.z = Math.max(-WORLD_EDGE, Math.min(WORLD_EDGE, pos.z));
            if (now >= nextPose) {
                this.sendPose();
                nextPose = now + 100;
            }
            for (const [id, model] of avatars) {
                if (client.players.has(id)) continue;
                dispose(model);
                avatars.delete(id);
            }
            for (const [id, { pose, nickname }] of client.players) {
                const foot = pose.y - game.player.h;
                let model = avatars.get(id);
                if (!model) {
                    model = avatar(THREE, nickname, id);
                    model.position.set(pose.x, foot, pose.z);
                    model.rotation.y = pose.yaw;
                    game.scene.add(model);
                    avatars.set(id, model);
                }
                const step = Math.min(1, dt * 14);
                model.position.x += (pose.x - model.position.x) * step;
                model.position.y += (foot - model.position.y) * step;
                model.position.z += (pose.z - model.position.z) * step;
                const yaw = pose.yaw - model.rotation.y;
                model.rotation.y += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * step;
                model.children[0].rotation.x = pose.pitch;
            }
        },
    };
}
