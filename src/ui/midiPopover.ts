import type { MidiActivity, MidiInputInfo, MidiStatus } from '../audio/midi';
import { formatMidiTargetLabel } from '../state/midiMeta';
import type { MidiKeyboardMode, MidiMapping } from '../types';
import { icons } from './icons';

export interface MidiPopoverCallbacks {
  onConnect: () => void;
  onToggleLearn: () => void;
  onSelectInput: (id: string | 'all') => void;
  onSetKeyboardMode: (mode: MidiKeyboardMode) => void;
  onRemoveMapping: (id: string) => void;
  onClearAll: () => void;
}

export interface MidiPopoverViewState {
  status: MidiStatus;
  inputs: MidiInputInfo[];
  selectedInputId: string | 'all';
  keyboardMode: MidiKeyboardMode;
  mappings: MidiMapping[];
  isLearning: boolean;
  lastActivity: MidiActivity | null;
}

export class MidiPopover {
  private el: HTMLElement;
  private cb: MidiPopoverCallbacks;
  private connectBtn!: HTMLButtonElement;
  private learnBtn!: HTMLButtonElement;
  private deviceSelect!: HTMLSelectElement;
  private kbSelect!: HTMLSelectElement;
  private statusEl!: HTMLElement;
  private listEl!: HTMLElement;
  private clearBtn!: HTMLButtonElement;

  constructor(el: HTMLElement, callbacks: MidiPopoverCallbacks) {
    this.el = el;
    this.cb = callbacks;
    this.build();
  }

  private build(): void {
    this.el.innerHTML = '';

    // Header
    const head = document.createElement('div');
    head.className = 'tape-pop-head';
    head.innerHTML = `<span>MIDI MATRIX</span>`;

    const actions = document.createElement('div');
    actions.className = 'scene-head-actions';

    this.connectBtn = document.createElement('button');
    this.connectBtn.type = 'button';
    this.connectBtn.className = 'scene-chip-btn';
    this.connectBtn.textContent = 'Connect';
    this.connectBtn.title = 'Connect MIDI controller';
    this.connectBtn.addEventListener('click', () => this.cb.onConnect());

    this.learnBtn = document.createElement('button');
    this.learnBtn.type = 'button';
    this.learnBtn.id = 'midi-learn-btn';
    this.learnBtn.className = 'scene-chip-btn is-accent';
    this.learnBtn.textContent = '+ Learn';
    this.learnBtn.title = 'Bind hardware knob or fader';
    this.learnBtn.addEventListener('click', () => this.cb.onToggleLearn());

    actions.appendChild(this.connectBtn);
    actions.appendChild(this.learnBtn);
    head.appendChild(actions);
    this.el.appendChild(head);

    // Input Device & Keyboard Mode
    const grid = document.createElement('div');
    grid.className = 'midi-controls-grid';

    const devWrap = document.createElement('label');
    devWrap.className = 'midi-field';
    devWrap.innerHTML = `<span class="scene-section-label">INPUT</span>`;
    this.deviceSelect = document.createElement('select');
    this.deviceSelect.className = 'scene-morph-select';
    this.deviceSelect.addEventListener('change', () => {
      this.cb.onSelectInput(this.deviceSelect.value || 'all');
    });
    devWrap.appendChild(this.deviceSelect);

    const kbWrap = document.createElement('label');
    kbWrap.className = 'midi-field';
    kbWrap.innerHTML = `<span class="scene-section-label">KEYS</span>`;
    this.kbSelect = document.createElement('select');
    this.kbSelect.className = 'scene-morph-select';
    const modes: Array<{ value: MidiKeyboardMode; label: string }> = [
      { value: 'play-selected', label: 'Play Selected Synth' },
      { value: 'toggle-channels', label: 'Toggle Channels (C3–C4)' },
      { value: 'off', label: 'Off' },
    ];
    for (const m of modes) {
      const opt = document.createElement('option');
      opt.value = m.value;
      opt.textContent = m.label;
      this.kbSelect.appendChild(opt);
    }
    this.kbSelect.addEventListener('change', () => {
      this.cb.onSetKeyboardMode(this.kbSelect.value as MidiKeyboardMode);
    });
    kbWrap.appendChild(this.kbSelect);

    grid.appendChild(devWrap);
    grid.appendChild(kbWrap);
    this.el.appendChild(grid);

    // Status / Last activity readout
    this.statusEl = document.createElement('div');
    this.statusEl.className = 'midi-status-bar';
    this.statusEl.textContent = 'Click Connect to enable hardware MIDI controllers.';
    this.el.appendChild(this.statusEl);

    // Mappings List
    const listHead = document.createElement('div');
    listHead.className = 'scene-section-head';
    listHead.innerHTML = `<span class="scene-section-label">CC MAPPINGS</span>`;
    this.clearBtn = document.createElement('button');
    this.clearBtn.type = 'button';
    this.clearBtn.className = 'scene-mini-link';
    this.clearBtn.textContent = 'Clear All';
    this.clearBtn.title = 'Clear MIDI mappings';
    this.clearBtn.addEventListener('click', () => this.cb.onClearAll());
    listHead.appendChild(this.clearBtn);
    this.el.appendChild(listHead);

    this.listEl = document.createElement('div');
    this.listEl.className = 'midi-map-list';
    this.el.appendChild(this.listEl);
  }

  public sync(state: MidiPopoverViewState): void {
    // Connect button
    if (state.status === 'connected') {
      this.connectBtn.textContent = `${state.inputs.length} Online`;
      this.connectBtn.classList.add('is-online');
      this.connectBtn.disabled = false;
    } else if (state.status === 'unsupported') {
      this.connectBtn.textContent = 'No WebMIDI';
      this.connectBtn.classList.remove('is-online');
      this.connectBtn.disabled = true;
    } else if (state.status === 'denied') {
      this.connectBtn.textContent = 'Retry';
      this.connectBtn.classList.remove('is-online');
      this.connectBtn.disabled = false;
    } else {
      this.connectBtn.textContent = 'Connect';
      this.connectBtn.classList.remove('is-online');
      this.connectBtn.disabled = false;
    }

    this.learnBtn.classList.toggle('is-linking', state.isLearning);
    this.learnBtn.textContent = state.isLearning ? 'Cancel' : '+ Learn';

    // Device options
    this.deviceSelect.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'All MIDI Inputs';
    this.deviceSelect.appendChild(allOpt);
    for (const dev of state.inputs) {
      const opt = document.createElement('option');
      opt.value = dev.id;
      opt.textContent = dev.name;
      this.deviceSelect.appendChild(opt);
    }
    this.deviceSelect.value = state.selectedInputId;

    this.kbSelect.value = state.keyboardMode;

    // Status line
    if (state.lastActivity) {
      const a = state.lastActivity;
      this.statusEl.textContent =
        a.kind === 'cc'
          ? `Last: CC ${a.data1} · Ch ${a.channel} (${a.data2}) — ${a.deviceName}`
          : `Last: Note ${a.data1} · Ch ${a.channel} (vel ${a.data2})`;
      this.statusEl.classList.add('is-live');
    } else {
      this.statusEl.classList.remove('is-live');
      if (state.status === 'unsupported') {
        this.statusEl.textContent = 'Web MIDI is unavailable in this browser (virtual input still supported).';
      } else if (state.status === 'denied') {
        this.statusEl.textContent = 'MIDI access denied — check browser permissions and click Retry.';
      } else if (state.status === 'connected' && state.inputs.length === 0) {
        this.statusEl.textContent = 'Connected — plug in a USB MIDI controller to begin.';
      } else if (state.status === 'connected') {
        this.statusEl.textContent = 'Ready — click + Learn then touch any slider & hardware knob.';
      } else {
        this.statusEl.textContent = 'Click Connect to link physical MIDI knobs, faders & keys.';
      }
    }

    // Mappings list
    this.clearBtn.hidden = state.mappings.length === 0;
    this.listEl.innerHTML = '';
    if (state.mappings.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'scene-empty';
      empty.textContent = 'No CC mappings yet — click + Learn to bind a control.';
      this.listEl.appendChild(empty);
      return;
    }

    for (const m of state.mappings) {
      const row = document.createElement('div');
      row.className = 'midi-map-row';

      const badge = document.createElement('span');
      badge.className = 'midi-cc-badge';
      badge.textContent = `CC ${m.cc} · CH ${m.midiChannel}`;

      const lbl = document.createElement('span');
      lbl.className = 'midi-map-target';
      lbl.textContent = formatMidiTargetLabel(m.target);
      lbl.title = m.deviceName ? `Bound from ${m.deviceName}` : lbl.textContent;

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'scene-icon-btn is-danger';
      rmBtn.innerHTML = icons.close;
      rmBtn.title = 'Remove mapping';
      rmBtn.addEventListener('click', () => this.cb.onRemoveMapping(m.id));

      row.appendChild(badge);
      row.appendChild(lbl);
      row.appendChild(rmBtn);
      this.listEl.appendChild(row);
    }
  }
}
