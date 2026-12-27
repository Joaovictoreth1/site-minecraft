import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, CHUNK_HEIGHT, CHUNK_SIZE, generateTerrain } from '../assets/terrain.js';

test('terrain generation is repeatable and gives every chunk a bedrock floor', () => {
    const layerSize = CHUNK_SIZE ** 2;
    const terrain = generateTerrain(-2, -3);
    assert.equal(terrain.length, CHUNK_HEIGHT * layerSize);
    assert.deepEqual(generateTerrain(-2, -3), terrain);
    assert.ok(terrain.subarray(0, layerSize).every(id => id === BLOCKS.BEDROCK));
    assert.notDeepEqual(terrain, generateTerrain(0, 0));
});
