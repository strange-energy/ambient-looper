import { hasSample } from '../audio/samples';
import { SYNTH_CATALOG } from '../audio/synths';
import { evolvePattern, generateEuclideanSteps, rotateSteps } from '../music/euclidean';
import {
  PALETTE_COLORS,
  pickNextHarmoniousNote,
  snapNoteToScale,
} from '../music/scales';
import {
  BEAT_LENGTHS,
  DRIFT_RATES,
  EVOLVE_RATES,
  MAX_EXTERNAL_SAMPLES,
  ORGANIC_SOUND_IDS,
  STUTTER_RATES,
  type AppState,
  type BeatLength,
  type ChannelDriftParam,
  type DriftMode,
  type DriftPatch,
  type DriftRate,
  type DriftTarget,
  type EvolveRate,
  type GlobalDriftParam,
  type OrganicSoundId,
  type OrganicState,
  type ScaleId,
  type SceneSnapshot,
  type Sequence,
  type SoundSlot,
  type SoundSource,
  type StutterRate,
  type UserScene,
} from '../types';
import {
  CHANNEL_DRIFT_META,
  driftTargetKey,
  getDriftParamMeta,
  GLOBAL_DRIFT_META,
} from './driftMeta';
import { captureSnapshot } from './morph';
import { PRESETS } from './presets';

const STORAGE_KEY = 'aether_ambient_looper_v1';
const USER_SCENES_KEY = 'aether_user_scenes_v1';

type Listener = (state: AppState) => void;

export function createDefaultSoundBank(): SoundSlot[] {
  return SYNTH_CATALOG.map((item, index) => ({
    index,
    defaultVoice: item.id,
    kind: 'synth',
    voice: item.id,
  }));
}

function cloneSequences(seqs: Sequence[]): Sequence[] {
  return seqs.map((s) => ({
    ...s,
    steps: [...s.steps],
    source: { ...s.source },
    isPlaying: false,
  }));
}

function sanitizeSoundBank(rawBank: unknown): SoundSlot[] {
  const defaults = createDefaultSoundBank();
  if (!Array.isArray(rawBank) || rawBank.length !== defaults.length) {
    return defaults;
  }

  let nonSynthCount = 0;
  return defaults.map((def, index) => {
    const item = rawBank[index] as Partial<SoundSlot> | undefined;
    if (!item || item.kind === 'synth') {
      return def;
    }
    if (nonSynthCount >= MAX_EXTERNAL_SAMPLES) {
      return def;
    }
    if (item.kind === 'empty') {
      nonSynthCount++;
      return { index, defaultVoice: def.defaultVoice, kind: 'empty' };
    }
    if (item.kind === 'sample') {
      nonSynthCount++;
      if (item.sampleId && hasSample(item.sampleId)) {
        return {
          index,
          defaultVoice: def.defaultVoice,
          kind: 'sample',
          sampleId: item.sampleId,
          sampleName: item.sampleName || 'Custom Sample',
        };
      }
      // Sample buffer not persisted across reload: keep slot empty so user can drop a new file
      return { index, defaultVoice: def.defaultVoice, kind: 'empty' };
    }
    return def;
  });
}

function cloneDriftPatches(patches: DriftPatch[]): DriftPatch[] {
  return patches.map((p) => ({
    ...p,
    target: { ...p.target },
  }));
}

function sanitizeDriftPatches(
  rawPatches: unknown,
  sequences: Sequence[]
): DriftPatch[] {
  if (!Array.isArray(rawPatches)) return [];
  const seqIds = new Set(sequences.map((s) => s.id));
  const seenKeys = new Set<string>();
  const out: DriftPatch[] = [];

  for (let i = 0; i < rawPatches.length; i++) {
    const raw = rawPatches[i] as Partial<DriftPatch> | undefined;
    if (!raw || !raw.target || typeof raw.target !== 'object') continue;

    let target: DriftTarget | null = null;
    if (
      raw.target.scope === 'channel' &&
      typeof raw.target.seqId === 'string' &&
      seqIds.has(raw.target.seqId) &&
      typeof raw.target.param === 'string' &&
      raw.target.param in CHANNEL_DRIFT_META
    ) {
      target = {
        scope: 'channel',
        seqId: raw.target.seqId,
        param: raw.target.param as ChannelDriftParam,
      };
    } else if (
      raw.target.scope === 'global' &&
      typeof raw.target.param === 'string' &&
      raw.target.param in GLOBAL_DRIFT_META
    ) {
      target = {
        scope: 'global',
        param: raw.target.param as GlobalDriftParam,
      };
    }
    if (!target) continue;

    const key = driftTargetKey(target);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const meta = getDriftParamMeta(target);
    const every: DriftRate = DRIFT_RATES.includes(raw.every as DriftRate)
      ? (raw.every as DriftRate)
      : 2;
    const mode: DriftMode =
      meta.supportsGlide && raw.mode === 'glide'
        ? 'glide'
        : meta.supportsGlide && raw.mode === 'step'
          ? 'step'
          : meta.defaultMode;
    const spread =
      typeof raw.spread === 'number'
        ? Math.max(0.05, Math.min(1, raw.spread))
        : meta.defaultSpread;

    out.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : `dp-${Date.now()}-${i}`,
      enabled: raw.enabled !== false,
      target,
      every,
      mode,
      spread,
    });
  }

  return out;
}

function createDefaultOrganicState(): OrganicState {
  return {
    enabled: false,
    master: 0.75,
    reverbSend: 0.35,
    levels: {
      birds: 0,
      rain: 0,
      brook: 0,
      wind: 0,
      waves: 0,
      crickets: 0,
    },
  };
}

function sanitizeOrganicState(raw: unknown): OrganicState {
  const def = createDefaultOrganicState();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Partial<OrganicState>;
  const levels = { ...def.levels };
  if (obj.levels && typeof obj.levels === 'object') {
    for (const id of ORGANIC_SOUND_IDS) {
      const val = (obj.levels as Record<string, unknown>)[id];
      if (typeof val === 'number' && Number.isFinite(val)) {
        levels[id] = Math.max(0, Math.min(1, val));
      }
    }
  }
  return {
    // Always start paused on fresh load for browser autoplay safety
    enabled: false,
    master:
      typeof obj.master === 'number' && Number.isFinite(obj.master)
        ? Math.max(0, Math.min(1, obj.master))
        : def.master,
    reverbSend:
      typeof obj.reverbSend === 'number' && Number.isFinite(obj.reverbSend)
        ? Math.max(0, Math.min(1, obj.reverbSend))
        : def.reverbSend,
    levels,
  };
}

function createInitialState(): AppState {
  const fallback = PRESETS[0];
  const defaultBank = createDefaultSoundBank();
  const baseState: AppState = {
    bpm: fallback.bpm,
    metronomeEnabled: false,
    isPlaying: false,
    scaleId: fallback.scaleId,
    masterVolume: 0.85,
    reverbMix: fallback.reverbMix,
    delayMix: fallback.delayMix,
    shimmerMix: 0,
    stereoWidth: 1,
    reverbFreeze: false,
    freezeRelease: 2.0,
    activeSceneLabel: fallback.label,
    cassetteEnabled: false,
    cassetteAmount: 0.52,
    cassetteTone: 0.56,
    cassetteWow: 0.42,
    cassetteFlutter: 0.34,
    cassetteHiss: 0.28,
    cassetteAge: 0.24,
    driftEnabled: fallback.driftEnabled ?? true,
    driftPatches: cloneDriftPatches(fallback.driftPatches ?? []),
    organic: createDefaultOrganicState(),
    showOrbit: true,
    soundBank: defaultBank,
    sequences: cloneSequences(fallback.sequences),
  };

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return baseState;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (!Array.isArray(parsed.sequences) || parsed.sequences.length === 0) {
      return baseState;
    }

    const soundBank = sanitizeSoundBank(parsed.soundBank);

    const sanitizedSequences: Sequence[] = parsed.sequences.map((s, idx) => {
      const len: BeatLength = BEAT_LENGTHS.includes(s.length) ? s.length : 4;
      const steps = new Array<boolean>(len).fill(false);
      if (Array.isArray(s.steps)) {
        for (let i = 0; i < Math.min(len, s.steps.length); i++) {
          steps[i] = Boolean(s.steps[i]);
        }
      } else {
        steps[0] = true;
      }

      let source: SoundSource = { kind: 'synth', voice: 'glass' };
      if (s.source?.kind === 'synth') {
        const srcVoice = s.source.voice;
        const slot = soundBank.find(
          (sl) => sl.kind === 'synth' && sl.voice === srcVoice
        );
        if (slot) {
          source = { kind: 'synth', voice: srcVoice };
        } else {
          const clearedSlot = soundBank.find(
            (sl) => sl.defaultVoice === srcVoice
          );
          source = clearedSlot
            ? { kind: 'empty', slotIndex: clearedSlot.index }
            : { kind: 'synth', voice: 'glass' };
        }
      } else if (s.source?.kind === 'sample') {
        if (hasSample(s.source.sampleId)) {
          source = { ...s.source };
        } else {
          const emptySlot = soundBank.find((sl) => sl.kind === 'empty');
          source = emptySlot
            ? { kind: 'empty', slotIndex: emptySlot.index }
            : { kind: 'synth', voice: 'glass' };
        }
      } else if (s.source?.kind === 'empty') {
        const slot = soundBank[s.source.slotIndex];
        source =
          slot && slot.kind === 'empty'
            ? { kind: 'empty', slotIndex: slot.index }
            : { kind: 'synth', voice: 'glass' };
      }

      const anchorNote = s.note || 'C4';

      return {
        id: s.id || `seq-${Date.now()}-${idx}`,
        name: s.name || `Sequence ${idx + 1}`,
        color: s.color || PALETTE_COLORS[idx % PALETTE_COLORS.length],
        length: len,
        steps,
        source,
        note: anchorNote,
        pitchSemitones: typeof s.pitchSemitones === 'number' ? s.pitchSemitones : 0,
        volume: typeof s.volume === 'number' ? s.volume : 0.78,
        decay: typeof s.decay === 'number' ? s.decay : 0.68,
        brightness: typeof s.brightness === 'number' ? s.brightness : 0.58,
        pan: typeof s.pan === 'number' ? s.pan : 0,
        reverbSend: typeof s.reverbSend === 'number' ? s.reverbSend : 0.65,
        delaySend: typeof s.delaySend === 'number' ? s.delaySend : 0.25,
        chorus: typeof s.chorus === 'number' ? Math.max(0, Math.min(1, s.chorus)) : 0,
        stutterDepth:
          typeof s.stutterDepth === 'number' ? Math.max(0, Math.min(1, s.stutterDepth)) : 0,
        stutterRate: STUTTER_RATES.includes(s.stutterRate as StutterRate)
          ? s.stutterRate
          : '1/8',
        triggerProb:
          typeof s.triggerProb === 'number' ? Math.max(0, Math.min(1, s.triggerProb)) : 1,
        toneDrift: typeof s.toneDrift === 'number' ? Math.max(0, Math.min(1, s.toneDrift)) : 0,
        panDrift: typeof s.panDrift === 'number' ? Math.max(0, Math.min(1, s.panDrift)) : 0,
        evolveEvery: EVOLVE_RATES.includes(s.evolveEvery as EvolveRate)
          ? (s.evolveEvery as EvolveRate)
          : 0,
        muted: Boolean(s.muted),
        solo: Boolean(s.solo),
        isPlaying: false,
      };
    });

    // Migrate legacy per-sequence pitchRandEvery into global DriftPatches if saved before refactor
    let driftPatches: DriftPatch[];
    if (Array.isArray(parsed.driftPatches)) {
      driftPatches = sanitizeDriftPatches(parsed.driftPatches, sanitizedSequences);
    } else {
      driftPatches = [];
      parsed.sequences.forEach((legacySeq, idx) => {
        const legacyRate = (legacySeq as unknown as Record<string, unknown>).pitchRandEvery;
        const targetSeq = sanitizedSequences[idx];
        if (
          targetSeq &&
          typeof legacyRate === 'number' &&
          DRIFT_RATES.includes(legacyRate as DriftRate)
        ) {
          driftPatches.push({
            id: `dp-migrated-${idx}`,
            enabled: true,
            target: { scope: 'channel', seqId: targetSeq.id, param: 'pitch' },
            every: legacyRate as DriftRate,
            mode: 'step',
            spread: 0.42,
          });
        }
      });
    }

    return {
      ...baseState,
      bpm: typeof parsed.bpm === 'number' ? Math.max(30, Math.min(200, parsed.bpm)) : baseState.bpm,
      metronomeEnabled: Boolean(parsed.metronomeEnabled),
      isPlaying: false,
      scaleId: parsed.scaleId ?? baseState.scaleId,
      masterVolume:
        typeof parsed.masterVolume === 'number' ? parsed.masterVolume : baseState.masterVolume,
      reverbMix: typeof parsed.reverbMix === 'number' ? parsed.reverbMix : baseState.reverbMix,
      delayMix: typeof parsed.delayMix === 'number' ? parsed.delayMix : baseState.delayMix,
      shimmerMix:
        typeof parsed.shimmerMix === 'number' && Number.isFinite(parsed.shimmerMix)
          ? Math.max(0, Math.min(1, parsed.shimmerMix))
          : 0,
      stereoWidth:
        typeof parsed.stereoWidth === 'number' && Number.isFinite(parsed.stereoWidth)
          ? Math.max(0, Math.min(1.5, parsed.stereoWidth))
          : 1,
      reverbFreeze: false,
      freezeRelease:
        typeof parsed.freezeRelease === 'number' && Number.isFinite(parsed.freezeRelease)
          ? Math.max(0.4, Math.min(6.0, parsed.freezeRelease))
          : 2.0,
      activeSceneLabel:
        typeof parsed.activeSceneLabel === 'string' && parsed.activeSceneLabel.trim()
          ? parsed.activeSceneLabel.trim()
          : baseState.activeSceneLabel,
      cassetteEnabled: Boolean(parsed.cassetteEnabled),
      cassetteAmount:
        typeof parsed.cassetteAmount === 'number' ? parsed.cassetteAmount : baseState.cassetteAmount,
      cassetteTone:
        typeof parsed.cassetteTone === 'number' ? parsed.cassetteTone : baseState.cassetteTone,
      cassetteWow:
        typeof parsed.cassetteWow === 'number' ? parsed.cassetteWow : baseState.cassetteWow,
      cassetteFlutter:
        typeof parsed.cassetteFlutter === 'number'
          ? parsed.cassetteFlutter
          : baseState.cassetteFlutter,
      cassetteHiss:
        typeof parsed.cassetteHiss === 'number' ? parsed.cassetteHiss : baseState.cassetteHiss,
      cassetteAge:
        typeof parsed.cassetteAge === 'number' ? parsed.cassetteAge : baseState.cassetteAge,
      driftEnabled:
        typeof parsed.driftEnabled === 'boolean' ? parsed.driftEnabled : baseState.driftEnabled,
      driftPatches,
      organic: sanitizeOrganicState(parsed.organic),
      showOrbit: typeof parsed.showOrbit === 'boolean' ? parsed.showOrbit : true,
      soundBank,
      sequences: sanitizedSequences,
    };
  } catch {
    return baseState;
  }
}

function sanitizeSequenceForBank(s: Sequence, idx: number, soundBank: SoundSlot[]): Sequence {
  const len: BeatLength = BEAT_LENGTHS.includes(s.length) ? s.length : 4;
  const steps = new Array<boolean>(len).fill(false);
  if (Array.isArray(s.steps)) {
    for (let i = 0; i < Math.min(len, s.steps.length); i++) {
      steps[i] = Boolean(s.steps[i]);
    }
  } else {
    steps[0] = true;
  }

  let source: SoundSource = { kind: 'synth', voice: 'glass' };
  if (s.source?.kind === 'synth') {
    const srcVoice = s.source.voice;
    const slot = soundBank.find((sl) => sl.kind === 'synth' && sl.voice === srcVoice);
    if (slot) {
      source = { kind: 'synth', voice: srcVoice };
    } else {
      const fallbackSlot = soundBank.find((sl) => sl.kind === 'synth');
      source = fallbackSlot && fallbackSlot.kind === 'synth'
        ? { kind: 'synth', voice: fallbackSlot.voice }
        : { kind: 'synth', voice: 'glass' };
    }
  } else if (s.source?.kind === 'sample') {
    if (hasSample(s.source.sampleId)) {
      source = { ...s.source };
    } else {
      source = { kind: 'synth', voice: 'glass' };
    }
  } else if (s.source?.kind === 'empty') {
    const slot = soundBank[s.source.slotIndex];
    source =
      slot && slot.kind === 'empty'
        ? { kind: 'empty', slotIndex: slot.index }
        : { kind: 'synth', voice: 'glass' };
  }

  return {
    id: s.id || `seq-${Date.now()}-${idx}`,
    name: s.name || `Sequence ${idx + 1}`,
    color: s.color || PALETTE_COLORS[idx % PALETTE_COLORS.length],
    length: len,
    steps,
    source,
    note: s.note || 'C4',
    pitchSemitones: typeof s.pitchSemitones === 'number' ? s.pitchSemitones : 0,
    volume: typeof s.volume === 'number' ? Math.max(0, Math.min(1, s.volume)) : 0.78,
    decay: typeof s.decay === 'number' ? Math.max(0.05, Math.min(1, s.decay)) : 0.68,
    brightness: typeof s.brightness === 'number' ? Math.max(0, Math.min(1, s.brightness)) : 0.58,
    pan: typeof s.pan === 'number' ? Math.max(-1, Math.min(1, s.pan)) : 0,
    reverbSend: typeof s.reverbSend === 'number' ? Math.max(0, Math.min(1, s.reverbSend)) : 0.65,
    delaySend: typeof s.delaySend === 'number' ? Math.max(0, Math.min(1, s.delaySend)) : 0.25,
    chorus: typeof s.chorus === 'number' ? Math.max(0, Math.min(1, s.chorus)) : 0,
    stutterDepth:
      typeof s.stutterDepth === 'number' ? Math.max(0, Math.min(1, s.stutterDepth)) : 0,
    stutterRate: STUTTER_RATES.includes(s.stutterRate as StutterRate) ? s.stutterRate : '1/8',
    triggerProb:
      typeof s.triggerProb === 'number' ? Math.max(0, Math.min(1, s.triggerProb)) : 1,
    toneDrift: typeof s.toneDrift === 'number' ? Math.max(0, Math.min(1, s.toneDrift)) : 0,
    panDrift: typeof s.panDrift === 'number' ? Math.max(0, Math.min(1, s.panDrift)) : 0,
    evolveEvery: EVOLVE_RATES.includes(s.evolveEvery as EvolveRate)
      ? (s.evolveEvery as EvolveRate)
      : 0,
    muted: Boolean(s.muted),
    solo: Boolean(s.solo),
    isPlaying: false,
  };
}

function sanitizeSnapshot(raw: unknown, soundBank: SoundSlot[]): SceneSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SceneSnapshot>;
  if (!Array.isArray(obj.sequences) || obj.sequences.length === 0) return null;
  const sequences = obj.sequences.map((s, idx) => sanitizeSequenceForBank(s, idx, soundBank));
  const validScales: ScaleId[] = [
    'c-lydian',
    'd-minor9',
    'f-major-pent',
    'a-aeolian',
    'g-major',
    'chromatic',
  ];
  const scaleId: ScaleId =
    typeof obj.scaleId === 'string' && validScales.includes(obj.scaleId as ScaleId)
      ? (obj.scaleId as ScaleId)
      : 'c-lydian';

  return {
    bpm:
      typeof obj.bpm === 'number' && Number.isFinite(obj.bpm)
        ? Math.round(Math.max(30, Math.min(200, obj.bpm)))
        : 74,
    scaleId,
    reverbMix:
      typeof obj.reverbMix === 'number' && Number.isFinite(obj.reverbMix)
        ? Math.max(0, Math.min(1, obj.reverbMix))
        : 0.5,
    delayMix:
      typeof obj.delayMix === 'number' && Number.isFinite(obj.delayMix)
        ? Math.max(0, Math.min(1, obj.delayMix))
        : 0.28,
    shimmerMix:
      typeof obj.shimmerMix === 'number' && Number.isFinite(obj.shimmerMix)
        ? Math.max(0, Math.min(1, obj.shimmerMix))
        : 0,
    stereoWidth:
      typeof obj.stereoWidth === 'number' && Number.isFinite(obj.stereoWidth)
        ? Math.max(0, Math.min(1.5, obj.stereoWidth))
        : 1,
    cassetteEnabled: Boolean(obj.cassetteEnabled),
    cassetteAmount:
      typeof obj.cassetteAmount === 'number' && Number.isFinite(obj.cassetteAmount)
        ? Math.max(0, Math.min(1, obj.cassetteAmount))
        : 0.52,
    cassetteTone:
      typeof obj.cassetteTone === 'number' && Number.isFinite(obj.cassetteTone)
        ? Math.max(0, Math.min(1, obj.cassetteTone))
        : 0.56,
    cassetteWow:
      typeof obj.cassetteWow === 'number' && Number.isFinite(obj.cassetteWow)
        ? Math.max(0, Math.min(1, obj.cassetteWow))
        : 0.42,
    cassetteFlutter:
      typeof obj.cassetteFlutter === 'number' && Number.isFinite(obj.cassetteFlutter)
        ? Math.max(0, Math.min(1, obj.cassetteFlutter))
        : 0.34,
    cassetteHiss:
      typeof obj.cassetteHiss === 'number' && Number.isFinite(obj.cassetteHiss)
        ? Math.max(0, Math.min(1, obj.cassetteHiss))
        : 0.28,
    cassetteAge:
      typeof obj.cassetteAge === 'number' && Number.isFinite(obj.cassetteAge)
        ? Math.max(0, Math.min(1, obj.cassetteAge))
        : 0.24,
    driftEnabled: typeof obj.driftEnabled === 'boolean' ? obj.driftEnabled : true,
    driftPatches: sanitizeDriftPatches(obj.driftPatches, sequences),
    organic: sanitizeOrganicState(obj.organic),
    sequences,
  };
}

function loadUserScenesFromStorage(): UserScene[] {
  try {
    const raw = window.localStorage.getItem(USER_SCENES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const defaultBank = createDefaultSoundBank();
    const out: UserScene[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<UserScene>;
      if (typeof obj.id !== 'string' || typeof obj.name !== 'string') continue;
      const snap = sanitizeSnapshot(obj.snapshot, defaultBank);
      if (!snap) continue;
      out.push({
        id: obj.id,
        name: obj.name.trim() || 'Untitled Scene',
        createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
        updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
        snapshot: snap,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export class Store {
  private state: AppState;
  private userScenes: UserScene[] = [];
  private listeners = new Set<Listener>();
  private lastOrganicLevels: Partial<Record<OrganicSoundId, number>> = {};

  constructor() {
    this.state = createInitialState();
    this.userScenes = loadUserScenesFromStorage();
    for (const id of ORGANIC_SOUND_IDS) {
      if (this.state.organic.levels[id] > 0.005) {
        this.lastOrganicLevels[id] = this.state.organic.levels[id];
      }
    }
  }

  private persistUserScenes(): void {
    try {
      window.localStorage.setItem(USER_SCENES_KEY, JSON.stringify(this.userScenes));
    } catch {
      // ignore storage quota errors
    }
  }

  public getState(): AppState {
    return this.state;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(persist = true): void {
    if (persist) {
      try {
        const toSave: AppState = {
          ...this.state,
          isPlaying: false,
          reverbFreeze: false,
          sequences: this.state.sequences.map((s) => ({ ...s, isPlaying: false })),
          organic: { ...this.state.organic, enabled: false },
        };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
      } catch {
        // ignore storage quota errors
      }
    }
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  public setBpm(bpm: number): void {
    const clamped = Math.round(Math.max(30, Math.min(200, bpm)));
    if (clamped === this.state.bpm) return;
    this.state = { ...this.state, bpm: clamped };
    this.emit();
  }

  public toggleMetronome(): void {
    this.state = { ...this.state, metronomeEnabled: !this.state.metronomeEnabled };
    this.emit();
  }

  public startAllSequences(): void {
    this.state = {
      ...this.state,
      isPlaying: true,
      sequences: this.state.sequences.map((s) => ({ ...s, isPlaying: true })),
    };
    this.emit(false);
  }

  public stopAllSequences(): void {
    this.state = {
      ...this.state,
      isPlaying: false,
      sequences: this.state.sequences.map((s) => ({ ...s, isPlaying: false })),
    };
    this.emit(false);
  }

  public toggleSequencePlaying(id: string): boolean {
    let nextPlaying = false;
    const nextSequences = this.state.sequences.map((s) => {
      if (s.id !== id) return s;
      nextPlaying = !s.isPlaying;
      return { ...s, isPlaying: nextPlaying };
    });
    this.state = {
      ...this.state,
      isPlaying: nextSequences.some((s) => s.isPlaying),
      sequences: nextSequences,
    };
    this.emit(false);
    return nextPlaying;
  }

  public setScale(scaleId: ScaleId): void {
    this.state = {
      ...this.state,
      scaleId,
      sequences:
        scaleId === 'chromatic'
          ? this.state.sequences
          : this.state.sequences.map((s) =>
              s.source.kind === 'synth' ? { ...s, note: snapNoteToScale(s.note, scaleId) } : s
            ),
    };
    this.emit();
  }

  public setMasterParams(
    patch: Partial<
      Pick<
        AppState,
        | 'masterVolume'
        | 'reverbMix'
        | 'delayMix'
        | 'shimmerMix'
        | 'stereoWidth'
        | 'reverbFreeze'
        | 'freezeRelease'
        | 'cassetteEnabled'
        | 'cassetteAmount'
        | 'cassetteTone'
        | 'cassetteWow'
        | 'cassetteFlutter'
        | 'cassetteHiss'
        | 'cassetteAge'
      >
    >
  ): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  public toggleReverbFreeze(): void {
    this.state = { ...this.state, reverbFreeze: !this.state.reverbFreeze };
    this.emit(false);
  }

  public toggleCassette(): void {
    this.state = { ...this.state, cassetteEnabled: !this.state.cassetteEnabled };
    this.emit();
  }

  public toggleOrbit(): void {
    this.state = { ...this.state, showOrbit: !this.state.showOrbit };
    this.emit();
  }

  public countExternalSlots(): number {
    return this.state.soundBank.filter((s) => s.kind !== 'synth').length;
  }

  public clearSoundSlot(slotIndex: number): { ok: boolean; reason?: string } {
    const slot = this.state.soundBank[slotIndex];
    if (!slot) return { ok: false, reason: 'Invalid sound slot.' };

    if (slot.kind === 'synth' && this.countExternalSlots() >= MAX_EXTERNAL_SAMPLES) {
      return {
        ok: false,
        reason: `Max ${MAX_EXTERNAL_SAMPLES} external sample slots reached. Restore a slot first.`,
      };
    }

    const prevVoice = slot.kind === 'synth' ? slot.voice : null;
    const prevSampleId = slot.kind === 'sample' ? slot.sampleId : null;

    const nextBank = this.state.soundBank.map((s) =>
      s.index === slotIndex
        ? ({ index: slotIndex, defaultVoice: s.defaultVoice, kind: 'empty' } as SoundSlot)
        : s
    );

    const nextSequences = this.state.sequences.map((seq) => {
      if (prevVoice && seq.source.kind === 'synth' && seq.source.voice === prevVoice) {
        return {
          ...seq,
          source: { kind: 'empty', slotIndex } as SoundSource,
          name: 'Empty Slot',
        };
      }
      if (
        prevSampleId &&
        seq.source.kind === 'sample' &&
        seq.source.sampleId === prevSampleId
      ) {
        return {
          ...seq,
          source: { kind: 'empty', slotIndex } as SoundSource,
          name: 'Empty Slot',
        };
      }
      return seq;
    });

    this.state = {
      ...this.state,
      soundBank: nextBank,
      sequences: nextSequences,
    };
    this.emit();
    return { ok: true };
  }

  public restoreSoundSlot(slotIndex: number): void {
    const slot = this.state.soundBank[slotIndex];
    if (!slot || slot.kind === 'synth') return;

    const voiceMeta = SYNTH_CATALOG.find((v) => v.id === slot.defaultVoice);
    const voiceLabel = voiceMeta?.label ?? slot.defaultVoice;
    const prevSampleId = slot.kind === 'sample' ? slot.sampleId : null;

    const nextBank = this.state.soundBank.map((s) =>
      s.index === slotIndex
        ? ({
            index: slotIndex,
            defaultVoice: s.defaultVoice,
            kind: 'synth',
            voice: s.defaultVoice,
          } as SoundSlot)
        : s
    );

    const nextSequences = this.state.sequences.map((seq) => {
      const matchesEmpty = seq.source.kind === 'empty' && seq.source.slotIndex === slotIndex;
      const matchesSample =
        prevSampleId &&
        seq.source.kind === 'sample' &&
        seq.source.sampleId === prevSampleId;
      if (matchesEmpty || matchesSample) {
        return {
          ...seq,
          source: { kind: 'synth', voice: slot.defaultVoice } as SoundSource,
          name: voiceLabel,
        };
      }
      return seq;
    });

    this.state = {
      ...this.state,
      soundBank: nextBank,
      sequences: nextSequences,
    };
    this.emit();
  }

  public loadSampleIntoSlot(
    slotIndex: number,
    sampleId: string,
    sampleName: string,
    assignSeqId?: string
  ): { ok: boolean; reason?: string } {
    const slot = this.state.soundBank[slotIndex];
    if (!slot) return { ok: false, reason: 'Invalid sound slot.' };

    if (slot.kind === 'synth' && this.countExternalSlots() >= MAX_EXTERNAL_SAMPLES) {
      return {
        ok: false,
        reason: `Max ${MAX_EXTERNAL_SAMPLES} external samples reached. Clear or replace an existing external slot.`,
      };
    }

    const prevVoice = slot.kind === 'synth' ? slot.voice : null;
    const prevSampleId = slot.kind === 'sample' ? slot.sampleId : null;

    const nextBank = this.state.soundBank.map((s) =>
      s.index === slotIndex
        ? ({
            index: slotIndex,
            defaultVoice: s.defaultVoice,
            kind: 'sample',
            sampleId,
            sampleName,
          } as SoundSlot)
        : s
    );

    const newSource: SoundSource = { kind: 'sample', sampleId, sampleName };
    const nextSequences = this.state.sequences.map((seq) => {
      const isTargetSeq = assignSeqId && seq.id === assignSeqId;
      const matchesEmpty = seq.source.kind === 'empty' && seq.source.slotIndex === slotIndex;
      const matchesPrevVoice =
        prevVoice && seq.source.kind === 'synth' && seq.source.voice === prevVoice;
      const matchesPrevSample =
        prevSampleId && seq.source.kind === 'sample' && seq.source.sampleId === prevSampleId;

      if (isTargetSeq || matchesEmpty || matchesPrevVoice || matchesPrevSample) {
        return {
          ...seq,
          source: { ...newSource },
          name: sampleName,
          pitchSemitones: isTargetSeq ? 0 : seq.pitchSemitones,
        };
      }
      return seq;
    });

    this.state = {
      ...this.state,
      soundBank: nextBank,
      sequences: nextSequences,
    };
    this.emit();
    return { ok: true };
  }

  public assignCustomSample(
    seqId: string,
    sampleId: string,
    sampleName: string
  ): { ok: boolean; reason?: string } {
    const seq = this.state.sequences.find((s) => s.id === seqId);
    if (!seq) return { ok: false, reason: 'Sequence not found.' };

    // Prefer: 1) slot the sequence already points to if empty/sample, 2) any empty slot,
    // 3) any existing sample slot if at cap, 4) slot matching seq's synth if under cap.
    let targetSlot: SoundSlot | undefined;
    if (seq.source.kind === 'empty') {
      targetSlot = this.state.soundBank[seq.source.slotIndex];
    } else if (seq.source.kind === 'sample') {
      const seqSampleId = seq.source.sampleId;
      targetSlot = this.state.soundBank.find(
        (s) => s.kind === 'sample' && s.sampleId === seqSampleId
      );
    }

    if (!targetSlot) {
      targetSlot = this.state.soundBank.find((s) => s.kind === 'empty');
    }

    if (!targetSlot && this.countExternalSlots() < MAX_EXTERNAL_SAMPLES) {
      if (seq.source.kind === 'synth') {
        const voice = seq.source.voice;
        targetSlot = this.state.soundBank.find(
          (s) => s.kind === 'synth' && s.voice === voice
        );
      }
      if (!targetSlot) {
        targetSlot = this.state.soundBank.find((s) => s.kind === 'synth');
      }
    }

    if (!targetSlot) {
      return {
        ok: false,
        reason: `Max ${MAX_EXTERNAL_SAMPLES} external samples reached. Clear or replace one of the external slots.`,
      };
    }

    return this.loadSampleIntoSlot(targetSlot.index, sampleId, sampleName, seqId);
  }

  public addSequence(): Sequence {
    const count = this.state.sequences.length;
    const synthSlots = this.state.soundBank.filter((s) => s.kind === 'synth');
    const chosenSlot =
      synthSlots.length > 0
        ? synthSlots[count % synthSlots.length]
        : this.state.soundBank.find((s) => s.kind !== 'empty');

    let source: SoundSource = { kind: 'synth', voice: 'glass' };
    let name = 'Crystal Glass';
    let defaultDecay = 0.65;
    let defaultBrightness = 0.65;

    if (chosenSlot?.kind === 'synth') {
      const meta = SYNTH_CATALOG.find((m) => m.id === chosenSlot.voice) ?? SYNTH_CATALOG[0];
      source = { kind: 'synth', voice: meta.id };
      name = meta.label;
      defaultDecay = meta.defaultDecay;
      defaultBrightness = meta.defaultBrightness;
    } else if (chosenSlot?.kind === 'sample') {
      source = {
        kind: 'sample',
        sampleId: chosenSlot.sampleId,
        sampleName: chosenSlot.sampleName,
      };
      name = chosenSlot.sampleName;
    }

    const note = pickNextHarmoniousNote(this.state.scaleId, count);
    const color = PALETTE_COLORS[count % PALETTE_COLORS.length];

    // Default length is 4 beats, with beat 1 (index 0) active
    const newSeq: Sequence = {
      id: `seq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      color,
      length: 4,
      steps: [true, false, false, false],
      source,
      note,
      pitchSemitones: 0,
      volume: 0.76,
      decay: defaultDecay,
      brightness: defaultBrightness,
      pan: 0,
      reverbSend: 0.68,
      delaySend: 0.25,
      chorus: 0,
      stutterDepth: 0,
      stutterRate: '1/8',
      triggerProb: 1,
      toneDrift: 0,
      panDrift: 0,
      evolveEvery: 0,
      muted: false,
      solo: false,
      isPlaying: false,
    };

    this.state = {
      ...this.state,
      sequences: [...this.state.sequences, newSeq],
    };
    this.emit();
    return newSeq;
  }

  public duplicateSequence(id: string): void {
    const index = this.state.sequences.findIndex((s) => s.id === id);
    if (index === -1) return;
    const original = this.state.sequences[index];
    const copy: Sequence = {
      ...original,
      id: `seq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: `${original.name} (copy)`,
      color: PALETTE_COLORS[(this.state.sequences.length + index) % PALETTE_COLORS.length],
      steps: [...original.steps],
      source: { ...original.source },
      solo: false,
      isPlaying: false,
    };

    const next = [...this.state.sequences];
    next.splice(index + 1, 0, copy);
    this.state = { ...this.state, sequences: next };
    this.emit();
  }

  public removeSequence(id: string): void {
    if (this.state.sequences.length <= 1) return;
    const nextSequences = this.state.sequences.filter((s) => s.id !== id);
    const nextPatches = this.state.driftPatches.filter(
      (p) => !(p.target.scope === 'channel' && p.target.seqId === id)
    );
    this.state = {
      ...this.state,
      isPlaying: nextSequences.some((s) => s.isPlaying),
      sequences: nextSequences,
      driftPatches: nextPatches,
    };
    this.emit();
  }

  public updateSequence(id: string, patch: Partial<Sequence>): void {
    this.state = {
      ...this.state,
      sequences: this.state.sequences.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    };
    this.emit();
  }

  public setSequenceLength(id: string, newLength: BeatLength): void {
    this.state = {
      ...this.state,
      sequences: this.state.sequences.map((s) => {
        if (s.id !== id) return s;
        if (s.length === newLength) return s;
        const nextSteps = new Array<boolean>(newLength).fill(false);
        for (let i = 0; i < Math.min(s.steps.length, newLength); i++) {
          nextSteps[i] = s.steps[i];
        }
        return {
          ...s,
          length: newLength,
          steps: nextSteps,
        };
      }),
    };
    this.emit();
  }

  public toggleBeat(id: string, beatIndex: number): void {
    this.state = {
      ...this.state,
      sequences: this.state.sequences.map((s) => {
        if (s.id !== id) return s;
        if (beatIndex < 0 || beatIndex >= s.steps.length) return s;
        const nextSteps = [...s.steps];
        nextSteps[beatIndex] = !nextSteps[beatIndex];
        return { ...s, steps: nextSteps };
      }),
    };
    this.emit();
  }

  public applyEuclidean(id: string, pulses: number, rotation = 0): void {
    this.state = {
      ...this.state,
      sequences: this.state.sequences.map((s) =>
        s.id === id ? { ...s, steps: generateEuclideanSteps(s.length, pulses, rotation) } : s
      ),
    };
    this.emit();
  }

  public rotateSequenceSteps(id: string, delta: number): void {
    this.state = {
      ...this.state,
      sequences: this.state.sequences.map((s) =>
        s.id === id ? { ...s, steps: rotateSteps(s.steps, delta) } : s
      ),
    };
    this.emit();
  }

  public evolveSequenceSteps(id: string, persist = true): void {
    this.state = {
      ...this.state,
      sequences: this.state.sequences.map((s) =>
        s.id === id ? { ...s, steps: evolvePattern(s.steps) } : s
      ),
    };
    this.emit(persist);
  }

  public toggleDriftEnabled(): void {
    this.state = { ...this.state, driftEnabled: !this.state.driftEnabled };
    this.emit();
  }

  public attachDriftPatch(target: DriftTarget): DriftPatch {
    const key = driftTargetKey(target);
    const existing = this.state.driftPatches.find((p) => driftTargetKey(p.target) === key);
    if (existing) {
      const updated = { ...existing, enabled: true };
      this.state = {
        ...this.state,
        driftEnabled: true,
        driftPatches: this.state.driftPatches.map((p) => (p.id === existing.id ? updated : p)),
      };
      this.emit();
      return updated;
    }

    const meta = getDriftParamMeta(target);
    const created: DriftPatch = {
      id: `dp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      enabled: true,
      target: { ...target },
      every: 2,
      mode: meta.defaultMode,
      spread: meta.defaultSpread,
    };

    this.state = {
      ...this.state,
      driftEnabled: true,
      driftPatches: [...this.state.driftPatches, created],
    };
    this.emit();
    return created;
  }

  public updateDriftPatch(
    id: string,
    patch: Partial<Pick<DriftPatch, 'enabled' | 'every' | 'mode' | 'spread'>>
  ): void {
    this.state = {
      ...this.state,
      driftPatches: this.state.driftPatches.map((p) => {
        if (p.id !== id) return p;
        const meta = getDriftParamMeta(p.target);
        return {
          ...p,
          ...patch,
          mode:
            patch.mode !== undefined && !meta.supportsGlide
              ? 'step'
              : (patch.mode ?? p.mode),
          spread:
            patch.spread !== undefined
              ? Math.max(0.05, Math.min(1, patch.spread))
              : p.spread,
        };
      }),
    };
    this.emit();
  }

  public removeDriftPatch(id: string): void {
    this.state = {
      ...this.state,
      driftPatches: this.state.driftPatches.filter((p) => p.id !== id),
    };
    this.emit();
  }

  public clearDriftPatches(): void {
    this.state = {
      ...this.state,
      driftPatches: [],
    };
    this.emit();
  }

  public toggleOrganicEnabled(): void {
    const cur = this.state.organic;
    const nextEnabled = !cur.enabled;
    let nextLevels = cur.levels;
    if (nextEnabled) {
      const anyActive = ORGANIC_SOUND_IDS.some((id) => cur.levels[id] > 0.005);
      if (!anyActive) {
        nextLevels = {
          ...cur.levels,
          birds: this.lastOrganicLevels.birds ?? 0.48,
          rain: this.lastOrganicLevels.rain ?? 0.42,
        };
        this.lastOrganicLevels.birds = nextLevels.birds;
        this.lastOrganicLevels.rain = nextLevels.rain;
      }
    }
    this.state = {
      ...this.state,
      organic: {
        ...cur,
        enabled: nextEnabled,
        levels: nextLevels,
      },
    };
    this.emit();
  }

  public setOrganicEnabled(enabled: boolean): void {
    if (this.state.organic.enabled === enabled) return;
    this.state = {
      ...this.state,
      organic: {
        ...this.state.organic,
        enabled,
      },
    };
    this.emit();
  }

  public setOrganicMaster(val: number): void {
    const clamped = Math.max(0, Math.min(1, val));
    this.state = {
      ...this.state,
      organic: { ...this.state.organic, master: clamped },
    };
    this.emit();
  }

  public setOrganicReverb(val: number): void {
    const clamped = Math.max(0, Math.min(1, val));
    this.state = {
      ...this.state,
      organic: { ...this.state.organic, reverbSend: clamped },
    };
    this.emit();
  }

  public setOrganicLevel(id: OrganicSoundId, val: number): void {
    const clamped = Math.max(0, Math.min(1, val));
    if (clamped > 0.005) {
      this.lastOrganicLevels[id] = clamped;
    }
    const nextLevels = { ...this.state.organic.levels, [id]: clamped };
    const anyActive = ORGANIC_SOUND_IDS.some((k) => nextLevels[k] > 0.005);
    this.state = {
      ...this.state,
      organic: {
        ...this.state.organic,
        enabled: clamped > 0.005 ? true : anyActive ? this.state.organic.enabled : false,
        levels: nextLevels,
      },
    };
    this.emit();
  }

  public toggleOrganicSound(id: OrganicSoundId): void {
    const cur = this.state.organic;
    const isCurrentlyLive = cur.enabled && cur.levels[id] > 0.005;
    if (isCurrentlyLive) {
      this.setOrganicLevel(id, 0);
    } else {
      const targetLevel =
        cur.levels[id] > 0.005 ? cur.levels[id] : (this.lastOrganicLevels[id] ?? 0.55);
      this.lastOrganicLevels[id] = targetLevel;
      this.state = {
        ...this.state,
        organic: {
          ...cur,
          enabled: true,
          levels: { ...cur.levels, [id]: targetLevel },
        },
      };
      this.emit();
    }
  }

  public applyOrganicMood(levels: Record<OrganicSoundId, number>): void {
    const nextLevels = { ...this.state.organic.levels };
    for (const id of ORGANIC_SOUND_IDS) {
      const clamped = Math.max(0, Math.min(1, levels[id] ?? 0));
      nextLevels[id] = clamped;
      if (clamped > 0.005) {
        this.lastOrganicLevels[id] = clamped;
      }
    }
    this.state = {
      ...this.state,
      organic: {
        ...this.state.organic,
        enabled: true,
        levels: nextLevels,
      },
    };
    this.emit();
  }

  public clearOrganicLevels(): void {
    const zeroLevels = { ...this.state.organic.levels };
    for (const id of ORGANIC_SOUND_IDS) {
      zeroLevels[id] = 0;
    }
    this.state = {
      ...this.state,
      organic: {
        ...this.state.organic,
        enabled: false,
        levels: zeroLevels,
      },
    };
    this.emit();
  }

  public loadPreset(presetId: string): void {
    const preset = PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    this.state = {
      ...this.state,
      isPlaying: false,
      bpm: preset.bpm,
      scaleId: preset.scaleId,
      reverbMix: preset.reverbMix,
      delayMix: preset.delayMix,
      shimmerMix: 0,
      stereoWidth: 1,
      reverbFreeze: false,
      freezeRelease: this.state.freezeRelease,
      activeSceneLabel: preset.label,
      driftEnabled: preset.driftEnabled ?? true,
      driftPatches: cloneDriftPatches(preset.driftPatches ?? []),
      soundBank: createDefaultSoundBank(),
      sequences: cloneSequences(preset.sequences),
    };
    this.emit();
  }

  public getUserScenes(): UserScene[] {
    return this.userScenes;
  }

  public saveUserScene(name: string): UserScene {
    const cleanName = name.trim() || 'Untitled Scene';
    const now = Date.now();
    const scene: UserScene = {
      id: `scene-${now.toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      createdAt: now,
      updatedAt: now,
      snapshot: captureSnapshot(this.state),
    };
    this.userScenes = [scene, ...this.userScenes];
    this.persistUserScenes();
    this.state = { ...this.state, activeSceneLabel: cleanName };
    this.emit();
    return scene;
  }

  public renameUserScene(id: string, name: string): void {
    const cleanName = name.trim();
    if (!cleanName) return;
    const prev = this.userScenes.find((s) => s.id === id);
    if (!prev) return;
    this.userScenes = this.userScenes.map((s) =>
      s.id === id ? { ...s, name: cleanName, updatedAt: Date.now() } : s
    );
    this.persistUserScenes();
    if (this.state.activeSceneLabel === prev.name) {
      this.state = { ...this.state, activeSceneLabel: cleanName };
    }
    this.emit();
  }

  public overwriteUserScene(id: string): UserScene | null {
    const existing = this.userScenes.find((s) => s.id === id);
    if (!existing) return null;
    const updated: UserScene = {
      ...existing,
      updatedAt: Date.now(),
      snapshot: captureSnapshot(this.state),
    };
    this.userScenes = this.userScenes.map((s) => (s.id === id ? updated : s));
    this.persistUserScenes();
    this.state = { ...this.state, activeSceneLabel: updated.name };
    this.emit();
    return updated;
  }

  public deleteUserScene(id: string): void {
    this.userScenes = this.userScenes.filter((s) => s.id !== id);
    this.persistUserScenes();
    this.emit(false);
  }

  public exportSceneJson(id?: string): string {
    const target = id ? this.userScenes.find((s) => s.id === id) : null;
    const payload = target
      ? {
          format: 'aether-scene-v1',
          name: target.name,
          createdAt: target.createdAt,
          snapshot: target.snapshot,
        }
      : {
          format: 'aether-scene-v1',
          name: this.state.activeSceneLabel || 'Aether Scene',
          createdAt: Date.now(),
          snapshot: captureSnapshot(this.state),
        };
    return JSON.stringify(payload, null, 2);
  }

  public importSceneJson(rawText: string): { ok: boolean; scene?: UserScene; reason?: string } {
    try {
      const parsed = JSON.parse(rawText) as {
        name?: unknown;
        snapshot?: unknown;
      };
      const candidate = parsed && typeof parsed === 'object' && 'snapshot' in parsed
        ? parsed.snapshot
        : parsed;
      const snap = sanitizeSnapshot(candidate, this.state.soundBank);
      if (!snap) {
        return { ok: false, reason: 'Invalid scene JSON structure.' };
      }
      const name =
        typeof parsed?.name === 'string' && parsed.name.trim()
          ? parsed.name.trim()
          : 'Imported Scene';
      const now = Date.now();
      const scene: UserScene = {
        id: `scene-${now.toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name,
        createdAt: now,
        updatedAt: now,
        snapshot: snap,
      };
      this.userScenes = [scene, ...this.userScenes];
      this.persistUserScenes();
      this.emit(false);
      return { ok: true, scene };
    } catch {
      return { ok: false, reason: 'Could not parse JSON file.' };
    }
  }

  public loadSnapshot(snapshot: SceneSnapshot, label: string): void {
    this.state = {
      ...this.state,
      isPlaying: false,
      bpm: snapshot.bpm,
      scaleId: snapshot.scaleId,
      reverbMix: snapshot.reverbMix,
      delayMix: snapshot.delayMix,
      shimmerMix: snapshot.shimmerMix,
      stereoWidth: snapshot.stereoWidth,
      reverbFreeze: false,
      freezeRelease: this.state.freezeRelease,
      activeSceneLabel: label,
      cassetteEnabled: snapshot.cassetteEnabled,
      cassetteAmount: snapshot.cassetteAmount,
      cassetteTone: snapshot.cassetteTone,
      cassetteWow: snapshot.cassetteWow,
      cassetteFlutter: snapshot.cassetteFlutter,
      cassetteHiss: snapshot.cassetteHiss,
      cassetteAge: snapshot.cassetteAge,
      driftEnabled: snapshot.driftEnabled,
      driftPatches: cloneDriftPatches(snapshot.driftPatches),
      organic: {
        enabled: snapshot.organic.enabled,
        master: snapshot.organic.master,
        reverbSend: snapshot.organic.reverbSend,
        levels: { ...snapshot.organic.levels },
      },
      sequences: cloneSequences(snapshot.sequences),
    };
    for (const id of ORGANIC_SOUND_IDS) {
      if (snapshot.organic.levels[id] > 0.005) {
        this.lastOrganicLevels[id] = snapshot.organic.levels[id];
      }
    }
    this.emit();
  }

  public applyMorphedSnapshot(snapshot: SceneSnapshot): void {
    const playById = new Map(this.state.sequences.map((s) => [s.id, s.isPlaying]));
    const wasAllPlaying = this.state.isPlaying;
    const sequences = snapshot.sequences.map((s) => ({
      ...s,
      steps: [...s.steps],
      source: { ...s.source },
      isPlaying: playById.get(s.id) ?? wasAllPlaying,
    }));

    this.state = {
      ...this.state,
      bpm: snapshot.bpm,
      scaleId: snapshot.scaleId,
      reverbMix: snapshot.reverbMix,
      delayMix: snapshot.delayMix,
      shimmerMix: snapshot.shimmerMix,
      stereoWidth: snapshot.stereoWidth,
      cassetteEnabled: snapshot.cassetteEnabled,
      cassetteAmount: snapshot.cassetteAmount,
      cassetteTone: snapshot.cassetteTone,
      cassetteWow: snapshot.cassetteWow,
      cassetteFlutter: snapshot.cassetteFlutter,
      cassetteHiss: snapshot.cassetteHiss,
      cassetteAge: snapshot.cassetteAge,
      driftEnabled: snapshot.driftEnabled,
      driftPatches: cloneDriftPatches(snapshot.driftPatches),
      organic: {
        enabled: snapshot.organic.enabled,
        master: snapshot.organic.master,
        reverbSend: snapshot.organic.reverbSend,
        levels: { ...snapshot.organic.levels },
      },
      sequences,
    };
    this.emit(false);
  }

  public commitMorphedSnapshot(label?: string): void {
    if (label) {
      this.state = { ...this.state, activeSceneLabel: label };
    }
    this.emit(true);
  }
}
