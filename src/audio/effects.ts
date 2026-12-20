import type { StutterRate } from '../types';

export interface AnalogChorusNode {
  input: GainNode;
  output: GainNode;
  setAmount: (amount: number, now: number) => void;
  destroy: () => void;
}

export interface StutterGateNode {
  input: GainNode;
  output: GainNode;
  setParams: (depth: number, rate: StutterRate, bpm: number, now: number) => void;
  destroy: () => void;
}

export interface CassetteTapeNode {
  input: GainNode;
  output: GainNode;
  setParams: (
    enabled: boolean,
    amount: number,
    tone: number,
    wow: number,
    flutter: number,
    hiss: number,
    age: number,
    now: number
  ) => void;
  destroy: () => void;
}

export interface OrganicDriftNode {
  input: BiquadFilterNode;
  output: BiquadFilterNode;
  connectPanMod: (panner: StereoPannerNode) => void;
  setParams: (toneDrift: number, panDrift: number, now: number) => void;
  destroy: () => void;
}

export function rateToHz(rate: StutterRate, bpm: number): number {
  const beatsPerSec = Math.max(30, Math.min(200, bpm)) / 60;
  switch (rate) {
    case '1/2':
      return beatsPerSec * 0.5;
    case '1/4':
      return beatsPerSec * 1;
    case '1/8':
      return beatsPerSec * 2;
    case '1/8T':
      return beatsPerSec * 3;
    case '1/16':
      return beatsPerSec * 4;
    case '1/32':
      return beatsPerSec * 8;
  }
}

/**
 * Vintage BBD-style stereo analog chorus with warm low-passed wet taps
 * and dual phase-offset LFO modulation.
 */
export function createAnalogChorus(ctx: AudioContext): AnalogChorusNode {
  const input = ctx.createGain();
  const output = ctx.createGain();

  const dryGain = ctx.createGain();
  dryGain.gain.value = 1;

  const wetGain = ctx.createGain();
  wetGain.gain.value = 0;

  // Wet-path high-pass so chorus adds airy stereo width to mids/highs without phase-smearing sub bass
  const bbdHPF = ctx.createBiquadFilter();
  bbdHPF.type = 'highpass';
  bbdHPF.frequency.value = 160;
  bbdHPF.Q.value = 0.65;

  // BBD bucket-brigade dark warmth filter
  const bbdLPF = ctx.createBiquadFilter();
  bbdLPF.type = 'lowpass';
  bbdLPF.frequency.value = 4800;
  bbdLPF.Q.value = 0.65;

  const delayL = ctx.createDelay(0.1);
  const delayR = ctx.createDelay(0.1);
  delayL.delayTime.value = 0.014;
  delayR.delayTime.value = 0.018;

  const merger = ctx.createChannelMerger(2);

  const lfoL = ctx.createOscillator();
  lfoL.type = 'sine';
  lfoL.frequency.value = 0.52;

  const lfoR = ctx.createOscillator();
  lfoR.type = 'sine';
  lfoR.frequency.value = 0.63;

  const depthL = ctx.createGain();
  const depthR = ctx.createGain();
  depthL.gain.value = 0;
  depthR.gain.value = 0;

  lfoL.connect(depthL);
  depthL.connect(delayL.delayTime);
  lfoR.connect(depthR);
  depthR.connect(delayR.delayTime);

  input.connect(dryGain);
  dryGain.connect(output);

  input.connect(bbdHPF);
  bbdHPF.connect(bbdLPF);
  bbdLPF.connect(delayL);
  bbdLPF.connect(delayR);
  delayL.connect(merger, 0, 0);
  delayR.connect(merger, 0, 1);
  merger.connect(wetGain);
  wetGain.connect(output);

  lfoL.start();
  lfoR.start();

  const setAmount = (amount: number, now: number) => {
    const amt = Math.max(0, Math.min(1, amount));
    const modDepth = amt === 0 ? 0 : 0.0018 + 0.0038 * amt;
    wetGain.gain.setTargetAtTime(amt * 0.65, now, 0.025);
    dryGain.gain.setTargetAtTime(1 - amt * 0.16, now, 0.025);
    depthL.gain.setTargetAtTime(modDepth, now, 0.025);
    depthR.gain.setTargetAtTime(-modDepth, now, 0.025);
  };

  const destroy = () => {
    try {
      lfoL.stop();
      lfoR.stop();
    } catch {
      // ignore
    }
    for (const n of [input, output, dryGain, wetGain, bbdHPF, bbdLPF, delayL, delayR, merger, lfoL, lfoR, depthL, depthR]) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  };

  return { input, output, setAmount, destroy };
}

/**
 * BPM-synced rounded rhythmic stutter / chopper using a soft tanh-shaped LFO
 * to eliminate hard-square clicking transients.
 */
export function createStutterGate(
  ctx: AudioContext,
  initialBpm: number,
  initialRate: StutterRate
): StutterGateNode {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const gateGain = ctx.createGain();
  gateGain.gain.value = 1;

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = rateToHz(initialRate, initialBpm);

  // Soft-edged square-ish waveshaper curve: tanh(x * 4.2) / tanh(4.2)
  const curve = new Float32Array(1024);
  const norm = Math.tanh(4.2);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 4.2) / norm;
  }
  const shaper = ctx.createWaveShaper();
  shaper.curve = curve;

  const modGain = ctx.createGain();
  modGain.gain.value = 0;

  lfo.connect(shaper);
  shaper.connect(modGain);
  modGain.connect(gateGain.gain);

  input.connect(gateGain);
  gateGain.connect(output);

  lfo.start();

  const setParams = (depth: number, rate: StutterRate, bpm: number, now: number) => {
    const d = Math.max(0, Math.min(1, depth));
    const hz = rateToHz(rate, bpm);
    lfo.frequency.setTargetAtTime(hz, now, 0.02);
    gateGain.gain.setTargetAtTime(1 - d * 0.5, now, 0.02);
    modGain.gain.setTargetAtTime(d * 0.5, now, 0.02);
  };

  const destroy = () => {
    try {
      lfo.stop();
    } catch {
      // ignore
    }
    for (const n of [input, output, gateGain, lfo, shaper, modGain]) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  };

  return { input, output, setParams, destroy };
}

/**
 * Global vintage cassette deck processor:
 * parallel dry/wet crossfade, dual-LFO wow & flutter pitch drift,
 * low-end head bump, 2x oversampled magnetic tape saturation,
 * warm high-frequency roll-off, and subtle stereo tape hiss.
 */
export function createCassetteTape(ctx: AudioContext): CassetteTapeNode {
  const input = ctx.createGain();
  const output = ctx.createGain();

  const dryGain = ctx.createGain();
  dryGain.gain.value = 1;

  const wetGain = ctx.createGain();
  wetGain.gain.value = 0;

  // Pitch drift delay (10ms base)
  const tapeDelay = ctx.createDelay(0.1);
  tapeDelay.delayTime.value = 0.01;

  const wowLfo = ctx.createOscillator();
  wowLfo.type = 'sine';
  wowLfo.frequency.value = 0.38;
  const wowDepth = ctx.createGain();
  wowDepth.gain.value = 0;

  const flutterLfo = ctx.createOscillator();
  flutterLfo.type = 'sine';
  flutterLfo.frequency.value = 5.8;
  const flutterDepth = ctx.createGain();
  flutterDepth.gain.value = 0;

  wowLfo.connect(wowDepth);
  wowDepth.connect(tapeDelay.delayTime);
  flutterLfo.connect(flutterDepth);
  flutterDepth.connect(tapeDelay.delayTime);

  // Subtle oxide wear amplitude modulation
  const wearGain = ctx.createGain();
  wearGain.gain.value = 1;
  const wearLfo = ctx.createOscillator();
  wearLfo.type = 'sine';
  wearLfo.frequency.value = 0.73;
  const wearDepth = ctx.createGain();
  wearDepth.gain.value = 0;
  wearLfo.connect(wearDepth);
  wearDepth.connect(wearGain.gain);

  // Tape EQ & gentle magnetic saturation (pre-sat low shelf prevents sub-bass IMD with high sine partials)
  const tapeHPF = ctx.createBiquadFilter();
  tapeHPF.type = 'highpass';
  tapeHPF.frequency.value = 42;

  const preSatShelf = ctx.createBiquadFilter();
  preSatShelf.type = 'lowshelf';
  preSatShelf.frequency.value = 140;
  preSatShelf.gain.value = 0;

  const headBump = ctx.createBiquadFilter();
  headBump.type = 'peaking';
  headBump.frequency.value = 95;
  headBump.Q.value = 0.8;
  headBump.gain.value = 0;

  const driveIn = ctx.createGain();
  driveIn.gain.value = 1;

  // Studio-grade gentle magnetic curve: unity slope at 0, soft rounding only on peaks
  const satCurve = new Float32Array(2048);
  const satNorm = 1.15;
  for (let i = 0; i < satCurve.length; i++) {
    const x = (i / (satCurve.length - 1)) * 2 - 1;
    satCurve[i] = Math.tanh(x * satNorm) / satNorm;
  }
  const tapeSat = ctx.createWaveShaper();
  tapeSat.curve = satCurve;
  tapeSat.oversample = '4x';

  const driveOut = ctx.createGain();
  driveOut.gain.value = 1;

  const tapeLPF = ctx.createBiquadFilter();
  tapeLPF.type = 'lowpass';
  tapeLPF.frequency.value = 14000;
  tapeLPF.Q.value = 0.6;

  // Stereo tape hiss generator (4s pink-ish loop)
  const hissLen = Math.floor(ctx.sampleRate * 4);
  const hissBuf = ctx.createBuffer(2, hissLen, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = hissBuf.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    for (let i = 0; i < hissLen; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99 * b0 + w * 0.12;
      b1 = 0.92 * b1 + w * 0.25;
      data[i] = (b0 + b1 + w * 0.2) * 0.25;
    }
  }
  const hissSrc = ctx.createBufferSource();
  hissSrc.buffer = hissBuf;
  hissSrc.loop = true;

  const hissBP = ctx.createBiquadFilter();
  hissBP.type = 'bandpass';
  hissBP.frequency.value = 3200;
  hissBP.Q.value = 0.6;

  const hissGain = ctx.createGain();
  hissGain.gain.value = 0;

  input.connect(dryGain);
  dryGain.connect(output);

  input.connect(tapeDelay);
  tapeDelay.connect(tapeHPF);
  tapeHPF.connect(preSatShelf);
  preSatShelf.connect(driveIn);
  driveIn.connect(tapeSat);
  tapeSat.connect(driveOut);
  driveOut.connect(headBump);
  headBump.connect(tapeLPF);
  tapeLPF.connect(wearGain);
  wearGain.connect(wetGain);
  wetGain.connect(output);

  hissSrc.connect(hissBP);
  hissBP.connect(hissGain);
  hissGain.connect(output);

  wowLfo.start();
  flutterLfo.start();
  wearLfo.start();
  hissSrc.start();

  const setParams = (
    enabled: boolean,
    amount: number,
    tone: number,
    wow: number,
    flutter: number,
    hiss: number,
    age: number,
    now: number
  ) => {
    const amt = Math.max(0, Math.min(1, amount));
    const tn = Math.max(0, Math.min(1, tone));
    const ww = Math.max(0, Math.min(1, wow));
    const fl = Math.max(0, Math.min(1, flutter));
    const hs = Math.max(0, Math.min(1, hiss));
    const ag = Math.max(0, Math.min(1, age));

    dryGain.gain.setTargetAtTime(enabled ? 0 : 1, now, 0.04);
    wetGain.gain.setTargetAtTime(enabled ? 1 : 0, now, 0.04);

    if (enabled) {
      wowDepth.gain.setTargetAtTime(0.0028 * ww, now, 0.04);
      flutterDepth.gain.setTargetAtTime(0.00048 * fl, now, 0.04);
      preSatShelf.gain.setTargetAtTime(-3.5 * (0.3 + 0.7 * amt), now, 0.04);
      headBump.gain.setTargetAtTime(2.2 * (0.35 * amt + 0.65 * ag), now, 0.04);
      driveIn.gain.setTargetAtTime(1 + 0.75 * amt, now, 0.04);
      driveOut.gain.setTargetAtTime(1 / (1 + 0.55 * amt), now, 0.04);
      const lpfFreq = 2400 * Math.pow(16000 / 2400, tn);
      tapeLPF.frequency.setTargetAtTime(lpfFreq, now, 0.04);
      wearGain.gain.setTargetAtTime(1 - ag * 0.09, now, 0.04);
      wearDepth.gain.setTargetAtTime(ag * 0.09, now, 0.04);
      hissGain.gain.setTargetAtTime(0.014 * hs, now, 0.04);
    } else {
      preSatShelf.gain.setTargetAtTime(0, now, 0.04);
      headBump.gain.setTargetAtTime(0, now, 0.04);
      wowDepth.gain.setTargetAtTime(0, now, 0.04);
      flutterDepth.gain.setTargetAtTime(0, now, 0.04);
      wearGain.gain.setTargetAtTime(1, now, 0.04);
      wearDepth.gain.setTargetAtTime(0, now, 0.04);
      hissGain.gain.setTargetAtTime(0, now, 0.04);
    }
  };

  const destroy = () => {
    try {
      wowLfo.stop();
      flutterLfo.stop();
      wearLfo.stop();
      hissSrc.stop();
    } catch {
      // ignore
    }
    for (const n of [
      input,
      output,
      dryGain,
      wetGain,
      tapeDelay,
      wowLfo,
      wowDepth,
      flutterLfo,
      flutterDepth,
      wearGain,
      wearLfo,
      wearDepth,
      tapeHPF,
      preSatShelf,
      headBump,
      driveIn,
      tapeSat,
      driveOut,
      tapeLPF,
      hissSrc,
      hissBP,
      hissGain,
    ]) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  };

  return { input, output, setParams, destroy };
}

/**
 * Slow organic LFO modulation on channel filter cutoff (Tone) and stereo azimuth (Pan).
 * Bypasses transparently when drift levels are 0.
 */
export function createOrganicDrift(ctx: AudioContext, phaseSeed = 0): OrganicDriftNode {
  const toneFilter = ctx.createBiquadFilter();
  toneFilter.type = 'lowpass';
  toneFilter.Q.value = 0.7;
  toneFilter.frequency.value = 18000;
  toneFilter.detune.value = 0;

  const toneLfo = ctx.createOscillator();
  toneLfo.type = 'sine';
  toneLfo.frequency.value = 0.065 + (phaseSeed % 5) * 0.019;

  const toneDepth = ctx.createGain();
  toneDepth.gain.value = 0;

  toneLfo.connect(toneDepth);
  toneDepth.connect(toneFilter.detune);

  const panLfo = ctx.createOscillator();
  panLfo.type = 'sine';
  panLfo.frequency.value = 0.048 + ((phaseSeed + 2) % 5) * 0.017;

  const panDepth = ctx.createGain();
  panDepth.gain.value = 0;

  panLfo.connect(panDepth);

  toneLfo.start();
  panLfo.start();

  const connectPanMod = (panner: StereoPannerNode) => {
    panDepth.connect(panner.pan);
  };

  const setParams = (toneDrift: number, panDrift: number, now: number) => {
    const td = Math.max(0, Math.min(1, toneDrift));
    const pd = Math.max(0, Math.min(1, panDrift));

    if (td <= 0.005) {
      toneFilter.frequency.setTargetAtTime(18000, now, 0.05);
      toneDepth.gain.setTargetAtTime(0, now, 0.05);
    } else {
      const baseFreq = 18000 * Math.pow(2200 / 18000, Math.pow(td, 0.75));
      const detuneCents = 2500 * td;
      toneFilter.frequency.setTargetAtTime(baseFreq, now, 0.05);
      toneDepth.gain.setTargetAtTime(detuneCents, now, 0.05);
    }

    panDepth.gain.setTargetAtTime(pd <= 0.005 ? 0 : pd * 0.85, now, 0.05);
  };

  const destroy = () => {
    try {
      toneLfo.stop();
      panLfo.stop();
    } catch {
      // ignore
    }
    for (const n of [toneFilter, toneLfo, toneDepth, panLfo, panDepth]) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  };

  return {
    input: toneFilter,
    output: toneFilter,
    connectPanMod,
    setParams,
    destroy,
  };
}

export interface ShimmerNode {
  input: GainNode;
  output: GainNode;
  setMix: (mix: number, now: number) => void;
  destroy: () => void;
}

/**
 * Dual-tap overlapping delay +12 st (octave-up) shimmer pitch shifter.
 * Uses two 180-degree phase-offset sawtooth delay ramps with half-sine window
 * envelopes to avoid wrap clicks and keep CPU cost minimal.
 */
export function createShimmerPitchShifter(ctx: AudioContext): ShimmerNode {
  const input = ctx.createGain();
  const output = ctx.createGain();

  const windowSec = 0.065;
  const bufLen = Math.max(256, Math.round(ctx.sampleRate * windowSec));

  const rampBufA = ctx.createBuffer(1, bufLen, ctx.sampleRate);
  const rampBufB = ctx.createBuffer(1, bufLen, ctx.sampleRate);
  const winBufA = ctx.createBuffer(1, bufLen, ctx.sampleRate);
  const winBufB = ctx.createBuffer(1, bufLen, ctx.sampleRate);

  const rA = rampBufA.getChannelData(0);
  const rB = rampBufB.getChannelData(0);
  const wA = winBufA.getChannelData(0);
  const wB = winBufB.getChannelData(0);

  for (let i = 0; i < bufLen; i++) {
    const uA = i / bufLen;
    const uB = (uA + 0.5) % 1;
    // Downward ramp from W -> 0 yields +12 semitones (2x playback speed)
    rA[i] = windowSec * (1 - uA);
    rB[i] = windowSec * (1 - uB);
    // Half-sine windows zero at wrap seams for click-free crossfade
    wA[i] = Math.sin(Math.PI * uA);
    wB[i] = Math.sin(Math.PI * uB);
  }

  const delayA = ctx.createDelay(0.15);
  const delayB = ctx.createDelay(0.15);
  delayA.delayTime.value = 0;
  delayB.delayTime.value = 0;

  const gainA = ctx.createGain();
  const gainB = ctx.createGain();
  gainA.gain.value = 0;
  gainB.gain.value = 0;

  const rampSrcA = ctx.createBufferSource();
  rampSrcA.buffer = rampBufA;
  rampSrcA.loop = true;

  const rampSrcB = ctx.createBufferSource();
  rampSrcB.buffer = rampBufB;
  rampSrcB.loop = true;

  const winSrcA = ctx.createBufferSource();
  winSrcA.buffer = winBufA;
  winSrcA.loop = true;

  const winSrcB = ctx.createBufferSource();
  winSrcB.buffer = winBufB;
  winSrcB.loop = true;

  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = 600;
  hpf.Q.value = 0.6;

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.value = 5600;
  lpf.Q.value = 0.7;

  const mixGain = ctx.createGain();
  mixGain.gain.value = 0;

  input.connect(delayA);
  input.connect(delayB);
  delayA.connect(gainA);
  delayB.connect(gainB);
  gainA.connect(hpf);
  gainB.connect(hpf);

  rampSrcA.connect(delayA.delayTime);
  rampSrcB.connect(delayB.delayTime);
  winSrcA.connect(gainA.gain);
  winSrcB.connect(gainB.gain);

  hpf.connect(lpf);
  lpf.connect(mixGain);
  mixGain.connect(output);

  rampSrcA.start();
  rampSrcB.start();
  winSrcA.start();
  winSrcB.start();

  const setMix = (mix: number, now: number) => {
    const m = Math.max(0, Math.min(1, mix));
    mixGain.gain.setTargetAtTime(m * 0.42, now, 0.04);
  };

  const destroy = () => {
    for (const s of [rampSrcA, rampSrcB, winSrcA, winSrcB]) {
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    for (const n of [
      input,
      output,
      delayA,
      delayB,
      gainA,
      gainB,
      rampSrcA,
      rampSrcB,
      winSrcA,
      winSrcB,
      hpf,
      lpf,
      mixGain,
    ]) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  };

  return { input, output, setMix, destroy };
}

export interface FreezeTankNode {
  input: GainNode;
  output: GainNode;
  setFreeze: (frozen: boolean, now: number, releaseSec?: number) => void;
  destroy: () => void;
}

const freezeWorkletContexts = new WeakSet<AudioContext>();
const freezeWorkletLoading = new WeakMap<AudioContext, Promise<void>>();

const FREEZE_WORKLET_CODE = `
class AetherFreezeProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufLen = Math.max(4096, Math.round(sampleRate * 1.2));
    this.halfLen = this.bufLen >> 1;
    this.ringL = new Float32Array(this.bufLen);
    this.ringR = new Float32Array(this.bufLen);
    this.freezeL = new Float32Array(this.bufLen);
    this.freezeR = new Float32Array(this.bufLen);
    this.writePos = 0;
    this.posA = 0;
    this.hasSnapshot = false;

    this.port.onmessage = (e) => {
      if (e.data && e.data.type === 'capture') {
        const len = this.bufLen;
        const wp = this.writePos;
        for (let i = 0; i < len; i++) {
          const idx = (wp + i) % len;
          this.freezeL[i] = this.ringL[idx];
          this.freezeR[i] = this.ringR[idx];
        }
        this.posA = 0;
        this.hasSnapshot = true;
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output.length > 1 ? output[1] : null;
    const inL = input && input.length > 0 ? input[0] : null;
    const inR = input && input.length > 1 ? input[1] : inL;

    const len = this.bufLen;
    const half = this.halfLen;
    const piOverLen = Math.PI / len;

    for (let i = 0; i < outL.length; i++) {
      // Continuously capture incoming diffused audio into rolling ring buffer
      const sL = inL ? inL[i] : 0;
      const sR = inR ? inR[i] : 0;
      this.ringL[this.writePos] = sL;
      this.ringR[this.writePos] = sR;
      this.writePos = this.writePos + 1;
      if (this.writePos >= len) this.writePos = 0;

      if (this.hasSnapshot) {
        const pA = this.posA;
        let pB = pA + half;
        if (pB >= len) pB -= len;
        const wA = Math.sin(pA * piOverLen);
        const wB = Math.sin(pB * piOverLen);
        const vL = this.freezeL[pA] * wA + this.freezeL[pB] * wB;
        const vR = this.freezeR[pA] * wA + this.freezeR[pB] * wB;
        outL[i] = vL * 0.72;
        if (outR) outR[i] = vR * 0.72;
        this.posA = pA + 1;
        if (this.posA >= len) this.posA = 0;
      } else {
        outL[i] = 0;
        if (outR) outR[i] = 0;
      }
    }
    return true;
  }
}
registerProcessor('aether-freeze-processor', AetherFreezeProcessor);
`;

function ensureFreezeWorklet(ctx: AudioContext): Promise<void> {
  if (freezeWorkletContexts.has(ctx)) return Promise.resolve();
  const existing = freezeWorkletLoading.get(ctx);
  if (existing) return existing;
  const blob = new Blob([FREEZE_WORKLET_CODE], { type: 'application/javascript' });
  const url = URL.createObjectURL(blob);
  const promise = ctx.audioWorklet
    .addModule(url)
    .then(() => {
      freezeWorkletContexts.add(ctx);
    })
    .finally(() => {
      URL.revokeObjectURL(url);
      freezeWorkletLoading.delete(ctx);
    });
  freezeWorkletLoading.set(ctx, promise);
  return promise;
}

/**
 * Zero-feedback dual-head rolling stereo buffer freeze.
 * Continuously records diffused reverb audio into a 1.2s stereo ring buffer.
 * On Freeze ON (false -> true edge only), snapshots the buffer and loops it
 * seamlessly using two 50%-offset equal-power half-sine playback heads.
 * Because there is NO feedback path, comb-filtering and runaway distortion
 * are mathematically impossible.
 */
export function createFreezeTank(ctx: AudioContext): FreezeTankNode {
  const input = ctx.createGain();
  const output = ctx.createGain();

  const outHPF = ctx.createBiquadFilter();
  outHPF.type = 'highpass';
  outHPF.frequency.value = 130;
  outHPF.Q.value = 0.6;

  const outLPF = ctx.createBiquadFilter();
  outLPF.type = 'lowpass';
  outLPF.frequency.value = 3600;
  outLPF.Q.value = 0.55;

  // Gentle breathing amplitude modulation (±7% at 0.11 Hz)
  const breathGain = ctx.createGain();
  breathGain.gain.value = 0.96;
  const breathLfo = ctx.createOscillator();
  breathLfo.type = 'sine';
  breathLfo.frequency.value = 0.11;
  const breathDepth = ctx.createGain();
  breathDepth.gain.value = 0.068;
  breathLfo.connect(breathDepth);
  breathDepth.connect(breathGain.gain);
  breathLfo.start();

  const wetGain = ctx.createGain();
  wetGain.gain.value = 0;

  outHPF.connect(outLPF);
  outLPF.connect(breathGain);
  breathGain.connect(wetGain);
  wetGain.connect(output);

  let isFrozen = false;
  let pendingCapture = false;
  let destroyed = false;
  let workletNode: AudioWorkletNode | null = null;
  let scriptNode: ScriptProcessorNode | null = null;
  let triggerScriptCapture: (() => void) | null = null;

  const setupScriptFallback = () => {
    if (destroyed || workletNode || scriptNode) return;
    const bufLen = Math.max(4096, Math.round(ctx.sampleRate * 1.2));
    const halfLen = bufLen >> 1;
    const ringL = new Float32Array(bufLen);
    const ringR = new Float32Array(bufLen);
    const freezeL = new Float32Array(bufLen);
    const freezeR = new Float32Array(bufLen);
    let writePos = 0;
    let posA = 0;
    let hasSnapshot = false;
    const piOverLen = Math.PI / bufLen;

    triggerScriptCapture = () => {
      for (let i = 0; i < bufLen; i++) {
        const idx = (writePos + i) % bufLen;
        freezeL[i] = ringL[idx];
        freezeR[i] = ringR[idx];
      }
      posA = 0;
      hasSnapshot = true;
    };

    const sp = ctx.createScriptProcessor(2048, 2, 2);
    sp.onaudioprocess = (ev) => {
      const inL = ev.inputBuffer.getChannelData(0);
      const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
      const outL = ev.outputBuffer.getChannelData(0);
      const outR = ev.outputBuffer.getChannelData(1);

      for (let i = 0; i < outL.length; i++) {
        ringL[writePos] = inL[i];
        ringR[writePos] = inR[i];
        writePos = writePos + 1;
        if (writePos >= bufLen) writePos = 0;

        if (hasSnapshot) {
          const pA = posA;
          let pB = pA + halfLen;
          if (pB >= bufLen) pB -= bufLen;
          const wA = Math.sin(pA * piOverLen);
          const wB = Math.sin(pB * piOverLen);
          outL[i] = (freezeL[pA] * wA + freezeL[pB] * wB) * 0.72;
          outR[i] = (freezeR[pA] * wA + freezeR[pB] * wB) * 0.72;
          posA = pA + 1;
          if (posA >= bufLen) posA = 0;
        } else {
          outL[i] = 0;
          outR[i] = 0;
        }
      }
    };

    input.connect(sp);
    sp.connect(outHPF);
    scriptNode = sp;
    if (pendingCapture && isFrozen) {
      pendingCapture = false;
      triggerScriptCapture();
    }
  };

  if (typeof ctx.audioWorklet !== 'undefined' && typeof AudioWorkletNode !== 'undefined') {
    ensureFreezeWorklet(ctx)
      .then(() => {
        if (destroyed) return;
        const node = new AudioWorkletNode(ctx, 'aether-freeze-processor', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 2,
          outputChannelCount: [2],
        });
        input.connect(node);
        node.connect(outHPF);
        workletNode = node;
        if (pendingCapture && isFrozen) {
          pendingCapture = false;
          node.port.postMessage({ type: 'capture' });
        }
      })
      .catch(() => {
        setupScriptFallback();
      });
  } else {
    setupScriptFallback();
  }

  const setFreeze = (frozen: boolean, now: number, releaseSec = 2.0) => {
    const wasFrozen = isFrozen;
    isFrozen = frozen;

    if (frozen) {
      // Only capture a new snapshot on the false -> true edge so tweaking sliders never overwrites the held chord
      if (!wasFrozen) {
        if (workletNode) {
          workletNode.port.postMessage({ type: 'capture' });
        } else if (triggerScriptCapture) {
          triggerScriptCapture();
        } else {
          pendingCapture = true;
        }
      }
      wetGain.gain.setTargetAtTime(0.62, now, 0.22);
    } else {
      pendingCapture = false;
      const rel = Math.max(0.4, Math.min(6.0, releaseSec));
      wetGain.gain.setTargetAtTime(0, now, rel / 3.0);
    }
  };

  const destroy = () => {
    destroyed = true;
    try {
      breathLfo.stop();
    } catch {
      // ignore
    }
    for (const n of [
      input,
      output,
      outHPF,
      outLPF,
      breathGain,
      breathLfo,
      breathDepth,
      wetGain,
      workletNode,
      scriptNode,
    ]) {
      try {
        n?.disconnect();
      } catch {
        // ignore
      }
    }
    workletNode = null;
    scriptNode = null;
  };

  return { input, output, setFreeze, destroy };
}

export interface StereoWidthNode {
  input: GainNode;
  output: GainNode;
  setWidth: (width: number, now: number) => void;
  destroy: () => void;
}

/**
 * Phase-transparent, sub-safe stereo width processor:
 * Passes the full stereo signal straight through (gain = 1, zero phase shift)
 * and injects only the Mid/Side delta `(width - 1) * Side` high-passed above
 * 120 Hz. At neutral width = 1.0 this is bit-exact unity transparency with
 * zero crossover bump or bass distortion.
 */
export function createStereoWidth(ctx: AudioContext): StereoWidthNode {
  const input = ctx.createGain();
  const output = ctx.createGain();

  // Direct dry stereo path (zero phase shift, zero bass coloration)
  input.connect(output);

  // Side delta branch: S = 0.5 * (L - R) -> HPF 120 Hz -> (+delta on L, -delta on R)
  const splitter = ctx.createChannelSplitter(2);
  const invR = ctx.createGain();
  invR.gain.value = -1;
  const sideSum = ctx.createGain();
  sideSum.gain.value = 0.5;

  const sideHPF = ctx.createBiquadFilter();
  sideHPF.type = 'highpass';
  sideHPF.frequency.value = 120;
  sideHPF.Q.value = 0.7071;

  const deltaL = ctx.createGain();
  deltaL.gain.value = 0;
  const deltaR = ctx.createGain();
  deltaR.gain.value = 0;

  const merger = ctx.createChannelMerger(2);

  input.connect(splitter);
  splitter.connect(sideSum, 0);
  splitter.connect(invR, 1);
  invR.connect(sideSum);
  sideSum.connect(sideHPF);
  sideHPF.connect(deltaL);
  sideHPF.connect(deltaR);
  deltaL.connect(merger, 0, 0);
  deltaR.connect(merger, 0, 1);
  merger.connect(output);

  const setWidth = (width: number, now: number) => {
    const w = Math.max(0, Math.min(1.5, width));
    const delta = w - 1;
    deltaL.gain.setTargetAtTime(delta, now, 0.03);
    deltaR.gain.setTargetAtTime(-delta, now, 0.03);
  };

  const destroy = () => {
    for (const n of [
      input,
      output,
      splitter,
      invR,
      sideSum,
      sideHPF,
      deltaL,
      deltaR,
      merger,
    ]) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  };

  return { input, output, setWidth, destroy };
}
