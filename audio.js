/* Turbo Tiles — procedural synthwave engine + soundtrack. No samples, only Web Audio. */
(function () {
  'use strict';

  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Per-phrase harmony: 8 beats = two bars. Roots are MIDI bass notes (low octave).
  const HARMONY = [
    { roots: [33, 29], chords: [[57, 60, 64], [53, 57, 60]] }, // Am  | F
    { roots: [36, 31], chords: [[60, 64, 67], [55, 59, 62]] }, // C   | G
    { roots: [33, 29], chords: [[57, 60, 64], [53, 57, 60]] }, // Am  | F
    { roots: [36, 31], chords: [[60, 64, 67], [55, 59, 62]] }, // C   | G
    { roots: [29, 31], chords: [[53, 57, 60], [55, 59, 62]] }, // F   | G
    { roots: [33, 36], chords: [[57, 60, 64], [60, 64, 67]] }, // Am  | C
    { roots: [29, 31], chords: [[53, 57, 60], [55, 59, 62]] }, // F   | G
    { roots: [33, 29], chords: [[57, 60, 64], [53, 57, 60]] }, // Am  | F
    { roots: [36, 31], chords: [[60, 64, 67], [55, 59, 62]] }  // C   | G
  ];
  const PENTA = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24, 27];
  const LANE_OFFSET = [0, 3, 7, 12];
  const LANE_PAN = [-0.42, -0.14, 0.14, 0.42];

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.nodes = null;
      this.noise = null;
      this.volume = 0.72;
    }

    async unlock() {
      try {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return false;
          this.ctx = new AC();
          this._build();
        }
        if (this.ctx.state === 'suspended') {
          await Promise.race([this.ctx.resume(), new Promise((r) => setTimeout(r, 140))]);
        }
        return this.ctx.state === 'running';
      } catch (e) {
        return false;
      }
    }

    _build() {
      const c = this.ctx;
      const master = c.createGain();
      master.gain.value = this.muted ? 0 : this.volume;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -15;
      comp.knee.value = 16;
      comp.ratio.value = 5;
      comp.attack.value = 0.004;
      comp.release.value = 0.18;
      comp.connect(master);
      master.connect(c.destination);

      const music = c.createGain();
      music.gain.value = 0.78;
      music.connect(comp);
      const sfx = c.createGain();
      sfx.gain.value = 0.9;
      sfx.connect(comp);

      // shared tempo delay for sparkle plucks
      const delay = c.createDelay(1);
      delay.delayTime.value = 0.285;
      const fb = c.createGain();
      fb.gain.value = 0.32;
      const wet = c.createGain();
      wet.gain.value = 0.26;
      const delayOut = c.createGain();
      delayOut.gain.value = 1;
      sfx.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(delayOut);
      delayOut.connect(comp);

      this.nodes = { master, comp, music, sfx, delay, wet };

      // white noise buffer
      const len = Math.floor(c.sampleRate * 1.2);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.2;
      }
      // second, brighter buffer
      const buf2 = c.createBuffer(1, len, c.sampleRate);
      const d2 = buf2.getChannelData(0);
      for (let i = 0; i < len; i++) d2[i] = Math.random() * 2 - 1;
      this.noise = { rumble: buf, white: buf2 };

      // Engine drone (always alive, gain zeroed when not racing)
      const engGain = c.createGain();
      engGain.gain.value = 0;
      const engFilter = c.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 280;
      engFilter.Q.value = 3.5;
      const engOsc = c.createOscillator();
      engOsc.type = 'sawtooth';
      engOsc.frequency.value = 62;
      const engSub = c.createOscillator();
      engSub.type = 'square';
      engSub.frequency.value = 31;
      const subGain = c.createGain();
      subGain.gain.value = 0.35;
      engOsc.connect(engFilter);
      engSub.connect(subGain);
      subGain.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(comp);
      engOsc.start();
      engSub.start();
      this.engine = { engGain, engFilter, engOsc, engSub };
    }

    setMuted(m) {
      this.muted = m;
      if (this.nodes) {
        const t = this.ctx.currentTime;
        this.nodes.master.gain.cancelScheduledValues(t);
        this.nodes.master.gain.setTargetAtTime(m ? 0 : this.volume, t, 0.03);
      }
    }

    setEngine(active, speed, heat, boost) {
      if (!this.nodes) return;
      const t = this.ctx.currentTime;
      const e = this.engine;
      const targetGain = active ? 0.035 + Math.min(0.025, heat * 0.003) + (boost ? 0.012 : 0) : 0;
      e.engGain.gain.setTargetAtTime(targetGain, t, 0.12);
      if (active) {
        const f = 46 + (speed / 300) * 46 + heat * 1.8 + (boost ? 8 : 0);
        e.engOsc.frequency.setTargetAtTime(f, t, 0.08);
        e.engSub.frequency.setTargetAtTime(f * 0.5, t, 0.08);
        e.engFilter.frequency.setTargetAtTime(240 + speed * 1.25 + (boost ? 180 : 0), t, 0.1);
      }
    }

    // ---------- primitives ----------
    _noise(t, dur, { type = 'highpass', freq = 6000, q = 0.8, gain = 0.1, attack = 0.001, bus = null, rate = 1 } = {}) {
      const c = this.ctx;
      const src = c.createBufferSource();
      src.buffer = this.noise.white;
      src.playbackRate.value = rate;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(bus || this.nodes.music);
      src.start(t, Math.random() * 0.3);
      src.stop(t + dur + 0.03);
    }

    _tone(t, dur, { type = 'sine', freq = 440, to = null, gain = 0.2, attack = 0.005, curve = 'exp', bus = null, pan = 0, filter = null } = {}) {
      const c = this.ctx;
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(Math.max(20, freq), t);
      if (to) {
        if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
        else o.frequency.linearRampToValueAtTime(Math.max(20, to), t + dur);
      }
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let tail = o;
      if (filter) {
        const f = c.createBiquadFilter();
        f.type = filter.type || 'lowpass';
        f.frequency.setValueAtTime(filter.freq || 800, t);
        if (filter.to) f.frequency.exponentialRampToValueAtTime(filter.to, t + dur);
        f.Q.value = filter.q || 1;
        o.connect(f);
        tail = f;
      }
      tail.connect(g);
      if (pan && c.createStereoPanner) {
        const p = c.createStereoPanner();
        p.pan.value = clamp(pan, -1, 1);
        g.connect(p); p.connect(bus || this.nodes.music);
      } else {
        g.connect(bus || this.nodes.music);
      }
      o.start(t);
      o.stop(t + dur + 0.04);
    }

    // ---------- instruments ----------
    kick(t, v = 1) {
      this._tone(t, 0.3, { type: 'sine', freq: 155, to: 43, gain: 0.62 * v, attack: 0.002 });
      this._tone(t, 0.055, { type: 'triangle', freq: 190, to: 55, gain: 0.22 * v, attack: 0.001 });
      this._noise(t, 0.025, { type: 'highpass', freq: 2400, gain: 0.06 * v });
    }
    snare(t, v = 1) {
      this._noise(t, 0.16, { type: 'bandpass', freq: 1750, q: 0.7, gain: 0.24 * v });
      this._noise(t, 0.07, { type: 'highpass', freq: 5200, gain: 0.09 * v });
      this._tone(t, 0.11, { type: 'triangle', freq: 190, to: 120, gain: 0.13 * v, attack: 0.001 });
    }
    hat(t, v = 1, open = false) {
      this._noise(t, open ? 0.15 : 0.035, { type: 'highpass', freq: open ? 7600 : 9200, gain: (open ? 0.075 : 0.05) * v, attack: 0.001 });
    }
    crash(t, v = 1) {
      this._noise(t, 0.7, { type: 'highpass', freq: 4600, gain: 0.12 * v, attack: 0.003 });
      this._noise(t, 0.5, { type: 'bandpass', freq: 8200, q: 0.6, gain: 0.06 * v, attack: 0.003 });
    }
    bass(t, midi, dur, v = 1) {
      const f = mtof(midi);
      const c = this.ctx;
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const sub = c.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = f;
      const flt = c.createBiquadFilter();
      flt.type = 'lowpass';
      flt.Q.value = 4.5;
      flt.frequency.setValueAtTime(680, t);
      flt.frequency.exponentialRampToValueAtTime(170, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.2 * v, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const sg = c.createGain();
      sg.gain.value = 0.75;
      o.connect(flt); flt.connect(g);
      sub.connect(sg); sg.connect(g);
      g.connect(this.nodes.music);
      o.start(t); sub.start(t);
      o.stop(t + dur + 0.03); sub.stop(t + dur + 0.03);
    }
    arp(t, midi, v = 1, pan = 0) {
      const f = mtof(midi);
      const c = this.ctx;
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const o2 = c.createOscillator();
      o2.type = 'square';
      o2.frequency.value = f * 2.002;
      const f2 = c.createGain();
      f2.gain.value = 0.18;
      const flt = c.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(3200, t);
      flt.frequency.exponentialRampToValueAtTime(620, t + 0.2);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.062 * v, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(flt); o2.connect(f2); f2.connect(flt); flt.connect(g);
      let out = g;
      if (c.createStereoPanner) {
        const p = c.createStereoPanner();
        p.pan.value = pan;
        g.connect(p); out = p;
      }
      out.connect(this.nodes.music);
      o.start(t); o2.start(t);
      o.stop(t + 0.26); o2.stop(t + 0.26);
    }

    /** Schedule one beat from a music event. absT is AudioContext time. */
    playBeat(ev, absT, intensity = 1) {
      if (!this.ctx) return;
      const c = this.ctx;
      const t = Math.max(absT, c.currentTime + 0.004);
      if (ev.kind === 'count') {
        // count-in: clicks and a soft pulse, last count becomes a snare fill
        this._tone(t, 0.09, { type: 'triangle', freq: ev.beat === 3 ? 1046 : 784, gain: 0.16, attack: 0.002 });
        this._noise(t, 0.03, { type: 'highpass', freq: 6000, gain: 0.06 });
        if (ev.beat >= 2) this.kick(t, ev.beat === 3 ? 0.75 : 0.4);
        if (ev.beat === 3) {
          for (let i = 0; i < 4; i++) this.snare(t + i * 0.085, 0.3 + i * 0.14);
        }
        return;
      }
      const beat = ev.beat % 8;
      const bar = beat < 4 ? 0 : 1;
      const inBar = beat % 4;
      const bpm = ev.bpm;
      const beatLen = 60 / bpm;
      const h = HARMONY[(ev.phrase || 0) % HARMONY.length];
      const root = h.roots[bar];
      const chord = h.chords[bar];
      const v = clamp(intensity, 0.65, 1.15);

      // drums
      this.kick(t, inBar === 0 || inBar === 2 ? 0.92 * v : 0.74 * v);
      if (inBar === 1 || inBar === 3) this.snare(t, 0.9 * v);
      this.hat(t + beatLen * 0.5, 0.95 * v, inBar === 3);
      this.hat(t + beatLen * 0.25, 0.32 * v);
      this.hat(t + beatLen * 0.75, 0.36 * v);
      if (ev.beat === 0) this.crash(t, ev.phrase === 8 ? 1.2 : 0.8);

      // bass: driving eighth notes, octave pop on the offbeat
      for (let i = 0; i < 2; i++) {
        const note = i === 0 ? root : (inBar === 1 || inBar === 3 ? root + 12 : root);
        this.bass(t + i * (beatLen / 2), note, beatLen * 0.44, i === 0 ? 0.98 * v : 0.8 * v);
      }

      // arpeggio: sixteenth notes climbing through the chord
      const shape = [0, 1, 2, 1, 0, 2, 1, 2];
      for (let j = 0; j < 4; j++) {
        const idx = (beat * 4 + j) % 8;
        const tone = chord[shape[idx]] + 12 + (j === 3 && inBar === 1 ? 12 : 0);
        this.arp(t + j * (beatLen / 4), tone, (j === 0 ? 0.9 : 0.62) * v, j % 2 ? 0.35 : -0.35);
      }

      // phrase-end fills
      if (ev.beat === 7) {
        const s = beatLen / 4;
        this.snare(t + s * 2, 0.42 * v);
        this.snare(t + s * 3, 0.65 * v);
      }
    }

    // ---------- player feedback ----------
    hit(lane, combo, grade) {
      if (!this.ctx) return;
      const c = this.ctx;
      const t = c.currentTime + 0.005;
      const idx = clamp(Math.floor(combo / 2), 0, PENTA.length - 1);
      const midi = 69 + PENTA[idx] + LANE_OFFSET[lane % 4];
      const pan = LANE_PAN[lane % 4];
      const vol = grade === 'perfect' ? 0.17 : grade === 'great' ? 0.13 : 0.1;
      this._pluck(t, midi, 0.24, vol, pan, 'triangle', this.nodes.sfx, true);
      if (grade === 'perfect') {
        this._pluck(t, midi + 12, 0.16, vol * 0.45, pan, 'sine', this.nodes.sfx, true);
        this._noise(t, 0.07, { type: 'highpass', freq: 7800, gain: 0.045, bus: this.nodes.sfx });
      } else if (grade === 'good') {
        this._pluck(t + 0.012, midi - 0.35, 0.14, vol * 0.4, pan, 'triangle', this.nodes.sfx, false);
      }
      // low punch for body
      this._tone(t, 0.08, { type: 'sine', freq: 120, to: 60, gain: 0.12, bus: this.nodes.sfx });
      // combo milestone chime
      if (combo > 0 && combo % 10 === 0) {
        [0, 7, 12, 16].forEach((iv, i) => this._pluck(t + 0.07 + i * 0.045, 81 + iv, 0.22, 0.1, (i - 1.5) * 0.3, 'triangle', this.nodes.sfx, true));
      }
    }

    _pluck(t, midi, dur, gain, pan, type, bus, delaySend) {
      const c = this.ctx;
      const f = mtof(midi);
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      let out = g;
      if (c.createStereoPanner) {
        const p = c.createStereoPanner();
        p.pan.value = clamp(pan || 0, -1, 1);
        g.connect(p); out = p;
      }
      out.connect(bus || this.nodes.sfx);
      if (delaySend) {
        const send = c.createGain();
        send.gain.value = 0.5;
        out.connect(send); send.connect(this.nodes.delay);
      }
      o.start(t);
      o.stop(t + dur + 0.03);
    }

    error() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + 0.004;
      this._tone(t, 0.22, { type: 'sawtooth', freq: 155, to: 62, gain: 0.15, bus: this.nodes.sfx, filter: { type: 'lowpass', freq: 900, to: 240, q: 3 } });
      this._noise(t, 0.12, { type: 'bandpass', freq: 900, q: 0.8, gain: 0.14, bus: this.nodes.sfx });
      this._tone(t, 0.1, { type: 'square', freq: 92, to: 70, gain: 0.06, bus: this.nodes.sfx });
    }

    crash() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + 0.004;
      this._noise(t, 0.55, { type: 'lowpass', freq: 3800, gain: 0.4, bus: this.nodes.sfx });
      this._noise(t, 0.3, { type: 'bandpass', freq: 1400, q: 0.7, gain: 0.22, bus: this.nodes.sfx });
      this._tone(t, 0.6, { type: 'sawtooth', freq: 180, to: 34, gain: 0.22, bus: this.nodes.sfx, filter: { type: 'lowpass', freq: 1200, to: 120, q: 2 } });
      this._tone(t + 0.05, 0.3, { type: 'sine', freq: 90, to: 30, gain: 0.35, bus: this.nodes.sfx });
    }

    finish() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + 0.03;
      const notes = [69, 72, 76, 81, 84];
      notes.forEach((m, i) => {
        this._pluck(t + i * 0.085, m, 0.5, 0.13, (i - 2) * 0.2, 'triangle', this.nodes.sfx, true);
        this._pluck(t + i * 0.085, m + 12, 0.35, 0.06, (i - 2) * 0.2, 'sine', this.nodes.sfx, true);
      });
      this._noise(t, 0.6, { type: 'highpass', freq: 5000, gain: 0.08, bus: this.nodes.sfx });
    }

    click(kind = 'soft') {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + 0.003;
      if (kind === 'start') {
        [57, 64, 69, 76].forEach((m, i) => this._pluck(t + i * 0.055, m, 0.22, 0.11, (i - 1.5) * 0.25, 'triangle', this.nodes.sfx, true));
        this._noise(t, 0.25, { type: 'highpass', freq: 4200, gain: 0.06, bus: this.nodes.sfx });
      } else {
        this._pluck(t, kind === 'back' ? 62 : 81, 0.09, 0.08, 0, 'triangle', this.nodes.sfx, false);
      }
    }
  }

  window.SoundEngine = SoundEngine;
})();
