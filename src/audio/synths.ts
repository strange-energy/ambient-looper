import { noteToFreq } from '../music/scales';
import type { Sequence, SynthVoiceId } from '../types';

export interface SynthMetadata {
  id: SynthVoiceId;
  label: string;
  shortDesc: string;
  defaultDecay: number;
  defaultBrightness: number;
}

export const SYNTH_CATALOG: readonly SynthMetadata[] = [
  {
    id: 'glass',
    label: 'Crystal Glass',
    shortDesc: 'Pure crystalline sine & shimmer harmonic',
    defaultDecay: 0.65,
    defaultBrightness: 0.65,
  },
  {
    id: 'feltPiano',
    label: 'Felt Piano',
    shortDesc: 'Intimate muted hammer & warm wood resonance',
    defaultDecay: 0.6,
    defaultBrightness: 0.48,
  },
  {
    id: 'airyPad',
    label: 'Airy Pad',
    shortDesc: 'Slow-blooming stereo detuned harmonic cloud',
    defaultDecay: 0.78,
    defaultBrightness: 0.55,
  },
  {
    id: 'harp',
    label: 'Plucked Harp',
    shortDesc: 'Delicate acoustic pluck with liquid decay',
    defaultDecay: 0.55,
    defaultBrightness: 0.62,
  },
  {
    id: 'rhodes',
    label: 'Warm Rhodes',
    shortDesc: 'Soft electric tine bell & gentle tremolo',
    defaultDecay: 0.62,
    defaultBrightness: 0.54,
  },
  {
    id: 'singingBowl',
    label: 'Singing Bowl',
    shortDesc: 'Meditative bronze partials & slow beating',
    defaultDecay: 0.85,
    defaultBrightness: 0.6,
  },
  {
    id: 'subDrone',
    label: 'Deep Sub Drone',
    shortDesc: 'Grounding velvet sub bass with quiet fifth',
    defaultDecay: 0.8,
    defaultBrightness: 0.35,
  },
  {
    id: 'windBreath',
    label: 'Harmonic Breath',
    shortDesc: 'Tuned atmospheric air swell through resonant filter',
    defaultDecay: 0.75,
    defaultBrightness: 0.58,
  },
];

const EPS = 0.0001;

// Cached pink-ish noise buffer for wind breath voice
let cachedNoiseBuffer: AudioBuffer | null = null;
function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 3.0);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.18;
    }
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

function scheduleCleanup(stopNode: AudioScheduledSourceNode, nodes: AudioNode[]) {
  stopNode.onended = () => {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
  };
}

/**
 * Attenuate higher frequencies smoothly to compensate for equal-loudness sensitivity,
 * preventing upward pitch drifts from sounding noticeably louder.
 */
function pitchLoudnessScale(freq: number): number {
  if (freq <= 261.63) return 1;
  return Math.max(0.42, 1 / Math.pow(freq / 261.63, 0.38));
}

interface ActiveVoice {
  env: GainNode;
  endAt: number;
}

const activeVoicesByKey = new Map<string, ActiveVoice[]>();

function maxVoicesForType(voice: SynthVoiceId): number {
  if (voice === 'subDrone') return 1;
  if (voice === 'singingBowl' || voice === 'airyPad' || voice === 'windBreath') return 2;
  return 3;
}

function stealFadeSecForType(voice: SynthVoiceId): number {
  if (voice === 'subDrone') return 0.11;
  if (voice === 'singingBowl' || voice === 'airyPad' || voice === 'windBreath') return 0.12;
  return 0.09;
}

function fadeOutVoice(voice: ActiveVoice, atTime: number, fadeSec: number): void {
  try {
    voice.env.gain.cancelScheduledValues(atTime);
    const cur = Math.max(EPS, voice.env.gain.value || EPS);
    voice.env.gain.setValueAtTime(cur, atTime);
    voice.env.gain.linearRampToValueAtTime(0, atTime + fadeSec);
    voice.endAt = Math.min(voice.endAt, atTime + fadeSec + 0.01);
  } catch {
    // ignore
  }
}

function registerVoice(
  voiceKey: string,
  voiceType: SynthVoiceId,
  env: GainNode,
  time: number,
  endAt: number
): void {
  let list = activeVoicesByKey.get(voiceKey);
  if (!list) {
    list = [];
    activeVoicesByKey.set(voiceKey, list);
  }

  // Prune finished voices
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].endAt <= time) {
      list.splice(i, 1);
    }
  }

  const cap = maxVoicesForType(voiceType);
  const fadeSec = stealFadeSecForType(voiceType);
  while (list.length >= cap) {
    const oldest = list.shift();
    if (oldest) {
      fadeOutVoice(oldest, time, fadeSec);
    }
  }

  list.push({ env, endAt });
}

export function releaseChannelVoices(voiceKey: string, now: number, fadeSec = 0.12): void {
  const list = activeVoicesByKey.get(voiceKey);
  if (!list) return;
  for (const v of list) {
    fadeOutVoice(v, now, fadeSec);
  }
  activeVoicesByKey.delete(voiceKey);
}

export function releaseAllVoices(now: number, fadeSec = 0.12): void {
  for (const list of activeVoicesByKey.values()) {
    for (const v of list) {
      fadeOutVoice(v, now, fadeSec);
    }
  }
  activeVoicesByKey.clear();
}

/**
 * Trigger one of the 8 crystal-clear procedural ambient voices at exact Web Audio time `time`.
 */
export function triggerSynthVoice(
  ctx: AudioContext,
  seq: Sequence,
  voice: SynthVoiceId,
  time: number,
  beatDurationSec: number,
  destination: AudioNode,
  voiceKey?: string
): void {
  const key = voiceKey || seq.id;
  const freq = noteToFreq(seq.note);
  const comp = pitchLoudnessScale(freq);
  const decayNorm = Math.max(0.05, Math.min(1, seq.decay));
  const bright = Math.max(0, Math.min(1, seq.brightness));

  const loopWindow = Math.max(0.8, beatDurationSec * Math.min(seq.length, 8));
  const tailBase = 0.65 + decayNorm * Math.min(5.2, loopWindow * 1.15);

  switch (voice) {
    case 'glass': {
      const dur = tailBase * 1.1;
      const env = ctx.createGain();
      env.gain.value = 0;
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(0.26 * comp, time + 0.016);
      env.gain.exponentialRampToValueAtTime(0.09 * comp, time + dur * 0.28);
      env.gain.exponentialRampToValueAtTime(EPS, time + dur);
      env.gain.linearRampToValueAtTime(0, time + dur + 0.02);
      registerVoice(key, voice, env, time, time + dur + 0.03);

      const fund = ctx.createOscillator();
      fund.type = 'sine';
      fund.frequency.setValueAtTime(freq, time);

      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(freq * 2.0, time);

      const shimmerGain = ctx.createGain();
      const shimmerPeak = 0.04 + bright * 0.09;
      shimmerGain.gain.value = 0;
      shimmerGain.gain.setValueAtTime(0, time);
      shimmerGain.gain.linearRampToValueAtTime(shimmerPeak, time + 0.022);
      shimmerGain.gain.exponentialRampToValueAtTime(EPS, time + dur * 0.55);
      shimmerGain.gain.linearRampToValueAtTime(0, time + dur * 0.55 + 0.015);

      const air = ctx.createOscillator();
      air.type = 'sine';
      air.frequency.setValueAtTime(freq * 3.003, time);

      const airGain = ctx.createGain();
      airGain.gain.value = 0;
      airGain.gain.setValueAtTime(0, time);
      airGain.gain.linearRampToValueAtTime(0.012 + bright * 0.04, time + 0.012);
      airGain.gain.exponentialRampToValueAtTime(EPS, time + Math.min(0.9, dur * 0.3));
      airGain.gain.linearRampToValueAtTime(0, time + Math.min(0.9, dur * 0.3) + 0.015);

      fund.connect(env);
      shimmer.connect(shimmerGain);
      shimmerGain.connect(env);
      air.connect(airGain);
      airGain.connect(env);
      env.connect(destination);

      fund.start(time);
      shimmer.start(time);
      air.start(time);
      fund.stop(time + dur + 0.03);
      shimmer.stop(time + dur + 0.03);
      air.stop(time + dur + 0.03);

      scheduleCleanup(fund, [env, shimmerGain, airGain]);
      break;
    }

    case 'feltPiano': {
      // Velvety, click-free felt piano built from smooth rounded attack + warm additive harmonics
      const dur = 0.8 + decayNorm * 3.4;
      const env = ctx.createGain();
      env.gain.value = 0;
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(0.19 * comp, time + 0.012);
      env.gain.linearRampToValueAtTime(0.28 * comp, time + 0.028);
      env.gain.exponentialRampToValueAtTime(0.12 * comp, time + dur * 0.3);
      env.gain.exponentialRampToValueAtTime(EPS, time + dur);
      env.gain.linearRampToValueAtTime(0, time + dur + 0.02);
      registerVoice(key, voice, env, time, time + dur + 0.03);

      const maxCutoff = Math.min(4800, freq * (2.2 + bright * 4.5));
      const minCutoff = Math.max(220, freq * 1.4);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.6;
      filter.frequency.value = maxCutoff;
      filter.frequency.setValueAtTime(maxCutoff, time);
      filter.frequency.exponentialRampToValueAtTime(minCutoff, time + dur * 0.72);

      // Fundamental sine
      const oscFund = ctx.createOscillator();
      oscFund.type = 'sine';
      oscFund.frequency.setValueAtTime(freq, time);
      const fundGain = ctx.createGain();
      fundGain.gain.value = 0.72;

      // Soft detuned warm body
      const oscBody = ctx.createOscillator();
      oscBody.type = 'sine';
      oscBody.frequency.setValueAtTime(freq, time);
      oscBody.detune.setValueAtTime(1.5, time);
      const bodyGain = ctx.createGain();
      bodyGain.gain.value = 0.16;

      // 2nd harmonic (warm octave overtone, decays faster than fundamental)
      const oscH2 = ctx.createOscillator();
      oscH2.type = 'sine';
      oscH2.frequency.setValueAtTime(freq * 2, time);
      const h2Gain = ctx.createGain();
      h2Gain.gain.value = 0.2;
      h2Gain.gain.setValueAtTime(0.2, time);
      h2Gain.gain.exponentialRampToValueAtTime(EPS, time + dur * 0.55);

      // Delicate 3rd harmonic (felt warmth scaled by brightness)
      const oscH3 = ctx.createOscillator();
      oscH3.type = 'sine';
      oscH3.frequency.setValueAtTime(freq * 3, time);
      const h3Peak = 0.06 + bright * 0.09;
      const h3Gain = ctx.createGain();
      h3Gain.gain.value = h3Peak;
      h3Gain.gain.setValueAtTime(h3Peak, time);
      h3Gain.gain.exponentialRampToValueAtTime(EPS, time + dur * 0.35);

      oscFund.connect(fundGain);
      oscBody.connect(bodyGain);
      oscH2.connect(h2Gain);
      oscH3.connect(h3Gain);

      fundGain.connect(filter);
      bodyGain.connect(filter);
      h2Gain.connect(filter);
      h3Gain.connect(filter);

      filter.connect(env);
      env.connect(destination);

      oscFund.start(time);
      oscBody.start(time);
      oscH2.start(time);
      oscH3.start(time);

      oscFund.stop(time + dur + 0.03);
      oscBody.stop(time + dur + 0.03);
      oscH2.stop(time + dur + 0.03);
      oscH3.stop(time + dur + 0.03);

      scheduleCleanup(oscFund, [
        env,
        filter,
        fundGain,
        bodyGain,
        h2Gain,
        h3Gain,
      ]);
      break;
    }

    case 'airyPad': {
      const attack = 0.25 + decayNorm * 0.45;
      const dur = Math.max(1.8, tailBase * 1.45);
      const env = ctx.createGain();
      env.gain.value = 0;
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(0.2 * comp, time + attack);
      env.gain.exponentialRampToValueAtTime(0.11 * comp, time + dur * 0.55);
      env.gain.exponentialRampToValueAtTime(EPS, time + dur);
      env.gain.linearRampToValueAtTime(0, time + dur + 0.02);
      registerVoice(key, voice, env, time, time + dur + 0.04);

      const lowCut = Math.max(280, freq * 1.4);
      const peakCut = Math.min(8200, freq * (2.5 + bright * 5.0));
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.65;
      filter.frequency.value = lowCut;
      filter.frequency.setValueAtTime(lowCut, time);
      filter.frequency.linearRampToValueAtTime(peakCut, time + attack * 1.1);
      filter.frequency.exponentialRampToValueAtTime(lowCut, time + dur);

      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.setValueAtTime(freq, time);
      oscA.detune.setValueAtTime(-6, time);

      const oscB = ctx.createOscillator();
      oscB.type = 'sawtooth';
      oscB.frequency.setValueAtTime(freq, time);
      oscB.detune.setValueAtTime(6, time);

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq, time);

      const sawGain = ctx.createGain();
      sawGain.gain.value = 0.24;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.55;

      oscA.connect(sawGain);
      oscB.connect(sawGain);
      sawGain.connect(filter);
      sub.connect(subGain);
      subGain.connect(filter);

      filter.connect(env);
      env.connect(destination);

      oscA.start(time);
      oscB.start(time);
      sub.start(time);
      oscA.stop(time + dur + 0.04);
      oscB.stop(time + dur + 0.04);
      sub.stop(time + dur + 0.04);

      scheduleCleanup(sub, [env, filter, sawGain, subGain]);
      break;
    }

    case 'harp': {
      const dur = 0.65 + decayNorm * 2.6;
      const env = ctx.createGain();
      env.gain.value = 0;
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(0.28 * comp, time + 0.008);
      env.gain.exponentialRampToValueAtTime(0.075 * comp, time + dur * 0.22);
      env.gain.exponentialRampToValueAtTime(EPS, time + dur);
      env.gain.linearRampToValueAtTime(0, time + dur + 0.02);
      registerVoice(key, voice, env, time, time + dur + 0.03);

      const startCut = Math.min(9500, freq * (4.0 + bright * 7.5));
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 1.2;
      filter.frequency.value = startCut;
      filter.frequency.setValueAtTime(startCut, time);
      filter.frequency.exponentialRampToValueAtTime(Math.max(260, freq * 1.25), time + dur * 0.55);

      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, time);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2, time);

      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.22;
      osc2Gain.gain.setValueAtTime(0.22, time);
      osc2Gain.gain.exponentialRampToValueAtTime(EPS, time + dur * 0.35);

      osc1.connect(filter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(filter);
      filter.connect(env);
      env.connect(destination);

      osc1.start(time);
      osc2.start(time);
      osc1.stop(time + dur + 0.03);
      osc2.stop(time + dur + 0.03);

      scheduleCleanup(osc1, [env, filter, osc2Gain]);
      break;
    }

    case 'rhodes': {
      const dur = 0.9 + decayNorm * 3.2;
      const env = ctx.createGain();
      env.gain.value = 0;
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(0.26 * comp, time + 0.012);
      env.gain.exponentialRampToValueAtTime(0.1 * comp, time + dur * 0.35);
      env.gain.exponentialRampToValueAtTime(EPS, time + dur);
      env.gain.linearRampToValueAtTime(0, time + dur + 0.02);
      registerVoice(key, voice, env, time, time + dur + 0.04);

      const body = ctx.createOscillator();
      body.type = 'sine';
      body.frequency.setValueAtTime(freq, time);

      const warm2 = ctx.createOscillator();
      warm2.type = 'sine';
      warm2.frequency.setValueAtTime(freq * 2, time);

      const warm2Gain = ctx.createGain();
      const warm2Peak = 0.11 + bright * 0.14;
      warm2Gain.gain.value = warm2Peak;
      warm2Gain.gain.setValueAtTime(warm2Peak, time);
      warm2Gain.gain.exponentialRampToValueAtTime(EPS, time + dur * 0.5);

      const tine = ctx.createOscillator();
      tine.type = 'sine';
      tine.frequency.setValueAtTime(freq * 5.0, time);

      const tineGain = ctx.createGain();
      tineGain.gain.value = 0;
      tineGain.gain.setValueAtTime(0, time);
      tineGain.gain.linearRampToValueAtTime(0.03 + bright * 0.07, time + 0.006);
      tineGain.gain.exponentialRampToValueAtTime(EPS, time + 0.12);
      tineGain.gain.linearRampToValueAtTime(0, time + 0.135);

      const tremNode = ctx.createGain();
      tremNode.gain.value = 0.88;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(3.8, time);
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.12;

      lfo.connect(lfoDepth);
      lfoDepth.connect(tremNode.gain);

      body.connect(env);
      warm2.connect(warm2Gain);
      warm2Gain.connect(env);
      tine.connect(tineGain);
      tineGain.connect(env);

      env.connect(tremNode);
      tremNode.connect(destination);

      body.start(time);
      warm2.start(time);
      tine.start(time);
      lfo.start(time);
      body.stop(time + dur + 0.04);
      warm2.stop(time + dur + 0.04);
      tine.stop(time + 0.16);
      lfo.stop(time + dur + 0.04);

      scheduleCleanup(body, [env, warm2Gain, tineGain, tremNode, lfoDepth]);
      break;
    }

    case 'singingBowl': {
      const dur = 1.6 + decayNorm * 5.0;
      const env = ctx.createGain();
      env.gain.value = 0;
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(0.22 * comp, time + 0.065);
      env.gain.exponentialRampToValueAtTime(0.12 * comp, time + dur * 0.42);
      env.gain.exponentialRampToValueAtTime(EPS, time + dur);
      env.gain.linearRampToValueAtTime(0, time + dur + 0.025);
      registerVoice(key, voice, env, time, time + dur + 0.05);

      const silkLPF = ctx.createBiquadFilter();
      silkLPF.type = 'lowpass';
      silkLPF.Q.value = 0.5;
      silkLPF.frequency.value = Math.min(7200, freq * (4 + bright * 5));

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, time);
      const fundGain = ctx.createGain();
      fundGain.gain.value = 0.72;

      const osc1Beat = ctx.createOscillator();
      osc1Beat.type = 'sine';
      osc1Beat.frequency.setValueAtTime(freq + 0.75, time);

      const beatGain = ctx.createGain();
      beatGain.gain.value = 0.26;

      const partial2 = ctx.createOscillator();
      partial2.type = 'sine';
      partial2.frequency.setValueAtTime(freq * 2.756, time);

      const p2Peak = 0.045 + bright * 0.085;
      const partial2Gain = ctx.createGain();
      partial2Gain.gain.value = p2Peak;
      partial2Gain.gain.setValueAtTime(p2Peak, time);
      partial2Gain.gain.exponentialRampToValueAtTime(EPS, time + dur * 0.65);

      const partial3 = ctx.createOscillator();
      partial3.type = 'sine';
      partial3.frequency.setValueAtTime(freq * 5.404, time);

      const highAtten = freq > 520 ? 520 / freq : 1;
      const p3Peak = (0.01 + bright * 0.028) * highAtten;
      const partial3Gain = ctx.createGain();
      partial3Gain.gain.value = p3Peak;
      partial3Gain.gain.setValueAtTime(p3Peak, time);
      partial3Gain.gain.exponentialRampToValueAtTime(EPS, time + dur * 0.3);

      osc1.connect(fundGain);
      fundGain.connect(silkLPF);
      osc1Beat.connect(beatGain);
      beatGain.connect(silkLPF);
      partial2.connect(partial2Gain);
      partial2Gain.connect(silkLPF);
      partial3.connect(partial3Gain);
      partial3Gain.connect(silkLPF);

      silkLPF.connect(env);
      env.connect(destination);

      osc1.start(time);
      osc1Beat.start(time);
      partial2.start(time);
      partial3.start(time);

      osc1.stop(time + dur + 0.05);
      osc1Beat.stop(time + dur + 0.05);
      partial2.stop(time + dur + 0.05);
      partial3.stop(time + dur + 0.05);

      scheduleCleanup(osc1, [silkLPF, fundGain, env, beatGain, partial2Gain, partial3Gain]);
      break;
    }

    case 'subDrone': {
      // Anchor sub frequency cleanly in the rich audible bass sweet spot (55Hz - 115Hz)
      let subFreq = freq;
      while (subFreq > 118) subFreq *= 0.5;
      while (subFreq < 52) subFreq *= 2;

      const dur = 1.6 + decayNorm * 4.8;

      const env = ctx.createGain();
      env.gain.value = 0;
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(0.36, time + 0.18);
      env.gain.exponentialRampToValueAtTime(0.24, time + dur * 0.58);
      env.gain.exponentialRampToValueAtTime(EPS, time + dur);
      env.gain.linearRampToValueAtTime(0, time + dur + 0.03);
      registerVoice(key, voice, env, time, time + dur + 0.05);

      const baseCut = 260 + bright * 680;
      const swellCut = Math.min(1800, baseCut * 1.4);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.6;
      filter.frequency.value = baseCut;
      filter.frequency.setValueAtTime(baseCut, time);
      filter.frequency.linearRampToValueAtTime(swellCut, time + 0.26);
      filter.frequency.exponentialRampToValueAtTime(baseCut, time + dur * 0.85);

      // Deep pure sub fundamental
      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(subFreq, time);
      const subGain = ctx.createGain();
      subGain.gain.value = 0.8;

      // Warm octave harmonic for unmistakable presence on any speaker or headphone
      const octSine = ctx.createOscillator();
      octSine.type = 'sine';
      octSine.frequency.setValueAtTime(subFreq * 2, time);
      const octSineGain = ctx.createGain();
      octSineGain.gain.value = 0.26;

      // Ultra-gentle analog octave companion (stays 100% in-key in every scale)
      const octTri = ctx.createOscillator();
      octTri.type = 'triangle';
      octTri.frequency.setValueAtTime(subFreq * 2, time);
      octTri.detune.setValueAtTime(2.5, time);
      const octTriGain = ctx.createGain();
      octTriGain.gain.value = 0.04 + bright * 0.06;

      subOsc.connect(subGain);
      octSine.connect(octSineGain);
      octTri.connect(octTriGain);

      subGain.connect(filter);
      octSineGain.connect(filter);
      octTriGain.connect(filter);

      filter.connect(env);
      env.connect(destination);

      subOsc.start(time);
      octSine.start(time);
      octTri.start(time);

      subOsc.stop(time + dur + 0.05);
      octSine.stop(time + dur + 0.05);
      octTri.stop(time + dur + 0.05);

      scheduleCleanup(subOsc, [
        env,
        filter,
        subGain,
        octSineGain,
        octTriGain,
      ]);
      break;
    }

    case 'windBreath': {
      const dur = 1.3 + decayNorm * 3.8;
      const attack = dur * 0.28;
      const windPeak = (0.4 * comp) / Math.sqrt(Math.max(1, freq / 261.63));

      const env = ctx.createGain();
      env.gain.value = 0;
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(windPeak, time + attack);
      env.gain.exponentialRampToValueAtTime(EPS, time + dur);
      env.gain.linearRampToValueAtTime(0, time + dur + 0.025);
      registerVoice(key, voice, env, time, time + dur + 0.05);

      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx);
      noise.loop = true;

      const f1 = Math.max(180, freq);
      const bp1 = ctx.createBiquadFilter();
      bp1.type = 'bandpass';
      bp1.frequency.value = f1;
      bp1.frequency.setValueAtTime(f1, time);
      bp1.Q.value = 26 - bright * 10;

      // Pure octave overtone filter so resonant air never forms an off-key fifth
      const f2 = Math.max(360, freq * 2.0);
      const bp2 = ctx.createBiquadFilter();
      bp2.type = 'bandpass';
      bp2.frequency.value = f2;
      bp2.frequency.setValueAtTime(f2, time);
      bp2.Q.value = 30 - bright * 10;

      const bp2Gain = ctx.createGain();
      bp2Gain.gain.value = 0.55;

      const anchor = ctx.createOscillator();
      anchor.type = 'sine';
      anchor.frequency.setValueAtTime(freq, time);
      const anchorGain = ctx.createGain();
      anchorGain.gain.value = 0.14;

      noise.connect(bp1);
      noise.connect(bp2);
      bp1.connect(env);
      bp2.connect(bp2Gain);
      bp2Gain.connect(env);
      anchor.connect(anchorGain);
      anchorGain.connect(env);

      env.connect(destination);

      noise.start(time);
      anchor.start(time);
      noise.stop(time + dur + 0.05);
      anchor.stop(time + dur + 0.05);

      scheduleCleanup(anchor, [env, bp1, bp2, bp2Gain, anchorGain]);
      break;
    }
  }
}

/**
 * Play a user-dropped custom audio sample with pitch transposition, anti-click envelope,
 * brightness low-pass filter, stereo pan, and spatial sends.
 */
export function triggerCustomSample(
  ctx: AudioContext,
  seq: Sequence,
  buffer: AudioBuffer,
  time: number,
  destination: AudioNode
): void {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const rate = Math.pow(2, (seq.pitchSemitones || 0) / 12);
  src.playbackRate.setValueAtTime(rate, time);

  const maxPlayable = Math.max(0.15, buffer.duration / rate);
  const windowDur = Math.max(0.2, Math.min(maxPlayable, 0.25 + seq.decay * (maxPlayable - 0.15)));
  const fadeOut = Math.min(0.45, windowDur * 0.35);

  const cutoff = 500 + Math.pow(seq.brightness, 1.8) * 17500;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.6;
  filter.frequency.value = cutoff;
  filter.frequency.setValueAtTime(cutoff, time);

  const env = ctx.createGain();
  env.gain.value = 0;
  env.gain.setValueAtTime(0, time);
  env.gain.linearRampToValueAtTime(0.55, time + 0.008);
  env.gain.setValueAtTime(0.55, Math.max(time + 0.012, time + windowDur - fadeOut));
  env.gain.exponentialRampToValueAtTime(EPS, time + windowDur);
  env.gain.linearRampToValueAtTime(0, time + windowDur + 0.015);

  src.connect(filter);
  filter.connect(env);
  env.connect(destination);

  src.start(time);
  src.stop(time + windowDur + 0.025);

  scheduleCleanup(src, [filter, env]);
}
