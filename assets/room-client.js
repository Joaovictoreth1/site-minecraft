const EDIT_TIMEOUT = 5000;
const keyOf = ({ x, y, z }) => [x, y, z].join(',');

export class RoomClient extends EventTarget {
    constructor() {
        super();
        this.players = new Map();
        this.edits = new Map();
        this.pending = new Map();
        this.sequence = 0;
        this.retry = 0;
    }

    emit(type, detail) {
        this.dispatchEvent(new CustomEvent(type, { detail }));
    }

    enter(event) {
        this.close();
        this.retry = 0;
        this.connect(event);
    }

    connect(intent) {
        const url = new URL('/room', location.href);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(url);
        this.ws = ws;
        const timeout = setTimeout(() => ws.close(), 7000);
        ws.addEventListener('open', () => ws.send(JSON.stringify(intent)));
        ws.addEventListener('message', event => {
            if (ws !== this.ws) return;
            const message = JSON.parse(event.data);
            if (message.type === 'welcome' || (message.type === 'error' && !this.ready)) clearTimeout(timeout);
            this.receive(message);
        });
        ws.addEventListener('close', () => {
            clearTimeout(timeout);
            if (ws !== this.ws) return;
            this.ready = false;
            this.clearPending();
            if (this.token && this.retry < 7) {
                this.emit('status', 'Reconectando à sala…');
                this.timer = setTimeout(() => this.connect({
                    type: 'resume', code: this.code, token: this.token,
                }), Math.min(10_000, 500 * 2 ** this.retry++));
            } else this.emit('status', 'Não foi possível conectar. Use npm start para hospedar ou volte ao modo solo.');
        });
    }

    receive(message) {
        switch (message.type) {
            case 'welcome': {
                this.ready = true;
                this.retry = 0;
                this.token = message.token;
                this.code = message.code;
                this.self = message.self;
                this.players = new Map(message.players.map(player => [player.id, player]));
                this.edits = new Map(message.edits.map(block => [keyOf(block), block]));
                this.emit('snapshot', message);
                this.emit('status', 'Conectado · Sala ' + this.code);
                break;
            }
            case 'join':
                this.players.set(message.player.id, message.player);
                this.emit('presence', message.player.nickname + ' entrou.');
                break;
            case 'leave':
                this.players.delete(message.id);
                this.emit('presence', message.nickname + ' saiu.');
                break;
            case 'pose': {
                const player = this.players.get(message.id);
                if (player) player.pose = message.pose;
                break;
            }
            case 'block':
                if (message.reverted) this.edits.delete(keyOf(message.block));
                else this.edits.set(keyOf(message.block), message.block);
                this.emit('block', message);
                if (message.by === this.self?.id) this.settle(message.request, true);
                break;
            case 'chat':
                this.emit('presence', message.nickname + ': ' + message.text);
                break;
            case 'error':
                if (message.request) this.settle(message.request, false);
                this.emit('status', message.message);
                if (!this.ready && (!this.token || message.code === 'room-not-found')) this.close();
                else if (!this.ready) this.ws.close();
                break;
        }
    }

    send(message) {
        if (!this.ready || this.ws?.readyState !== WebSocket.OPEN || this.ws.bufferedAmount > 16_384) return false;
        this.ws.send(JSON.stringify(message));
        return true;
    }

    edit(block, accepted) {
        const request = ++this.sequence;
        if (!this.send({ type: 'block', ...block, request })) return false;
        this.pending.set(request, { accepted, timeout: setTimeout(() => this.settle(request, false), EDIT_TIMEOUT) });
        return true;
    }

    settle(request, accepted) {
        const pending = this.pending.get(request);
        if (!pending) return;
        clearTimeout(pending.timeout);
        this.pending.delete(request);
        if (accepted) pending.accepted();
    }

    clearPending() {
        for (const request of this.pending.keys()) this.settle(request, false);
    }

    close() {
        clearTimeout(this.timer);
        this.send({ type: 'leave' });
        const ws = this.ws;
        this.ws = null;
        this.ready = false;
        this.token = null;
        this.clearPending();
        ws?.close();
    }
}
