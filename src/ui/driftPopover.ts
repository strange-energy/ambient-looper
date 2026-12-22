import { SYNTH_CATALOG } from '../audio/synths';
import { formatSpreadValue, getDriftParamMeta } from '../state/driftMeta';
import { DRIFT_RATES, type AppState, type DriftPatch, type DriftRate, type Sequence } from '../types';
import { icons } from './icons';

export interface DriftPopoverCallbacks {
  onToggleEnabled: () => void;
  onToggleLinkMode: () => void;
  onUpdatePatch: (
    id: string,
    patch: Partial<Pick<DriftPatch, 'enabled' | 'every' | 'mode' | 'spread'>>
  ) => void;
  onRemovePatch: (id: string) => void;
  onClearAll: () => void;
  onSelectChannel: (seqId: string) => void;
}

interface RowRefs {
  patch: DriftPatch;
  rowEl: HTMLElement;
  toggleBtn: HTMLButtonElement;
  modeBtn: HTMLButtonElement | null;
  everySelect: HTMLSelectElement;
  spreadInput: HTMLInputElement;
  spreadValEl: HTMLElement;
}

export class DriftPopover {
  public readonly el: HTMLElement;
  private callbacks: DriftPopoverCallbacks;
  private linkBtn!: HTMLButtonElement;
  private powerBtn!: HTMLButtonElement;
  private listEl!: HTMLElement;
  private footerEl!: HTMLElement;
  private patchSig = '';
  private rows = new Map<string, RowRefs>();

  constructor(el: HTMLElement, callbacks: DriftPopoverCallbacks) {
    this.el = el;
    this.callbacks = callbacks;
    this.buildStaticShell();
  }

  private buildStaticShell(): void {
    this.el.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'tape-pop-head';

    const title = document.createElement('span');
    title.textContent = 'DRIFT MATRIX';

    const headBtns = document.createElement('div');
    headBtns.className = 'drift-head-actions';

    this.linkBtn = document.createElement('button');
    this.linkBtn.type = 'button';
    this.linkBtn.className = 'drift-attach-btn';
    this.linkBtn.id = 'drift-attach-btn';
    this.linkBtn.textContent = '+ Attach';
    this.linkBtn.title = 'Pick a control to drift';
    this.linkBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleLinkMode();
    });

    this.powerBtn = document.createElement('button');
    this.powerBtn.type = 'button';
    this.powerBtn.className = 'tape-power-btn';
    this.powerBtn.id = 'drift-power-btn';
    this.powerBtn.title = 'Enable / bypass Drift';
    this.powerBtn.addEventListener('click', () => this.callbacks.onToggleEnabled());

    headBtns.appendChild(this.linkBtn);
    headBtns.appendChild(this.powerBtn);
    head.appendChild(title);
    head.appendChild(headBtns);

    this.listEl = document.createElement('div');
    this.listEl.className = 'drift-patch-list';

    this.footerEl = document.createElement('div');
    this.footerEl.className = 'drift-pop-footer';
    const hint = document.createElement('span');
    hint.className = 'drift-footer-hint';
    hint.textContent = 'Tip: Right-click or Alt+Click any control';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'drift-clear-btn';
    clearBtn.textContent = 'Clear All';
    clearBtn.title = 'Remove all Drift patches';
    clearBtn.addEventListener('click', () => this.callbacks.onClearAll());
    this.footerEl.appendChild(hint);
    this.footerEl.appendChild(clearBtn);

    this.el.appendChild(head);
    this.el.appendChild(this.listEl);
    this.el.appendChild(this.footerEl);
  }

  private computeSig(state: AppState): string {
    const seqNames = state.sequences
      .map((s) => `${s.id}:${s.color}:${s.source.kind}:${this.getSeqLabel(s)}`)
      .join(',');
    const patchIds = state.driftPatches
      .map((p) =>
        p.target.scope === 'channel'
          ? `${p.id}:c:${p.target.seqId}:${p.target.param}`
          : `${p.id}:g:${p.target.param}`
      )
      .join('|');
    return `${seqNames}##${patchIds}`;
  }

  public sync(state: AppState, isLinking: boolean): void {
    this.linkBtn.classList.toggle('is-linking', isLinking);
    this.linkBtn.setAttribute('aria-pressed', isLinking ? 'true' : 'false');
    this.linkBtn.textContent = isLinking ? 'Pick Control…' : '+ Attach';

    this.powerBtn.textContent = state.driftEnabled ? 'ON' : 'OFF';
    this.powerBtn.classList.toggle('is-on', state.driftEnabled);
    this.powerBtn.setAttribute('aria-pressed', state.driftEnabled ? 'true' : 'false');
    this.el.classList.toggle('is-disabled', !state.driftEnabled);

    this.footerEl.hidden = state.driftPatches.length === 0;

    const nextSig = this.computeSig(state);
    if (nextSig !== this.patchSig) {
      this.patchSig = nextSig;
      this.renderList(state);
      return;
    }

    // Fast path: update row values without tearing down dragged range inputs
    for (const patch of state.driftPatches) {
      const ref = this.rows.get(patch.id);
      if (!ref) continue;
      ref.patch = patch;
      ref.rowEl.classList.toggle('is-muted', !patch.enabled);
      ref.toggleBtn.classList.toggle('is-on', patch.enabled);
      ref.toggleBtn.setAttribute('aria-pressed', patch.enabled ? 'true' : 'false');
      if (ref.modeBtn) {
        ref.modeBtn.textContent = patch.mode === 'glide' ? 'GLIDE' : 'STEP';
        ref.modeBtn.classList.toggle('is-glide', patch.mode === 'glide');
      }
      ref.everySelect.value = String(patch.every);
      ref.spreadInput.value = String(patch.spread);
      const isSample = this.isTargetSample(patch, state.sequences);
      ref.spreadValEl.textContent = formatSpreadValue(patch.target, patch.spread, isSample);
    }
  }

  private renderList(state: AppState): void {
    this.listEl.innerHTML = '';
    this.rows.clear();

    if (state.driftPatches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'drift-empty';
      empty.innerHTML =
        'No controls attached yet.<br>Click <strong>+ Attach</strong> or right-click any slider or Pitch.';
      this.listEl.appendChild(empty);
      return;
    }

    for (const patch of state.driftPatches) {
      const rowEl = document.createElement('div');
      rowEl.className = `drift-row ${patch.enabled ? '' : 'is-muted'}`;

      const meta = getDriftParamMeta(patch.target);
      const isSample = this.isTargetSample(patch, state.sequences);

      let color = '#9ad5d8';
      let scopeLabel = 'GLOBAL';
      let seqIdForSelect: string | null = null;
      if (patch.target.scope === 'channel') {
        const tSeqId = patch.target.seqId;
        const seqIdx = state.sequences.findIndex((s) => s.id === tSeqId);
        const seqObj = seqIdx >= 0 ? state.sequences[seqIdx] : undefined;
        color = seqObj?.color ?? color;
        scopeLabel = `CH ${String(Math.max(0, seqIdx) + 1).padStart(2, '0')}`;
        seqIdForSelect = tSeqId;
      }
      rowEl.style.setProperty('--patch-color', color);

      const topLine = document.createElement('div');
      topLine.className = 'drift-row-top';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = `drift-dot-btn ${patch.enabled ? 'is-on' : ''}`;
      toggleBtn.setAttribute('aria-pressed', patch.enabled ? 'true' : 'false');
      toggleBtn.setAttribute('aria-label', `Toggle ${scopeLabel} ${meta.label} Drift`);
      toggleBtn.title = patch.enabled ? 'Bypass patch' : 'Enable patch';
      toggleBtn.addEventListener('click', () => {
        const latest = this.rows.get(patch.id)?.patch ?? patch;
        this.callbacks.onUpdatePatch(patch.id, { enabled: !latest.enabled });
      });

      const targetBtn = document.createElement('button');
      targetBtn.type = 'button';
      targetBtn.className = 'drift-target-label';
      targetBtn.innerHTML = `<span class="drift-scope-tag">${scopeLabel}</span><span class="drift-param-name">${meta.label}</span>`;
      if (seqIdForSelect) {
        targetBtn.title = `Select ${scopeLabel}`;
        targetBtn.addEventListener('click', () => this.callbacks.onSelectChannel(seqIdForSelect!));
      }

      const controlsCluster = document.createElement('div');
      controlsCluster.className = 'drift-row-controls';

      let modeBtn: HTMLButtonElement | null = null;
      if (meta.supportsGlide) {
        modeBtn = document.createElement('button');
        modeBtn.type = 'button';
        modeBtn.className = `drift-mode-btn ${patch.mode === 'glide' ? 'is-glide' : ''}`;
        modeBtn.textContent = patch.mode === 'glide' ? 'GLIDE' : 'STEP';
        modeBtn.title = 'Toggle Step or Glide';
        modeBtn.addEventListener('click', () => {
          const latest = this.rows.get(patch.id)?.patch ?? patch;
          this.callbacks.onUpdatePatch(patch.id, {
            mode: latest.mode === 'glide' ? 'step' : 'glide',
          });
        });
        controlsCluster.appendChild(modeBtn);
      } else {
        const scalePill = document.createElement('span');
        scalePill.className = 'drift-mode-pill';
        scalePill.textContent = 'SCALE';
        scalePill.title = 'Quantized to active scale';
        controlsCluster.appendChild(scalePill);
      }

      const everySelect = document.createElement('select');
      everySelect.className = 'drift-every-select';
      everySelect.title = 'Trigger interval';
      everySelect.setAttribute('aria-label', `${scopeLabel} ${meta.label} trigger interval`);
      const suffix = patch.target.scope === 'global' ? 'B' : '×';
      for (const r of DRIFT_RATES) {
        const opt = document.createElement('option');
        opt.value = String(r);
        opt.textContent = `${r}${suffix}`;
        if (r === patch.every) opt.selected = true;
        everySelect.appendChild(opt);
      }
      everySelect.addEventListener('change', () => {
        const nextEvery = parseInt(everySelect.value, 10) as DriftRate;
        this.callbacks.onUpdatePatch(patch.id, { every: nextEvery });
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'drift-remove-btn';
      removeBtn.innerHTML = icons.close;
      removeBtn.title = 'Detach Drift';
      removeBtn.setAttribute('aria-label', `Detach Drift from ${scopeLabel} ${meta.label}`);
      removeBtn.addEventListener('click', () => this.callbacks.onRemovePatch(patch.id));

      controlsCluster.appendChild(everySelect);
      controlsCluster.appendChild(removeBtn);

      topLine.appendChild(toggleBtn);
      topLine.appendChild(targetBtn);
      topLine.appendChild(controlsCluster);

      // Spread slider line
      const spreadLine = document.createElement('label');
      spreadLine.className = 'drift-spread-line';

      const spreadLbl = document.createElement('span');
      spreadLbl.className = 'drift-spread-lbl';
      spreadLbl.textContent = 'SPREAD';

      const spreadInput = document.createElement('input');
      spreadInput.type = 'range';
      spreadInput.className = 'mini-slider drift-spread-slider';
      spreadInput.min = '0.05';
      spreadInput.max = '1';
      spreadInput.step = '0.01';
      spreadInput.value = String(patch.spread);
      spreadInput.setAttribute('aria-label', `${scopeLabel} ${meta.label} spread`);

      const spreadValEl = document.createElement('span');
      spreadValEl.className = 'drift-spread-val';
      spreadValEl.textContent = formatSpreadValue(patch.target, patch.spread, isSample);

      spreadInput.addEventListener('input', () => {
        const sp = parseFloat(spreadInput.value);
        spreadValEl.textContent = formatSpreadValue(patch.target, sp, isSample);
        this.callbacks.onUpdatePatch(patch.id, { spread: sp });
      });

      spreadLine.appendChild(spreadLbl);
      spreadLine.appendChild(spreadInput);
      spreadLine.appendChild(spreadValEl);

      rowEl.appendChild(topLine);
      rowEl.appendChild(spreadLine);
      this.listEl.appendChild(rowEl);

      this.rows.set(patch.id, {
        patch,
        rowEl,
        toggleBtn,
        modeBtn,
        everySelect,
        spreadInput,
        spreadValEl,
      });
    }
  }

  private isTargetSample(patch: DriftPatch, sequences: Sequence[]): boolean {
    if (patch.target.scope !== 'channel') return false;
    const tSeqId = patch.target.seqId;
    const s = sequences.find((seq) => seq.id === tSeqId);
    return s?.source.kind === 'sample';
  }

  private getSeqLabel(seq: Sequence): string {
    if (seq.source.kind === 'empty') return 'Empty';
    if (seq.source.kind === 'sample') return seq.source.sampleName;
    const voiceId = seq.source.voice;
    return SYNTH_CATALOG.find((v) => v.id === voiceId)?.label ?? seq.name;
  }
}
