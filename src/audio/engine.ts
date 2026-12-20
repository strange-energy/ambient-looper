import {
  isNoteInScale,
  pickRandomScaleNoteBySpread,
  pickRandomScaleSemitoneBySpread,
  snapNoteToScale,
} from '../music/scales';
import { computeSpreadBounds, driftTargetKey } from '../state/driftMeta';
import {
  createAnalogChorus,
  createCassetteTape,
  createFreezeTank,
  createOrganicDrift,
  createShimmerPitchShifter,
  createStereoWidth,
  createStutterGate,
  type AnalogChorusNode,
  type CassetteTapeNode,
  type FreezeTankNode,
  type OrganicDriftNode,
  type ShimmerNode,
  type StereoWidthNode,
  type StutterGateNode,
} from './effects';
import { OrganicLayerEngine } from './organic';
import { SessionRecorder, type RecordedSession } from './recorder';
import { generateAmbientReverbIR } from './reverb';
import { getSample } from './samples';
import { triggerCustomSample, triggerSynthVoice } from './synths';
import type {
  AppState,
  ChannelDriftParam,
  DriftPatch,
  GlobalDriftParam,
  OrganicSoundId,
  OrganicState,
  Sequence,
} from '../types';

interface SequenceBus {
  input: GainNode;
  chorus: AnalogChorusNode;
  stutter: StutterGateNode;
  drift: OrganicDriftNode;
  panner: StereoPannerNode;
  dryTap: GainNode;
  revTap: GainNode;
  delTap: GainNode;
}

export interface SequenceBeatInfo {
  stepIndex: number;
  triggered: boolean;
  skippedByProb?: boolean;
  activePitch?: string;
}

interface DriftRuntimeEntry {
  count: number;
  anchorKey: string;
  note?: string;
  semitones?: number;
  value?: number;
}

export interface BeatTriggerEvent {
  globalBeat: number;
  time: number;
  sequenceBeats: Record<string, SequenceBeatInfo>;
  driftValues: Record<string, number>;
}

export class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private dryBus!: GainNode;
  private reverbSend!: GainNode;
  private reverbWetGain!: GainNode;
  private delaySend!: GainNode;
  private delayWetGain!: GainNode;
  private delayL!: DelayNode;
  private delayR!: DelayNode;
  private shimmer!: ShimmerNode;
  private shimmerFeedbackGain!: GainNode;
  private freezeTank!: FreezeTankNode;
  private stereoWidthNode!: StereoWidthNode;
  private sleepFadeGain!: GainNode;
  private postCeiling!: GainNode;
  private masterGain!: GainNode;
  private metronomeGain!: GainNode;
  private cassetteTape!: CassetteTapeNode;
  private recorder = new SessionRecorder();
  private analyser!: AnalyserNode;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private timeData: Uint8Array<ArrayBuffer> | null = null;

  private isPlaying = false;
  private bpm = 74;
  private metronomeEnabled = false;
  private masterVolume = 0.85;
  private reverbMix = 0.48;
  private delayMix = 0.28;
  private shimmerMix = 0;
  private stereoWidth = 1;
  private reverbFreeze = false;
  private freezeRelease = 2.0;
  private sleepFadeLevel = 1;
  private cassetteEnabled = false;
  private cassetteAmount = 0.52;
  private cassetteTone = 0.56;
  private cassetteWow = 0.42;
  private cassetteFlutter = 0.34;
  private cassetteHiss = 0.28;
  private cassetteAge = 0.24;
  private lastSequences: Sequence[] = [];
  private organicLayer: OrganicLayerEngine | null = null;
  private lastOrganic: OrganicState | null = null;
  private onOrganicLoadingChange: ((loading: Set<OrganicSoundId>) => void) | null = null;

  private globalBeat = 0;
  private nextBeatTime = 0;
  private schedulerTimer: number | null = null;
  private getStateFn: (() => AppState) | null = null;
  private sequenceStartBeats = new Map<string, number>();
  private sequenceBuses = new Map<string, SequenceBus>();
  private driftRuntime = new Map<string, DriftRuntimeEntry>();
  private busCounter = 0;
  private seqCycleCount = new Map<string, number>();
  private onCycleEvolve: ((seqId: string) => void) | null = null;

  private readonly lookaheadMs = 25;
  private readonly scheduleAheadSec = 0.12;

  // Visual sync queue drained by animation loop
  public readonly visualQueue: BeatTriggerEvent[] = [];

  public setOnCycleEvolve(cb: ((seqId: string) => void) | null): void {
    this.onCycleEvolve = cb;
  }

  public setOnOrganicLoadingChange(cb: ((loading: Set<OrganicSoundId>) => void) | null): void {
    this.onOrganicLoadingChange = cb;
  }

  private ensureContext(): AudioContext {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    }

    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;

    // Buses
    this.dryBus = ctx.createGain();
    this.reverbSend = ctx.createGain();
    this.delaySend = ctx.createGain();

    // Master HPF -> Headroom Trim -> Cassette Tape -> Stereo Width -> Gentle Glue -> Master Gain -> Sleep Fade -> Safety Limiter -> Ceiling -> Analyser
    const masterHPF = ctx.createBiquadFilter();
    masterHPF.type = 'highpass';
    masterHPF.frequency.value = 26;

    const mixHeadroom = ctx.createGain();
    mixHeadroom.gain.value = 0.62;

    this.cassetteTape = createCassetteTape(ctx);
    this.cassetteTape.setParams(
      this.cassetteEnabled,
      this.cassetteAmount,
      this.cassetteTone,
      this.cassetteWow,
      this.cassetteFlutter,
      this.cassetteHiss,
      this.cassetteAge,
      ctx.currentTime
    );

    // Ultra-gentle musical glue (35ms attack is strictly slower than a 30 Hz sub wave -> zero bass IMD)
    const masterGlue = ctx.createDynamicsCompressor();
    masterGlue.threshold.value = -10;
    masterGlue.knee.value = 24;
    masterGlue.ratio.value = 1.6;
    masterGlue.attack.value = 0.035;
    masterGlue.release.value = 0.32;

    // Transparent brickwall safety limiter (idle during normal playback; prevents any digital clipping)
    const safetyLimiter = ctx.createDynamicsCompressor();
    safetyLimiter.threshold.value = -1.5;
    safetyLimiter.knee.value = 6;
    safetyLimiter.ratio.value = 12;
    safetyLimiter.attack.value = 0.003;
    safetyLimiter.release.value = 0.14;

    this.postCeiling = ctx.createGain();
    this.postCeiling.gain.value = 0.94;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;

    this.metronomeGain = ctx.createGain();
    this.metronomeGain.gain.value = this.masterVolume;

    this.sleepFadeGain = ctx.createGain();
    this.sleepFadeGain.gain.value = this.sleepFadeLevel;

    this.stereoWidthNode = createStereoWidth(ctx);
    this.stereoWidthNode.setWidth(this.stereoWidth, ctx.currentTime);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.85;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);

    // Reverb chain: PreDelay (22ms) -> HPF (180Hz) -> Convolver -> LPF (7.8kHz) -> WetGain
    // Plus Shimmer (+12st dual-tap) post-Convolver feeding revLPF & capped feedback to preDelay
    // Plus 4-line Householder FDN Freeze Tank tapping reverbSend -> masterHPF
    const preDelay = ctx.createDelay(0.2);
    preDelay.delayTime.value = 0.022;

    const revHPF = ctx.createBiquadFilter();
    revHPF.type = 'highpass';
    revHPF.frequency.value = 220;

    const convolver = ctx.createConvolver();
    convolver.normalize = false;
    convolver.buffer = generateAmbientReverbIR(ctx, 4.4, 2.6);

    const revLPF = ctx.createBiquadFilter();
    revLPF.type = 'lowpass';
    revLPF.frequency.value = 7800;

    this.shimmer = createShimmerPitchShifter(ctx);
    this.shimmer.setMix(this.shimmerMix, ctx.currentTime);
    this.shimmerFeedbackGain = ctx.createGain();
    this.shimmerFeedbackGain.gain.value = this.shimmerMix * 0.18;

    this.freezeTank = createFreezeTank(ctx);
    this.freezeTank.setFreeze(this.reverbFreeze, ctx.currentTime, this.freezeRelease);

    this.reverbWetGain = ctx.createGain();
    this.reverbWetGain.gain.value = this.reverbMix;

    this.reverbSend.connect(preDelay);
    preDelay.connect(revHPF);
    revHPF.connect(convolver);
    convolver.connect(revLPF);
    convolver.connect(this.shimmer.input);
    this.shimmer.output.connect(revLPF);
    this.shimmer.output.connect(this.shimmerFeedbackGain);
    this.shimmerFeedbackGain.connect(preDelay);
    revLPF.connect(this.reverbWetGain);
    this.reverbWetGain.connect(masterHPF);

    // Tap Freeze Tank post-convolver so it captures diffused velvet reverb tails instead of sharp dry transients
    convolver.connect(this.freezeTank.input);
    this.freezeTank.output.connect(masterHPF);

    // Tempo-synced Stereo Ping-Pong Delay
    const beatSec = 60 / this.bpm;
    this.delayL = ctx.createDelay(3.0);
    this.delayR = ctx.createDelay(3.0);
    this.delayL.delayTime.value = Math.min(2.8, beatSec * 0.75);
    this.delayR.delayTime.value = Math.min(2.8, beatSec * 1.5);

    const delHPF = ctx.createBiquadFilter();
    delHPF.type = 'highpass';
    delHPF.frequency.value = 280;

    const delLPF = ctx.createBiquadFilter();
    delLPF.type = 'lowpass';
    delLPF.frequency.value = 3800;

    const fbLtoR = ctx.createGain();
    fbLtoR.gain.value = 0.36;
    const fbRtoL = ctx.createGain();
    fbRtoL.gain.value = 0.36;

    const merger = ctx.createChannelMerger(2);
    this.delayWetGain = ctx.createGain();
    this.delayWetGain.gain.value = this.delayMix;

    this.delaySend.connect(delHPF);
    delHPF.connect(delLPF);
    delLPF.connect(this.delayL);

    this.delayL.connect(fbLtoR);
    fbLtoR.connect(this.delayR);
    this.delayR.connect(fbRtoL);
    fbRtoL.connect(this.delayL);

    this.delayL.connect(merger, 0, 0);
    this.delayR.connect(merger, 0, 1);
    merger.connect(this.delayWetGain);
    this.delayWetGain.connect(masterHPF);

    this.dryBus.connect(masterHPF);
    masterHPF.connect(mixHeadroom);
    mixHeadroom.connect(this.cassetteTape.input);
    this.cassetteTape.output.connect(this.stereoWidthNode.input);
    this.stereoWidthNode.output.connect(masterGlue);
    masterGlue.connect(this.masterGain);
    this.masterGain.connect(this.sleepFadeGain);
    this.sleepFadeGain.connect(safetyLimiter);
    safetyLimiter.connect(this.postCeiling);
    this.postCeiling.connect(this.analyser);
    this.metronomeGain.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    this.organicLayer = new OrganicLayerEngine(
      ctx,
      this.dryBus,
      this.reverbSend,
      (loadingSet) => this.onOrganicLoadingChange?.(loadingSet)
    );
    if (this.lastOrganic) {
      this.organicLayer.sync(this.lastOrganic);
    }

    return ctx;
  }

  public getContext(): AudioContext {
    return this.ensureContext();
  }

  public getCurrentTime(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  public getCurrentBeat(): number {
    return this.globalBeat;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public syncState(state: AppState): void {
    this.lastSequences = state.sequences;
    this.lastOrganic = state.organic;
    this.setBpm(state.bpm);
    this.metronomeEnabled = state.metronomeEnabled;

    const anyOrganicLive =
      state.organic.enabled && Object.values(state.organic.levels).some((v) => v > 0.005);
    if (!this.ctx && anyOrganicLive) {
      this.ensureContext();
    } else if (this.ctx && anyOrganicLive && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.organicLayer?.sync(state.organic);

    const activeKeys = new Set<string>();
    if (state.driftEnabled && this.isPlaying) {
      for (const p of state.driftPatches) {
        if (p.enabled) activeKeys.add(driftTargetKey(p.target));
      }
    }
    for (const key of Array.from(this.driftRuntime.keys())) {
      if (!activeKeys.has(key)) {
        this.driftRuntime.delete(key);
      }
    }

    this.setMasterParams(state.masterVolume, state.reverbMix, state.delayMix);
    this.setSpaceExtras(
      state.shimmerMix,
      state.stereoWidth,
      state.reverbFreeze,
      state.freezeRelease
    );
    this.setCassetteParams(
      state.cassetteEnabled,
      state.cassetteAmount,
      state.cassetteTone,
      state.cassetteWow,
      state.cassetteFlutter,
      state.cassetteHiss,
      state.cassetteAge
    );
    this.syncSequenceBuses(state.sequences);

    // Keep live playback phase-locked when morphing adds/removes channels
    if (this.isPlaying) {
      const liveIds = new Set(state.sequences.map((s) => s.id));
      for (const seq of state.sequences) {
        if (seq.isPlaying && !this.sequenceStartBeats.has(seq.id)) {
          this.sequenceStartBeats.set(seq.id, this.globalBeat);
        }
      }
      for (const id of Array.from(this.sequenceStartBeats.keys())) {
        if (!liveIds.has(id)) {
          this.sequenceStartBeats.delete(id);
        }
      }
    }
  }

  public setCassetteParams(
    enabled: boolean,
    amount: number,
    tone: number,
    wow: number,
    flutter: number,
    hiss: number,
    age: number
  ): void {
    this.cassetteEnabled = enabled;
    this.cassetteAmount = amount;
    this.cassetteTone = tone;
    this.cassetteWow = wow;
    this.cassetteFlutter = flutter;
    this.cassetteHiss = hiss;
    this.cassetteAge = age;
    if (this.ctx) {
      this.cassetteTape.setParams(
        enabled,
        amount,
        tone,
        wow,
        flutter,
        hiss,
        age,
        this.ctx.currentTime
      );
    }
  }

  private getOrCreateSequenceBus(seq: Sequence): SequenceBus {
    const existing = this.sequenceBuses.get(seq.id);
    if (existing) return existing;

    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const input = ctx.createGain();
    input.gain.value = Math.max(0, Math.min(1.2, seq.volume));

    const chorus = createAnalogChorus(ctx);
    chorus.setAmount(seq.chorus, now);

    const stutter = createStutterGate(ctx, this.bpm, seq.stutterRate);
    stutter.setParams(seq.stutterDepth, seq.stutterRate, this.bpm, now);

    const drift = createOrganicDrift(ctx, this.busCounter++);
    drift.setParams(seq.toneDrift, seq.panDrift, now);

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, seq.pan));
    drift.connectPanMod(panner);

    const dryTap = ctx.createGain();
    dryTap.gain.value = 1;

    const revTap = ctx.createGain();
    revTap.gain.value = Math.max(0, Math.min(1, seq.reverbSend));

    const delTap = ctx.createGain();
    delTap.gain.value = Math.max(0, Math.min(1, seq.delaySend));

    // Pure linear 32-bit float channel bus (no per-channel compressor to prevent bass IMD/buzz)
    input.connect(chorus.input);
    chorus.output.connect(stutter.input);
    stutter.output.connect(drift.input);
    drift.output.connect(panner);
    panner.connect(dryTap);
    panner.connect(revTap);
    panner.connect(delTap);

    dryTap.connect(this.dryBus);
    revTap.connect(this.reverbSend);
    delTap.connect(this.delaySend);

    const bus: SequenceBus = {
      input,
      chorus,
      stutter,
      drift,
      panner,
      dryTap,
      revTap,
      delTap,
    };
    this.sequenceBuses.set(seq.id, bus);
    return bus;
  }

  private syncSequenceBuses(sequences: Sequence[]): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const activeIds = new Set(sequences.map((s) => s.id));

    for (const [id, bus] of this.sequenceBuses.entries()) {
      if (!activeIds.has(id)) {
        bus.chorus.destroy();
        bus.stutter.destroy();
        bus.drift.destroy();
        try {
          bus.input.disconnect();
          bus.panner.disconnect();
          bus.dryTap.disconnect();
          bus.revTap.disconnect();
          bus.delTap.disconnect();
        } catch {
          // ignore
        }
        this.sequenceBuses.delete(id);
        this.seqCycleCount.delete(id);
        for (const key of Array.from(this.driftRuntime.keys())) {
          if (key.startsWith(`ch:${id}:`)) {
            this.driftRuntime.delete(key);
          }
        }
      }
    }

    for (const seq of sequences) {
      const bus = this.sequenceBuses.get(seq.id);
      if (!bus) continue;
      this.applyBaseSequenceBus(bus, seq, now);
    }
  }

  private applyBaseSequenceBus(
    bus: SequenceBus,
    seq: Sequence,
    now: number,
    slew = 0.02
  ): void {
    bus.input.gain.setTargetAtTime(Math.max(0, Math.min(1.2, seq.volume)), now, slew);
    bus.chorus.setAmount(seq.chorus, now);
    bus.stutter.setParams(seq.stutterDepth, seq.stutterRate, this.bpm, now);
    bus.drift.setParams(seq.toneDrift, seq.panDrift, now);
    bus.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, seq.pan)), now, slew);
    bus.revTap.gain.setTargetAtTime(Math.max(0, Math.min(1, seq.reverbSend)), now, slew);
    bus.delTap.gain.setTargetAtTime(Math.max(0, Math.min(1, seq.delaySend)), now, slew);
  }

  public setBpm(bpm: number): void {
    const clamped = Math.max(30, Math.min(200, bpm));
    if (this.bpm === clamped) return;
    this.bpm = clamped;

    if (this.ctx) {
      const now = this.ctx.currentTime;
      const beatSec = 60 / clamped;
      this.delayL.delayTime.setTargetAtTime(Math.min(2.8, beatSec * 0.75), now, 0.08);
      this.delayR.delayTime.setTargetAtTime(Math.min(2.8, beatSec * 1.5), now, 0.08);
      for (const seq of this.lastSequences) {
        const bus = this.sequenceBuses.get(seq.id);
        if (bus) {
          bus.stutter.setParams(seq.stutterDepth, seq.stutterRate, clamped, now);
        }
      }
    }
  }

  public setMasterParams(masterVolume: number, reverbMix: number, delayMix: number): void {
    this.masterVolume = masterVolume;
    this.reverbMix = reverbMix;
    this.delayMix = delayMix;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(masterVolume, now, 0.025);
      this.metronomeGain.gain.setTargetAtTime(masterVolume, now, 0.025);
      this.reverbWetGain.gain.setTargetAtTime(reverbMix, now, 0.03);
      this.delayWetGain.gain.setTargetAtTime(delayMix, now, 0.03);
    }
  }

  public setSpaceExtras(
    shimmerMix: number,
    stereoWidth: number,
    reverbFreeze: boolean,
    freezeRelease = 2.0
  ): void {
    this.shimmerMix = Math.max(0, Math.min(1, shimmerMix));
    this.stereoWidth = Math.max(0, Math.min(1.5, stereoWidth));
    this.reverbFreeze = reverbFreeze;
    this.freezeRelease = Math.max(0.4, Math.min(6.0, freezeRelease));
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.shimmer.setMix(this.shimmerMix, now);
      this.shimmerFeedbackGain.gain.setTargetAtTime(this.shimmerMix * 0.18, now, 0.04);
      this.stereoWidthNode.setWidth(this.stereoWidth, now);
      this.freezeTank.setFreeze(this.reverbFreeze, now, this.freezeRelease);
    }
  }

  public setSleepFadeGain(level: number): void {
    const clamped = Math.max(0, Math.min(1, level));
    this.sleepFadeLevel = clamped;
    if (this.ctx) {
      this.sleepFadeGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.08);
    }
  }

  public startAll(getState: () => AppState, sequenceIds: string[]): void {
    const ctx = this.ensureContext();
    this.getStateFn = getState;

    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }

    this.isPlaying = true;
    this.globalBeat = 0;
    this.visualQueue.length = 0;
    this.sequenceStartBeats.clear();
    this.driftRuntime.clear();
    this.seqCycleCount.clear();
    for (const id of sequenceIds) {
      this.sequenceStartBeats.set(id, 0);
    }
    this.nextBeatTime = ctx.currentTime + 0.03;

    this.scheduler();
    this.schedulerTimer = window.setInterval(() => this.scheduler(), this.lookaheadMs);
  }

  public startSequence(id: string, getState: () => AppState): void {
    const ctx = this.ensureContext();
    this.getStateFn = getState;

    if (!this.isPlaying) {
      this.isPlaying = true;
      this.globalBeat = 0;
      this.visualQueue.length = 0;
      this.sequenceStartBeats.clear();
      this.driftRuntime.clear();
      this.seqCycleCount.clear();
      this.sequenceStartBeats.set(id, 0);
      this.nextBeatTime = ctx.currentTime + 0.03;

      this.scheduler();
      this.schedulerTimer = window.setInterval(() => this.scheduler(), this.lookaheadMs);
    } else {
      // Lock entry to the next unscheduled beat so this sequence starts cleanly on beat 1
      this.sequenceStartBeats.set(id, this.globalBeat);
    }
  }

  public stopSequence(id: string): void {
    this.sequenceStartBeats.delete(id);
    this.seqCycleCount.delete(id);
    for (const key of Array.from(this.driftRuntime.keys())) {
      if (key.startsWith(`ch:${id}:`)) {
        this.driftRuntime.delete(key);
      }
    }
    if (this.ctx) {
      const bus = this.sequenceBuses.get(id);
      const baseSeq = this.lastSequences.find((s) => s.id === id);
      if (bus && baseSeq) {
        this.applyBaseSequenceBus(bus, baseSeq, this.ctx.currentTime, 0.04);
      }
    }
    if (this.sequenceStartBeats.size === 0) {
      this.stop();
    }
  }

  public stop(): void {
    this.isPlaying = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.sequenceStartBeats.clear();
    this.driftRuntime.clear();
    this.seqCycleCount.clear();
    this.visualQueue.length = 0;
    this.globalBeat = 0;

    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(this.masterVolume, now, 0.04);
      this.metronomeGain.gain.setTargetAtTime(this.masterVolume, now, 0.04);
      this.reverbWetGain.gain.setTargetAtTime(this.reverbMix, now, 0.04);
      this.delayWetGain.gain.setTargetAtTime(this.delayMix, now, 0.04);
      this.shimmer.setMix(this.shimmerMix, now);
      this.shimmerFeedbackGain.gain.setTargetAtTime(this.shimmerMix * 0.28, now, 0.04);
      this.stereoWidthNode.setWidth(this.stereoWidth, now);
      // Note: intentionally keep reverbFreeze untouched on stop() so sustained chords float on
      this.cassetteTape.setParams(
        this.cassetteEnabled,
        this.cassetteAmount,
        this.cassetteTone,
        this.cassetteWow,
        this.cassetteFlutter,
        this.cassetteHiss,
        this.cassetteAge,
        now
      );
      for (const seq of this.lastSequences) {
        const bus = this.sequenceBuses.get(seq.id);
        if (bus) {
          this.applyBaseSequenceBus(bus, seq, now, 0.04);
        }
      }
    }
  }

  private scheduler(): void {
    if (!this.ctx || !this.isPlaying || !this.getStateFn) return;
    const state = this.getStateFn();

    while (this.nextBeatTime < this.ctx.currentTime + this.scheduleAheadSec) {
      this.scheduleBeat(this.globalBeat, this.nextBeatTime, state);
      const beatSec = 60 / this.bpm;
      this.nextBeatTime += beatSec;
      this.globalBeat += 1;
    }
  }

  private pickNextContinuousValue(
    min: number,
    max: number,
    prev: number | undefined
  ): number {
    const span = max - min;
    if (span <= 0.002) return (min + max) * 0.5;
    for (let attempt = 0; attempt < 4; attempt++) {
      const next = min + Math.random() * span;
      if (prev === undefined || span < 0.05 || Math.abs(next - prev) > span * 0.14) {
        return next;
      }
    }
    return min + Math.random() * span;
  }

  private stepGlobalDrift(
    patch: DriftPatch & { target: { scope: 'global'; param: GlobalDriftParam } },
    baseVal: number,
    time: number,
    beatSec: number
  ): number {
    const key = driftTargetKey(patch.target);
    const { min, max } = computeSpreadBounds(patch.target, baseVal, patch.spread);
    const anchorKey = `${baseVal.toFixed(3)}:${patch.spread.toFixed(2)}`;
    let entry = this.driftRuntime.get(key);
    if (!entry || entry.anchorKey !== anchorKey) {
      entry = { count: 0, anchorKey, value: baseVal };
      this.driftRuntime.set(key, entry);
    }

    entry.count += 1;
    if (entry.count === 1 || entry.count % patch.every === 0) {
      entry.value = this.pickNextContinuousValue(min, max, entry.value);
    }
    const val = Math.max(min, Math.min(max, entry.value ?? baseVal));
    const slew = patch.mode === 'glide' ? Math.max(0.08, beatSec * 0.65) : 0.025;

    if (patch.target.param === 'reverbMix') {
      this.reverbWetGain.gain.setTargetAtTime(val, time, slew);
    } else if (patch.target.param === 'delayMix') {
      this.delayWetGain.gain.setTargetAtTime(val, time, slew);
    } else if (patch.target.param === 'shimmerMix') {
      this.shimmer.setMix(val, time);
      this.shimmerFeedbackGain.gain.setTargetAtTime(val * 0.18, time, slew);
    } else if (patch.target.param === 'stereoWidth') {
      this.stereoWidthNode.setWidth(val, time);
    }

    return val;
  }

  private scheduleBeat(beatIndex: number, time: number, state: AppState): void {
    if (!this.ctx) return;

    // 1. Optional dry crystal metronome click (accented every 4 beats)
    if (this.metronomeEnabled) {
      this.triggerMetronome(beatIndex % 4 === 0, time);
    }

    // 2. Global Drift modulation (Space Reverb/Delay & Cassette Tape params)
    const beatSec = 60 / this.bpm;
    const driftValues: Record<string, number> = {};
    const cassetteOverrides: Partial<Record<GlobalDriftParam, number>> = {};

    if (state.driftEnabled) {
      for (const patch of state.driftPatches) {
        if (!patch.enabled || patch.target.scope !== 'global') continue;
        const gTarget = patch.target;
        const baseVal = state[gTarget.param];
        const modulated = this.stepGlobalDrift(
          patch as DriftPatch & { target: { scope: 'global'; param: GlobalDriftParam } },
          baseVal,
          time,
          beatSec
        );
        driftValues[driftTargetKey(gTarget)] = modulated;
        if (gTarget.param.startsWith('cassette')) {
          cassetteOverrides[gTarget.param] = modulated;
        }
      }

      if (Object.keys(cassetteOverrides).length > 0 && state.cassetteEnabled) {
        this.cassetteTape.setParams(
          state.cassetteEnabled,
          cassetteOverrides.cassetteAmount ?? state.cassetteAmount,
          cassetteOverrides.cassetteTone ?? state.cassetteTone,
          cassetteOverrides.cassetteWow ?? state.cassetteWow,
          cassetteOverrides.cassetteFlutter ?? state.cassetteFlutter,
          cassetteOverrides.cassetteHiss ?? state.cassetteHiss,
          cassetteOverrides.cassetteAge ?? state.cassetteAge,
          time
        );
      }
    }

    // 3. Audible playing sequences (respect solo among playing sequences & mute)
    const anySolo = state.sequences.some((s) => s.isPlaying && s.solo);
    const sequenceBeats: Record<string, SequenceBeatInfo> = {};

    for (const seq of state.sequences) {
      if (!seq.isPlaying) continue;
      const startBeat = this.sequenceStartBeats.get(seq.id);
      if (startBeat === undefined || beatIndex < startBeat) continue;

      const stepIdx = (beatIndex - startBeat) % seq.length;

      // Auto-Evolve pattern at cycle wrap if enabled
      if (beatIndex > startBeat && stepIdx === 0) {
        if (seq.evolveEvery > 0) {
          const completed = (this.seqCycleCount.get(seq.id) ?? 0) + 1;
          this.seqCycleCount.set(seq.id, completed);
          if (completed % seq.evolveEvery === 0) {
            this.onCycleEvolve?.(seq.id);
          }
        } else {
          this.seqCycleCount.delete(seq.id);
        }
      }

      const activeSeq = this.getStateFn?.().sequences.find((s) => s.id === seq.id) ?? seq;
      const channelPatches = state.driftEnabled
        ? state.driftPatches.filter(
            (p) =>
              p.enabled &&
              p.target.scope === 'channel' &&
              p.target.seqId === activeSeq.id
          )
        : [];

      const findChannelPatch = (param: ChannelDriftParam): DriftPatch | undefined =>
        channelPatches.find((p) => p.target.scope === 'channel' && p.target.param === param);

      const isAudible = anySolo ? activeSeq.solo && !activeSeq.muted : !activeSeq.muted;
      const stepActive = Boolean(activeSeq.steps[stepIdx]) && isAudible;

      // Probability Drift (if attached) modulates triggerProb before rolling
      let effectiveProb = Math.max(0, Math.min(1, activeSeq.triggerProb ?? 1));
      const probPatch = findChannelPatch('triggerProb');
      if (probPatch && stepActive) {
        const key = driftTargetKey(probPatch.target);
        const { min, max } = computeSpreadBounds(probPatch.target, effectiveProb, probPatch.spread);
        const anchorKey = `${effectiveProb.toFixed(3)}:${probPatch.spread.toFixed(2)}`;
        let entry = this.driftRuntime.get(key);
        if (!entry || entry.anchorKey !== anchorKey) {
          entry = { count: 0, anchorKey, value: effectiveProb };
          this.driftRuntime.set(key, entry);
        }
        entry.count += 1;
        if (entry.count === 1 || entry.count % probPatch.every === 0) {
          entry.value = this.pickNextContinuousValue(min, max, entry.value);
        }
        effectiveProb = Math.max(min, Math.min(max, entry.value ?? effectiveProb));
        driftValues[key] = effectiveProb;
      } else if (probPatch) {
        const cached = this.driftRuntime.get(driftTargetKey(probPatch.target))?.value;
        if (cached !== undefined) driftValues[driftTargetKey(probPatch.target)] = cached;
      }

      const passedProb = !stepActive
        ? false
        : effectiveProb >= 0.995
          ? true
          : Math.random() <= effectiveProb;
      const triggered = stepActive && passedProb;
      const skippedByProb = stepActive && !passedProb;

      let activePitch: string | undefined;
      const pitchPatch = findChannelPatch('pitch');

      if (triggered) {
        const effectiveSeq: Sequence = { ...activeSeq };

        // Apply non-destructive Pitch Drift (scale-quantized)
        if (pitchPatch && effectiveSeq.source.kind !== 'empty') {
          const key = driftTargetKey(pitchPatch.target);
          const anchorKey = `${effectiveSeq.note}:${effectiveSeq.pitchSemitones}:${state.scaleId}:${pitchPatch.spread.toFixed(2)}`;
          let entry = this.driftRuntime.get(key);
          if (!entry || entry.anchorKey !== anchorKey) {
            const safeStartNote =
              effectiveSeq.source.kind === 'synth'
                ? snapNoteToScale(effectiveSeq.note, state.scaleId)
                : effectiveSeq.note;
            entry = {
              count: 0,
              anchorKey,
              note: safeStartNote,
              semitones: effectiveSeq.pitchSemitones,
            };
            this.driftRuntime.set(key, entry);
          }

          entry.count += 1;
          if (entry.count % pitchPatch.every === 0) {
            if (effectiveSeq.source.kind === 'synth') {
              entry.note = pickRandomScaleNoteBySpread(
                state.scaleId,
                effectiveSeq.note,
                entry.note ?? null,
                pitchPatch.spread
              );
            } else {
              entry.semitones = pickRandomScaleSemitoneBySpread(
                state.scaleId,
                effectiveSeq.pitchSemitones,
                entry.semitones ?? null,
                pitchPatch.spread
              );
            }
          }

          if (effectiveSeq.source.kind === 'synth') {
            if (!entry.note || !isNoteInScale(entry.note, state.scaleId)) {
              entry.note = snapNoteToScale(effectiveSeq.note, state.scaleId);
            }
            effectiveSeq.note = entry.note;
          } else {
            effectiveSeq.pitchSemitones = entry.semitones ?? effectiveSeq.pitchSemitones;
          }

          activePitch =
            effectiveSeq.source.kind === 'synth'
              ? effectiveSeq.note
              : effectiveSeq.pitchSemitones === 0
                ? '0 st'
                : effectiveSeq.pitchSemitones > 0
                  ? `+${effectiveSeq.pitchSemitones} st`
                  : `${effectiveSeq.pitchSemitones} st`;
        }

        // Apply non-destructive modulation to all other attached channel parameters
        const busUpdates: Partial<Record<ChannelDriftParam, number>> = {};
        let maxBusSlew = 0.025;

        for (const patch of channelPatches) {
          if (patch.target.scope !== 'channel') continue;
          const param = patch.target.param;
          if (param === 'pitch' || param === 'triggerProb') continue;

          const baseVal = activeSeq[param];
          const key = driftTargetKey(patch.target);
          const { min, max } = computeSpreadBounds(patch.target, baseVal, patch.spread);
          const anchorKey = `${baseVal.toFixed(3)}:${patch.spread.toFixed(2)}`;
          let entry = this.driftRuntime.get(key);
          if (!entry || entry.anchorKey !== anchorKey) {
            entry = { count: 0, anchorKey, value: baseVal };
            this.driftRuntime.set(key, entry);
          }

          entry.count += 1;
          if (entry.count === 1 || entry.count % patch.every === 0) {
            entry.value = this.pickNextContinuousValue(min, max, entry.value);
          }
          const val = Math.max(min, Math.min(max, entry.value ?? baseVal));
          driftValues[key] = val;

          if (param === 'decay' || param === 'brightness') {
            effectiveSeq[param] = val;
          } else {
            busUpdates[param] = val;
            if (patch.mode === 'glide') {
              maxBusSlew = Math.max(maxBusSlew, beatSec * 0.65);
            }
          }
        }

        if (effectiveSeq.source.kind !== 'empty' && Object.keys(busUpdates).length > 0) {
          const bus = this.getOrCreateSequenceBus(effectiveSeq);
          const vol = busUpdates.volume ?? effectiveSeq.volume;
          const chorus = busUpdates.chorus ?? effectiveSeq.chorus;
          const stutterDepth = busUpdates.stutterDepth ?? effectiveSeq.stutterDepth;
          const pan = busUpdates.pan ?? effectiveSeq.pan;
          const revSend = busUpdates.reverbSend ?? effectiveSeq.reverbSend;
          const delSend = busUpdates.delaySend ?? effectiveSeq.delaySend;
          const tDrift = busUpdates.toneDrift ?? effectiveSeq.toneDrift;
          const pDrift = busUpdates.panDrift ?? effectiveSeq.panDrift;

          bus.input.gain.setTargetAtTime(Math.max(0, Math.min(1.2, vol)), time, maxBusSlew);
          bus.chorus.setAmount(chorus, time);
          bus.stutter.setParams(stutterDepth, effectiveSeq.stutterRate, this.bpm, time);
          bus.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), time, maxBusSlew);
          bus.revTap.gain.setTargetAtTime(Math.max(0, Math.min(1, revSend)), time, maxBusSlew);
          bus.delTap.gain.setTargetAtTime(Math.max(0, Math.min(1, delSend)), time, maxBusSlew);
          bus.drift.setParams(tDrift, pDrift, time);
        }

        this.playSequenceSound(effectiveSeq, time, beatSec);
      } else {
        if (pitchPatch) {
          const entry = this.driftRuntime.get(driftTargetKey(pitchPatch.target));
          if (entry) {
            activePitch =
              activeSeq.source.kind === 'synth'
                ? entry.note
                : (entry.semitones ?? 0) === 0
                  ? '0 st'
                  : (entry.semitones ?? 0) > 0
                    ? `+${entry.semitones} st`
                    : `${entry.semitones} st`;
          }
        }
        for (const patch of channelPatches) {
          if (patch.target.scope !== 'channel' || patch.target.param === 'pitch') continue;
          const k = driftTargetKey(patch.target);
          const cached = this.driftRuntime.get(k)?.value;
          if (cached !== undefined) driftValues[k] = cached;
        }
      }

      sequenceBeats[activeSeq.id] = {
        stepIndex: stepIdx,
        triggered,
        skippedByProb,
        activePitch,
      };
    }

    this.visualQueue.push({
      globalBeat: beatIndex,
      time,
      sequenceBeats,
      driftValues,
    });
  }

  private triggerMetronome(isAccent: boolean, time: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isAccent ? 1320 : 880, time);

    const env = this.ctx.createGain();
    const peak = isAccent ? 0.16 : 0.085;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.036);

    osc.connect(env);
    // Bypass reverb/delay AND recording tap so metronome remains crisp & excluded from WAV export
    env.connect(this.metronomeGain);

    osc.start(time);
    osc.stop(time + 0.045);
    osc.onended = () => {
      env.disconnect();
    };
  }

  private playSequenceSound(seq: Sequence, time: number, beatDurationSec: number): void {
    if (!this.ctx) return;
    if (seq.source.kind === 'empty') return;

    const bus = this.getOrCreateSequenceBus(seq);
    if (seq.source.kind === 'synth') {
      triggerSynthVoice(this.ctx, seq, seq.source.voice, time, beatDurationSec, bus.input, seq.id);
    } else if (seq.source.kind === 'sample') {
      const loaded = getSample(seq.source.sampleId);
      if (loaded) {
        triggerCustomSample(this.ctx, seq, loaded.buffer, time, bus.input);
      }
    }
  }

  /**
   * Immediately preview a sequence's sound at current AudioContext time.
   */
  public auditionSequence(seq: Sequence): void {
    const ctx = this.ensureContext();
    const beatSec = 60 / this.bpm;
    this.playSequenceSound(seq, ctx.currentTime + 0.01, beatSec);
  }

  /**
   * Immediately audition a sequence pitched to a specific MIDI note name & velocity.
   */
  public auditionSequenceAtNote(seq: Sequence, noteName: string, velocity = 0.85): void {
    if (seq.source.kind === 'empty') return;
    const ctx = this.ensureContext();
    const beatSec = 60 / this.bpm;
    const velScale = 0.45 + Math.max(0, Math.min(1, velocity)) * 0.55;
    const clone: Sequence = {
      ...seq,
      note: noteName,
      volume: Math.max(0.05, Math.min(1, seq.volume * velScale)),
    };
    this.playSequenceSound(clone, ctx.currentTime + 0.008, beatSec);
  }

  public async startRecording(): Promise<void> {
    const ctx = this.ensureContext();
    await this.recorder.start(ctx, this.postCeiling);
  }

  public stopRecording(sceneLabel?: string): RecordedSession | null {
    return this.recorder.stop(sceneLabel);
  }

  public isRecording(): boolean {
    return this.recorder.isRecording();
  }

  public getRecordingElapsedSec(): number {
    return this.recorder.getElapsedSec();
  }

  /**
   * Live time-domain waveform bytes (0..255 centered at 128) for the Orrery acoustic halo.
   */
  public getWaveformData(): Uint8Array | null {
    if (!this.analyser || !this.timeData) return null;
    this.analyser.getByteTimeDomainData(this.timeData);
    return this.timeData;
  }

  /**
   * Normalized 0..1 audio energy reading from the master analyser for subtle ambient glow.
   */
  public getAudioEnergy(): number {
    if (!this.analyser || !this.freqData) return 0;
    this.analyser.getByteFrequencyData(this.freqData);
    let sum = 0;
    const count = Math.min(32, this.freqData.length);
    for (let i = 0; i < count; i++) {
      sum += this.freqData[i];
    }
    return sum / (count * 255);
  }
}
