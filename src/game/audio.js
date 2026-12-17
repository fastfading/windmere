/** Procedural Ghibli-ish ambience: wind, lake lapping, distant wind chimes & campfire crackle. No assets. */
export function createAudio() {
  let ctx = null, master = null, enabled = false;
  const nodes = {};
  let nextChime = 0, nextBird = 0, nextCricket = 0;
  const state = { wind: 0.55, water: 0.0, fire: 0.0, night: 0, calm: 0 };

  const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.5]; // C major pentatonic-ish

  function noiseBuffer(seconds = 3) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      d[i] = white * 0.55 + last * 2.2;
    }
    return buf;
  }

  function makeLoop(filterType, freq, q, gainVal) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(4);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType; filter.frequency.value = freq; filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = gainVal;
    src.connect(filter).connect(gain).connect(master);
    src.start();
    return { src, filter, gain };
  }

  function init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.0;
    // gentle stereo widening via delay
    master.connect(ctx.destination);

    nodes.windLow = makeLoop('lowpass', 380, 0.4, 0.0);
    nodes.windMid = makeLoop('bandpass', 900, 0.6, 0.0);
    nodes.water = makeLoop('bandpass', 620, 0.8, 0.0);
    nodes.fire = makeLoop('bandpass', 1500, 0.9, 0.0);

    // LFOs for natural swell
    const lfo = (target, rate, depth) => {
      const osc = ctx.createOscillator(); osc.frequency.value = rate;
      const g = ctx.createGain(); g.gain.value = depth;
      osc.connect(g).connect(target); osc.start();
    };
    lfo(nodes.windLow.gain.gain, 0.07, 0.11);
    lfo(nodes.windMid.gain.gain, 0.11, 0.06);
    lfo(nodes.water.gain.gain, 0.19, 0.05);
    lfo(nodes.windLow.filter.frequency, 0.05, 90);
  }

  function chime(freq, vol, pan = 0) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) panner.pan.value = pan;
    for (const [mult, type, level] of [[1, 'sine', 1], [2.01, 'sine', 0.22], [3.02, 'triangle', 0.09]]) {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = freq * mult;
      const og = ctx.createGain(); og.gain.value = level;
      o.connect(og).connect(g);
      o.start(t); o.stop(t + 2.7);
    }
    if (panner) g.connect(panner).connect(master); else g.connect(master);
  }

  function bird() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const base = 2100 + Math.random() * 1300;
    for (let k = 0; k < 2 + Math.floor(Math.random() * 3); k++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      const st = t + k * 0.13;
      o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.2), st);
      o.frequency.exponentialRampToValueAtTime(base * (1.25 + Math.random() * 0.35), st + 0.06);
      o.frequency.exponentialRampToValueAtTime(base * 0.95, st + 0.11);
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.028, st + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.12);
      const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (p) { p.pan.value = (Math.random() - 0.5) * 1.4; o.connect(g).connect(p).connect(master); }
      else o.connect(g).connect(master);
      o.start(st); o.stop(st + 0.14);
    }
  }

  function toggle() {
    if (!ctx) init();
    if (ctx.state === 'suspended') ctx.resume();
    enabled = !enabled;
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.linearRampToValueAtTime(enabled ? 0.55 : 0.0001, t + 0.8);
    return enabled;
  }

  function update(dt, env = {}) {
    if (!ctx || !enabled) return;
    Object.assign(state, env);
    const t = ctx.currentTime;
    const set = (param, val, tc = 0.8) => param.setTargetAtTime(val, t, tc);
    // wind stronger when gliding / on high ground
    const w = state.wind;
    set(nodes.windLow.gain.gain, 0.16 + 0.34 * w, 1.2);
    set(nodes.windMid.gain.gain, 0.035 + 0.12 * w + 0.05 * (1 - state.calm), 1.2);
    set(nodes.water.gain.gain, 0.02 + 0.22 * state.water, 0.5);
    set(nodes.fire.gain.gain, 0.06 * state.fire, 0.3);
    // chimes
    if (t > nextChime) {
      nextChime = t + 2.8 + Math.random() * 4.5;
      const notes = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < notes; i++) {
        const f = SCALE[Math.floor(Math.random() * SCALE.length)];
        setTimeout(() => { if (enabled) chime(f, 0.045 + Math.random() * 0.03, (Math.random() - 0.5) * 1.2); }, i * (160 + Math.random() * 220));
      }
    }
    if (t > nextBird) {
      nextBird = t + 3.5 + Math.random() * 6.0;
      if (state.night < 0.6) bird();
    }
  }

  function playChime(vol = 0.04) {
    if (!ctx || !enabled) return;
    const f = SCALE[Math.floor(Math.random() * SCALE.length)];
    chime(f, vol, (Math.random() - 0.5) * 0.8);
    setTimeout(() => { if (ctx && enabled) chime(SCALE[Math.floor(Math.random() * SCALE.length)] * 0.5, vol * 0.7, (Math.random() - 0.5) * 0.9); }, 170);
  }
  return { toggle, update, chime: playChime, get enabled() { return enabled; } };
}
