import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, CHUNK_HEIGHT, CHUNK_SIZE, generateTerrain, STARTER_CHEST } from '../assets/terrain.js';

test('the tutorial fort keeps the starter chest and an open south entrance', () => {
    const terrain = generateTerrain(0, 0);
    const block = (x, y, z) => terrain[x + z * CHUNK_SIZE + y * CHUNK_SIZE ** 2];
    assert.equal(block(STARTER_CHEST.x, STARTER_CHEST.y, STARTER_CHEST.z), BLOCKS.CHEST);
    assert.equal(block(8, 23, 13), BLOCKS.AIR);
    assert.equal(block(6, 23, 13), BLOCKS.PLANKS);
});

test('terrain generation is repeatable and gives every chunk a bedrock floor', () => {
    const layerSize = CHUNK_SIZE ** 2;
    const terrain = generateTerrain(-2, -3);
    assert.equal(terrain.length, CHUNK_HEIGHT * layerSize);
    assert.deepEqual(generateTerrain(-2, -3), terrain);
    assert.ok(terrain.subarray(0, layerSize).every(id => id === BLOCKS.BEDROCK));
    assert.notDeepEqual(terrain, generateTerrain(0, 0));
});
