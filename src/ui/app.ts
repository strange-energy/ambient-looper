import { AmbientAudioEngine } from '../audio/engine';
import { MidiManager } from '../audio/midi';
import { SYNTH_CATALOG } from '../audio/synths';
import { SCALE_LIST } from '../music/scales';
import {
  computeSpreadBounds,
  driftTargetKey,
  getDriftParamMeta,
} from '../state/driftMeta';
import {
  applyMidiTargetValue,
  formatMidiTargetLabel,
  loadMidiConfig,
  midiNoteToName,
  midiTargetKey,
  saveMidiConfig,
} from '../state/midiMeta';
import {
  captureSnapshot,
  morphSnapshots,
  presetToSnapshot,
} from '../state/morph';
import { PRESETS } from '../state/presets';
import { Store } from '../state/store';
import {
  ORGANIC_SOUND_IDS,
  type BeatLength,
  type ChannelDriftParam,
  type DriftTarget,
  type GlobalDriftParam,
  type MidiBiosphereParam,
  type MidiChannelParam,
  type MidiGlobalParam,
  type MidiKeyboardMode,
  type MidiMapping,
  type MidiTarget,
  type OrganicSoundId,
  type ScaleId,
  type SceneSnapshot,
} from '../types';
import { BiospherePanel } from './biospherePanel';
import { DriftPopover } from './driftPopover';
import { icons } from './icons';
import { MidiPopover } from './midiPopover';
import { MorphPanel } from './morphPanel';
import { OrbitCanvas } from './orbitCanvas';
import { ScenePopover } from './scenePopover';
import { SculptorPanel } from './sculptorPanel';
import { TooltipManager } from './tooltipManager';
import { VoiceRail } from './voiceRail';

interface GlobalSliderRef {
  param: GlobalDriftParam;
  row: HTMLElement;
  slider: HTMLInputElement;
  valEl: HTMLElement;
  spreadBar: HTMLElement;
  ghostBead: HTMLElement;
  max: number;
}

const SLEEP_OPTIONS = [0, 5, 15, 30, 60] as const;

export class AmbientApp {
  private root: HTMLElement;
  private store: Store;
  private engine: AmbientAudioEngine;
  private orbitCanvas: OrbitCanvas | null = null;
  private voiceRail!: VoiceRail;
  private sculptorPanel!: SculptorPanel;
  private biospherePanel!: BiospherePanel;
  private organicLoading = new Set<OrganicSoundId>();
  private rafId: number | null = null;

  // View toggle state (Sanctuary-first default)
  private studioOpen = false;
  private biosphereOpen = false;
  private morphOpen = false;
  private transportOpen = true;
  private uiHidden = false;

  // Header & Stage UI refs
  private studioToggleBtn!: HTMLButtonElement;
  private bioToggleBtn!: HTMLButtonElement;
  private bioLiveDot!: HTMLElement;
  private morphBtn!: HTMLButtonElement;
  private morphBadge!: HTMLElement;
  private hideUiBtn!: HTMLButtonElement;
  private restoreUiBtn!: HTMLButtonElement;
  private transportDock!: HTMLElement;
  private transportTrigger!: HTMLButtonElement;
  private transportTrigDot!: HTMLElement;
  private transportTrigLabel!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private recBtn!: HTMLButtonElement;
  private recLabelEl!: HTMLElement;
  private recTimer: number | null = null;
  private metroBtn!: HTMLButtonElement;
  private metroLed!: HTMLElement;
  private bpmValueEl!: HTMLElement;
  private bpmSlider!: HTMLInputElement;
  private scaleSelect!: HTMLSelectElement;
  private scenePopoverEl!: HTMLElement;
  private scenePopover!: ScenePopover;
  private sceneBtn!: HTMLButtonElement;
  private sceneBtnLabel!: HTMLElement;
  private morphPanel!: MorphPanel;
  private orbitStatusEl!: HTMLElement;
  private morphKeyA = 'current';
  private morphKeyB = '';
  private morphSnapA: SceneSnapshot | null = null;
  private morphSnapB: SceneSnapshot | null = null;
  private morphLabelA = '';
  private morphLabelB = '';
  private morphProgress = 0;
  private autoMorphRaf: number | null = null;
  private autoMorphStartMs = 0;
  private autoMorphDurationMs = 4000;
  private autoMorphStartT = 0;
  private autoMorphTargetT = 1;
  private leftConsoleEl!: HTMLElement;
  private spacePopover!: HTMLElement;
  private spaceBtn!: HTMLButtonElement;
  private spaceFreezeLed!: HTMLElement;
  private spaceSleepBadge!: HTMLElement;
  private freezeBtn!: HTMLButtonElement;
  private freezeReleaseSlider!: HTMLInputElement;
  private freezeReleaseValEl!: HTMLElement;
  private sleepButtons: Array<{ mins: number; btn: HTMLButtonElement }> = [];
  private sleepDurationMin = 0;
  private sleepEndMs: number | null = null;
  private sleepInterval: number | null = null;
  private lastSleepDisplay = '';
  private tapePopover!: HTMLElement;
  private tapeBtn!: HTMLButtonElement;
  private tapePowerBtn!: HTMLButtonElement;
  private driftPopoverEl!: HTMLElement;
  private driftPopover!: DriftPopover;
  private driftBtn!: HTMLButtonElement;
  private driftCountBadge!: HTMLElement;
  private driftLinkBanner!: HTMLElement;
  private isDriftLinking = false;
  private midiManager!: MidiManager;
  private midiPopoverEl!: HTMLElement;
  private midiPopover!: MidiPopover;
  private midiBtn!: HTMLButtonElement;
  private midiCountBadge!: HTMLElement;
  private midiLed!: HTMLElement;
  private midiLedTimer: number | null = null;
  private midiLearnBanner!: HTMLElement;
  private midiLearnText!: HTMLElement;
  private midiMappings: MidiMapping[] = [];
  private midiKeyboardMode: MidiKeyboardMode = 'play-selected';
  private midiLearnPhase: 'off' | 'pick-target' | 'await-cc' = 'off';
  private pendingMidiTarget: MidiTarget | null = null;
  private masterSliderRef: { slider: HTMLInputElement; valEl: HTMLElement } | null = null;
  private globalSliderRefs = new Map<GlobalDriftParam, GlobalSliderRef>();
  private toastEl!: HTMLElement;
  private toastTimer: number | null = null;

  // Tap tempo timestamps
  private tapTimes: number[] = [];

  // Selection & visual playback state
  private selectedSequenceId: string | null = null;
  private lastBeatTime = 0;
  private hasVisualBeat = false;
  private sequenceSteps = new Map<string, number>();

  constructor(root: HTMLElement) {
    this.root = root;
    this.store = new Store();
    this.engine = new AmbientAudioEngine();
    this.engine.setOnCycleEvolve((seqId) => {
      this.store.evolveSequenceSteps(seqId, false);
      if (seqId === this.selectedSequenceId) {
        this.sculptorPanel.flashMutated();
      }
    });
    this.engine.setOnOrganicLoadingChange((loading) => {
      this.organicLoading = loading;
      this.biospherePanel.sync(this.store.getState().organic, loading);
    });

    this.selectedSequenceId = this.store.getState().sequences[0]?.id ?? null;
    const altPreset =
      PRESETS.find((p) => p.label !== this.store.getState().activeSceneLabel) ?? PRESETS[0];
    this.morphKeyA = 'current';
    this.morphKeyB = `preset:${altPreset.id}`;

    this.buildShell();
    new TooltipManager();
    this.bindKeyboardShortcuts();

    this.store.subscribe((state) => {
      this.engine.syncState(state);
      this.syncUI();
    });

    this.applyViewClasses();
    this.engine.syncState(this.store.getState());
    this.syncUI();
    this.startAnimationLoop();
  }

  private buildShell(): void {
    this.root.innerHTML = `
      <div class="vessel-shell">
        <header class="vessel-crown">
          <div class="brand">
            <span class="brand-orb" aria-hidden="true"></span>
            <div class="brand-text">
              <span class="brand-name">AETHER</span>
              <span class="brand-sub">Sanctuary · Sector IV</span>
            </div>
          </div>

          <div class="view-toggles" role="group" aria-label="Workspace panels">
            <button type="button" class="ghost-btn view-toggle-btn" id="studio-toggle-btn" title="Toggle Studio console (S)" aria-pressed="false">
              ${icons.sliders}
              <span>Studio</span>
            </button>
            <button type="button" class="ghost-btn view-toggle-btn" id="bio-toggle-btn" title="Toggle Biosphere wing (B)" aria-pressed="false">
              <span class="bio-live-dot" id="bio-live-dot" hidden></span>
              ${icons.biosphere}
              <span>Biosphere</span>
            </button>
            <button type="button" class="ghost-btn view-toggle-btn" id="morph-btn" title="Scene Morph crossfader (X)" aria-pressed="false">
              ${icons.morph}
              <span>Morph</span>
              <span class="scene-morph-badge" id="morph-badge" hidden>0%</span>
            </button>
          </div>

          <div class="header-right">
            <label class="header-select-wrap" title="Harmonic scale">
              <span class="header-label">Scale</span>
              <select class="minimal-select" id="scale-select"></select>
            </label>

            <div class="popover-anchor">
              <button type="button" class="ghost-btn scene-btn" id="scene-btn" title="Load or save scenes" aria-expanded="false">
                ${icons.scenes}
                <span class="scene-btn-label" id="scene-btn-label">Glass Horizon</span>
              </button>
              <div class="scene-popover" id="scene-popover" hidden></div>
            </div>

            <div class="popover-anchor">
              <button type="button" class="ghost-btn drift-btn" id="drift-btn" title="Modulation Drift matrix" aria-pressed="false" aria-expanded="false">
                <span class="drift-led"></span>
                ${icons.drift}
                <span>Drift</span>
                <span class="drift-count-badge" id="drift-count-badge" hidden>0</span>
              </button>
              <div class="drift-popover" id="drift-popover" hidden></div>
            </div>

            <div class="popover-anchor">
              <button type="button" class="ghost-btn midi-btn" id="midi-btn" title="MIDI controller & learn" aria-pressed="false" aria-expanded="false">
                <span class="midi-led" id="midi-led"></span>
                ${icons.midi}
                <span>MIDI</span>
                <span class="midi-count-badge" id="midi-count-badge" hidden>0</span>
              </button>
              <div class="midi-popover" id="midi-popover" hidden></div>
            </div>

            <div class="popover-anchor">
              <button type="button" class="ghost-btn tape-btn" id="tape-btn" title="Cassette tape warmth" aria-pressed="false" aria-expanded="false">
                <span class="tape-led"></span>
                ${icons.cassette}
                <span>Tape</span>
              </button>
              <div class="tape-popover" id="tape-popover" hidden></div>
            </div>

            <div class="popover-anchor">
              <button type="button" class="ghost-btn space-btn" id="space-btn" title="Reverb, shimmer & sleep" aria-expanded="false">
                <span class="space-freeze-led" id="space-freeze-led" hidden></span>
                ${icons.space}
                <span>Space</span>
                <span class="sleep-countdown-pill" id="space-sleep-badge" hidden></span>
              </button>
              <div class="space-popover" id="space-popover" hidden></div>
            </div>

            <button type="button" class="ghost-btn hide-ui-btn" id="hide-ui-btn" title="Pure Sanctuary view (H)" aria-label="Hide all UI">
              ${icons.eyeOff}
            </button>
          </div>
        </header>

        <div class="drift-link-banner" id="drift-link-banner" hidden>
          <span><strong>LINK MODE</strong> — Click any slider, fader, or Pitch to attach Drift</span>
          <button type="button" class="drift-link-cancel" id="drift-link-cancel">Cancel (Esc)</button>
        </div>

        <div class="midi-learn-banner" id="midi-learn-banner" hidden>
          <span id="midi-learn-text"><strong>MIDI LEARN</strong> — Click any slider, fader, or Biosphere control</span>
          <button type="button" class="drift-link-cancel" id="midi-learn-cancel">Cancel (Esc)</button>
        </div>

        <main class="vessel-stage" id="vessel-stage">
          <div class="left-console" id="left-console"></div>

          <div class="right-stage" id="right-stage">
            <section class="orrery-stage" id="orrery-stage" aria-label="Celestial Orrery">
              <div class="orrery-header">
                <span>CELESTIAL ORRERY</span>
                <span class="orrery-tip">CLICK NODES TO TOGGLE · CORE PLAYS ALL</span>
              </div>
              <div class="orrery-canvas-wrap" id="orrery-canvas-wrap">
                <canvas id="orbit-canvas"></canvas>
              </div>
              <div class="orbit-caption">
                <span>ORBITAL PHASE</span>
                <span class="orbit-hint" id="orbit-status">0 / 0 ACTIVE</span>
              </div>
            </section>
          </div>
        </main>

        <!-- Cubase-style Floating Footer Transport Bar -->
        <div class="transport-dock" id="transport-dock" role="toolbar" aria-label="Transport bar">
          <button type="button" class="play-btn" id="play-btn" title="Play / Stop all sounds (Space)" aria-pressed="false">
            <span class="play-icon">${icons.play}</span>
            <span class="play-label">Play All</span>
          </button>

          <button type="button" class="rec-btn" id="rec-btn" title="Record WAV audio (R)" aria-pressed="false">
            <span class="rec-dot" aria-hidden="true"></span>
            <span class="rec-label" id="rec-label">Rec</span>
          </button>

          <div class="bpm-group" data-midi-scope="global" data-midi-param="bpm">
            <button type="button" class="step-btn" id="bpm-dec" title="Slower tempo" aria-label="Decrease BPM">−</button>
            <div class="bpm-readout">
              <span class="bpm-value" id="bpm-value">74</span>
              <span class="bpm-unit">BPM</span>
            </div>
            <button type="button" class="step-btn" id="bpm-inc" title="Faster tempo" aria-label="Increase BPM">+</button>
            <input type="range" class="bpm-slider" id="bpm-slider" min="30" max="200" step="1" title="Tempo BPM" aria-label="Tempo slider" />
            <button type="button" class="tap-btn" id="tap-btn" title="Tap tempo">Tap</button>
          </div>

          <button type="button" class="metro-btn" id="metro-btn" title="Metronome click (M)" aria-pressed="false">
            <span class="metro-led" id="metro-led"></span>
            ${icons.metronome}
            <span>Click</span>
          </button>

          <button type="button" class="transport-hide-btn" id="transport-hide-btn" title="Hide transport bar (T)" aria-label="Hide transport bar">
            ${icons.chevronDown}
          </button>
        </div>

        <button type="button" class="transport-trigger" id="transport-trigger" hidden title="Show transport bar (T)">
          <span class="transport-trig-dot" id="transport-trig-dot" hidden></span>
          ${icons.chevronUp}
          <span id="transport-trig-label">Transport</span>
        </button>

        <button type="button" class="restore-ui-btn" id="restore-ui-btn" hidden title="Show interface (H)">
          ${icons.eye}
          <span>Show UI</span>
        </button>

        <div class="toast" id="toast" role="status" aria-live="polite" hidden></div>
      </div>
    `;

    this.studioToggleBtn = this.root.querySelector('#studio-toggle-btn')!;
    this.bioToggleBtn = this.root.querySelector('#bio-toggle-btn')!;
    this.bioLiveDot = this.root.querySelector('#bio-live-dot')!;
    this.morphBtn = this.root.querySelector('#morph-btn')!;
    this.morphBadge = this.root.querySelector('#morph-badge')!;
    this.hideUiBtn = this.root.querySelector('#hide-ui-btn')!;
    this.restoreUiBtn = this.root.querySelector('#restore-ui-btn')!;
    this.transportDock = this.root.querySelector('#transport-dock')!;
    this.transportTrigger = this.root.querySelector('#transport-trigger')!;
    this.transportTrigDot = this.root.querySelector('#transport-trig-dot')!;
    this.transportTrigLabel = this.root.querySelector('#transport-trig-label')!;
    this.playBtn = this.root.querySelector('#play-btn')!;
    this.recBtn = this.root.querySelector('#rec-btn')!;
    this.recLabelEl = this.root.querySelector('#rec-label')!;
    this.metroBtn = this.root.querySelector('#metro-btn')!;
    this.metroLed = this.root.querySelector('#metro-led')!;
    this.bpmValueEl = this.root.querySelector('#bpm-value')!;
    this.bpmSlider = this.root.querySelector('#bpm-slider')!;
    this.scaleSelect = this.root.querySelector('#scale-select')!;
    this.scenePopoverEl = this.root.querySelector('#scene-popover')!;
    this.sceneBtn = this.root.querySelector('#scene-btn')!;
    this.sceneBtnLabel = this.root.querySelector('#scene-btn-label')!;
    this.orbitStatusEl = this.root.querySelector('#orbit-status')!;
    this.leftConsoleEl = this.root.querySelector('#left-console')!;
    this.spacePopover = this.root.querySelector('#space-popover')!;
    this.spaceBtn = this.root.querySelector('#space-btn')!;
    this.spaceFreezeLed = this.root.querySelector('#space-freeze-led')!;
    this.spaceSleepBadge = this.root.querySelector('#space-sleep-badge')!;
    this.tapePopover = this.root.querySelector('#tape-popover')!;
    this.tapeBtn = this.root.querySelector('#tape-btn')!;
    this.driftPopoverEl = this.root.querySelector('#drift-popover')!;
    this.driftBtn = this.root.querySelector('#drift-btn')!;
    this.driftCountBadge = this.root.querySelector('#drift-count-badge')!;
    this.driftLinkBanner = this.root.querySelector('#drift-link-banner')!;
    this.midiPopoverEl = this.root.querySelector('#midi-popover')!;
    this.midiBtn = this.root.querySelector('#midi-btn')!;
    this.midiCountBadge = this.root.querySelector('#midi-count-badge')!;
    this.midiLed = this.root.querySelector('#midi-led')!;
    this.midiLearnBanner = this.root.querySelector('#midi-learn-banner')!;
    this.midiLearnText = this.root.querySelector('#midi-learn-text')!;
    this.toastEl = this.root.querySelector('#toast')!;

    // Populate scales
    for (const sc of SCALE_LIST) {
      const opt = document.createElement('option');
      opt.value = sc.id;
      opt.textContent = sc.label;
      this.scaleSelect.appendChild(opt);
    }

    const handleAssignSample = (id: string, smpId: string, smpName: string): boolean => {
      const res = this.store.assignCustomSample(id, smpId, smpName);
      if (!res.ok) {
        this.showToast(res.reason || 'Could not assign external sample.', true);
        return false;
      }
      return true;
    };

    // Unified Left Console: Channel Strip + Sound Sculptor
    this.voiceRail = new VoiceRail({
      onSelect: (id) => this.selectSequence(id),
      onTogglePlay: (id) => this.handleToggleSequence(id),
      onAudition: (s) => this.handleAudition(s),
      onUpdate: (id, patch) => this.store.updateSequence(id, patch),
      onAddSequence: () => {
        const created = this.store.addSequence();
        this.selectedSequenceId = created.id;
        this.syncUI();
      },
      onGetAudioContext: () => this.engine.getContext(),
      onAssignSample: handleAssignSample,
      onToast: (msg, isErr) => this.showToast(msg, isErr),
    });

    this.sculptorPanel = new SculptorPanel({
      onTogglePlay: (id) => this.handleToggleSequence(id),
      onAudition: (s) => this.handleAudition(s),
      onUpdate: (id, patch) => this.store.updateSequence(id, patch),
      onSetLength: (id, len: BeatLength) => this.store.setSequenceLength(id, len),
      onToggleBeat: (id, beatIdx) => this.store.toggleBeat(id, beatIdx),
      onApplyEuclidean: (id, pulses, rotation) => this.store.applyEuclidean(id, pulses, rotation),
      onRotateSteps: (id, delta) => this.store.rotateSequenceSteps(id, delta),
      onEvolveNow: (id) => this.store.evolveSequenceSteps(id),
      onQuickAttachDrift: (target) => this.quickAttachDrift(target),
      onDuplicate: (id) => {
        const before = new Set(this.store.getState().sequences.map((s) => s.id));
        this.store.duplicateSequence(id);
        const created = this.store.getState().sequences.find((s) => !before.has(s.id));
        if (created) {
          this.selectedSequenceId = created.id;
          this.syncUI();
        }
      },
      onRemove: (id) => {
        this.engine.stopSequence(id);
        this.sequenceSteps.delete(id);
        this.store.removeSequence(id);
      },
      onClearSlot: (slotIndex) => {
        const res = this.store.clearSoundSlot(slotIndex);
        if (!res.ok) {
          this.showToast(res.reason || 'Cannot clear slot.', true);
        } else {
          this.showToast('Slot cleared — drop or click to load an external sample');
        }
      },
      onRestoreSlot: (slotIndex) => {
        const slot = this.store.getState().soundBank[slotIndex];
        const origLabel =
          SYNTH_CATALOG.find((m) => m.id === slot?.defaultVoice)?.label ?? 'built-in sound';
        this.store.restoreSoundSlot(slotIndex);
        this.showToast(`Restored ${origLabel}`);
      },
      onLoadSampleIntoSlot: (slotIndex, sampleId, sampleName, assignSeqId) => {
        const res = this.store.loadSampleIntoSlot(slotIndex, sampleId, sampleName, assignSeqId);
        if (!res.ok) {
          this.showToast(res.reason || 'Max 4 external samples reached.', true);
          return false;
        }
        return true;
      },
      onAssignSample: handleAssignSample,
      onGetAudioContext: () => this.engine.getContext(),
      onToast: (msg, isErr) => this.showToast(msg, isErr),
    });

    this.leftConsoleEl.appendChild(this.voiceRail.el);
    this.leftConsoleEl.appendChild(this.sculptorPanel.el);

    // Right-Side Biosphere Wing (sibling column in #vessel-stage)
    const vesselStageEl = this.root.querySelector('#vessel-stage') as HTMLElement;
    this.biospherePanel = new BiospherePanel({
      onToggleEnabled: () => {
        this.engine.getContext();
        this.store.toggleOrganicEnabled();
      },
      onSetMaster: (v) => this.store.setOrganicMaster(v),
      onSetReverb: (v) => this.store.setOrganicReverb(v),
      onToggleSound: (id) => {
        this.engine.getContext();
        this.store.toggleOrganicSound(id);
      },
      onSetLevel: (id, v) => {
        this.engine.getContext();
        this.store.setOrganicLevel(id, v);
      },
      onClose: () => {
        this.biosphereOpen = false;
        this.applyViewClasses();
      },
      onApplyMood: (levels, label) => {
        this.engine.getContext();
        this.store.applyOrganicMood(levels);
        this.showToast(`Biosphere · ${label}`);
      },
      onClearAll: () => {
        this.store.clearOrganicLevels();
        this.showToast('Biosphere cleared');
      },
    });
    vesselStageEl.appendChild(this.biospherePanel.el);
    const canvas = this.root.querySelector('#orbit-canvas') as HTMLCanvasElement;
    this.orbitCanvas = new OrbitCanvas(canvas, {
      onToggleBeat: (seqId, beatIdx) => this.store.toggleBeat(seqId, beatIdx),
      onSelectSequence: (seqId) => this.selectSequence(seqId),
      onToggleGlobalPlay: () => this.togglePlay(),
    });

    const canvasWrap = this.root.querySelector('#orrery-canvas-wrap') as HTMLElement;
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.orbitCanvas?.resize());
      ro.observe(canvasWrap);
    }
    window.addEventListener('resize', () => this.orbitCanvas?.resize());

    // Transport bindings
    this.playBtn.addEventListener('click', () => this.togglePlay());
    this.recBtn.addEventListener('click', () => void this.toggleRecording());
    this.metroBtn.addEventListener('click', () => this.store.toggleMetronome());

    this.root.querySelector('#bpm-dec')!.addEventListener('click', () => {
      this.store.setBpm(this.store.getState().bpm - 1);
    });
    this.root.querySelector('#bpm-inc')!.addEventListener('click', () => {
      this.store.setBpm(this.store.getState().bpm + 1);
    });
    this.bpmSlider.addEventListener('input', () => {
      this.store.setBpm(parseInt(this.bpmSlider.value, 10));
    });
    this.root.querySelector('#tap-btn')!.addEventListener('click', () => this.handleTapTempo());

    this.scaleSelect.addEventListener('change', () => {
      this.store.setScale(this.scaleSelect.value as ScaleId);
    });

    this.buildPopovers();
    this.buildMorphPanel();
    this.initMidi();
    this.bindDriftInteractions();
    this.bindMidiInteractions();

    // Sanctuary / Panel / Transport toggles
    this.studioToggleBtn.addEventListener('click', () => {
      this.studioOpen = !this.studioOpen;
      this.applyViewClasses();
    });
    this.bioToggleBtn.addEventListener('click', () => {
      this.biosphereOpen = !this.biosphereOpen;
      this.applyViewClasses();
    });
    this.morphBtn.addEventListener('click', () => {
      this.morphOpen = !this.morphOpen;
      this.applyViewClasses();
      this.syncMorphPanel();
    });
    this.hideUiBtn.addEventListener('click', () => {
      this.uiHidden = true;
      this.closeAllPopovers();
      this.applyViewClasses();
    });
    this.restoreUiBtn.addEventListener('click', () => {
      this.uiHidden = false;
      this.applyViewClasses();
    });
    this.root.querySelector('#transport-hide-btn')!.addEventListener('click', () => {
      this.transportOpen = false;
      this.applyViewClasses();
    });
    this.transportTrigger.addEventListener('click', () => {
      this.transportOpen = true;
      this.applyViewClasses();
    });
  }

  private setDriftLinking(enabled: boolean): void {
    if (enabled && this.midiLearnPhase !== 'off') {
      this.setMidiLearning('off');
    }
    this.isDriftLinking = enabled;
    document.body.classList.toggle('is-drift-linking', enabled);
    this.driftLinkBanner.hidden = !enabled;
    this.driftPopover.sync(this.store.getState(), enabled);
  }

  private closeAllPopovers(): void {
    this.scenePopoverEl.hidden = true;
    this.sceneBtn.classList.remove('is-open');
    this.sceneBtn.setAttribute('aria-expanded', 'false');
    this.spacePopover.hidden = true;
    this.spaceBtn.classList.remove('is-open');
    this.spaceBtn.setAttribute('aria-expanded', 'false');
    this.tapePopover.hidden = true;
    this.tapeBtn.classList.remove('is-open');
    this.tapeBtn.setAttribute('aria-expanded', 'false');
    this.driftPopoverEl.hidden = true;
    this.driftBtn.classList.remove('is-open');
    this.driftBtn.setAttribute('aria-expanded', 'false');
    this.midiPopoverEl.hidden = true;
    this.midiBtn.classList.remove('is-open');
    this.midiBtn.setAttribute('aria-expanded', 'false');
  }

  private openDriftPopover(): void {
    this.closeAllPopovers();
    this.driftPopoverEl.hidden = false;
    this.driftBtn.classList.add('is-open');
    this.driftBtn.setAttribute('aria-expanded', 'true');
  }

  private quickAttachDrift(target: DriftTarget): void {
    this.store.attachDriftPatch(target);
    this.openDriftPopover();
    const meta = getDriftParamMeta(target);
    if (target.scope === 'channel') {
      const idx = this.store.getState().sequences.findIndex((s) => s.id === target.seqId);
      const ch = `CH ${String(Math.max(0, idx) + 1).padStart(2, '0')}`;
      this.showToast(`Drift attached to ${ch} · ${meta.label}`);
    } else {
      this.showToast(`Drift attached to Global · ${meta.label}`);
    }
  }

  private resolveTargetFromElement(el: HTMLElement): DriftTarget | null {
    const scope = el.dataset.driftScope;
    const param = el.dataset.driftParam;
    if (!param) return null;
    if (scope === 'channel' && this.selectedSequenceId) {
      return {
        scope: 'channel',
        seqId: this.selectedSequenceId,
        param: param as ChannelDriftParam,
      };
    }
    if (scope === 'global') {
      return {
        scope: 'global',
        param: param as GlobalDriftParam,
      };
    }
    return null;
  }

  private bindDriftInteractions(): void {
    this.root.querySelector('#drift-link-cancel')?.addEventListener('click', () => {
      this.setDriftLinking(false);
    });

    // Capture-phase click handler for Link Mode and Alt+Click quick-attach
    this.root.addEventListener(
      'click',
      (e) => {
        const targetEl = e.target as HTMLElement | null;
        if (!targetEl) return;

        if (this.isDriftLinking) {
          if (targetEl.closest('#drift-link-cancel')) return;
          const host = targetEl.closest('[data-drift-param]') as HTMLElement | null;
          if (host) {
            e.preventDefault();
            e.stopPropagation();
            const driftTarget = this.resolveTargetFromElement(host);
            this.setDriftLinking(false);
            if (driftTarget) {
              this.quickAttachDrift(driftTarget);
            }
          }
          return;
        }

        if (e.altKey) {
          const host = targetEl.closest('[data-drift-param]') as HTMLElement | null;
          if (host) {
            e.preventDefault();
            e.stopPropagation();
            const driftTarget = this.resolveTargetFromElement(host);
            if (driftTarget) {
              this.quickAttachDrift(driftTarget);
            }
          }
        }
      },
      true
    );

    // Right-click quick-attach on any eligible slider or Pitch control
    this.root.addEventListener('contextmenu', (e) => {
      const targetEl = e.target as HTMLElement | null;
      const host = targetEl?.closest('[data-drift-param]') as HTMLElement | null;
      if (!host) return;
      const driftTarget = this.resolveTargetFromElement(host);
      if (!driftTarget) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.isDriftLinking) this.setDriftLinking(false);
      this.quickAttachDrift(driftTarget);
    });
  }

  private selectSequence(id: string): void {
    if (this.selectedSequenceId === id) return;
    this.selectedSequenceId = id;
    this.syncUI();
  }

  private handleToggleSequence(id: string): void {
    const nowPlaying = this.store.toggleSequencePlaying(id);
    if (nowPlaying) {
      this.engine.startSequence(id, () => this.store.getState());
    } else {
      this.engine.stopSequence(id);
      this.sequenceSteps.delete(id);
      const seq = this.store.getState().sequences.find((s) => s.id === id);
      if (seq) this.voiceRail.setBeatProgress(id, -1, seq.length, false);
      if (id === this.selectedSequenceId) {
        this.sculptorPanel.setActiveBeat(-1, false);
        this.sculptorPanel.setActivePitch(null);
      }
      if (!this.store.getState().isPlaying) {
        this.hasVisualBeat = false;
      }
    }
  }

  private handleAudition(seq: import('../types').Sequence): void {
    if (seq.source.kind === 'empty') {
      this.showToast('Empty slot — drop or click to load an external sample');
      return;
    }
    this.engine.auditionSequence(seq);
    this.voiceRail.pulseBlade(seq.id);
    if (seq.id === this.selectedSequenceId) {
      this.sculptorPanel.pulse();
    }
    this.orbitCanvas?.triggerRipple(seq.id);
  }

  private makePopoverSlider(
    label: string,
    initial: number,
    onChange: (val: number) => void,
    driftParam?: GlobalDriftParam,
    max = 1
  ): HTMLElement {
    const row = document.createElement('label');
    row.className = 'space-row';
    if (driftParam) {
      row.dataset.driftScope = 'global';
      row.dataset.driftParam = driftParam;
      row.title = `${label} · Right-click to drift`;
    } else {
      row.dataset.midiScope = 'global';
      row.dataset.midiParam = 'masterVolume';
      row.title = 'Master output level';
    }

    const head = document.createElement('div');
    head.className = 'space-row-head';
    const title = document.createElement('span');
    title.textContent = label;
    const num = document.createElement('span');
    num.className = 'space-val';
    num.textContent = `${Math.round(initial * 100)}%`;
    head.appendChild(title);
    head.appendChild(num);

    const trackWrap = document.createElement('div');
    trackWrap.className = 'slider-track-wrap';

    const spreadBar = document.createElement('div');
    spreadBar.className = 'h-spread-bar';
    spreadBar.hidden = true;

    const ghostBead = document.createElement('div');
    ghostBead.className = 'h-ghost-bead';
    ghostBead.hidden = true;

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'mini-slider';
    slider.min = '0';
    slider.max = String(max);
    slider.step = '0.01';
    slider.value = String(initial);
    slider.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.altKey || (driftParam && this.isDriftLinking) || this.midiLearnPhase !== 'off') {
        e.preventDefault();
      }
    });
    slider.addEventListener('input', () => {
      const v = parseFloat(slider.value);
      num.textContent = `${Math.round(v * 100)}%`;
      onChange(v);
    });

    trackWrap.appendChild(spreadBar);
    trackWrap.appendChild(slider);
    trackWrap.appendChild(ghostBead);

    row.appendChild(head);
    row.appendChild(trackWrap);

    if (driftParam) {
      this.globalSliderRefs.set(driftParam, {
        param: driftParam,
        row,
        slider,
        valEl: num,
        spreadBar,
        ghostBead,
        max,
      });
    } else {
      this.masterSliderRef = { slider, valEl: num };
    }
    return row;
  }

  private buildPopovers(): void {
    const state = this.store.getState();

    // 0. Scenes & Smooth Morphing Popover
    this.scenePopover = new ScenePopover(this.scenePopoverEl, {
      onLoadPreset: (presetId) => {
        this.resetMorphState();
        this.engine.stop();
        this.sequenceSteps.clear();
        this.hasVisualBeat = false;
        this.store.loadPreset(presetId);
        this.selectedSequenceId = this.store.getState().sequences[0]?.id ?? null;
        this.syncUI();
        this.showToast(`Loaded "${PRESETS.find((p) => p.id === presetId)?.label ?? presetId}"`);
      },
      onLoadUserScene: (sceneId) => {
        const scene = this.store.getUserScenes().find((s) => s.id === sceneId);
        if (!scene) return;
        this.resetMorphState();
        this.engine.stop();
        this.sequenceSteps.clear();
        this.hasVisualBeat = false;
        this.store.loadSnapshot(scene.snapshot, scene.name);
        this.selectedSequenceId = this.store.getState().sequences[0]?.id ?? null;
        this.syncUI();
        this.showToast(`Loaded "${scene.name}"`);
      },
      onSaveScene: (name) => {
        const saved = this.store.saveUserScene(name);
        this.showToast(`Saved scene "${saved.name}"`);
      },
      onRenameScene: (id, name) => {
        this.store.renameUserScene(id, name);
        this.showToast(`Renamed to "${name.trim()}"`);
      },
      onOverwriteScene: (id) => {
        const updated = this.store.overwriteUserScene(id);
        if (updated) this.showToast(`Updated "${updated.name}"`);
      },
      onDeleteScene: (id) => {
        this.store.deleteUserScene(id);
        this.showToast('Deleted scene');
      },
      onExportScene: (id) => {
        const json = this.store.exportSceneJson(id);
        const scene = id ? this.store.getUserScenes().find((s) => s.id === id) : null;
        const baseName = (scene?.name || this.store.getState().activeSceneLabel || 'aether-scene')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${baseName || 'aether-scene'}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        this.showToast(`Exported ${baseName || 'aether-scene'}.json`);
      },
      onImportScene: (rawText) => {
        const res = this.store.importSceneJson(rawText);
        if (!res.ok) {
          this.showToast(res.reason || 'Import failed.', true);
        } else if (res.scene) {
          this.showToast(`Imported "${res.scene.name}"`);
        }
      },
    });

    this.sceneBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = this.scenePopoverEl.hidden;
      this.closeAllPopovers();
      if (willOpen) {
        this.scenePopover.sync(
          this.store.getState().activeSceneLabel,
          this.store.getUserScenes()
        );
        this.scenePopoverEl.hidden = false;
        this.sceneBtn.classList.add('is-open');
        this.sceneBtn.setAttribute('aria-expanded', 'true');
      }
    });

    // 1. Space Popover (Master Level, Reverb, Delay, Shimmer, Width, Freeze, Sleep Timer)
    this.spacePopover.appendChild(
      this.makePopoverSlider('Master Level', state.masterVolume, (v) =>
        this.store.setMasterParams({ masterVolume: v })
      )
    );
    this.spacePopover.appendChild(
      this.makePopoverSlider(
        'Hall Reverb',
        state.reverbMix,
        (v) => this.store.setMasterParams({ reverbMix: v }),
        'reverbMix'
      )
    );
    this.spacePopover.appendChild(
      this.makePopoverSlider(
        'Echo Delay',
        state.delayMix,
        (v) => this.store.setMasterParams({ delayMix: v }),
        'delayMix'
      )
    );
    this.spacePopover.appendChild(
      this.makePopoverSlider(
        'Shimmer (+12 st)',
        state.shimmerMix,
        (v) => this.store.setMasterParams({ shimmerMix: v }),
        'shimmerMix'
      )
    );
    this.spacePopover.appendChild(
      this.makePopoverSlider(
        'Stereo Width',
        state.stereoWidth,
        (v) => this.store.setMasterParams({ stereoWidth: v }),
        'stereoWidth',
        1.5
      )
    );

    // Infinite Reverb Freeze toggle
    this.freezeBtn = document.createElement('button');
    this.freezeBtn.type = 'button';
    this.freezeBtn.id = 'freeze-btn';
    this.freezeBtn.className = 'freeze-toggle-btn';
    this.freezeBtn.innerHTML = `${icons.freeze}<span>Reverb Freeze</span><span class="freeze-state">OFF</span>`;
    this.freezeBtn.title = 'Hold lush reverb tail';
    this.freezeBtn.setAttribute('aria-pressed', 'false');
    this.freezeBtn.addEventListener('click', () => {
      this.engine.getContext();
      this.store.toggleReverbFreeze();
    });
    this.spacePopover.appendChild(this.freezeBtn);

    // Freeze Release decay slider (0.4s - 6.0s)
    const freezeRelRow = document.createElement('label');
    freezeRelRow.className = 'space-row';
    freezeRelRow.title = 'Freeze fade-out time';
    const freezeRelHead = document.createElement('div');
    freezeRelHead.className = 'space-row-head';
    const freezeRelTitle = document.createElement('span');
    freezeRelTitle.textContent = 'Freeze Release';
    this.freezeReleaseValEl = document.createElement('span');
    this.freezeReleaseValEl.className = 'space-val';
    this.freezeReleaseValEl.textContent = `${state.freezeRelease.toFixed(1)}s`;
    freezeRelHead.appendChild(freezeRelTitle);
    freezeRelHead.appendChild(this.freezeReleaseValEl);
    this.freezeReleaseSlider = document.createElement('input');
    this.freezeReleaseSlider.type = 'range';
    this.freezeReleaseSlider.id = 'freeze-release-slider';
    this.freezeReleaseSlider.className = 'mini-slider';
    this.freezeReleaseSlider.min = '0.4';
    this.freezeReleaseSlider.max = '6.0';
    this.freezeReleaseSlider.step = '0.1';
    this.freezeReleaseSlider.value = String(state.freezeRelease);
    this.freezeReleaseSlider.addEventListener('input', () => {
      const v = Math.round(parseFloat(this.freezeReleaseSlider.value) * 10) / 10;
      this.freezeReleaseValEl.textContent = `${v.toFixed(1)}s`;
      this.store.setMasterParams({ freezeRelease: v });
    });
    freezeRelRow.appendChild(freezeRelHead);
    freezeRelRow.appendChild(this.freezeReleaseSlider);
    this.spacePopover.appendChild(freezeRelRow);

    // Sleep Fade Timer
    const sleepSection = document.createElement('div');
    sleepSection.className = 'space-sleep-section';
    const sleepHead = document.createElement('div');
    sleepHead.className = 'space-row-head';
    sleepHead.innerHTML = `<span class="space-sleep-label">${icons.timer} SLEEP FADE</span><span class="space-val" id="space-sleep-readout">OFF</span>`;
    sleepSection.appendChild(sleepHead);

    const sleepPills = document.createElement('div');
    sleepPills.className = 'sleep-pills';
    this.sleepButtons = [];
    for (const mins of SLEEP_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sleep-pill';
      btn.textContent = mins === 0 ? 'OFF' : `${mins}m`;
      btn.title = mins === 0 ? 'Disable sleep fade' : `Fade out after ${mins}m`;
      btn.addEventListener('click', () => this.setSleepTimer(mins));
      this.sleepButtons.push({ mins, btn });
      sleepPills.appendChild(btn);
    }
    sleepSection.appendChild(sleepPills);
    this.spacePopover.appendChild(sleepSection);

    // 2. Cassette Tape Deck Popover
    const tapeHead = document.createElement('div');
    tapeHead.className = 'tape-pop-head';
    tapeHead.innerHTML = `<span>CASSETTE DECK</span>`;
    this.tapePowerBtn = document.createElement('button');
    this.tapePowerBtn.type = 'button';
    this.tapePowerBtn.id = 'tape-power-btn';
    this.tapePowerBtn.className = 'tape-power-btn';
    this.tapePowerBtn.textContent = state.cassetteEnabled ? 'ON' : 'OFF';
    this.tapePowerBtn.title = 'Toggle tape saturation';
    this.tapePowerBtn.setAttribute('aria-pressed', state.cassetteEnabled ? 'true' : 'false');
    this.tapePowerBtn.addEventListener('click', () => this.store.toggleCassette());
    tapeHead.appendChild(this.tapePowerBtn);
    this.tapePopover.appendChild(tapeHead);

    const tapePresets: Array<{
      label: string;
      cassetteAmount: number;
      cassetteTone: number;
      cassetteWow: number;
      cassetteFlutter: number;
      cassetteHiss: number;
      cassetteAge: number;
    }> = [
      {
        label: 'Type I',
        cassetteAmount: 0.55,
        cassetteTone: 0.54,
        cassetteWow: 0.38,
        cassetteFlutter: 0.28,
        cassetteHiss: 0.32,
        cassetteAge: 0.26,
      },
      {
        label: 'Type II',
        cassetteAmount: 0.38,
        cassetteTone: 0.82,
        cassetteWow: 0.18,
        cassetteFlutter: 0.16,
        cassetteHiss: 0.14,
        cassetteAge: 0.1,
      },
      {
        label: 'Worn',
        cassetteAmount: 0.76,
        cassetteTone: 0.28,
        cassetteWow: 0.78,
        cassetteFlutter: 0.68,
        cassetteHiss: 0.65,
        cassetteAge: 0.78,
      },
      {
        label: 'Dream',
        cassetteAmount: 0.62,
        cassetteTone: 0.46,
        cassetteWow: 0.66,
        cassetteFlutter: 0.42,
        cassetteHiss: 0.3,
        cassetteAge: 0.48,
      },
    ];

    const presetsRow = document.createElement('div');
    presetsRow.className = 'tape-presets';
    for (const p of tapePresets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tape-preset-btn';
      btn.textContent = p.label;
      btn.title = `Load ${p.label} tape tone`;
      btn.addEventListener('click', () => {
        this.store.setMasterParams({
          cassetteEnabled: true,
          cassetteAmount: p.cassetteAmount,
          cassetteTone: p.cassetteTone,
          cassetteWow: p.cassetteWow,
          cassetteFlutter: p.cassetteFlutter,
          cassetteHiss: p.cassetteHiss,
          cassetteAge: p.cassetteAge,
        });
      });
      presetsRow.appendChild(btn);
    }
    this.tapePopover.appendChild(presetsRow);

    const updateTapeParam = (
      patch: Partial<
        Pick<
          import('../types').AppState,
          | 'cassetteAmount'
          | 'cassetteTone'
          | 'cassetteWow'
          | 'cassetteFlutter'
          | 'cassetteHiss'
          | 'cassetteAge'
        >
      >
    ) => {
      const cur = this.store.getState();
      this.store.setMasterParams(
        cur.cassetteEnabled ? patch : { ...patch, cassetteEnabled: true }
      );
    };

    this.tapePopover.appendChild(
      this.makePopoverSlider(
        'Saturation',
        state.cassetteAmount,
        (v) => updateTapeParam({ cassetteAmount: v }),
        'cassetteAmount'
      )
    );
    this.tapePopover.appendChild(
      this.makePopoverSlider(
        'Tone',
        state.cassetteTone,
        (v) => updateTapeParam({ cassetteTone: v }),
        'cassetteTone'
      )
    );
    this.tapePopover.appendChild(
      this.makePopoverSlider(
        'Wow (Drift)',
        state.cassetteWow,
        (v) => updateTapeParam({ cassetteWow: v }),
        'cassetteWow'
      )
    );
    this.tapePopover.appendChild(
      this.makePopoverSlider(
        'Flutter',
        state.cassetteFlutter,
        (v) => updateTapeParam({ cassetteFlutter: v }),
        'cassetteFlutter'
      )
    );
    this.tapePopover.appendChild(
      this.makePopoverSlider(
        'Tape Hiss',
        state.cassetteHiss,
        (v) => updateTapeParam({ cassetteHiss: v }),
        'cassetteHiss'
      )
    );
    this.tapePopover.appendChild(
      this.makePopoverSlider(
        'Age / Wear',
        state.cassetteAge,
        (v) => updateTapeParam({ cassetteAge: v }),
        'cassetteAge'
      )
    );

    // 3. Global Drift Matrix Popover
    this.driftPopover = new DriftPopover(this.driftPopoverEl, {
      onToggleEnabled: () => this.store.toggleDriftEnabled(),
      onToggleLinkMode: () => {
        const next = !this.isDriftLinking;
        this.setDriftLinking(next);
        if (next) {
          this.closeAllPopovers();
        }
      },
      onUpdatePatch: (id, patch) => this.store.updateDriftPatch(id, patch),
      onRemovePatch: (id) => this.store.removeDriftPatch(id),
      onClearAll: () => this.store.clearDriftPatches(),
      onSelectChannel: (seqId) => this.selectSequence(seqId),
    });

    this.spaceBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = this.spacePopover.hidden;
      this.closeAllPopovers();
      if (willOpen) {
        this.spacePopover.hidden = false;
        this.spaceBtn.classList.add('is-open');
        this.spaceBtn.setAttribute('aria-expanded', 'true');
      }
    });

    this.tapeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = this.tapePopover.hidden;
      this.closeAllPopovers();
      if (willOpen) {
        this.tapePopover.hidden = false;
        this.tapeBtn.classList.add('is-open');
        this.tapeBtn.setAttribute('aria-expanded', 'true');
      }
    });

    this.driftBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = this.driftPopoverEl.hidden;
      this.closeAllPopovers();
      if (willOpen) {
        this.driftPopoverEl.hidden = false;
        this.driftBtn.classList.add('is-open');
        this.driftBtn.setAttribute('aria-expanded', 'true');
      }
    });

    // 4. Web MIDI Matrix Popover
    this.midiPopover = new MidiPopover(this.midiPopoverEl, {
      onConnect: () => void this.midiManager.connect(),
      onToggleLearn: () => {
        if (this.midiLearnPhase !== 'off') {
          this.setMidiLearning('off');
        } else {
          this.closeAllPopovers();
          this.setMidiLearning('pick-target');
        }
      },
      onSelectInput: (id) => this.midiManager.setSelectedInputId(id),
      onSetKeyboardMode: (mode) => {
        this.midiKeyboardMode = mode;
        this.persistMidi();
        this.syncMidiUI();
      },
      onRemoveMapping: (id) => {
        this.midiMappings = this.midiMappings.filter((m) => m.id !== id);
        this.persistMidi();
        this.syncMidiUI();
      },
      onClearAll: () => {
        this.midiMappings = [];
        this.persistMidi();
        this.syncMidiUI();
        this.showToast('Cleared MIDI mappings');
      },
    });

    this.midiBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = this.midiPopoverEl.hidden;
      this.closeAllPopovers();
      if (willOpen) {
        this.syncMidiUI();
        this.midiPopoverEl.hidden = false;
        this.midiBtn.classList.add('is-open');
        this.midiBtn.setAttribute('aria-expanded', 'true');
      }
    });

    document.addEventListener('click', (e) => {
      if (this.isDriftLinking) return;
      const target = e.target as Node;
      if (
        !this.scenePopoverEl.hidden &&
        !this.scenePopoverEl.contains(target) &&
        !this.sceneBtn.contains(target)
      ) {
        this.scenePopoverEl.hidden = true;
        this.sceneBtn.classList.remove('is-open');
        this.sceneBtn.setAttribute('aria-expanded', 'false');
      }
      if (
        !this.spacePopover.hidden &&
        !this.spacePopover.contains(target) &&
        !this.spaceBtn.contains(target)
      ) {
        this.spacePopover.hidden = true;
        this.spaceBtn.classList.remove('is-open');
        this.spaceBtn.setAttribute('aria-expanded', 'false');
      }
      if (
        !this.tapePopover.hidden &&
        !this.tapePopover.contains(target) &&
        !this.tapeBtn.contains(target)
      ) {
        this.tapePopover.hidden = true;
        this.tapeBtn.classList.remove('is-open');
        this.tapeBtn.setAttribute('aria-expanded', 'false');
      }
      if (
        !this.driftPopoverEl.hidden &&
        !this.driftPopoverEl.contains(target) &&
        !this.driftBtn.contains(target)
      ) {
        this.driftPopoverEl.hidden = true;
        this.driftBtn.classList.remove('is-open');
        this.driftBtn.setAttribute('aria-expanded', 'false');
      }
      if (
        !this.midiPopoverEl.hidden &&
        !this.midiPopoverEl.contains(target) &&
        !this.midiBtn.contains(target)
      ) {
        this.midiPopoverEl.hidden = true;
        this.midiBtn.classList.remove('is-open');
        this.midiBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  private bindKeyboardShortcuts(): void {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.midiLearnPhase !== 'off') {
          e.preventDefault();
          this.setMidiLearning('off');
          return;
        }
        if (this.isDriftLinking) {
          e.preventDefault();
          this.setDriftLinking(false);
          return;
        }
        const anyPopOpen =
          !this.scenePopoverEl.hidden ||
          !this.spacePopover.hidden ||
          !this.tapePopover.hidden ||
          !this.driftPopoverEl.hidden ||
          !this.midiPopoverEl.hidden;
        if (anyPopOpen) {
          e.preventDefault();
          this.closeAllPopovers();
          return;
        }
        if (this.morphOpen) {
          e.preventDefault();
          this.morphOpen = false;
          this.applyViewClasses();
          return;
        }
        if (this.uiHidden) {
          e.preventDefault();
          this.uiHidden = false;
          this.applyViewClasses();
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA')
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        this.togglePlay();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        this.store.toggleMetronome();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        void this.toggleRecording();
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        this.transportOpen = !this.transportOpen;
        this.applyViewClasses();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        this.studioOpen = !this.studioOpen;
        this.applyViewClasses();
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        this.biosphereOpen = !this.biosphereOpen;
        this.applyViewClasses();
      } else if (e.key === 'x' || e.key === 'X') {
        e.preventDefault();
        this.morphOpen = !this.morphOpen;
        this.applyViewClasses();
        this.syncMorphPanel();
      } else if (e.key === 'h' || e.key === 'H' || e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        this.uiHidden = !this.uiHidden;
        if (this.uiHidden) this.closeAllPopovers();
        this.applyViewClasses();
      }
    });
  }

  private isOrganicLive(state: import('../types').AppState): boolean {
    return (
      state.organic.enabled && ORGANIC_SOUND_IDS.some((id) => state.organic.levels[id] > 0.005)
    );
  }

  private hasArmedOrganic(state: import('../types').AppState): boolean {
    return ORGANIC_SOUND_IDS.some((id) => state.organic.levels[id] > 0.005);
  }

  private isAnySoundPlaying(state: import('../types').AppState): boolean {
    return state.isPlaying || this.isOrganicLive(state);
  }

  private startAllPlayback(): void {
    this.engine.getContext();
    this.sequenceSteps.clear();
    this.hasVisualBeat = false;
    this.lastBeatTime = 0;
    this.store.startAllSequences();
    const ids = this.store.getState().sequences.map((s) => s.id);
    this.engine.startAll(() => this.store.getState(), ids);
    const latest = this.store.getState();
    if (this.hasArmedOrganic(latest) && !latest.organic.enabled) {
      this.store.setOrganicEnabled(true);
    }
  }

  private stopAllPlayback(): void {
    this.engine.stop();
    this.store.stopAllSequences();
    if (this.store.getState().organic.enabled) {
      this.store.setOrganicEnabled(false);
    }
    this.sequenceSteps.clear();
    this.hasVisualBeat = false;
    this.lastBeatTime = 0;
    for (const s of this.store.getState().sequences) {
      this.voiceRail.setBeatProgress(s.id, -1, s.length, false);
    }
    this.sculptorPanel.setActiveBeat(-1, false);
    this.sculptorPanel.setActivePitch(null);
    this.sculptorPanel.setLiveDriftValues(null, {});
    this.clearGlobalDriftGhosts();
  }

  private togglePlay(): void {
    if (this.isAnySoundPlaying(this.store.getState())) {
      this.stopAllPlayback();
    } else {
      this.startAllPlayback();
    }
  }

  private formatElapsed(sec: number): string {
    const s = Math.max(0, Math.floor(sec));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  private async toggleRecording(): Promise<void> {
    if (this.engine.isRecording()) {
      this.finishRecording();
      return;
    }
    try {
      await this.engine.startRecording();
    } catch {
      this.showToast('Could not start audio recorder.', true);
      return;
    }
    this.updateRecordingUI();
    if (this.recTimer !== null) {
      window.clearInterval(this.recTimer);
    }
    this.recTimer = window.setInterval(() => {
      if (!this.engine.isRecording()) {
        this.updateRecordingUI();
        return;
      }
      if (this.engine.getRecordingElapsedSec() >= 1800) {
        this.finishRecording();
        return;
      }
      this.updateRecordingUI();
    }, 250);
  }

  private finishRecording(): void {
    if (this.recTimer !== null) {
      window.clearInterval(this.recTimer);
      this.recTimer = null;
    }
    const label = this.store.getState().activeSceneLabel;
    const session = this.engine.stopRecording(label);
    this.updateRecordingUI();
    if (!session) return;

    const url = URL.createObjectURL(session.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = session.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);

    const mb = (session.sizeBytes / (1024 * 1024)).toFixed(1);
    const dur = this.formatElapsed(session.durationSec);
    this.showToast(`Saved ${dur} lossless WAV (${mb} MB)`);
  }

  private updateRecordingUI(): void {
    const active = this.engine.isRecording();
    const text = active ? this.formatElapsed(this.engine.getRecordingElapsedSec()) : 'Rec';
    this.recBtn.classList.toggle('is-recording', active);
    this.recBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    this.recLabelEl.textContent = text;
    this.updateTransportTriggerUI();
  }

  private updateTransportTriggerUI(): void {
    const isRec = this.engine.isRecording();
    const state = this.store.getState();
    const isPlay = this.isAnySoundPlaying(state);
    this.transportTrigger.classList.toggle('is-recording', isRec);
    this.transportTrigger.classList.toggle('is-playing', !isRec && isPlay);
    this.transportTrigDot.hidden = !isRec && !isPlay;
    if (isRec) {
      this.transportTrigLabel.textContent = `Rec ${this.formatElapsed(this.engine.getRecordingElapsedSec())}`;
    } else if (isPlay) {
      this.transportTrigLabel.textContent = `Transport · ${state.bpm}`;
    } else {
      this.transportTrigLabel.textContent = 'Transport';
    }
  }

  private handleTapTempo(): void {
    const now = performance.now();
    this.tapTimes = this.tapTimes.filter((t) => now - t < 2400);
    this.tapTimes.push(now);
    if (this.tapTimes.length >= 2) {
      let sum = 0;
      for (let i = 1; i < this.tapTimes.length; i++) {
        sum += this.tapTimes[i] - this.tapTimes[i - 1];
      }
      const avgMs = sum / (this.tapTimes.length - 1);
      const bpm = Math.round(60000 / avgMs);
      this.store.setBpm(bpm);
    }
  }

  private syncUI(): void {
    const state = this.store.getState();

    if (
      !this.selectedSequenceId ||
      !state.sequences.some((s) => s.id === this.selectedSequenceId)
    ) {
      this.selectedSequenceId = state.sequences[0]?.id ?? null;
    }

    // Transport (reflects both sequences and Biosphere)
    const anyPlaying = this.isAnySoundPlaying(state);
    this.playBtn.classList.toggle('is-playing', anyPlaying);
    this.playBtn.setAttribute('aria-pressed', anyPlaying ? 'true' : 'false');
    const iconEl = this.playBtn.querySelector('.play-icon');
    const labelEl = this.playBtn.querySelector('.play-label');
    if (iconEl) iconEl.innerHTML = anyPlaying ? icons.stop : icons.play;
    if (labelEl) labelEl.textContent = anyPlaying ? 'Stop' : 'Play All';

    this.metroBtn.classList.toggle('is-active', state.metronomeEnabled);
    this.metroBtn.setAttribute('aria-pressed', state.metronomeEnabled ? 'true' : 'false');
    this.bpmValueEl.textContent = String(state.bpm);
    this.bpmSlider.value = String(state.bpm);
    this.scaleSelect.value = state.scaleId;
    this.sceneBtnLabel.textContent = state.activeSceneLabel || 'Scenes';
    this.scenePopover.sync(state.activeSceneLabel, this.store.getUserScenes());
    this.syncMorphPanel();
    this.updateTransportTriggerUI();

    const anyBioLive =
      state.organic.enabled && ORGANIC_SOUND_IDS.some((id) => state.organic.levels[id] > 0.005);
    this.bioLiveDot.hidden = !anyBioLive;

    const playingCount = state.sequences.filter((s) => s.isPlaying).length;
    this.orbitStatusEl.textContent = `${playingCount} / ${state.sequences.length} ACTIVE`;

    this.tapeBtn.classList.toggle('is-active', state.cassetteEnabled);
    this.tapeBtn.setAttribute('aria-pressed', state.cassetteEnabled ? 'true' : 'false');
    this.tapePowerBtn.textContent = state.cassetteEnabled ? 'ON' : 'OFF';
    this.tapePowerBtn.title = 'Toggle tape saturation';
    this.tapePowerBtn.classList.toggle('is-on', state.cassetteEnabled);
    this.tapePowerBtn.setAttribute('aria-pressed', state.cassetteEnabled ? 'true' : 'false');

    // Drift button telemetry & popover sync
    const activePatchCount = state.driftPatches.filter((p) => p.enabled).length;
    this.driftBtn.classList.toggle('is-active', state.driftEnabled && activePatchCount > 0);
    this.driftBtn.setAttribute(
      'aria-pressed',
      state.driftEnabled && activePatchCount > 0 ? 'true' : 'false'
    );
    this.driftCountBadge.hidden = activePatchCount === 0;
    this.driftCountBadge.textContent = String(activePatchCount);
    this.driftPopover.sync(state, this.isDriftLinking);

    // Master & Global popover sliders + Spread brackets
    if (this.masterSliderRef) {
      this.masterSliderRef.slider.value = String(state.masterVolume);
      this.masterSliderRef.valEl.textContent = `${Math.round(state.masterVolume * 100)}%`;
    }
    for (const [param, ref] of this.globalSliderRefs.entries()) {
      const baseVal = state[param];
      ref.slider.value = String(baseVal);
      ref.valEl.textContent = `${Math.round(baseVal * 100)}%`;
      const patch = state.driftPatches.find(
        (p) => p.enabled && p.target.scope === 'global' && p.target.param === param
      );
      const isDrifted = state.driftEnabled && Boolean(patch);
      ref.row.classList.toggle('is-drifted', isDrifted);
      if (isDrifted && patch) {
        const bounds = computeSpreadBounds(patch.target, baseVal, patch.spread);
        ref.spreadBar.style.left = `${(bounds.min / ref.max) * 100}%`;
        ref.spreadBar.style.width = `${Math.max(2, ((bounds.max - bounds.min) / ref.max) * 100)}%`;
        ref.spreadBar.hidden = false;
      } else {
        ref.spreadBar.hidden = true;
        ref.ghostBead.hidden = true;
      }
    }

    // Space Freeze LED & Freeze buttons
    this.spaceFreezeLed.hidden = !state.reverbFreeze;
    this.spaceBtn.classList.toggle('is-frozen', state.reverbFreeze);
    this.freezeBtn.classList.toggle('is-active', state.reverbFreeze);
    this.freezeBtn.setAttribute('aria-pressed', state.reverbFreeze ? 'true' : 'false');
    const freezeStateEl = this.freezeBtn.querySelector('.freeze-state');
    if (freezeStateEl) freezeStateEl.textContent = state.reverbFreeze ? 'FROZEN' : 'OFF';
    if (this.freezeReleaseSlider && this.freezeReleaseValEl) {
      this.freezeReleaseSlider.value = String(state.freezeRelease);
      this.freezeReleaseValEl.textContent = `${state.freezeRelease.toFixed(1)}s`;
    }
    this.updateSleepUI();

    // Channel Strip & Focused Sculptor
    this.voiceRail.sync(
      state.sequences,
      this.selectedSequenceId,
      state.driftPatches,
      state.driftEnabled
    );

    const selectedIdx = state.sequences.findIndex((s) => s.id === this.selectedSequenceId);
    if (selectedIdx >= 0) {
      this.sculptorPanel.sync(
        state.sequences[selectedIdx],
        selectedIdx + 1,
        state.scaleId,
        state.sequences.length > 1,
        state.soundBank,
        state.driftPatches,
        state.driftEnabled
      );
    }

    if (!state.isPlaying || !state.driftEnabled) {
      this.sculptorPanel.setLiveDriftValues(null, {});
      this.clearGlobalDriftGhosts();
    }

    // Orrery canvas state & Biosphere panel
    this.orbitCanvas?.updateSequences(state.sequences);
    this.orbitCanvas?.updateOrganic(state.organic);
    this.orbitCanvas?.setSelectedSequence(this.selectedSequenceId);
    this.biospherePanel.sync(state.organic, this.organicLoading);
  }

  private startAnimationLoop(): void {
    const tick = () => {
      const state = this.store.getState();
      const now = this.engine.getCurrentTime();

      if (state.isPlaying) {
        while (
          this.engine.visualQueue.length > 0 &&
          this.engine.visualQueue[0].time <= now + 0.015
        ) {
          const ev = this.engine.visualQueue.shift()!;
          this.hasVisualBeat = true;
          this.lastBeatTime = ev.time;

          const triggeredNodes: Array<{ seqId: string; stepIndex: number }> = [];

          for (const seq of state.sequences) {
            const info = ev.sequenceBeats[seq.id];
            if (info) {
              this.sequenceSteps.set(seq.id, info.stepIndex);
              this.voiceRail.setBeatProgress(
                seq.id,
                info.stepIndex,
                seq.length,
                info.triggered,
                info.activePitch
              );
              if (seq.id === this.selectedSequenceId) {
                this.sculptorPanel.setActiveBeat(
                  info.stepIndex,
                  info.triggered,
                  Boolean(info.skippedByProb)
                );
                this.sculptorPanel.setActivePitch(info.activePitch ?? null);
              }
              if (info.triggered) {
                this.orbitCanvas?.triggerRipple(seq.id);
                triggeredNodes.push({ seqId: seq.id, stepIndex: info.stepIndex });
              } else if (info.skippedByProb) {
                this.orbitCanvas?.triggerGhostRipple(seq.id);
              }
            } else {
              this.sequenceSteps.delete(seq.id);
              this.voiceRail.setBeatProgress(seq.id, -1, seq.length, false);
              if (seq.id === this.selectedSequenceId) {
                this.sculptorPanel.setActiveBeat(-1, false);
                this.sculptorPanel.setActivePitch(null);
              }
            }
          }

          if (triggeredNodes.length >= 2) {
            this.orbitCanvas?.triggerHarmonicChord(triggeredNodes);
          }

          this.sculptorPanel.setLiveDriftValues(this.selectedSequenceId, ev.driftValues);
          this.updateGlobalDriftGhosts(state, ev.driftValues);

          if (state.metronomeEnabled) {
            this.metroLed.classList.remove('is-flash', 'is-accent');
            void this.metroLed.offsetWidth;
            this.metroLed.classList.add('is-flash');
            if (ev.globalBeat % 4 === 0) {
              this.metroLed.classList.add('is-accent');
            }
          }
        }
      }

      if (this.orbitCanvas) {
        const beatSec = 60 / state.bpm;
        const progress =
          state.isPlaying && this.hasVisualBeat
            ? Math.max(0, Math.min(1, (now - this.lastBeatTime) / beatSec))
            : 0;
        const anyOrganicLive =
          state.organic.enabled && Object.values(state.organic.levels).some((v) => v > 0.005);
        const energy = state.isPlaying || anyOrganicLive ? this.engine.getAudioEnergy() : 0;
        const waveform = state.isPlaying || anyOrganicLive ? this.engine.getWaveformData() : null;
        this.orbitCanvas.render(this.sequenceSteps, progress, energy, waveform);
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private updateGlobalDriftGhosts(
    state: import('../types').AppState,
    driftValues: Record<string, number>
  ): void {
    if (!state.driftEnabled) {
      this.clearGlobalDriftGhosts();
      return;
    }
    for (const [param, ref] of this.globalSliderRefs.entries()) {
      const val = driftValues[driftTargetKey({ scope: 'global', param })];
      const active = state.driftPatches.some(
        (p) => p.enabled && p.target.scope === 'global' && p.target.param === param
      );
      if (active && val !== undefined) {
        ref.ghostBead.style.left = `calc(${Math.max(0, Math.min(100, (val / ref.max) * 100))}% - 3.5px)`;
        ref.ghostBead.hidden = false;
      } else {
        ref.ghostBead.hidden = true;
      }
    }
  }

  private clearGlobalDriftGhosts(): void {
    for (const ref of this.globalSliderRefs.values()) {
      ref.ghostBead.hidden = true;
    }
  }

  private showToast(message: string, isError = false): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.toggle('is-error', isError);
    this.toastEl.hidden = false;
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.hidden = true;
    }, 3200);
  }

  private buildMorphPanel(): void {
    this.morphPanel = new MorphPanel({
      onClose: () => {
        this.morphOpen = false;
        this.applyViewClasses();
      },
      onCaptureDeckA: () => {
        this.stopAutoMorph();
        this.morphKeyA = 'current';
        this.morphSnapA = captureSnapshot(this.store.getState());
        this.morphLabelA = this.store.getState().activeSceneLabel || 'Live Mix';
        this.morphProgress = 0;
        this.syncMorphPanel();
        this.showToast(`Captured "${this.morphLabelA}" into Deck A`);
      },
      onSwapDecks: () => {
        this.stopAutoMorph();
        if (this.morphKeyA === 'current') {
          this.morphSnapA = captureSnapshot(this.store.getState());
          this.morphLabelA = this.store.getState().activeSceneLabel || 'Live Mix';
        }
        const tmpK = this.morphKeyA;
        this.morphKeyA = this.morphKeyB;
        this.morphKeyB = tmpK;
        const tmpS = this.morphSnapA;
        this.morphSnapA = this.morphSnapB;
        this.morphSnapB = tmpS;
        const tmpL = this.morphLabelA;
        this.morphLabelA = this.morphLabelB;
        this.morphLabelB = tmpL;
        this.morphProgress = 1 - this.morphProgress;
        this.syncMorphPanel();
      },
      onSelectDeckA: (key) => {
        this.stopAutoMorph();
        this.morphKeyA = key;
        this.morphSnapA = null;
        this.morphLabelA = '';
        this.syncMorphPanel();
      },
      onSelectDeckB: (key) => {
        this.stopAutoMorph();
        this.morphKeyB = key;
        this.morphSnapB = null;
        this.morphLabelB = '';
        this.syncMorphPanel();
      },
      onMorphInput: (t) => this.handleMorphInput(t),
      onMorphCommit: (t) => this.handleMorphCommit(t),
      onStartAutoGlide: (durSec) => this.startAutoMorph(durSec),
      onStopAutoGlide: () => this.stopAutoMorph(),
    });
    const shell = this.root.querySelector('.vessel-shell')!;
    shell.appendChild(this.morphPanel.el);
  }

  private syncMorphPanel(): void {
    if (!this.morphPanel) return;
    const isMorphActive = this.autoMorphRaf !== null;
    this.morphBtn.classList.toggle('is-active', this.morphOpen || isMorphActive);
    this.morphBtn.setAttribute('aria-pressed', this.morphOpen ? 'true' : 'false');
    this.morphBadge.hidden = !isMorphActive;
    if (isMorphActive) {
      this.morphBadge.textContent = `${Math.round(this.morphProgress * 100)}%`;
    }
    this.morphPanel.sync(
      this.store.getState().activeSceneLabel,
      this.store.getUserScenes(),
      this.morphKeyA,
      this.morphKeyB,
      this.morphProgress,
      isMorphActive
    );
  }

  private applyViewClasses(): void {
    document.body.classList.toggle('is-studio-open', this.studioOpen);
    document.body.classList.toggle('is-biosphere-open', this.biosphereOpen);
    document.body.classList.toggle('is-transport-open', this.transportOpen);
    document.body.classList.toggle('is-ui-hidden', this.uiHidden);

    this.studioToggleBtn.classList.toggle('is-active', this.studioOpen);
    this.studioToggleBtn.setAttribute('aria-pressed', this.studioOpen ? 'true' : 'false');
    this.bioToggleBtn.classList.toggle('is-active', this.biosphereOpen);
    this.bioToggleBtn.setAttribute('aria-pressed', this.biosphereOpen ? 'true' : 'false');
    this.morphBtn.classList.toggle('is-active', this.morphOpen || this.autoMorphRaf !== null);
    this.morphBtn.setAttribute('aria-pressed', this.morphOpen ? 'true' : 'false');

    this.morphPanel.el.hidden = !this.morphOpen || this.uiHidden;
    this.transportDock.hidden = !this.transportOpen || this.uiHidden;
    this.transportTrigger.hidden = this.transportOpen || this.uiHidden;
    this.restoreUiBtn.hidden = !this.uiHidden;

    // Gentle stardust runs in Sanctuary default and Pure Sanctuary (hidden UI)
    this.orbitCanvas?.setZenMode(!this.studioOpen || this.uiHidden);
    requestAnimationFrame(() => this.orbitCanvas?.resize());
  }

  private resolveMorphEndpoint(
    key: string
  ): { snapshot: SceneSnapshot; label: string } | null {
    const state = this.store.getState();
    if (key === 'current') {
      return {
        snapshot: captureSnapshot(state),
        label: state.activeSceneLabel || 'Current Mix',
      };
    }
    if (key.startsWith('preset:')) {
      const id = key.slice('preset:'.length);
      const preset = PRESETS.find((p) => p.id === id);
      if (!preset) return null;
      return {
        snapshot: presetToSnapshot(preset, state.organic, {
          cassetteEnabled: state.cassetteEnabled,
          cassetteAmount: state.cassetteAmount,
          cassetteTone: state.cassetteTone,
          cassetteWow: state.cassetteWow,
          cassetteFlutter: state.cassetteFlutter,
          cassetteHiss: state.cassetteHiss,
          cassetteAge: state.cassetteAge,
        }),
        label: preset.label,
      };
    }
    if (key.startsWith('user:')) {
      const id = key.slice('user:'.length);
      const scene = this.store.getUserScenes().find((s) => s.id === id);
      if (!scene) return null;
      return { snapshot: scene.snapshot, label: scene.name };
    }
    return null;
  }

  private ensureMorphEndpoints(): boolean {
    if (!this.morphSnapA) {
      const resA = this.resolveMorphEndpoint(this.morphKeyA);
      if (!resA) return false;
      this.morphSnapA = resA.snapshot;
      this.morphLabelA = resA.label;
    }
    if (!this.morphSnapB) {
      const resB = this.resolveMorphEndpoint(this.morphKeyB);
      if (!resB) return false;
      this.morphSnapB = resB.snapshot;
      this.morphLabelB = resB.label;
    }
    return true;
  }

  private handleMorphInput(t: number): void {
    this.stopAutoMorph();
    if (!this.ensureMorphEndpoints() || !this.morphSnapA || !this.morphSnapB) {
      return;
    }
    this.morphProgress = Math.max(0, Math.min(1, t));
    const morphed = morphSnapshots(this.morphSnapA, this.morphSnapB, this.morphProgress);
    this.store.applyMorphedSnapshot(morphed);
  }

  private handleMorphCommit(t: number): void {
    this.handleMorphInput(t);
    if (t >= 0.995) {
      const label = this.morphLabelB || this.store.getState().activeSceneLabel;
      this.store.commitMorphedSnapshot(label);
      this.showToast(`At Deck B — "${label}"`);
    } else if (t <= 0.005) {
      const label = this.morphLabelA || this.store.getState().activeSceneLabel;
      this.store.commitMorphedSnapshot(label);
      this.showToast(`At Deck A — "${label}"`);
    } else {
      this.store.commitMorphedSnapshot();
    }
  }

  private startAutoMorph(durationSec: number): void {
    this.stopAutoMorph();
    if (!this.ensureMorphEndpoints() || !this.morphSnapA || !this.morphSnapB) {
      return;
    }
    // Auto-start playback if idle so the user immediately hears the live crossfade
    if (!this.store.getState().isPlaying) {
      this.startAllPlayback();
    }
    this.autoMorphStartT = this.morphProgress;
    this.autoMorphTargetT = this.morphProgress < 0.5 ? 1 : 0;
    const distance = Math.max(0.05, Math.abs(this.autoMorphTargetT - this.autoMorphStartT));
    this.autoMorphStartMs = performance.now();
    this.autoMorphDurationMs = Math.max(400, durationSec * 1000 * distance);
    this.morphBadge.hidden = false;
    this.morphBadge.textContent = `${Math.round(this.autoMorphStartT * 100)}%`;
    this.morphBtn.classList.add('is-active');
    this.morphPanel.setState(this.autoMorphStartT, true);

    const step = (now: number) => {
      if (!this.morphSnapA || !this.morphSnapB) {
        this.stopAutoMorph();
        return;
      }
      const frac = Math.min(1, (now - this.autoMorphStartMs) / this.autoMorphDurationMs);
      const eased = frac < 0.5 ? 2 * frac * frac : 1 - Math.pow(-2 * frac + 2, 2) / 2;
      const t = this.autoMorphStartT + (this.autoMorphTargetT - this.autoMorphStartT) * eased;
      this.morphProgress = t;
      const morphed = morphSnapshots(this.morphSnapA, this.morphSnapB, t);
      this.store.applyMorphedSnapshot(morphed);
      this.morphBadge.textContent = `${Math.round(t * 100)}%`;
      this.morphPanel.setState(t, frac < 1);

      if (frac < 1) {
        this.autoMorphRaf = requestAnimationFrame(step);
      } else {
        const destLabel = this.autoMorphTargetT === 1 ? this.morphLabelB : this.morphLabelA;
        this.autoMorphRaf = null;
        this.morphBadge.hidden = true;
        this.morphPanel.setState(this.autoMorphTargetT, false);
        this.store.commitMorphedSnapshot(destLabel);
        this.showToast(`Glided to "${destLabel}"`);
      }
    };

    this.autoMorphRaf = requestAnimationFrame(step);
  }

  private stopAutoMorph(): void {
    if (this.autoMorphRaf !== null) {
      cancelAnimationFrame(this.autoMorphRaf);
      this.autoMorphRaf = null;
      this.morphBadge.hidden = true;
      this.morphPanel?.setState(this.morphProgress, false);
    }
  }

  private resetMorphState(): void {
    this.stopAutoMorph();
    this.morphSnapA = null;
    this.morphSnapB = null;
    this.morphLabelA = '';
    this.morphLabelB = '';
    this.morphProgress = 0;
    this.syncMorphPanel();
  }

  private setSleepTimer(minutes: number): void {
    if (this.sleepInterval !== null) {
      window.clearInterval(this.sleepInterval);
      this.sleepInterval = null;
    }
    this.sleepDurationMin = minutes;
    this.engine.setSleepFadeGain(1);

    if (minutes <= 0) {
      this.sleepEndMs = null;
      this.updateSleepUI();
      this.showToast('Sleep timer off');
      return;
    }

    this.sleepEndMs = Date.now() + minutes * 60 * 1000;
    this.updateSleepUI();
    this.showToast(`Sleep fade set for ${minutes}m`);

    this.sleepInterval = window.setInterval(() => this.tickSleepTimer(), 500);
  }

  private tickSleepTimer(): void {
    if (this.sleepEndMs === null) return;
    const remMs = this.sleepEndMs - Date.now();
    if (remMs <= 0) {
      if (this.sleepInterval !== null) {
        window.clearInterval(this.sleepInterval);
        this.sleepInterval = null;
      }
      this.sleepEndMs = null;
      this.sleepDurationMin = 0;

      // Stop playback, disable Biosphere, release freeze, restore fade gain
      this.engine.stop();
      this.store.stopAllSequences();
      if (this.store.getState().organic.enabled) {
        this.store.toggleOrganicEnabled();
      }
      if (this.store.getState().reverbFreeze) {
        this.store.toggleReverbFreeze();
      }
      this.engine.setSleepFadeGain(1);
      this.sequenceSteps.clear();
      this.hasVisualBeat = false;
      this.updateSleepUI();
      this.showToast('Sanctuary faded to silence');
      return;
    }

    const fadeWindowMs = (this.sleepDurationMin === 5 ? 30 : 45) * 1000;
    if (remMs < fadeWindowMs) {
      const linear = Math.max(0, Math.min(1, remMs / fadeWindowMs));
      // Smooth logarithmic perceptual fade curve
      const gain = Math.pow(linear, 2.2);
      this.engine.setSleepFadeGain(gain);
    } else {
      this.engine.setSleepFadeGain(1);
    }

    this.updateSleepUI();
  }

  private updateSleepUI(): void {
    const active = this.sleepEndMs !== null && this.sleepDurationMin > 0;
    const remSec = active ? Math.max(0, Math.ceil((this.sleepEndMs! - Date.now()) / 1000)) : 0;
    const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
    const ss = String(remSec % 60).padStart(2, '0');
    const formatted = active ? `${mm}:${ss}` : 'OFF';

    if (formatted !== this.lastSleepDisplay) {
      this.lastSleepDisplay = formatted;
    }

    this.spaceSleepBadge.hidden = !active;
    this.spaceSleepBadge.textContent = formatted;
    const readout = this.spacePopover.querySelector('#space-sleep-readout');
    if (readout) readout.textContent = formatted;

    for (const item of this.sleepButtons) {
      item.btn.classList.toggle('is-active', item.mins === this.sleepDurationMin);
    }
  }

  private initMidi(): void {
    const saved = loadMidiConfig();
    this.midiMappings = saved.mappings;
    this.midiKeyboardMode = saved.keyboardMode;

    this.midiManager = new MidiManager({
      onCC: (cc, norm01, ch, deviceName) => this.handleMidiCC(cc, norm01, ch, deviceName),
      onNoteOn: (note, vel, ch, deviceName) => this.handleMidiNoteOn(note, vel, ch, deviceName),
      onStateChange: () => this.syncMidiUI(),
    });

    // Expose virtual MIDI test helper for automated/devtools verification
    (window as unknown as Record<string, unknown>).__aetherMidiTest = {
      injectCC: (cc: number, value: number, channel = 1) => {
        const ch = Math.max(0, Math.min(15, Math.round(channel) - 1));
        this.midiManager.injectMessage(
          new Uint8Array([0xb0 | ch, Math.round(cc) & 0x7f, Math.round(value) & 0x7f]),
          'Virtual MIDI'
        );
      },
      injectNote: (note: number, velocity = 100, channel = 1) => {
        const ch = Math.max(0, Math.min(15, Math.round(channel) - 1));
        this.midiManager.injectMessage(
          new Uint8Array([0x90 | ch, Math.round(note) & 0x7f, Math.round(velocity) & 0x7f]),
          'Virtual MIDI'
        );
      },
    };

    this.syncMidiUI();
  }

  private persistMidi(): void {
    saveMidiConfig({
      mappings: this.midiMappings,
      keyboardMode: this.midiKeyboardMode,
    });
  }

  private pulseMidiLed(): void {
    this.midiLed.classList.add('is-flash');
    if (this.midiLedTimer !== null) window.clearTimeout(this.midiLedTimer);
    this.midiLedTimer = window.setTimeout(() => {
      this.midiLed.classList.remove('is-flash');
    }, 180);
  }

  private syncMidiUI(): void {
    if (!this.midiPopover || !this.midiManager) return;
    const count = this.midiMappings.length;
    this.midiBtn.classList.toggle('is-active', this.midiManager.getStatus() === 'connected' || count > 0);
    this.midiBtn.setAttribute(
      'aria-pressed',
      this.midiManager.getStatus() === 'connected' ? 'true' : 'false'
    );
    this.midiCountBadge.hidden = count === 0;
    this.midiCountBadge.textContent = String(count);

    this.midiPopover.sync({
      status: this.midiManager.getStatus(),
      inputs: this.midiManager.getInputs(),
      selectedInputId: this.midiManager.getSelectedInputId(),
      keyboardMode: this.midiKeyboardMode,
      mappings: this.midiMappings,
      isLearning: this.midiLearnPhase !== 'off',
      lastActivity: this.midiManager.getLastActivity(),
    });
  }

  private setMidiLearning(phase: 'off' | 'pick-target' | 'await-cc', target?: MidiTarget): void {
    if (phase !== 'off' && this.isDriftLinking) {
      this.setDriftLinking(false);
    }
    this.midiLearnPhase = phase;
    this.pendingMidiTarget = phase === 'await-cc' && target ? target : null;
    document.body.classList.toggle('is-midi-learning', phase !== 'off');
    this.midiLearnBanner.hidden = phase === 'off';

    if (phase === 'pick-target') {
      this.midiLearnText.innerHTML =
        '<strong>MIDI LEARN</strong> — Click any slider, fader, or Biosphere control';
    } else if (phase === 'await-cc' && target) {
      this.midiLearnText.innerHTML = `<strong>MIDI LEARN</strong> — Move any knob or fader for <em>${formatMidiTargetLabel(target)}</em>`;
    }
    this.syncMidiUI();
  }

  private resolveMidiTargetFromElement(el: HTMLElement): MidiTarget | null {
    const midiScope = el.dataset.midiScope;
    const midiParam = el.dataset.midiParam;
    if (midiScope && midiParam) {
      if (midiScope === 'global') {
        return { scope: 'global', param: midiParam as MidiGlobalParam };
      }
      if (midiScope === 'biosphere') {
        return { scope: 'biosphere', param: midiParam as MidiBiosphereParam };
      }
    }

    const driftScope = el.dataset.driftScope;
    const driftParam = el.dataset.driftParam;
    if (!driftParam || driftParam === 'pitch') return null;

    if (driftScope === 'channel' && this.selectedSequenceId) {
      const idx = this.store.getState().sequences.findIndex((s) => s.id === this.selectedSequenceId);
      if (idx < 0) return null;
      return {
        scope: 'channel',
        channelIndex: idx,
        param: driftParam as MidiChannelParam,
      };
    }
    if (driftScope === 'global') {
      return {
        scope: 'global',
        param: driftParam as MidiGlobalParam,
      };
    }
    return null;
  }

  private bindMidiInteractions(): void {
    this.root.querySelector('#midi-learn-cancel')?.addEventListener('click', () => {
      this.setMidiLearning('off');
    });

    this.root.addEventListener(
      'click',
      (e) => {
        if (this.midiLearnPhase === 'off') return;
        const targetEl = e.target as HTMLElement | null;
        if (!targetEl || targetEl.closest('#midi-learn-cancel')) return;
        const host = targetEl.closest(
          '[data-midi-param], [data-drift-param]:not([data-drift-param="pitch"])'
        ) as HTMLElement | null;
        if (!host) return;
        const resolved = this.resolveMidiTargetFromElement(host);
        if (!resolved) return;
        e.preventDefault();
        e.stopPropagation();
        this.setMidiLearning('await-cc', resolved);
      },
      true
    );
  }

  private handleMidiCC(cc: number, norm01: number, midiChannel: number, deviceName: string): void {
    this.pulseMidiLed();

    if (this.midiLearnPhase === 'await-cc' && this.pendingMidiTarget) {
      const target = this.pendingMidiTarget;
      const tKey = midiTargetKey(target);
      const filtered = this.midiMappings.filter(
        (m) => midiTargetKey(m.target) !== tKey && !(m.cc === cc && m.midiChannel === midiChannel)
      );
      const created: MidiMapping = {
        id: `mm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        cc,
        midiChannel,
        deviceName,
        target,
      };
      this.midiMappings = [...filtered, created];
      this.persistMidi();
      applyMidiTargetValue(this.store, target, norm01);
      this.setMidiLearning('off');
      this.closeAllPopovers();
      this.midiPopoverEl.hidden = false;
      this.midiBtn.classList.add('is-open');
      this.midiBtn.setAttribute('aria-expanded', 'true');
      this.showToast(`Mapped CC ${cc} → ${formatMidiTargetLabel(target)}`);
      return;
    }

    const matches = this.midiMappings.filter(
      (m) => m.cc === cc && m.midiChannel === midiChannel
    );
    for (const m of matches) {
      applyMidiTargetValue(this.store, m.target, norm01);
    }
    this.syncMidiUI();
  }

  private handleMidiNoteOn(
    midiNote: number,
    velocity01: number,
    _midiChannel: number,
    _deviceName: string
  ): void {
    this.pulseMidiLed();
    const state = this.store.getState();

    if (this.midiKeyboardMode === 'play-selected') {
      const seq = state.sequences.find((s) => s.id === this.selectedSequenceId);
      if (seq && seq.source.kind !== 'empty') {
        const noteName = midiNoteToName(midiNote);
        this.engine.auditionSequenceAtNote(seq, noteName, velocity01);
        this.voiceRail.pulseBlade(seq.id);
        this.sculptorPanel.pulse();
        this.orbitCanvas?.triggerRipple(seq.id);
      }
    } else if (this.midiKeyboardMode === 'toggle-channels') {
      const whiteKeys = [48, 50, 52, 53, 55, 57, 59, 60];
      const idx = whiteKeys.indexOf(midiNote);
      if (idx >= 0 && state.sequences[idx]) {
        this.handleToggleSequence(state.sequences[idx].id);
      }
    }
    this.syncMidiUI();
  }

  public destroy(): void {
    this.stopAutoMorph();
    this.midiManager?.destroy();
    if (this.midiLedTimer !== null) {
      window.clearTimeout(this.midiLedTimer);
    }
    if (this.recTimer !== null) {
      window.clearInterval(this.recTimer);
    }
    if (this.sleepInterval !== null) {
      window.clearInterval(this.sleepInterval);
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
    }
    this.engine.stop();
  }
}
