export const BEAT_LENGTHS = [1, 2, 3, 4, 6, 8, 12, 16, 32] as const;

export type BeatLength = (typeof BEAT_LENGTHS)[number];

export const STUTTER_RATES = ['1/2', '1/4', '1/8', '1/8T', '1/16', '1/32'] as const;

export type StutterRate = (typeof STUTTER_RATES)[number];

export const EVOLVE_RATES = [0, 2, 4, 8, 16] as const;

export type EvolveRate = (typeof EVOLVE_RATES)[number];

export const DRIFT_RATES = [1, 2, 3, 4, 6, 8] as const;

export type DriftRate = (typeof DRIFT_RATES)[number];

export const ORGANIC_SOUND_IDS = ['birds', 'rain', 'brook', 'wind', 'waves', 'crickets'] as const;

export type OrganicSoundId = (typeof ORGANIC_SOUND_IDS)[number];

export interface OrganicState {
  enabled: boolean;
  master: number;
  reverbSend: number;
  levels: Record<OrganicSoundId, number>;
}

export type DriftMode = 'step' | 'glide';

export type ChannelDriftParam =
  | 'pitch'
  | 'volume'
  | 'decay'
  | 'brightness'
  | 'reverbSend'
  | 'delaySend'
  | 'chorus'
  | 'stutterDepth'
  | 'pan'
  | 'triggerProb'
  | 'toneDrift'
  | 'panDrift';

export type GlobalDriftParam =
  | 'reverbMix'
  | 'delayMix'
  | 'cassetteAmount'
  | 'cassetteTone'
  | 'cassetteWow'
  | 'cassetteFlutter'
  | 'cassetteHiss'
  | 'cassetteAge'
  | 'shimmerMix'
  | 'stereoWidth';

export type DriftTarget =
  | { scope: 'channel'; seqId: string; param: ChannelDriftParam }
  | { scope: 'global'; param: GlobalDriftParam };

export interface DriftPatch {
  id: string;
  enabled: boolean;
  target: DriftTarget;
  every: DriftRate;
  mode: DriftMode;
  spread: number;
}

export const MAX_EXTERNAL_SAMPLES = 4;

export type SynthVoiceId =
  | 'glass'
  | 'feltPiano'
  | 'airyPad'
  | 'harp'
  | 'rhodes'
  | 'singingBowl'
  | 'subDrone'
  | 'windBreath';

export type SoundSource =
  | { kind: 'synth'; voice: SynthVoiceId }
  | { kind: 'sample'; sampleId: string; sampleName: string }
  | { kind: 'empty'; slotIndex: number };

export type SoundSlot =
  | { index: number; defaultVoice: SynthVoiceId; kind: 'synth'; voice: SynthVoiceId }
  | { index: number; defaultVoice: SynthVoiceId; kind: 'empty' }
  | {
      index: number;
      defaultVoice: SynthVoiceId;
      kind: 'sample';
      sampleId: string;
      sampleName: string;
    };

export interface Sequence {
  id: string;
  name: string;
  color: string;
  length: BeatLength;
  steps: boolean[];
  source: SoundSource;
  note: string;
  pitchSemitones: number;
  volume: number;
  decay: number;
  brightness: number;
  pan: number;
  reverbSend: number;
  delaySend: number;
  chorus: number;
  stutterDepth: number;
  stutterRate: StutterRate;
  triggerProb: number;
  toneDrift: number;
  panDrift: number;
  evolveEvery: EvolveRate;
  muted: boolean;
  solo: boolean;
  isPlaying: boolean;
}

export type ScaleId =
  | 'c-lydian'
  | 'd-minor9'
  | 'f-major-pent'
  | 'a-aeolian'
  | 'g-major'
  | 'chromatic';

export interface AppState {
  bpm: number;
  metronomeEnabled: boolean;
  isPlaying: boolean;
  scaleId: ScaleId;
  masterVolume: number;
  reverbMix: number;
  delayMix: number;
  shimmerMix: number;
  stereoWidth: number;
  reverbFreeze: boolean;
  freezeRelease: number;
  activeSceneLabel: string;
  cassetteEnabled: boolean;
  cassetteAmount: number;
  cassetteTone: number;
  cassetteWow: number;
  cassetteFlutter: number;
  cassetteHiss: number;
  cassetteAge: number;
  driftEnabled: boolean;
  driftPatches: DriftPatch[];
  organic: OrganicState;
  showOrbit: boolean;
  soundBank: SoundSlot[];
  sequences: Sequence[];
}

export interface SceneSnapshot {
  bpm: number;
  scaleId: ScaleId;
  reverbMix: number;
  delayMix: number;
  shimmerMix: number;
  stereoWidth: number;
  cassetteEnabled: boolean;
  cassetteAmount: number;
  cassetteTone: number;
  cassetteWow: number;
  cassetteFlutter: number;
  cassetteHiss: number;
  cassetteAge: number;
  driftEnabled: boolean;
  driftPatches: DriftPatch[];
  organic: OrganicState;
  sequences: Sequence[];
}

export interface UserScene {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  snapshot: SceneSnapshot;
}

export type MidiChannelParam = Exclude<ChannelDriftParam, 'pitch'>;
export type MidiGlobalParam = GlobalDriftParam | 'masterVolume' | 'bpm';
export type MidiBiosphereParam = 'master' | 'reverbSend' | OrganicSoundId;

export type MidiTarget =
  | { scope: 'channel'; channelIndex: number; param: MidiChannelParam }
  | { scope: 'global'; param: MidiGlobalParam }
  | { scope: 'biosphere'; param: MidiBiosphereParam };

export interface MidiMapping {
  id: string;
  cc: number;
  midiChannel: number; // 1..16
  deviceName?: string;
  target: MidiTarget;
}

export type MidiKeyboardMode = 'play-selected' | 'toggle-channels' | 'off';
