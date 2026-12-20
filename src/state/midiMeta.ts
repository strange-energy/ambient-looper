import { ORGANIC_CATALOG } from '../audio/organic';
import {
  ORGANIC_SOUND_IDS,
  type MidiBiosphereParam,
  type MidiChannelParam,
  type MidiGlobalParam,
  type MidiKeyboardMode,
  type MidiMapping,
  type MidiTarget,
} from '../types';
import { CHANNEL_DRIFT_META, GLOBAL_DRIFT_META } from './driftMeta';
import type { Store } from './store';

export const MIDI_STORAGE_KEY = 'aether_midi_v1';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export function midiNoteToName(midiNote: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midiNote)));
  const octave = Math.floor(clamped / 12) - 1;
  const note = NOTE_NAMES[clamped % 12];
  return `${note}${octave}`;
}

export function midiTargetKey(target: MidiTarget): string {
  if (target.scope === 'channel') {
    return `ch:${target.channelIndex}:${target.param}`;
  }
  if (target.scope === 'global') {
    return `gl:${target.param}`;
  }
  return `bio:${target.param}`;
}

export function formatMidiTargetLabel(target: MidiTarget): string {
  if (target.scope === 'channel') {
    const ch = `CH ${String(target.channelIndex + 1).padStart(2, '0')}`;
    const label = CHANNEL_DRIFT_META[target.param]?.label ?? target.param;
    return `${ch} · ${label}`;
  }
  if (target.scope === 'global') {
    if (target.param === 'masterVolume') return 'Global · Master Level';
    if (target.param === 'bpm') return 'Global · Tempo (BPM)';
    const label = GLOBAL_DRIFT_META[target.param]?.label ?? target.param;
    return `Global · ${label}`;
  }
  if (target.param === 'master') return 'Biosphere · Master Mix';
  if (target.param === 'reverbSend') return 'Biosphere · Space Send';
  const meta = ORGANIC_CATALOG.find((o) => o.id === target.param);
  return `Biosphere · ${meta?.label ?? target.param}`;
}

export function applyMidiTargetValue(store: Store, target: MidiTarget, rawNorm01: number): void {
  const norm = Math.max(0, Math.min(1, rawNorm01));

  if (target.scope === 'channel') {
    const seq = store.getState().sequences[target.channelIndex];
    if (!seq) return;
    const meta = CHANNEL_DRIFT_META[target.param];
    if (!meta) return;
    const mapped = meta.min + norm * (meta.max - meta.min);
    const rounded = Math.round(mapped * 100) / 100;
    store.updateSequence(seq.id, { [target.param]: rounded });
    return;
  }

  if (target.scope === 'global') {
    if (target.param === 'bpm') {
      store.setBpm(Math.round(30 + norm * 170));
      return;
    }
    if (target.param === 'masterVolume') {
      store.setMasterParams({ masterVolume: Math.round(norm * 100) / 100 });
      return;
    }
    if (target.param === 'stereoWidth') {
      store.setMasterParams({ stereoWidth: Math.round(norm * 150) / 100 });
      return;
    }
    store.setMasterParams({ [target.param]: Math.round(norm * 100) / 100 });
    return;
  }

  if (target.param === 'master') {
    store.setOrganicMaster(Math.round(norm * 100) / 100);
    return;
  }
  if (target.param === 'reverbSend') {
    store.setOrganicReverb(Math.round(norm * 100) / 100);
    return;
  }
  store.setOrganicLevel(target.param, Math.round(norm * 100) / 100);
}

export interface PersistedMidiConfig {
  mappings: MidiMapping[];
  keyboardMode: MidiKeyboardMode;
}

const VALID_BIOSPHERE_PARAMS = new Set<string>(['master', 'reverbSend', ...ORGANIC_SOUND_IDS]);
const VALID_GLOBAL_PARAMS = new Set<string>([
  'masterVolume',
  'bpm',
  ...Object.keys(GLOBAL_DRIFT_META),
]);
const VALID_CHANNEL_PARAMS = new Set<string>(
  Object.keys(CHANNEL_DRIFT_META).filter((k) => k !== 'pitch')
);

function sanitizeTarget(raw: unknown): MidiTarget | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    obj.scope === 'channel' &&
    typeof obj.channelIndex === 'number' &&
    Number.isInteger(obj.channelIndex) &&
    obj.channelIndex >= 0 &&
    obj.channelIndex < 32 &&
    typeof obj.param === 'string' &&
    VALID_CHANNEL_PARAMS.has(obj.param)
  ) {
    return {
      scope: 'channel',
      channelIndex: obj.channelIndex,
      param: obj.param as MidiChannelParam,
    };
  }
  if (obj.scope === 'global' && typeof obj.param === 'string' && VALID_GLOBAL_PARAMS.has(obj.param)) {
    return {
      scope: 'global',
      param: obj.param as MidiGlobalParam,
    };
  }
  if (
    obj.scope === 'biosphere' &&
    typeof obj.param === 'string' &&
    VALID_BIOSPHERE_PARAMS.has(obj.param)
  ) {
    return {
      scope: 'biosphere',
      param: obj.param as MidiBiosphereParam,
    };
  }
  return null;
}

export function loadMidiConfig(): PersistedMidiConfig {
  const fallback: PersistedMidiConfig = { mappings: [], keyboardMode: 'play-selected' };
  try {
    const raw = window.localStorage.getItem(MIDI_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedMidiConfig>;
    const keyboardMode: MidiKeyboardMode =
      parsed.keyboardMode === 'play-selected' ||
      parsed.keyboardMode === 'toggle-channels' ||
      parsed.keyboardMode === 'off'
        ? parsed.keyboardMode
        : 'play-selected';

    const mappings: MidiMapping[] = [];
    const seenTargets = new Set<string>();
    const seenCCs = new Set<string>();

    if (Array.isArray(parsed.mappings)) {
      for (let i = 0; i < parsed.mappings.length; i++) {
        const item = parsed.mappings[i] as Partial<MidiMapping> | undefined;
        if (!item) continue;
        if (typeof item.cc !== 'number' || item.cc < 0 || item.cc > 127) continue;
        if (typeof item.midiChannel !== 'number' || item.midiChannel < 1 || item.midiChannel > 16) {
          continue;
        }
        const target = sanitizeTarget(item.target);
        if (!target) continue;
        const tKey = midiTargetKey(target);
        const ccKey = `${item.midiChannel}:${Math.round(item.cc)}`;
        if (seenTargets.has(tKey) || seenCCs.has(ccKey)) continue;
        seenTargets.add(tKey);
        seenCCs.add(ccKey);
        mappings.push({
          id: typeof item.id === 'string' && item.id ? item.id : `mm-${Date.now()}-${i}`,
          cc: Math.round(item.cc),
          midiChannel: Math.round(item.midiChannel),
          deviceName: typeof item.deviceName === 'string' ? item.deviceName : undefined,
          target,
        });
      }
    }

    return { mappings, keyboardMode };
  } catch {
    return fallback;
  }
}

export function saveMidiConfig(config: PersistedMidiConfig): void {
  try {
    window.localStorage.setItem(MIDI_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}
