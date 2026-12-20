import './three.min.js'
import { XboxAchv } from './achievements.js'
import { readWorld, saveSettings, WORLD_KEY } from './profile.js'
import { bindHold, bindAction, touchControlsQuery } from './input.js'

const THREE = globalThis.THREE;

const updateLoading = (pct, text) => {
    let b = document.getElementById('loader-fill'), l = document.getElementById('loader-text');
    if (b) b.style.width = pct + '%';
    if (l) l.innerText = text;
};

let toastTimer = 0;
let toastFadeTimer = 0;
const showToast = msg => {
    const container = document.getElementById('toast-container');
    if(!container) return;
    clearTimeout(toastTimer);
    clearTimeout(toastFadeTimer);
    container.textContent = msg;
    container.classList.remove('fade');
    container.classList.add('show');
    toastTimer = setTimeout(() => {
        container.classList.add('fade');
        toastFadeTimer = setTimeout(() => {
            container.classList.remove('show', 'fade');
            container.textContent = '';
        }, 500);
    }, 2500);
};

function drawPixelIcon(pattern, fill, halfFill = null) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 9;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    for(let y = 0; y < 9; y++) {
        for(let x = 0; x < 9; x++) {
            if(pattern[y][x] !== '#') continue;
            const outline = [
                [x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]
            ].some(([nx, ny]) => nx < 0 || nx >= 9 || ny < 0 || ny >= 9 || pattern[ny][nx] !== '#');
            ctx.fillStyle = outline ? '#111111' : (halfFill && x >= 4 ? halfFill : fill);
            ctx.fillRect(x, y, 1, 1);
        }
    }
    return canvas.toDataURL();
}

const PIXEL_STATUS_ICONS = (() => {
    const heart = ['  ## ##  ', ' ########', '#########', '#########', ' ####### ', '  #####  ', '   ###   ', '    #    ', '         '];
    const drumstick = ['    ###  ', '  #######', ' ########', '#########', ' ####### ', '  #####  ', '   ###   ', '   ##    ', '  ##     '];
    return {
        heart: {
            full: drawPixelIcon(heart, '#e8323e'),
            half: drawPixelIcon(heart, '#e8323e', '#4a2025'),
            empty: drawPixelIcon(heart, '#4a2025')
        },
        hunger: {
            full: drawPixelIcon(drumstick, '#d98b3a'),
            half: drawPixelIcon(drumstick, '#d98b3a', '#5c4734'),
            empty: drawPixelIcon(drumstick, '#5c4734')
        }
    };
})();

class TutorialManager {
    constructor() {
        this.step = 1;
        this.steps = [
            "",
            "Olhe para o <b>baú inicial</b> no forte. Pegue os suprimentos com o <b>botão direito</b> do mouse ou com <b>Usar</b> na tela.",
            "Boa! Saia do forte e segure o <b>botão esquerdo</b> ou <b>Atacar</b> enquanto aponta para um tronco.",
            "Madeira coletada! Abra o inventário com <b>[E]</b> ou <b>Fabricação</b> e fabrique <b>tábuas de carvalho</b>.",
            "No menu de fabricação, faça uma <b>bancada de trabalho</b> para desbloquear seu acampamento!",
            "Na aba de ferramentas, fabrique uma <b>picareta</b>, um <b>machado</b> ou uma <b>espada</b>.",
            "Tutorial concluído! Explore os <b>quatro biomas</b> e sobreviva aos <b>zumbis e creepers</b>!"
        ];
    }
    completeStep(targetStep) {
        if (this.step === targetStep && this.step < 6) {
            this.step++;
            this.renderUI();
        }
    }
    renderUI() {
        let badge = document.getElementById('tut-step-badge');
        let text = document.getElementById('tut-text');
        let bar = document.getElementById('tut-progress-bar');
        if (badge) badge.innerText = this.step === 6 ? "Completo!" : `Passo ${this.step}/5`;
        if (text) text.innerHTML = this.steps[this.step];
        if (bar) bar.style.width = `${Math.min(100, this.step * 20)}%`;
    }
}

const MUSIC_PIECES = [
    { name: 'Luz de Trigo', mode: 'day', key: 'C', root: 60, scale: [0,2,4,5,7,9,11], tempo: 66, progression: [[0,4,7,11,14],[5,9,12,16,19],[2,5,9,14,16],[7,11,14,17,21]], duration: 108, gapMin: 48, gapMax: 86 },
    { name: 'Folhas ao Vento', mode: 'day', key: 'G', root: 67, scale: [0,2,4,5,7,9,11], tempo: 72, progression: [[0,4,7,11,14],[7,11,14,19,21],[9,12,16,21,24],[5,9,12,16,19]], duration: 142, gapMin: 52, gapMax: 104 },
    { name: 'Lanternas Azuis', mode: 'night', key: 'A', root: 57, scale: [0,2,3,5,7,8,10], tempo: 56, progression: [[0,3,7,12,14],[8,12,15,19,22],[5,8,12,17,19],[7,10,14,19,21]], duration: 126, gapMin: 70, gapMax: 118 },
    { name: 'Fundo da Floresta', mode: 'night', key: 'D', root: 62, scale: [0,2,3,5,7,8,10], tempo: 52, progression: [[0,3,7,12,14],[5,8,12,17,19],[10,14,17,22,24],[7,10,14,19,21]], duration: 164, gapMin: 62, gapMax: 112 },
    { name: 'Casa de Pedra', mode: 'menu', key: 'F', root: 65, scale: [0,2,4,5,7,9,11], tempo: 62, progression: [[0,4,7,11,14],[5,9,12,16,19],[2,5,9,14,16],[7,11,14,17,21]], duration: 118, gapMin: 54, gapMax: 96 }
];

const seededMusicValue = (seed, index) => {
    const value = Math.sin((seed * 0.0031 + index * 127.1) * 12.9898) * 43758.5453;
    return value - Math.floor(value);
};
const midiFrequency = midi => 440 * Math.pow(2, (midi - 69) / 12);

class AudioManager {
    constructor() {
        this.AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = null;
        this.noiseBuffer = null;
        this.masterGain = null;
        this.musicGain = null;
        this.ambienceGain = null;
        this.sfxGain = null;
        this.fxFilter = null;
        this.musicConvolver = null;
        this.musicReverbGain = null;
        this.musicDryGain = null;
        this.masterVolume = 0.8;
        this.musicVolume = 0.6;
        this.musicPieces = MUSIC_PIECES;
        this.desiredMusicMode = 'menu';
        this.musicStartDelay = 0.5;
        this.musicModeInitialized = false;
        this.userActivated = false;
        this.schedulerId = null;
        this.activeTrack = null;
        this.nextSongAt = Infinity;
        this.scheduledNotes = 0;
        this.pianoHammerBuffers = new WeakMap();
        this.paramTargets = new WeakMap();
        this.lastUnderwater = false;
        this.birdTimer = 2;
        this.cricketTimer = 3;
        this.caveTimer = 150;
    }

    initialize() {
        if(this.ctx || !this.AudioCtx) return;
        this.ctx = new this.AudioCtx();
        this.noiseBuffer = this.createNoiseBuffer(this.ctx, 1.5);
        this.masterGain = this.ctx.createGain();
        this.musicGain = this.ctx.createGain();
        this.ambienceGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();
        this.fxFilter = this.ctx.createBiquadFilter();
        this.musicConvolver = this.ctx.createConvolver();
        this.musicReverbGain = this.ctx.createGain();
        this.musicDryGain = this.ctx.createGain();
        this.masterGain.gain.value = this.masterVolume;
        this.masterGain.connect(this.ctx.destination);
        this.fxFilter.type = 'lowpass';
        this.fxFilter.frequency.value = 20000;
        this.fxFilter.Q.value = 0.2;
        this.fxFilter.connect(this.masterGain);
        this.musicGain.gain.value = this.musicVolume;
        this.musicDryGain.gain.value = 0.84;
        this.musicReverbGain.gain.value = 0.45;
        this.musicConvolver.buffer = this.createImpulseResponse(this.ctx);
        this.musicGain.connect(this.musicDryGain);
        this.musicDryGain.connect(this.fxFilter);
        this.musicGain.connect(this.musicConvolver);
        this.musicConvolver.connect(this.musicReverbGain);
        this.musicReverbGain.connect(this.fxFilter);
        this.ambienceGain.gain.value = 0.42;
        this.sfxGain.gain.value = 1;
        this.ambienceGain.connect(this.fxFilter);
        this.sfxGain.connect(this.fxFilter);
        this.createAmbientLoops();
    }

    setVolume(value) {
        this.masterVolume = value;
        if(this.masterGain) this.masterGain.gain.setTargetAtTime(value, this.ctx.currentTime, 0.03);
    }

    setMusicVolume(value) {
        this.musicVolume = value;
        if(this.musicGain) this.musicGain.gain.setTargetAtTime(value, this.ctx.currentTime, 0.08);
    }

    setUnderwater(underwater) {
        if(this.fxFilter) {
            this.fxFilter.frequency.setTargetAtTime(underwater ? 700 : 20000, this.ctx.currentTime, 0.35);
        }
    }

    createNoiseBuffer(ctx = this.ctx, duration = 1.5) {
        if(!ctx) return null;
        const sampleRate = ctx.sampleRate;
        const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(sampleRate * duration)), sampleRate);
        const data = buffer.getChannelData(0);
        for(let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        return buffer;
    }

    createImpulseResponse(ctx) {
        const length = Math.floor(ctx.sampleRate * 3);
        const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
        for(let channel = 0; channel < 2; channel++) {
            const samples = impulse.getChannelData(channel);
            for(let i = 0; i < length; i++) {
                const fade = Math.pow(1 - i / length, 3.2);
                samples[i] = (Math.random() * 2 - 1) * fade * 0.55;
            }
        }
        return impulse;
    }

    createAmbientLoops() {
        const ctx = this.ctx;
        const windSource = ctx.createBufferSource();
        windSource.buffer = this.createNoiseBuffer(ctx, 3);
        windSource.loop = true;
        this.windFilter = ctx.createBiquadFilter();
        this.windFilter.type = 'lowpass';
        this.windFilter.frequency.value = 480;
        this.windGain = ctx.createGain();
        this.windGain.gain.value = 0;
        windSource.connect(this.windFilter);
        this.windFilter.connect(this.windGain);
        this.windGain.connect(this.ambienceGain);
        this.windLfo = ctx.createOscillator();
        this.windLfo.frequency.value = 0.075;
        this.windLfoGain = ctx.createGain();
        this.windLfoGain.gain.value = 0.012;
        this.windLfo.connect(this.windLfoGain);
        this.windLfoGain.connect(this.windGain.gain);
        windSource.start();
        this.windLfo.start();

        const underwaterSource = ctx.createBufferSource();
        underwaterSource.buffer = this.createNoiseBuffer(ctx, 3);
        underwaterSource.loop = true;
        this.underwaterFilter = ctx.createBiquadFilter();
        this.underwaterFilter.type = 'lowpass';
        this.underwaterFilter.frequency.value = 190;
        this.underwaterGain = ctx.createGain();
        this.underwaterGain.gain.value = 0;
        underwaterSource.connect(this.underwaterFilter);
        this.underwaterFilter.connect(this.underwaterGain);
        this.underwaterGain.connect(this.ambienceGain);
        underwaterSource.start();

        const waterSource = ctx.createBufferSource();
        waterSource.buffer = this.createNoiseBuffer(ctx, 3);
        waterSource.loop = true;
        this.waterFilter = ctx.createBiquadFilter();
        this.waterFilter.type = 'lowpass';
        this.waterFilter.frequency.value = 1200;
        this.waterGain = ctx.createGain();
        this.waterGain.gain.value = 0;
        waterSource.connect(this.waterFilter);
        this.waterFilter.connect(this.waterGain);
        this.waterGain.connect(this.ambienceGain);
        waterSource.start();

        const rainSource = ctx.createBufferSource();
        rainSource.buffer = this.createNoiseBuffer(ctx, 3);
        rainSource.loop = true;
        this.rainBandpass = ctx.createBiquadFilter();
        this.rainBandpass.type = 'bandpass';
        this.rainBandpass.frequency.value = 1200;
        this.rainBandpass.Q.value = 0.7;
        this.rainHighpass = ctx.createBiquadFilter();
        this.rainHighpass.type = 'highpass';
        this.rainHighpass.frequency.value = 450;
        this.rainGain = ctx.createGain();
        this.rainGain.gain.value = 0;
        rainSource.connect(this.rainBandpass);
        this.rainBandpass.connect(this.rainHighpass);
        this.rainHighpass.connect(this.rainGain);
        this.rainGain.connect(this.ambienceGain);
        rainSource.start();
    }

    resume() {
        if(!this.ctx || this.ctx.state !== 'suspended') return Promise.resolve();
        return this.ctx.resume().catch(() => {});
    }

    activate() {
        this.initialize();
        if(!this.ctx) return;
        if(this.userActivated) {
            this.resume();
            return;
        }
        this.userActivated = true;
        this.resume().then(() => {
            if(!this.schedulerId) this.schedulerId = setInterval(() => this.scheduleMusic(), 200);
            if(!this.musicModeInitialized) {
                this.nextSongAt = this.ctx.currentTime + this.musicStartDelay;
                this.musicModeInitialized = true;
            }
            this.scheduleMusic();
        });
    }

    setMusicMode(mode, delay = 5) {
        if(!['menu', 'day', 'night'].includes(mode) || mode === this.desiredMusicMode) return;
        this.desiredMusicMode = mode;
        this.musicStartDelay = delay;
        if(!this.ctx || !this.userActivated) {
            this.musicModeInitialized = false;
            return;
        }
        const now = this.ctx.currentTime;
        if(this.activeTrack) this.fadeTrack(this.activeTrack, now);
        this.activeTrack = null;
        this.nextSongAt = now + delay;
        this.musicModeInitialized = true;
    }

    fadeTrack(track, now) {
        track.bus.gain.cancelScheduledValues(now);
        track.bus.gain.setValueAtTime(track.bus.gain.value, now);
        track.bus.gain.linearRampToValueAtTime(0, now + 0.55);
        setTimeout(() => track.bus.disconnect(), 6000);
    }

    startTrack(startTime, mode) {
        const choices = MUSIC_PIECES.filter(piece => piece.mode === mode);
        const piece = choices[Math.floor(Math.random() * choices.length)];
        const seed = Math.floor(Math.random() * 0x7fffffff);
        const bus = this.ctx.createGain();
        bus.gain.setValueAtTime(0, startTime);
        bus.gain.linearRampToValueAtTime(1, startTime + 1.8);
        bus.connect(this.musicGain);
        const beatSeconds = 60 / piece.tempo;
        const duration = piece.duration;
        const track = {
            ctx: this.ctx,
            piece,
            seed,
            bus,
            startTime,
            duration,
            endTime: startTime + duration,
            beatSeconds,
            beatCount: Math.floor(duration / beatSeconds),
            nextBeat: 0,
            scheduledNotes: 0
        };
        const gap = piece.gapMin + seededMusicValue(seed, 9000) * (piece.gapMax - piece.gapMin);
        this.nextSongAt = track.endTime + gap;
        setTimeout(() => bus.disconnect(), (duration + 8) * 1000);
        return track;
    }

    scheduleMusic() {
        if(!this.ctx || this.ctx.state !== 'running' || !this.userActivated) return;
        const now = this.ctx.currentTime;
        const horizon = now + 1.2;
        if(this.activeTrack && now >= this.activeTrack.endTime) this.activeTrack = null;
        if(!this.activeTrack && this.musicModeInitialized && this.nextSongAt <= horizon) {
            this.activeTrack = this.startTrack(Math.max(now + 0.05, this.nextSongAt), this.desiredMusicMode);
        }
        const track = this.activeTrack;
        if(!track) return;
        while(track.nextBeat < track.beatCount) {
            const at = track.startTime + track.nextBeat * track.beatSeconds;
            if(at > horizon) break;
            this.scheduleMusicBeat(track, track.nextBeat);
            track.nextBeat++;
        }
    }

    scheduleMusicBeat(track, beatIndex) {
        const { ctx, piece, startTime, beatSeconds, seed, bus } = track;
        const at = startTime + beatIndex * beatSeconds;
        const chord = piece.progression[Math.floor(beatIndex / 4) % piece.progression.length];
        const scheduledBefore = this.scheduledNotes;
        if(beatIndex % 4 === 0) {
            const trackEnd = track.endTime ?? startTime + track.duration;
            const padDuration = Math.min(beatSeconds * 4, trackEnd - at);
            if(padDuration > 0.1) {
                this.schedulePad(ctx, bus, midiFrequency(piece.root + chord[0] - 12), at, padDuration);
            }
        }
        const arpeggioRoll = seededMusicValue(seed, beatIndex + 301);
        const chordPattern = [0, 2, 1, 3];
        if(arpeggioRoll < 0.55) {
            const patternIndex = Math.floor(seededMusicValue(seed, beatIndex + 401) * chordPattern.length);
            const pitch = piece.root + chord[chordPattern[patternIndex]];
            const duration = 2.6 + seededMusicValue(seed, beatIndex + 101) * 1.3;
            this.schedulePiano(ctx, bus, midiFrequency(pitch), at, duration, 0.17);
            if(seededMusicValue(seed, beatIndex + 501) < 0.14) {
                const dyadIndex = (patternIndex + 2) % chordPattern.length;
                const dyadPitch = piece.root + chord[chordPattern[dyadIndex]];
                this.schedulePiano(ctx, bus, midiFrequency(dyadPitch), at, duration * 0.92, 0.085);
            }
        }
        const melodyRoll = seededMusicValue(seed, beatIndex + 601);
        if(beatIndex % 20 === 13 || melodyRoll > 0.985) {
            const scaleIndex = Math.floor(seededMusicValue(seed, beatIndex + 701) * piece.scale.length);
            const pitch = piece.root + 12 + piece.scale[scaleIndex];
            this.schedulePiano(ctx, bus, midiFrequency(pitch), at + beatSeconds * 0.22, 3.0 + seededMusicValue(seed, beatIndex + 1201) * 0.8, 0.095);
        }
        track.scheduledNotes = (track.scheduledNotes || 0) + this.scheduledNotes - scheduledBefore;
    }

    setParamTarget(param, target, timeConstant = 0.4) {
        if(!this.ctx || !param) return;
        const previous = this.paramTargets.get(param);
        if(previous !== undefined && Math.abs(previous - target) < 0.001) return;
        this.paramTargets.set(param, target);
        param.setTargetAtTime(target, this.ctx.currentTime, timeConstant);
    }

    updateAmbience(state, dt) {
        if(!this.ctx) return;
        const playing = Boolean(state.playing && this.userActivated);
        const underwater = Boolean(playing && state.underwater);
        if(underwater !== this.lastUnderwater) {
            this.fxFilter.frequency.setTargetAtTime(underwater ? 700 : 20000, this.ctx.currentTime, 0.35);
            this.lastUnderwater = underwater;
        }
        const altitude = Math.max(0, Math.min(1, (state.playerY - 30) / 90));
        this.setParamTarget(this.windGain.gain, playing && state.skyExposed ? 0.012 + altitude * 0.045 : 0);
        this.setParamTarget(this.underwaterGain.gain, underwater ? 0.075 : 0);
        this.setParamTarget(this.waterGain.gain, playing && !underwater && state.nearWater ? 0.025 : 0);
        const raining = Boolean(playing && state.raining);
        this.setParamTarget(this.rainGain.gain, raining ? (state.skyExposed ? 0.055 : 0.012) : 0);
        this.rainBandpass.frequency.setTargetAtTime(state.skyExposed ? 1200 : 680, this.ctx.currentTime, 0.5);
        this.rainHighpass.frequency.setTargetAtTime(state.skyExposed ? 450 : 260, this.ctx.currentTime, 0.5);
        if(!playing) return;

        if(state.skyExposed && state.daylight > 0.5) {
            this.birdTimer -= dt;
            if(this.birdTimer <= 0) {
                this.playBirdChirps();
                this.birdTimer = 3 + Math.random() * 7;
            }
        }
        if(state.skyExposed && state.isNight) {
            this.cricketTimer -= dt;
            if(this.cricketTimer <= 0) {
                this.playCricketTrain();
                this.cricketTimer = 2.5 + Math.random() * 5.5;
            }
        }
        if(!state.skyExposed && state.playerY < 30) {
            this.caveTimer -= dt;
            if(this.caveTimer <= 0) {
                this.playCaveTone();
                this.caveTimer = 90 + Math.random() * 150;
            }
        }
    }

    playBirdChirps() {
        const ctx = this.ctx, base = ctx.currentTime;
        const count = 2 + Math.floor(Math.random() * 3);
        for(let i = 0; i < count; i++) {
            const start = base + i * (0.16 + Math.random() * 0.08);
            const duration = 0.11 + Math.random() * 0.08;
            const oscillator = ctx.createOscillator();
            const gain = ctx.createGain();
            const from = 2100 + Math.random() * 900;
            oscillator.type = 'sine';
            oscillator.frequency.setValueAtTime(from, start);
            oscillator.frequency.exponentialRampToValueAtTime(from * (1.18 + Math.random() * 0.45), start + duration);
            gain.gain.setValueAtTime(0.0001, start);
            gain.gain.linearRampToValueAtTime(0.008, start + 0.012);
            gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
            oscillator.connect(gain);
            gain.connect(this.ambienceGain);
            oscillator.start(start);
            oscillator.stop(start + duration + 0.02);
        }
    }

    playCricketTrain() {
        const ctx = this.ctx, start = ctx.currentTime;
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = 4450 + Math.random() * 220;
        gain.gain.setValueAtTime(0.0001, start);
        for(let pulse = 0; pulse < 10; pulse++) {
            const at = start + pulse * 0.15;
            gain.gain.setValueAtTime(0.0001, at);
            gain.gain.linearRampToValueAtTime(0.0028, at + 0.018);
            gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.085);
        }
        oscillator.connect(gain);
        gain.connect(this.ambienceGain);
        oscillator.start(start);
        oscillator.stop(start + 1.55);
    }

    playCaveTone() {
        const ctx = this.ctx, start = ctx.currentTime;
        const envelope = ctx.createGain();
        envelope.gain.setValueAtTime(0.0001, start);
        envelope.gain.linearRampToValueAtTime(0.018, start + 2);
        envelope.gain.setValueAtTime(0.018, start + 3.5);
        envelope.gain.exponentialRampToValueAtTime(0.0001, start + 7);
        envelope.connect(this.ambienceGain);
        envelope.connect(this.musicConvolver);
        for(const frequency of [48, 51.5]) {
            const oscillator = ctx.createOscillator();
            oscillator.type = 'sine';
            oscillator.frequency.value = frequency;
            oscillator.connect(envelope);
            oscillator.start(start);
            oscillator.stop(start + 7.05);
        }
    }

    playThunder() {
        if(!this.ctx || !this.userActivated) return;
        const ctx = this.ctx, start = ctx.currentTime;
        const source = ctx.createBufferSource();
        source.buffer = this.createNoiseBuffer(ctx, 3.2);
        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 520;
        const crackGain = ctx.createGain();
        crackGain.gain.setValueAtTime(0.0001, start);
        crackGain.gain.linearRampToValueAtTime(0.22, start + 0.035);
        crackGain.gain.exponentialRampToValueAtTime(0.0001, start + 3);
        source.connect(lowpass);
        lowpass.connect(crackGain);
        crackGain.connect(this.ambienceGain);
        crackGain.connect(this.musicConvolver);
        source.start(start);
        source.stop(start + 3.05);

        const rumble = ctx.createOscillator();
        const rumbleGain = ctx.createGain();
        rumble.type = 'sine';
        rumble.frequency.setValueAtTime(48, start);
        rumble.frequency.exponentialRampToValueAtTime(32, start + 2.5);
        rumbleGain.gain.setValueAtTime(0.0001, start);
        rumbleGain.gain.linearRampToValueAtTime(0.055, start + 0.35);
        rumbleGain.gain.exponentialRampToValueAtTime(0.0001, start + 4);
        rumble.connect(rumbleGain);
        rumbleGain.connect(this.ambienceGain);
        rumbleGain.connect(this.musicConvolver);
        rumble.start(start);
        rumble.stop(start + 4.05);
    }

    schedulePiano(ctx, destination, frequency, start, duration, velocity) {
        const humanizedStart = Math.max(ctx.currentTime, start + (Math.random() * 0.05 - 0.025));
        const humanizedVelocity = velocity * (0.8 + Math.random() * 0.4);
        const attack = 0.004 + Math.random() * 0.002;
        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.Q.value = 0.55;
        lowpass.frequency.setValueAtTime(Math.min(9000, frequency * 8), humanizedStart);
        lowpass.frequency.exponentialRampToValueAtTime(Math.max(80, Math.min(9000, frequency * 2.5)), humanizedStart + 1);
        lowpass.connect(destination);
        const pitchDecay = Math.max(0.58, Math.min(1.42, Math.sqrt(261.63 / frequency)));
        for(let partial = 1; partial <= 6; partial++) {
            const envelope = ctx.createGain();
            const amplitude = Math.pow(partial, -1.4);
            const tau = 2.8 * pitchDecay / Math.pow(partial, 0.7);
            const partialDuration = Math.min(duration, Math.max(attack + 0.08, tau * 4));
            envelope.gain.setValueAtTime(0.0001, humanizedStart);
            envelope.gain.linearRampToValueAtTime(humanizedVelocity * amplitude, humanizedStart + attack);
            envelope.gain.exponentialRampToValueAtTime(0.0001, humanizedStart + partialDuration);
            envelope.connect(lowpass);
            const oscillator = ctx.createOscillator();
            oscillator.type = 'sine';
            oscillator.frequency.setValueAtTime(
                partial * frequency * Math.sqrt(1 + 0.0004 * partial * partial),
                humanizedStart
            );
            oscillator.connect(envelope);
            oscillator.start(humanizedStart);
            oscillator.stop(humanizedStart + partialDuration + 0.03);
        }
        let hammerBuffer = this.pianoHammerBuffers.get(ctx);
        if(!hammerBuffer) {
            hammerBuffer = this.createNoiseBuffer(ctx, 0.015);
            this.pianoHammerBuffers.set(ctx, hammerBuffer);
        }
        const hammer = ctx.createBufferSource();
        hammer.buffer = hammerBuffer;
        const hammerFilter = ctx.createBiquadFilter();
        hammerFilter.type = 'bandpass';
        hammerFilter.frequency.value = 2450;
        hammerFilter.Q.value = 0.8;
        const hammerEnvelope = ctx.createGain();
        hammerEnvelope.gain.setValueAtTime(0.0001, humanizedStart);
        hammerEnvelope.gain.linearRampToValueAtTime(humanizedVelocity * 0.06, humanizedStart + 0.002);
        hammerEnvelope.gain.exponentialRampToValueAtTime(0.0001, humanizedStart + 0.014);
        hammer.connect(hammerFilter);
        hammerFilter.connect(hammerEnvelope);
        hammerEnvelope.connect(destination);
        hammer.start(humanizedStart);
        hammer.stop(humanizedStart + 0.015);
        this.scheduledNotes++;
    }

    schedulePad(ctx, destination, frequency, start, duration) {
        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 500;
        const envelope = ctx.createGain();
        const level = 0.0035;
        const attack = Math.min(2, duration * 0.48);
        const releaseStart = Math.max(start + attack, start + duration - 2);
        envelope.gain.setValueAtTime(0.0001, start);
        envelope.gain.linearRampToValueAtTime(level, start + attack);
        envelope.gain.setValueAtTime(level, releaseStart);
        envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        lowpass.connect(envelope);
        envelope.connect(destination);
        for(const [type, ratio, gain] of [['sine', 1, 0.88], ['triangle', 2, 0.12]]) {
            const oscillator = ctx.createOscillator();
            const partialGain = ctx.createGain();
            oscillator.type = type;
            oscillator.frequency.setValueAtTime(frequency * ratio, start);
            partialGain.gain.value = gain;
            oscillator.connect(partialGain);
            partialGain.connect(lowpass);
            oscillator.start(start);
            oscillator.stop(start + duration + 0.03);
        }
    }

    renderMusicToOffline(ctx, destination, mode = 'day', duration = 40, seed = 42017) {
        const piece = MUSIC_PIECES.find(item => item.mode === mode);
        if(!piece || !ctx || !destination) throw new Error('Peça ou destino de áudio inválido.');
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 20000;
        const convolver = ctx.createConvolver();
        convolver.buffer = this.createImpulseResponse(ctx);
        const wet = ctx.createGain();
        wet.gain.value = 0.45;
        const bus = ctx.createGain();
        bus.gain.value = 0.62;
        bus.connect(filter);
        bus.connect(convolver);
        convolver.connect(wet);
        wet.connect(filter);
        filter.connect(destination);
        const track = {
            ctx,
            piece,
            seed,
            bus,
            startTime: 0,
            duration,
            beatSeconds: 60 / piece.tempo,
            beatCount: Math.ceil(duration / (60 / piece.tempo)),
            scheduledNotes: 0
        };
        for(let beat = 0; beat < track.beatCount; beat++) this.scheduleMusicBeat(track, beat);
        return { piece: piece.name, scheduledNotes: track.scheduledNotes };
    }

    playNoise(filterType, freq, duration, vol, pitchDrop = false) {
        if (!this.ctx || !this.noiseBuffer) return;
        this.resume();
        const t = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = filterType;
        filter.frequency.setValueAtTime(freq, t);
        if (pitchDrop) {
            filter.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.25), t + duration);
        }

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.005, t + duration);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.sfxGain);

        src.start(t);
        src.stop(t + duration);
    }

    playTone(freq, type, duration, vol, endFreq = null) {
        if (!this.ctx) return;
        this.resume();
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t);
        if (endFreq) {
            osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
        }
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.005, t + duration);

        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + duration);
    }

    playUI() { this.playTone(740, 'sine', 0.06, 0.15, 880); }
    playCraft() {
        this.playNoise('bandpass', 1100, 0.12, 0.25, true);
        this.playTone(220, 'triangle', 0.1, 0.25, 440);
        setTimeout(() => { this.playTone(330, 'triangle', 0.12, 0.25, 580); }, 75);
    }

    playChestOpen() {
        this.playTone(180, 'sawtooth', 0.18, 0.2, 320);
        setTimeout(() => this.playTone(420, 'sine', 0.15, 0.2, 520), 120);
    }

    playMineStep(material) {
        if (material === 'wood') {
            this.playTone(135, 'triangle', 0.06, 0.14, 95);
            this.playNoise('bandpass', 600, 0.05, 0.12);
        } else if (material === 'stone') {
            this.playTone(420, 'square', 0.04, 0.08, 260);
            this.playNoise('highpass', 1800, 0.04, 0.1);
        } else if (material === 'sand' || material === 'snow') {
            this.playNoise('bandpass', 2400, 0.06, 0.12);
        } else {
            this.playNoise('bandpass', 950, 0.06, 0.14);
        }
    }

    playDig(material) {
        if (material === 'wood') {
            this.playTone(165, 'triangle', 0.16, 0.3, 75);
            this.playNoise('bandpass', 750, 0.14, 0.28, true);
        } else if (material === 'stone') {
            this.playTone(320, 'square', 0.12, 0.18, 120);
            this.playNoise('bandpass', 1400, 0.15, 0.3, true);
        } else if (material === 'glass') {
            this.playTone(1400, 'sine', 0.09, 0.2, 600);
            setTimeout(() => this.playTone(1950, 'sine', 0.08, 0.18, 900), 40);
            this.playNoise('highpass', 3200, 0.12, 0.25);
        } else if (material === 'sand' || material === 'snow') {
            this.playNoise('bandpass', 2100, 0.16, 0.26, true);
        } else {
            this.playNoise('bandpass', 850, 0.16, 0.32, true);
            this.playTone(110, 'sawtooth', 0.1, 0.15, 65);
        }
    }

    playPlace(material) {
        if (material === 'wood') {
            this.playTone(190, 'triangle', 0.11, 0.26, 130);
            this.playNoise('bandpass', 700, 0.08, 0.15);
        } else if (material === 'stone') {
            this.playTone(260, 'square', 0.09, 0.2, 170);
            this.playNoise('bandpass', 1200, 0.08, 0.2);
        } else {
            this.playNoise('bandpass', 950, 0.11, 0.24, true);
            this.playTone(130, 'sine', 0.08, 0.18, 95);
        }
    }

    playEat() {
        this.playNoise('bandpass', 1100, 0.09, 0.25);
        setTimeout(() => this.playNoise('bandpass', 1300, 0.09, 0.25), 110);
        setTimeout(() => this.playTone(320, 'sine', 0.12, 0.2, 480), 220);
    }

    playHit() {
        this.playNoise('lowpass', 600, 0.15, 0.35, true);
        this.playTone(160, 'sawtooth', 0.15, 0.28, 70);
    }

    playPop() { this.playTone(480, 'sine', 0.07, 0.22, 880); }
    playZombie() {
        this.playTone(95, 'sawtooth', 0.32, 0.22, 65);
        this.playNoise('lowpass', 350, 0.25, 0.15);
    }
    playPig() {
        this.playTone(210, 'triangle', 0.14, 0.18, 290);
        setTimeout(() => this.playTone(190, 'triangle', 0.12, 0.15, 250), 90);
    }
    playSheep() {
        this.playTone(360, 'triangle', 0.28, 0.14, 430);
        setTimeout(() => this.playTone(280, 'triangle', 0.3, 0.12, 220), 120);
    }
    playFuse() { this.playNoise('highpass', 2600, 1.2, 0.32, false); }
    playExplosion() {
        this.playNoise('lowpass', 380, 0.85, 0.65, true);
        this.playTone(95, 'sawtooth', 0.6, 0.45, 28);
    }

    playAchievement() {
        if (!this.ctx) return;
        this.resume();
        const t = this.ctx.currentTime;
        const popOsc = this.ctx.createOscillator();
        const popGain = this.ctx.createGain();
        popOsc.type = 'sine'; popOsc.frequency.setValueAtTime(340, t); popOsc.frequency.exponentialRampToValueAtTime(680, t + 0.08);
        popGain.gain.setValueAtTime(0.25, t); popGain.gain.exponentialRampToValueAtTime(0.01, t + 0.1);
        popOsc.connect(popGain); popGain.connect(this.sfxGain);
        popOsc.start(t); popOsc.stop(t + 0.1);

        const notes = [
            { f: 987.77, start: 0.07, dur: 0.38 },
            { f: 1318.51, start: 0.17, dur: 0.65 },
            { f: 1975.53, start: 0.17, dur: 0.55 }
        ];
        notes.forEach(n => {
            const osc = this.ctx.createOscillator();
            const g = this.ctx.createGain();
            osc.type = 'triangle'; osc.frequency.setValueAtTime(n.f, t + n.start);
            g.gain.setValueAtTime(0.001, t + n.start); g.gain.linearRampToValueAtTime(0.22, t + n.start + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + n.start + n.dur);
            osc.connect(g); g.connect(this.sfxGain);
            osc.start(t + n.start); osc.stop(t + n.start + n.dur);
        });
    }
}

const BLOCKS = {
    AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, COBBLESTONE: 4,
    WOOD: 5, LEAVES: 6, SAND: 7, WATER: 8, GLASS: 9,
    PLANKS: 10, GOLD: 11, SNOW: 12, BEDROCK: 13,
    COAL_ORE: 14, IRON_ORE: 15, DIAMOND_ORE: 16, BRICKS: 17, OBSIDIAN: 18,
    CACTUS: 20, BOOKSHELF: 23, CRAFTING_TABLE: 24, RED_FLOWER: 25, YELLOW_FLOWER: 26,
    TORCH: 27, CHEST: 28,
    PICKAXE: 100, AXE: 101, SWORD: 102, STICK: 103, APPLE: 104, ROTTEN_FLESH: 105,
    STONE_PICKAXE: 106, STONE_SWORD: 107, PORKCHOP: 108,
    FURNACE: 29, TALL_GRASS: 30, WOOL: 31, BED: 32,
    IRON_INGOT: 109, IRON_PICKAXE: 110, IRON_SWORD: 111
};

const BLOCK_PROPS = {
    [BLOCKS.AIR]:           { solid: false, trans: true,  liquid: false, hardness: 0, name: "Ar" },
    [BLOCKS.GRASS]:         { solid: true,  trans: false, liquid: false, hardness: 0.6, name: "Bloco de Grama", sound: 'grass' },
    [BLOCKS.DIRT]:          { solid: true,  trans: false, liquid: false, hardness: 0.5, name: "Terra", sound: 'dirt' },
    [BLOCKS.STONE]:         { solid: true,  trans: false, liquid: false, hardness: 2.2, name: "Pedra", sound: 'stone', tool: 'pickaxe' },
    [BLOCKS.COBBLESTONE]:   { solid: true,  trans: false, liquid: false, hardness: 2.2, name: "Pedregulho", sound: 'stone', tool: 'pickaxe' },
    [BLOCKS.WOOD]:          { solid: true,  trans: false, liquid: false, hardness: 1.6, name: "Tronco de Carvalho", sound: 'wood', tool: 'axe' },
    [BLOCKS.LEAVES]:        { solid: true,  trans: false, liquid: false, hardness: 0.25, name: "Folhas de Carvalho", sound: 'grass', isFlora: true },
    [BLOCKS.SAND]:          { solid: true,  trans: false, liquid: false, hardness: 0.5, name: "Areia", sound: 'sand' },
    [BLOCKS.WATER]:         { solid: false, trans: true,  liquid: true,  hardness: -1,  name: "Água" },
    [BLOCKS.GLASS]:         { solid: true,  trans: true,  liquid: false, hardness: 0.3, name: "Vidro", sound: 'glass' },
    [BLOCKS.PLANKS]:        { solid: true,  trans: false, liquid: false, hardness: 1.6, name: "Tábuas de Carvalho", sound: 'wood', tool: 'axe' },
    [BLOCKS.GOLD]:          { solid: true,  trans: false, liquid: false, hardness: 3.0, name: "Minério de Ouro", sound: 'stone', tool: 'pickaxe' },
    [BLOCKS.SNOW]:          { solid: true,  trans: false, liquid: false, hardness: 0.4, name: "Bloco de Neve", sound: 'snow' },
    [BLOCKS.BEDROCK]:       { solid: true,  trans: false, liquid: false, hardness: Infinity, name: "Rocha Matriz", sound: 'stone' },
    [BLOCKS.COAL_ORE]:      { solid: true,  trans: false, liquid: false, hardness: 2.5, name: "Minério de Carvão", sound: 'stone', tool: 'pickaxe' },
    [BLOCKS.IRON_ORE]:      { solid: true,  trans: false, liquid: false, hardness: 3.0, name: "Minério de Ferro", sound: 'stone', tool: 'pickaxe' },
    [BLOCKS.DIAMOND_ORE]:   { solid: true,  trans: false, liquid: false, hardness: 4.0, name: "Minério de Diamante", sound: 'stone', tool: 'pickaxe' },
    [BLOCKS.BRICKS]:        { solid: true,  trans: false, liquid: false, hardness: 2.5, name: "Tijolos", sound: 'stone', tool: 'pickaxe' },
    [BLOCKS.OBSIDIAN]:      { solid: true,  trans: false, liquid: false, hardness: 8.0, name: "Obsidiana", sound: 'stone', tool: 'pickaxe' },
    [BLOCKS.CACTUS]:        { solid: true,  trans: false, liquid: false, hardness: 0.4, name: "Cacto do Deserto", sound: 'wood' },
    [BLOCKS.BOOKSHELF]:     { solid: true,  trans: false, liquid: false, hardness: 1.5, name: "Estante de Livros", sound: 'wood', tool: 'axe' },
    [BLOCKS.CRAFTING_TABLE]:{ solid: true,  trans: false, liquid: false, hardness: 1.5, name: "Bancada de Trabalho", sound: 'wood', tool: 'axe' },
    [BLOCKS.RED_FLOWER]:    { solid: false, trans: true,  liquid: false, hardness: 0.05, name: "Papoila Vermelha", sound: 'grass', isFlora: true },
    [BLOCKS.YELLOW_FLOWER]: { solid: false, trans: true,  liquid: false, hardness: 0.05, name: "Dente-de-Leão", sound: 'grass', isFlora: true },
    [BLOCKS.TALL_GRASS]:   { solid: false, trans: true,  liquid: false, hardness: 0.02, name: "Grama Alta", sound: 'grass', isFlora: true },
    [BLOCKS.TORCH]:         { solid: false, trans: true,  liquid: false, hardness: 0.05, name: "Tocha", sound: 'wood', isFlora: true, light: true },
    [BLOCKS.CHEST]:         { solid: true,  trans: false, liquid: false, hardness: 1.5, name: "Baú Inicial", sound: 'wood', tool: 'axe' },
    [BLOCKS.FURNACE]:       { solid: true,  trans: false, liquid: false, hardness: 3.5, name: "Fornalha", sound: 'stone', tool: 'pickaxe' },
    [BLOCKS.WOOL]:          { solid: true,  trans: false, liquid: false, hardness: 0.8, name: "Lã Branca", sound: 'grass' },
    [BLOCKS.BED]:           { solid: true,  trans: false, liquid: false, hardness: 0.2, name: "Cama", sound: 'wood' },

    [BLOCKS.PICKAXE]:       { isItem: true, name: "Picareta de Madeira", toolType: 'pickaxe', multiplier: 5.5, dmg: 3 },
    [BLOCKS.AXE]:           { isItem: true, name: "Machado de Madeira", toolType: 'axe', multiplier: 5.5, dmg: 4 },
    [BLOCKS.SWORD]:         { isItem: true, name: "Espada de Madeira", toolType: 'sword', multiplier: 1.5, dmg: 6 },
    [BLOCKS.STONE_PICKAXE]: { isItem: true, name: "Picareta de Pedra", toolType: 'pickaxe', multiplier: 9.5, dmg: 4 },
    [BLOCKS.STONE_SWORD]:   { isItem: true, name: "Espada de Pedra", toolType: 'sword', multiplier: 1.8, dmg: 8 },
    [BLOCKS.IRON_INGOT]:    { isItem: true, name: "Lingote de Ferro" },
    [BLOCKS.IRON_PICKAXE]:  { isItem: true, name: "Picareta de Ferro", toolType: 'pickaxe', multiplier: 13, dmg: 5 },
    [BLOCKS.IRON_SWORD]:    { isItem: true, name: "Espada de Ferro", toolType: 'sword', multiplier: 2, dmg: 10 },
    [BLOCKS.STICK]:         { isItem: true, name: "Graveto" },
    [BLOCKS.APPLE]:         { isItem: true, name: "Maçã Vermelha (+2 vida / +4 fome)", type: 'food', heal: 4, food: 4 },
    [BLOCKS.PORKCHOP]:      { isItem: true, name: "Costeleta de Porco (+3 vida / +6 fome)", type: 'food', heal: 6, food: 6 },
    [BLOCKS.ROTTEN_FLESH]:  { isItem: true, name: "Carne Podre (+1 vida / +2 fome)", type: 'food', heal: 2, food: 2 }
};

const RECIPE_CATEGORIES = [
    { id: 'structures', icon: BLOCKS.CRAFTING_TABLE, name: 'Estruturas & Blocos' },
    { id: 'tools', icon: BLOCKS.PICKAXE, name: 'Ferramentas & Armas' },
    { id: 'smelting', icon: BLOCKS.FURNACE, name: 'Fornalha' },
    { id: 'misc', icon: BLOCKS.TORCH, name: 'Iluminação & Decoração' }
];

const RECIPES = [
    { res: BLOCKS.PLANKS, count: 4, name: "Tábuas de Carvalho", cat: 'structures', req: [[BLOCKS.WOOD, 1]], grid: [BLOCKS.WOOD,0,0, 0,0,0, 0,0,0] },
    { res: BLOCKS.CRAFTING_TABLE, count: 1, name: "Bancada de Trabalho", cat: 'structures', req: [[BLOCKS.PLANKS, 4]], grid: [BLOCKS.PLANKS,BLOCKS.PLANKS,0, BLOCKS.PLANKS,BLOCKS.PLANKS,0, 0,0,0] },
    { res: BLOCKS.CHEST, count: 1, name: "Baú de Madeira", cat: 'structures', req: [[BLOCKS.PLANKS, 8]], grid: [BLOCKS.PLANKS,BLOCKS.PLANKS,BLOCKS.PLANKS, BLOCKS.PLANKS,0,BLOCKS.PLANKS, BLOCKS.PLANKS,BLOCKS.PLANKS,BLOCKS.PLANKS] },
    { res: BLOCKS.BRICKS, count: 4, name: "Bloco de Tijolos", cat: 'structures', req: [[BLOCKS.COBBLESTONE, 4]], grid: [BLOCKS.COBBLESTONE,BLOCKS.COBBLESTONE,0, BLOCKS.COBBLESTONE,BLOCKS.COBBLESTONE,0, 0,0,0] },
    { res: BLOCKS.FURNACE, count: 1, name: "Fornalha", cat: 'structures', req: [[BLOCKS.COBBLESTONE, 8]], grid: [BLOCKS.COBBLESTONE,BLOCKS.COBBLESTONE,BLOCKS.COBBLESTONE, BLOCKS.COBBLESTONE,0,BLOCKS.COBBLESTONE, BLOCKS.COBBLESTONE,BLOCKS.COBBLESTONE,BLOCKS.COBBLESTONE] },
    { res: BLOCKS.BED, count: 1, name: "Cama", cat: 'structures', req: [[BLOCKS.WOOL, 3], [BLOCKS.PLANKS, 3]], grid: [BLOCKS.WOOL,BLOCKS.WOOL,BLOCKS.WOOL, BLOCKS.PLANKS,BLOCKS.PLANKS,BLOCKS.PLANKS, 0,0,0] },

    { res: BLOCKS.STICK, count: 4, name: "Gravetos", cat: 'tools', req: [[BLOCKS.PLANKS, 2]], grid: [BLOCKS.PLANKS,0,0, BLOCKS.PLANKS,0,0, 0,0,0] },
    { res: BLOCKS.PICKAXE, count: 1, name: "Picareta de Madeira", cat: 'tools', req: [[BLOCKS.PLANKS, 3], [BLOCKS.STICK, 2]], grid: [BLOCKS.PLANKS,BLOCKS.PLANKS,BLOCKS.PLANKS, 0,BLOCKS.STICK,0, 0,BLOCKS.STICK,0] },
    { res: BLOCKS.AXE, count: 1, name: "Machado de Madeira", cat: 'tools', req: [[BLOCKS.PLANKS, 3], [BLOCKS.STICK, 2]], grid: [BLOCKS.PLANKS,BLOCKS.PLANKS,0, BLOCKS.PLANKS,BLOCKS.STICK,0, 0,BLOCKS.STICK,0] },
    { res: BLOCKS.SWORD, count: 1, name: "Espada de Madeira", cat: 'tools', req: [[BLOCKS.PLANKS, 2], [BLOCKS.STICK, 1]], grid: [0,BLOCKS.PLANKS,0, 0,BLOCKS.PLANKS,0, 0,BLOCKS.STICK,0] },
    { res: BLOCKS.STONE_PICKAXE, count: 1, name: "Picareta de Pedra", cat: 'tools', req: [[BLOCKS.COBBLESTONE, 3], [BLOCKS.STICK, 2]], grid: [BLOCKS.COBBLESTONE,BLOCKS.COBBLESTONE,BLOCKS.COBBLESTONE, 0,BLOCKS.STICK,0, 0,BLOCKS.STICK,0] },
    { res: BLOCKS.STONE_SWORD, count: 1, name: "Espada de Pedra", cat: 'tools', req: [[BLOCKS.COBBLESTONE, 2], [BLOCKS.STICK, 1]], grid: [0,BLOCKS.COBBLESTONE,0, 0,BLOCKS.COBBLESTONE,0, 0,BLOCKS.STICK,0] },
    { res: BLOCKS.IRON_PICKAXE, count: 1, name: "Picareta de Ferro", cat: 'tools', req: [[BLOCKS.IRON_INGOT, 3], [BLOCKS.STICK, 2]], grid: [BLOCKS.IRON_INGOT,BLOCKS.IRON_INGOT,BLOCKS.IRON_INGOT, 0,BLOCKS.STICK,0, 0,BLOCKS.STICK,0] },
    { res: BLOCKS.IRON_SWORD, count: 1, name: "Espada de Ferro", cat: 'tools', req: [[BLOCKS.IRON_INGOT, 2], [BLOCKS.STICK, 1]], grid: [0,BLOCKS.IRON_INGOT,0, 0,BLOCKS.IRON_INGOT,0, 0,BLOCKS.STICK,0] },

    { res: BLOCKS.IRON_INGOT, count: 1, name: "Lingote de Ferro", cat: 'smelting', req: [[BLOCKS.IRON_ORE, 1], [BLOCKS.COAL_ORE, 1]], station: BLOCKS.FURNACE, grid: [BLOCKS.IRON_ORE,0,0, BLOCKS.COAL_ORE,0,0, 0,0,0] },
    { res: BLOCKS.TORCH, count: 4, name: "Tochas", cat: 'misc', req: [[BLOCKS.COAL_ORE, 1], [BLOCKS.STICK, 1]], grid: [0,0,0, BLOCKS.COAL_ORE,0,0, BLOCKS.STICK,0,0] },
    { res: BLOCKS.TORCH, count: 2, name: "Tochas de Madeira", cat: 'misc', req: [[BLOCKS.WOOD, 1], [BLOCKS.STICK, 1]], grid: [0,0,0, BLOCKS.WOOD,0,0, BLOCKS.STICK,0,0] },
    { res: BLOCKS.GLASS, count: 2, name: "Vidro Cristalino", cat: 'misc', req: [[BLOCKS.SAND, 2]], grid: [BLOCKS.SAND,BLOCKS.SAND,0, 0,0,0, 0,0,0] },
    { res: BLOCKS.BOOKSHELF, count: 1, name: "Estante de Livros", cat: 'misc', req: [[BLOCKS.PLANKS, 6]], grid: [BLOCKS.PLANKS,BLOCKS.PLANKS,BLOCKS.PLANKS, 0,0,0, BLOCKS.PLANKS,BLOCKS.PLANKS,BLOCKS.PLANKS] }
];

let CONFIG = { CHUNK_SIZE: 16, CHUNK_HEIGHT: 64, WATER_LEVEL: 20, RENDER_DISTANCE: 3, UNLOAD_DISTANCE: 5, FOV: 78 };
const DAY_SECONDS = 600;
const STARTER_CHEST = { x: 8, y: 23, z: 5 };
const STARTER_LOOT = [[BLOCKS.WOOD, 4], [BLOCKS.APPLE, 3], [BLOCKS.COBBLESTONE, 8], [BLOCKS.COAL_ORE, 4]];
const STARTER_LOOT_COUNT = STARTER_LOOT.reduce((sum, [, count]) => sum + count, 0);

class SimpleNoise {
    constructor(seedOffset = 0) {
        this.p = new Uint8Array(256);
        for(let i=0;i<256;i++) this.p[i] = (i * 131 + seedOffset * 17 + 73) & 255;
    }
    fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    lerp(t, a, b) { return a + t * (b - a); }
    grad(h, x, z) { let h0 = (h || 0) & 3; let u = h0<2?x:z, v = h0<2?z:x; return ((h0&1)===0?u:-u) + ((h0&2)===0?v:-v); }
    noise(x, z) {
        let X = Math.floor(x)&255, Z = Math.floor(z)&255; x -= Math.floor(x); z -= Math.floor(z);
        let u = this.fade(x), w = this.fade(z);
        let A = (this.p[X]+Z)&255, AA = this.p[A&255], AB = this.p[(A+1)&255];
        let B = (this.p[(X+1)&255]+Z)&255, BA = this.p[B&255], BB = this.p[(B+1)&255];
        return this.lerp(w, this.lerp(u, this.grad(AA,x,z), this.grad(BA,x-1,z)), this.lerp(u, this.grad(AB,x,z-1), this.grad(BB,x-1,z-1)));
    }
    fBm(x, z, oct=3, sc=0.03) { let t=0, a=1, f=sc, m=0; for(let i=0;i<oct;i++){ t+=this.noise(x*f,z*f)*a; m+=a; a*=0.5; f*=2; } return t/m; }
}
const bGen = new SimpleNoise(12);
const nGen = new SimpleNoise(99);
const tempGen = new SimpleNoise(245);

class AtlasGen {
    constructor() {
        this.s = 32; this.c = 16;
        this.cv = document.createElement('canvas'); this.cv.width = this.s*this.c; this.cv.height = this.s*this.c;
        this.ctx = this.cv.getContext('2d', { alpha: true });
        this.map = {};
        this.ui = {};
        this.gen();
    }

    getMap(id) { return this.map[id] || this.map[BLOCKS.STONE] || [4, 4, 4, 4, 4, 4]; }

    textureNoise(x, y, seed) {
        let value = Math.imul(x + seed * 101, 374761393) ^ Math.imul(y + seed * 313, 668265263);
        value = Math.imul(value ^ (value >>> 13), 1274126177);
        return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
    }

    drawPixelArt(cx, cy, s, art, pal) {
        if(!art || !Array.isArray(art)) return;
        let ps = s / 16;
        for(let y=0; y<16; y++) {
            const row = art[y];
            if(!row) continue;
            for(let x=0; x<16; x++) {
                let c = row[x];
                if(c && c !== ' ' && pal[c]){
                    this.ctx.fillStyle = pal[c];
                    this.ctx.fillRect(cx + x*ps, cy + y*ps, ps, ps);
                }
            }
        }
    }

    draw(idx, t) {
        const cx = (idx % this.c) * this.s, cy = Math.floor(idx / this.c) * this.s, s = this.s;
        this.ctx.clearRect(cx, cy, s, s);

        const pixelTypes = [
            'pickaxe','axe','sword','stone_pickaxe','stone_sword','porkchop','crafting_table_top','crafting_table_side','bookshelf','torch','red_flower','yellow_flower',
            'stick','apple','rotten_flesh','chest_front','chest_top',
            'furnace_front','furnace_side','furnace_top','iron_ingot','iron_pickaxe','iron_sword',
            'cactus','creeper_face','creeper_body','steve_face','pig_face','zombie_shirt','zombie_pants',
            'tall_grass','wool','bed_top','bed_side','sheep_face'
        ];

        if(pixelTypes.includes(t)) {
            let pal = {
                's':"#6a401c",'i':"#d4d4d8",'d':"#71717a",'w':"#ffffff",'h':"#422811",'k':"#cca482",'e':"#ffffff",
                'p':"#f2a9af",'n':"#d88a91",'b':"#111111",'B':"#0a0a0a",'r':"#dc2626",'g':"#4d9e34",'y':"#facc15",'x':"#27272a",
                'j':"#8a5c33",'z':"#234216",'f':"#49822a",'o':"#ffaa00",'t':"#ffff55",
                'T':'#4f3c24','v':'#6b5233','R':'#7d6240','m':'#a07f4e',
                'L':'#2f5f1c','l':'#3f7a26','D':'#2f5f1c','G':'#52923a',
                'Z':'#009696','P':'#323296','F':'#285A28',
                'C':'#9c6b30','c':'#b7823d','K':'#4a2f10','Y':'#fde047',
                'S':'#c0c0c0','Q':'#5f5f5f','M':'#f87171','W':'#fecaca',
                'U':'#f0efeb','V':'#d9d8d2','A':'#d2c5af','N':'#e6ddcf','E':'#4f4f4f',
                'H':'#d4b16d','1':'#7a2e2e','2':'#2e4f7a','3':'#3d6b35','4':'#8a6d2e','5':'#5a3a6e',
                '6':'#aa5555','7':'#52729a','8':'#6c8e55','9':'#b79a50','0':'#80609a'
            };
            if(t === 'tall_grass') Object.assign(pal, {
                a: '#5f9b2f',
                b: '#6aa838',
                c: '#3f7a26'
            });
            if(t.startsWith('furnace')) Object.assign(pal, {
                K: '#4f4f4f',
                S: '#8f8f8f',
                Q: '#6e6e6e',
                x: '#242424',
                o: '#d98429'
            });
            let art = [];
            if(t==='pickaxe') art = ["  wiiiiiiiiw    ", " wjj      jjw   ", " wjw      wsw   ", "  w        sw   ", "         sw     ", "        sw      ", "       sw       ", "      sw        ", "     sw         ", "    sw          ", "   sw           ", "  sw            ", "  w             ", "                ", "                ", "                "];
            else if(t==='stone_pickaxe') art = ["  wSSSSSSSSw    ", " wQQ      QQw   ", " wQw      wsw   ", "  w        sw   ", "         sw     ", "        sw      ", "       sw       ", "      sw        ", "     sw         ", "    sw          ", "   sw           ", "  sw            ", "  w             ", "                ", "                ", "                "];
            else if(t==='axe') art = ["  wjjjw         ", "  wjsjjw        ", "  wjssjwsw      ", "   wjw sw       ", "    w  sw       ", "      sw        ", "     sw         ", "    sw          ", "   sw           ", "  sw            ", "  w             ", "                ", "                ", "                ", "                ", "                "];
            else if(t==='sword') art = ["             w  ", "            wjw ", "           wjsw ", "          wjsw  ", "         wjsw   ", "        wjsw    ", "       wjsw     ", "      wjsw      ", "     wjsw       ", "    wjsw        ", "  s wjsw        ", " sws w          ", "  ws            ", "   w            ", "                ", "                "];
            else if(t==='stone_sword') art = ["             w  ", "            wSw ", "           wSQw ", "          wSQw  ", "         wSQw   ", "        wSQw    ", "       wSQw     ", "      wSQw      ", "     wSQw       ", "    wSQw        ", "  s wSQw        ", " sws w          ", "  ws            ", "   w            ", "                ", "                "];
            else if(t==='iron_pickaxe') art = ["  wiiiiiiiiw    ", " wiiiiiiiii w   ", " wiSSSSSSSSiw   ", "  w        sw   ", "         sw     ", "        sw      ", "       sw       ", "      sw        ", "     sw         ", "    sw          ", "   sw           ", "  sw            ", "  w             ", "                ", "                ", "                "];
            else if(t==='iron_sword') art = ["             w  ", "            wiw ", "           wSiw ", "          wSiw  ", "         wSiw   ", "        wSiw    ", "       wSiw     ", "      wSiw      ", "     wSiw       ", "    wSiw        ", "  s wSiw        ", " sws w          ", "  ws            ", "   w            ", "                ", "                "];
            else if(t==='iron_ingot') art = ["                ", "                ", "                ", "      KKKKK     ", "     KiiiiiK    ", "    KiSSSSSiK   ", "    KiiiiiiiK   ", "     KQQQQQK    ", "      KKKKK     ", "                ", "                ", "                ", "                ", "                ", "                ", "                "];
            else if(t==='furnace_front') art = ["KKKKKKKKKKKKKKKK", "KSSSSSSSSSSSSSSK", "KSSSSSSSSSSSSSSK", "KSSSSQQQQQQSSSSK", "KSSSSQxxxxQSSSSK", "KSSSSQxxxxQSSSSK", "KSSSSQxoooxQSSSSK", "KSSSSQxoooxQSSSSK", "KSSSSQxoooxQSSSSK", "KSSSSQxxxxQSSSSK", "KSSSSQQQQQQSSSSK", "KSSSSSSSSSSSSSSK", "KSSSSSSSSSSSSSSK", "KSSSSSSSSSSSSSSK", "KSSSSSSSSSSSSSSK", "KKKKKKKKKKKKKKKK"];
            else if(t==='furnace_side') art = ["KKKKKKKKKKKKKKKK", "KSSSSSSSSSSSSSSK", "KSSSQQSSSSQSSSSK", "KSSSSSSSSSSSSSSK", "KQQSSSSQQSSSSSSK", "KSSSSSSSSSSSSSSK", "KSSSQQSSSSQSSSSK", "KSSSSSSSSSSSSSSK", "KQQSSSSQQSSSSSSK", "KSSSSSSSSSSSSSSK", "KSSSQQSSSSQSSSSK", "KSSSSSSSSSSSSSSK", "KSSSSSSSSSSSSSSK", "KSSSSSSSSSSSSSSK", "KSSSSSSSSSSSSSSK", "KKKKKKKKKKKKKKKK"];
            else if(t==='furnace_top') art = ["KKKKKKKKKKKKKKKK", "KSSSSSSSSSSSSSSK", "KSSSSQQQQQQSSSSK", "KSSSSQxxxxQSSSSK", "KSSSSQxxxxQSSSSK", "KSSSSQxxxxQSSSSK", "KSSSSQQQQQQSSSSK", "KSSSSSSSSSSSSSSK", "KSSSSSSSSSSSSSSK", "KSSSSSSSSSSSSSSK", "KSSSSQQQQQQSSSSK", "KSSSSQxxxxQSSSSK", "KSSSSQxxxxQSSSSK", "KSSSSQQQQQQSSSSK", "KSSSSSSSSSSSSSSK", "KKKKKKKKKKKKKKKK"];
            else if(t==='porkchop') art = ["                ", "                ", "     WWWWWW     ", "    WMMMMMMW    ", "   WMMWMMMMMW   ", "   WMWMMMMMMW   ", "   WMMMMMMMW    ", "    WMMMMMW     ", "     WWWWW      ", "                ", "                ", "                ", "                ", "                ", "                ", "                "];
            else if(t==='stick') art = ["                ", "       s        ", "      sjs       ", "      js        ", "     sjs        ", "     js         ", "    sjs         ", "    js          ", "   sjs          ", "   js           ", "  sjs           ", "  js            ", "   s            ", "                ", "                ", "                "];
            else if(t==='apple') art = ["                ", "       j        ", "      j g       ", "      rrrr      ", "     rrrrrr     ", "    rrwrrrrr    ", "    rwrrrrrr    ", "    rrrrrrrr    ", "    rrrrrrrr    ", "     rrrrrr     ", "      rrrr      ", "                ", "                ", "                ", "                ", "                "];
            else if(t==='rotten_flesh') art = ["                ", "                ", "      FFFF      ", "     FZFFZF     ", "     FFFFFF     ", "    ZFZZFZF     ", "    FFFFFFFZ    ", "    ZFFFFFFZ    ", "     ZFZZFF     ", "      FFFF      ", "                ", "                ", "                ", "                ", "                ", "                "];
            else if(t==='red_flower') art = ["                ", "                ", "      rrrr      ", "     rrrrrr     ", "     rryyrr     ", "      rrrr      ", "       gg       ", "      gggg      ", "     gg gg      ", "       gg       ", "       gg       ", "       gg       ", "      gggg      ", "       gg       ", "       gg       ", "      gggg      "];
            else if(t==='yellow_flower') art = ["                ", "                ", "      yyyy      ", "     yyyyyy     ", "     yyooyy     ", "      yyyy      ", "       gg       ", "      gggg      ", "     gg gg      ", "       gg       ", "       gg       ", "       gg       ", "      gggg      ", "       gg       ", "       gg       ", "      gggg      "];
            else if(t==='tall_grass') art = ["       b        ", "      ba   b    ", "     baa   a    ", "     aaa  ba    ", "    baaa  aa    ", "    aaaa  aaa   ", "   baaaa  aaa   ", "   aaaaa  aaaa  ", "  baaaaa  aaaa  ", "  aaaaaa  aaaaa ", " baaaaaa  aaaaa ", " aaaaaa  aaaaaa ", "  cccc    cccc  ", "  cc      cc    ", "                ", "                "];
            else if(t==='wool') art = ["wwUwwVwwUwwVwwUw", "wUwwVwwUwwVwwUww", "wwVwwUwwVwwUwwVw", "wVwwUwwVwwUwwVww", "wwUwwVwwUwwVwwUw", "wUwwVwwUwwVwwUww", "wwVwwUwwVwwUwwVw", "wVwwUwwVwwUwwVww", "wwUwwVwwUwwVwwUw", "wUwwVwwUwwVwwUww", "wwVwwUwwVwwUwwVw", "wVwwUwwVwwUwwVww", "wwUwwVwwUwwVwwUw", "wUwwVwwUwwVwwUww", "wwVwwUwwVwwUwwVw", "wVwwUwwVwwUwwVww"];
            else if(t==='bed_top') art = ["wwwwrrrrrrrrrrrr", "wwwwrrrrrrrrrrrr", "wwwwrrrrrrrrrrrr", "wwwwrrrrrrrrrrrr", "rrrrrrrrrrrrrrrr", "rrrrrrrrrrrrrrrr", "rrMrrrrrrrrrrMrr", "rrrrrrrrrrrrrrrr", "rrrrrrrrrrrrrrrr", "rrMrrrrrrrrrrMrr", "rrrrrrrrrrrrrrrr", "rrrrrrrrrrrrrrrr", "rrrrrrrrrrrrrrrr", "rrrrrrrrrrrrrrrr", "rrrrrrrrrrrrrrrr", "rrrrrrrrrrrrrrrr"];
            else if(t==='bed_side') art = ["wwwwrrrrrrrrrrrr", "wwwwrrrrrrrrrrrr", "rrrrrrrrrrrrrrrr", "rMrrrrrrrrrrMrrr", "rrrrrrrrrrrrrrrr", "rrrrrrrrrrrrrrrr", "CCCCCCCCCCCCCCCC", "CCCCCCCCCCCCCCCC", "CCCCCCCCCCCCCCCC", "KKCCKKKKKKCCKKKK", "KKCCKKKKKKCCKKKK", "KKCCKKKKKKCCKKKK", "KKCCKKKKKKCCKKKK", "KKCCKKKKKKCCKKKK", "KKCCKKKKKKCCKKKK", "KKCCKKKKKKCCKKKK"];
            else if(t==='sheep_face') art = ["NNNNNNNNNNNNNNNN", "NNNNNNNNNNNNNNNN", "NNNNNNNNNNNNNNNN", "NNNNNNNNNNNNNNNN", "NNNNNNNNNNNNNNNN", "NNNNNENNNNENNNNN", "NNNNNENNNNENNNNN", "NNNNNNNNNNNNNNNN", "NNNNNNAAAAANNNNN", "NNNNNAAAAAAANNNN", "NNNNNAAAAAAANNNN", "NNNNNNAAAAANNNNN", "NNNNNNNNNNNNNNNN", "NNNNNNNNNNNNNNNN", "NNNNNNNNNNNNNNNN", "NNNNNNNNNNNNNNNN"];
            else if(t==='crafting_table_top') art = Array.from({length: 16}, (_, y) =>
                Array.from({length: 16}, (_, x) => {
                    if(x === 0 || x === 15 || y === 0 || y === 15) return 'K';
                    if(x === 1 || x === 14 || y === 1 || y === 14) return 'C';
                    if((x === 5 || x === 10) && y > 1 && y < 14) return 'K';
                    if((y === 5 || y === 10) && x > 1 && x < 14) return 'K';
                    return this.textureNoise(x, y, idx) > 0.76 ? 'c' : 'C';
                }).join('')
            );
            else if(t==='crafting_table_side') art = Array.from({length: 16}, (_, y) =>
                Array.from({length: 16}, (_, x) => {
                    let pixel = y === 0 || y === 15 ? 'C' : (y % 4 === 0 ? 'j' : (this.textureNoise(x, y, idx) > 0.78 ? 'c' : 'C'));
                    if(y >= 5 && y <= 10) {
                        const bladeX = 3 + Math.floor((y - 5) / 2);
                        if(x === bladeX) pixel = 'x';
                        if(x === bladeX + 1) pixel = 'i';
                    }
                    if(y >= 11 && y <= 13 && x >= 2 && x <= 4) pixel = 's';
                    if((y === 4 || y === 5) && x >= 9 && x <= 13) pixel = 'x';
                    if(y === 4 && x >= 10 && x <= 12) pixel = 'i';
                    if(y >= 6 && y <= 12 && (x === 11 || x === 12)) pixel = 's';
                    return pixel;
                }).join('')
            );
            else if(t==='bookshelf') art = Array.from({length: 16}, (_, y) =>
                Array.from({length: 16}, (_, x) => {
                    if(y < 4 || y >= 12 || y === 7 || y === 8) {
                        return this.textureNoise(x, y, idx) > 0.76 ? 'c' : 'C';
                    }
                    const shelfTop = y === 4 || y === 9;
                    const book = Math.floor(x / 3) % 5;
                    const body = ['1', '2', '3', '4', '5'][book];
                    const highlight = ['6', '7', '8', '9', '0'][book];
                    if(x % 3 === 0) return 'K';
                    return shelfTop || (y % 2 === 1 && x % 3 === 2) ? highlight : body;
                }).join('')
            );
            else if(t==='torch') art = [
                "       ot       ", "       to       ",
                "       sj       ", "       sj       ", "       sj       ", "       sj       ",
                "       sj       ", "       sj       ", "       sj       ", "       sj       ",
                "                ", "                ", "                ", "                ",
                "                ", "                "
            ];
            else if(t==='chest_front') art = [
                ...Array.from({length: 16}, (_, y) =>
                    Array.from({length: 16}, (_, x) => {
                        if(x === 0 || x === 15 || y === 0 || y === 15 || y === 5) return 'K';
                        if(x === 7 || x === 8) {
                            if(y === 6) return 'S';
                            if(y === 7 || y === 8) return 'Q';
                            if(y === 9) return 'S';
                        }
                        return this.textureNoise(x, y, idx) > 0.72 ? 'c' : 'C';
                    }).join('')
                )
            ];
            else if(t==='chest_top') art = [
                ...Array.from({length: 16}, (_, y) =>
                    Array.from({length: 16}, (_, x) => {
                        if(x === 0 || x === 15 || y === 0 || y === 15 || y === 5) return 'K';
                        return this.textureNoise(x, y, idx) > 0.72 ? 'c' : 'C';
                    }).join('')
                )
            ];
            else if(t==='cactus') art = [
                "DlLLLLLLLLLLLLlD", "lLbxLLLLLLLLxbLl", "LLbLLlLLLLlLLbLL", "LLLLLLLLLLLLLLLL",
                "DlLLLLLLLLLLLLlD", "lLLLLbxLLxbLLLLl", "LLLLLLbLLbLLLLLL", "LLLLLLLLLLLLLLLL",
                "DlLLLLLLLLLLLLlD", "lLbxLLLLLLLLxbLl", "LLbLLlLLLLlLLbLL", "LLLLLLLLLLLLLLLL",
                "DlLLLLLLLLLLLLlD", "lLLLLbxLLxbLLLLl", "LLLLLLbLLbLLLLLL", "DlLLLLLLLLLLLLlD"
            ];
            else if(t==='creeper_face') art = [
                "lGlGlDGllGDlGlGl", "GlGlGlGllGlGlGlG", "lGlGllGllGllGlGl", "GllBBBBllBBBBllG",
                "lGlBBBBllBBBBGlG", "GlGBBBBllBBBBllG", "lGlBBBBllBBBBlGl", "GlGllllBBllllGlG",
                "lGlllBBBBBBlllGl", "GlGllBBBBBBllGlG", "lGlllBBBBBBlllGl", "GlGllBBllBBllGlG",
                "lGlllBBllBBlllGl", "GlGllBBllBBllGlG", "lGlGlGllllGlGlGl", "GlGlGlGllGlGlGlG"
            ];
            else if(t==='creeper_body') art = [
                "lGlGlDGllGDlGlGl", "GlGlGlGllGlGlGlG", "lGlDGllGlGllGDlG", "GlGlGlGllGlGlGlG",
                "lGlGlDGllGDlGlGl", "GlGllGDllDGllGlG", "lGlGlGllllGlGlGl", "GlGDlGlGlGlGDlGl",
                "lGlGlDGllGDlGlGl", "GlGlGlGllGlGlGlG", "lGlDGllGlGllGDlG", "GlGlGlGllGlGlGlG",
                "lGlGlDGllGDlGlGl", "GlGllGDllDGllGlG", "lGlGlGllllGlGlGl", "GlGDlGlGlGlGDlGl"
            ];
            else if(t==='steve_face') art = ["hhhhhhhhhhhhhhhh", "hhhhhhhhhhhhhhhh", "hhhhhhhhhhhhhhhh", "hhhhhhhhhhhhhhhh", "hkkkkkkkkkkkkkkh", "hkkkkkkkkkkkkkkh", "hkkkkkkkkkkkkkkh", "hkkkkkkkkkkkkkkh", "hkkepekkkkpeepkh", "hkkepekkkkpeepkh", "hkkkkkkkkkkkkkkh", "hkkkkhhhhhhkkkkh", "hkkkkhhhhhhkkkkh", "hkkkkkhhhhkkkkkh", "hkkkkkkkkkkkkkkh", "hkkkkkkkkkkkkkkh"];
            else if(t==='pig_face') art = ["pppppppppppppppp", "pppppppppppppppp", "pppppppppppppppp", "pppppppppppppppp", "pppppppppppppppp", "pppppppppppppppp", "ppppbbppppbbpppp", "ppppbbppppbbpppp", "pppppppppppppppp", "ppppppnnnnpppppp", "ppppppnnnnpppppp", "ppppppnnnnpppppp", "pppppppppppppppp", "pppppppppppppppp", "pppppppppppppppp", "pppppppppppppppp"];
            else if(t==='zombie_shirt') art = Array(16).fill("ZZZZZZZZZZZZZZZZ");
            else if(t==='zombie_pants') art = Array(16).fill("PPPPPPPPPPPPPPPP");

            this.drawPixelArt(cx,cy,s,art,pal);

            let ic = document.createElement('canvas'); ic.width=64; ic.height=64;
            let ictx = ic.getContext('2d'); ictx.imageSmoothingEnabled=false;
            ictx.drawImage(this.cv, cx, cy, s, s, 0, 0, 64, 64);
            return ic.toDataURL();
        }

        const colors = {
            grass_top: ['#5f9b2f', '#6aa838', '#77b443'],
            grass_side: ['#5f9b2f', '#6aa838', '#77b443'],
            dirt: ['#6b4b32', '#866043', '#9b7653'],
            stone: ['#6e6e6e', '#7f7f7f', '#8f8f8f'],
            cobblestone: ['#4f4f4f', '#757575', '#8a8a8a'],
            sand: ['#d3c298', '#dfd0a7', '#eadcb8'],
            snow: ['#dfe6ec', '#edf1f2', '#f7f8f8'],
            water: ['#1d7188', '#277d95', '#348da2'],
            planks: ['#8c6c3e', '#a07f4e', '#b48f5a'],
            bedrock: ['#202024', '#2c2c30', '#3a3a3d'],
            glass: ['#dcecf0', '#f3fbff', '#ffffff'],
            ore_coal: ['#303033', '#55555a'],
            ore_iron: ['#b99982', '#e1c7b5'],
            ore_gold: ['#c89d24', '#f0cf54'],
            ore_diamond: ['#3b9ea8', '#8ce0e4'],
            bricks: ['#7c342c', '#8f4035', '#a44b3d', '#6f706d'],
            obsidian: ['#100b1d', '#21152f', '#342145'],
            zombie_face: ['#244d2a', '#306b35', '#49864a']
        };
        const pick = (palette, x, y, seed = idx) =>
            palette[Math.floor(this.textureNoise(x, y, seed) * palette.length)];
        const paint = (x, y, color, alpha = 1) => {
            this.ctx.globalAlpha = alpha;
            this.ctx.fillStyle = color;
            this.ctx.fillRect(cx + x * 2, cy + y * 2, 2, 2);
        };
        const stoneColor = (x, y) => {
            const variation = this.textureNoise(Math.floor(x / 2), Math.floor(y / 2), idx);
            return variation < 0.22 ? '#6e6e6e' : variation > 0.78 ? '#8f8f8f' : '#7f7f7f';
        };
        const cobbleSites = [
            [1.1, 1.7, -1], [6.3, 0.8, 0], [12.4, 2.2, 1], [3.5, 6.4, 0],
            [9.2, 7.6, -1], [14.7, 10.2, 0], [6.0, 13.7, 1], [12.0, 14.3, -1]
        ];
        const cobbleSample = (x, y) => {
            const px = ((x % 16) + 16) % 16 + 0.5;
            const py = ((y % 16) + 16) % 16 + 0.5;
            let nearest = Infinity, second = Infinity, site = 0, localX = 0, localY = 0;
            for(let i = 0; i < cobbleSites.length; i++) {
                const [sx, sy, bias] = cobbleSites[i];
                let dx = px - sx, dy = py - sy;
                if(dx > 8) dx -= 16;
                else if(dx < -8) dx += 16;
                if(dy > 8) dy -= 16;
                else if(dy < -8) dy += 16;
                const distance = dx * dx + dy * dy + bias;
                if(distance < nearest) {
                    second = nearest;
                    nearest = distance;
                    site = i;
                    localX = dx;
                    localY = dy;
                } else if(distance < second) {
                    second = distance;
                }
            }
            return { site, mortar: second - nearest < 3.6, localX, localY };
        };
        const oreColors = {
            ore_coal: ['#252529', '#55555a'],
            ore_iron: ['#c4a38d', '#ead4c3'],
            ore_gold: ['#d1a51f', '#f0d35d'],
            ore_diamond: ['#3babb6', '#8ce0e4']
        };
        const oreClumps = [
            { x: 2 + (idx % 2), y: 3, pixels: [[0, 0], [1, 0], [2, 0], [1, 1]] },
            { x: 10, y: 5 + (idx % 2), pixels: [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]] },
            { x: 6, y: 11, pixels: [[0, 0], [1, 0], [0, 1]] }
        ];

        for(let y = 0; y < 16; y++) for(let x = 0; x < 16; x++) {
            let color = '#7f7f7f';
            let alpha = 1;
            const noise = this.textureNoise(x, y, idx);

            if(t === 'grass_top') {
                const patch = this.textureNoise(Math.floor(x / 4), Math.floor(y / 4), idx + 17);
                const grain = this.textureNoise(Math.floor(x / 2), Math.floor(y / 2), idx + 31);
                color = patch > 0.73 ? (grain > 0.5 ? colors.grass_top[2] : colors.grass_top[1]) :
                    patch < 0.18 ? colors.grass_top[0] : pick(colors.grass_top, x, y);
            } else if(t === 'grass_side') {
                const edge = 3 + Math.floor(this.textureNoise(x, 0, idx) * 2);
                if(y < edge || (y === edge && noise > 0.36) ||
                    (y === edge + 1 && this.textureNoise(x, y, idx + 5) > 0.93)) {
                    color = pick(colors.grass_side, x, y, idx + 7);
                } else {
                    const dirtNoise = this.textureNoise(Math.floor(x / 2), Math.floor(y / 2), idx + 11);
                    color = dirtNoise < 0.2 ? '#6b4b32' : dirtNoise > 0.8 ? '#9b7653' : '#866043';
                }
            } else if(t === 'dirt') {
                const grain = this.textureNoise(Math.floor(x / 2), Math.floor(y / 2), idx);
                color = grain < 0.22 ? '#6b4b32' : grain > 0.78 ? '#9b7653' : '#866043';
            } else if(t === 'stone') {
                color = stoneColor(x, y);
            } else if(t === 'cobblestone') {
                const sample = cobbleSample(x, y);
                if(sample.mortar) {
                    const mortarNoise = this.textureNoise(
                        Math.floor(sample.localX + 8), Math.floor(sample.localY + 8), idx + sample.site * 29 + 59
                    );
                    color = mortarNoise > 0.55 ? '#4f4f4f' : '#3d3d3d';
                } else {
                    const grain = this.textureNoise(
                        Math.floor(sample.localX / 2), Math.floor(sample.localY / 2), idx + sample.site * 17 + 41
                    );
                    const shade = (sample.site + (grain > 0.84 ? 1 : grain < 0.16 ? 2 : 0)) % 3;
                    const isTopLeftEdge = cobbleSample(x - 1, y).mortar || cobbleSample(x, y - 1).mortar;
                    const stones = [
                        ['#8a8a8a', '#9a9a9a'],
                        ['#7a7a7a', '#8a8a8a'],
                        ['#6c6c6c', '#7c7c7c']
                    ];
                    color = stones[shade][isTopLeftEdge ? 1 : 0];
                }
            } else if(t === 'sand') {
                color = noise < 0.12 ? '#d3c298' : noise > 0.88 ? '#eadcb8' : '#dfd0a7';
            } else if(t === 'snow') {
                color = noise < 0.12 ? '#dfe6ec' : noise > 0.88 ? '#f7f8f8' : '#edf1f2';
            } else if(t === 'water') {
                color = pick(colors.water, Math.floor(x / 2), Math.floor(y / 2), idx + 29);
                alpha = 0.76;
            } else if(t === 'planks') {
                const board = Math.floor(y / 4);
                const joint = board % 2 === 0 ? 4 : 12;
                color = y % 4 === 0 || (x === joint && y % 4 !== 0)
                    ? '#8c6c3e'
                    : (noise > 0.86 && y % 4 === 2 ? '#b48f5a' : '#a07f4e');
            } else if(t === 'wood_side') {
                const stripe = Math.floor(x / 3) % 3;
                color = ['#4f3c24', '#6b5233', '#7d6240'][stripe];
                if(this.textureNoise(Math.floor(x / 4), Math.floor(y / 4), idx + 23) > 0.91) color = '#4f3c24';
            } else if(t === 'wood_top') {
                const radius = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
                color = radius > 6.5 ? '#4f3c24' :
                    radius > 5.5 ? '#6b5233' :
                    radius > 4 ? '#8c6c3e' :
                    radius > 2.5 ? '#a07f4e' : '#b48f5a';
            } else if(t === 'leaves') {
                const patch = this.textureNoise(Math.floor(x / 2), Math.floor(y / 2), idx + 47);
                const cluster = this.textureNoise(Math.floor(x / 4), Math.floor(y / 4), idx + 59);
                color = cluster > 0.75 ? '#52923a' : patch < 0.22 ? '#2f5f1c' : '#3f7a26';
            } else if(t.startsWith('ore_') && oreColors[t]) {
                color = stoneColor(x, y);
                for(const clump of oreClumps) {
                    for(const [offsetX, offsetY] of clump.pixels) {
                        if(x === clump.x + offsetX && y === clump.y + offsetY) {
                            const highlight = offsetX === 0 && offsetY === 0;
                            color = oreColors[t][highlight ? 1 : 0];
                        }
                    }
                }
            } else if(t === 'bricks') {
                const row = Math.floor(y / 4);
                const joint = (x + (row % 2 ? 4 : 0)) % 8;
                color = y % 4 === 0 || joint === 0
                    ? '#6f706d'
                    : (noise > 0.82 ? '#a44b3d' : noise < 0.18 ? '#7c342c' : '#8f4035');
            } else if(t === 'glass') {
                const edge = x === 0 || x === 15 || y === 0 || y === 15;
                const highlight = x === y || x + y === 15;
                color = edge || highlight ? '#f3fbff' : '#dcecf0';
                alpha = edge ? 0.86 : highlight ? 0.5 : 0.06;
            } else if(t === 'bedrock') {
                color = pick(colors.bedrock, Math.floor(x / 2), Math.floor(y / 2));
            } else if(t === 'obsidian') {
                const band = this.textureNoise(Math.floor(x / 3), Math.floor(y / 3), idx + 71);
                color = band > 0.86 ? '#342145' : band < 0.18 ? '#100b1d' : '#21152f';
            } else if(t === 'zombie_face') {
                color = pick(colors.zombie_face, Math.floor(x / 2), Math.floor(y / 2));
            } else {
                color = pick(colors.stone, x, y);
            }

            paint(x, y, color, alpha);
        }
        this.ctx.globalAlpha = 1;

        let ic=document.createElement('canvas'); ic.width=64; ic.height=64;
        let ictx=ic.getContext('2d'); ictx.imageSmoothingEnabled=false;
        ictx.drawImage(this.cv, cx, cy, s, s, 0, 0, 64, 64);
        return ic.toDataURL();
    }

    drawCrackStage(idx, stage) {
        const x = (idx % this.c) * this.s;
        const y = Math.floor(idx / this.c) * this.s;
        const ctx = this.ctx;
        ctx.clearRect(x, y, this.s, this.s);
        let seed = 5317;
        const random = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        };
        const points = [];
        let px = x + 13 + random() * 6;
        let py = y + 1;
        points.push([px, py]);
        const segments = 2 + stage * 2;
        for(let i = 0; i < segments; i++) {
            px = Math.max(x + 2, Math.min(x + 30, px + (random() - 0.5) * 10));
            py = Math.min(y + 31, py + 3 + random() * 3);
            points.push([px, py]);
        }
        ctx.strokeStyle = '#161616';
        ctx.lineWidth = 2;
        ctx.lineCap = 'square';
        ctx.lineJoin = 'miter';
        ctx.beginPath();
        points.forEach(([pointX, pointY], index) => index ? ctx.lineTo(pointX, pointY) : ctx.moveTo(pointX, pointY));
        ctx.stroke();
        for(let branch = 0; branch < Math.floor((stage + 1) / 3); branch++) {
            const from = points[Math.min(points.length - 2, 1 + branch * 2)];
            const direction = branch % 2 ? 1 : -1;
            seed = 5317 + branch * 97;
            ctx.beginPath();
            ctx.moveTo(from[0], from[1]);
            ctx.lineTo(from[0] + direction * (4 + random() * 5), from[1] + 3 + random() * 4);
            ctx.lineTo(from[0] + direction * (7 + random() * 6), from[1] + 5 + random() * 5);
            ctx.stroke();
        }
    }

    gen() {
        let i=1; const d=(t)=>this.draw(i++,t);
        const tex = [
            null,
            d('grass_top'), d('grass_side'), d('dirt'), d('stone'),
            d('wood_side'), d('wood_top'), d('leaves'), d('sand'),
            d('water'), d('planks'), d('bedrock'), d('cobblestone'),
            d('crafting_table_top'), d('red_flower'), d('yellow_flower'), d('stick'),
            d('apple'), d('rotten_flesh'), d('pickaxe'), d('sword'),
            d('torch'), d('glass'), d('ore_coal'), d('ore_iron'),
            d('ore_diamond'), d('bricks'), d('obsidian'), d('bookshelf'),
            d('steve_face'), d('pig_face'), d('zombie_face'), d('zombie_shirt'),
            d('zombie_pants'), d('axe'), d('snow'), d('cactus'),
            d('chest_front'), d('chest_top'), d('creeper_face'), d('creeper_body'),
            d('ore_gold'), d('stone_pickaxe'), d('stone_sword'), d('porkchop'),
            d('furnace_front'), d('furnace_side'), d('furnace_top'), d('iron_ingot'), d('iron_pickaxe'), d('iron_sword'),
            d('tall_grass'), d('wool'), d('bed_top'), d('bed_side'), d('sheep_face'), d('crafting_table_side')
        ];
        const m=(id,r,l,t,b,f,bk)=>{this.map[id]=[r,l,t,b,f,bk];};
        m(BLOCKS.GRASS,2,2,1,3,2,2);
        m(BLOCKS.DIRT,3,3,3,3,3,3);
        m(BLOCKS.STONE,4,4,4,4,4,4);
        m(BLOCKS.WOOD,5,5,6,6,5,5);
        m(BLOCKS.LEAVES,7,7,7,7,7,7);
        m(BLOCKS.SAND,8,8,8,8,8,8);
        m(BLOCKS.WATER,9,9,9,9,9,9);
        m(BLOCKS.PLANKS,10,10,10,10,10,10);
        m(BLOCKS.BEDROCK,11,11,11,11,11,11);
        m(BLOCKS.COBBLESTONE,12,12,12,12,12,12);
        m(BLOCKS.CRAFTING_TABLE,56,56,13,13,56,56);
        m(BLOCKS.RED_FLOWER,14,14,14,14,14,14);
        m(BLOCKS.YELLOW_FLOWER,15,15,15,15,15,15);
        m(BLOCKS.STICK,16,16,16,16,16,16);
        m(BLOCKS.APPLE,17,17,17,17,17,17);
        m(BLOCKS.ROTTEN_FLESH,18,18,18,18,18,18);
        m(BLOCKS.PICKAXE,19,19,19,19,19,19);
        m(BLOCKS.SWORD,20,20,20,20,20,20);
        m(BLOCKS.TORCH,21,21,21,21,21,21);
        m(BLOCKS.GLASS,22,22,22,22,22,22);
        m(BLOCKS.COAL_ORE,23,23,23,23,23,23);
        m(BLOCKS.IRON_ORE,24,24,24,24,24,24);
        m(BLOCKS.DIAMOND_ORE,25,25,25,25,25,25);
        m(BLOCKS.BRICKS,26,26,26,26,26,26);
        m(BLOCKS.OBSIDIAN,27,27,27,27,27,27);
        m(BLOCKS.BOOKSHELF,28,28,10,10,28,28);
        m(BLOCKS.AXE,34,34,34,34,34,34);
        m(BLOCKS.SNOW,35,35,35,3,35,35);
        m(BLOCKS.CACTUS,36,36,36,36,36,36);
        m(BLOCKS.CHEST,37,37,38,38,37,37);
        m(BLOCKS.GOLD,41,41,41,41,41,41);
        m(BLOCKS.STONE_PICKAXE,42,42,42,42,42,42);
        m(BLOCKS.STONE_SWORD,43,43,43,43,43,43);
        m(BLOCKS.PORKCHOP,44,44,44,44,44,44);
        m(BLOCKS.FURNACE,45,46,47,47,45,46);
        m(BLOCKS.IRON_INGOT,48,48,48,48,48,48);
        m(BLOCKS.IRON_PICKAXE,49,49,49,49,49,49);
        m(BLOCKS.IRON_SWORD,50,50,50,50,50,50);
        m(BLOCKS.TALL_GRASS,51,51,51,51,51,51);
        m(BLOCKS.WOOL,52,52,52,52,52,52);
        m(BLOCKS.BED,54,54,53,54,54,54);

        this.steveUV = 29; this.pigUV = 30; this.zFace = 31; this.zShirt = 32; this.zPants = 33;
        this.creeperFaceUV = 39; this.creeperBodyUV = 40; this.sheepUV = 55;

        Object.keys(BLOCKS).forEach(k=>{
            let id = BLOCKS[k];
            if(id !== 0) {
                const mapped = this.getMap(id);
                this.ui[id] = tex[mapped[0]] || tex[4];
            }
        });
        for(let stage = 0; stage < 10; stage++) this.drawCrackStage(100 + stage, stage);
        this.tex = new THREE.CanvasTexture(this.cv);
        this.tex.magFilter = THREE.NearestFilter;
        this.tex.minFilter = THREE.NearestFilter;
    }
    applyUV(geo, tIdx) {
        let safeIdx = tIdx || 4;
        let ts=1/this.c, tu=(safeIdx%this.c)*ts, tv=1-(Math.floor(safeIdx/this.c)*ts)-ts;
        let uv=geo.attributes.uv;
        for(let i=0;i<uv.count;i++) uv.setXY(i, tu+(uv.getX(i)*ts), tv+(uv.getY(i)*ts));
        uv.needsUpdate=true;
    }
}

class Particles {
    constructor(e) { this.e=e; this.p=[]; this.geo=new THREE.BoxGeometry(0.14,0.14,0.14); }
    spawn(pos, id, count = 7) {
        if(id===0||id===8||(BLOCK_PROPS[id]&&BLOCK_PROPS[id].isItem)) return;
        let ti = this.e.atlas.getMap(id)[0];
        let ts=1/16, tu=(ti%16)*ts, tv=1-(Math.floor(ti/16)*ts)-ts;
        let mat = new THREE.MeshBasicMaterial({ map: this.e.atlas.tex });
        for(let i=0;i<count;i++) {
            let m=new THREE.Mesh(this.geo.clone(),mat); let u=m.geometry.attributes.uv;
            for(let j=0;j<u.count;j++)u.setXY(j,tu+(Math.random()*ts*0.5),tv+(Math.random()*ts*0.5));
            u.needsUpdate=true; m.position.copy(pos).add(new THREE.Vector3(Math.random()*0.6, Math.random()*0.6, Math.random()*0.6));
            m.vel = new THREE.Vector3((Math.random()-0.5)*5, Math.random()*4+2, (Math.random()-0.5)*5);
            m.life = 0.45+Math.random()*0.35; this.e.scene.add(m); this.p.push(m);
        }
    }
    update(dt) {
        for(let i=this.p.length-1; i>=0; i--) {
            let p=this.p[i]; p.life-=dt;
            if(p.life<=0){ this.e.scene.remove(p); p.geometry.dispose(); p.material.dispose(); this.p.splice(i,1); continue; }
            p.vel.y-=20*dt; p.position.addScaledVector(p.vel,dt); p.scale.setScalar(p.life*2.2);
        }
    }
}

class DroppedItems {
    constructor(e) {
        this.e = e;
        this.items = [];
        this._tempVec = new THREE.Vector3();
    }
    getDrop(id) {
        if(id === BLOCKS.TALL_GRASS) return BLOCKS.AIR;
        if(id === BLOCKS.STONE) return BLOCKS.COBBLESTONE;
        if(id === BLOCKS.GRASS) return BLOCKS.DIRT;
        if(id === BLOCKS.LEAVES) return Math.random() < 0.15 ? BLOCKS.APPLE : (Math.random() < 0.15 ? BLOCKS.STICK : BLOCKS.AIR);
        return id;
    }
    spawn(pos, originId, directId = false, count = 1, persistent = false) {
        let id = directId ? originId : this.getDrop(originId);
        if(!id || id === 0 || id === 8) return;
        let isItem = Boolean(BLOCK_PROPS[id] && BLOCK_PROPS[id].isItem);
        let geo = isItem ? new THREE.PlaneGeometry(0.35, 0.35) : new THREE.BoxGeometry(0.28, 0.28, 0.28);
        let tIdx = this.e.atlas.getMap(id)[0];
        this.e.atlas.applyUV(geo, tIdx);
        let mat = new THREE.MeshStandardMaterial({ map: this.e.atlas.tex, transparent: true, alphaTest: 0.1, side: THREE.DoubleSide });
        let mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true;
        let spawnPos = pos.clone().add(this._tempVec.set(0.5, 0.5, 0.5));
        mesh.position.copy(spawnPos);
        this.e.scene.add(mesh);
        this.items.push({ mesh, id, count, pos: spawnPos, vel: new THREE.Vector3((Math.random()-0.5)*3, 4, (Math.random()-0.5)*3), life: persistent ? Infinity : 300, bob: Math.random() * 6 });
    }
    removeAt(index) {
        const { mesh } = this.items[index];
        this.e.scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.items.splice(index, 1);
    }

    move(it, dt) {
        const { pos, vel } = it;
        const world = this.e.world;
        const stepX = vel.x * dt, stepZ = vel.z * dt;
        const canSlide = (x, z) => !BLOCK_PROPS[world.getG(Math.floor(x), Math.floor(pos.y), Math.floor(z))]?.solid;
        if(canSlide(pos.x + stepX, pos.z)) pos.x += stepX;
        else vel.x = 0;
        if(canSlide(pos.x, pos.z + stepZ)) pos.z += stepZ;
        else vel.z = 0;

        vel.y -= 25 * dt;
        const nextY = pos.y + vel.y * dt;
        const x = Math.floor(pos.x), z = Math.floor(pos.z);
        if(vel.y <= 0) {
            const bottom = Math.floor(nextY - 0.1);
            for(let y = Math.floor(pos.y - 0.1); y >= bottom; y--) {
                if(!BLOCK_PROPS[world.getG(x, y, z)]?.solid) continue;
                pos.y = y + 1.1;
                vel.y = 0;
                vel.x *= 0.8;
                vel.z *= 0.8;
                return;
            }
        } else if(BLOCK_PROPS[world.getG(x, Math.floor(nextY + 0.1), z)]?.solid) {
            vel.y = 0;
            return;
        }
        pos.y = nextY;
    }

    update(dt) {
        let pPos = this.e.player.pos;
        for(let i = this.items.length - 1; i >= 0; i--) {
            let it = this.items[i]; it.life -= dt;
            if(it.life <= 0) { this.removeAt(i); continue; }
            if(it.pos.distanceToSquared(pPos) > 64 ** 2) continue;
            this.move(it, dt);
            it.bob += dt * 3; it.mesh.position.set(it.pos.x, it.pos.y + Math.sin(it.bob)*0.06, it.pos.z); it.mesh.rotation.y += dt * 1.5;

            if(it.pos.distanceToSquared(pPos) < 2.8 ** 2) {
                const taken = this.e.player.takeItemStack(it.id, it.count);
                if(taken > 0) {
                    it.count -= taken;
                    if(it.count === 0) this.removeAt(i);
                    this.e.audio.playPop();
                }
            }
        }
    }
}

class Pig {
    constructor(e, pos) {
        this.e = e; this.pos = pos.clone(); this.vel = new THREE.Vector3(); this.hp = 8; this.life = 0; this.dead = false;
        this.box = new THREE.Box3(); this.w = 0.35; this.h = 0.85;
        this.moveDir = new THREE.Vector2(0, 0); this.timer = 0;
        this.group = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: 0xf4a4a4 });
        const mFace = new THREE.MeshStandardMaterial({ map: this.e.atlas.tex });

        this.body = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.55, 0.9), mat);
        this.body.position.set(0, -0.35, 0);
        this.group.add(this.body);

        this.head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mFace);
        this.e.atlas.applyUV(this.head.geometry, this.e.atlas.pigUV);
        this.head.position.set(0, -0.15, 0.55);
        this.group.add(this.head);

        this.legs = [];
        [[-0.2, 0.3], [0.2, 0.3], [-0.2, -0.3], [0.2, -0.3]].forEach(([lx, lz]) => {
            let leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.35, 0.18), mat);
            leg.position.set(lx, -0.72, lz);
            this.group.add(leg);
            this.legs.push(leg);
        });

        this.group.children.forEach(c => c.castShadow = true);
        this.e.scene.add(this.group);
        this._tempMin = new THREE.Vector3(); this._tempMax = new THREE.Vector3();
    }
    chkCol(box) {
        let mx=Math.floor(box.min.x), mX=Math.floor(box.max.x), my=Math.floor(box.min.y), mY=Math.floor(box.max.y), mz=Math.floor(box.min.z), mZ=Math.floor(box.max.z);
        for(let y=my;y<=mY;y++) for(let z=mz;z<=mZ;z++) for(let x=mx;x<=mX;x++){
            let v=this.e.world.getG(x,y,z);
            if(v!==0 && v!==8 && BLOCK_PROPS[v] && BLOCK_PROPS[v].solid) return true;
        }
        return false;
    }
    dmg(a) {
        if(this.dead) return;
        this.hp -= a;
        this.e.audio.playPig();
        this.group.children.forEach(c => c.material.color.setHex(0xff6666));
        this.vel.y = 4.5;
        setTimeout(() => { if(!this.dead) this.group.children.forEach(c => c.material.color.setHex(0xffffff)); }, 200);
        if(this.hp <= 0) {
            this.dead = true;
            this.group.rotation.z = Math.PI / 2;
            this.e.drops.spawn(this.pos, BLOCKS.PORKCHOP, true);
            setTimeout(() => this.e.mobs.remove(this), 1000);
        }
    }
    update(dt) {
        if(this.dead) return;
        this.life += dt;
        this.timer -= dt;
        if(this.timer <= 0) {
            this.timer = 2 + Math.random() * 4;
            if(Math.random() < 0.6) {
                let ang = Math.random() * Math.PI * 2;
                this.moveDir.set(Math.cos(ang), Math.sin(ang));
                this.group.rotation.y = Math.atan2(this.moveDir.x, this.moveDir.y);
            } else {
                this.moveDir.set(0, 0);
            }
        }
        this.vel.y -= 30 * dt;
        this.vel.x += (this.moveDir.x * 1.6 - this.vel.x) * 4 * dt;
        this.vel.z += (this.moveDir.y * 1.6 - this.vel.z) * 4 * dt;

        const rA = (ax) => {
            this.pos[ax] += this.vel[ax] * dt;
            this._tempMin.set(this.pos.x - this.w, this.pos.y - this.h, this.pos.z - this.w);
            this._tempMax.set(this.pos.x + this.w, this.pos.y + 0.1, this.pos.z + this.w);
            this.box.set(this._tempMin, this._tempMax);
            if(this.chkCol(this.box)) {
                this.pos[ax] -= this.vel[ax] * dt;
                if(ax === 'y' && this.vel.y < 0) this.vel.y = 0;
                else { this.vel[ax] = 0; if(ax !== 'y') this.vel.y = 7.5; }
            }
        };
        rA('x'); rA('z'); rA('y');

        if(this.moveDir.lengthSq() > 0.05) {
            let s = Math.sin(this.life * 8) * 0.45;
            this.legs[0].rotation.x = s; this.legs[3].rotation.x = s;
            this.legs[1].rotation.x = -s; this.legs[2].rotation.x = -s;
        }
        this.group.position.copy(this.pos);
    }
}

class Sheep extends Pig {
    constructor(e, pos) {
        super(e, pos);
        this.w = 0.42;
        this.h = 0.95;
        const oldBodyMaterial = this.body.material;
        const oldFaceMaterial = this.head.material;
        const woolMaterial = new THREE.MeshStandardMaterial({ map: this.e.atlas.tex });
        const legMaterial = new THREE.MeshStandardMaterial({ color: 0xb7ad9c });
        const faceMaterial = new THREE.MeshStandardMaterial({ map: this.e.atlas.tex });

        this.body.geometry.dispose();
        this.body.geometry = new THREE.BoxGeometry(0.78, 0.66, 1.02);
        this.e.atlas.applyUV(this.body.geometry, 52);
        this.body.material = woolMaterial;
        this.body.position.set(0, -0.35, -0.02);

        this.e.atlas.applyUV(this.head.geometry, this.e.atlas.sheepUV);
        this.head.material = faceMaterial;
        this.head.position.set(0, -0.12, 0.61);
        this.head.scale.set(0.94, 0.94, 0.94);
        this.legs.forEach(leg => { leg.material = legMaterial; });

        for(const [x, y, z] of [
            [-0.32, -0.18, -0.3], [0.32, -0.18, -0.3],
            [-0.34, -0.22, 0], [0.34, -0.22, 0],
            [-0.28, -0.16, 0.28], [0.28, -0.16, 0.28],
            [0, -0.02, -0.38]
        ]) {
            const tuftGeometry = new THREE.BoxGeometry(0.28, 0.28, 0.28);
            this.e.atlas.applyUV(tuftGeometry, 52);
            const tuft = new THREE.Mesh(tuftGeometry, woolMaterial);
            tuft.position.set(x, y, z);
            tuft.castShadow = true;
            this.group.add(tuft);
        }

        oldBodyMaterial.dispose();
        oldFaceMaterial.dispose();
        this.group.children.forEach(child => {
            child.userData.baseColor = child.material.color.getHex();
        });
    }

    dmg(amount) {
        if(this.dead) return;
        this.hp -= amount;
        this.e.audio.playSheep();
        this.group.children.forEach(child => child.material.color.setHex(0xff7777));
        this.vel.y = 4.5;
        setTimeout(() => {
            if(!this.dead) this.group.children.forEach(child => child.material.color.setHex(child.userData.baseColor));
        }, 200);
        if(this.hp <= 0) {
            this.dead = true;
            this.group.rotation.z = Math.PI / 2;
            this.e.drops.spawn(this.pos, BLOCKS.WOOL, true, 1 + Math.floor(Math.random() * 2));
            setTimeout(() => this.e.mobs.remove(this), 1000);
        }
    }
}

class Zombie {
    constructor(e, pos) {
        this.e = e; this.pos = pos.clone(); this.vel = new THREE.Vector3(); this.hp = 14; this.life = 0; this.dead = false; this.box = new THREE.Box3(); this.w = 0.3; this.h = 1.6;
        this.sunburnTimer = 0;
        this.group = new THREE.Group();
        const mF = new THREE.MeshStandardMaterial({map:this.e.atlas.tex}), mS = new THREE.MeshStandardMaterial({map:this.e.atlas.tex}), mP = new THREE.MeshStandardMaterial({map:this.e.atlas.tex});
        this.head = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.5,0.5), mF); this.e.atlas.applyUV(this.head.geometry, this.e.atlas.zFace); this.head.position.y=0.25; this.group.add(this.head);
        this.body = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.75,0.25), mS); this.e.atlas.applyUV(this.body.geometry, this.e.atlas.zShirt); this.body.position.y=-0.375; this.group.add(this.body);
        this.aL = new THREE.Mesh(new THREE.BoxGeometry(0.25,0.75,0.25), mS); this.e.atlas.applyUV(this.aL.geometry, this.e.atlas.zShirt); this.aL.position.set(0.375,-0.1,0.2); this.aL.rotation.x = -Math.PI/2; this.group.add(this.aL);
        this.aR = new THREE.Mesh(new THREE.BoxGeometry(0.25,0.75,0.25), mS); this.e.atlas.applyUV(this.aR.geometry, this.e.atlas.zShirt); this.aR.position.set(-0.375,-0.1,0.2); this.aR.rotation.x = -Math.PI/2; this.group.add(this.aR);
        this.lL = new THREE.Mesh(new THREE.BoxGeometry(0.25,0.75,0.25), mP); this.e.atlas.applyUV(this.lL.geometry, this.e.atlas.zPants); this.lL.position.set(0.125,-1.125,0); this.group.add(this.lL);
        this.lR = new THREE.Mesh(new THREE.BoxGeometry(0.25,0.75,0.25), mP); this.e.atlas.applyUV(this.lR.geometry, this.e.atlas.zPants); this.lR.position.set(-0.125,-1.125,0); this.group.add(this.lR);
        this.group.children.forEach(c => { c.castShadow=true; }); this.e.scene.add(this.group);

        this._tempDir = new THREE.Vector3();
        this._tempMin = new THREE.Vector3();
        this._tempMax = new THREE.Vector3();
    }
    chkCol(box) { let mx=Math.floor(box.min.x), mX=Math.floor(box.max.x), my=Math.floor(box.min.y), mY=Math.floor(box.max.y), mz=Math.floor(box.min.z), mZ=Math.floor(box.max.z); for(let y=my;y<=mY;y++) for(let z=mz;z<=mZ;z++) for(let x=mx;x<=mX;x++){ let v=this.e.world.getG(x,y,z); if(v!==0 && v!==8 && BLOCK_PROPS[v] && BLOCK_PROPS[v].solid) return true; } return false; }
    dmg(a, knock = true) {
        if(this.dead) return; this.hp-=a; this.e.audio.playZombie();
        this.group.children.forEach(c => c.material.color.setHex(0xff7777));
        if(knock) {
            this.e.player.cam.getWorldDirection(this._tempDir); this.vel.x = this._tempDir.x * 7; this.vel.z = this._tempDir.z * 7; this.vel.y = 5;
        }
        setTimeout(()=>{ if(!this.dead) this.group.children.forEach(c => c.material.color.setHex(0xffffff)); }, 200);
        if(this.hp<=0) {
            this.dead=true; this.group.rotation.z = Math.PI/2; this.group.position.y -= 0.5;
            XboxAchv.unlock('Monster Hunter');
            setTimeout(() => this.e.mobs.remove(this), 1500);
            if(this.e.drops) this.e.drops.spawn(this.pos, BLOCKS.ROTTEN_FLESH, true);
        }
    }
    update(dt) {
        if(this.dead) return; this.life += dt;
        this._tempDir.copy(this.e.player.pos).sub(this.pos);
        let dist = this._tempDir.length(); this.vel.y -= 30 * dt;

        if(dist < 18 && dist > 1.0) {
            this._tempDir.y = 0; this._tempDir.normalize();
            this.vel.x += (this._tempDir.x * 2.6 - this.vel.x) * 5 * dt;
            this.vel.z += (this._tempDir.z * 2.6 - this.vel.z) * 5 * dt;
            this.group.rotation.y = Math.atan2(this._tempDir.x, this._tempDir.z);
        } else {
            this.vel.x *= 0.9; this.vel.z *= 0.9;
        }

        if(dist < 1.35 && this.life > 1.0) { this.e.player.dmg(2); this.life = 0; }

        const rA=(ax)=>{
            this.pos[ax]+=this.vel[ax]*dt;
            this._tempMin.set(this.pos.x-this.w, this.pos.y-this.h, this.pos.z-this.w);
            this._tempMax.set(this.pos.x+this.w, this.pos.y+0.1, this.pos.z+this.w);
            this.box.set(this._tempMin, this._tempMax);
            if(this.chkCol(this.box)){
                this.pos[ax]-=this.vel[ax]*dt;
                if(ax==='y'&&this.vel.y<0){ this.vel.y=0; if(dist<18 && (Math.abs(this.vel.x)<0.2 || Math.abs(this.vel.z)<0.2)) this.vel.y=8; }
                else this.vel[ax]=0;
            }
        };
        rA('x');rA('z');rA('y');
        if(Math.abs(this.vel.x)>0.1 || Math.abs(this.vel.z)>0.1) { let wc=this.life*8; this.lL.rotation.x=Math.sin(wc)*0.5; this.lR.rotation.x=-Math.sin(wc)*0.5; } this.group.position.copy(this.pos);
    }
}

class Creeper {
    constructor(e, pos) {
        this.e = e; this.pos = pos.clone(); this.vel = new THREE.Vector3(); this.hp = 12; this.dead = false;
        this.box = new THREE.Box3(); this.w = 0.3; this.h = 1.25;
        this.fuse = 0; this.fusing = false; this.life = 0;
        this.group = new THREE.Group();

        const mFace = new THREE.MeshStandardMaterial({map:this.e.atlas.tex});
        const mBody = new THREE.MeshStandardMaterial({map:this.e.atlas.tex});

        this.head = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.5,0.5), mFace);
        this.e.atlas.applyUV(this.head.geometry, this.e.atlas.creeperFaceUV);
        this.head.position.y = 0.25;
        this.group.add(this.head);

        this.body = new THREE.Mesh(new THREE.BoxGeometry(0.45,0.75,0.28), mBody);
        this.e.atlas.applyUV(this.body.geometry, this.e.atlas.creeperBodyUV);
        this.body.position.y = -0.375;
        this.group.add(this.body);

        this.l1 = new THREE.Mesh(new THREE.BoxGeometry(0.22,0.38,0.22), mBody);
        this.e.atlas.applyUV(this.l1.geometry, this.e.atlas.creeperBodyUV);
        this.l1.position.set(0.14,-0.95,0.2); this.group.add(this.l1);

        this.l2 = new THREE.Mesh(new THREE.BoxGeometry(0.22,0.38,0.22), mBody);
        this.e.atlas.applyUV(this.l2.geometry, this.e.atlas.creeperBodyUV);
        this.l2.position.set(-0.14,-0.95,0.2); this.group.add(this.l2);

        this.l3 = new THREE.Mesh(new THREE.BoxGeometry(0.22,0.38,0.22), mBody);
        this.e.atlas.applyUV(this.l3.geometry, this.e.atlas.creeperBodyUV);
        this.l3.position.set(0.14,-0.95,-0.2); this.group.add(this.l3);

        this.l4 = new THREE.Mesh(new THREE.BoxGeometry(0.22,0.38,0.22), mBody);
        this.e.atlas.applyUV(this.l4.geometry, this.e.atlas.creeperBodyUV);
        this.l4.position.set(-0.14,-0.95,-0.2); this.group.add(this.l4);

        this.group.children.forEach(c => { c.castShadow=true; });
        this.e.scene.add(this.group);

        this._tempDir = new THREE.Vector3();
        this._tempMin = new THREE.Vector3();
        this._tempMax = new THREE.Vector3();
    }

    chkCol(box) {
        let mx=Math.floor(box.min.x), mX=Math.floor(box.max.x), my=Math.floor(box.min.y), mY=Math.floor(box.max.y), mz=Math.floor(box.min.z), mZ=Math.floor(box.max.z);
        for(let y=my;y<=mY;y++) for(let z=mz;z<=mZ;z++) for(let x=mx;x<=mX;x++){
            let v=this.e.world.getG(x,y,z);
            if(v!==0 && v!==8 && BLOCK_PROPS[v] && BLOCK_PROPS[v].solid) return true;
        }
        return false;
    }

    dmg(a) {
        if(this.dead) return;
        this.hp -= a;
        this.e.audio.playHit();
        this.group.children.forEach(c => c.material.color.setHex(0xff7777));
        this.e.player.cam.getWorldDirection(this._tempDir);
        this.vel.x = this._tempDir.x * 6.5;
        this.vel.z = this._tempDir.z * 6.5;
        this.vel.y = 4.5;
        setTimeout(() => { if(!this.dead) this.group.children.forEach(c => c.material.color.setHex(0xffffff)); }, 200);
        if(this.hp <= 0) {
            this.dead = true;
            this.group.rotation.z = Math.PI / 2;
            XboxAchv.unlock('Monster Hunter');
            setTimeout(() => this.e.mobs.remove(this), 1200);
            if(this.e.drops) this.e.drops.spawn(this.pos, BLOCKS.COAL_ORE, true);
        }
    }

    explode() {
        if(this.dead) return;
        this.dead = true;
        this.e.audio.playExplosion();
        this.e.particles.spawn(this.pos, BLOCKS.GRASS, 24);
        let cx = Math.floor(this.pos.x), cy = Math.floor(this.pos.y), cz = Math.floor(this.pos.z);
        for(let dx=-2; dx<=2; dx++) for(let dy=-2; dy<=2; dy++) for(let dz=-2; dz<=2; dz++) {
            if(dx*dx + dy*dy + dz*dz <= 5) {
                let id = this.e.world.getG(cx+dx, cy+dy, cz+dz);
                if(id !== BLOCKS.AIR && id !== BLOCKS.BEDROCK && id !== BLOCKS.WATER) {
                    this.e.world.setG(cx+dx, cy+dy, cz+dz, BLOCKS.AIR);
                }
            }
        }
        let pDist = this.pos.distanceTo(this.e.player.pos);
        if(pDist < 5.5) {
            this.e.player.dmg(Math.max(2, Math.round((5.5 - pDist) * 2.2)));
        }
        this.e.mobs.remove(this);
    }

    update(dt) {
        if(this.dead) return;
        this.life += dt;
        this._tempDir.copy(this.e.player.pos).sub(this.pos);
        let dist = this._tempDir.length();
        this.vel.y -= 30 * dt;

        if(dist < 3.4) {
            if(!this.fusing) {
                this.fusing = true;
                this.e.audio.playFuse();
                showToast("Sssssss! Creeper prestes a explodir!");
            }
            this.fuse += dt;
            let pulse = 1 + Math.sin(this.fuse * 28) * 0.14;
            this.group.scale.set(pulse, 1 + this.fuse * 0.15, pulse);
            let flash = Math.floor(this.fuse * 14) % 2 === 0 ? 0xffffff : 0x88ff88;
            this.group.children.forEach(c => c.material.color.setHex(flash));
            this.vel.x *= 0.8; this.vel.z *= 0.8;
            if(this.fuse >= 1.45) {
                this.explode();
                return;
            }
        } else {
            this.fuse = Math.max(0, this.fuse - dt * 2);
            if(this.fusing) {
                this.fusing = false;
                this.group.scale.set(1, 1, 1);
                this.group.children.forEach(c => c.material.color.setHex(0xffffff));
            }
            if(dist < 16) {
                this._tempDir.y = 0; this._tempDir.normalize();
                this.vel.x += (this._tempDir.x * 2.4 - this.vel.x) * 5 * dt;
                this.vel.z += (this._tempDir.z * 2.4 - this.vel.z) * 5 * dt;
                this.group.rotation.y = Math.atan2(this._tempDir.x, this._tempDir.z);
            } else {
                this.vel.x *= 0.9; this.vel.z *= 0.9;
            }
        }

        const rA = (ax) => {
            this.pos[ax] += this.vel[ax] * dt;
            this._tempMin.set(this.pos.x - this.w, this.pos.y - this.h, this.pos.z - this.w);
            this._tempMax.set(this.pos.x + this.w, this.pos.y + 0.1, this.pos.z + this.w);
            this.box.set(this._tempMin, this._tempMax);
            if(this.chkCol(this.box)) {
                this.pos[ax] -= this.vel[ax] * dt;
                if(ax === 'y' && this.vel.y < 0) {
                    this.vel.y = 0;
                    if(dist < 16 && (Math.abs(this.vel.x) < 0.2 || Math.abs(this.vel.z) < 0.2)) this.vel.y = 8;
                } else {
                    this.vel[ax] = 0;
                }
            }
        };
        rA('x'); rA('z'); rA('y');

        if(Math.abs(this.vel.x) > 0.1 || Math.abs(this.vel.z) > 0.1) {
            let wc = this.life * 9;
            this.l1.rotation.x = Math.sin(wc) * 0.5;
            this.l4.rotation.x = Math.sin(wc) * 0.5;
            this.l2.rotation.x = -Math.sin(wc) * 0.5;
            this.l3.rotation.x = -Math.sin(wc) * 0.5;
        }
        this.group.position.copy(this.pos);
    }
}

class MobManager {
    constructor(e) {
        this.e = e;
        this.list = [];
        this.spawnTimer = 8;
    }
    spawnInitial() {
        this.spawnNear(18, 12, 'pig');
        this.spawnNear(24, -10, 'pig');
        this.spawnNear(-12, 8, 'sheep');
        this.spawnNear(8, -14, 'sheep');
        this.spawnNear(-16, 18, 'zombie');
        this.spawnNear(28, 22, 'creeper');
    }
    spawnNear(x, z, type) {
        let y = this.e.world.getSurfaceY(x, z) + 2;
        let pos = new THREE.Vector3(x + 0.5, y, z + 0.5);
        if(type === 'pig') this.list.push(new Pig(this.e, pos));
        else if(type === 'sheep') this.list.push(new Sheep(this.e, pos));
        else if(type === 'zombie') this.list.push(new Zombie(this.e, pos));
        else if(type === 'creeper') this.list.push(new Creeper(this.e, pos));
    }
    remove(mob) {
        const idx = this.list.indexOf(mob);
        if(idx === -1) return;
        this.list.splice(idx, 1);
        this.e.scene.remove(mob.group);
        const materials = new Set();
        mob.group.traverse(node => {
            if(!node.isMesh) return;
            node.geometry.dispose();
            materials.add(node.material);
        });
        for(const material of materials) material.dispose();
    }
    update(dt) {
        const player = this.e.player.pos;
        for(let i = this.list.length - 1; i >= 0; i--) {
            const mob = this.list[i];
            const dx = mob.pos.x - player.x, dz = mob.pos.z - player.z;
            if(dx * dx + dz * dz > 64 ** 2) this.remove(mob);
            else {
                if(mob instanceof Zombie) {
                    if(this.e.daylight > 0.6 && this.e.weather === 'clear') {
                        const x = Math.floor(mob.pos.x), z = Math.floor(mob.pos.z);
                        let exposed = true;
                        for(let y = Math.floor(mob.pos.y + mob.h); y < CONFIG.CHUNK_HEIGHT; y++) {
                            const id = this.e.world.getG(x, y, z);
                            if(BLOCK_PROPS[id]?.solid) {
                                exposed = false;
                                break;
                            }
                        }
                        if(exposed) {
                            mob.sunburnTimer += dt;
                            while(mob.sunburnTimer >= 1 && !mob.dead) {
                                mob.sunburnTimer -= 1;
                                mob.dmg(1, false);
                            }
                        } else {
                            mob.sunburnTimer = 0;
                        }
                    } else {
                        mob.sunburnTimer = 0;
                    }
                }
                mob.update(dt);
            }
        }
        this.spawnTimer -= dt;
        if(this.spawnTimer <= 0 && this.list.length < 12) {
            this.spawnTimer = this.e.isNight ? 4 : 8;
            let ang = Math.random() * Math.PI * 2;
            let dist = 16 + Math.random() * 14;
            let sx = Math.floor(this.e.player.pos.x + Math.cos(ang) * dist);
            let sz = Math.floor(this.e.player.pos.z + Math.sin(ang) * dist);
            let r = Math.random();
            let type = this.e.isNight
                ? (r < 0.5 ? 'zombie' : 'creeper')
                : (r < 0.55 ? (Math.random() < 0.5 ? 'pig' : 'sheep') : (r < 0.8 ? 'zombie' : 'creeper'));
            this.spawnNear(sx, sz, type);
        }
    }
}

const BLOCK_FACES = [
    { dir: [ 1,  0,  0], corners: [[1,0,1],[1,0,0],[1,1,0],[1,1,1]], shade: 0.86 },
    { dir: [-1,  0,  0], corners: [[0,0,0],[0,0,1],[0,1,1],[0,1,0]], shade: 0.86 },
    { dir: [ 0,  1,  0], corners: [[0,1,1],[1,1,1],[1,1,0],[0,1,0]], shade: 1.00 },
    { dir: [ 0, -1,  0], corners: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]], shade: 0.65 },
    { dir: [ 0,  0,  1], corners: [[0,0,1],[1,0,1],[1,1,1],[0,1,1]], shade: 0.92 },
    { dir: [ 0,  0, -1], corners: [[1,0,0],[0,0,0],[0,1,0],[1,1,0]], shade: 0.92 }
];

const SHADER_UNIFORMS = {
    uTime: { value: 0 },
    uWave: { value: 1 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uCamPos: { value: new THREE.Vector3() },
    uSkyColor: { value: new THREE.Color(0x78a7ff) },
    uDaylight: { value: 1 }
};

const installWaveShader = (material, waterMaterial = false) => {
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, SHADER_UNIFORMS);
        shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
            attribute float aWave;
            varying float vWave;
            varying vec3 vWorldPos;
            uniform float uTime;
            uniform float uWave;`);
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
            vWave = aWave;
            vec3 waveWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
            float leafWave = step(0.5, aWave) * (1.0 - step(1.5, aWave));
            float flowerWave = step(1.5, aWave) * (1.0 - step(2.5, aWave));
            float foliageWave = leafWave + flowerWave;
            float foliageSpeed = mix(1.7, 2.6, flowerWave);
            float foliagePhase = uTime * foliageSpeed + waveWorldPos.x * 0.6 + waveWorldPos.z * 0.45;
            float foliageSize = mix(0.035, 0.08, flowerWave);
            transformed.x += uWave * foliageWave * foliageSize * sin(foliagePhase);
            transformed.z += uWave * foliageWave * foliageSize * 0.6 * cos(foliagePhase * 0.85);
            transformed.y += uWave * foliageWave * 0.018 * sin(uTime * 1.6 + waveWorldPos.x * 0.5);
            float waterTop = step(3.5, aWave);
            transformed.y += uWave * waterTop * ((sin(uTime * 1.8 + waveWorldPos.x * 0.9) + cos(uTime * 1.3 + waveWorldPos.z * 1.1)) * 0.035 - 0.03);
            vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
            varying float vWave;
            varying vec3 vWorldPos;
            uniform float uTime;
            uniform float uWave;
            uniform vec3 uSunDir;
            uniform vec3 uCamPos;
            uniform vec3 uSkyColor;
            uniform float uDaylight;`);
        if(waterMaterial) {
            shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `float waterAmount = step(2.5, vWave) * uWave;
            if(waterAmount > 0.0) {
                vec3 viewDirection = normalize(uCamPos - vWorldPos);
                vec3 perturbedNormal = normalize(vec3(
                    sin(uTime * 1.7 + vWorldPos.x * 0.72 + vWorldPos.z * 0.34) * 0.16,
                    1.0,
                    cos(uTime * 1.35 + vWorldPos.z * 0.78 - vWorldPos.x * 0.28) * 0.16
                ));
                float topSurface = step(3.5, vWave);
                float grazing = 1.0 - max(dot(viewDirection, perturbedNormal), 0.0);
                float fresnel = pow(grazing, 2.2);
                vec3 deepWater = gl_FragColor.rgb * 0.16 + vec3(0.004, 0.075, 0.13);
                vec3 reflectedSky = mix(deepWater, uSkyColor, min(fresnel * 0.92, 0.88));
                gl_FragColor.rgb = mix(gl_FragColor.rgb, reflectedSky, waterAmount * 0.96);
                float rippleA = smoothstep(0.92, 0.998, sin(vWorldPos.x * 4.2 + vWorldPos.z * 2.5 + uTime * 2.2));
                float rippleB = smoothstep(0.94, 0.999, cos(vWorldPos.z * 5.1 - vWorldPos.x * 3.0 - uTime * 1.65));
                float rippleHighlights = (rippleA * 0.24 + rippleB * 0.18) * topSurface;
                gl_FragColor.rgb += vec3(0.06, 0.32, 0.39) * rippleHighlights * waterAmount;
                vec3 reflectedSun = reflect(-normalize(uSunDir), perturbedNormal);
                float sunAlignment = max(dot(reflectedSun, viewDirection), 0.0);
                float lowSun = 1.0 - smoothstep(0.18, 0.72, abs(uSunDir.y));
                vec2 sunAxis = normalize(uSunDir.xz + vec2(0.0001));
                float glintTrail = smoothstep(0.88, 0.998, sin(dot(vWorldPos.xz, sunAxis) * 13.0 + uTime * 4.2));
                float sunGlint = (pow(sunAlignment, 96.0) * 1.8 + pow(sunAlignment, 14.0) * glintTrail * 0.72) *
                    lowSun * uDaylight * topSurface;
                gl_FragColor.rgb += vec3(1.0, 0.96, 0.78) * sunGlint * waterAmount;
                gl_FragColor.a = mix(gl_FragColor.a, mix(0.68, 0.94, fresnel), waterAmount);
            }
            #include <fog_fragment>`);
        }
    };
    material.customProgramCacheKey = () => waterMaterial ? 'behemoth-water-wave-v1' : 'behemoth-foliage-wave-v1';
};

class VoxelWorld {
    constructor(e) {
        this.e = e;
        this.chunks = new Map();
        this.edits = new Map();
        this.meshes = new Map();
        this.dirty = new Set();
        this.surfaceHeightCache = new Map();
        this.surfaceCacheVersion = 0;
        this.torchesByChunk = new Map();
        this.chunkQueue = [];
        this.queuedChunks = new Set();
        this.center = null;
        this.starterLoot = new Map(STARTER_LOOT);
        this.matOpaque = new THREE.MeshStandardMaterial({
            map: this.e.atlas.tex,
            roughness: 0.9,
            metalness: 0.05,
            vertexColors: true
        });
        this.matTrans = new THREE.MeshStandardMaterial({
            map: this.e.atlas.tex,
            transparent: true,
            alphaTest: 0.15,
            side: THREE.DoubleSide,
            roughness: 0.85,
            vertexColors: true
        });
        installWaveShader(this.matOpaque);
        installWaveShader(this.matTrans, true);
    }

    key(cx, cz) { return `${cx},${cz}`; }

    getBiome(wx, wz) {
        if(wx >= -2 && wx <= 18 && wz >= -2 && wz <= 18) return 'plains';
        let temp = tempGen.fBm(wx, wz, 2, 0.015);
        let heightMod = bGen.fBm(wx, wz, 3, 0.02);
        if(temp > 0.22) return 'desert';
        if(temp < -0.22) return 'snow';
        if(heightMod > 0.25) return 'mountains';
        return 'plains';
    }

    getTerrainHeight(wx, wz, biome) {
        let n = nGen.fBm(wx, wz, 3, 0.025);
        let base = 22 + Math.floor(n * 9);
        if(biome === 'mountains') base += Math.floor(Math.max(0, bGen.fBm(wx, wz, 2, 0.03)) * 18);
        if(biome === 'desert') base = 21 + Math.floor(n * 4);
        // Aplanar zona do Forte Inicial (0..16, 0..16)
        if(wx >= -2 && wx <= 18 && wz >= -2 && wz <= 18) return 22;
        return Math.max(6, Math.min(CONFIG.CHUNK_HEIGHT - 10, base));
    }

    generateChunk(cx, cz) {
        const S = CONFIG.CHUNK_SIZE, H = CONFIG.CHUNK_HEIGHT;
        const data = new Uint8Array(S * H * S);
        const idx = (x, y, z) => x + z * S + y * S * S;

        for(let x = 0; x < S; x++) {
            for(let z = 0; z < S; z++) {
                let wx = cx * S + x, wz = cz * S + z;
                let biome = this.getBiome(wx, wz);
                let h = this.getTerrainHeight(wx, wz, biome);

                for(let y = 0; y < H; y++) {
                    if(y === 0) {
                        data[idx(x, y, z)] = BLOCKS.BEDROCK;
                    } else if(y < h - 3) {
                        let r = Math.abs(Math.sin(wx * 12.9898 + y * 78.233 + wz * 37.719));
                        if(y < 10 && r > 0.985) data[idx(x, y, z)] = BLOCKS.DIAMOND_ORE;
                        else if(y < 16 && r > 0.97) data[idx(x, y, z)] = BLOCKS.GOLD;
                        else if(y < 22 && r > 0.95) data[idx(x, y, z)] = BLOCKS.IRON_ORE;
                        else if(r > 0.93) data[idx(x, y, z)] = BLOCKS.COAL_ORE;
                        else data[idx(x, y, z)] = BLOCKS.STONE;
                    } else if(y < h) {
                        data[idx(x, y, z)] = biome === 'desert' ? BLOCKS.SAND : BLOCKS.DIRT;
                    } else if(y === h) {
                        if(h < CONFIG.WATER_LEVEL) data[idx(x, y, z)] = BLOCKS.SAND;
                        else if(biome === 'desert') data[idx(x, y, z)] = BLOCKS.SAND;
                        else if(biome === 'snow') data[idx(x, y, z)] = BLOCKS.SNOW;
                        else if(biome === 'mountains' && h > 31) data[idx(x, y, z)] = BLOCKS.STONE;
                        else data[idx(x, y, z)] = BLOCKS.GRASS;
                    } else if(y <= CONFIG.WATER_LEVEL) {
                        data[idx(x, y, z)] = BLOCKS.WATER;
                    }
                }

                // Vegetação procedural fora do forte
                let inFort = (wx >= 1 && wx <= 15 && wz >= 1 && wz <= 15);
                if(!inFort && h > CONFIG.WATER_LEVEL && h < H - 8) {
                    let hash = Math.abs(Math.sin(wx * 19.19 + wz * 73.13));
                    if(biome === 'plains' || biome === 'snow') {
                        if(hash > 0.985 && x >= 2 && x <= S - 3 && z >= 2 && z <= S - 3) {
                            // Árvore
                            let th = 4 + (Math.floor(hash * 100) % 2);
                            for(let ty = 1; ty <= th; ty++) data[idx(x, h + ty, z)] = BLOCKS.WOOD;
                            for(let lx = -2; lx <= 2; lx++) for(let lz = -2; lz <= 2; lz++) for(let ly = th - 1; ly <= th + 1; ly++) {
                                if(Math.abs(lx) + Math.abs(lz) + Math.abs(ly - th) <= 3 && data[idx(x + lx, h + ly, z + lz)] === 0) {
                                    data[idx(x + lx, h + ly, z + lz)] = BLOCKS.LEAVES;
                                }
                            }
                        } else if(biome === 'plains' && hash > 0.94 && hash < 0.96) {
                            data[idx(x, h + 1, z)] = hash > 0.95 ? BLOCKS.RED_FLOWER : BLOCKS.YELLOW_FLOWER;
                        }
                    } else if(biome === 'desert' && hash > 0.988) {
                        data[idx(x, h + 1, z)] = BLOCKS.CACTUS;
                        data[idx(x, h + 2, z)] = BLOCKS.CACTUS;
                    }
                }
                let tallGrassHash = Math.sin(wx * 127.1 + wz * 311.7) * 43758.5453;
                tallGrassHash -= Math.floor(tallGrassHash);
                const insideTallGrassFort = wx >= -2 && wx <= 18 && wz >= -2 && wz <= 18;
                if(biome === 'plains' && data[idx(x, h, z)] === BLOCKS.GRASS &&
                   h > CONFIG.WATER_LEVEL && h < H - 8 && !insideTallGrassFort &&
                   data[idx(x, h + 1, z)] === BLOCKS.AIR && tallGrassHash < 0.12) {
                    data[idx(x, h + 1, z)] = BLOCKS.TALL_GRASS;
                }
            }
        }

        // Construir Forte Clássico Tutorial Xbox 360 no chunk (0, 0)
        if(cx === 0 && cz === 0) {
            const baseH = 22;
            for(let fx = 3; fx <= 13; fx++) {
                for(let fz = 3; fz <= 13; fz++) {
                    data[idx(fx, baseH, fz)] = BLOCKS.COBBLESTONE;
                    if(fx === 3 || fx === 13 || fz === 3 || fz === 13) {
                        // Entrada aberta no lado sul (z=13, x=8)
                        if(!(fz === 13 && (fx === 7 || fx === 8 || fx === 9))) {
                            data[idx(fx, baseH + 1, fz)] = BLOCKS.PLANKS;
                            if((fx + fz) % 2 === 0) data[idx(fx, baseH + 2, fz)] = BLOCKS.COBBLESTONE;
                        }
                    }
                }
            }
            // Baú Inicial, Bancada de Trabalho e Tochas no Forte
            data[idx(STARTER_CHEST.x, STARTER_CHEST.y, STARTER_CHEST.z)] = BLOCKS.CHEST;
            data[idx(6, baseH + 1, 5)] = BLOCKS.CRAFTING_TABLE;
            data[idx(10, baseH + 1, 5)] = BLOCKS.BOOKSHELF;
            data[idx(4, baseH + 2, 4)] = BLOCKS.TORCH;
            data[idx(12, baseH + 2, 4)] = BLOCKS.TORCH;
            data[idx(6, baseH + 2, 13)] = BLOCKS.TORCH;
            data[idx(10, baseH + 2, 13)] = BLOCKS.TORCH;
        }

        const key = this.key(cx, cz);
        for(const [index, id] of this.edits.get(key) ?? []) data[index] = id;
        this.chunks.set(key, data);
        return data;
    }

    getChunk(cx, cz) {
        return this.chunks.get(this.key(cx, cz)) ?? this.generateChunk(cx, cz);
    }

    getG(wx, wy, wz) {
        if(wy < 0 || wy >= CONFIG.CHUNK_HEIGHT) return BLOCKS.AIR;
        const S = CONFIG.CHUNK_SIZE;
        const cx = Math.floor(wx / S), cz = Math.floor(wz / S);
        const chunk = this.getChunk(cx, cz);
        const lx = wx - cx * S, lz = wz - cz * S;
        return chunk[lx + lz * S + wy * S * S];
    }

    setG(wx, wy, wz, id) {
        if(wy < 1 || wy >= CONFIG.CHUNK_HEIGHT) return false;
        const S = CONFIG.CHUNK_SIZE;
        const cx = Math.floor(wx / S), cz = Math.floor(wz / S);
        const key = this.key(cx, cz);
        const chunk = this.getChunk(cx, cz);
        const lx = wx - cx * S, lz = wz - cz * S;
        const index = lx + lz * S + wy * S * S;
        const previous = chunk[index];
        if(previous === id) return false;
        this.surfaceHeightCache.delete(`${wx},${wz}`);
        this.surfaceCacheVersion++;
        chunk[index] = id;
        if(previous === BLOCKS.CHEST && this.isStarterChest(wx, wy, wz) && this.starterLoot.size) {
            const pos = new THREE.Vector3(wx, wy, wz);
            for(const [itemId, count] of this.starterLoot) this.e.drops.spawn(pos, itemId, true, count, true);
            this.starterLoot.clear();
        }

        if(!this.edits.has(key)) this.edits.set(key, new Map());
        this.edits.get(key).set(index, id);
        this.markDirty(cx, cz);
        if(lx === 0) this.markDirty(cx - 1, cz);
        if(lx === S - 1) this.markDirty(cx + 1, cz);
        if(lz === 0) this.markDirty(cx, cz - 1);
        if(lz === S - 1) this.markDirty(cx, cz + 1);
        return true;
    }

    isStarterChest(x, y, z) {
        return x === STARTER_CHEST.x && y === STARTER_CHEST.y && z === STARTER_CHEST.z;
    }

    takeStarterLoot(player) {
        let taken = 0;
        for(const [id, count] of this.starterLoot) {
            const added = player.takeItemStack(id, count);
            if(added === count) this.starterLoot.delete(id);
            else this.starterLoot.set(id, count - added);
            taken += added;
        }
        return taken;
    }

    markDirty(cx, cz) {
        const key = this.key(cx, cz);
        if(this.meshes.has(key)) this.dirty.add(key);
    }

    flushMeshes() {
        for(const key of this.dirty) {
            const chunk = this.meshes.get(key);
            if(chunk) this.rebuildChunk(chunk.cx, chunk.cz);
        }
        this.dirty.clear();
    }

    getSurfaceY(wx, wz) {
        for(let y = CONFIG.CHUNK_HEIGHT - 1; y >= 1; y--) {
            let v = this.getG(wx, y, wz);
            if(v !== BLOCKS.AIR && v !== BLOCKS.WATER) return y;
        }
        return 22;
    }

    getCachedSurfaceY(wx, wz) {
        const x = Math.floor(wx), z = Math.floor(wz);
        const key = `${x},${z}`;
        if(!this.surfaceHeightCache.has(key)) {
            this.surfaceHeightCache.set(key, this.getSurfaceY(x, z));
        }
        return this.surfaceHeightCache.get(key);
    }

    rebuildChunk(cx, cz) {
        const k = this.key(cx, cz);
        this.removeChunkMesh(k);
        this.surfaceHeightCache.clear();
        this.surfaceCacheVersion++;

        const S = CONFIG.CHUNK_SIZE, H = CONFIG.CHUNK_HEIGHT;
        const layer = S * S;
        const blocks = this.getChunk(cx, cz);
        const neighborChunks = [
            this.getChunk(cx + 1, cz), this.getChunk(cx - 1, cz), null, null,
            this.getChunk(cx, cz + 1), this.getChunk(cx, cz - 1)
        ];
        const offsets = [1, -1, layer, -layer, S, -S];
        const wrapped = [1 - S, S - 1, 0, 0, S - layer, layer - S];
        const group = new THREE.Group();
        group.position.set(cx * S, 0, cz * S);
        const posOp = [], normOp = [], uvOp = [], colOp = [], idxOp = [], waveOp = [];
        const posTr = [], normTr = [], uvTr = [], colTr = [], idxTr = [], waveTr = [];
        const torches = [];

        const ts = 1 / 16;
        const solidAt = (sx, sy, sz) => {
            let blockId;
            if(sx >= 0 && sx < S && sy >= 0 && sy < H && sz >= 0 && sz < S) {
                blockId = blocks[sx + sz * S + sy * layer];
            } else {
                blockId = this.getG(cx * S + sx, sy, cz * S + sz);
            }
            const block = BLOCK_PROPS[blockId];
            return !!(block?.solid && !block.trans);
        };

        for(let y = 0; y < H; y++) {
            for(let z = 0; z < S; z++) {
                for(let x = 0; x < S; x++) {
                    const index = x + z * S + y * layer;
                    const id = blocks[index];
                    if(id === BLOCKS.AIR) continue;

                    const prop = BLOCK_PROPS[id];
                    const mapArr = this.e.atlas.getMap(id);

                    // Plantas e Tochas (malha cruzada em X)
                    if(id === BLOCKS.RED_FLOWER || id === BLOCKS.YELLOW_FLOWER || id === BLOCKS.TALL_GRASS) {
                        const ti = mapArr[0];
                        const tu = (ti % 16) * ts, tv = 1 - (Math.floor(ti / 16) * ts) - ts;
                        const quads = [
                            [[0.15, 0, 0.15], [0.85, 0, 0.85], [0.85, 0.85, 0.85], [0.15, 0.85, 0.15]],
                            [[0.85, 0, 0.15], [0.15, 0, 0.85], [0.15, 0.85, 0.85], [0.85, 0.85, 0.15]]
                        ];
                        quads.forEach(q => {
                            let vStart = posTr.length / 3;
                            q.forEach(c => {
                                posTr.push(x + c[0], y + c[1], z + c[2]);
                                normTr.push(0, 1, 0);
                                colTr.push(1, 1, 1);
                                waveTr.push(c[1] === 0 ? 0 : 2);
                            });
                            uvTr.push(tu, tv, tu + ts, tv, tu + ts, tv + ts, tu, tv + ts);
                            idxTr.push(vStart, vStart + 1, vStart + 2, vStart, vStart + 2, vStart + 3);
                        });
                        continue;
                    }

                    if(id === BLOCKS.TORCH) {
                        const ti = mapArr[0];
                        const tu = (ti % 16) * ts, tv = 1 - (Math.floor(ti / 16) * ts) - ts;
                        const x0 = x + 7 / 16, x1 = x + 9 / 16;
                        const z0 = z + 7 / 16, z1 = z + 9 / 16;
                        const yTop = y + 10 / 16;
                        const u0 = tu + ts * 7 / 16, u1 = tu + ts * 9 / 16;
                        const vTop = tv + ts, vBottom = tv + ts * 6 / 16;
                        const sideUv = [u0, vBottom, u1, vBottom, u1, vTop, u0, vTop];
                        const addTorchFace = (corners, normal, uv = sideUv) => {
                            const vStart = posTr.length / 3;
                            for(let i = 0; i < 4; i++) {
                                posTr.push(...corners[i]);
                                normTr.push(...normal);
                                uvTr.push(uv[i * 2], uv[i * 2 + 1]);
                                colTr.push(1, 1, 1);
                                waveTr.push(0);
                            }
                            idxTr.push(vStart, vStart + 1, vStart + 2, vStart, vStart + 2, vStart + 3);
                        };
                        addTorchFace([[x1, y, z0], [x0, y, z0], [x0, yTop, z0], [x1, yTop, z0]],
                            [0, 0, -1], [u1, vBottom, u0, vBottom, u0, vTop, u1, vTop]);
                        addTorchFace([[x0, y, z1], [x1, y, z1], [x1, yTop, z1], [x0, yTop, z1]],
                            [0, 0, 1]);
                        addTorchFace([[x1, y, z1], [x1, y, z0], [x1, yTop, z0], [x1, yTop, z1]],
                            [1, 0, 0]);
                        addTorchFace([[x0, y, z0], [x0, y, z1], [x0, yTop, z1], [x0, yTop, z0]],
                            [-1, 0, 0]);
                        const vFlameBottom = tv + ts * 14 / 16;
                        addTorchFace([[x0, yTop, z1], [x1, yTop, z1], [x1, yTop, z0], [x0, yTop, z0]],
                            [0, 1, 0], [u0, vFlameBottom, u1, vFlameBottom, u1, vTop, u0, vTop]);
                        torches.push([cx * S + x, y, cz * S + z]);
                        continue;
                    }

                    const isTrans = prop.trans;
                    const pArr = isTrans ? posTr : posOp;
                    const nArr = isTrans ? normTr : normOp;
                    const uArr = isTrans ? uvTr : uvOp;
                    const cArr = isTrans ? colTr : colOp;
                    const iArr = isTrans ? idxTr : idxOp;
                    const wArr = isTrans ? waveTr : waveOp;

                    const yTopOffset = id === BLOCKS.WATER && blocks[index + layer] !== BLOCKS.WATER
                        ? -0.12
                        : (id === BLOCKS.BED ? -0.4375 : 0);
                    for(let f = 0; f < BLOCK_FACES.length; f++) {
                        const face = BLOCK_FACES[f];
                        const dx = face.dir[0], dz = face.dir[2];
                        const crossesEdge = x + dx < 0 || x + dx >= S || z + dz < 0 || z + dz >= S;
                        const nId = crossesEdge
                            ? neighborChunks[f][index + wrapped[f]]
                            : blocks[index + offsets[f]] ?? BLOCKS.AIR;

                        if(nId === id || (!isTrans && !BLOCK_PROPS[nId].trans)) continue;

                        const ti = mapArr[f];
                        const tu = (ti % 16) * ts, tv = 1 - (Math.floor(ti / 16) * ts) - ts;
                        const vStart = pArr.length / 3;
                        const useAo = !isTrans && prop.solid && !prop.trans && !prop.isFlora;
                        const aoValues = [];
                        const tangentAxes = [0, 1, 2].filter(axis => face.dir[axis] === 0);

                        for(const c of face.corners) {
                            pArr.push(x + c[0], y + c[1] + (c[1] === 1 ? yTopOffset : 0), z + c[2]);
                            nArr.push(face.dir[0], face.dir[1], face.dir[2]);
                            if(id === BLOCKS.LEAVES) wArr.push(1);
                            else if(id === BLOCKS.WATER) wArr.push(c[1] === 1 && blocks[index + layer] !== BLOCKS.WATER ? 4 : 3);
                            else wArr.push(0);
                            let shade = face.shade;
                            if(useAo) {
                                const base = [x + dx, y + face.dir[1], z + dz];
                                const side1 = [...base], side2 = [...base], corner = [...base];
                                const sign1 = c[tangentAxes[0]] ? 1 : -1;
                                const sign2 = c[tangentAxes[1]] ? 1 : -1;
                                side1[tangentAxes[0]] += sign1;
                                side2[tangentAxes[1]] += sign2;
                                corner[tangentAxes[0]] += sign1;
                                corner[tangentAxes[1]] += sign2;
                                const s1 = solidAt(...side1) ? 1 : 0;
                                const s2 = solidAt(...side2) ? 1 : 0;
                                const c1 = solidAt(...corner) ? 1 : 0;
                                const ao = s1 && s2 ? 0 : 3 - (s1 + s2 + c1);
                                aoValues.push(ao);
                                shade *= [0.5, 0.68, 0.84, 1.0][ao];
                            }
                            cArr.push(shade, shade, shade);
                        }

                        uArr.push(tu, tv, tu + ts, tv, tu + ts, tv + ts, tu, tv + ts);
                        if(useAo && aoValues[0] + aoValues[2] < aoValues[1] + aoValues[3]) {
                            iArr.push(vStart + 1, vStart + 2, vStart + 3, vStart + 1, vStart + 3, vStart);
                        } else {
                            iArr.push(vStart, vStart + 1, vStart + 2, vStart, vStart + 2, vStart + 3);
                        }
                    }
                }
            }
        }

        this.addChunkMesh(group, this.matOpaque, posOp, normOp, uvOp, colOp, idxOp, waveOp);
        this.addChunkMesh(group, this.matTrans, posTr, normTr, uvTr, colTr, idxTr, waveTr);
        this.e.scene.add(group);
        this.meshes.set(k, { cx, cz, group });
        this.torchesByChunk.set(k, torches);
    }

    addChunkMesh(group, material, positions, normals, uvs, colors, indices, waves) {
        if(!positions.length) return;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geometry.setAttribute('aWave', new THREE.Float32BufferAttribute(waves, 1));
        geometry.setIndex(indices);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.receiveShadow = mesh.castShadow = material === this.matOpaque;
        group.add(mesh);
    }

    removeChunkMesh(key) {
        this.torchesByChunk.delete(key);
        const chunk = this.meshes.get(key);
        if(!chunk) return;
        this.e.scene.remove(chunk.group);
        for(const child of chunk.group.children) {
            if(child.isMesh) child.geometry.dispose();
        }
        this.meshes.delete(key);
    }

    updateAround(wx, wz) {
        const S = CONFIG.CHUNK_SIZE;
        const pcx = Math.floor(wx / S), pcz = Math.floor(wz / S);
        const key = this.key(pcx, pcz);
        if(this.center === key) return;
        this.center = key;
        const R = CONFIG.RENDER_DISTANCE;
        this.chunkQueue = this.chunkQueue.filter(({ cx, cz }) =>
            Math.abs(cx - pcx) <= R && Math.abs(cz - pcz) <= R
        );
        this.queuedChunks = new Set(this.chunkQueue.map(chunk => chunk.key));
        for(let dx = -R; dx <= R; dx++) {
            for(let dz = -R; dz <= R; dz++) {
                let k = this.key(pcx + dx, pcz + dz);
                if(!this.meshes.has(k) && !this.queuedChunks.has(k)) {
                    this.chunkQueue.push({
                        key: k,
                        cx: pcx + dx,
                        cz: pcz + dz,
                        distance: dx * dx + dz * dz
                    });
                    this.queuedChunks.add(k);
                }
            }
        }
        this.chunkQueue.sort((a, b) => a.distance - b.distance);
        // Libertar memória de chunks muito distantes
        const U = CONFIG.UNLOAD_DISTANCE;
        for(const [k, { cx, cz }] of this.meshes) {
            if(Math.abs(cx - pcx) > U || Math.abs(cz - pcz) > U) {
                this.removeChunkMesh(k);
            }
        }
        for(const k of this.chunks.keys()) {
            const [cx, cz] = k.split(',').map(Number);
            if(Math.abs(cx - pcx) > U + 1 || Math.abs(cz - pcz) > U + 1) {
                this.chunks.delete(k);
            }
        }
    }

    buildInitialChunks(wx, wz) {
        const S = CONFIG.CHUNK_SIZE;
        const pcx = Math.floor(wx / S), pcz = Math.floor(wz / S);
        this.updateAround(wx, wz);
        for(let dx = -1; dx <= 1; dx++) {
            for(let dz = -1; dz <= 1; dz++) {
                const cx = pcx + dx, cz = pcz + dz;
                const key = this.key(cx, cz);
                this.queuedChunks.delete(key);
                this.chunkQueue = this.chunkQueue.filter(chunk => chunk.key !== key);
                if(!this.meshes.has(key)) this.rebuildChunk(cx, cz);
            }
        }
    }

    processChunkQueue(budget = 6) {
        const started = performance.now();
        let processed = 0;
        while(this.chunkQueue.length && (processed === 0 || performance.now() - started < budget)) {
            const chunk = this.chunkQueue.shift();
            this.queuedChunks.delete(chunk.key);
            if(!this.meshes.has(chunk.key)) this.rebuildChunk(chunk.cx, chunk.cz);
            processed++;
        }
    }
}

const BIOME_NAMES = {
    plains: 'Planície & Floresta',
    desert: 'Deserto Árido',
    snow: 'Tundra Nevada',
    mountains: 'Montanhas Rochosas'
};

class Player {
    constructor(e) {
        this.e = e;
        this.pos = new THREE.Vector3(8.5, 25.0, 10.5);
        this.spawnPoint = null;
        this.vel = new THREE.Vector3();
        this.yaw = 0; // Olhar para Norte (-Z) em direção ao Baú Inicial
        this.pitch = -0.15;
        this.hp = 20;
        this.maxHp = 20;
        this.hunger = 20;
        this.maxHunger = 20;
        this.hungerTimer = 0;
        this.regenTimer = 0;
        this.onGround = false;
        this.inWater = false;
        this.headUnderwater = false;
        this.w = 0.3;
        this.h = 1.62;
        this.eyeH = 1.5;

        this.cam = new THREE.PerspectiveCamera(CONFIG.FOV, window.innerWidth / window.innerHeight, 0.1, 220);
        this.inv = Array(36).fill(null); // 0..8 = Hotbar, 9..35 = Inventário
        this.selectedSlot = 0;
        this.lastHeldId = -1;

        // Itens iniciais no inventário
        this.inv[0] = { id: BLOCKS.SWORD, count: 1 };
        this.inv[1] = { id: BLOCKS.TORCH, count: 8 };
        this.inv[2] = { id: BLOCKS.PLANKS, count: 12 };

        this.keys = {};
        this.mining = { active: false, progress: 0, target: null };
        this.collisionBox = new THREE.Box3();
        this.rayDirection = new THREE.Vector3();
        this.attackDirection = new THREE.Vector3();
        this.toMob = new THREE.Vector3();
        this.mineBar = document.getElementById('mining-bar-container');
        this.mineFill = document.getElementById('mining-bar-fill');
        this.underwaterOverlay = document.getElementById('underwater-overlay');
        this.positionLabel = document.getElementById('pos-counter');
        this.chunkLabel = document.getElementById('chunk-counter');
        this.biomeLabel = document.getElementById('biome-counter');
        this.handSwing = 0;
        this.walkBob = 0;
        this.visitedBiomes = new Set(['plains']);
        this.lastWPress = -Infinity;
        this.doubleTapSprint = false;
        this.sprinting = false;

        this.setupHand();
        this.renderHotbar();
        this.renderHealth();
        this.renderHunger();
    }

    setupHand() {
        this.handGroup = new THREE.Group();
        this.handGroup.position.set(0.38, -0.34, -0.55);

        // Braço padrão
        const armGeo = new THREE.BoxGeometry(0.104, 0.338, 0.104);
        const skinCanvas = document.createElement('canvas');
        skinCanvas.width = 16;
        skinCanvas.height = 16;
        const skinCtx = skinCanvas.getContext('2d');
        skinCtx.fillStyle = '#b4855f';
        skinCtx.fillRect(0, 0, 16, 16);
        [
            [3, 3, 2, 1, '#c8956e'], [10, 4, 1, 2, '#c08d65'],
            [5, 7, 1, 1, '#9f704f'], [8, 11, 2, 1, '#a87753'],
            [2, 13, 1, 1, '#c8956e'], [12, 9, 1, 1, '#9f704f']
        ].forEach(([x, y, width, height, color]) => {
            skinCtx.fillStyle = color;
            skinCtx.fillRect(x, y, width, height);
        });
        const skinTexture = new THREE.CanvasTexture(skinCanvas);
        skinTexture.magFilter = THREE.NearestFilter;
        skinTexture.minFilter = THREE.NearestFilter;
        skinTexture.generateMipmaps = false;
        const skin = new THREE.MeshBasicMaterial({ map: skinTexture });
        const skinFront = new THREE.MeshBasicMaterial({ color: 0x9d6f4f });
        const skinSide = new THREE.MeshBasicMaterial({ color: 0x80563b });
        this.armMesh = new THREE.Mesh(armGeo, [skinSide, skinSide, skin, skinSide, skinFront, skinSide]);
        this.armMesh.rotation.set(0.72, -0.45, 0.55);
        const sleeve = new THREE.MeshBasicMaterial({ color: 0x00a8a8 });
        const sleeveSide = new THREE.MeshBasicMaterial({ color: 0x007879 });
        this.sleeveMesh = new THREE.Mesh(
            new THREE.BoxGeometry(0.107, 0.117, 0.107),
            [sleeveSide, sleeveSide, sleeve, sleeveSide, sleeve, sleeveSide]
        );
        this.sleeveMesh.position.set(0, -0.11, 0);
        this.armMesh.add(this.sleeveMesh);
        this.handGroup.add(this.armMesh);

        // Item / Bloco segurado em 3D
        this.heldItemMesh = new THREE.Mesh(
            new THREE.PlaneGeometry(0.18, 0.18),
            new THREE.MeshStandardMaterial({ map: this.e.atlas.tex, transparent: true, alphaTest: 0.15, side: THREE.DoubleSide })
        );
        this.heldItemMesh.position.set(-0.02, -0.02, -0.06);
        this.heldItemMesh.rotation.set(0.25, -0.6, 0.4);
        this.heldItemMesh.visible = false;
        this.handGroup.add(this.heldItemMesh);

        this.heldBlockMesh = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 0.24, 0.24),
            new THREE.MeshStandardMaterial({ map: this.e.atlas.tex })
        );
        this.heldBlockMesh.position.set(-0.04, 0.05, -0.05);
        this.heldBlockMesh.rotation.set(0.2, 0.75, 0);
        this.heldBlockMesh.visible = false;
        this.handGroup.add(this.heldBlockMesh);

        this.cam.add(this.handGroup);
        this.e.scene.add(this.cam);
        this.updateHeldVisual();
    }

    updateHeldVisual() {
        const held = this.getHeldItem();
        const id = held ? held.id : 0;
        if(id === this.lastHeldId) return;
        this.lastHeldId = id;

        if(!id) {
            this.armMesh.visible = true;
            this.heldItemMesh.visible = false;
            this.heldBlockMesh.visible = false;
            return;
        }

        const prop = BLOCK_PROPS[id] || {};
        const tIdx = this.e.atlas.getMap(id)[0];

        if(prop.isItem || prop.isFlora) {
            this.armMesh.visible = false;
            this.heldBlockMesh.visible = false;
            this.heldItemMesh.visible = true;
            this.heldItemMesh.geometry.dispose();
            this.heldItemMesh.geometry = new THREE.PlaneGeometry(0.18, 0.18);
            this.e.atlas.applyUV(this.heldItemMesh.geometry, tIdx);
        } else {
            this.armMesh.visible = false;
            this.heldItemMesh.visible = false;
            this.heldBlockMesh.visible = true;
            this.heldBlockMesh.geometry.dispose();
            this.heldBlockMesh.geometry = new THREE.BoxGeometry(0.25, 0.25, 0.25);
            this.e.atlas.applyUV(this.heldBlockMesh.geometry, tIdx);
        }
    }

    getHeldItem() {
        return this.inv[this.selectedSlot];
    }

    giveItem(id, count = 1) {
        if(!this.insertItem(this.inv, id, count)) return false;
        this.renderHotbar();
        return true;
    }

    takeItemStack(id, count) {
        const amount = Math.min(count, this.itemCapacity(this.inv, id));
        return amount > 0 && this.giveItem(id, amount) ? amount : 0;
    }

    itemCapacity(inv, id) {
        const limit = BLOCK_PROPS[id].toolType ? 1 : 64;
        return inv.reduce((sum, slot) => sum + (slot ? (slot.id === id ? limit - slot.count : 0) : limit), 0);
    }

    insertItem(inv, id, count) {
        if(!id || !BLOCK_PROPS[id] || count < 1) return false;
        const limit = BLOCK_PROPS[id].toolType ? 1 : 64;
        if(this.itemCapacity(inv, id) < count) return false;
        for(const slot of inv) {
            if(count === 0) break;
            if(slot?.id !== id || slot.count >= limit) continue;
            const add = Math.min(limit - slot.count, count);
            slot.count += add;
            count -= add;
        }
        for(let i = 0; i < inv.length && count > 0; i++) {
            if(inv[i]) continue;
            const add = Math.min(limit, count);
            inv[i] = { id, count: add };
            count -= add;
        }
        return true;
    }

    countItem(id) {
        let total = 0;
        for(let i = 0; i < 36; i++) {
            if(this.inv[i] && this.inv[i].id === id) total += this.inv[i].count;
        }
        return total;
    }

    consumeHeldItem() {
        const slot = this.getHeldItem();
        if(!slot) return;
        if(--slot.count === 0) this.inv[this.selectedSlot] = null;
        this.renderHotbar();
    }

    craft(recipe) {
        const draft = this.inv.map(slot => slot && { ...slot });
        for(const [id, amount] of recipe.req) {
            let remaining = amount;
            for(let i = 0; i < draft.length && remaining > 0; i++) {
                const slot = draft[i];
                if(slot?.id !== id) continue;
                const taken = Math.min(slot.count, remaining);
                remaining -= taken;
                if((slot.count -= taken) === 0) draft[i] = null;
            }
            if(remaining > 0) return false;
        }
        if(!this.insertItem(draft, recipe.res, recipe.count)) return false;
        this.inv = draft;
        this.renderHotbar();
        return true;
    }

    selectSlot(idx) {
        this.selectedSlot = ((idx % 9) + 9) % 9;
        this.renderHotbar();
        const item = this.getHeldItem();
        const banner = document.getElementById('item-name-banner');
        if(banner) {
            if(item && BLOCK_PROPS[item.id]) {
                banner.innerText = BLOCK_PROPS[item.id].name;
                banner.style.opacity = '1';
                clearTimeout(this._bannerTimer);
                this._bannerTimer = setTimeout(() => banner.style.opacity = '0', 1800);
            } else {
                banner.style.opacity = '0';
            }
        }
    }

    renderHotbar() {
        this.updateHeldVisual();
        const wrap = document.getElementById('hotbar-wrap');
        if(!wrap) return;
        wrap.innerHTML = '';
        for(let i = 0; i < 9; i++) {
            const slot = document.createElement('div');
            slot.className = `hotbar-slot ${i === this.selectedSlot ? 'active' : ''}`;
            slot.onclick = () => this.selectSlot(i);
            const num = document.createElement('span');
            num.className = 'slot-num';
            num.innerText = i + 1;
            slot.appendChild(num);

            const item = this.inv[i];
            if(item && this.e.atlas.ui[item.id]) {
                const img = document.createElement('img');
                img.src = this.e.atlas.ui[item.id];
                slot.appendChild(img);
                if(item.count > 1) {
                    const qty = document.createElement('span');
                    qty.className = 'slot-qty';
                    qty.innerText = item.count;
                    slot.appendChild(qty);
                }
            }
            wrap.appendChild(slot);
        }
    }

    renderHealth() {
        const hb = document.getElementById('health-bar');
        if(!hb) return;
        hb.innerHTML = '';
        for(let i = 0; i < 10; i++) {
            const span = document.createElement('span');
            span.className = `heart ${this.hp <= 6 ? 'low-hp' : ''}`;
            let heartVal = (i + 1) * 2;
            const state = this.hp >= heartVal ? 'full' : (this.hp === heartVal - 1 ? 'half' : 'empty');
            const icon = document.createElement('img');
            icon.src = PIXEL_STATUS_ICONS.heart[state];
            icon.alt = state === 'full' ? 'Coração cheio' : (state === 'half' ? 'Meio coração' : 'Coração vazio');
            span.appendChild(icon);
            hb.appendChild(span);
        }
    }

    renderHunger() {
        const hgb = document.getElementById('hunger-bar');
        if(!hgb) return;
        hgb.innerHTML = '';
        for(let i = 0; i < 10; i++) {
            const span = document.createElement('span');
            span.className = 'drumstick';
            let val = (10 - i) * 2;
            const state = this.hunger >= val ? 'full' : (this.hunger === val - 1 ? 'half' : 'empty');
            const icon = document.createElement('img');
            icon.src = PIXEL_STATUS_ICONS.hunger[state];
            icon.alt = state === 'full' ? 'Fome cheia' : (state === 'half' ? 'Meia fome' : 'Fome vazia');
            span.appendChild(icon);
            hgb.appendChild(span);
        }
    }

    dmg(amount) {
        if(this.hp <= 0) return;
        this.hp = Math.max(0, this.hp - amount);
        this.renderHealth();
        this.e.audio.playHit();
        const flash = document.getElementById('damage-flash');
        if(flash) {
            flash.style.opacity = '1';
            setTimeout(() => flash.style.opacity = '0', 180);
        }
        if(this.hp <= 0) {
            this.e.resetInput();
            this.e.releaseLock();
            this.e.syncControls();
            document.getElementById('death-screen').style.display = 'flex';
        }
    }

    heal(amount) {
        this.hp = Math.min(this.maxHp, this.hp + amount);
        this.renderHealth();
    }

    respawn() {
        this.hp = this.maxHp;
        this.hunger = this.maxHunger;
        if(this.spawnPoint) this.pos.copy(this.spawnPoint);
        else this.pos.set(8.5, 25.0, 10.5);
        this.vel.set(0, 0, 0);
        this.onGround = false;
        this.hungerTimer = this.regenTimer = 0;
        this.renderHealth();
        this.renderHunger();
        document.getElementById('death-screen').style.display = 'none';
        this.e.requestLock();
    }

    raycastBlock(maxDist = 5.5) {
        return this.traceBlock(this.cam.position, this.cam.getWorldDirection(this.rayDirection), maxDist);
    }

    traceBlock(origin, dir, maxDist, solidOnly = false) {
        let x = Math.floor(origin.x), y = Math.floor(origin.y), z = Math.floor(origin.z);
        const sx = Math.sign(dir.x), sy = Math.sign(dir.y), sz = Math.sign(dir.z);
        const dx = Math.abs(1 / dir.x), dy = Math.abs(1 / dir.y), dz = Math.abs(1 / dir.z);
        let tx = sx ? (x + (sx > 0 ? 1 : 0) - origin.x) / dir.x : Infinity;
        let ty = sy ? (y + (sy > 0 ? 1 : 0) - origin.y) / dir.y : Infinity;
        let tz = sz ? (z + (sz > 0 ? 1 : 0) - origin.z) / dir.z : Infinity;
        let d = 0, px = x, py = y, pz = z;
        while(d <= maxDist) {
            const id = this.e.world.getG(x, y, z);
            if(solidOnly ? BLOCK_PROPS[id]?.solid : (id !== BLOCKS.AIR && id !== BLOCKS.WATER)) {
                const prev = x === px && y === py && z === pz ? null : { x: px, y: py, z: pz };
                return { x, y, z, id, prev };
            }
            px = x; py = y; pz = z;
            if(tx <= ty && tx <= tz) {
                x += sx; d = tx; tx += dx;
            } else if(ty <= tz) {
                y += sy; d = ty; ty += dy;
            } else {
                z += sz; d = tz; tz += dz;
            }
        }
        return null;
    }

    interactRightClick() {
        this.handSwing = 1;
        const held = this.getHeldItem();
        const hit = this.raycastBlock();

        if(hit?.id === BLOCKS.BED) {
            if(!this.e.isNight && this.e.weather !== 'thunder') {
                showToast("Você só pode dormir à noite ou durante tempestades.");
                return;
            }
            const nearbyMonster = this.e.mobs.list.some(mob =>
                !mob.dead && (mob instanceof Zombie || mob instanceof Creeper) &&
                mob.pos.distanceToSquared(this.pos) <= 64
            );
            if(nearbyMonster) {
                showToast("Você não pode descansar agora: há monstros por perto.");
                return;
            }
            this.e.sleepAtBed(hit.x, hit.y, hit.z);
            return;
        }

        // Comer comida
        if(held && BLOCK_PROPS[held.id] && BLOCK_PROPS[held.id].type === 'food') {
            if(this.hp < this.maxHp || this.hunger < this.maxHunger) {
                const prop = BLOCK_PROPS[held.id];
                this.heal(prop.heal || 2);
                this.hunger = Math.min(this.maxHunger, this.hunger + (prop.food || 4));
                this.renderHunger();
                this.consumeHeldItem();
                this.e.audio.playEat();
                showToast("Alimento consumido! Vida e fome restauradas.");
                return;
            }
        }

        if(!hit) return;

        // Abrir Baú Inicial
        if(hit.id === BLOCKS.CHEST) {
            this.e.audio.playChestOpen();
            const world = this.e.world;
            if(!world.isStarterChest(hit.x, hit.y, hit.z)) {
                showToast("Este baú está vazio.");
            } else if(world.starterLoot.size === 0) {
                showToast("O Baú Inicial já foi saqueado.");
            } else {
                XboxAchv.unlock('Chest Hunter');
                this.e.tutorial.completeStep(1);
                const taken = world.takeStarterLoot(this);
                if(taken === 0) {
                    showToast("Inventário cheio. Os suprimentos ficaram no baú.");
                } else if(world.starterLoot.size) {
                    showToast("Suprimentos recolhidos. O restante ficou no baú.");
                } else if(taken === STARTER_LOOT_COUNT) {
                    showToast("Baú inicial aberto! Você recebeu madeira, maçãs, pedra e carvão!");
                } else {
                    showToast("Suprimentos do Baú recolhidos!");
                }
            }
            return;
        }

        // Abrir Bancada de Trabalho
        if(hit.id === BLOCKS.CRAFTING_TABLE) {
            this.e.craftingUI.toggle(true);
            return;
        }

        // Colocar Bloco
        const replaceableHit = hit.id === BLOCKS.TALL_GRASS;
        const placementTarget = replaceableHit ? hit : hit.prev;
        if(held && !BLOCK_PROPS[held.id].isItem && placementTarget) {
            const { x, y, z } = placementTarget;
            const pMinX = this.pos.x - this.w, pMaxX = this.pos.x + this.w;
            const pMinY = this.pos.y - this.h, pMaxY = this.pos.y + 0.1;
            const pMinZ = this.pos.z - this.w, pMaxZ = this.pos.z + this.w;

            const overlaps = (x + 1 > pMinX && x < pMaxX && y + 1 > pMinY && y < pMaxY && z + 1 > pMinZ && z < pMaxZ);
            if((!overlaps || !BLOCK_PROPS[held.id].solid) && this.e.world.setG(x, y, z, held.id)) {
                this.e.audio.playPlace(BLOCK_PROPS[held.id].sound || 'dirt');
                this.consumeHeldItem();
            }
        }
    }

    attackLeftClick() {
        this.handSwing = 1;
        const held = this.getHeldItem();
        const dmg = (held && BLOCK_PROPS[held.id] && BLOCK_PROPS[held.id].dmg) ? BLOCK_PROPS[held.id].dmg : 2;

        // Verificar ataque a Mobs
        const origin = this.cam.position;
        const dir = this.cam.getWorldDirection(this.attackDirection);
        let target = null, reach = 3.6;

        for(const mob of this.e.mobs.list) {
            if(mob.dead) continue;
            const toMob = this.toMob.copy(mob.pos).sub(origin);
            const dist = toMob.length();
            if(dist <= 0 || dist >= reach) continue;
            toMob.multiplyScalar(1 / dist);
            if(dir.dot(toMob) <= 0.78 || this.traceBlock(origin, toMob, dist, true)) continue;
            target = mob;
            reach = dist;
        }
        if(!target) return false;
        target.dmg(dmg);
        return true;
    }

    chkCol(box) {
        let mx = Math.floor(box.min.x), mX = Math.floor(box.max.x);
        let my = Math.floor(box.min.y), mY = Math.floor(box.max.y);
        let mz = Math.floor(box.min.z), mZ = Math.floor(box.max.z);
        for(let y = my; y <= mY; y++) {
            for(let z = mz; z <= mZ; z++) {
                for(let x = mx; x <= mX; x++) {
                    let v = this.e.world.getG(x, y, z);
                    if(v !== BLOCKS.AIR && v !== BLOCKS.WATER && BLOCK_PROPS[v] && BLOCK_PROPS[v].solid) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    stopMining() {
        this.mining.active = false;
        this.clearMiningProgress();
    }

    clearMiningProgress() {
        this.mining.target = null;
        this.mining.progress = this.mining.soundTimer = 0;
        if(this.mineBar.style.display !== 'none') this.mineBar.style.display = 'none';
        this.e.crackBox.visible = false;
    }

    moveAxis(axis, dt) {
        const distance = this.vel[axis] * dt;
        if(distance === 0) return;
        const steps = Math.ceil(Math.abs(distance) / 0.5);
        const step = distance / steps;
        const box = this.collisionBox;
        if(axis === 'y') this.onGround = false;
        for(let i = 0; i < steps; i++) {
            this.pos[axis] += step;
            box.min.set(this.pos.x - this.w, this.pos.y - this.h, this.pos.z - this.w);
            box.max.set(this.pos.x + this.w, this.pos.y + 0.1, this.pos.z + this.w);
            if(!this.chkCol(box)) continue;
            this.pos[axis] -= step;
            if(axis === 'y') {
                this.onGround = step < 0;
                if(this.vel.y < -14) this.dmg(Math.floor((-this.vel.y - 13) * 1.5));
            }
            this.vel[axis] = 0;
            break;
        }
    }

    update(dt) {
        // Câmara
        this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');

        // Verificar água
        const feetBlock = this.e.world.getG(Math.floor(this.pos.x), Math.floor(this.pos.y - 1.2), Math.floor(this.pos.z));
        const headBlock = this.e.world.getG(Math.floor(this.pos.x), Math.floor(this.pos.y - 0.1), Math.floor(this.pos.z));
        this.inWater = (feetBlock === BLOCKS.WATER || headBlock === BLOCKS.WATER);
        this.headUnderwater = headBlock === BLOCKS.WATER;

        const opacity = this.headUnderwater ? '1' : '0';
        if(this.underwaterOverlay.style.opacity !== opacity) this.underwaterOverlay.style.opacity = opacity;

        // Movimento horizontal
        const forward = Number(Boolean(this.keys.KeyW)) - Number(Boolean(this.keys.KeyS));
        const strafe = Number(Boolean(this.keys.KeyD)) - Number(Boolean(this.keys.KeyA));
        const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
        const diagonal = forward && strafe ? Math.SQRT1_2 : 1;
        const moveX = (strafe * cos - forward * sin) * diagonal;
        const moveZ = (-strafe * sin - forward * cos) * diagonal;
        const isMoving = forward !== 0 || strafe !== 0;
        this.sprinting = this.doubleTapSprint && forward > 0 &&
            this.hunger > 6 && !this.keys.ShiftLeft && !this.inWater;
        const targetFov = CONFIG.FOV + (this.sprinting ? 10 : 0);
        const nextFov = this.cam.fov + (targetFov - this.cam.fov) * Math.min(1, dt * 6);
        if(Math.abs(nextFov - this.cam.fov) > 0.01) {
            this.cam.fov = nextFov;
            this.cam.updateProjectionMatrix();
        }
        const speed = this.sprinting ? 7.4 : (this.keys['ShiftLeft'] ? 2.6 : (this.inWater ? 3.5 : 5.4));
        this.vel.x += (moveX * speed - this.vel.x) * 12 * dt;
        this.vel.z += (moveZ * speed - this.vel.z) * 12 * dt;

        // Balanço da mão ao caminhar e golpear
        if(isMoving && this.onGround) this.walkBob += dt * 9.5;
        const bobX = Math.cos(this.walkBob * 0.5) * 0.025;
        const bobY = Math.abs(Math.sin(this.walkBob)) * 0.025;
        let swingAngle = 0;
        if(this.handSwing > 0) {
            this.handSwing = Math.max(0, this.handSwing - dt * 4.5);
            swingAngle = Math.sin(this.handSwing * Math.PI) * 1.15;
        }
        this.handGroup.position.set(0.38 + bobX, -0.34 - bobY - swingAngle * 0.12, -0.55 - swingAngle * 0.1);
        this.handGroup.rotation.x = -swingAngle;

        // Sistema de Fome e Regeneração Natural
        this.hungerTimer += dt * (this.sprinting ? 3 : (isMoving ? 1.5 : 0.4));
        if(this.hungerTimer >= 28) {
            this.hungerTimer = 0;
            if(this.hunger > 0) {
                this.hunger--;
                this.renderHunger();
            } else {
                this.dmg(1);
            }
        }
        if(this.hunger >= 16 && this.hp < this.maxHp) {
            this.regenTimer += dt;
            if(this.regenTimer >= 4) {
                this.regenTimer = 0;
                this.heal(1);
            }
        }

        // Gravidade e Salto
        if(this.inWater) {
            this.vel.y -= 8 * dt;
            if(this.keys['Space']) this.vel.y = 4.2;
        } else {
            this.vel.y -= 28 * dt;
            if(this.keys['Space'] && this.onGround) {
                this.vel.y = 8.6;
                this.onGround = false;
            }
        }

        // Resolver colisões AABB
        this.moveAxis('x', dt);
        this.moveAxis('z', dt);
        this.moveAxis('y', dt);

        // Posicionar câmara
        const crouchOffset = this.keys['ShiftLeft'] ? -0.22 : 0;
        this.cam.position.set(this.pos.x, this.pos.y + crouchOffset, this.pos.z);

        // Mineração contínua com sobreposição visual de rachadura
        let hit = this.hp > 0 ? this.raycastBlock() : null;

        if(this.mining.active) {
            this.handSwing = Math.max(this.handSwing, 0.5);
            if(hit && hit.id !== BLOCKS.BEDROCK) {
                const t = this.mining.target;
                if(!t || t.x !== hit.x || t.y !== hit.y || t.z !== hit.z) {
                    this.mining.target = { x: hit.x, y: hit.y, z: hit.z };
                    this.mining.progress = 0;
                    this.mining.soundTimer = 0;
                }
                const prop = BLOCK_PROPS[hit.id] || { hardness: 1 };
                const held = this.getHeldItem();
                const heldProp = held ? BLOCK_PROPS[held.id] : null;
                let mult = 1.0;
                if(heldProp && prop.tool && heldProp.toolType === prop.tool) {
                    mult = heldProp.multiplier || 3.0;
                }
                this.mining.progress += (dt * mult) / Math.max(0.08, prop.hardness);
                this.mining.soundTimer += dt;
                if(this.mining.soundTimer > 0.24) {
                    this.mining.soundTimer = 0;
                    this.e.audio.playMineStep(prop.sound || 'dirt');
                    this.e.particles.spawn(new THREE.Vector3(hit.x, hit.y, hit.z), hit.id, 2);
                }

                this.mineBar.style.display = 'block';
                this.mineFill.style.width = `${Math.min(100, this.mining.progress * 100)}%`;

                if(this.e.crackBox) {
                    this.e.crackBox.visible = true;
                    this.e.crackBox.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
                    const stage = Math.max(0, Math.min(9, Math.floor(this.mining.progress * 10)));
                    if(this.e.crackStage !== stage) {
                        this.e.crackBox.geometry.attributes.uv.array.set(this.e.crackBaseUV);
                        this.e.crackBox.geometry.attributes.uv.needsUpdate = true;
                        this.e.atlas.applyUV(this.e.crackBox.geometry, 100 + stage);
                        this.e.crackStage = stage;
                    }
                }

                if(this.mining.progress >= 1.0) {
                    this.e.audio.playDig(prop.sound || 'dirt');
                    this.e.particles.spawn(new THREE.Vector3(hit.x, hit.y, hit.z), hit.id, 10);
                    this.e.drops.spawn(new THREE.Vector3(hit.x, hit.y, hit.z), hit.id, false);
                    this.e.world.setG(hit.x, hit.y, hit.z, BLOCKS.AIR);

                    if(hit.id === BLOCKS.WOOD) {
                        XboxAchv.unlock('Getting Wood');
                        this.e.tutorial.completeStep(2);
                    } else if(hit.id === BLOCKS.CHEST && this.e.world.isStarterChest(hit.x, hit.y, hit.z)) {
                        XboxAchv.unlock('Chest Hunter');
                        this.e.tutorial.completeStep(1);
                    }

                    this.clearMiningProgress();
                    hit = this.raycastBlock();
                }
            } else {
                this.clearMiningProgress();
            }
        }

        // Atualizar HUD de coordenadas e bioma
        const px = Math.floor(this.pos.x), py = Math.floor(this.pos.y), pz = Math.floor(this.pos.z);
        if(px !== this.lastX || py !== this.lastY || pz !== this.lastZ) {
            this.positionLabel.textContent = `XYZ: ${px} / ${py} / ${pz}`;
            this.chunkLabel.textContent = `Chunk: ${Math.floor(px / CONFIG.CHUNK_SIZE)}, ${Math.floor(pz / CONFIG.CHUNK_SIZE)}`;
            this.lastY = py;
        }
        if(px !== this.lastX || pz !== this.lastZ) {
            const biome = this.e.world.getBiome(px, pz);
            if(!this.visitedBiomes.has(biome)) {
                this.visitedBiomes.add(biome);
                if(this.visitedBiomes.size >= 3) XboxAchv.unlock('Adventurer');
            }
            if(biome !== this.lastBiome) this.biomeLabel.textContent = `Bioma: ${BIOME_NAMES[biome]}`;
            this.lastBiome = biome;
            this.lastX = px;
            this.lastZ = pz;
            this.e.world.updateAround(px, pz);
        }
        return hit;
    }
}

class CraftingUI {
    constructor(e) {
        this.e = e;
        this.open = false;
        this.currentCat = 'structures';
        this.selectedRecipeIdx = 0;
        this.el = document.getElementById('ui-crafting');
        this.setupEvents();
    }

    setupEvents() {
        document.getElementById('btn-close-inv').onclick = () => this.toggle(false);
        document.getElementById('ui-btn-craft').onclick = () => this.craftSelected();
    }

    toggle(forceState = null) {
        const open = forceState ?? !this.open;
        if(open && !this.e.canPlay()) return;
        this.open = open;
        this.e.resetInput();
        this.e.syncControls();
        if(this.open) {
            XboxAchv.unlock('Taking Inventory');
            this.e.releaseLock();
            this.el.style.display = 'flex';
            this.render();
        } else {
            this.el.style.display = 'none';
            this.e.requestLock();
        }
    }

    canCraft(recipe) {
        return (!recipe.station || this.hasStation(recipe.station)) &&
            recipe.req.every(([id, qty]) => this.e.player.countItem(id) >= qty);
    }

    hasStation(station) {
        const player = this.e.player.pos;
        const cx = Math.floor(player.x), cy = Math.floor(player.y), cz = Math.floor(player.z);
        for(let y = cy - 2; y <= cy + 2; y++) {
            for(let z = cz - 2; z <= cz + 2; z++) {
                for(let x = cx - 2; x <= cx + 2; x++) {
                    if(this.e.world.getG(x, y, z) === station) return true;
                }
            }
        }
        return false;
    }

    craftSelected() {
        const catRecipes = RECIPES.filter(r => r.cat === this.currentCat);
        const recipe = catRecipes[this.selectedRecipeIdx];
        if(!recipe || !this.canCraft(recipe)) return;

        if(!this.e.player.craft(recipe)) {
            showToast("Inventário cheio!");
            return;
        }
        this.e.audio.playCraft();
        showToast(`Fabricado: ${recipe.name} (x${recipe.count})`);

        if(recipe.res === BLOCKS.PLANKS) this.e.tutorial.completeStep(3);
        if(recipe.res === BLOCKS.CRAFTING_TABLE) {
            XboxAchv.unlock('Benchmarking');
            this.e.tutorial.completeStep(4);
        }
        if([BLOCKS.PICKAXE, BLOCKS.AXE, BLOCKS.SWORD].includes(recipe.res)) {
            XboxAchv.unlock('Time to Strike');
            this.e.tutorial.completeStep(5);
        }
        if([BLOCKS.STONE_PICKAXE, BLOCKS.STONE_SWORD].includes(recipe.res)) {
            XboxAchv.unlock('Getting an Upgrade');
        }
        if(recipe.res === BLOCKS.IRON_INGOT) XboxAchv.unlock('Acquire Hardware');

        this.render();
    }

    render() {
        // Abas
        const tabsEl = document.getElementById('ui-tabs');
        tabsEl.innerHTML = '';
        RECIPE_CATEGORIES.forEach(cat => {
            const tab = document.createElement('div');
            tab.className = `xb-tab ${cat.id === this.currentCat ? 'active' : ''}`;
            tab.title = cat.name;
            tab.innerHTML = `<img src="${this.e.atlas.ui[cat.icon]}" alt="${cat.name}">`;
            tab.onclick = () => {
                this.currentCat = cat.id;
                this.selectedRecipeIdx = 0;
                this.e.audio.playUI();
                this.render();
            };
            tabsEl.appendChild(tab);
        });

        // Carrossel de Receitas
        const catRecipes = RECIPES.filter(r => r.cat === this.currentCat);
        const carEl = document.getElementById('ui-carousel');
        carEl.innerHTML = '';
        catRecipes.forEach((rec, idx) => {
            const item = document.createElement('div');
            const ok = this.canCraft(rec);
            item.className = `xb-carousel-item ${idx === this.selectedRecipeIdx ? 'selected' : ''}`;
            item.style.opacity = ok ? '1' : '0.55';
            item.innerHTML = `<img src="${this.e.atlas.ui[rec.res]}"><span class="slot-qty">${rec.count > 1 ? rec.count : ''}</span>`;
            item.onclick = () => {
                this.selectedRecipeIdx = idx;
                this.e.audio.playUI();
                this.render();
            };
            carEl.appendChild(item);
        });

        // Detalhes da Receita
        const activeRec = catRecipes[this.selectedRecipeIdx] || catRecipes[0];
        document.getElementById('ui-recipe-name').innerText = activeRec.name;

        const gridEl = document.getElementById('ui-grid-3x3');
        gridEl.innerHTML = '';
        activeRec.grid.forEach(gid => {
            const cell = document.createElement('div');
            cell.className = 'xb-slot';
            if(gid && this.e.atlas.ui[gid]) {
                cell.innerHTML = `<img src="${this.e.atlas.ui[gid]}">`;
            }
            gridEl.appendChild(cell);
        });

        const reqEl = document.getElementById('ui-req-list');
        reqEl.innerHTML = '';
        activeRec.req.forEach(([id, need]) => {
            const have = this.e.player.countItem(id);
            const ok = have >= need;
            const badge = document.createElement('div');
            badge.className = `xb-req-badge ${ok ? 'req-ok' : 'req-fail'}`;
            badge.innerHTML = `<img src="${this.e.atlas.ui[id]}"><span>${have}/${need}</span>`;
            reqEl.appendChild(badge);
        });

        const btnCraft = document.getElementById('ui-btn-craft');
        const craftable = this.canCraft(activeRec);
        const stationAvailable = !activeRec.station || this.hasStation(activeRec.station);
        btnCraft.className = `btn-craft ${craftable ? '' : 'disabled'}`;
        btnCraft.disabled = !craftable;
        btnCraft.innerText = !stationAvailable ? 'Precisas de uma fornalha por perto' :
            (craftable ? `Criar ${activeRec.name}` : 'Materiais insuficientes');

        // Inventário Principal & Hotbar
        const mainInvEl = document.getElementById('ui-inv-main');
        const hotbarInvEl = document.getElementById('ui-inv-hotbar');
        mainInvEl.innerHTML = '';
        hotbarInvEl.innerHTML = '';

        const createCell = (slotIdx) => {
            const cell = document.createElement('div');
            cell.className = 'inv-cell';
            const it = this.e.player.inv[slotIdx];
            if(it && this.e.atlas.ui[it.id]) {
                cell.innerHTML = `<img src="${this.e.atlas.ui[it.id]}">${it.count > 1 ? `<span class="slot-qty">${it.count}</span>` : ''}`;
                cell.title = BLOCK_PROPS[it.id]?.name || '';
            }
            cell.onclick = () => {
                // Trocar rapidamente entre inventário e slot selecionado da hotbar
                const targetHotbar = this.e.player.selectedSlot;
                if(slotIdx !== targetHotbar) {
                    const temp = this.e.player.inv[targetHotbar];
                    this.e.player.inv[targetHotbar] = this.e.player.inv[slotIdx];
                    this.e.player.inv[slotIdx] = temp;
                    this.e.player.renderHotbar();
                    this.e.audio.playUI();
                    this.render();
                }
            };
            return cell;
        };

        for(let i = 9; i < 36; i++) mainInvEl.appendChild(createCell(i));
        for(let i = 0; i < 9; i++) hotbarInvEl.appendChild(createCell(i));
    }
}

class GameEngine {
    constructor(settings) {
        this.started = false;
        this.paused = false;
        this.sleeping = false;
        this.settings = settings;
        CONFIG.RENDER_DISTANCE = this.settings.renderDistance;
        CONFIG.UNLOAD_DISTANCE = this.settings.renderDistance + 2;
        CONFIG.FOV = this.settings.fov;
        this.timeOfDay = 0.25;
        this.daylight = 1;
        this.dayHudTimer = 1;
        this.weather = 'clear';
        this.weatherTimer = 300 + Math.random() * 420;
        this.nextLightningIn = 10 + Math.random() * 30;
        this.lightningRemaining = 0;
        this.lightningElapsed = 0;
        this.lightningFlash = 0;
        this.thunderDelay = -1;
        this.precipitationKind = 'none';
        this.precipitationIntensity = 0;
        this.autoSaveTimer = 0;
        this.loadedSave = false;
        this.environmentScanTimer = 0;
        this.environmentState = { skyExposed: true, nearWater: false, underwater: false };
        this.touchMedia = matchMedia(touchControlsQuery);
        this.hasUsedTouch = false;
        this.lockBanner = document.getElementById('pointer-lock-banner');
        this.mobileControls = document.getElementById('mobile-controls');
        this.fpsLabel = document.getElementById('fps-counter');

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x78a7ff);
        this.scene.fog = new THREE.FogExp2(0x78a7ff, 0.014);
        this.baseFogDensity = this.scene.fog.density;

        this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.BasicShadowMap;
        this.shadowPreset = 'off';
        document.body.appendChild(this.renderer.domElement);

        this.ambientLight = new THREE.AmbientLight(0xffffff, 0.68);
        this.scene.add(this.ambientLight);

        this.torchLights = Array.from({ length: 4 }, () => {
            const light = new THREE.PointLight(0xffaa33, 0, 11);
            light.decay = 2;
            this.scene.add(light);
            return light;
        });
        this.lastTorchLightUpdate = 0;
        this.lastTorchHeld = null;

        this.sunLight = new THREE.DirectionalLight(0xfff5e0, 0.85);
        this.sunLight.position.set(40, 80, 30);
        this.sunLight.castShadow = true;
        this.sunLight.shadow.mapSize.set(512, 512);
        this.sunLight.shadow.camera.left = -40;
        this.sunLight.shadow.camera.right = 40;
        this.sunLight.shadow.camera.top = 40;
        this.sunLight.shadow.camera.bottom = -40;
        this.sunLight.shadow.camera.near = 0.5;
        this.sunLight.shadow.camera.far = 150;
        this.sunLight.shadow.camera.updateProjectionMatrix();
        this.scene.add(this.sunLight);
        this.scene.add(this.sunLight.target);

        this.audio = new AudioManager();
        this.tutorial = new TutorialManager();
        this.atlas = new AtlasGen();
        this.particles = new Particles(this);
        this.drops = new DroppedItems(this);
        this.world = new VoxelWorld(this);
        this.player = new Player(this);
        this.createPrecipitation();
        this.mobs = new MobManager(this);
        this.craftingUI = new CraftingUI(this);
        this.applySettings(false);

        const highlightSource = new THREE.BoxGeometry(1.01, 1.01, 1.01);
        this.highlightBox = new THREE.LineSegments(
            new THREE.EdgesGeometry(highlightSource),
            new THREE.LineBasicMaterial({ color: 0x000000 })
        );
        highlightSource.dispose();
        this.highlightBox.visible = false;
        this.scene.add(this.highlightBox);

        // Caixa de dano progressivo durante mineração
        this.crackBox = new THREE.Mesh(
            new THREE.BoxGeometry(1.002, 1.002, 1.002),
            new THREE.MeshBasicMaterial({
                map: this.atlas.tex,
                transparent: true,
                depthWrite: false,
                polygonOffset: true,
                polygonOffsetFactor: -1,
                polygonOffsetUnits: -1
            })
        );
        this.crackStage = -1;
        this.crackBaseUV = this.crackBox.geometry.attributes.uv.array.slice();
        this.crackBox.visible = false;
        this.scene.add(this.crackBox);

        this.cloudsGroup = new THREE.Group();
        this.cloudTileSize = 48 * 12;
        this.cloudDrift = 0;
        this.cloudMaterial = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            vertexColors: true,
            transparent: true,
            opacity: 0.8,
            fog: true,
            depthWrite: false,
            side: THREE.DoubleSide
        });
        this.cloudTileGeometry = this.buildCloudTileGeometry();
        this.cloudTileMeshes = [];
        for(let i = 0; i < 9; i++) {
            const cloud = new THREE.Mesh(this.cloudTileGeometry, this.cloudMaterial);
            this.cloudsGroup.add(cloud);
            this.cloudTileMeshes.push(cloud);
        }
        this.nightCloudColor = new THREE.Color(0x4b5365);
        this.dayCloudColor = new THREE.Color(0xffffff);
        this.twilightCloudColor = new THREE.Color(0xf4a58c);
        this.rainCloudColor = new THREE.Color(0x6b7480);
        this.lightningCloudColor = new THREE.Color(0xd4dbe5);
        this.rainSkyColor = new THREE.Color(0x6b7480);
        this.lightningSkyColor = new THREE.Color(0xd9e2ee);
        this.cloudTint = new THREE.Color();
        this.updateCloudTilePositions();
        this.scene.add(this.cloudsGroup);

        this.sunDirection = new THREE.Vector3();
        this.nightSkyColor = new THREE.Color(0x090d1a);
        this.daySkyColor = new THREE.Color(0x78a7ff);
        this.warmSkyColor = new THREE.Color(0xf2884b);
        this.currentSkyColor = new THREE.Color();
        this.nightSunColor = new THREE.Color(0x9fb4ff);
        this.daySunColor = new THREE.Color(0xfff5e0);
        this.sunMesh = new THREE.Mesh(
            new THREE.PlaneGeometry(10, 10),
            new THREE.MeshBasicMaterial({ color: 0xffdf58, transparent: true, fog: false, side: THREE.DoubleSide })
        );
        this.moonMesh = new THREE.Mesh(
            new THREE.PlaneGeometry(8, 8),
            new THREE.MeshBasicMaterial({ color: 0xdce8ff, transparent: true, fog: false, side: THREE.DoubleSide })
        );
        this.scene.add(this.sunMesh, this.moonMesh);
        const starPositions = new Float32Array(400 * 3);
        for(let i = 0; i < 400; i++) {
            const y = Math.random() * 2 - 1;
            const angle = Math.random() * Math.PI * 2;
            const ring = Math.sqrt(1 - y * y);
            starPositions[i * 3] = Math.cos(angle) * ring * 160;
            starPositions[i * 3 + 1] = y * 160;
            starPositions[i * 3 + 2] = Math.sin(angle) * ring * 160;
        }
        const starGeometry = new THREE.BufferGeometry();
        starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
        this.starMaterial = new THREE.PointsMaterial({
            color: 0xffffff,
            size: 0.8,
            transparent: true,
            opacity: 0,
            fog: false
        });
        this.stars = new THREE.Points(starGeometry, this.starMaterial);
        this.scene.add(this.stars);
        this.skyDomeMaterial = new THREE.ShaderMaterial({
            uniforms: {
                uSkyColor: SHADER_UNIFORMS.uSkyColor,
                uSunDir: SHADER_UNIFORMS.uSunDir,
                uDaylight: SHADER_UNIFORMS.uDaylight
            },
            vertexShader: `
                varying vec3 vSkyDirection;
                void main() {
                    vSkyDirection = position;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform vec3 uSkyColor;
                uniform vec3 uSunDir;
                uniform float uDaylight;
                varying vec3 vSkyDirection;
                void main() {
                    vec3 direction = normalize(vSkyDirection);
                    float height = smoothstep(-0.08, 0.72, direction.y);
                    vec3 zenith = uSkyColor * vec3(0.52, 0.67, 0.88);
                    vec3 sky = mix(uSkyColor, zenith, height);
                    vec3 sunDirection = normalize(uSunDir);
                    vec3 moonDirection = -sunDirection;
                    vec3 horizontalDirection = normalize(vec3(direction.x, 0.001, direction.z));
                    vec3 sunAzimuth = normalize(vec3(sunDirection.x, 0.001, sunDirection.z));
                    float twilight = 1.0 - smoothstep(0.05, 0.38, abs(sunDirection.y));
                    float horizonBand = exp(-abs(direction.y) * 15.0);
                    float azimuthGlow = pow(max(dot(horizontalDirection, sunAzimuth), 0.0), 12.0);
                    sky += vec3(1.0, 0.32, 0.12) * azimuthGlow * horizonBand * twilight * 0.42;
                    float sunAlignment = max(dot(direction, sunDirection), 0.0);
                    sky += vec3(1.0, 0.82, 0.55) * pow(sunAlignment, 36.0) * uDaylight * 0.24;
                    sky += vec3(1.0, 0.92, 0.72) * pow(sunAlignment, 180.0) * uDaylight * 0.72;
                    float moonAlignment = max(dot(direction, moonDirection), 0.0);
                    sky += vec3(0.56, 0.68, 1.0) * pow(moonAlignment, 64.0) * (1.0 - uDaylight) * 0.13;
                    gl_FragColor = vec4(sky, 1.0);
                }
            `,
            side: THREE.BackSide,
            fog: false,
            depthWrite: false
        });
        this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 24), this.skyDomeMaterial);
        this.skyDome.renderOrder = -1;
        this.skyDome.frustumCulled = false;
        this.skyDome.visible = this.settings.shaders !== 'off';
        this.scene.add(this.skyDome);
        this.createPostProcessing();
        this.applyShaderMode();

        this.loop = this.loop.bind(this);
        this.bindEvents();
    }

    buildCloudTileGeometry() {
        const cells = 48, cellSize = 12, baseY = 72, topY = 76;
        const noise = new SimpleNoise(413);
        const scores = new Float32Array(cells * cells);
        for(let z = 0; z < cells; z++) {
            for(let x = 0; x < cells; x++) {
                const hashValue = Math.abs(Math.sin(x * 127.1 + z * 311.7) * 43758.5453);
                const jitter = (hashValue - Math.floor(hashValue)) * 0.035;
                scores[x + z * cells] = noise.fBm(x, z, 4, 0.075) + jitter;
            }
        }
        const orderedScores = Array.from(scores).sort((a, b) => a - b);
        const threshold = orderedScores[Math.floor(orderedScores.length * 0.65)];
        const filled = new Uint8Array(cells * cells);
        for(let i = 0; i < scores.length; i++) filled[i] = scores[i] >= threshold ? 1 : 0;

        const positions = [], colors = [], indices = [];
        const appendFace = (vertices, normalColor) => {
            const start = positions.length / 3;
            for(const [x, y, z] of vertices) {
                positions.push(x, y, z);
                colors.push(normalColor, normalColor, normalColor);
            }
            indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
        };
        const hasCloud = (x, z) => x >= 0 && x < cells && z >= 0 && z < cells && filled[x + z * cells] === 1;

        for(let z = 0; z < cells; z++) {
            for(let x = 0; x < cells; x++) {
                if(!hasCloud(x, z)) continue;
                const x0 = x * cellSize, x1 = x0 + cellSize;
                const z0 = z * cellSize, z1 = z0 + cellSize;
                appendFace([[x0, topY, z0], [x0, topY, z1], [x1, topY, z1], [x1, topY, z0]], 1);
                appendFace([[x0, baseY, z1], [x0, baseY, z0], [x1, baseY, z0], [x1, baseY, z1]], 0.7);
                if(!hasCloud(x - 1, z)) appendFace([[x0, baseY, z0], [x0, topY, z0], [x0, topY, z1], [x0, baseY, z1]], 0.85);
                if(!hasCloud(x + 1, z)) appendFace([[x1, baseY, z1], [x1, topY, z1], [x1, topY, z0], [x1, baseY, z0]], 0.85);
                if(!hasCloud(x, z - 1)) appendFace([[x1, baseY, z0], [x1, topY, z0], [x0, topY, z0], [x0, baseY, z0]], 0.85);
                if(!hasCloud(x, z + 1)) appendFace([[x0, baseY, z1], [x0, topY, z1], [x1, topY, z1], [x1, baseY, z1]], 0.85);
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geometry.setIndex(indices);
        geometry.computeBoundingSphere();
        return geometry;
    }

    updateCloudTilePositions() {
        const size = this.cloudTileSize;
        const baseX = Math.floor((this.player.pos.x - this.cloudDrift) / size) * size + this.cloudDrift;
        const baseZ = Math.floor(this.player.pos.z / size) * size;
        let index = 0;
        for(let dx = -1; dx <= 1; dx++) {
            for(let dz = -1; dz <= 1; dz++) {
                this.cloudTileMeshes[index++].position.set(baseX + dx * size, 0, baseZ + dz * size);
            }
        }
    }

    updateCloudLayer(dt) {
        this.cloudDrift = (this.cloudDrift + dt * 1.2) % this.cloudTileSize;
        this.updateCloudTilePositions();
    }

    createPrecipitation() {
        const rainCount = 1200, snowCount = 900;
        const camera = this.player.cam.position;
        this.rainDropState = new Float32Array(rainCount * 3);
        this.rainLinePositions = new Float32Array(rainCount * 6);
        this.rainColumnX = new Int32Array(rainCount);
        this.rainColumnZ = new Int32Array(rainCount);
        this.rainSurfaceY = new Float32Array(rainCount);
        this.rainCacheVersion = new Int32Array(rainCount);
        this.snowState = new Float32Array(snowCount * 3);
        this.snowPhases = new Float32Array(snowCount);
        this.snowPositions = new Float32Array(snowCount * 3);
        this.snowColumnX = new Int32Array(snowCount);
        this.snowColumnZ = new Int32Array(snowCount);
        this.snowSurfaceY = new Float32Array(snowCount);
        this.snowCacheVersion = new Int32Array(snowCount);
        for(let i = 0; i < rainCount; i++) {
            const index = i * 3;
            this.rainDropState[index] = camera.x + (Math.random() - 0.5) * 48;
            this.rainDropState[index + 1] = camera.y + (Math.random() - 0.5) * 32;
            this.rainDropState[index + 2] = camera.z + (Math.random() - 0.5) * 48;
        }
        for(let i = 0; i < snowCount; i++) {
            const index = i * 3;
            this.snowState[index] = camera.x + (Math.random() - 0.5) * 48;
            this.snowState[index + 1] = camera.y + (Math.random() - 0.5) * 32;
            this.snowState[index + 2] = camera.z + (Math.random() - 0.5) * 48;
            this.snowPhases[i] = Math.random() * Math.PI * 2;
        }
        const rainGeometry = new THREE.BufferGeometry();
        const rainPosition = new THREE.BufferAttribute(this.rainLinePositions, 3);
        rainPosition.setUsage(THREE.DynamicDrawUsage);
        rainGeometry.setAttribute('position', rainPosition);
        this.rainMaterial = new THREE.LineBasicMaterial({
            color: 0xc2d4e0,
            transparent: true,
            opacity: 0,
            depthWrite: false
        });
        this.rainLines = new THREE.LineSegments(rainGeometry, this.rainMaterial);
        this.rainLines.frustumCulled = false;
        this.rainLines.visible = false;
        this.scene.add(this.rainLines);

        const snowGeometry = new THREE.BufferGeometry();
        const snowPosition = new THREE.BufferAttribute(this.snowPositions, 3);
        snowPosition.setUsage(THREE.DynamicDrawUsage);
        snowGeometry.setAttribute('position', snowPosition);
        this.snowMaterial = new THREE.PointsMaterial({
            color: 0xffffff,
            size: 5,
            sizeAttenuation: false,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            fog: false
        });
        this.snowParticles = new THREE.Points(snowGeometry, this.snowMaterial);
        this.snowParticles.frustumCulled = false;
        this.snowParticles.visible = false;
        this.scene.add(this.snowParticles);
    }

    setWeather(state, announce = true) {
        if(!['clear', 'rain', 'thunder'].includes(state)) return false;
        this.weather = state;
        const minDuration = state === 'clear' ? 300 : 120;
        const maxDuration = state === 'clear' ? 720 : 300;
        this.weatherTimer = minDuration + Math.random() * (maxDuration - minDuration);
        this.nextLightningIn = state === 'thunder' ? 10 + Math.random() * 30 : Infinity;
        this.lightningRemaining = 0;
        this.lightningElapsed = 0;
        this.lightningFlash = 0;
        this.thunderDelay = -1;
        if(announce) {
            const messages = {
                clear: 'Céu limpo.',
                rain: 'Começou a chover.',
                thunder: 'Começou uma trovoada.'
            };
            showToast(messages[state]);
        }
        return true;
    }

    updateWeather(dt) {
        if(!this.canPlay()) return;
        this.weatherTimer -= dt;
        if(this.weatherTimer <= 0) {
            const next = this.weather === 'clear'
                ? (Math.random() < 0.2 ? 'thunder' : 'rain')
                : 'clear';
            this.setWeather(next);
        }

        this.lightningFlash = 0;
        if(this.weather !== 'thunder') return;
        if(this.thunderDelay >= 0) {
            this.thunderDelay -= dt;
            if(this.thunderDelay <= 0) {
                this.audio.playThunder();
                this.thunderDelay = -1;
            }
        }
        if(this.lightningRemaining > 0) {
            this.lightningElapsed += dt;
            this.lightningRemaining -= dt;
            if(this.lightningElapsed < 0.045) this.lightningFlash = 1;
            else if(this.lightningElapsed >= 0.075 && this.lightningElapsed < 0.12) this.lightningFlash = 0.78;
            if(this.lightningRemaining <= 0) this.lightningFlash = 0;
        } else {
            this.nextLightningIn -= dt;
            if(this.nextLightningIn <= 0) {
                this.lightningRemaining = 0.15;
                this.lightningElapsed = 0;
                this.thunderDelay = 0.4 + Math.random() * 2.1;
                this.nextLightningIn = 10 + Math.random() * 30;
            }
        }
    }

    updatePrecipitation(dt) {
        const camera = this.player.cam.position;
        let desiredKind = 'none';
        if(this.started && this.weather !== 'clear') {
            const biome = this.world.getBiome(Math.floor(this.player.pos.x), Math.floor(this.player.pos.z));
            if(biome === 'snow') desiredKind = 'snow';
            else if(biome !== 'desert') desiredKind = 'rain';
        }
        if(desiredKind !== 'none') this.precipitationKind = desiredKind;
        const target = desiredKind === 'none' ? 0 : 1;
        const fade = dt / 5;
        this.precipitationIntensity += Math.sign(target - this.precipitationIntensity) *
            Math.min(Math.abs(target - this.precipitationIntensity), fade);
        if(target === 0 && this.precipitationIntensity <= 0.001) {
            this.precipitationIntensity = 0;
            this.precipitationKind = 'none';
        }
        const intensity = this.precipitationIntensity;
        this.rainMaterial.opacity = intensity * 0.48;
        this.snowMaterial.opacity = intensity * 0.94;
        this.rainLines.visible = this.precipitationKind === 'rain' && intensity > 0;
        this.snowParticles.visible = this.precipitationKind === 'snow' && intensity > 0;
        if(intensity <= 0 || this.precipitationKind === 'none') return;

        const time = SHADER_UNIFORMS.uTime.value;
        if(this.precipitationKind === 'rain') {
            for(let i = 0; i < 1200; i++) {
                const index = i * 3;
                let x = this.rainDropState[index];
                let y = this.rainDropState[index + 1] - 22 * dt;
                let z = this.rainDropState[index + 2];
                if(Math.abs(x - camera.x) > 24 || Math.abs(z - camera.z) > 24) {
                    x = camera.x + (Math.random() - 0.5) * 48;
                    z = camera.z + (Math.random() - 0.5) * 48;
                    y = camera.y + 16;
                }
                const columnX = Math.floor(x), columnZ = Math.floor(z);
                if(this.rainCacheVersion[i] !== this.world.surfaceCacheVersion ||
                   this.rainColumnX[i] !== columnX || this.rainColumnZ[i] !== columnZ) {
                    this.rainColumnX[i] = columnX;
                    this.rainColumnZ[i] = columnZ;
                    this.rainSurfaceY[i] = this.world.getCachedSurfaceY(columnX, columnZ);
                    this.rainCacheVersion[i] = this.world.surfaceCacheVersion;
                }
                if(y < this.rainSurfaceY[i] + 0.15 || y < camera.y - 16) {
                    x = camera.x + (Math.random() - 0.5) * 48;
                    z = camera.z + (Math.random() - 0.5) * 48;
                    y = camera.y + 16;
                }
                this.rainDropState[index] = x;
                this.rainDropState[index + 1] = y;
                this.rainDropState[index + 2] = z;
                const lineIndex = i * 6;
                this.rainLinePositions[lineIndex] = x;
                this.rainLinePositions[lineIndex + 1] = y;
                this.rainLinePositions[lineIndex + 2] = z;
                this.rainLinePositions[lineIndex + 3] = x + 0.09;
                this.rainLinePositions[lineIndex + 4] = y - 0.55;
                this.rainLinePositions[lineIndex + 5] = z + 0.03;
            }
            this.rainLines.geometry.attributes.position.needsUpdate = true;
        } else if(this.precipitationKind === 'snow') {
            for(let i = 0; i < 900; i++) {
                const index = i * 3;
                let x = this.snowState[index] + Math.sin(time * 0.8 + this.snowPhases[i]) * 0.35 * dt;
                let y = this.snowState[index + 1] - 2.5 * dt;
                let z = this.snowState[index + 2] + Math.cos(time * 0.65 + this.snowPhases[i]) * 0.22 * dt;
                if(Math.abs(x - camera.x) > 24 || Math.abs(z - camera.z) > 24) {
                    x = camera.x + (Math.random() - 0.5) * 48;
                    z = camera.z + (Math.random() - 0.5) * 48;
                    y = camera.y + 16;
                }
                const columnX = Math.floor(x), columnZ = Math.floor(z);
                if(this.snowCacheVersion[i] !== this.world.surfaceCacheVersion ||
                   this.snowColumnX[i] !== columnX || this.snowColumnZ[i] !== columnZ) {
                    this.snowColumnX[i] = columnX;
                    this.snowColumnZ[i] = columnZ;
                    this.snowSurfaceY[i] = this.world.getCachedSurfaceY(columnX, columnZ);
                    this.snowCacheVersion[i] = this.world.surfaceCacheVersion;
                }
                if(y < this.snowSurfaceY[i] + 0.15 || y < camera.y - 16) {
                    x = camera.x + (Math.random() - 0.5) * 48;
                    z = camera.z + (Math.random() - 0.5) * 48;
                    y = camera.y + 16;
                }
                this.snowState[index] = x;
                this.snowState[index + 1] = y;
                this.snowState[index + 2] = z;
                this.snowPositions[index] = x;
                this.snowPositions[index + 1] = y;
                this.snowPositions[index + 2] = z;
            }
            this.snowParticles.geometry.attributes.position.needsUpdate = true;
        }
    }

    applySettings(refreshChunks = true) {
        CONFIG.RENDER_DISTANCE = this.settings.renderDistance;
        CONFIG.UNLOAD_DISTANCE = this.settings.renderDistance + 2;
        CONFIG.FOV = this.settings.fov;
        if(this.player?.cam) {
            this.player.cam.fov = this.settings.fov;
            this.player.cam.updateProjectionMatrix();
        }
        this.audio?.setVolume(this.settings.volume / 100);
        this.audio?.setMusicVolume(this.settings.music / 100);
        this.applyShaderMode();
        const debug = document.getElementById('debug-info');
        if(debug) debug.style.display = this.settings.showDebug ? 'block' : 'none';
        if(refreshChunks && this.world && this.player) {
            this.world.center = null;
            this.world.updateAround(this.player.pos.x, this.player.pos.z);
        }
    }

    applyShaderMode() {
        const mode = ['off', 'fast', 'ultra'].includes(this.settings.shaders) ? this.settings.shaders : 'off';
        SHADER_UNIFORMS.uWave.value = mode === 'off' ? 0 : 1;
        if(this.skyDome) this.skyDome.visible = mode !== 'off';
        const overlay = document.getElementById('underwater-overlay');
        if(overlay) overlay.style.display = mode === 'off' ? '' : 'none';
        if(this.postMaterial) this.postMaterial.uniforms.uUltra.value = mode === 'ultra' ? 1 : 0;
        this.applyShadowPreset(mode);
    }

    createPostProcessing() {
        const makeTarget = depthBuffer => new THREE.WebGLRenderTarget(1, 1, {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            format: THREE.RGBAFormat,
            depthBuffer,
            stencilBuffer: false
        });
        this.postSceneTarget = makeTarget(true);
        this.postBrightTarget = makeTarget(false);
        this.postBlurTargetA = makeTarget(false);
        this.postBlurTargetB = makeTarget(false);
        this.postScene = new THREE.Scene();
        this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
        this.postCamera.position.z = 1;
        const vertexShader = `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `;
        this.postBrightMaterial = new THREE.ShaderMaterial({
            uniforms: { tDiffuse: { value: null } },
            vertexShader,
            fragmentShader: `
                uniform sampler2D tDiffuse;
                varying vec2 vUv;
                void main() {
                    vec3 color = texture2D(tDiffuse, vUv).rgb;
                    float brightness = max(max(color.r, color.g), color.b);
                    float knee = 0.12;
                    float softThreshold = clamp(brightness - 0.85 + knee, 0.0, 2.0 * knee);
                    softThreshold = softThreshold * softThreshold / (4.0 * knee + 0.0001);
                    float contribution = clamp(max(brightness - 0.85, softThreshold) / max(brightness, 0.001), 0.0, 1.0);
                    gl_FragColor = vec4(color * contribution, 1.0);
                }
            `,
            depthTest: false,
            depthWrite: false,
            toneMapped: false
        });
        this.postBlurMaterial = new THREE.ShaderMaterial({
            uniforms: {
                tDiffuse: { value: null },
                uDirection: { value: new THREE.Vector2(1, 0) },
                uTexelSize: { value: new THREE.Vector2(1, 1) }
            },
            vertexShader,
            fragmentShader: `
                uniform sampler2D tDiffuse;
                uniform vec2 uDirection;
                uniform vec2 uTexelSize;
                varying vec2 vUv;
                void main() {
                    vec2 offset = uDirection * uTexelSize;
                    vec3 color = texture2D(tDiffuse, vUv).rgb * 0.227027;
                    color += texture2D(tDiffuse, vUv + offset * 1.0).rgb * 0.194595;
                    color += texture2D(tDiffuse, vUv - offset * 1.0).rgb * 0.194595;
                    color += texture2D(tDiffuse, vUv + offset * 2.0).rgb * 0.121622;
                    color += texture2D(tDiffuse, vUv - offset * 2.0).rgb * 0.121622;
                    color += texture2D(tDiffuse, vUv + offset * 3.0).rgb * 0.054054;
                    color += texture2D(tDiffuse, vUv - offset * 3.0).rgb * 0.054054;
                    color += texture2D(tDiffuse, vUv + offset * 4.0).rgb * 0.016216;
                    color += texture2D(tDiffuse, vUv - offset * 4.0).rgb * 0.016216;
                    gl_FragColor = vec4(color, 1.0);
                }
            `,
            depthTest: false,
            depthWrite: false,
            toneMapped: false
        });
        this.postMaterial = new THREE.ShaderMaterial({
            uniforms: {
                tDiffuse: { value: null },
                tBloom: { value: null },
                tBright: { value: null },
                uResolution: { value: new THREE.Vector2(1, 1) },
                uSunPosition: { value: new THREE.Vector2(0.5, 0.5) },
                uTime: { value: 0 },
                uDaylight: { value: 1 },
                uSunElevation: { value: 1 },
                uUnderwater: { value: 0 },
                uUltra: { value: 0 },
                uGodRayStrength: { value: 0 }
            },
            vertexShader,
            fragmentShader: `
                uniform sampler2D tDiffuse;
                uniform sampler2D tBloom;
                uniform sampler2D tBright;
                uniform vec2 uResolution;
                uniform vec2 uSunPosition;
                uniform float uTime;
                uniform float uDaylight;
                uniform float uSunElevation;
                uniform float uUnderwater;
                uniform float uUltra;
                uniform float uGodRayStrength;
                varying vec2 vUv;
                vec3 acesFit(vec3 color) {
                    return clamp((color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14), 0.0, 1.0);
                }
                void main() {
                    vec2 uv = vUv;
                    if(uUnderwater > 0.5) {
                        uv += vec2(
                            sin(vUv.y * 16.0 + uTime * 1.4),
                            cos(vUv.x * 18.0 - uTime * 1.1)
                        ) * 0.0025;
                    }
                    vec3 color = texture2D(tDiffuse, uv).rgb;
                    if(uUltra > 0.5) {
                        color += texture2D(tBloom, uv).rgb * 0.25;
                        if(uGodRayStrength > 0.0) {
                            vec2 rayUv = uv;
                            vec2 rayStep = (uv - uSunPosition) * (0.82 / 28.0);
                            vec3 rays = vec3(0.0);
                            for(int sampleIndex = 0; sampleIndex < 28; sampleIndex++) {
                                rayUv -= rayStep;
                                rays += texture2D(tBright, rayUv).rgb;
                            }
                            float edgeDistance = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
                            float edgeFade = smoothstep(0.0, 0.18, edgeDistance);
                            color += rays * (0.0125 * uGodRayStrength * uDaylight * edgeFade);
                        }
                    }
                    color = acesFit(max(color, vec3(0.0)));
                    float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
                    color = mix(vec3(luminance), color, 1.0);
                    float contrastPivot = mix(0.29, 0.56, uDaylight);
                    color = (color - contrastPivot) * 1.55 + contrastPivot;
                    float sunset = 1.0 - smoothstep(0.06, 0.34, abs(uSunElevation));
                    float warmGrade = uDaylight * (0.025 + sunset * 0.2);
                    color = mix(color, color * vec3(1.08, 0.97, 0.84), warmGrade);
                    float nightGrade = (1.0 - uDaylight) * 0.18;
                    color *= mix(vec3(1.0), vec3(0.78, 0.88, 1.12), nightGrade);
                    float gradedLuminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
                    color = mix(vec3(gradedLuminance), color, mix(0.72, 0.81, uDaylight));
                    if(uUnderwater > 0.5) {
                        color = mix(color, color * vec3(0.48, 1.02, 1.16) + vec3(0.0, 0.035, 0.055), 0.74);
                    }
                    color *= mix(0.985, 1.0, uDaylight);
                    vec2 vignetteUv = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
                    float vignette = 1.0 - smoothstep(0.32, 0.92, length(vignetteUv));
                    float vignetteStrength = mix(0.24, 0.48, uUnderwater);
                    color *= mix(1.0 - vignetteStrength, 1.0, vignette);
                    gl_FragColor = vec4(color, 1.0);
                }
            `,
            depthTest: false,
            depthWrite: false,
            toneMapped: false
        });
        this.postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
        this.postQuad.frustumCulled = false;
        this.postScene.add(this.postQuad);
        this.postTargetWidth = 0;
        this.postTargetHeight = 0;
        this.postBrightWidth = 1;
        this.postBrightHeight = 1;
        this.postQuarterWidth = 1;
        this.postQuarterHeight = 1;
        this.lastPostPixelRatio = 0;
        this.postLogicalSize = new THREE.Vector2();
        this.sunScreenPosition = new THREE.Vector3();
        this.resizePostProcessingTargets();
    }

    resizePostProcessingTargets() {
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
        if(Math.abs(this.renderer.getPixelRatio() - pixelRatio) > 0.001) {
            this.renderer.setPixelRatio(pixelRatio);
        }
        this.renderer.getSize(this.postLogicalSize);
        if(this.postLogicalSize.x !== window.innerWidth || this.postLogicalSize.y !== window.innerHeight) {
            this.renderer.setSize(window.innerWidth, window.innerHeight, false);
        }
        const width = Math.max(1, Math.floor(window.innerWidth * pixelRatio));
        const height = Math.max(1, Math.floor(window.innerHeight * pixelRatio));
        if(width === this.postTargetWidth && height === this.postTargetHeight && pixelRatio === this.lastPostPixelRatio) return;
        this.postTargetWidth = width;
        this.postTargetHeight = height;
        this.postBrightWidth = Math.max(1, Math.floor(width / 2));
        this.postBrightHeight = Math.max(1, Math.floor(height / 2));
        this.postQuarterWidth = Math.max(1, Math.floor(width / 4));
        this.postQuarterHeight = Math.max(1, Math.floor(height / 4));
        this.postSceneTarget.setSize(width, height);
        this.postBrightTarget.setSize(this.postBrightWidth, this.postBrightHeight);
        this.postBlurTargetA.setSize(this.postQuarterWidth, this.postQuarterHeight);
        this.postBlurTargetB.setSize(this.postQuarterWidth, this.postQuarterHeight);
        this.postMaterial.uniforms.uResolution.value.set(width, height);
        this.lastPostPixelRatio = pixelRatio;
    }

    renderPostPass(material, target) {
        this.postQuad.material = material;
        this.renderer.setRenderTarget(target);
        this.renderer.render(this.postScene, this.postCamera);
    }

    renderScene() {
        this.resizePostProcessingTargets();
        const mode = ['off', 'fast', 'ultra'].includes(this.settings.shaders) ? this.settings.shaders : 'off';
        if(mode === 'off') {
            this.renderer.setRenderTarget(null);
            this.renderer.render(this.scene, this.player.cam);
            return;
        }
        this.renderer.setRenderTarget(this.postSceneTarget);
        this.renderer.render(this.scene, this.player.cam);
        if(mode === 'ultra') {
            this.postBrightMaterial.uniforms.tDiffuse.value = this.postSceneTarget.texture;
            this.renderPostPass(this.postBrightMaterial, this.postBrightTarget);
            this.postBlurMaterial.uniforms.tDiffuse.value = this.postBrightTarget.texture;
            this.postBlurMaterial.uniforms.uDirection.value.set(1, 0);
            this.postBlurMaterial.uniforms.uTexelSize.value.set(1 / this.postBrightWidth, 1 / this.postBrightHeight);
            this.renderPostPass(this.postBlurMaterial, this.postBlurTargetA);
            this.postBlurMaterial.uniforms.tDiffuse.value = this.postBlurTargetA.texture;
            this.postBlurMaterial.uniforms.uDirection.value.set(0, 1);
            this.postBlurMaterial.uniforms.uTexelSize.value.set(1 / this.postQuarterWidth, 1 / this.postQuarterHeight);
            this.renderPostPass(this.postBlurMaterial, this.postBlurTargetB);
        }
        const camera = this.player.cam;
        camera.updateMatrixWorld();
        this.sunScreenPosition.copy(this.sunMesh.position).project(camera);
        const sunInFront = this.sunScreenPosition.z >= -1 && this.sunScreenPosition.z <= 1 &&
            Math.abs(this.sunScreenPosition.x) <= 1.2 && Math.abs(this.sunScreenPosition.y) <= 1.2 &&
            this.daylight > 0.05;
        const uniforms = this.postMaterial.uniforms;
        uniforms.tDiffuse.value = this.postSceneTarget.texture;
        uniforms.tBloom.value = mode === 'ultra' ? this.postBlurTargetB.texture : this.postSceneTarget.texture;
        uniforms.tBright.value = mode === 'ultra' ? this.postBrightTarget.texture : this.postSceneTarget.texture;
        uniforms.uTime.value = SHADER_UNIFORMS.uTime.value;
        uniforms.uDaylight.value = this.daylight;
        uniforms.uSunElevation.value = this.sunDirection.y;
        uniforms.uUnderwater.value = this.player.headUnderwater ? 1 : 0;
        uniforms.uUltra.value = mode === 'ultra' ? 1 : 0;
        uniforms.uGodRayStrength.value = sunInFront ? 1 : 0;
        uniforms.uSunPosition.value.set(this.sunScreenPosition.x * 0.5 + 0.5, this.sunScreenPosition.y * 0.5 + 0.5);
        this.postQuad.material = this.postMaterial;
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.postScene, this.postCamera);
    }

    applyShadowPreset(preset) {
        const mode = ['off', 'fast', 'ultra'].includes(preset) ? preset : 'off';
        if(mode === this.shadowPreset) return;
        this.shadowPreset = mode;
        const quality = {
            off: { type: THREE.BasicShadowMap, size: 512 },
            fast: { type: THREE.PCFShadowMap, size: 1024 },
            ultra: { type: THREE.PCFSoftShadowMap, size: 2048 }
        }[mode];
        this.renderer.shadowMap.type = quality.type;
        this.sunLight.shadow.mapSize.set(quality.size, quality.size);
        if(this.sunLight.shadow.map) {
            this.sunLight.shadow.map.dispose();
            this.sunLight.shadow.map = null;
        }
        this.sunLight.shadow.bias = mode === 'off' ? 0 : -0.0005;
        this.sunLight.shadow.normalBias = mode === 'off' ? 0 : 0.02;
        this.sunLight.shadow.camera.updateProjectionMatrix();
        const materials = new Set([this.world?.matOpaque, this.world?.matTrans]);
        this.scene.traverse(object => {
            if(!object.material) return;
            for(const material of Array.isArray(object.material) ? object.material : [object.material]) {
                if(material) materials.add(material);
            }
        });
        for(const material of materials) if(material) material.needsUpdate = true;
    }

    loadSave() {
        const data = readWorld();
        if(!data) return false;
        try {
            this.world.edits = new Map(Object.entries(data.edits || {}).map(([key, entries]) => [key, new Map(entries)]));
            this.world.starterLoot = new Map(Array.isArray(data.starterLoot) ? data.starterLoot : STARTER_LOOT);
            const savedPlayer = data.player || {};
            const player = this.player;
            for(const key of ['x', 'y', 'z', 'yaw', 'pitch', 'hp', 'hunger']) {
                if(Number.isFinite(Number(savedPlayer[key]))) {
                    if(key === 'x' || key === 'y' || key === 'z') player.pos[key] = Number(savedPlayer[key]);
                    else player[key] = Number(savedPlayer[key]);
                }
            }
            player.spawnPoint = Array.isArray(savedPlayer.spawn) &&
                savedPlayer.spawn.length === 3 && savedPlayer.spawn.every(Number.isFinite)
                ? new THREE.Vector3(...savedPlayer.spawn)
                : null;
            player.hp = Math.max(0, Math.min(player.maxHp, player.hp));
            player.hunger = Math.max(0, Math.min(player.maxHunger, player.hunger));
            if(player.hp <= 0) {
                player.hp = player.maxHp;
                player.hunger = player.maxHunger;
                if(player.spawnPoint) player.pos.copy(player.spawnPoint);
                else player.pos.set(8.5, 25.0, 10.5);
            }
            if(Array.isArray(savedPlayer.inv)) {
                player.inv = Array.from({ length: 36 }, (_, i) => {
                    const item = savedPlayer.inv[i];
                    return item && Number.isFinite(Number(item.id)) && Number.isFinite(Number(item.count))
                        ? { id: Number(item.id), count: Math.max(1, Number(item.count)) }
                        : null;
                });
            }
            player.selectedSlot = Math.max(0, Math.min(8, Number(savedPlayer.selectedSlot) || 0));
            player.visitedBiomes = new Set(Array.isArray(savedPlayer.visitedBiomes) ? savedPlayer.visitedBiomes : ['plains']);
            if(Number.isFinite(Number(data.timeOfDay))) this.timeOfDay = ((Number(data.timeOfDay) % 1) + 1) % 1;
            if(['clear', 'rain', 'thunder'].includes(data.weather)) this.weather = data.weather;
            if(Number.isFinite(Number(data.weatherTimer)) && Number(data.weatherTimer) > 0) {
                this.weatherTimer = Number(data.weatherTimer);
            }
            this.tutorial.step = Math.max(1, Math.min(6, Number(data.tutorialStep) || 1));
            this.tutorial.renderUI();
            player.renderHotbar();
            player.renderHealth();
            player.renderHunger();
            this.loadedSave = true;
            return true;
        } catch {
            return false;
        }
    }

    saveGame(manual = false) {
        if(!this.started && !this.loadedSave) return false;
        const player = this.player;
        const data = {
            v: 1,
            edits: Object.fromEntries(Array.from(this.world.edits, ([key, entries]) => [key, Array.from(entries.entries())])),
            starterLoot: Array.from(this.world.starterLoot.entries()),
            player: {
                x: player.pos.x,
                y: player.pos.y,
                z: player.pos.z,
                yaw: player.yaw,
                pitch: player.pitch,
                hp: player.hp,
                hunger: player.hunger,
                inv: player.inv.map(item => item && { ...item }),
                selectedSlot: player.selectedSlot,
                visitedBiomes: Array.from(player.visitedBiomes),
                spawn: player.spawnPoint ? [player.spawnPoint.x, player.spawnPoint.y, player.spawnPoint.z] : undefined
            },
            timeOfDay: this.timeOfDay,
            weather: this.weather,
            weatherTimer: this.weatherTimer,
            tutorialStep: this.tutorial.step
        };
        try {
            localStorage.setItem(WORLD_KEY, JSON.stringify(data));
            this.loadedSave = true;
            if(manual) showToast('Mundo salvo');
            return true;
        } catch {
            return false;
        }
    }

    get isNight() {
        return this.timeOfDay >= 0.53 && this.timeOfDay <= 0.97;
    }

    async sleepAtBed(x, y, z) {
        if(this.sleeping) return false;
        this.sleeping = true;
        this.resetInput();
        this.releaseLock();
        this.syncControls();
        const overlay = document.getElementById('sleep-fade');
        overlay.style.transitionDuration = '1.2s';
        overlay.classList.add('active');
        await new Promise(resolve => setTimeout(resolve, 1200));

        this.timeOfDay = 0;
        this.setWeather('clear', false);
        this.player.spawnPoint = new THREE.Vector3(x + 0.5, y + 1.6, z + 0.5);
        this.updateDayNight(0);
        XboxAchv.unlock('Sweet Dreams');
        this.saveGame(false);

        overlay.style.transitionDuration = '1s';
        overlay.classList.remove('active');
        await new Promise(resolve => setTimeout(resolve, 1000));
        overlay.style.transitionDuration = '';
        this.sleeping = false;
        this.syncControls();
        showToast("Você descansou. Ponto de renascimento definido.");
        return true;
    }

    requestLock() {
        this.syncControls();
        const canvas = this.renderer.domElement;
        if(!this.canPlay() || this.touchMode || this.locked || !canvas.requestPointerLock) return;
        try {
            canvas.requestPointerLock()?.catch(() => this.syncControls());
        } catch {
            this.syncControls();
        }
    }

    releaseLock() {
        if(this.locked) document.exitPointerLock?.();
    }

    get touchMode() {
        return this.touchMedia.matches || this.hasUsedTouch;
    }

    get locked() {
        return document.pointerLockElement === this.renderer.domElement;
    }

    canPlay() {
        return this.started && !this.paused && !this.sleeping && !this.craftingUI.open && this.player.hp > 0;
    }

    updateTorchLights(now) {
        const held = this.player.getHeldItem();
        const holdingTorch = held?.id === BLOCKS.TORCH;
        const poolStart = holdingTorch ? 1 : 0;
        if(holdingTorch) {
            const light = this.torchLights[0];
            light.position.copy(this.player.cam.position);
            light.distance = 9;
            light.intensity = 1.1;
        }
        if(now - this.lastTorchLightUpdate >= 250 || holdingTorch !== this.lastTorchHeld) {
            this.lastTorchLightUpdate = now;
            this.lastTorchHeld = holdingTorch;
            const p = this.player.pos;
            const nearby = [];
            for(const torches of this.world.torchesByChunk.values()) {
                for(const torch of torches) {
                    const dx = torch[0] + 0.5 - p.x;
                    const dy = torch[1] + 0.7 - p.y;
                    const dz = torch[2] + 0.5 - p.z;
                    const distanceSq = dx * dx + dy * dy + dz * dz;
                    if(distanceSq <= 24 * 24) nearby.push({ torch, distanceSq });
                }
            }
            nearby.sort((a, b) => a.distanceSq - b.distanceSq);
            for(let i = 0; i < this.torchLights.length; i++) {
                if(holdingTorch && i === 0) continue;
                const light = this.torchLights[i];
                const entry = nearby[i - poolStart];
                light.distance = 11;
                if(entry) {
                    const [x, y, z] = entry.torch;
                    light.position.set(x + 0.5, y + 0.7, z + 0.5);
                    light.intensity = 1.35;
                } else {
                    light.intensity = 0;
                }
            }
        }
    }

    syncControls() {
        const active = this.canPlay();
        this.lockBanner.style.display = active && !this.touchMode && !this.locked ? 'block' : 'none';
        this.mobileControls.classList.toggle('active', active);
    }

    resetInput() {
        this.player.keys = {};
        this.player.doubleTapSprint = false;
        this.player.lastWPress = -Infinity;
        this.player.stopMining();
        this.highlightBox.visible = false;
    }

    startGame() {
        if(this.started) return;
        this.audio.activate();
        this.audio.playUI();
        this.world.center = null;
        this.world.buildInitialChunks(this.player.pos.x, this.player.pos.z);
        if (!this.hasSpawnedMobs) {
            this.mobs.spawnInitial();
            this.hasSpawnedMobs = true;
        }
        this.started = true;
        this.paused = false;
        this.audio.setMusicMode(this.isNight ? 'night' : 'day', 5);
        this.player.handGroup.visible = true;
        this.player.cam.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');
        document.getElementById('main-menu').style.display = 'none';
        document.getElementById('hud').style.display = 'block';
        this.lastTime = performance.now();
        this.frames = 0;
        this.fpsTime = 0;
        this.frame = requestAnimationFrame(this.loop);
        this.requestLock();
    }

    setPaused(state) {
        this.paused = state;
        if(state) this.saveGame(false);
        const pm = document.getElementById('pause-menu');
        this.resetInput();
        this.syncControls();
        if(state) {
            this.releaseLock();
            pm.style.display = 'flex';
            document.getElementById('btn-resume').focus();
        } else {
            pm.style.display = 'none';
            this.requestLock();
        }
    }

    updateDayNight(dt) {
        const wasNight = this.isNight;
        if(this.canPlay()) this.timeOfDay = (this.timeOfDay + dt / DAY_SECONDS) % 1;

        const raining = this.weather === 'rain' || this.weather === 'thunder';
        const elevation = Math.sin(this.timeOfDay * Math.PI * 2);
        const horizon = Math.max(0, Math.min(1, (elevation + 0.12) / 0.30));
        const sunDaylight = horizon * horizon * (3 - 2 * horizon);
        this.daylight = sunDaylight * (raining ? 0.82 : 1);
        this.currentSkyColor.copy(this.nightSkyColor).lerp(this.daySkyColor, this.daylight);
        const warmth = Math.max(0, 1 - Math.abs(elevation) / 0.25);
        this.currentSkyColor.lerp(this.warmSkyColor, warmth * 0.55);
        if(raining) this.currentSkyColor.lerp(this.rainSkyColor, 0.6);
        if(this.lightningFlash > 0) {
            this.currentSkyColor.lerp(this.lightningSkyColor, this.lightningFlash * 0.8);
        }
        this.cloudTint.copy(this.nightCloudColor).lerp(this.dayCloudColor, this.daylight);
        this.cloudTint.lerp(this.twilightCloudColor, warmth * 0.9);
        if(raining) this.cloudTint.lerp(this.rainCloudColor, 0.6);
        if(this.lightningFlash > 0) this.cloudTint.lerp(this.lightningCloudColor, this.lightningFlash * 0.55);
        this.cloudMaterial.color.copy(this.cloudTint);
        this.scene.background.copy(this.currentSkyColor);
        this.scene.fog.color.copy(this.currentSkyColor);
        this.scene.fog.density = this.baseFogDensity * (raining ? 1.4 : 1);
        this.ambientLight.intensity = (0.22 + (0.68 - 0.22) * this.daylight) *
            (raining ? 0.8 : 1) + this.lightningFlash * 0.85;
        this.sunLight.color.copy(this.nightSunColor).lerp(this.daySunColor, this.daylight);
        this.sunLight.intensity = (0.06 + (0.85 - 0.06) * this.daylight) * (raining ? 0.45 : 1);

        const angle = this.timeOfDay * Math.PI * 2;
        this.sunDirection.set(Math.cos(angle), elevation, Math.sin(angle) * 0.2).normalize();
        SHADER_UNIFORMS.uSunDir.value.copy(this.sunDirection);
        SHADER_UNIFORMS.uSkyColor.value.copy(this.currentSkyColor);
        SHADER_UNIFORMS.uDaylight.value = this.daylight;
        this.sunLight.target.position.copy(this.player.pos);
        this.sunLight.position.copy(this.player.pos).addScaledVector(this.sunDirection, 70);
        this.skyDome.position.copy(this.player.cam.position);
        this.sunMesh.position.copy(this.player.cam.position).addScaledVector(this.sunDirection, 150);
        this.sunMesh.quaternion.copy(this.player.cam.quaternion);
        this.sunMesh.material.opacity = this.daylight;
        this.moonMesh.position.copy(this.player.cam.position).addScaledVector(this.sunDirection, -150);
        this.moonMesh.quaternion.copy(this.player.cam.quaternion);
        this.moonMesh.material.opacity = 1 - this.daylight;
        this.stars.position.copy(this.player.cam.position);
        this.starMaterial.opacity = (1 - sunDaylight) * (1 - this.precipitationIntensity);

        this.dayHudTimer += dt;
        if(this.dayHudTimer >= 1) {
            this.dayHudTimer %= 1;
            const minutes = Math.floor(((6 + this.timeOfDay * 24) % 24) * 60);
            const hoursText = String(Math.floor(minutes / 60)).padStart(2, '0');
            const minutesText = String(minutes % 60).padStart(2, '0');
            const tc = document.getElementById('time-counter');
            if(tc) tc.innerText = `Hora: ${hoursText}:${minutesText}`;
        }

        if(this.canPlay() && wasNight !== this.isNight) {
            showToast(this.isNight ? "A noite caiu! Cuidado com os monstros!" : "Amanheceu!");
        }
    }

    toggleDayNight() {
        const wasNight = this.isNight;
        this.timeOfDay = wasNight ? 0 : 0.5;
        this.updateDayNight(0);
        showToast(wasNight ? "Amanheceu!" : "A noite caiu! Cuidado com os monstros!");
    }

    updateAmbienceEnvironment(dt) {
        this.environmentScanTimer -= dt;
        if(this.environmentScanTimer > 0) return;
        this.environmentScanTimer = 0.5;
        const x = Math.floor(this.player.pos.x);
        const y = Math.floor(this.player.pos.y - 0.1);
        const z = Math.floor(this.player.pos.z);
        const headBlock = this.world.getG(x, y, z);
        let skyExposed = true;
        for(let scanY = y + 1; scanY < CONFIG.CHUNK_HEIGHT; scanY++) {
            const blockId = this.world.getG(x, scanY, z);
            if(BLOCK_PROPS[blockId]?.solid && !BLOCK_PROPS[blockId].trans) {
                skyExposed = false;
                break;
            }
        }
        let nearWater = false;
        for(let dy = -4; dy <= 4 && !nearWater; dy++) {
            for(let dz = -4; dz <= 4 && !nearWater; dz++) {
                for(let dx = -4; dx <= 4; dx++) {
                    if(this.world.getG(x + dx, y + dy, z + dz) === BLOCKS.WATER) {
                        nearWater = true;
                        break;
                    }
                }
            }
        }
        this.environmentState = { skyExposed, nearWater, underwater: headBlock === BLOCKS.WATER };
    }

    bindEvents() {
        const activateAudio = () => this.audio.activate();
        window.addEventListener('pointerdown', activateAudio, { capture: true });
        window.addEventListener('keydown', activateAudio, { capture: true });
        window.addEventListener('touchstart', activateAudio, { capture: true });
        window.addEventListener('resize', () => {
            this.player.cam.aspect = window.innerWidth / window.innerHeight;
            this.player.cam.updateProjectionMatrix();
            this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
            this.renderer.setSize(window.innerWidth, window.innerHeight);
            this.resizePostProcessingTargets();
        });
        this.touchMedia.addEventListener('change', () => {
            if(this.touchMode) this.releaseLock();
            this.resetInput();
            this.syncControls();
        });

        document.getElementById('btn-resume').onclick = () => this.setPaused(false);
        document.getElementById('btn-save-world').onclick = () => this.saveGame(true);
        document.getElementById('btn-toggle-time').onclick = () => {
            this.toggleDayNight();
            this.setPaused(false);
        };
        document.getElementById('btn-toggle-weather').onclick = () => {
            const nextWeather = { clear: 'rain', rain: 'thunder', thunder: 'clear' }[this.weather];
            this.setWeather(nextWeather);
            this.setPaused(false);
        };
        document.getElementById('btn-main-menu').onclick = () => {
            this.saveGame(false);
            this.started = false;
            this.paused = false;
            cancelAnimationFrame(this.frame);
            this.resetInput();
            this.releaseLock();
            this.syncControls();
            this.player.handGroup.visible = false;
            document.getElementById('pause-menu').style.display = 'none';
            document.getElementById('hud').style.display = 'none';
            document.getElementById('main-menu').style.display = 'flex';
            document.dispatchEvent(new Event('behemoth:menu'));
        };

        window.addEventListener('beforeunload', () => {
            if(this.started) this.saveGame(false);
        });

        document.getElementById('btn-respawn').onclick = () => this.player.respawn();
        document.getElementById('pointer-lock-banner').onclick = () => this.requestLock();

        document.addEventListener('pointerlockchange', () => {
            if(this.locked && !this.canPlay()) {
                this.releaseLock();
            } else if(!this.locked) {
                this.resetInput();
            }
            this.syncControls();
        });
        document.addEventListener('pointerlockerror', () => this.syncControls());

        document.addEventListener('mousemove', (e) => {
            if(this.locked && this.canPlay()) {
                const sensitivity = this.settings.sensitivity;
                const invert = this.settings.invertY ? -1 : 1;
                this.player.yaw -= e.movementX * 0.0024 * sensitivity;
                this.player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, this.player.pitch - e.movementY * 0.0024 * sensitivity * invert));
            }
        });

        document.addEventListener('mousedown', (e) => {
            if(!this.canPlay()) return;
            if(!this.locked) {
                if(e.button === 0 && e.target === this.renderer.domElement) this.requestLock();
                return;
            }
            if(e.button === 0) {
                const hitMob = this.player.attackLeftClick();
                if(!hitMob) this.player.mining.active = true;
            } else if(e.button === 2) {
                this.player.interactRightClick();
            }
        });

        document.addEventListener('mouseup', (e) => {
            if(e.button === 0) this.player.stopMining();
        });

        window.addEventListener('contextmenu', e => {
            if(this.locked || e.target === this.renderer.domElement) e.preventDefault();
        });

        window.addEventListener('wheel', (e) => {
            if(!this.canPlay() || !e.deltaY) return;
            this.player.selectSlot(this.player.selectedSlot + (e.deltaY > 0 ? 1 : -1));
        });

        window.addEventListener('keydown', (e) => {
            if (document.querySelector('dialog[open]')) return;
            if(e.code === 'F3') {
                e.preventDefault();
                this.settings.showDebug = !this.settings.showDebug;
                this.applySettings(false);
                saveSettings(this.settings);
                return;
            }
            if(e.code === 'KeyW' && !e.repeat && this.canPlay() && (this.locked || this.touchMode)) {
                const now = performance.now();
                if(now - this.player.lastWPress <= 300) this.player.doubleTapSprint = true;
                this.player.lastWPress = now;
            }
            if(this.canPlay() && (this.locked || this.touchMode)) this.player.keys[e.code] = true;
            if(!this.started || this.player.hp <= 0 || e.repeat) return;

            if(this.canPlay() && e.code.startsWith('Digit')) {
                const num = parseInt(e.code.replace('Digit', ''), 10);
                if(num >= 1 && num <= 9) this.player.selectSlot(num - 1);
            }

            if(e.code === 'KeyE' && this.started && !this.paused && this.player.hp > 0) {
                this.craftingUI.toggle();
            }

            if((e.code === 'KeyP' || e.code === 'Escape') && this.started && this.player.hp > 0) {
                if(this.craftingUI.open) {
                    this.craftingUI.toggle(false);
                } else {
                    this.setPaused(!this.paused);
                }
            }
        });

        window.addEventListener('keyup', (e) => {
            this.player.keys[e.code] = false;
            if(e.code === 'KeyW') this.player.doubleTapSprint = false;
        });
        window.addEventListener('blur', () => this.resetInput());

        document.querySelectorAll('.touch-btn').forEach(btn => {
            const key = btn.dataset.key;
            bindHold(btn, () => {
                if(this.canPlay()) this.player.keys[key] = true;
            }, () => {
                this.player.keys[key] = false;
            });
        });

        bindHold(document.getElementById('mob-btn-mine'), () => {
            if(!this.canPlay()) return;
            const hitMob = this.player.attackLeftClick();
            if(!hitMob) this.player.mining.active = true;
        }, () => this.player.stopMining());
        bindAction(document.getElementById('mob-btn-use'), () => {
            if(this.canPlay()) this.player.interactRightClick();
        });
        bindAction(document.getElementById('mob-btn-craft'), () => {
            if(this.canPlay()) this.craftingUI.toggle();
        });
        document.getElementById('mob-btn-pause').onclick = () => {
            if(this.canPlay()) this.setPaused(true);
        };

        let touchLookId = null, lastTouchX = 0, lastTouchY = 0;
        this.renderer.domElement.addEventListener('touchstart', (e) => {
            if(!this.canPlay() || touchLookId !== null) return;
                this.hasUsedTouch = true;
            this.releaseLock();
            this.syncControls();
            const t = e.changedTouches[0];
            touchLookId = t.identifier;
            lastTouchX = t.clientX;
            lastTouchY = t.clientY;
        });
        this.renderer.domElement.addEventListener('touchmove', (e) => {
            if(!this.canPlay()) return;
            for(let t of e.changedTouches) {
                if(t.identifier === touchLookId) {
                    const dx = t.clientX - lastTouchX;
                    const dy = t.clientY - lastTouchY;
                    lastTouchX = t.clientX;
                    lastTouchY = t.clientY;
                    const sensitivity = this.settings.sensitivity;
                    const invert = this.settings.invertY ? -1 : 1;
                    this.player.yaw -= dx * 0.005 * sensitivity;
                    this.player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, this.player.pitch - dy * 0.005 * sensitivity * invert));
                }
            }
        });
        const releaseLook = (e) => {
            for(const touch of e.changedTouches) {
                if(touch.identifier === touchLookId) touchLookId = null;
            }
        };
        this.renderer.domElement.addEventListener('touchend', releaseLook);
        this.renderer.domElement.addEventListener('touchcancel', releaseLook);
    }

    loop(now) {
        this.frame = requestAnimationFrame(this.loop);
        const elapsed = (now - this.lastTime) / 1000;
        const dt = Math.min(0.05, elapsed);
        this.lastTime = now;
        if(this.paused) return;
        this.updateWeather(dt);
        this.updateDayNight(dt);
        SHADER_UNIFORMS.uTime.value += dt;
        SHADER_UNIFORMS.uCamPos.value.copy(this.player.cam.position);

        this.frames++;
        this.fpsTime += elapsed;
        if(this.fpsTime >= 0.5) {
            this.fpsLabel.textContent = `FPS: ${Math.round(this.frames / this.fpsTime)}`;
            this.frames = 0;
            this.fpsTime = 0;
        }

        this.updateCloudLayer(dt);

        if(this.canPlay()) {
            this.autoSaveTimer += dt;
            if(this.autoSaveTimer >= 30) {
                this.autoSaveTimer %= 30;
                this.saveGame(false);
            }
            const hit = this.player.update(dt);
            this.mobs.update(dt);
            this.drops.update(dt);
            this.particles.update(dt);

            // Destaque wireframe do bloco alvo
            if(hit && this.player.hp > 0) {
                this.highlightBox.visible = true;
                this.highlightBox.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
            } else {
                this.highlightBox.visible = false;
            }
        }

        this.world.processChunkQueue(6);
        this.updateTorchLights(now);
        this.world.flushMeshes();
        this.updatePrecipitation(dt);
        if(this.started && !this.paused && this.player.hp > 0) this.updateAmbienceEnvironment(dt);
        this.audio.setMusicMode(!this.started ? 'menu' : (this.isNight ? 'night' : 'day'), this.started ? 5 : 0.5);
        this.audio.updateAmbience({
            ...this.environmentState,
            daylight: this.daylight,
            isNight: this.isNight,
            playerY: this.player.pos.y,
            raining: this.precipitationKind === 'rain' && this.precipitationIntensity > 0,
            playing: this.started && !this.paused && this.player.hp > 0
        }, dt);
        this.skyDome.position.copy(this.player.cam.position);
        this.renderScene();
    }
}

function configurePointLightShader() {
    const chunks = THREE.ShaderChunk;
    const pointLights = /getPointDirectLightIrradiance\( pointLight, geometry, directLight \);[\s\S]*?RE_Direct\( directLight, geometry, material, reflectedLight \);/;
    chunks.lights_fragment_begin = chunks.lights_fragment_begin.replace(pointLights, source => `
        {
            vec3 offset = pointLight.position - geometry.position;
            float range = pointLight.distance;
            if (range <= 0.0 || pointLight.decay <= 0.0 || dot(offset, offset) < range * range) {
                ${source}
            }
        }
    `);
}

export function createGame(settings) {
    updateLoading(35, 'Preparando texturas e iluminação…');
    configurePointLightShader();
    const game = new GameEngine(settings);
    updateLoading(65, 'Carregando mundo e biomas…');
    game.loadSave();
    return game;
}
