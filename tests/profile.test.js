import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeSettings, readWorld, WORLD_KEY } from '../assets/profile.js';
import { bindAction, bindHold } from '../assets/input.js';

test('settings preserve silence, clamp values and keep the existing preset IDs', () => {
    assert.deepEqual(normalizeSettings({
        renderDistance: 7, fov: 50, sensitivity: 3, volume: 0, music: 0,
        shaders: 'off', invertY: true, showDebug: 'true',
    }, false), {
        renderDistance: 6, fov: 60, sensitivity: 2, volume: 0, music: 0,
        shaders: 'off', invertY: true, showDebug: false,
    });
    assert.equal(normalizeSettings({ shaders: 'other' }, true).shaders, 'fast');
    assert.equal(normalizeSettings(null, false).shaders, 'ultra');
});

test('settings fall back for nonfinite numbers and round discrete sliders', () => {
    const settings = normalizeSettings({ renderDistance: 3.7, fov: 'Infinity', volume: 'bad', sensitivity: 1.25 }, false);
    assert.equal(settings.renderDistance, 4);
    assert.equal(settings.fov, 78);
    assert.equal(settings.volume, 80);
    assert.equal(settings.sensitivity, 1.25);
});

test('world loading ignores obsolete and corrupt saves without deleting them', t => {
    const storage = new Map();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
        getItem: key => storage.get(key),
        removeItem: key => storage.delete(key),
    } });
    t.after(() => { delete globalThis.localStorage; });
    for (const [raw, expected] of [['{"v":1}', { v: 1 }], ['{"v":2}', null], ['{', null]]) {
        storage.set(WORLD_KEY, raw);
        assert.deepEqual(readWorld(), expected);
        assert.equal(storage.get(WORLD_KEY), raw);
    }
});

function dispatch(target, type, props) {
    const event = Object.assign(new Event(type, { cancelable: true }), props);
    target.dispatchEvent(event);
    return event;
}

test('held input does not release for a different finger and clears on cancellation', () => {
    const target = new EventTarget();
    const calls = [];
    bindHold(target, () => calls.push('start'), () => calls.push('stop'));
    dispatch(target, 'pointerdown', { pointerId: 2, button: 0 });
    dispatch(target, 'pointerdown', { pointerId: 3, button: 0 });
    dispatch(target, 'pointerup', { pointerId: 3 });
    assert.deepEqual(calls, ['start']);
    dispatch(target, 'pointercancel', { pointerId: 2 });
    dispatch(target, 'lostpointercapture', { pointerId: 2 });
    assert.deepEqual(calls, ['start', 'stop']);
});

test('instant input accepts pointerdown and keyboard clicks but not duplicate mouse clicks', () => {
    const target = new EventTarget();
    let calls = 0;
    bindAction(target, () => calls++);
    assert.equal(dispatch(target, 'pointerdown', { button: 0 }).defaultPrevented, true);
    dispatch(target, 'click', { detail: 1 });
    dispatch(target, 'pointerdown', { button: 2 });
    assert.equal(calls, 1);
    dispatch(target, 'click', { detail: 0 });
    assert.equal(calls, 2);
});
