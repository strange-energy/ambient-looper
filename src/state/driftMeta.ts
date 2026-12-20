import type { ChannelDriftParam, DriftMode, DriftTarget, GlobalDriftParam } from '../types';

export interface DriftParamMeta {
  label: string;
  min: number;
  max: number;
  defaultSpread: number;
  defaultMode: DriftMode;
  supportsGlide: boolean;
}

export const CHANNEL_DRIFT_META: Record<ChannelDriftParam, DriftParamMeta> = {
  pitch: {
    label: 'Pitch',
    min: 0,
    max: 1,
    defaultSpread: 0.35,
    defaultMode: 'step',
    supportsGlide: false,
  },
  volume: {
    label: 'Level',
    min: 0,
    max: 1,
    defaultSpread: 0.3,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  decay: {
    label: 'Decay',
    min: 0.05,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  brightness: {
    label: 'Tone',
    min: 0,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  reverbSend: {
    label: 'Reverb',
    min: 0,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  delaySend: {
    label: 'Delay',
    min: 0,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  chorus: {
    label: 'Chorus',
    min: 0,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  stutterDepth: {
    label: 'Stutter',
    min: 0,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'step',
    supportsGlide: true,
  },
  pan: {
    label: 'Azimuth',
    min: -1,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  triggerProb: {
    label: 'Prob',
    min: 0,
    max: 1,
    defaultSpread: 0.35,
    defaultMode: 'step',
    supportsGlide: true,
  },
  toneDrift: {
    label: 'Tone LFO',
    min: 0,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  panDrift: {
    label: 'Pan LFO',
    min: 0,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'glide',
    supportsGlide: true,
  },
};

export const GLOBAL_DRIFT_META: Record<GlobalDriftParam, DriftParamMeta> = {
  reverbMix: {
    label: 'Hall Reverb',
    min: 0,
    max: 1,
    defaultSpread: 0.36,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  delayMix: {
    label: 'Echo Delay',
    min: 0,
    max: 1,
    defaultSpread: 0.36,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  cassetteAmount: {
    label: 'Tape Sat',
    min: 0,
    max: 1,
    defaultSpread: 0.35,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  cassetteTone: {
    label: 'Tape Tone',
    min: 0,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  cassetteWow: {
    label: 'Tape Wow',
    min: 0,
    max: 1,
    defaultSpread: 0.4,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  cassetteFlutter: {
    label: 'Tape Flutter',
    min: 0,
    max: 1,
    defaultSpread: 0.35,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  cassetteHiss: {
    label: 'Tape Hiss',
    min: 0,
    max: 1,
    defaultSpread: 0.3,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  cassetteAge: {
    label: 'Tape Age',
    min: 0,
    max: 1,
    defaultSpread: 0.35,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  shimmerMix: {
    label: 'Shimmer',
    min: 0,
    max: 1,
    defaultSpread: 0.35,
    defaultMode: 'glide',
    supportsGlide: true,
  },
  stereoWidth: {
    label: 'Width',
    min: 0,
    max: 1.5,
    defaultSpread: 0.35,
    defaultMode: 'glide',
    supportsGlide: true,
  },
};

export function getDriftParamMeta(target: DriftTarget): DriftParamMeta {
  return target.scope === 'channel'
    ? CHANNEL_DRIFT_META[target.param]
    : GLOBAL_DRIFT_META[target.param];
}

export function driftTargetKey(target: DriftTarget): string {
  return target.scope === 'channel' ? `ch:${target.seqId}:${target.param}` : `gl:${target.param}`;
}

export function computeSpreadBounds(
  target: DriftTarget,
  baseValue: number,
  spread: number
): { min: number; max: number } {
  const sp = Math.max(0.05, Math.min(1, spread));
  const meta = getDriftParamMeta(target);
  const half = sp * ((meta.max - meta.min) * 0.5);
  return {
    min: Math.max(meta.min, baseValue - half),
    max: Math.min(meta.max, baseValue + half),
  };
}

export function formatSpreadValue(target: DriftTarget, spread: number, isSample = false): string {
  const sp = Math.max(0.05, Math.min(1, spread));
  if (target.scope === 'channel' && target.param === 'pitch') {
    if (isSample) {
      return `±${Math.max(2, Math.round(sp * 12))} st`;
    }
    const st = Math.max(3, Math.round(sp * 24));
    return st < 12 ? `±${st} st` : `±${(st / 12).toFixed(1).replace(/\.0$/, '')} OCT`;
  }
  if (target.scope === 'channel' && target.param === 'pan') {
    return `±${Math.round(sp * 100)}%`;
  }
  if (target.scope === 'global' && target.param === 'stereoWidth') {
    return `±${Math.round(sp * 75)}%`;
  }
  return `±${Math.round(sp * 50)}%`;
}
