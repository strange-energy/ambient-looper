# Aether — Ambient Sound Looper

An atmospheric, minimal polymetric ambient sound looper and generative Web Audio instrument — live at **[https://mellow.kim/ambient](https://mellow.kim/ambient)**.

## Features
- **Polymetric Looping**: Independent cycle lengths (`1, 2, 3, 4, 6, 8, 12, 16, 32` beats) with Euclidean rhythms, step rotation, trigger probability, and Auto-Evolve.
- **Sound Engine**: 8 click-free procedural Web Audio synths (`Crystal Glass`, `Felt Piano`, `Airy Pad`, `Plucked Harp`, `Warm Rhodes`, `Singing Bowl`, `Deep Sub Drone`, `Harmonic Breath`) plus up to **4 external custom sample slots**.
- **Per-Channel & Master Effects**: Analog vintage BBD Chorus, BPM-synced rounded Stutter, 6-parameter global Cassette Tape deck, Hall Reverb with `+12 st` Shimmer, 4-line Householder FDN Infinite Freeze, and sub-safe `120 Hz` Mid/Side Stereo Width.
- **Global Drift Matrix**: Non-destructive `STEP`/`GLIDE` modulation with configurable `SPREAD` and Link Mode, working alongside additive `Tone` and `Pan` LFOs.
- **Biosphere Nature Layer**: 6 continuously evolving organic ambience loops (`Dawn Birds`, `Canopy Rain`, `Forest Brook`, `Pine Wind`, `Ocean Tide`, `Night Field`) with independent spatial send and mix faders.
- **User Scenes & Morphing**: Save, rename, overwrite, delete, export/import `.json` scenes, and smoothly morph between scenes manually or via `4s / 8s / 16s` Auto-Morph.
- **Sanctuary / Zen Mode & Sleep Fade**: Full-viewport Celestial Orrery visualizer with drifting stardust, auto-dimming controls (`Z` / `Esc`), and a logarithmic Sleep Fade timer (`5m / 15m / 30m / 60m`).
- **Live WAV Recording & Web MIDI**: Metronome-free `AudioWorklet` stereo 16-bit PCM `.wav` recording (`R`) and hardware Web MIDI Controller support with two-phase MIDI Learn.

## Keyboard Shortcuts
- `Space` — Play / Stop all channels
- `R` — Start / Stop lossless `.wav` recording
- `M` — Toggle dry metronome click
- `Z` — Toggle Zen / Sanctuary Mode (`Esc` exits)

## Local Development
```bash
npm install
npm run dev      # http://localhost:5174/
npm run build    # type-check + production bundle under /ambient/
```

## Architecture
Aether runs **100% client-side** in the browser with zero runtime dependencies, zero backend servers, and zero uploads. User scenes and MIDI mappings persist locally in `localStorage`. Production builds deploy automatically via GitHub Actions to GitHub Pages and are served through `https://mellow.kim/ambient`.
