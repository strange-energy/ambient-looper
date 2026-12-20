import { ORGANIC_SOUND_IDS, type AppState, type DriftPatch, type OrganicState, type SceneSnapshot, type Sequence } from '../types';
import type { PresetDefinition } from './presets';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function cloneOrganic(org: OrganicState): OrganicState {
  return {
    enabled: org.enabled,
    master: org.master,
    reverbSend: org.reverbSend,
    levels: { ...org.levels },
  };
}

function cloneDriftPatches(patches: DriftPatch[]): DriftPatch[] {
  return patches.map((p) => ({
    ...p,
    target: { ...p.target },
  }));
}

function cloneSeq(seq: Sequence, preservePlayState = false): Sequence {
  return {
    ...seq,
    steps: [...seq.steps],
    source: { ...seq.source },
    isPlaying: preservePlayState ? seq.isPlaying : false,
  };
}

export function captureSnapshot(state: AppState): SceneSnapshot {
  return {
    bpm: state.bpm,
    scaleId: state.scaleId,
    reverbMix: state.reverbMix,
    delayMix: state.delayMix,
    shimmerMix: state.shimmerMix,
    stereoWidth: state.stereoWidth,
    cassetteEnabled: state.cassetteEnabled,
    cassetteAmount: state.cassetteAmount,
    cassetteTone: state.cassetteTone,
    cassetteWow: state.cassetteWow,
    cassetteFlutter: state.cassetteFlutter,
    cassetteHiss: state.cassetteHiss,
    cassetteAge: state.cassetteAge,
    driftEnabled: state.driftEnabled,
    driftPatches: cloneDriftPatches(state.driftPatches),
    organic: cloneOrganic(state.organic),
    sequences: state.sequences.map((s) => cloneSeq(s, false)),
  };
}

export function presetToSnapshot(
  preset: PresetDefinition,
  currentOrganic: OrganicState,
  currentCassette?: Partial<
    Pick<
      AppState,
      | 'cassetteEnabled'
      | 'cassetteAmount'
      | 'cassetteTone'
      | 'cassetteWow'
      | 'cassetteFlutter'
      | 'cassetteHiss'
      | 'cassetteAge'
    >
  >
): SceneSnapshot {
  return {
    bpm: preset.bpm,
    scaleId: preset.scaleId,
    reverbMix: preset.reverbMix,
    delayMix: preset.delayMix,
    shimmerMix: 0,
    stereoWidth: 1,
    cassetteEnabled: currentCassette?.cassetteEnabled ?? false,
    cassetteAmount: currentCassette?.cassetteAmount ?? 0.52,
    cassetteTone: currentCassette?.cassetteTone ?? 0.56,
    cassetteWow: currentCassette?.cassetteWow ?? 0.42,
    cassetteFlutter: currentCassette?.cassetteFlutter ?? 0.34,
    cassetteHiss: currentCassette?.cassetteHiss ?? 0.28,
    cassetteAge: currentCassette?.cassetteAge ?? 0.24,
    driftEnabled: preset.driftEnabled ?? true,
    driftPatches: cloneDriftPatches(preset.driftPatches ?? []),
    organic: cloneOrganic(currentOrganic),
    sequences: preset.sequences.map((s) => cloneSeq(s, false)),
  };
}

/**
 * Smoothly interpolates between Scene Snapshot A and B at t in [0, 1].
 * Keeps A's sequence IDs so live playback remains phase-locked during morphing.
 * Extra channels on either side fade smoothly by volume.
 * Discrete fields (scale, steps, source, note, mute/solo, drift patches) switch at t >= 0.5.
 */
export function morphSnapshots(
  a: SceneSnapshot,
  b: SceneSnapshot,
  rawT: number
): SceneSnapshot {
  const t = clamp01(rawT);
  const useB = t >= 0.5;
  const maxLen = Math.max(a.sequences.length, b.sequences.length);
  const sequences: Sequence[] = [];
  const bIdToMorphedId = new Map<string, string>();

  for (let i = 0; i < maxLen; i++) {
    const seqA = a.sequences[i];
    const seqB = b.sequences[i];

    if (seqA && seqB) {
      bIdToMorphedId.set(seqB.id, seqA.id);
      const base = useB ? seqB : seqA;
      sequences.push({
        ...base,
        id: seqA.id,
        steps: [...base.steps],
        source: { ...base.source },
        volume: clamp01(lerp(seqA.volume, seqB.volume, t)),
        decay: Math.max(0.05, Math.min(1, lerp(seqA.decay, seqB.decay, t))),
        brightness: clamp01(lerp(seqA.brightness, seqB.brightness, t)),
        pan: Math.max(-1, Math.min(1, lerp(seqA.pan, seqB.pan, t))),
        reverbSend: clamp01(lerp(seqA.reverbSend, seqB.reverbSend, t)),
        delaySend: clamp01(lerp(seqA.delaySend, seqB.delaySend, t)),
        chorus: clamp01(lerp(seqA.chorus, seqB.chorus, t)),
        stutterDepth: clamp01(lerp(seqA.stutterDepth, seqB.stutterDepth, t)),
        triggerProb: clamp01(lerp(seqA.triggerProb, seqB.triggerProb, t)),
        toneDrift: clamp01(lerp(seqA.toneDrift, seqB.toneDrift, t)),
        panDrift: clamp01(lerp(seqA.panDrift, seqB.panDrift, t)),
        isPlaying: false,
      });
    } else if (seqA && !seqB) {
      sequences.push({
        ...cloneSeq(seqA, false),
        volume: clamp01(seqA.volume * (1 - t)),
      });
    } else if (!seqA && seqB) {
      bIdToMorphedId.set(seqB.id, seqB.id);
      sequences.push({
        ...cloneSeq(seqB, false),
        volume: clamp01(seqB.volume * t),
      });
    }
  }

  const organicLevels = { ...a.organic.levels };
  let anyOrganicLevel = false;
  for (const id of ORGANIC_SOUND_IDS) {
    const val = clamp01(lerp(a.organic.levels[id], b.organic.levels[id], t));
    organicLevels[id] = val;
    if (val > 0.005) anyOrganicLevel = true;
  }

  const organicEnabled =
    (useB ? b.organic.enabled : a.organic.enabled) ||
    ((a.organic.enabled || b.organic.enabled) && anyOrganicLevel);

  const sourcePatches = useB ? b.driftPatches : a.driftPatches;
  const morphedSeqIds = new Set(sequences.map((s) => s.id));
  const driftPatches: DriftPatch[] = [];
  for (const p of sourcePatches) {
    if (p.target.scope === 'global') {
      driftPatches.push({ ...p, target: { ...p.target } });
    } else {
      const remappedId = useB ? (bIdToMorphedId.get(p.target.seqId) ?? p.target.seqId) : p.target.seqId;
      if (morphedSeqIds.has(remappedId)) {
        driftPatches.push({
          ...p,
          target: { ...p.target, seqId: remappedId },
        });
      }
    }
  }

  return {
    bpm: Math.round(Math.max(30, Math.min(200, lerp(a.bpm, b.bpm, t)))),
    scaleId: useB ? b.scaleId : a.scaleId,
    reverbMix: clamp01(lerp(a.reverbMix, b.reverbMix, t)),
    delayMix: clamp01(lerp(a.delayMix, b.delayMix, t)),
    shimmerMix: clamp01(lerp(a.shimmerMix, b.shimmerMix, t)),
    stereoWidth: Math.max(0, Math.min(1.5, lerp(a.stereoWidth, b.stereoWidth, t))),
    cassetteEnabled: useB ? b.cassetteEnabled : a.cassetteEnabled,
    cassetteAmount: clamp01(lerp(a.cassetteAmount, b.cassetteAmount, t)),
    cassetteTone: clamp01(lerp(a.cassetteTone, b.cassetteTone, t)),
    cassetteWow: clamp01(lerp(a.cassetteWow, b.cassetteWow, t)),
    cassetteFlutter: clamp01(lerp(a.cassetteFlutter, b.cassetteFlutter, t)),
    cassetteHiss: clamp01(lerp(a.cassetteHiss, b.cassetteHiss, t)),
    cassetteAge: clamp01(lerp(a.cassetteAge, b.cassetteAge, t)),
    driftEnabled: useB ? b.driftEnabled : a.driftEnabled,
    driftPatches,
    organic: {
      enabled: organicEnabled,
      master: clamp01(lerp(a.organic.master, b.organic.master, t)),
      reverbSend: clamp01(lerp(a.organic.reverbSend, b.organic.reverbSend, t)),
      levels: organicLevels,
    },
    sequences,
  };
}
