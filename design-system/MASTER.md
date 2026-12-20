# Aether — Celestial Resonance Vessel Design System

Generated with UI/UX Pro Max design intelligence principles for a fragile, space-age alien musical instrument.

## Architecture: 3-Zone Resonance Vessel
1. **Telemetry Crown (`.vessel-crown`)**: Floating translucent quartz bridge bar housing the optical reticle emblem, `Play All / Stop` capsule, precision `BPM` & `Metronome` telemetry, `Scale`, `Scene`, and `Space` controls.
2. **Voice Constellation Rail (`.voice-rail`)**: Curved-edge glass filament blades (`01`, `02`, …) with bespoke geometric voice sigils, independent crystal Play/Stop triggers, Preview, Mute/Solo pips, live bottom phase-sweep filaments, drag-and-drop sample binding, and `+ Manifest Voice`.
3. **Celestial Orrery (`.orrery-stage`)**: Giant interactive astrolabe centerpiece featuring 72 micro-ticks, cardinal degree telemetry (`000°–270°`), live audio-reactive waveform Star Core (click to Play All / Stop), clickable beat crystals, harmonic constellation chord lines connecting co-triggered nodes, and 30° phosphor comet trails.
4. **Alien Acoustic Sculptor (`.sculptor-panel`)**: Focused harmonic console for the active voice — 2×4 Instrument Sigil Pad Matrix + Custom Sample Port, Orbital Cycle Length Matrix (`1 · 2 · 3 · 4 · 6 · 8 · 12 · 16 · 32`), Harmonic Pitch Ribbon, Linear Beat Crystal Matrix (`1..N`), 5 vertical capillary light-tube faders (`Level`, `Decay`, `Tone`, `Reverb`, `Delay`), and horizontal Stereo Azimuth balance.

## Color Tokens
- `--bg-deep`: `#07080d` (cosmic obsidian void)
- `--bg-surface`: `rgba(15, 17, 25, 0.54)` (smoked quartz glass, `backdrop-filter: blur(22px)`)
- `--border-hairline`: `rgba(232, 224, 210, 0.10)`
- `--border-strong`: `rgba(232, 224, 210, 0.25)`
- `--text-primary`: `#f2ede4`
- `--text-secondary`: `#a9a297`
- `--text-muted`: `#787268`
- `--accent-gold`: `#e8cfa0`
- `--accent-opal`: `#9ad5d8`

## Typography & Accessibility
- Display: `Cormorant Garamond` (300, wide tracking)
- UI & Controls: `Space Grotesk` (300 / 400 / 500)
- Telemetry & Numerals: `IBM Plex Mono` (`tabular-nums`)
- Visible `:focus-visible` champagne filament rings, `aria-pressed` & `aria-label` on all controls, `@media (prefers-reduced-motion: reduce)`, zero horizontal overflow.
