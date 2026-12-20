import { ORGANIC_SOUND_IDS, type OrganicSoundId, type OrganicState } from '../types';

export interface OrganicMetadata {
  id: OrganicSoundId;
  label: string;
  subtitle: string;
  url: string;
  color: string;
  hpfHz: number;
  lpfHz: number;
  breathHz: number;
  panHz: number;
  baseGain: number;
}

const BASE = import.meta.env.BASE_URL;

export const ORGANIC_CATALOG: readonly OrganicMetadata[] = [
  {
    id: 'birds',
    label: 'Dawn Birds',
    subtitle: 'Forest chorus',
    url: `${BASE}organic/birds.mp3`,
    color: '#e8cfa0',
    hpfHz: 420,
    lpfHz: 14000,
    breathHz: 0.055,
    panHz: 0.042,
    baseGain: 0.72,
  },
  {
    id: 'rain',
    label: 'Canopy Rain',
    subtitle: 'Leaves & mist',
    url: `${BASE}organic/rain.mp3`,
    color: '#9ad5d8',
    hpfHz: 160,
    lpfHz: 11500,
    breathHz: 0.038,
    panHz: 0.025,
    baseGain: 0.65,
  },
  {
    id: 'brook',
    label: 'Forest Brook',
    subtitle: 'Pebble stream',
    url: `${BASE}organic/brook.mp3`,
    color: '#a7d7b8',
    hpfHz: 95,
    lpfHz: 10500,
    breathHz: 0.044,
    panHz: 0.031,
    baseGain: 0.62,
  },
  {
    id: 'wind',
    label: 'Pine Wind',
    subtitle: 'Canopy swell',
    url: `${BASE}organic/wind.mp3`,
    color: '#c8d6a8',
    hpfHz: 75,
    lpfHz: 6800,
    breathHz: 0.049,
    panHz: 0.034,
    baseGain: 0.78,
  },
  {
    id: 'waves',
    label: 'Ocean Tide',
    subtitle: 'Distant surf',
    url: `${BASE}organic/waves.mp3`,
    color: '#a8c2e8',
    hpfHz: 55,
    lpfHz: 7400,
    breathHz: 0.032,
    panHz: 0.022,
    baseGain: 0.72,
  },
  {
    id: 'crickets',
    label: 'Night Field',
    subtitle: 'Twilight hum',
    url: `${BASE}organic/crickets.mp3`,
    color: '#d4b5e8',
    hpfHz: 520,
    lpfHz: 14500,
    breathHz: 0.061,
    panHz: 0.047,
    baseGain: 0.58,
  },
];

interface VoiceNodeGraph {
  meta: OrganicMetadata;
  mixIn: GainNode;
  hpf: BiquadFilterNode;
  lpf: BiquadFilterNode;
  breathGain: GainNode;
  breathLfo: OscillatorNode;
  breathDepth: GainNode;
  panner: StereoPannerNode;
  panLfo: OscillatorNode;
  panDepth: GainNode;
  voiceGain: GainNode;
  active: boolean;
  fadeSec: number;
  nextSwapTime: number;
  loopTimer: number | null;
  stopTimer: number | null;
  activeSources: Set<{ src: AudioBufferSourceNode; gain: GainNode }>;
}

/**
 * Fallback procedural velvet pink-noise buffer if an offline asset fetch fails.
 */
function createFallbackAtmosphereBuffer(ctx: AudioContext): AudioBuffer {
  const duration = 6;
  const len = Math.floor(ctx.sampleRate * duration);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.996 * b0 + w * 0.08;
      b1 = 0.94 * b1 + w * 0.16;
      b2 = 0.6 * b2 + w * 0.12;
      data[i] = (b0 + b1 + b2) * 0.25;
    }
  }
  return buf;
}

/**
 * Continuous dual-overlap crossfaded engine for organic nature field recordings
 * with psychoacoustic EQ, slow breathing dynamics, and gentle stereo wandering.
 */
export class OrganicLayerEngine {
  private ctx: AudioContext;
  private masterBus: GainNode;
  private dryTap: GainNode;
  private revTap: GainNode;
  private buffers = new Map<OrganicSoundId, AudioBuffer>();
  private loadingPromises = new Map<OrganicSoundId, Promise<AudioBuffer>>();
  private loadingIds = new Set<OrganicSoundId>();
  private voices = new Map<OrganicSoundId, VoiceNodeGraph>();
  private latestState: OrganicState | null = null;
  private onLoadingChange?: (loading: Set<OrganicSoundId>) => void;

  constructor(
    ctx: AudioContext,
    dryDest: AudioNode,
    reverbDest: AudioNode,
    onLoadingChange?: (loading: Set<OrganicSoundId>) => void
  ) {
    this.ctx = ctx;
    this.onLoadingChange = onLoadingChange;

    this.masterBus = ctx.createGain();
    this.masterBus.gain.value = 0.75;

    this.dryTap = ctx.createGain();
    this.dryTap.gain.value = 1;

    this.revTap = ctx.createGain();
    this.revTap.gain.value = 0.35;

    this.masterBus.connect(this.dryTap);
    this.masterBus.connect(this.revTap);
    this.dryTap.connect(dryDest);
    this.revTap.connect(reverbDest);
  }

  private emitLoading(): void {
    this.onLoadingChange?.(new Set(this.loadingIds));
  }

  private loadBuffer(meta: OrganicMetadata): Promise<AudioBuffer> {
    const cached = this.buffers.get(meta.id);
    if (cached) return Promise.resolve(cached);

    const inflight = this.loadingPromises.get(meta.id);
    if (inflight) return inflight;

    this.loadingIds.add(meta.id);
    this.emitLoading();

    const p = (async () => {
      try {
        const res = await fetch(meta.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arr = await res.arrayBuffer();
        const decoded = await this.ctx.decodeAudioData(arr);
        this.buffers.set(meta.id, decoded);
        return decoded;
      } catch {
        const fallback = createFallbackAtmosphereBuffer(this.ctx);
        this.buffers.set(meta.id, fallback);
        return fallback;
      } finally {
        this.loadingIds.delete(meta.id);
        this.loadingPromises.delete(meta.id);
        this.emitLoading();
      }
    })();

    this.loadingPromises.set(meta.id, p);
    return p;
  }

  private getOrCreateVoice(meta: OrganicMetadata): VoiceNodeGraph {
    const existing = this.voices.get(meta.id);
    if (existing) return existing;

    const ctx = this.ctx;
    const mixIn = ctx.createGain();
    mixIn.gain.value = 1;

    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = meta.hpfHz;
    hpf.Q.value = 0.65;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = meta.lpfHz;
    lpf.Q.value = 0.65;

    const breathGain = ctx.createGain();
    breathGain.gain.value = 0.88;
    const breathLfo = ctx.createOscillator();
    breathLfo.type = 'sine';
    breathLfo.frequency.value = meta.breathHz;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = 0.12;
    breathLfo.connect(breathDepth);
    breathDepth.connect(breathGain.gain);

    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;
    const panLfo = ctx.createOscillator();
    panLfo.type = 'sine';
    panLfo.frequency.value = meta.panHz;
    const panDepth = ctx.createGain();
    panDepth.gain.value = 0.22;
    panLfo.connect(panDepth);
    panDepth.connect(panner.pan);

    const voiceGain = ctx.createGain();
    voiceGain.gain.value = 0;

    mixIn.connect(hpf);
    hpf.connect(lpf);
    lpf.connect(breathGain);
    breathGain.connect(panner);
    panner.connect(voiceGain);
    voiceGain.connect(this.masterBus);

    breathLfo.start();
    panLfo.start();

    const voice: VoiceNodeGraph = {
      meta,
      mixIn,
      hpf,
      lpf,
      breathGain,
      breathLfo,
      breathDepth,
      panner,
      panLfo,
      panDepth,
      voiceGain,
      active: false,
      fadeSec: 2.0,
      nextSwapTime: 0,
      loopTimer: null,
      stopTimer: null,
      activeSources: new Set(),
    };
    this.voices.set(meta.id, voice);
    return voice;
  }

  private spawnSegment(
    voice: VoiceNodeGraph,
    buffer: AudioBuffer,
    startTime: number,
    offsetSec: number,
    fadeInSec: number,
    fadeOutSec: number
  ): number {
    const playable = Math.max(fadeOutSec * 1.35, buffer.duration - offsetSec);
    const endTime = startTime + playable;
    const segGain = this.ctx.createGain();
    segGain.gain.value = 0;
    segGain.gain.setValueAtTime(0, startTime);
    segGain.gain.linearRampToValueAtTime(1, startTime + Math.min(fadeInSec, playable * 0.4));
    segGain.gain.setValueAtTime(1, Math.max(startTime + fadeInSec * 0.45, endTime - fadeOutSec));
    segGain.gain.linearRampToValueAtTime(0, endTime);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(segGain);
    segGain.connect(voice.mixIn);

    const pair = { src, gain: segGain };
    voice.activeSources.add(pair);
    src.onended = () => {
      voice.activeSources.delete(pair);
      try {
        segGain.disconnect();
      } catch {
        // ignore
      }
    };

    src.start(startTime, offsetSec);
    src.stop(endTime + 0.05);
    return endTime;
  }

  private startVoiceLoop(voice: VoiceNodeGraph, buffer: AudioBuffer): void {
    if (voice.stopTimer !== null) {
      window.clearTimeout(voice.stopTimer);
      voice.stopTimer = null;
    }
    if (voice.active) return;

    voice.active = true;
    const fadeSec = Math.min(3.0, Math.max(0.8, buffer.duration * 0.2));
    voice.fadeSec = fadeSec;

    const maxOffset = Math.max(0, buffer.duration - fadeSec * 2.5);
    const initialOffset = Math.random() * maxOffset;
    const startTime = this.ctx.currentTime + 0.04;

    const firstEnd = this.spawnSegment(
      voice,
      buffer,
      startTime,
      initialOffset,
      Math.min(1.2, fadeSec),
      fadeSec
    );
    voice.nextSwapTime = Math.max(startTime + 0.5, firstEnd - fadeSec);

    voice.loopTimer = window.setInterval(() => {
      if (!voice.active) return;
      while (voice.nextSwapTime < this.ctx.currentTime + 1.0) {
        const end = this.spawnSegment(
          voice,
          buffer,
          voice.nextSwapTime,
          0,
          voice.fadeSec,
          voice.fadeSec
        );
        voice.nextSwapTime = Math.max(voice.nextSwapTime + 0.5, end - voice.fadeSec);
      }
    }, 250);
  }

  private scheduleStopVoice(voice: VoiceNodeGraph): void {
    if (!voice.active || voice.stopTimer !== null) return;
    voice.stopTimer = window.setTimeout(() => {
      voice.stopTimer = null;
      voice.active = false;
      if (voice.loopTimer !== null) {
        window.clearInterval(voice.loopTimer);
        voice.loopTimer = null;
      }
      for (const pair of voice.activeSources) {
        try {
          pair.src.stop();
          pair.gain.disconnect();
        } catch {
          // ignore
        }
      }
      voice.activeSources.clear();
    }, 750);
  }

  public sync(state: OrganicState): void {
    this.latestState = state;
    const now = this.ctx.currentTime;

    this.masterBus.gain.setTargetAtTime(state.enabled ? state.master : 0, now, 0.14);
    this.revTap.gain.setTargetAtTime(Math.max(0, Math.min(1, state.reverbSend)), now, 0.14);

    for (const id of ORGANIC_SOUND_IDS) {
      const meta = ORGANIC_CATALOG.find((m) => m.id === id)!;
      const level = Math.max(0, Math.min(1, state.levels[id] ?? 0));
      const shouldBeLive = state.enabled && level > 0.005;

      const existing = this.voices.get(id);
      if (existing) {
        const targetGain = shouldBeLive ? level * meta.baseGain : 0;
        existing.voiceGain.gain.setTargetAtTime(targetGain, now, 0.14);
      }

      if (shouldBeLive) {
        const voice = this.getOrCreateVoice(meta);
        if (voice.stopTimer !== null) {
          window.clearTimeout(voice.stopTimer);
          voice.stopTimer = null;
        }
        voice.voiceGain.gain.setTargetAtTime(level * meta.baseGain, now, 0.14);

        const cached = this.buffers.get(id);
        if (cached) {
          this.startVoiceLoop(voice, cached);
        } else {
          void this.loadBuffer(meta).then((buf) => {
            const latest = this.latestState;
            const latestLvl = latest?.levels[id] ?? 0;
            if (!latest || !latest.enabled || latestLvl <= 0.005) return;
            const v = this.getOrCreateVoice(meta);
            v.voiceGain.gain.setTargetAtTime(
              latestLvl * meta.baseGain,
              this.ctx.currentTime,
              0.14
            );
            this.startVoiceLoop(v, buf);
          });
        }
      } else if (existing && existing.active) {
        this.scheduleStopVoice(existing);
      }
    }
  }

  public destroy(): void {
    for (const voice of this.voices.values()) {
      voice.active = false;
      if (voice.loopTimer !== null) window.clearInterval(voice.loopTimer);
      if (voice.stopTimer !== null) window.clearTimeout(voice.stopTimer);
      for (const pair of voice.activeSources) {
        try {
          pair.src.stop();
          pair.gain.disconnect();
        } catch {
          // ignore
        }
      }
      try {
        voice.breathLfo.stop();
        voice.panLfo.stop();
      } catch {
        // ignore
      }
      for (const n of [
        voice.mixIn,
        voice.hpf,
        voice.lpf,
        voice.breathGain,
        voice.breathLfo,
        voice.breathDepth,
        voice.panner,
        voice.panLfo,
        voice.panDepth,
        voice.voiceGain,
      ]) {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      }
    }
    this.voices.clear();
    try {
      this.masterBus.disconnect();
      this.dryTap.disconnect();
      this.revTap.disconnect();
    } catch {
      // ignore
    }
  }
}
