export const touchControlsQuery = '(pointer: coarse), (max-width: 820px)';

export function bindHold(button, start, stop) {
    let pointer;
    button.addEventListener('pointerdown', event => {
        if (event.button !== 0 || pointer !== undefined) return;
        event.preventDefault();
        pointer = event.pointerId;
        if (event.isTrusted) button.setPointerCapture(pointer);
        start();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(type, event => {
            if (event.pointerId !== pointer) return;
            pointer = undefined;
            stop();
        });
    }
}

export function bindAction(button, action) {
    button.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        event.preventDefault();
        action();
    });
    button.addEventListener('click', event => {
        if (event.detail === 0) action();
    });
}
