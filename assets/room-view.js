import { RoomClient } from './room-client.js';

export function mountRooms(startGame) {
    const byId = id => document.getElementById(id);
    const lobby = byId('room-lobby');
    const roomButton = byId('btn-friends');
    const chat = byId('room-chat');
    const chatButton = byId('btn-room-chat');
    const form = byId('room-form');
    const client = new RoomClient();
    const gameUrl = new URL(location.href);
    const roomMode = gameUrl.searchParams.has('amigos');
    gameUrl.searchParams.delete('amigos');
    let entering = false;

    function status(text) {
        for (const id of ['room-status', 'room-hud-status', 'room-chat-status']) byId(id).textContent = text;
    }

    roomButton.addEventListener('click', () => {
        if (window.App) {
            const next = new URL(gameUrl);
            next.searchParams.set('amigos', '1');
            location.assign(next);
        } else lobby.showModal();
    });
    byId('room-close').addEventListener('click', () => lobby.close());
    lobby.addEventListener('close', () => {
        if (!entering) client.close();
        roomButton.focus();
    });
    form.addEventListener('submit', event => {
        event.preventDefault();
        const nickname = form.elements.nickname.value.trim();
        const code = form.elements.code.value.trim().toUpperCase();
        const type = event.submitter.value;
        if (!nickname || (type === 'join' && !/^[A-HJ-NP-Z2-9]{6}$/.test(code))) {
            status('Informe um apelido e, para entrar, o código de seis caracteres.');
            return;
        }
        status('Conectando…');
        client.enter({ type, nickname, code });
    });
    client.addEventListener('status', event => {
        status(client.code && entering && !event.detail.includes(client.code)
            ? 'Sala ' + client.code + ' · ' + event.detail : event.detail);
    });
    client.addEventListener('snapshot', async () => {
        if (entering) return;
        entering = true;
        lobby.close();
        byId('room-hud-status').hidden = false;
        chatButton.hidden = false;
        byId('btn-save-world').hidden = true;
        if (await startGame(client)) return;
        client.close();
        byId('room-hud-status').hidden = true;
        chatButton.hidden = true;
        byId('btn-save-world').hidden = false;
        entering = false;
    });

    function append(text) {
        const item = document.createElement('li');
        item.textContent = text;
        const log = byId('room-chat-log');
        log.append(item);
        if (log.children.length > 50) log.firstElementChild.remove();
        log.scrollTop = log.scrollHeight;
    }
    client.addEventListener('presence', event => append(event.detail));
    chatButton.addEventListener('click', () => chat.showModal());
    byId('room-chat-close').addEventListener('click', () => chat.close());
    chat.addEventListener('close', () => chatButton.focus());
    byId('room-chat-form').addEventListener('submit', event => {
        event.preventDefault();
        const field = event.currentTarget.elements.message;
        const text = field.value.trim();
        if (!text) return;
        if (client.send({ type: 'chat', text })) field.value = '';
        else status('Chat indisponível enquanto estiver desconectado.');
    });
    addEventListener('pagehide', () => client.close());
    document.addEventListener('behemoth:leave-room', () => {
        client.close();
        location.assign(gameUrl);
    });
    if (roomMode) {
        history.replaceState(history.state, '', gameUrl);
        lobby.showModal();
    }
}
