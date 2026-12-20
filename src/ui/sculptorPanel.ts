import { loadSampleFile } from '../audio/samples';
import { SYNTH_CATALOG } from '../audio/synths';
import { countActivePulses } from '../music/euclidean';
import { ALL_NOTES, SCALES, isNoteInScale } from '../music/scales';
import { computeSpreadBounds, driftTargetKey, getDriftParamMeta } from '../state/driftMeta';
import {
  BEAT_LENGTHS,
  EVOLVE_RATES,
  MAX_EXTERNAL_SAMPLES,
  STUTTER_RATES,
  type BeatLength,
  type ChannelDriftParam,
  type DriftPatch,
  type DriftTarget,
  type ScaleId,
  type Sequence,
  type SoundSlot,
} from '../types';
import { icons, voiceSigils } from './icons';

export interface SculptorCallbacks {
  onTogglePlay: (id: string) => void;
  onAudition: (seq: Sequence) => void;
  onUpdate: (id: string, patch: Partial<Sequence>) => void;
  onSetLength: (id: string, length: BeatLength) => void;
  onToggleBeat: (id: string, beatIndex: number) => void;
  onApplyEuclidean: (id: string, pulses: number, rotation?: number) => void;
  onRotateSteps: (id: string, delta: number) => void;
  onEvolveNow: (id: string) => void;
  onQuickAttachDrift: (target: DriftTarget) => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
  onClearSlot: (slotIndex: number) => void;
  onRestoreSlot: (slotIndex: number) => void;
  onLoadSampleIntoSlot: (
    slotIndex: number,
    sampleId: string,
    sampleName: string,
    assignSeqId?: string
  ) => boolean;
  onAssignSample: (id: string, sampleId: string, sampleName: string) => boolean;
  onGetAudioContext: () => AudioContext;
  onToast: (message: string, isError?: boolean) => void;
}

interface CapillaryFaderRef {
  key:
    | 'volume'
    | 'decay'
    | 'brightness'
    | 'reverbSend'
    | 'delaySend'
    | 'chorus'
    | 'stutterDepth'
    | 'triggerProb'
    | 'toneDrift'
    | 'panDrift';
  min: number;
  max: number;
  wrap: HTMLElement;
  fill: HTMLElement;
  bead: HTMLElement;
  spreadEl: HTMLElement;
  ghostEl: HTMLElement;
  valEl: HTMLElement;
  sliderEl: HTMLElement;
}

export class SculptorPanel {
  public readonly el: HTMLElement;
  private callbacks: SculptorCallbacks;
  private seq: Sequence | null = null;
  private seqIndex = 1;
  private scaleId: ScaleId = 'c-lydian';
  private canDelete = false;
  private bankSig = '';
  private soundBank: SoundSlot[] = [];
  private driftPatches: DriftPatch[] = [];
  private driftEnabled = true;
  private stepButtons: HTMLButtonElement[] = [];
  private beatGridEl: HTMLElement | null = null;
  private faderRefs: CapillaryFaderRef[] = [];
  private panWrapEl: HTMLElement | null = null;
  private panValEl: HTMLElement | null = null;
  private panInputEl: HTMLInputElement | null = null;
  private panSpreadEl: HTMLElement | null = null;
  private panGhostEl: HTMLElement | null = null;
  private pitchDriftBtn: HTMLButtonElement | null = null;
  private livePitchEl: HTMLElement | null = null;
  private anchorPitchLabel = 'C4';
  private activeBeatIdx = -1;
  private fileInput!: HTMLInputElement;
  private pendingSlotIndex: number | null = null;
  private fxTab: 'field' | 'evolve' = 'field';
  private eucPulseReadoutEl: HTMLElement | null = null;
  private eucCountEl: HTMLElement | null = null;
  private autoMutateHintEl: HTMLElement | null = null;
  private evolveSummaryEl: HTMLElement | null = null;
  private evolveTabDotEl: HTMLElement | null = null;

  constructor(callbacks: SculptorCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('section');
    this.el.className = 'sculptor-panel';
    this.el.setAttribute('aria-label', 'Sound Sculptor');
    this.setupDragAndDrop();
  }

  private getBankSignature(bank: SoundSlot[]): string {
    return bank
      .map((s) =>
        s.kind === 'synth'
          ? `s:${s.voice}`
          : s.kind === 'sample'
            ? `x:${s.sampleId}`
            : `e:${s.index}`
      )
      .join('|');
  }

  public sync(
    seq: Sequence,
    index: number,
    scaleId: ScaleId,
    canDelete: boolean,
    soundBank: SoundSlot[],
    driftPatches: DriftPatch[],
    driftEnabled: boolean
  ): void {
    const prev = this.seq;
    const nextBankSig = this.getBankSignature(soundBank);

    const needsRebuild =
      !prev ||
      prev.id !== seq.id ||
      this.seqIndex !== index ||
      this.scaleId !== scaleId ||
      this.canDelete !== canDelete ||
      this.bankSig !== nextBankSig ||
      prev.length !== seq.length ||
      prev.source.kind !== seq.source.kind ||
      (prev.source.kind === 'synth' &&
        seq.source.kind === 'synth' &&
        prev.source.voice !== seq.source.voice) ||
      (prev.source.kind === 'sample' &&
        seq.source.kind === 'sample' &&
        prev.source.sampleId !== seq.source.sampleId) ||
      (prev.source.kind === 'empty' &&
        seq.source.kind === 'empty' &&
        prev.source.slotIndex !== seq.source.slotIndex) ||
      prev.note !== seq.note ||
      prev.pitchSemitones !== seq.pitchSemitones ||
      prev.stutterRate !== seq.stutterRate ||
      prev.evolveEvery !== seq.evolveEvery ||
      prev.isPlaying !== seq.isPlaying ||
      prev.muted !== seq.muted ||
      prev.solo !== seq.solo;

    this.seq = seq;
    this.seqIndex = index;
    this.scaleId = scaleId;
    this.canDelete = canDelete;
    this.soundBank = soundBank;
    this.bankSig = nextBankSig;
    this.driftPatches = driftPatches;
    this.driftEnabled = driftEnabled;
    this.el.style.setProperty('--seq-color', seq.color);

    if (needsRebuild) {
      this.render();
      this.syncDriftDecorations(seq);
      if (this.activeBeatIdx >= 0 && seq.isPlaying) {
        this.setActiveBeat(this.activeBeatIdx, false);
      } else {
        this.activeBeatIdx = -1;
      }
      return;
    }

    // Fast path: update beats and faders without tearing down pointer-captured DOM
    seq.steps.forEach((active, i) => {
      const btn = this.stepButtons[i];
      if (btn) {
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    });

    for (const ref of this.faderRefs) {
      const v = seq[ref.key];
      const pct = Math.max(0, Math.min(100, ((v - ref.min) / (ref.max - ref.min)) * 100));
      ref.fill.style.height = `${pct}%`;
      ref.bead.style.bottom = `calc(${pct}% - 5px)`;
      ref.valEl.textContent = `${Math.round(v * 100)}`;
      ref.sliderEl.setAttribute('aria-valuenow', String(Math.round(v * 100)));
    }

    if (this.panInputEl && this.panValEl) {
      this.panInputEl.value = String(seq.pan);
      this.panValEl.textContent = this.formatPan(seq.pan);
    }

    this.syncDriftDecorations(seq);

    const activeCount = countActivePulses(seq.steps);
    if (this.eucPulseReadoutEl) {
      this.eucPulseReadoutEl.textContent = `${activeCount} of ${seq.length} beats`;
    }
    if (this.eucCountEl) {
      this.eucCountEl.textContent = `${activeCount} / ${seq.length}`;
    }
    if (this.autoMutateHintEl) {
      this.autoMutateHintEl.textContent =
        seq.evolveEvery === 0 ? 'OFF' : `EVERY ${seq.evolveEvery} LOOPS`;
    }
    if (this.evolveSummaryEl) {
      this.evolveSummaryEl.textContent = this.formatEvolveSummary(seq);
    }
    if (this.evolveTabDotEl) {
      this.evolveTabDotEl.classList.toggle('is-active', this.hasGenerativeActive(seq));
    }
  }

  private getChannelPatch(seqId: string, param: ChannelDriftParam): DriftPatch | undefined {
    return this.driftPatches.find(
      (p) => p.target.scope === 'channel' && p.target.seqId === seqId && p.target.param === param
    );
  }

  private syncDriftDecorations(seq: Sequence): void {
    const pitchPatch = this.getChannelPatch(seq.id, 'pitch');
    if (this.pitchDriftBtn) {
      const isLit = this.driftEnabled && Boolean(pitchPatch?.enabled);
      this.pitchDriftBtn.classList.toggle('is-active', isLit);
      this.pitchDriftBtn.classList.toggle('is-attached', Boolean(pitchPatch));
      this.pitchDriftBtn.setAttribute('aria-pressed', isLit ? 'true' : 'false');
    }

    for (const ref of this.faderRefs) {
      const patch = this.getChannelPatch(seq.id, ref.key);
      const isActive = this.driftEnabled && Boolean(patch?.enabled);
      ref.wrap.classList.toggle('is-drifted', isActive);
      if (isActive && patch) {
        const bounds = computeSpreadBounds(patch.target, seq[ref.key], patch.spread);
        const span = ref.max - ref.min;
        const loPct = Math.max(0, Math.min(100, ((bounds.min - ref.min) / span) * 100));
        const hiPct = Math.max(0, Math.min(100, ((bounds.max - ref.min) / span) * 100));
        ref.spreadEl.style.bottom = `${loPct}%`;
        ref.spreadEl.style.height = `${Math.max(2, hiPct - loPct)}%`;
        ref.spreadEl.hidden = false;
      } else {
        ref.spreadEl.hidden = true;
        ref.ghostEl.hidden = true;
      }
    }

    if (this.panWrapEl && this.panSpreadEl && this.panGhostEl) {
      const panPatch = this.getChannelPatch(seq.id, 'pan');
      const isActive = this.driftEnabled && Boolean(panPatch?.enabled);
      this.panWrapEl.classList.toggle('is-drifted', isActive);
      if (isActive && panPatch) {
        const bounds = computeSpreadBounds(panPatch.target, seq.pan, panPatch.spread);
        const loPct = Math.max(0, Math.min(100, ((bounds.min + 1) / 2) * 100));
        const hiPct = Math.max(0, Math.min(100, ((bounds.max + 1) / 2) * 100));
        this.panSpreadEl.style.left = `${loPct}%`;
        this.panSpreadEl.style.width = `${Math.max(2, hiPct - loPct)}%`;
        this.panSpreadEl.hidden = false;
      } else {
        this.panSpreadEl.hidden = true;
        this.panGhostEl.hidden = true;
      }
    }
  }

  public setLiveDriftValues(seqId: string | null, driftValues: Record<string, number>): void {
    if (!this.seq || !seqId || this.seq.id !== seqId || !this.driftEnabled) {
      for (const ref of this.faderRefs) {
        ref.ghostEl.hidden = true;
      }
      if (this.panGhostEl) {
        this.panGhostEl.hidden = true;
      }
      return;
    }

    for (const ref of this.faderRefs) {
      const key = driftTargetKey({ scope: 'channel', seqId, param: ref.key });
      const val = driftValues[key];
      const patch = this.getChannelPatch(seqId, ref.key);
      if (val !== undefined && patch?.enabled) {
        const pct = Math.max(0, Math.min(100, ((val - ref.min) / (ref.max - ref.min)) * 100));
        ref.ghostEl.style.bottom = `calc(${pct}% - 3.5px)`;
        ref.ghostEl.hidden = false;
      } else {
        ref.ghostEl.hidden = true;
      }
    }

    if (this.panGhostEl) {
      const panKey = driftTargetKey({ scope: 'channel', seqId, param: 'pan' });
      const panVal = driftValues[panKey];
      const panPatch = this.getChannelPatch(seqId, 'pan');
      if (panVal !== undefined && panPatch?.enabled) {
        const pct = Math.max(0, Math.min(100, ((panVal + 1) / 2) * 100));
        this.panGhostEl.style.left = `calc(${pct}% - 3.5px)`;
        this.panGhostEl.hidden = false;
      } else {
        this.panGhostEl.hidden = true;
      }
    }
  }

  private hasGenerativeActive(seq: Sequence): boolean {
    return (
      seq.triggerProb < 0.995 ||
      seq.toneDrift > 0.01 ||
      seq.panDrift > 0.01 ||
      seq.evolveEvery > 0
    );
  }

  public flashMutated(): void {
    const grid = this.beatGridEl;
    if (!grid) return;
    grid.classList.remove('is-mutated');
    void grid.offsetWidth;
    grid.classList.add('is-mutated');
  }

  private formatEvolveSummary(seq: Sequence): string {
    const parts: string[] = [];
    if (seq.triggerProb < 0.99) {
      parts.push(`${Math.round(seq.triggerProb * 100)}% play chance`);
    }
    if (seq.toneDrift > 0.01) {
      parts.push(`Tone LFO ${Math.round(seq.toneDrift * 100)}%`);
    }
    if (seq.panDrift > 0.01) {
      parts.push(`Pan LFO ${Math.round(seq.panDrift * 100)}%`);
    }
    if (seq.evolveEvery > 0) {
      parts.push(`mutates every ${seq.evolveEvery} loops`);
    }
    if (parts.length === 0) {
      return 'Lower Chance to skip beats · raise LFOs for motion';
    }
    return parts.join(' · ');
  }

  public setActivePitch(pitch: string | null): void {
    if (!this.livePitchEl) return;
    if (!pitch) {
      this.livePitchEl.textContent = this.anchorPitchLabel;
      this.livePitchEl.classList.remove('is-drifting');
      return;
    }
    this.livePitchEl.textContent = pitch;
    this.livePitchEl.classList.toggle('is-drifting', pitch !== this.anchorPitchLabel);
  }

  public setActiveBeat(stepIndex: number, didTrigger: boolean, skippedByProb = false): void {
    if (!this.seq || stepIndex < 0) {
      this.activeBeatIdx = -1;
      for (const btn of this.stepButtons) {
        btn.classList.remove('is-playing', 'is-triggered', 'is-skipped');
      }
      return;
    }

    const idx = stepIndex % this.seq.length;
    this.activeBeatIdx = idx;

    this.stepButtons.forEach((btn, i) => {
      const isNow = i === idx;
      btn.classList.toggle('is-playing', isNow);
      if (isNow && didTrigger) {
        btn.classList.remove('is-triggered', 'is-skipped');
        void btn.offsetWidth;
        btn.classList.add('is-triggered');
      } else if (isNow && skippedByProb) {
        btn.classList.remove('is-triggered', 'is-skipped');
        void btn.offsetWidth;
        btn.classList.add('is-skipped');
      }
    });

    if (didTrigger) {
      this.pulse();
    }
  }

  public pulse(): void {
    this.el.classList.remove('is-pulsing');
    void this.el.offsetWidth;
    this.el.classList.add('is-pulsing');
  }

  private setupDragAndDrop(): void {
    let dragCounter = 0;

    this.el.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragCounter++;
      this.el.classList.add('is-dragover');
    });

    this.el.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });

    this.el.addEventListener('dragleave', () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) this.el.classList.remove('is-dragover');
    });

    this.el.addEventListener('drop', async (e) => {
      e.preventDefault();
      dragCounter = 0;
      this.el.classList.remove('is-dragover');
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      const slotEl = (e.target as HTMLElement)?.closest('[data-slot-index]') as HTMLElement | null;
      const slotIdx = slotEl ? parseInt(slotEl.dataset.slotIndex || '', 10) : null;
      await this.handleAudioFile(file, Number.isFinite(slotIdx) ? slotIdx : null);
    });
  }

  private async handleAudioFile(file: File, targetSlotIndex: number | null): Promise<void> {
    if (!this.seq) return;
    const seqId = this.seq.id;
    const wasPlaying = this.seq.isPlaying;
    try {
      const ctx = this.callbacks.onGetAudioContext();
      const loaded = await loadSampleFile(ctx, file);
      const ok =
        targetSlotIndex !== null
          ? this.callbacks.onLoadSampleIntoSlot(targetSlotIndex, loaded.id, loaded.name, seqId)
          : this.callbacks.onAssignSample(seqId, loaded.id, loaded.name);

      if (!ok) return;
      this.callbacks.onToast(`Loaded "${loaded.name}"`);
      if (!wasPlaying && this.seq) {
        this.callbacks.onAudition(this.seq);
      }
    } catch (err) {
      this.callbacks.onToast(
        err instanceof Error ? err.message : 'Failed to load audio file.',
        true
      );
    }
  }

  private render(): void {
    const seq = this.seq;
    if (!seq) return;

    this.el.innerHTML = '';
    this.faderRefs = [];
    this.panWrapEl = null;
    this.panValEl = null;
    this.panInputEl = null;
    this.panSpreadEl = null;
    this.panGhostEl = null;
    this.pitchDriftBtn = null;
    this.eucPulseReadoutEl = null;
    this.eucCountEl = null;
    this.evolveSummaryEl = null;
    this.evolveTabDotEl = null;

    // Hidden file input
    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.wav,.mp3,.ogg,.flac,.m4a,audio/*';
    this.fileInput.className = 'sr-only';
    this.fileInput.addEventListener('change', async () => {
      const file = this.fileInput.files?.[0];
      const slotIdx = this.pendingSlotIndex;
      this.pendingSlotIndex = null;
      if (file) {
        await this.handleAudioFile(file, slotIdx);
        this.fileInput.value = '';
      }
    });
    this.el.appendChild(this.fileInput);

    // 1. Sculptor Header
    const header = document.createElement('div');
    header.className = 'sculptor-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'sculptor-title-wrap';

    const eyebrow = document.createElement('span');
    eyebrow.className = 'sculptor-eyebrow';
    eyebrow.textContent = `CHANNEL ${String(this.seqIndex).padStart(2, '0')}`;

    const voiceTitle = document.createElement('div');
    voiceTitle.className = 'sculptor-voice-name';
    const voiceLabel = this.getSequenceTitle(seq);
    voiceTitle.innerHTML = `<span class="sculptor-dot"></span><span>${this.escapeHtml(voiceLabel)}</span>`;

    titleWrap.appendChild(eyebrow);
    titleWrap.appendChild(voiceTitle);

    const headActions = document.createElement('div');
    headActions.className = 'sculptor-head-actions';

    const triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.className = `sculptor-pill-btn ${seq.isPlaying ? 'is-active' : ''}`;
    triggerBtn.innerHTML = `${seq.isPlaying ? icons.stop : icons.play}<span>${seq.isPlaying ? 'Halt' : 'Trigger'}</span>`;
    triggerBtn.setAttribute('aria-pressed', seq.isPlaying ? 'true' : 'false');
    triggerBtn.addEventListener('click', () => this.callbacks.onTogglePlay(seq.id));

    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = 'preview-btn';
    previewBtn.innerHTML = `${icons.audition}<span>Preview</span>`;
    previewBtn.setAttribute('aria-label', 'Preview tone');
    previewBtn.addEventListener('click', () => this.callbacks.onAudition(seq));

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'icon-btn';
    dupBtn.innerHTML = icons.copy;
    dupBtn.title = 'Duplicate channel';
    dupBtn.setAttribute('aria-label', 'Duplicate sequence');
    dupBtn.addEventListener('click', () => this.callbacks.onDuplicate(seq.id));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn';
    delBtn.innerHTML = icons.trash;
    delBtn.title = 'Remove channel';
    delBtn.setAttribute('aria-label', 'Remove sequence');
    delBtn.disabled = !this.canDelete;
    delBtn.addEventListener('click', () => this.callbacks.onRemove(seq.id));

    headActions.appendChild(triggerBtn);
    headActions.appendChild(previewBtn);
    headActions.appendChild(dupBtn);
    headActions.appendChild(delBtn);

    header.appendChild(titleWrap);
    header.appendChild(headActions);
    this.el.appendChild(header);

    // 2. 8-Slot Sound Bank (Max 4 External Samples, Clearable Built-In Slots)
    const bankSection = document.createElement('div');
    bankSection.className = 'sculptor-block';
    const extCount = this.soundBank.filter((s) => s.kind !== 'synth').length;
    bankSection.innerHTML = `<div class="block-label"><span>SOUND BANK</span><span class="block-hint" id="ext-sample-counter">EXT SAMPLES ${extCount} / ${MAX_EXTERNAL_SAMPLES}</span></div>`;

    const sigilGrid = document.createElement('div');
    sigilGrid.className = 'sigil-grid';

    for (const slot of this.soundBank) {
      const slotWrap = document.createElement('div');
      slotWrap.className = 'sigil-slot';
      slotWrap.dataset.slotIndex = String(slot.index);

      const isSelectedSlot =
        (slot.kind === 'synth' &&
          seq.source.kind === 'synth' &&
          seq.source.voice === slot.voice) ||
        (slot.kind === 'sample' &&
          seq.source.kind === 'sample' &&
          seq.source.sampleId === slot.sampleId) ||
        (slot.kind === 'empty' &&
          seq.source.kind === 'empty' &&
          seq.source.slotIndex === slot.index);

      slotWrap.classList.toggle('is-active', isSelectedSlot);
      slotWrap.classList.toggle('is-empty', slot.kind === 'empty');
      slotWrap.classList.toggle('is-external', slot.kind === 'sample');

      const padBtn = document.createElement('button');
      padBtn.type = 'button';
      padBtn.className = 'sigil-pad';
      padBtn.setAttribute('aria-pressed', isSelectedSlot ? 'true' : 'false');

      if (slot.kind === 'synth') {
        const meta = SYNTH_CATALOG.find((m) => m.id === slot.voice)!;
        padBtn.title = `${meta.label} — ${meta.shortDesc}`;
        padBtn.innerHTML = `<span class="sigil-glyph">${voiceSigils[slot.voice]}</span><span class="sigil-name">${meta.label}</span>`;
        padBtn.addEventListener('click', () => {
          const wasPlaying = seq.isPlaying;
          this.callbacks.onUpdate(seq.id, {
            source: { kind: 'synth', voice: slot.voice },
            name: meta.label,
          });
          if (!wasPlaying) {
            this.callbacks.onAudition({
              ...seq,
              source: { kind: 'synth', voice: slot.voice },
              name: meta.label,
            });
          }
        });
      } else if (slot.kind === 'sample') {
        padBtn.title = `External sample: ${slot.sampleName} (click to assign, drop file to replace)`;
        padBtn.innerHTML = `<span class="sigil-glyph">${icons.samplePort}</span><span class="sigil-name">${this.escapeHtml(slot.sampleName)}</span>`;
        padBtn.addEventListener('click', () => {
          const wasPlaying = seq.isPlaying;
          const nextSrc = {
            kind: 'sample' as const,
            sampleId: slot.sampleId,
            sampleName: slot.sampleName,
          };
          this.callbacks.onUpdate(seq.id, { source: nextSrc, name: slot.sampleName });
          if (!wasPlaying) {
            this.callbacks.onAudition({ ...seq, source: nextSrc, name: slot.sampleName });
          }
        });
      } else {
        const defMeta = SYNTH_CATALOG.find((m) => m.id === slot.defaultVoice);
        padBtn.title = `Empty slot (replaces ${defMeta?.label ?? 'synth'}) — click or drop .wav/.mp3`;
        padBtn.innerHTML = `<span class="sigil-glyph">${icons.upload}</span><span class="sigil-name">Drop / Load</span>`;
        padBtn.addEventListener('click', () => {
          this.pendingSlotIndex = slot.index;
          this.fileInput.click();
        });
      }

      slotWrap.appendChild(padBtn);

      // Corner slot action buttons: Clear (×) and/or Restore (↺)
      const slotTools = document.createElement('div');
      slotTools.className = 'slot-tools';

      if (slot.kind !== 'empty') {
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'slot-mini-btn';
        clearBtn.innerHTML = icons.close;
        clearBtn.title =
          slot.kind === 'synth'
            ? 'Clear sound slot for external sample'
            : 'Clear external sample';
        clearBtn.setAttribute('aria-label', `Clear slot ${slot.index + 1}`);
        clearBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onClearSlot(slot.index);
        });
        slotTools.appendChild(clearBtn);
      }

      if (slot.kind !== 'synth') {
        const restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'slot-mini-btn';
        restoreBtn.innerHTML = icons.restore;
        const origLabel = SYNTH_CATALOG.find((m) => m.id === slot.defaultVoice)?.label ?? 'synth';
        restoreBtn.title = `Restore ${origLabel}`;
        restoreBtn.setAttribute('aria-label', `Restore slot ${slot.index + 1}`);
        restoreBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onRestoreSlot(slot.index);
        });
        slotTools.appendChild(restoreBtn);
      }

      slotWrap.appendChild(slotTools);
      sigilGrid.appendChild(slotWrap);
    }

    bankSection.appendChild(sigilGrid);
    this.el.appendChild(bankSection);

    // 3. Compact Cycle & Pitch Row
    const cyclePitchRow = document.createElement('div');
    cyclePitchRow.className = 'cycle-pitch-row';

    // Left: 9 Orbital Cycle Lengths
    const lenWrap = document.createElement('div');
    lenWrap.className = 'sculptor-block';
    lenWrap.innerHTML = `<div class="block-label"><span>CYCLE</span><span class="block-hint">${seq.length}B</span></div>`;

    const lenMatrix = document.createElement('div');
    lenMatrix.className = 'length-matrix';
    for (const len of BEAT_LENGTHS) {
      const isCurrent = seq.length === len;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `len-pill ${isCurrent ? 'is-active' : ''}`;
      btn.textContent = String(len);
      btn.setAttribute('aria-pressed', isCurrent ? 'true' : 'false');
      btn.setAttribute('aria-label', `${len} ${len === 1 ? 'beat' : 'beats'}`);
      btn.addEventListener('click', () => this.callbacks.onSetLength(seq.id, len));
      lenMatrix.appendChild(btn);
    }
    lenWrap.appendChild(lenMatrix);

    // Right: Compact Pitch Stepper + Dropdown
    const pitchWrap = document.createElement('div');
    pitchWrap.className = 'sculptor-block pitch-compact';

    if (seq.source.kind === 'sample') {
      const st = seq.pitchSemitones;
      this.anchorPitchLabel = st === 0 ? '0 st' : st > 0 ? `+${st} st` : `${st} st`;
      pitchWrap.innerHTML = `<div class="block-label"><span>PITCH</span><span class="block-hint" id="sculptor-live-pitch">${this.anchorPitchLabel}</span></div>`;
      this.livePitchEl = pitchWrap.querySelector('#sculptor-live-pitch');
      const stepper = document.createElement('div');
      stepper.className = 'pitch-stepper';

      const dec = document.createElement('button');
      dec.type = 'button';
      dec.className = 'pitch-step-btn';
      dec.textContent = '‹';
      dec.setAttribute('aria-label', 'Lower pitch');
      dec.disabled = st <= -12;
      dec.addEventListener('click', () => {
        const next = Math.max(-12, st - 1);
        const wasPlaying = seq.isPlaying;
        this.callbacks.onUpdate(seq.id, { pitchSemitones: next });
        if (!wasPlaying) this.callbacks.onAudition({ ...seq, pitchSemitones: next });
      });

      const select = document.createElement('select');
      select.className = 'pitch-select';
      select.setAttribute('aria-label', 'Sample semitones');
      for (let s = -12; s <= 12; s++) {
        const opt = document.createElement('option');
        opt.value = String(s);
        opt.textContent = s === 0 ? '0 st' : s > 0 ? `+${s} st` : `${s} st`;
        if (s === st) opt.selected = true;
        select.appendChild(opt);
      }
      select.addEventListener('change', () => {
        const next = parseInt(select.value, 10) || 0;
        const wasPlaying = seq.isPlaying;
        this.callbacks.onUpdate(seq.id, { pitchSemitones: next });
        if (!wasPlaying) this.callbacks.onAudition({ ...seq, pitchSemitones: next });
      });

      const inc = document.createElement('button');
      inc.type = 'button';
      inc.className = 'pitch-step-btn';
      inc.textContent = '›';
      inc.setAttribute('aria-label', 'Raise pitch');
      inc.disabled = st >= 12;
      inc.addEventListener('click', () => {
        const next = Math.min(12, st + 1);
        const wasPlaying = seq.isPlaying;
        this.callbacks.onUpdate(seq.id, { pitchSemitones: next });
        if (!wasPlaying) this.callbacks.onAudition({ ...seq, pitchSemitones: next });
      });

      stepper.appendChild(dec);
      stepper.appendChild(select);
      stepper.appendChild(inc);

      const pitchControlsRow = document.createElement('div');
      pitchControlsRow.className = 'pitch-controls-row';
      const pitchDriftBtn = document.createElement('button');
      pitchDriftBtn.type = 'button';
      pitchDriftBtn.className = 'pitch-drift-pin';
      pitchDriftBtn.dataset.driftScope = 'channel';
      pitchDriftBtn.dataset.driftParam = 'pitch';
      pitchDriftBtn.innerHTML = icons.drift;
      pitchDriftBtn.title = 'Attach or edit Pitch Drift';
      pitchDriftBtn.setAttribute('aria-label', 'Attach Pitch Drift');
      pitchDriftBtn.addEventListener('click', () =>
        this.callbacks.onQuickAttachDrift({ scope: 'channel', seqId: seq.id, param: 'pitch' })
      );
      this.pitchDriftBtn = pitchDriftBtn;
      pitchControlsRow.appendChild(stepper);
      pitchControlsRow.appendChild(pitchDriftBtn);
      pitchWrap.appendChild(pitchControlsRow);
    } else {
      const scaleNotes = SCALES[this.scaleId].notes;
      this.anchorPitchLabel = seq.note;
      pitchWrap.innerHTML = `<div class="block-label"><span>PITCH</span><span class="block-hint" id="sculptor-live-pitch">${seq.note}</span></div>`;
      this.livePitchEl = pitchWrap.querySelector('#sculptor-live-pitch');
      const stepper = document.createElement('div');
      stepper.className = 'pitch-stepper';

      const stepInScale = (dir: -1 | 1) => {
        const list = isNoteInScale(seq.note, this.scaleId) ? scaleNotes : [...ALL_NOTES];
        const curIdx = list.indexOf(seq.note);
        const nextIdx =
          curIdx === -1 ? 0 : Math.max(0, Math.min(list.length - 1, curIdx + dir));
        const nextNote = list[nextIdx];
        if (!nextNote || nextNote === seq.note) return;
        const wasPlaying = seq.isPlaying;
        this.callbacks.onUpdate(seq.id, { note: nextNote });
        if (!wasPlaying) this.callbacks.onAudition({ ...seq, note: nextNote });
      };

      const dec = document.createElement('button');
      dec.type = 'button';
      dec.className = 'pitch-step-btn';
      dec.textContent = '‹';
      dec.setAttribute('aria-label', 'Previous scale note');
      dec.addEventListener('click', () => stepInScale(-1));

      const select = document.createElement('select');
      select.className = 'pitch-select';
      select.setAttribute('aria-label', 'Sequence note');

      const inGrp = document.createElement('optgroup');
      inGrp.label = SCALES[this.scaleId].label;
      for (const n of scaleNotes) {
        const opt = document.createElement('option');
        opt.value = n;
        opt.textContent = n;
        if (seq.note === n) opt.selected = true;
        inGrp.appendChild(opt);
      }
      select.appendChild(inGrp);

      if (this.scaleId !== 'chromatic') {
        const outGrp = document.createElement('optgroup');
        outGrp.label = 'Chromatic';
        for (const n of ALL_NOTES) {
          if (isNoteInScale(n, this.scaleId)) continue;
          const opt = document.createElement('option');
          opt.value = n;
          opt.textContent = n;
          if (seq.note === n) opt.selected = true;
          outGrp.appendChild(opt);
        }
        select.appendChild(outGrp);
      }

      select.addEventListener('change', () => {
        const nextNote = select.value;
        const wasPlaying = seq.isPlaying;
        this.callbacks.onUpdate(seq.id, { note: nextNote });
        if (!wasPlaying) this.callbacks.onAudition({ ...seq, note: nextNote });
      });

      const inc = document.createElement('button');
      inc.type = 'button';
      inc.className = 'pitch-step-btn';
      inc.textContent = '›';
      inc.setAttribute('aria-label', 'Next scale note');
      inc.addEventListener('click', () => stepInScale(1));

      stepper.appendChild(dec);
      stepper.appendChild(select);
      stepper.appendChild(inc);

      const pitchControlsRow = document.createElement('div');
      pitchControlsRow.className = 'pitch-controls-row';
      const pitchDriftBtn = document.createElement('button');
      pitchDriftBtn.type = 'button';
      pitchDriftBtn.className = 'pitch-drift-pin';
      pitchDriftBtn.dataset.driftScope = 'channel';
      pitchDriftBtn.dataset.driftParam = 'pitch';
      pitchDriftBtn.innerHTML = icons.drift;
      pitchDriftBtn.title = 'Attach or edit Pitch Drift';
      pitchDriftBtn.setAttribute('aria-label', 'Attach Pitch Drift');
      pitchDriftBtn.addEventListener('click', () =>
        this.callbacks.onQuickAttachDrift({ scope: 'channel', seqId: seq.id, param: 'pitch' })
      );
      this.pitchDriftBtn = pitchDriftBtn;
      pitchControlsRow.appendChild(stepper);
      pitchControlsRow.appendChild(pitchDriftBtn);
      pitchWrap.appendChild(pitchControlsRow);
    }

    cyclePitchRow.appendChild(lenWrap);
    cyclePitchRow.appendChild(pitchWrap);
    this.el.appendChild(cyclePitchRow);

    // 4. Linear Beat Crystal Matrix (1..N)
    const beatSection = document.createElement('div');
    beatSection.className = 'sculptor-block';
    beatSection.innerHTML = `<div class="block-label"><span>PULSE TRIGGERS</span><span class="block-hint">BEAT 1 → ${seq.length}</span></div>`;

    const grid = document.createElement('div');
    grid.className = `seq-beats ${seq.length >= 16 ? 'is-dense' : ''}`;
    grid.style.setProperty('--beat-count', String(seq.length));
    this.beatGridEl = grid;
    this.stepButtons = [];

    for (let i = 0; i < seq.length; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'beat-cell';
      if (i === 0) btn.classList.add('is-beat-one');
      if (i % 4 === 0 && i > 0) btn.classList.add('is-bar-start');
      if (seq.steps[i]) btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', seq.steps[i] ? 'true' : 'false');
      btn.setAttribute('aria-label', `Beat ${i + 1} of ${seq.length}`);

      const num = document.createElement('span');
      num.className = 'beat-num';
      num.textContent = String(i + 1);
      btn.appendChild(num);

      btn.addEventListener('click', () => this.callbacks.onToggleBeat(seq.id, i));
      grid.appendChild(btn);
      this.stepButtons.push(btn);
    }

    beatSection.appendChild(grid);
    this.el.appendChild(beatSection);

    // 5. Tabbed Lower Modulation Bay (FIELD | EVOLVE)
    const fxSection = document.createElement('div');
    fxSection.className = 'sculptor-block';

    const bayHead = document.createElement('div');
    bayHead.className = 'block-label fx-bay-header';

    const tabsWrap = document.createElement('div');
    tabsWrap.className = 'fx-tabs';
    tabsWrap.setAttribute('role', 'tablist');

    const fieldTabBtn = document.createElement('button');
    fieldTabBtn.type = 'button';
    fieldTabBtn.className = `fx-tab-btn ${this.fxTab === 'field' ? 'is-active' : ''}`;
    fieldTabBtn.textContent = 'FIELD';
    fieldTabBtn.setAttribute('aria-pressed', this.fxTab === 'field' ? 'true' : 'false');
    fieldTabBtn.addEventListener('click', () => {
      if (this.fxTab === 'field') return;
      this.fxTab = 'field';
      this.render();
    });

    const evolveTabBtn = document.createElement('button');
    evolveTabBtn.type = 'button';
    evolveTabBtn.className = `fx-tab-btn ${this.fxTab === 'evolve' ? 'is-active' : ''}`;
    evolveTabBtn.setAttribute('aria-pressed', this.fxTab === 'evolve' ? 'true' : 'false');
    const tabDot = document.createElement('span');
    tabDot.className = `fx-tab-dot ${this.hasGenerativeActive(seq) ? 'is-active' : ''}`;
    this.evolveTabDotEl = tabDot;
    evolveTabBtn.appendChild(document.createTextNode('EVOLVE'));
    evolveTabBtn.appendChild(tabDot);
    evolveTabBtn.addEventListener('click', () => {
      if (this.fxTab === 'evolve') return;
      this.fxTab = 'evolve';
      this.render();
    });

    tabsWrap.appendChild(fieldTabBtn);
    tabsWrap.appendChild(evolveTabBtn);

    const bayHint = document.createElement('span');
    bayHint.className = 'block-hint';
    bayHint.textContent =
      this.fxTab === 'field' ? 'DRAG TUBES TO SHAPE' : 'GENERATIVE DEPTH';

    bayHead.appendChild(tabsWrap);
    bayHead.appendChild(bayHint);
    fxSection.appendChild(bayHead);

    if (this.fxTab === 'field') {
      const capillaryBank = document.createElement('div');
      capillaryBank.className = 'capillary-bank';

      capillaryBank.appendChild(
        this.makeCapillaryFader('Level', 'volume', seq.volume, 0, 1, (v) =>
          this.callbacks.onUpdate(seq.id, { volume: v })
        )
      );
      capillaryBank.appendChild(
        this.makeCapillaryFader('Decay', 'decay', seq.decay, 0.05, 1, (v) =>
          this.callbacks.onUpdate(seq.id, { decay: v })
        )
      );
      capillaryBank.appendChild(
        this.makeCapillaryFader('Tone', 'brightness', seq.brightness, 0, 1, (v) =>
          this.callbacks.onUpdate(seq.id, { brightness: v })
        )
      );
      capillaryBank.appendChild(
        this.makeCapillaryFader('Reverb', 'reverbSend', seq.reverbSend, 0, 1, (v) =>
          this.callbacks.onUpdate(seq.id, { reverbSend: v })
        )
      );
      capillaryBank.appendChild(
        this.makeCapillaryFader('Delay', 'delaySend', seq.delaySend, 0, 1, (v) =>
          this.callbacks.onUpdate(seq.id, { delaySend: v })
        )
      );
      capillaryBank.appendChild(
        this.makeCapillaryFader('Chorus', 'chorus', seq.chorus, 0, 1, (v) =>
          this.callbacks.onUpdate(seq.id, { chorus: v })
        )
      );
      capillaryBank.appendChild(
        this.makeCapillaryFader('Stutter', 'stutterDepth', seq.stutterDepth, 0, 1, (v) =>
          this.callbacks.onUpdate(seq.id, { stutterDepth: v })
        )
      );
      fxSection.appendChild(capillaryBank);

      // Compact 2-column bottom FX row: Stereo Azimuth + Stutter LFO Sync
      const bottomRow = document.createElement('div');
      bottomRow.className = 'bottom-fx-row';

      const panWrap = document.createElement('label');
      panWrap.className = 'pan-balance';
      panWrap.dataset.driftScope = 'channel';
      panWrap.dataset.driftParam = 'pan';
      panWrap.title = `${getDriftParamMeta({ scope: 'channel', seqId: seq.id, param: 'pan' }).label} (Right-click or Alt+Click to attach Drift)`;
      const panHead = document.createElement('div');
      panHead.className = 'pan-head';
      const panLabel = document.createElement('span');
      panLabel.textContent = 'STEREO AZIMUTH';
      const panVal = document.createElement('span');
      panVal.className = 'pan-val';
      panVal.textContent = this.formatPan(seq.pan);
      panHead.appendChild(panLabel);
      panHead.appendChild(panVal);

      const sliderTrackWrap = document.createElement('div');
      sliderTrackWrap.className = 'slider-track-wrap';

      const panSpread = document.createElement('div');
      panSpread.className = 'h-spread-bar';
      panSpread.hidden = true;

      const panGhost = document.createElement('div');
      panGhost.className = 'h-ghost-bead';
      panGhost.hidden = true;

      const panInput = document.createElement('input');
      panInput.type = 'range';
      panInput.className = 'mini-slider';
      panInput.min = '-1';
      panInput.max = '1';
      panInput.step = '0.02';
      panInput.value = String(seq.pan);
      panInput.setAttribute('aria-label', 'Stereo pan');
      panInput.addEventListener('pointerdown', (e) => {
        if (
          e.button !== 0 ||
          e.altKey ||
          document.body.classList.contains('is-drift-linking')
        ) {
          e.preventDefault();
        }
      });
      panInput.addEventListener('input', () => {
        const v = parseFloat(panInput.value);
        panVal.textContent = this.formatPan(v);
        this.callbacks.onUpdate(seq.id, { pan: v });
      });

      sliderTrackWrap.appendChild(panSpread);
      sliderTrackWrap.appendChild(panInput);
      sliderTrackWrap.appendChild(panGhost);

      this.panWrapEl = panWrap;
      this.panValEl = panVal;
      this.panInputEl = panInput;
      this.panSpreadEl = panSpread;
      this.panGhostEl = panGhost;

      panWrap.appendChild(panHead);
      panWrap.appendChild(sliderTrackWrap);

      const stutterSyncWrap = document.createElement('div');
      stutterSyncWrap.className = 'stutter-sync-wrap';
      const syncHead = document.createElement('div');
      syncHead.className = 'pan-head';
      syncHead.innerHTML = `<span>STUTTER SYNC</span><span class="pan-val">${seq.stutterRate}</span>`;

      const syncPills = document.createElement('div');
      syncPills.className = 'sync-pills';
      for (const rate of STUTTER_RATES) {
        const isCur = seq.stutterRate === rate;
        const rBtn = document.createElement('button');
        rBtn.type = 'button';
        rBtn.className = `sync-pill ${isCur ? 'is-active' : ''}`;
        rBtn.textContent = rate;
        rBtn.setAttribute('aria-pressed', isCur ? 'true' : 'false');
        rBtn.setAttribute('aria-label', `Stutter LFO ${rate}`);
        rBtn.addEventListener('click', () =>
          this.callbacks.onUpdate(seq.id, { stutterRate: rate })
        );
        syncPills.appendChild(rBtn);
      }

      stutterSyncWrap.appendChild(syncHead);
      stutterSyncWrap.appendChild(syncPills);

      bottomRow.appendChild(panWrap);
      bottomRow.appendChild(stutterSyncWrap);
      fxSection.appendChild(bottomRow);
    } else {
      const evolveGrid = document.createElement('div');
      evolveGrid.className = 'evolve-grid';

      // Left column: Prob + Tone LFO + Pan LFO capillary tubes
      const lfoCol = document.createElement('div');
      lfoCol.className = 'evolve-lfo-col';

      const evolveBank = document.createElement('div');
      evolveBank.className = 'capillary-bank is-evolve';
      const chanceFader = this.makeCapillaryFader('Chance', 'triggerProb', seq.triggerProb, 0, 1, (v) =>
        this.callbacks.onUpdate(seq.id, { triggerProb: v })
      );
      chanceFader.title = 'Chance each beat plays — lower values add breathing space';
      evolveBank.appendChild(chanceFader);
      const toneLfoFader = this.makeCapillaryFader('Tone LFO', 'toneDrift', seq.toneDrift, 0, 1, (v) =>
        this.callbacks.onUpdate(seq.id, { toneDrift: v })
      );
      toneLfoFader.title = 'Slowly sweeps filter brightness back and forth';
      evolveBank.appendChild(toneLfoFader);
      const panLfoFader = this.makeCapillaryFader('Pan LFO', 'panDrift', seq.panDrift, 0, 1, (v) =>
        this.callbacks.onUpdate(seq.id, { panDrift: v })
      );
      panLfoFader.title = 'Slowly drifts sound left and right in stereo';
      evolveBank.appendChild(panLfoFader);

      const summaryEl = document.createElement('div');
      summaryEl.className = 'evolve-summary';
      summaryEl.textContent = this.formatEvolveSummary(seq);
      this.evolveSummaryEl = summaryEl;

      lfoCol.appendChild(evolveBank);
      lfoCol.appendChild(summaryEl);

      // Right column: Euclidean Rhythm Generator + Cycle Auto-Evolve
      const rhythmCol = document.createElement('div');
      rhythmCol.className = 'evolve-rhythm-col';

      const activePulses = countActivePulses(seq.steps);

      const eucCard = document.createElement('div');
      eucCard.className = 'evolve-card';
      eucCard.title = 'Evenly distributes active beats around the loop (Euclidean rhythm)';
      const eucHead = document.createElement('div');
      eucHead.className = 'block-label';
      const eucTitle = document.createElement('span');
      eucTitle.textContent = 'BEAT PATTERN';
      const eucReadout = document.createElement('span');
      eucReadout.className = 'block-hint';
      eucReadout.textContent = `${activePulses} of ${seq.length} beats`;
      this.eucPulseReadoutEl = eucReadout;
      eucHead.appendChild(eucTitle);
      eucHead.appendChild(eucReadout);

      const eucControls = document.createElement('div');
      eucControls.className = 'euc-controls';

      const eucStepper = document.createElement('div');
      eucStepper.className = 'euc-stepper';

      const decPulseBtn = document.createElement('button');
      decPulseBtn.type = 'button';
      decPulseBtn.className = 'euc-btn';
      decPulseBtn.textContent = '−';
      decPulseBtn.title = 'Fewer Euclidean pulses';
      decPulseBtn.setAttribute('aria-label', 'Decrease Euclidean pulses');
      decPulseBtn.addEventListener('click', () => {
        const curSeq = this.seq;
        if (!curSeq) return;
        const curPulses = countActivePulses(curSeq.steps);
        const nextPulses = Math.max(1, curPulses - 1);
        this.callbacks.onApplyEuclidean(curSeq.id, nextPulses, 0);
      });

      const countSpan = document.createElement('span');
      countSpan.className = 'euc-count';
      countSpan.textContent = `${activePulses} / ${seq.length}`;
      this.eucCountEl = countSpan;

      const incPulseBtn = document.createElement('button');
      incPulseBtn.type = 'button';
      incPulseBtn.className = 'euc-btn';
      incPulseBtn.textContent = '+';
      incPulseBtn.title = 'More Euclidean pulses';
      incPulseBtn.setAttribute('aria-label', 'Increase Euclidean pulses');
      incPulseBtn.addEventListener('click', () => {
        const curSeq = this.seq;
        if (!curSeq) return;
        const curPulses = countActivePulses(curSeq.steps);
        const nextPulses = Math.min(curSeq.length, Math.max(1, curPulses + 1));
        this.callbacks.onApplyEuclidean(curSeq.id, nextPulses, 0);
      });

      eucStepper.appendChild(decPulseBtn);
      eucStepper.appendChild(countSpan);
      eucStepper.appendChild(incPulseBtn);

      const rotLeftBtn = document.createElement('button');
      rotLeftBtn.type = 'button';
      rotLeftBtn.className = 'euc-action-btn';
      rotLeftBtn.textContent = '↶';
      rotLeftBtn.title = 'Shift beats left';
      rotLeftBtn.setAttribute('aria-label', 'Shift beats left');
      rotLeftBtn.addEventListener('click', () => this.callbacks.onRotateSteps(seq.id, -1));

      const rotRightBtn = document.createElement('button');
      rotRightBtn.type = 'button';
      rotRightBtn.className = 'euc-action-btn';
      rotRightBtn.textContent = '↷';
      rotRightBtn.title = 'Shift beats right';
      rotRightBtn.setAttribute('aria-label', 'Shift beats right');
      rotRightBtn.addEventListener('click', () => this.callbacks.onRotateSteps(seq.id, 1));

      const mutateBtn = document.createElement('button');
      mutateBtn.type = 'button';
      mutateBtn.className = 'euc-action-btn is-mutate';
      mutateBtn.textContent = 'Mutate';
      mutateBtn.title = 'Generate a new variation of the beat pattern now';
      mutateBtn.setAttribute('aria-label', 'Mutate pattern now');
      mutateBtn.addEventListener('click', () => {
        this.callbacks.onEvolveNow(seq.id);
        this.flashMutated();
      });

      eucControls.appendChild(eucStepper);
      eucControls.appendChild(rotLeftBtn);
      eucControls.appendChild(rotRightBtn);
      eucControls.appendChild(mutateBtn);

      eucCard.appendChild(eucHead);
      eucCard.appendChild(eucControls);

      const autoCard = document.createElement('div');
      autoCard.className = 'evolve-card';
      autoCard.title = 'Automatically mutates the beat pattern every N loop cycles while playing';
      const autoHead = document.createElement('div');
      autoHead.className = 'block-label';
      const autoTitle = document.createElement('span');
      autoTitle.textContent = 'AUTO-MUTATE';
      const autoHint = document.createElement('span');
      autoHint.className = 'block-hint';
      autoHint.textContent = seq.evolveEvery === 0 ? 'OFF' : `EVERY ${seq.evolveEvery} LOOPS`;
      this.autoMutateHintEl = autoHint;
      autoHead.appendChild(autoTitle);
      autoHead.appendChild(autoHint);

      const evoPills = document.createElement('div');
      evoPills.className = 'evolve-pills';
      for (const rate of EVOLVE_RATES) {
        const isCur = seq.evolveEvery === rate;
        const eBtn = document.createElement('button');
        eBtn.type = 'button';
        eBtn.className = `evolve-pill ${isCur ? 'is-active' : ''}`;
        eBtn.textContent = rate === 0 ? 'OFF' : `${rate}×`;
        eBtn.setAttribute('aria-pressed', isCur ? 'true' : 'false');
        eBtn.setAttribute(
          'aria-label',
          rate === 0 ? 'Auto-mutate off' : `Auto-mutate every ${rate} loops`
        );
        eBtn.title =
          rate === 0
            ? 'Keep fixed rhythm'
            : `Automatically mutates the beat pattern every ${rate} loop cycles while playing`;
        eBtn.addEventListener('click', () =>
          this.callbacks.onUpdate(seq.id, { evolveEvery: rate })
        );
        evoPills.appendChild(eBtn);
      }

      autoCard.appendChild(autoHead);
      autoCard.appendChild(evoPills);

      rhythmCol.appendChild(eucCard);
      rhythmCol.appendChild(autoCard);

      evolveGrid.appendChild(lfoCol);
      evolveGrid.appendChild(rhythmCol);
      fxSection.appendChild(evolveGrid);
    }

    this.el.appendChild(fxSection);

    // Drop overlay
    const dropHint = document.createElement('div');
    dropHint.className = 'drop-overlay';
    dropHint.textContent = 'Drop .wav / .mp3 onto any slot to load sample';
    this.el.appendChild(dropHint);
  }

  private makeCapillaryFader(
    label: string,
    key: CapillaryFaderRef['key'],
    value: number,
    min: number,
    max: number,
    onChange: (val: number) => void
  ): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'capillary-fader';
    wrap.dataset.driftScope = 'channel';
    wrap.dataset.driftParam = key;
    wrap.title = `${label} — Drag to shape · Right-click or Alt+Click to attach Drift`;

    const valEl = document.createElement('span');
    valEl.className = 'capillary-val';
    valEl.textContent = `${Math.round(value * 100)}`;

    const sliderEl = document.createElement('div');
    sliderEl.className = 'capillary-hit';
    sliderEl.setAttribute('role', 'slider');
    sliderEl.setAttribute('tabindex', '0');
    sliderEl.setAttribute('aria-label', label);
    sliderEl.setAttribute('aria-valuemin', String(Math.round(min * 100)));
    sliderEl.setAttribute('aria-valuemax', String(Math.round(max * 100)));
    sliderEl.setAttribute('aria-valuenow', String(Math.round(value * 100)));

    const tube = document.createElement('div');
    tube.className = 'capillary-tube';

    const spreadEl = document.createElement('div');
    spreadEl.className = 'capillary-spread';
    spreadEl.hidden = true;

    const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
    const fill = document.createElement('div');
    fill.className = 'capillary-fill';
    fill.style.height = `${pct}%`;

    const bead = document.createElement('div');
    bead.className = 'capillary-bead';
    bead.style.bottom = `calc(${pct}% - 5px)`;

    const ghostEl = document.createElement('div');
    ghostEl.className = 'capillary-ghost';
    ghostEl.hidden = true;

    tube.appendChild(spreadEl);
    tube.appendChild(fill);
    tube.appendChild(bead);
    tube.appendChild(ghostEl);
    sliderEl.appendChild(tube);

    const applyValue = (nextVal: number) => {
      const clamped = Math.max(min, Math.min(max, Math.round(nextVal * 100) / 100));
      const nextPct = Math.max(0, Math.min(100, ((clamped - min) / (max - min)) * 100));
      fill.style.height = `${nextPct}%`;
      bead.style.bottom = `calc(${nextPct}% - 5px)`;
      valEl.textContent = `${Math.round(clamped * 100)}`;
      sliderEl.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
      onChange(clamped);
    };

    const updateFromClientY = (clientY: number) => {
      const rect = tube.getBoundingClientRect();
      if (rect.height <= 0) return;
      const ratio = Math.max(0, Math.min(1, (rect.bottom - clientY) / rect.height));
      applyValue(min + ratio * (max - min));
    };

    let activePointerId: number | null = null;
    sliderEl.addEventListener('pointerdown', (e) => {
      if (
        e.button !== 0 ||
        e.altKey ||
        document.body.classList.contains('is-drift-linking')
      ) {
        return;
      }
      e.preventDefault();
      sliderEl.focus();
      activePointerId = e.pointerId;
      try {
        sliderEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
      sliderEl.classList.add('is-dragging');
      updateFromClientY(e.clientY);
    });

    sliderEl.addEventListener('pointermove', (e) => {
      if (activePointerId !== e.pointerId) return;
      updateFromClientY(e.clientY);
    });

    const endDrag = (e: PointerEvent) => {
      if (activePointerId !== e.pointerId) return;
      activePointerId = null;
      sliderEl.classList.remove('is-dragging');
      try {
        sliderEl.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    sliderEl.addEventListener('pointerup', endDrag);
    sliderEl.addEventListener('pointercancel', endDrag);

    sliderEl.addEventListener('keydown', (e) => {
      const current = this.seq ? this.seq[key] : value;
      const step = 0.02;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        e.preventDefault();
        applyValue(current + step);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        e.preventDefault();
        applyValue(current - step);
      } else if (e.key === 'Home') {
        e.preventDefault();
        applyValue(min);
      } else if (e.key === 'End') {
        e.preventDefault();
        applyValue(max);
      }
    });

    const nameEl = document.createElement('span');
    nameEl.className = 'capillary-label';
    nameEl.textContent = label;

    wrap.appendChild(valEl);
    wrap.appendChild(sliderEl);
    wrap.appendChild(nameEl);

    this.faderRefs.push({
      key,
      min,
      max,
      wrap,
      fill,
      bead,
      spreadEl,
      ghostEl,
      valEl,
      sliderEl,
    });
    return wrap;
  }

  private getSequenceTitle(seq: Sequence): string {
    if (seq.source.kind === 'empty') return 'Empty Slot';
    if (seq.source.kind === 'sample') return seq.source.sampleName;
    const voiceId = seq.source.voice;
    return SYNTH_CATALOG.find((v) => v.id === voiceId)?.label ?? seq.name;
  }

  private formatPan(v: number): string {
    if (Math.abs(v) < 0.04) return 'CENTER';
    return v < 0 ? `L ${Math.round(Math.abs(v) * 100)}` : `R ${Math.round(v * 100)}`;
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
