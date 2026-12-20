import { generateEuclideanSteps } from '../music/euclidean';
import { PALETTE_COLORS } from '../music/scales';
import type { BeatLength, DriftPatch, ScaleId, Sequence, SynthVoiceId } from '../types';

export interface PresetDefinition {
  id: string;
  label: string;
  bpm: number;
  scaleId: ScaleId;
  reverbMix: number;
  delayMix: number;
  driftEnabled?: boolean;
  driftPatches?: DriftPatch[];
  sequences: Sequence[];
}

function makeSteps(length: BeatLength, activeBeats: number[] = [0]): boolean[] {
  const arr = new Array<boolean>(length).fill(false);
  for (const idx of activeBeats) {
    if (idx >= 0 && idx < length) {
      arr[idx] = true;
    }
  }
  return arr;
}

function seq(
  id: string,
  name: string,
  colorIdx: number,
  length: BeatLength,
  voice: SynthVoiceId,
  note: string,
  opts: Partial<Sequence> = {},
  activeBeats: number[] = [0]
): Sequence {
  return {
    id,
    name,
    color: PALETTE_COLORS[colorIdx % PALETTE_COLORS.length],
    length,
    steps: makeSteps(length, activeBeats),
    source: { kind: 'synth', voice },
    note,
    pitchSemitones: 0,
    volume: 0.78,
    decay: 0.68,
    brightness: 0.58,
    pan: 0,
    reverbSend: 0.65,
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
    ...opts,
  };
}

export const PRESETS: readonly PresetDefinition[] = [
  {
    id: 'glass-horizon',
    label: 'Glass Horizon',
    bpm: 74,
    scaleId: 'c-lydian',
    reverbMix: 0.5,
    delayMix: 0.28,
    sequences: [
      seq('seq-1', 'Felt Pulse', 0, 4, 'feltPiano', 'C3', {
        volume: 0.82,
        decay: 0.62,
        brightness: 0.45,
        pan: -0.15,
        reverbSend: 0.62,
        delaySend: 0.18,
      }),
      seq('seq-2', 'Glass Bell', 1, 6, 'glass', 'G4', {
        volume: 0.72,
        decay: 0.72,
        brightness: 0.66,
        pan: 0.28,
        reverbSend: 0.76,
        delaySend: 0.42,
      }),
      seq('seq-3', 'Lydian Cloud', 2, 12, 'airyPad', 'E4', {
        volume: 0.68,
        decay: 0.82,
        brightness: 0.54,
        pan: -0.25,
        reverbSend: 0.85,
        delaySend: 0.2,
      }),
      seq('seq-4', 'Bronze Halo', 3, 16, 'singingBowl', 'F#4', {
        volume: 0.62,
        decay: 0.88,
        brightness: 0.58,
        pan: 0.12,
        reverbSend: 0.82,
        delaySend: 0.3,
      }),
    ],
  },
  {
    id: 'still-water',
    label: 'Still Water',
    bpm: 66,
    scaleId: 'd-minor9',
    reverbMix: 0.54,
    delayMix: 0.32,
    sequences: [
      seq('sw-1', 'Harp Ripple', 0, 3, 'harp', 'A4', {
        volume: 0.7,
        decay: 0.58,
        brightness: 0.6,
        pan: 0.3,
        reverbSend: 0.74,
        delaySend: 0.48,
      }),
      seq('sw-2', 'Rhodes Mist', 4, 4, 'rhodes', 'E4', {
        volume: 0.74,
        decay: 0.64,
        brightness: 0.5,
        pan: -0.28,
        reverbSend: 0.68,
        delaySend: 0.28,
      }),
      seq('sw-3', 'Deep Anchor', 5, 8, 'subDrone', 'D2', {
        volume: 0.85,
        decay: 0.84,
        brightness: 0.35,
        pan: 0,
        reverbSend: 0.28,
        delaySend: 0,
      }),
      seq('sw-4', 'Soft Wind', 6, 12, 'windBreath', 'C5', {
        volume: 0.58,
        decay: 0.78,
        brightness: 0.56,
        pan: 0.15,
        reverbSend: 0.88,
        delaySend: 0.35,
      }),
    ],
  },
  {
    id: 'cathedral-drift',
    label: 'Cathedral Drift',
    bpm: 82,
    scaleId: 'f-major-pent',
    reverbMix: 0.62,
    delayMix: 0.26,
    sequences: [
      seq('cd-1', 'Felt Touch', 3, 3, 'feltPiano', 'C4', {
        volume: 0.74,
        decay: 0.55,
        brightness: 0.46,
        pan: -0.22,
        reverbSend: 0.72,
        delaySend: 0.34,
      }),
      seq('cd-2', 'Temple Bowl', 1, 6, 'singingBowl', 'G4', {
        volume: 0.66,
        decay: 0.85,
        brightness: 0.6,
        pan: 0.24,
        reverbSend: 0.84,
        delaySend: 0.28,
      }),
      seq('cd-3', 'Crystal Spark', 0, 8, 'glass', 'A4', {
        volume: 0.64,
        decay: 0.7,
        brightness: 0.68,
        pan: -0.35,
        reverbSend: 0.78,
        delaySend: 0.42,
      }),
      seq('cd-4', 'Velvet Swell', 2, 16, 'airyPad', 'F3', {
        volume: 0.72,
        decay: 0.86,
        brightness: 0.52,
        pan: 0.18,
        reverbSend: 0.88,
        delaySend: 0.16,
      }),
      seq('cd-5', 'Horizon Sub', 7, 32, 'subDrone', 'F2', {
        volume: 0.86,
        decay: 0.9,
        brightness: 0.32,
        pan: 0,
        reverbSend: 0.25,
        delaySend: 0,
      }),
    ],
  },
  {
    id: 'empty-canvas',
    label: 'Empty Canvas',
    bpm: 76,
    scaleId: 'c-lydian',
    reverbMix: 0.48,
    delayMix: 0.26,
    sequences: [
      seq('ec-1', 'Sequence 1', 0, 4, 'glass', 'C4', {
        volume: 0.8,
        decay: 0.68,
        brightness: 0.62,
        pan: 0,
        reverbSend: 0.68,
        delaySend: 0.28,
      }),
    ],
  },
  {
    id: 'nebula-drift',
    label: 'Nebula Drift',
    bpm: 70,
    scaleId: 'a-aeolian',
    reverbMix: 0.58,
    delayMix: 0.34,
    driftEnabled: true,
    driftPatches: [],
    sequences: [
      seq('nd-1', 'Glass Pluck', 0, 8, 'glass', 'E4', {
        steps: generateEuclideanSteps(8, 3, 0),
        volume: 0.72,
        decay: 0.7,
        brightness: 0.64,
        pan: -0.18,
        reverbSend: 0.78,
        delaySend: 0.44,
        triggerProb: 0.78,
        toneDrift: 0.42,
        panDrift: 0.5,
        evolveEvery: 4,
      }),
      seq('nd-2', 'Felt Loom', 1, 6, 'feltPiano', 'A3', {
        steps: generateEuclideanSteps(6, 2, 1),
        volume: 0.78,
        decay: 0.66,
        brightness: 0.5,
        pan: 0.16,
        reverbSend: 0.68,
        delaySend: 0.26,
        triggerProb: 0.86,
        toneDrift: 0.36,
        panDrift: 0.32,
        evolveEvery: 8,
      }),
      seq('nd-3', 'Airy Orbit', 2, 12, 'airyPad', 'C4', {
        steps: generateEuclideanSteps(12, 3, 2),
        volume: 0.66,
        decay: 0.84,
        brightness: 0.56,
        pan: -0.24,
        reverbSend: 0.86,
        delaySend: 0.28,
        triggerProb: 0.74,
        toneDrift: 0.55,
        panDrift: 0.65,
        evolveEvery: 4,
      }),
      seq('nd-4', 'Abyss Drone', 5, 16, 'subDrone', 'A2', {
        steps: generateEuclideanSteps(16, 2, 0),
        volume: 0.82,
        decay: 0.88,
        brightness: 0.38,
        pan: 0,
        reverbSend: 0.32,
        delaySend: 0,
        triggerProb: 0.9,
        toneDrift: 0.35,
        panDrift: 0.3,
        evolveEvery: 8,
      }),
    ],
  },
];
