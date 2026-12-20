import type { ScaleId } from '../types';

export interface ScaleDefinition {
  id: ScaleId;
  label: string;
  rootOffset: number;
  notes: string[];
}

export const PALETTE_COLORS: readonly string[] = [
  '#e8cfa0', // champagne filament
  '#9ad5d8', // pale phosphor opal
  '#d4b5e8', // moonlit lavender
  '#a7d7b8', // seafoam quartz
  '#eab7b3', // rose quartz
  '#a8c2e8', // celestial blue
  '#e4ded4', // warm ivory
  '#c8d6a8', // lichen glass
];

const NOTE_OFFSETS: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

const CHROMATIC_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

function buildChromaticNotes(): string[] {
  const result: string[] = [];
  for (let octave = 2; octave <= 5; octave++) {
    for (const name of CHROMATIC_NAMES) {
      result.push(`${name}${octave}`);
    }
  }
  result.push('C6');
  return result;
}

function buildScaleNotes(
  pitchClasses: readonly string[],
  minOct = 2,
  maxOct = 5
): string[] {
  const result: string[] = [];
  for (let oct = minOct; oct <= maxOct; oct++) {
    for (const pc of pitchClasses) {
      result.push(`${pc}${oct}`);
    }
  }
  return result;
}

export const ALL_NOTES: readonly string[] = buildChromaticNotes();

export const SCALES: Record<ScaleId, ScaleDefinition> = {
  'c-lydian': {
    id: 'c-lydian',
    label: 'C Lydian',
    rootOffset: 0,
    notes: buildScaleNotes(['C', 'D', 'E', 'F#', 'G', 'A', 'B']),
  },
  'd-minor9': {
    id: 'd-minor9',
    label: 'D Minor 9',
    rootOffset: 2,
    notes: buildScaleNotes(['C', 'D', 'E', 'F', 'G', 'A']),
  },
  'f-major-pent': {
    id: 'f-major-pent',
    label: 'F Major Pentatonic',
    rootOffset: 5,
    notes: buildScaleNotes(['C', 'D', 'F', 'G', 'A']),
  },
  'a-aeolian': {
    id: 'a-aeolian',
    label: 'A Aeolian',
    rootOffset: 9,
    notes: buildScaleNotes(['C', 'D', 'E', 'F', 'G', 'A', 'B']),
  },
  'g-major': {
    id: 'g-major',
    label: 'G Major',
    rootOffset: 7,
    notes: buildScaleNotes(['C', 'D', 'E', 'F#', 'G', 'A', 'B']),
  },
  chromatic: {
    id: 'chromatic',
    label: 'Chromatic',
    rootOffset: 0,
    notes: [...ALL_NOTES],
  },
};

export const SCALE_LIST: readonly ScaleDefinition[] = [
  SCALES['c-lydian'],
  SCALES['d-minor9'],
  SCALES['f-major-pent'],
  SCALES['a-aeolian'],
  SCALES['g-major'],
  SCALES.chromatic,
];

/**
 * Convert a scientific pitch notation string (e.g. "C4", "F#3", "Bb2") to MIDI number.
 */
export function noteToMidi(note: string): number {
  const match = /^([A-G][#b]?)(-?\d+)$/.exec(note.trim());
  if (!match) return 60; // fallback C4
  const [, pitchClass, octStr] = match;
  const semitone = NOTE_OFFSETS[pitchClass] ?? 0;
  const octave = parseInt(octStr, 10);
  return (octave + 1) * 12 + semitone;
}

/**
 * Convert a note name to frequency in Hz (A4 = 440Hz).
 */
export function noteToFreq(note: string): number {
  const midi = noteToMidi(note);
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Pick a pleasing, non-clashing note from the active scale for a newly added sequence.
 */
export function pickNextHarmoniousNote(scaleId: ScaleId, existingCount: number): string {
  const scale = SCALES[scaleId] ?? SCALES['c-lydian'];
  const midNotes = scale.notes.filter((n) => {
    const midi = noteToMidi(n);
    return midi >= 48 && midi <= 81; // C3 to A5
  });
  const pool = midNotes.length > 0 ? midNotes : scale.notes;
  // Spread selections across consonant intervals rather than adjacent semitones
  const strideIndices = [0, 4, 2, 6, 1, 5, 3, 7];
  const idx = strideIndices[existingCount % strideIndices.length] % pool.length;
  return pool[idx];
}

export function isNoteInScale(note: string, scaleId: ScaleId): boolean {
  if (scaleId === 'chromatic') return true;
  return SCALES[scaleId].notes.includes(note);
}

/**
 * Snap any note to the nearest pitch strictly inside `scaleId`.
 */
export function snapNoteToScale(note: string, scaleId: ScaleId): string {
  const scale = SCALES[scaleId] ?? SCALES['c-lydian'];
  if (scaleId === 'chromatic' || scale.notes.includes(note)) {
    return note;
  }
  const targetMidi = noteToMidi(note);
  let bestNote = scale.notes[0] ?? 'C4';
  let bestDist = Infinity;
  for (const candidate of scale.notes) {
    const dist = Math.abs(noteToMidi(candidate) - targetMidi);
    if (dist < bestDist) {
      bestDist = dist;
      bestNote = candidate;
    }
  }
  return bestNote;
}

/**
 * Return the scientific pitch octave integer (e.g. "C4" -> 4).
 */
export function noteOctave(note: string): number {
  return Math.floor(noteToMidi(note) / 12) - 1;
}

/**
 * Pick a random note strictly within the given scale centered on `anchorNote`
 * within ±(`spread * 24`) semitones (min ±3 st), preferring smooth step motion.
 */
export function pickRandomScaleNoteBySpread(
  scaleId: ScaleId,
  anchorNote: string,
  previousNote: string | null,
  spread: number
): string {
  const scale = SCALES[scaleId] ?? SCALES['c-lydian'];
  const safeAnchor = snapNoteToScale(anchorNote, scaleId);
  const anchorMidi = noteToMidi(safeAnchor);
  const sp = Math.max(0.05, Math.min(1, spread));
  const halfSemitones = Math.max(3, Math.round(sp * 24));

  let candidates = scale.notes.filter(
    (n) => Math.abs(noteToMidi(n) - anchorMidi) <= halfSemitones
  );
  if (candidates.length === 0) {
    candidates = scale.notes;
  }

  if (previousNote && candidates.length > 1) {
    const filtered = candidates.filter((n) => n !== previousNote);
    if (filtered.length > 0) candidates = filtered;
  }

  if (previousNote && candidates.length > 1) {
    const prevMidi = noteToMidi(previousNote);
    const near = candidates.filter((n) => Math.abs(noteToMidi(n) - prevMidi) <= 7);
    if (near.length > 0 && Math.random() < 0.7) {
      return near[Math.floor(Math.random() * near.length)];
    }
  }

  return candidates[Math.floor(Math.random() * candidates.length)];
}

/**
 * Pick a scale-aligned semitone transposition offset within ±(`spread * 12`) semitones
 * for custom audio samples.
 */
export function pickRandomScaleSemitoneBySpread(
  scaleId: ScaleId,
  anchorSemitones: number,
  previousSemitones: number | null,
  spread: number
): number {
  const scale = SCALES[scaleId] ?? SCALES['c-lydian'];
  const rootMod = scale.rootOffset;
  const scalePitchClasses = new Set(
    scale.notes.map((n) => (((noteToMidi(n) - rootMod) % 12) + 12) % 12)
  );
  const sp = Math.max(0.05, Math.min(1, spread));
  const maxDelta = Math.max(2, Math.round(sp * 12));

  let candidates: number[] = [];
  for (let st = -12; st <= 12; st++) {
    if (Math.abs(st - anchorSemitones) > maxDelta) continue;
    const relPc = (((st - anchorSemitones) % 12) + 12) % 12;
    if (scalePitchClasses.has(relPc)) {
      candidates.push(st);
    }
  }
  if (candidates.length === 0) {
    candidates = [anchorSemitones];
  }
  if (previousSemitones !== null && candidates.length > 1) {
    const filtered = candidates.filter((s) => s !== previousSemitones);
    if (filtered.length > 0) candidates = filtered;
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}
