import type { OrganicSoundId, SynthVoiceId } from '../types';

export const icons = {
  play: `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5L8 5.5z"/></svg>`,
  stop: `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="1.8"/></svg>`,
  metronome: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l6.5 16.5a1 1 0 0 1-.93 1.35H6.43a1 1 0 0 1-.93-1.35L12 3z"/><path d="M12 16l4-7.5"/><circle cx="12" cy="16" r="1.1" fill="currentColor"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  audition: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="12" r="2.2"/><path d="M13 8.5a5 5 0 0 1 0 7"/><path d="M16.5 6a8.5 8.5 0 0 1 0 12"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="10" height="10" rx="2"/><path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6.5h16M9 6.5V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M18 6.5l-.9 13a2 2 0 0 1-2 1.85H8.9a2 2 0 0 1-2-1.85L6 6.5"/></svg>`,
  upload: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15.5V4.5M7.5 9l4.5-4.5L16.5 9"/><path d="M4.5 17v1.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V17"/></svg>`,
  space: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.7 4.3L18 9l-4.3 1.7L12 15l-1.7-4.3L6 9l4.3-1.7L12 3z"/><circle cx="18.5" cy="17.5" r="1.5"/></svg>`,
  samplePort: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8" stroke-dasharray="2.5 2.5"/><path d="M7.5 12h2l1.4-3.5 2.2 7 1.4-3.5h2"/></svg>`,
  close: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  restore: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
  cassette: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5.5" width="19" height="13" rx="2.2"/><circle cx="8" cy="11.5" r="2"/><circle cx="16" cy="11.5" r="2"/><path d="M10 11.5h4"/><path d="M6.5 18.5l1.2-3h8.6l1.2 3"/></svg>`,
  drift: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12c2.2-4 4.4-4 6.6 0s4.4 4 6.6 0 2.8-2.8 4.8-1"/><circle cx="12" cy="6" r="1.3" fill="currentColor" opacity="0.65"/><circle cx="16" cy="18" r="1.3" fill="currentColor" opacity="0.65"/></svg>`,
  biosphere: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" opacity="0.5"/><path d="M12 18V7.5"/><path d="M12 13.5c-3 0-4.5-1.8-4.5-4.2 2.4 0 4.5 1.5 4.5 4.2z"/><path d="M12 11c2.8 0 4.5-1.6 4.5-3.8-2.4 0-4.5 1.3-4.5 3.8z"/></svg>`,
  scenes: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="4.5" width="7" height="7" rx="1.5" opacity="0.72"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" opacity="0.72"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" opacity="0.48"/></svg>`,
  save: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4.5h11l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V6A1.5 1.5 0 0 1 5 4.5z"/><path d="M8 4.5v5h7v-5"/><rect x="7.5" y="13.5" width="9" height="7" rx="1"/></svg>`,
  download: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.5v11M7.5 11l4.5 4.5L16.5 11"/><path d="M4.5 17.5V19a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-1.5"/></svg>`,
  zen: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/><circle cx="12" cy="12" r="2.2" opacity="0.65"/></svg>`,
  freeze: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/><path d="M9.5 5.2L12 7.2l2.5-2M9.5 18.8L12 16.8l2.5 2" opacity="0.7"/></svg>`,
  timer: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 1.8M9.5 2.8h5"/></svg>`,
  record: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><circle cx="12" cy="12" r="8" opacity="0.7"/><circle cx="12" cy="12" r="3.6" fill="currentColor"/></svg>`,
  midi: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="7.5" cy="12" r="0.9" fill="currentColor"/><circle cx="9.4" cy="8.5" r="0.9" fill="currentColor"/><circle cx="12" cy="7.5" r="0.9" fill="currentColor"/><circle cx="14.6" cy="8.5" r="0.9" fill="currentColor"/><circle cx="16.5" cy="12" r="0.9" fill="currentColor"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14"/><circle cx="9" cy="7" r="2" fill="#121622"/><circle cx="15" cy="12" r="2" fill="#121622"/><circle cx="10" cy="17" r="2" fill="#121622"/></svg>`,
  morph: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6.5" cy="12" r="3"/><circle cx="17.5" cy="12" r="3"/><path d="M9.5 12h5"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/></svg>`,
  eyeOff: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 10.6a2.6 2.6 0 0 0 2.8 2.8"/><path d="M6.2 6.8C4 8.5 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.9 0 3.6-.5 5-1.3"/><path d="M14.2 5.9A9.5 9.5 0 0 1 21.5 12s-1 2-3.2 4"/></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`,
  chevronUp: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>`,
};

/**
 * 6 delicate thin-stroke botanical glyphs — one per Biosphere organic sound layer.
 */
export const organicSigils: Record<OrganicSoundId, string> = {
  birds: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 14c2.8-4 5.5-4 8.5-.6 3-3.4 5.7-3.4 8.5.6"/><path d="M7.5 8.5c1.5-2 3-2 4.5-.3 1.5-1.7 3-1.7 4.5.3" opacity="0.65"/></svg>`,
  rain: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true"><path d="M7.5 5.5L5.5 11.5M12.5 4.5l-2 7M17.5 6.5l-2 6"/><path d="M6.5 15.5l-1.2 3M11.5 14.5l-1.2 3.5M16.5 16l-1.2 2.8" opacity="0.7"/></svg>`,
  brook: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true"><path d="M3 8.5c3-2.5 6-2.5 9 0s6 2.5 9 0"/><path d="M3 13c3-2.5 6-2.5 9 0s6 2.5 9 0" opacity="0.75"/><path d="M4.5 17.5c2.5-2 5-2 7.5 0s5 2 7.5 0" opacity="0.5"/></svg>`,
  wind: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true"><path d="M3.5 9.5h11.5a2.3 2.3 0 1 0-2.3-2.3"/><path d="M3 13.5h14.5a2.3 2.3 0 1 1-2.3 2.3" opacity="0.75"/><path d="M5.5 17.5h6.5" opacity="0.5"/></svg>`,
  waves: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true"><path d="M3 14.5c2.5-5 7-7 10.5-3.5 1.8 1.8 1.2 3.5-1 3.5"/><path d="M3 18.5c4-2 8-2 12 0s4 1.5 6-.5" opacity="0.65"/></svg>`,
  crickets: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true"><path d="M13.5 4.5a6.5 6.5 0 1 0 6 8.8 5 5 0 0 1-6-8.8z"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" opacity="0.75"/><path d="M6.5 18.5c3.5-1.5 7.5-1.5 11 0" opacity="0.55"/></svg>`,
};

/**
 * 8 delicate thin-stroke geometric alien acoustic glyphs — one per ambient synth voice.
 */
export const voiceSigils: Record<SynthVoiceId, string> = {
  // Crystal Glass: diamond prism inside fine circle
  glass: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" opacity="0.45"/><path d="M12 4.5L17.5 12 12 19.5 6.5 12 12 4.5z"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>`,

  // Felt Piano: suspended harmonic chord bars inside curved arc
  feltPiano: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" aria-hidden="true"><path d="M4.5 16.5a8.5 8.5 0 0 1 15 0" opacity="0.5"/><path d="M8 10v7M12 7.5v9.5M16 10v7"/><circle cx="12" cy="5" r="1" fill="currentColor"/></svg>`,

  // Airy Pad: overlapping celestial ellipse clouds
  airyPad: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.15" aria-hidden="true"><ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(-24 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(24 12 12)" opacity="0.65"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/></svg>`,

  // Plucked Harp: arched lyre curve with fine vibrating strings
  harp: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" aria-hidden="true"><path d="M6 19C6 10 10.5 5 18 5c-1.5 5-2 10-2 14H6z"/><path d="M9.5 9.5v9.5M12.5 7v12" opacity="0.7"/></svg>`,

  // Warm Rhodes: tuning fork bell over sine ripple
  rhodes: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" aria-hidden="true"><path d="M8.5 5v5.5a3.5 3.5 0 0 0 7 0V5"/><path d="M12 14v5.5"/><path d="M5 17.5c2-1.8 4.5-1.8 7 0s5 1.8 7 0" opacity="0.55"/></svg>`,

  // Singing Bowl: resonant hemisphere with triple overtone halo
  singingBowl: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" aria-hidden="true"><path d="M5 12a7 7 0 0 0 14 0H5z"/><path d="M8 7.5a5 5 0 0 1 8 0" opacity="0.6"/><path d="M10 4.8a3 3 0 0 1 4 0" opacity="0.45"/><path d="M9 20h6"/></svg>`,

  // Deep Sub Drone: nested planetary gravity well
  subDrone: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.15" aria-hidden="true"><circle cx="12" cy="12" r="8.5" opacity="0.4"/><circle cx="12" cy="12" r="5" opacity="0.75"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><path d="M3.5 12h3M17.5 12h3" opacity="0.5"/></svg>`,

  // Harmonic Breath: twin phase-shifted air waves
  windBreath: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" aria-hidden="true"><path d="M3.5 9.5c2.8-3 5.7-3 8.5 0s5.7 3 8.5 0"/><path d="M3.5 14.5c2.8-3 5.7-3 8.5 0s5.7 3 8.5 0" opacity="0.6"/></svg>`,
};
