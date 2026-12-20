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

  input.connect(bbdLPF);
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
    for (const n of [input, output, dryGain, wetGain, bbdLPF, delayL, delayR, merger, lfoL, lfoR, depthL, depthR]) {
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

  // Tape EQ & magnetic saturation
  const tapeHPF = ctx.createBiquadFilter();
  tapeHPF.type = 'highpass';
  tapeHPF.frequency.value = 42;

  const headBump = ctx.createBiquadFilter();
  headBump.type = 'peaking';
  headBump.frequency.value = 110;
  headBump.Q.value = 0.8;
  headBump.gain.value = 0;

  const driveIn = ctx.createGain();
  driveIn.gain.value = 1;

  // Soft asymmetric magnetic tape curve
  const satCurve = new Float32Array(2048);
  for (let i = 0; i < satCurve.length; i++) {
    const x = (i / (satCurve.length - 1)) * 2 - 1;
    satCurve[i] = Math.tanh(x * 1.65 + x * x * 0.08) / Math.tanh(1.65);
  }
  const tapeSat = ctx.createWaveShaper();
  tapeSat.curve = satCurve;
  tapeSat.oversample = '2x';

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
  tapeHPF.connect(headBump);
  headBump.connect(driveIn);
  driveIn.connect(tapeSat);
  tapeSat.connect(driveOut);
  driveOut.connect(tapeLPF);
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
      headBump.gain.setTargetAtTime(3.5 * (0.35 * amt + 0.65 * ag), now, 0.04);
      driveIn.gain.setTargetAtTime(1 + 1.65 * amt, now, 0.04);
      driveOut.gain.setTargetAtTime(1 / (1 + 0.65 * amt), now, 0.04);
      const lpfFreq = 2400 * Math.pow(16000 / 2400, tn);
      tapeLPF.frequency.setTargetAtTime(lpfFreq, now, 0.04);
      wearGain.gain.setTargetAtTime(1 - ag * 0.09, now, 0.04);
      wearDepth.gain.setTargetAtTime(ag * 0.09, now, 0.04);
      hissGain.gain.setTargetAtTime(0.018 * hs, now, 0.04);
    } else {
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
  hpf.frequency.value = 520;
  hpf.Q.value = 0.6;

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.value = 6200;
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
    mixGain.gain.setTargetAtTime(m * 0.55, now, 0.04);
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
  setFreeze: (frozen: boolean, now: number) => void;
  destroy: () => void;
}

/**
 * 4-line LFO-modulated prime-delay Feedback Delay Network (FDN) using an
 * orthonormal Householder feedback matrix and soft tanh ceiling for smooth,
 * endless ambient reverb freeze without metallic ringing or runaway gain.
 */
export function createFreezeTank(ctx: AudioContext): FreezeTankNode {
  const input = ctx.createGain();
  const output = ctx.createGain();

  const inputGate = ctx.createGain();
  inputGate.gain.value = 1;

  const tankHPF = ctx.createBiquadFilter();
  tankHPF.type = 'highpass';
  tankHPF.frequency.value = 45;
  tankHPF.Q.value = 0.6;

  // Soft ceiling waveshaper so sustained loops stay silky and bounded
  const satCurve = new Float32Array(1024);
  for (let i = 0; i < satCurve.length; i++) {
    const x = (i / (satCurve.length - 1)) * 2 - 1;
    satCurve[i] = Math.tanh(x * 1.15) / Math.tanh(1.15);
  }

  const delayTimes = [0.047, 0.061, 0.079, 0.097];
  const lfoFreqs = [0.15, 0.19, 0.23, 0.27];

  const sumGain = ctx.createGain();
  sumGain.gain.value = -0.5; // Householder factor: H = I - 0.5 * 1*1^T

  const merger = ctx.createChannelMerger(2);
  const wetGain = ctx.createGain();
  wetGain.gain.value = 0;

  const delays: DelayNode[] = [];
  const lpfs: BiquadFilterNode[] = [];
  const shapers: WaveShaperNode[] = [];
  const fbGains: GainNode[] = [];
  const lfos: OscillatorNode[] = [];
  const lfoDepths: GainNode[] = [];
  const lineInputs: GainNode[] = [];

  for (let i = 0; i < 4; i++) {
    const lineIn = ctx.createGain();
    lineIn.gain.value = 1;

    const fb = ctx.createGain();
    fb.gain.value = 0.42;

    const delay = ctx.createDelay(0.2);
    delay.delayTime.value = delayTimes[i];

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = lfoFreqs[i];
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.0012;
    lfo.connect(lfoDepth);
    lfoDepth.connect(delay.delayTime);
    lfo.start();

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 5400;
    lpf.Q.value = 0.6;

    const shaper = ctx.createWaveShaper();
    shaper.curve = satCurve;

    lineIn.connect(fb);
    fb.connect(delay);
    delay.connect(lpf);
    lpf.connect(shaper);

    // Direct self-branch of Householder matrix (I)
    shaper.connect(lineIn);
    // Shared sum branch (-0.5 * sum)
    shaper.connect(sumGain);

    // Feed tank input into each delay line with slight level scaling
    tankHPF.connect(delay);

    // Stereo dispersion output: even lines L, odd lines R
    shaper.connect(merger, 0, i % 2);

    lineInputs.push(lineIn);
    fbGains.push(fb);
    delays.push(delay);
    lpfs.push(lpf);
    shapers.push(shaper);
    lfos.push(lfo);
    lfoDepths.push(lfoDepth);
  }

  for (const lineIn of lineInputs) {
    sumGain.connect(lineIn);
  }

  input.connect(inputGate);
  inputGate.connect(tankHPF);
  merger.connect(wetGain);
  wetGain.connect(output);

  const setFreeze = (frozen: boolean, now: number) => {
    if (frozen) {
      inputGate.gain.setTargetAtTime(0, now, 0.025);
      for (const fb of fbGains) {
        fb.gain.setTargetAtTime(0.985, now, 0.03);
      }
      wetGain.gain.setTargetAtTime(0.82, now, 0.06);
    } else {
      inputGate.gain.setTargetAtTime(1, now, 0.06);
      for (const fb of fbGains) {
        fb.gain.setTargetAtTime(0.42, now, 0.08);
      }
      wetGain.gain.setTargetAtTime(0, now, 0.15);
    }
  };

  const destroy = () => {
    for (const lfo of lfos) {
      try {
        lfo.stop();
      } catch {
        // ignore
      }
    }
    const allNodes: AudioNode[] = [
      input,
      output,
      inputGate,
      tankHPF,
      sumGain,
      merger,
      wetGain,
      ...lineInputs,
      ...fbGains,
      ...delays,
      ...lpfs,
      ...shapers,
      ...lfos,
      ...lfoDepths,
    ];
    for (const n of allNodes) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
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
 * Sub-safe stereo width processor:
 * Keeps frequencies below 120 Hz mono-centered while applying Mid/Side width
 * scaling (0 = mono, 1 = neutral, 1.5 = wide ethereal halo) above 120 Hz.
 */
export function createStereoWidth(ctx: AudioContext): StereoWidthNode {
  const input = ctx.createGain();
  const output = ctx.createGain();

  // Low branch: mono-summed below 120 Hz
  const lowLPF = ctx.createBiquadFilter();
  lowLPF.type = 'lowpass';
  lowLPF.frequency.value = 120;
  lowLPF.Q.value = 0.7071;
  const lowSplit = ctx.createChannelSplitter(2);
  const lowMono = ctx.createGain();
  lowMono.gain.value = 0.5;
  const lowMerge = ctx.createChannelMerger(2);

  input.connect(lowLPF);
  lowLPF.connect(lowSplit);
  lowSplit.connect(lowMono, 0);
  lowSplit.connect(lowMono, 1);
  lowMono.connect(lowMerge, 0, 0);
  lowMono.connect(lowMerge, 0, 1);
  lowMerge.connect(output);

  // High branch: Mid/Side width matrix above 120 Hz (inverted polarity for flat 2nd-order Butterworth sum)
  const highHPF = ctx.createBiquadFilter();
  highHPF.type = 'highpass';
  highHPF.frequency.value = 120;
  highHPF.Q.value = 0.7071;
  const highSplit = ctx.createChannelSplitter(2);

  const midSum = ctx.createGain();
  midSum.gain.value = -0.5; // -M = -0.5*(L+R)

  const sideInvR = ctx.createGain();
  sideInvR.gain.value = -1;
  const sideSum = ctx.createGain();
  sideSum.gain.value = -0.5; // -S = -0.5*(L-R)

  const sideWidthL = ctx.createGain();
  sideWidthL.gain.value = 1;
  const sideWidthR = ctx.createGain();
  sideWidthR.gain.value = -1;

  const highMerge = ctx.createChannelMerger(2);

  input.connect(highHPF);
  highHPF.connect(highSplit);

  highSplit.connect(midSum, 0);
  highSplit.connect(midSum, 1);

  highSplit.connect(sideSum, 0);
  highSplit.connect(sideInvR, 1);
  sideInvR.connect(sideSum);

  sideSum.connect(sideWidthL);
  sideSum.connect(sideWidthR);

  // L_out = -M - w*S, R_out = -M + w*S
  midSum.connect(highMerge, 0, 0);
  midSum.connect(highMerge, 0, 1);
  sideWidthL.connect(highMerge, 0, 0);
  sideWidthR.connect(highMerge, 0, 1);

  highMerge.connect(output);

  const setWidth = (width: number, now: number) => {
    const w = Math.max(0, Math.min(1.5, width));
    sideWidthL.gain.setTargetAtTime(w, now, 0.03);
    sideWidthR.gain.setTargetAtTime(-w, now, 0.03);
  };

  const destroy = () => {
    for (const n of [
      input,
      output,
      lowLPF,
      lowSplit,
      lowMono,
      lowMerge,
      highHPF,
      highSplit,
      midSum,
      sideInvR,
      sideSum,
      sideWidthL,
      sideWidthR,
      highMerge,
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
