import { loadSampleFile } from '../audio/samples';
import { SYNTH_CATALOG } from '../audio/synths';
import { getDriftParamMeta } from '../state/driftMeta';
import type { DriftPatch, Sequence } from '../types';
import { icons, voiceSigils } from './icons';

export interface VoiceRailCallbacks {
  onSelect: (id: string) => void;
  onTogglePlay: (id: string) => void;
  onAudition: (seq: Sequence) => void;
  onUpdate: (id: string, patch: Partial<Sequence>) => void;
  onAddSequence: () => void;
  onGetAudioContext: () => AudioContext;
  onAssignSample: (id: string, sampleId: string, sampleName: string) => boolean;
  onToast: (message: string, isError?: boolean) => void;
}

interface BladeRefs {
  el: HTMLElement;
  phaseFill: HTMLElement;
  pitchTag: HTMLElement;
  anchorPitch: string;
  stepPips: HTMLElement[];
  length: number;
}

/**
 * Prominent Channels Deck sitting at the top of the unified Left Console.
 * Displays independent Play/Stop triggers, voice identity, live randomized pitch,
 * inline beat-pulse strips, and quick Preview / M / S controls.
 */
export class VoiceRail {
  public readonly el: HTMLElement;
  private listEl: HTMLElement;
  private countEl: HTMLElement;
  private callbacks: VoiceRailCallbacks;
  private blades = new Map<string, BladeRefs>();
  private sequences: Sequence[] = [];

  constructor(callbacks: VoiceRailCallbacks) {
    this.callbacks = callbacks;

    this.el = document.createElement('section');
    this.el.className = 'channel-strip';
    this.el.setAttribute('aria-label', 'Channel Selector');

    const header = document.createElement('div');
    header.className = 'channel-strip-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'channel-strip-title';
    titleWrap.innerHTML = `<span class="channel-deck-heading">CHANNELS</span><span class="eyebrow-sub" id="channel-count">0 ACTIVE</span>`;

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'manifest-btn';
    addBtn.id = 'add-seq-btn';
    addBtn.innerHTML = `${icons.plus}<span>Add Channel</span><span class="add-seq-badge">4B</span>`;
    addBtn.addEventListener('click', () => this.callbacks.onAddSequence());

    header.appendChild(titleWrap);
    header.appendChild(addBtn);

    this.listEl = document.createElement('div');
    this.listEl.className = 'channel-pill-grid';

    this.el.appendChild(header);
    this.el.appendChild(this.listEl);
    this.countEl = header.querySelector('#channel-count')!;
  }

  public sync(
    sequences: Sequence[],
    selectedId: string | null,
    driftPatches: DriftPatch[],
    driftEnabled: boolean
  ): void {
    this.sequences = sequences;
    const anySolo = sequences.some((s) => s.isPlaying && s.solo);
    const activeCount = sequences.filter((s) => s.isPlaying).length;
    this.countEl.textContent = `${activeCount} / ${sequences.length} PLAYING`;

    this.listEl.innerHTML = '';
    this.blades.clear();

    sequences.forEach((seq, idx) => {
      const blade = document.createElement('div');
      blade.className = 'voice-blade';
      blade.dataset.seqId = seq.id;
      blade.style.setProperty('--seq-color', seq.color);

      const isSelected = seq.id === selectedId;
      const isAudible = anySolo ? seq.solo && !seq.muted : !seq.muted;
      blade.classList.toggle('is-selected', isSelected);
      blade.classList.toggle('is-running', seq.isPlaying);
      blade.classList.toggle('is-muted', !isAudible);

      blade.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        if (target.closest('button')) return;
        this.callbacks.onSelect(seq.id);
      });

      // Drag & drop custom audio directly onto a channel card
      let dragCount = 0;
      blade.addEventListener('dragenter', (e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        dragCount++;
        blade.classList.add('is-dragover');
      });
      blade.addEventListener('dragover', (e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      });
      blade.addEventListener('dragleave', () => {
        dragCount = Math.max(0, dragCount - 1);
        if (dragCount === 0) blade.classList.remove('is-dragover');
      });
      blade.addEventListener('drop', async (e) => {
        e.preventDefault();
        dragCount = 0;
        blade.classList.remove('is-dragover');
        const file = e.dataTransfer?.files?.[0];
        if (!file) return;
        try {
          const wasPlaying = seq.isPlaying;
          const ctx = this.callbacks.onGetAudioContext();
          const loaded = await loadSampleFile(ctx, file);
          const ok = this.callbacks.onAssignSample(seq.id, loaded.id, loaded.name);
          if (!ok) return;
          this.callbacks.onSelect(seq.id);
          this.callbacks.onToast(`Loaded "${loaded.name}"`);
          if (!wasPlaying) {
            const latest = this.sequences.find((s) => s.id === seq.id);
            if (latest) this.callbacks.onAudition(latest);
          }
        } catch (err) {
          this.callbacks.onToast(
            err instanceof Error ? err.message : 'Failed to load audio file.',
            true
          );
        }
      });

      const row = document.createElement('div');
      row.className = 'blade-main';

      // Independent Play / Stop crystal trigger
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = `seq-play-btn ${seq.isPlaying ? 'is-playing' : ''}`;
      playBtn.innerHTML = seq.isPlaying ? icons.stop : icons.play;
      playBtn.title = seq.isPlaying ? 'Stop channel' : 'Play channel independently';
      playBtn.setAttribute('aria-pressed', seq.isPlaying ? 'true' : 'false');
      playBtn.setAttribute('aria-label', seq.isPlaying ? 'Stop sequence' : 'Play sequence');
      playBtn.addEventListener('click', () => this.callbacks.onTogglePlay(seq.id));

      // Identity + telemetry tags
      const info = document.createElement('div');
      info.className = 'blade-info';

      const topInfo = document.createElement('div');
      topInfo.className = 'blade-title-row';

      const idxSpan = document.createElement('span');
      idxSpan.className = 'seq-index';
      idxSpan.textContent = String(idx + 1).padStart(2, '0');

      const sigilSpan = document.createElement('span');
      sigilSpan.className = 'blade-sigil';
      sigilSpan.innerHTML =
        seq.source.kind === 'synth'
          ? voiceSigils[seq.source.voice]
          : icons.samplePort;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'blade-name';
      nameSpan.textContent = this.getDisplayName(seq);

      topInfo.appendChild(idxSpan);
      topInfo.appendChild(sigilSpan);
      topInfo.appendChild(nameSpan);

      const tagsRow = document.createElement('div');
      tagsRow.className = 'blade-tags';

      const anchorPitch =
        seq.source.kind === 'empty'
          ? 'EMPTY'
          : seq.source.kind === 'synth'
            ? seq.note
            : seq.pitchSemitones === 0
              ? '0 st'
              : seq.pitchSemitones > 0
                ? `+${seq.pitchSemitones} st`
                : `${seq.pitchSemitones} st`;

      const pitchTag = document.createElement('span');
      pitchTag.className = 'blade-tag blade-pitch-tag';
      pitchTag.textContent = anchorPitch;

      const cycleTag = document.createElement('span');
      cycleTag.className = 'blade-tag';
      cycleTag.textContent = `${seq.length}B`;

      tagsRow.appendChild(pitchTag);
      tagsRow.appendChild(cycleTag);

      const activeChannelPatches = driftEnabled
        ? driftPatches.filter(
            (p) => p.enabled && p.target.scope === 'channel' && p.target.seqId === seq.id
          )
        : [];
      if (activeChannelPatches.length === 1 && activeChannelPatches[0].target.scope === 'channel') {
        const onlyPatch = activeChannelPatches[0];
        const driftTag = document.createElement('span');
        driftTag.className = 'blade-tag is-drift-badge';
        driftTag.textContent =
          onlyPatch.target.param === 'pitch' ? `~${onlyPatch.every}×` : '~1';
        driftTag.title = `Drift active on ${getDriftParamMeta(onlyPatch.target).label} (every ${onlyPatch.every}×)`;
        tagsRow.appendChild(driftTag);
      } else if (activeChannelPatches.length > 1) {
        const driftTag = document.createElement('span');
        driftTag.className = 'blade-tag is-drift-badge';
        driftTag.textContent = `~${activeChannelPatches.length}`;
        const labels = activeChannelPatches.map((p) => getDriftParamMeta(p.target).label).join(', ');
        driftTag.title = `Drift active on: ${labels}`;
        tagsRow.appendChild(driftTag);
      }

      if (seq.triggerProb < 0.995) {
        const probTag = document.createElement('span');
        probTag.className = 'blade-tag is-gen-badge';
        probTag.textContent = `${Math.round(seq.triggerProb * 100)}%`;
        probTag.title = `Trigger probability: ${Math.round(seq.triggerProb * 100)}%`;
        tagsRow.appendChild(probTag);
      }

      if (seq.evolveEvery > 0) {
        const evoTag = document.createElement('span');
        evoTag.className = 'blade-tag is-gen-badge';
        evoTag.textContent = `⟳${seq.evolveEvery}C`;
        evoTag.title = `Auto-evolve pattern every ${seq.evolveEvery} cycles`;
        tagsRow.appendChild(evoTag);
      }

      if (seq.toneDrift > 0.01 || seq.panDrift > 0.01) {
        const lfoTag = document.createElement('span');
        lfoTag.className = 'blade-tag is-gen-badge';
        lfoTag.textContent = 'LFO';
        lfoTag.title = `Organic LFO drift — Tone ${Math.round(seq.toneDrift * 100)}%, Pan ${Math.round(seq.panDrift * 100)}%`;
        tagsRow.appendChild(lfoTag);
      }

      info.appendChild(topInfo);
      info.appendChild(tagsRow);

      // Mini actions: Preview + M / S
      const actions = document.createElement('div');
      actions.className = 'blade-actions';

      const previewBtn = document.createElement('button');
      previewBtn.type = 'button';
      previewBtn.className = 'icon-btn';
      previewBtn.innerHTML = icons.audition;
      previewBtn.title = 'Preview sound';
      previewBtn.setAttribute('aria-label', 'Preview sound');
      previewBtn.addEventListener('click', () => this.callbacks.onAudition(seq));

      const muteBtn = document.createElement('button');
      muteBtn.type = 'button';
      muteBtn.className = `icon-btn text-pill ${seq.muted ? 'is-muted-active' : ''}`;
      muteBtn.textContent = 'M';
      muteBtn.title = 'Mute channel';
      muteBtn.setAttribute('aria-label', 'Mute channel');
      muteBtn.addEventListener('click', () =>
        this.callbacks.onUpdate(seq.id, { muted: !seq.muted })
      );

      const soloBtn = document.createElement('button');
      soloBtn.type = 'button';
      soloBtn.className = `icon-btn text-pill ${seq.solo ? 'is-solo-active' : ''}`;
      soloBtn.textContent = 'S';
      soloBtn.title = 'Solo channel';
      soloBtn.setAttribute('aria-label', 'Solo channel');
      soloBtn.addEventListener('click', () =>
        this.callbacks.onUpdate(seq.id, { solo: !seq.solo })
      );

      actions.appendChild(previewBtn);
      actions.appendChild(muteBtn);
      actions.appendChild(soloBtn);

      row.appendChild(playBtn);
      row.appendChild(info);
      row.appendChild(actions);

      // Inline miniature beat pulse strip
      const stepsStrip = document.createElement('div');
      stepsStrip.className = 'blade-steps';
      const stepPips: HTMLElement[] = [];
      const pipCount = seq.length === 32 ? 16 : seq.length;
      for (let i = 0; i < pipCount; i++) {
        const pip = document.createElement('span');
        pip.className = 'blade-pip';
        const isActive =
          seq.length === 32
            ? Boolean(seq.steps[i * 2] || seq.steps[i * 2 + 1])
            : Boolean(seq.steps[i]);
        if (isActive) pip.classList.add('is-active');
        stepsStrip.appendChild(pip);
        stepPips.push(pip);
      }

      const phaseTrack = document.createElement('div');
      phaseTrack.className = 'blade-phase-track';
      const phaseFill = document.createElement('div');
      phaseFill.className = 'blade-phase-fill';
      phaseTrack.appendChild(phaseFill);

      const dropHint = document.createElement('div');
      dropHint.className = 'drop-overlay';
      dropHint.textContent = 'Drop audio';

      blade.appendChild(row);
      blade.appendChild(stepsStrip);
      blade.appendChild(phaseTrack);
      blade.appendChild(dropHint);

      this.listEl.appendChild(blade);
      this.blades.set(seq.id, {
        el: blade,
        phaseFill,
        pitchTag,
        anchorPitch,
        stepPips,
        length: seq.length,
      });
    });
  }

  public setBeatProgress(
    id: string,
    stepIndex: number,
    length: number,
    didTrigger: boolean,
    activePitch?: string
  ): void {
    const refs = this.blades.get(id);
    if (!refs) return;

    if (stepIndex < 0) {
      refs.phaseFill.style.width = '0%';
      refs.pitchTag.textContent = refs.anchorPitch;
      refs.pitchTag.classList.remove('is-drifting');
      for (const pip of refs.stepPips) {
        pip.classList.remove('is-playing');
      }
      return;
    }

    const pct = ((stepIndex + 1) / Math.max(1, length)) * 100;
    refs.phaseFill.style.width = `${pct}%`;

    const activePipIdx = refs.length === 32 ? Math.floor(stepIndex / 2) : stepIndex;
    refs.stepPips.forEach((pip, i) => {
      pip.classList.toggle('is-playing', i === activePipIdx);
    });

    if (activePitch) {
      refs.pitchTag.textContent = activePitch;
      refs.pitchTag.classList.toggle('is-drifting', activePitch !== refs.anchorPitch);
    }

    if (didTrigger) {
      this.pulseBlade(id);
    }
  }

  public pulseBlade(id: string): void {
    const refs = this.blades.get(id);
    if (!refs) return;
    refs.el.classList.remove('is-pulsing');
    void refs.el.offsetWidth;
    refs.el.classList.add('is-pulsing');
  }

  private getDisplayName(seq: Sequence): string {
    if (seq.source.kind === 'empty') return 'Empty Slot';
    if (seq.source.kind === 'sample') return seq.source.sampleName;
    const voiceId = seq.source.voice;
    return SYNTH_CATALOG.find((v) => v.id === voiceId)?.label ?? seq.name;
  }
}
