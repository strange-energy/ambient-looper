import { PRESETS } from '../state/presets';
import type { UserScene } from '../types';
import { icons } from './icons';

export interface ScenePopoverCallbacks {
  onLoadPreset: (presetId: string) => void;
  onLoadUserScene: (sceneId: string) => void;
  onSaveScene: (name: string) => void;
  onRenameScene: (id: string, name: string) => void;
  onOverwriteScene: (id: string) => void;
  onDeleteScene: (id: string) => void;
  onExportScene: (id?: string) => void;
  onImportScene: (rawText: string) => void;
  onMorphInput: (targetKey: string, t: number) => void;
  onMorphCommit: (targetKey: string, t: number) => void;
  onStartAutoMorph: (targetKey: string, durationSec: number) => void;
  onStopAutoMorph: () => void;
}

export class ScenePopover {
  private el: HTMLElement;
  private cb: ScenePopoverCallbacks;
  private saveRow!: HTMLElement;
  private saveInput!: HTMLInputElement;
  private fileInput!: HTMLInputElement;
  private factoryGrid!: HTMLElement;
  private userList!: HTMLElement;
  private morphSelect!: HTMLSelectElement;
  private morphFromLabelEl!: HTMLElement;
  private morphEndpointAEl!: HTMLElement;
  private morphEndpointBEl!: HTMLElement;
  private morphStatusEl!: HTMLElement;
  private morphSlider!: HTMLInputElement;
  private morphValEl!: HTMLElement;
  private morphCancelBtn!: HTMLButtonElement;
  private autoMorphBtns: HTMLButtonElement[] = [];

  private activeSceneLabel = '';
  private userScenes: UserScene[] = [];
  private isSaving = false;
  private editingId: string | null = null;
  private selectedMorphTarget = '';
  private isAutoMorphing = false;
  private morphProgress = 0;
  private lastListSignature = '';

  constructor(el: HTMLElement, callbacks: ScenePopoverCallbacks) {
    this.el = el;
    this.cb = callbacks;
    this.build();
  }

  private build(): void {
    this.el.innerHTML = '';

    // Header
    const head = document.createElement('div');
    head.className = 'tape-pop-head';
    head.innerHTML = `<span>SCENES & MORPH</span>`;

    const headActions = document.createElement('div');
    headActions.className = 'scene-head-actions';

    const saveToggleBtn = document.createElement('button');
    saveToggleBtn.type = 'button';
    saveToggleBtn.className = 'scene-chip-btn is-accent';
    saveToggleBtn.innerHTML = `${icons.save}<span>Save</span>`;
    saveToggleBtn.addEventListener('click', () => {
      this.isSaving = !this.isSaving;
      this.saveRow.hidden = !this.isSaving;
      if (this.isSaving) {
        this.saveInput.value = this.activeSceneLabel ? `${this.activeSceneLabel} II` : 'New Scene';
        this.saveInput.focus();
        this.saveInput.select();
      }
    });

    const importBtn = document.createElement('button');
    importBtn.type = 'button';
    importBtn.className = 'scene-chip-btn';
    importBtn.innerHTML = `${icons.upload}<span>Import</span>`;
    importBtn.title = 'Import Scene JSON';
    importBtn.addEventListener('click', () => this.fileInput.click());

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.json,application/json';
    this.fileInput.hidden = true;
    this.fileInput.addEventListener('change', async () => {
      const file = this.fileInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        this.cb.onImportScene(text);
      } finally {
        this.fileInput.value = '';
      }
    });

    headActions.appendChild(saveToggleBtn);
    headActions.appendChild(importBtn);
    head.appendChild(headActions);
    this.el.appendChild(head);
    this.el.appendChild(this.fileInput);

    // Inline Save Row
    this.saveRow = document.createElement('form');
    this.saveRow.className = 'scene-save-row';
    this.saveRow.hidden = true;
    this.saveInput = document.createElement('input');
    this.saveInput.type = 'text';
    this.saveInput.className = 'scene-name-input';
    this.saveInput.placeholder = 'Scene name…';
    this.saveInput.maxLength = 42;
    const confirmSaveBtn = document.createElement('button');
    confirmSaveBtn.type = 'submit';
    confirmSaveBtn.className = 'scene-chip-btn is-accent';
    confirmSaveBtn.textContent = 'Save';
    const cancelSaveBtn = document.createElement('button');
    cancelSaveBtn.type = 'button';
    cancelSaveBtn.className = 'scene-chip-btn';
    cancelSaveBtn.textContent = 'Cancel';
    cancelSaveBtn.addEventListener('click', () => {
      this.isSaving = false;
      this.saveRow.hidden = true;
    });
    this.saveRow.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = this.saveInput.value.trim();
      if (!val) return;
      this.cb.onSaveScene(val);
      this.isSaving = false;
      this.saveRow.hidden = true;
    });
    this.saveRow.appendChild(this.saveInput);
    this.saveRow.appendChild(confirmSaveBtn);
    this.saveRow.appendChild(cancelSaveBtn);
    this.el.appendChild(this.saveRow);

    // Factory Scenes
    const factoryLabel = document.createElement('div');
    factoryLabel.className = 'scene-section-label';
    factoryLabel.textContent = 'FACTORY SCENES';
    this.el.appendChild(factoryLabel);

    this.factoryGrid = document.createElement('div');
    this.factoryGrid.className = 'scene-factory-grid';
    this.el.appendChild(this.factoryGrid);

    // User Scenes
    const userHead = document.createElement('div');
    userHead.className = 'scene-section-head';
    userHead.innerHTML = `<span class="scene-section-label">MY SCENES</span>`;
    const exportCurBtn = document.createElement('button');
    exportCurBtn.type = 'button';
    exportCurBtn.className = 'scene-mini-link';
    exportCurBtn.innerHTML = `${icons.download}<span>Export Current</span>`;
    exportCurBtn.addEventListener('click', () => this.cb.onExportScene());
    userHead.appendChild(exportCurBtn);
    this.el.appendChild(userHead);

    this.userList = document.createElement('div');
    this.userList.className = 'scene-user-list';
    this.el.appendChild(this.userList);

    // Morph A -> B Section
    const morphWrap = document.createElement('div');
    morphWrap.className = 'scene-morph-box';

    const morphHead = document.createElement('div');
    morphHead.className = 'scene-section-head';
    morphHead.innerHTML = `<span class="scene-section-label">MORPH SCENE (A → B)</span>`;
    this.morphValEl = document.createElement('span');
    this.morphValEl.className = 'space-val';
    this.morphValEl.textContent = '0%';
    morphHead.appendChild(this.morphValEl);
    morphWrap.appendChild(morphHead);

    const morphDesc = document.createElement('div');
    morphDesc.className = 'scene-morph-desc';
    morphDesc.textContent = 'Smoothly blend live from your current scene into another.';
    morphWrap.appendChild(morphDesc);

    const morphPair = document.createElement('div');
    morphPair.className = 'scene-morph-pair';

    const fromBox = document.createElement('div');
    fromBox.className = 'scene-morph-from';
    const fromTag = document.createElement('span');
    fromTag.className = 'scene-morph-tag';
    fromTag.textContent = 'A (NOW)';
    this.morphFromLabelEl = document.createElement('span');
    this.morphFromLabelEl.className = 'scene-morph-from-name';
    this.morphFromLabelEl.textContent = 'Current';
    fromBox.appendChild(fromTag);
    fromBox.appendChild(this.morphFromLabelEl);

    const arrow = document.createElement('span');
    arrow.className = 'scene-morph-arrow';
    arrow.textContent = '→';
    arrow.setAttribute('aria-hidden', 'true');

    const toBox = document.createElement('div');
    toBox.className = 'scene-morph-to';
    const toTag = document.createElement('span');
    toTag.className = 'scene-morph-tag is-b';
    toTag.textContent = 'B (TARGET)';
    this.morphSelect = document.createElement('select');
    this.morphSelect.className = 'scene-morph-select';
    this.morphSelect.setAttribute('aria-label', 'Target scene B to morph into');
    this.morphSelect.addEventListener('change', () => {
      this.selectedMorphTarget = this.morphSelect.value;
      this.updateMorphEndpoints();
    });
    toBox.appendChild(toTag);
    toBox.appendChild(this.morphSelect);

    morphPair.appendChild(fromBox);
    morphPair.appendChild(arrow);
    morphPair.appendChild(toBox);
    morphWrap.appendChild(morphPair);

    this.morphSlider = document.createElement('input');
    this.morphSlider.type = 'range';
    this.morphSlider.className = 'mini-slider';
    this.morphSlider.min = '0';
    this.morphSlider.max = '1';
    this.morphSlider.step = '0.005';
    this.morphSlider.value = '0';
    this.morphSlider.setAttribute('aria-label', 'Scene morph amount from A to B');
    this.morphSlider.addEventListener('input', () => {
      const target = this.morphSelect.value;
      if (!target) return;
      const t = parseFloat(this.morphSlider.value);
      this.setMorphState(t, false);
      this.cb.onMorphInput(target, t);
    });
    this.morphSlider.addEventListener('change', () => {
      const target = this.morphSelect.value;
      if (!target) return;
      const t = parseFloat(this.morphSlider.value);
      this.cb.onMorphCommit(target, t);
    });
    morphWrap.appendChild(this.morphSlider);

    const endpointsRow = document.createElement('div');
    endpointsRow.className = 'scene-morph-endpoints';
    this.morphEndpointAEl = document.createElement('span');
    this.morphEndpointAEl.className = 'scene-endpoint';
    this.morphEndpointAEl.textContent = 'A · Current';
    this.morphStatusEl = document.createElement('span');
    this.morphStatusEl.className = 'scene-endpoint-status';
    this.morphStatusEl.textContent = 'Drag or press Auto';
    this.morphEndpointBEl = document.createElement('span');
    this.morphEndpointBEl.className = 'scene-endpoint is-b';
    this.morphEndpointBEl.textContent = 'B · Target';
    endpointsRow.appendChild(this.morphEndpointAEl);
    endpointsRow.appendChild(this.morphStatusEl);
    endpointsRow.appendChild(this.morphEndpointBEl);
    morphWrap.appendChild(endpointsRow);

    const autoRow = document.createElement('div');
    autoRow.className = 'scene-morph-auto';
    const autoLabel = document.createElement('span');
    autoLabel.className = 'scene-section-label';
    autoLabel.textContent = 'AUTO';
    autoRow.appendChild(autoLabel);

    this.autoMorphBtns = [];
    for (const dur of [4, 8, 16]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scene-dur-btn';
      btn.textContent = `${dur}s`;
      btn.title = `Auto-morph from A to B over ${dur} seconds (auto-starts playback)`;
      btn.addEventListener('click', () => {
        const target = this.morphSelect.value;
        if (!target) return;
        this.cb.onStartAutoMorph(target, dur);
      });
      this.autoMorphBtns.push(btn);
      autoRow.appendChild(btn);
    }

    this.morphCancelBtn = document.createElement('button');
    this.morphCancelBtn.type = 'button';
    this.morphCancelBtn.className = 'scene-dur-btn is-cancel';
    this.morphCancelBtn.textContent = 'Stop';
    this.morphCancelBtn.hidden = true;
    this.morphCancelBtn.addEventListener('click', () => this.cb.onStopAutoMorph());
    autoRow.appendChild(this.morphCancelBtn);

    morphWrap.appendChild(autoRow);
    this.el.appendChild(morphWrap);
  }

  private getSelectedTargetLabel(): string {
    const opt = this.morphSelect.selectedOptions?.[0];
    return opt?.textContent?.trim() || 'Target';
  }

  private updateMorphEndpoints(): void {
    const aName = this.activeSceneLabel || 'Current';
    const bName = this.getSelectedTargetLabel();
    this.morphFromLabelEl.textContent = aName;
    this.morphFromLabelEl.title = aName;
    this.morphEndpointAEl.textContent = `A · ${aName}`;
    this.morphEndpointAEl.title = aName;
    this.morphEndpointBEl.textContent = `B · ${bName}`;
    this.morphEndpointBEl.title = bName;
  }

  public setMorphState(progress: number, isAuto: boolean): void {
    this.morphProgress = Math.max(0, Math.min(1, progress));
    this.isAutoMorphing = isAuto;
    this.morphSlider.value = String(this.morphProgress);
    const pct = Math.round(this.morphProgress * 100);
    this.morphValEl.textContent = `${pct}%`;
    if (this.morphStatusEl) {
      if (pct <= 0) {
        this.morphStatusEl.textContent = 'Drag or Auto';
      } else if (pct < 50) {
        this.morphStatusEl.textContent = 'Blending →';
      } else if (pct < 100) {
        this.morphStatusEl.textContent = 'Switched to B';
      } else {
        this.morphStatusEl.textContent = 'At B';
      }
    }
    this.morphCancelBtn.hidden = !isAuto;
    for (const btn of this.autoMorphBtns) {
      btn.disabled = isAuto;
    }
  }

  public sync(
    activeSceneLabel: string,
    userScenes: UserScene[],
    morphProgress = this.morphProgress,
    isAutoMorphing = this.isAutoMorphing
  ): void {
    this.activeSceneLabel = activeSceneLabel;
    this.userScenes = userScenes;
    this.setMorphState(morphProgress, isAutoMorphing);

    // Avoid tearing down DOM / <select> at 60fps during live Auto-Morph
    const sig = `${activeSceneLabel}::${this.editingId ?? ''}::${userScenes
      .map((s) => `${s.id}:${s.name}`)
      .join('|')}`;
    if (sig === this.lastListSignature) {
      this.updateMorphEndpoints();
      return;
    }
    this.lastListSignature = sig;

    // Factory pills
    this.factoryGrid.innerHTML = '';
    for (const p of PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scene-factory-pill';
      if (p.label === activeSceneLabel) btn.classList.add('is-active');
      btn.textContent = p.label;
      btn.addEventListener('click', () => this.cb.onLoadPreset(p.id));
      this.factoryGrid.appendChild(btn);
    }

    // User scenes list
    this.userList.innerHTML = '';
    if (userScenes.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'scene-empty';
      empty.textContent = 'No saved scenes yet — click Save to snapshot your soundscape.';
      this.userList.appendChild(empty);
    } else {
      for (const scene of userScenes) {
        const row = document.createElement('div');
        row.className = 'scene-user-row';
        if (scene.name === activeSceneLabel) row.classList.add('is-active');

        if (this.editingId === scene.id) {
          const form = document.createElement('form');
          form.className = 'scene-rename-form';
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'scene-name-input';
          input.value = scene.name;
          input.maxLength = 42;
          const okBtn = document.createElement('button');
          okBtn.type = 'submit';
          okBtn.className = 'scene-chip-btn is-accent';
          okBtn.textContent = 'OK';
          form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.editingId = null;
            this.cb.onRenameScene(scene.id, input.value);
          });
          input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
              this.editingId = null;
              this.sync(this.activeSceneLabel, this.userScenes);
            }
          });
          form.appendChild(input);
          form.appendChild(okBtn);
          row.appendChild(form);
          queueMicrotask(() => {
            input.focus();
            input.select();
          });
        } else {
          const nameBtn = document.createElement('button');
          nameBtn.type = 'button';
          nameBtn.className = 'scene-user-name';
          nameBtn.textContent = scene.name;
          nameBtn.title = `Load "${scene.name}"`;
          nameBtn.addEventListener('click', () => this.cb.onLoadUserScene(scene.id));

          const actions = document.createElement('div');
          actions.className = 'scene-row-actions';

          const renameBtn = document.createElement('button');
          renameBtn.type = 'button';
          renameBtn.className = 'scene-icon-btn';
          renameBtn.textContent = 'Ren';
          renameBtn.title = 'Rename scene';
          renameBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.editingId = scene.id;
            this.sync(this.activeSceneLabel, this.userScenes);
          });

          const overwriteBtn = document.createElement('button');
          overwriteBtn.type = 'button';
          overwriteBtn.className = 'scene-icon-btn';
          overwriteBtn.innerHTML = icons.save;
          overwriteBtn.title = 'Overwrite with current state';
          overwriteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.cb.onOverwriteScene(scene.id);
          });

          const exportBtn = document.createElement('button');
          exportBtn.type = 'button';
          exportBtn.className = 'scene-icon-btn';
          exportBtn.innerHTML = icons.download;
          exportBtn.title = 'Export JSON';
          exportBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.cb.onExportScene(scene.id);
          });

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'scene-icon-btn is-danger';
          delBtn.innerHTML = icons.close;
          delBtn.title = 'Delete scene';
          delBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.cb.onDeleteScene(scene.id);
          });

          actions.appendChild(renameBtn);
          actions.appendChild(overwriteBtn);
          actions.appendChild(exportBtn);
          actions.appendChild(delBtn);

          row.appendChild(nameBtn);
          row.appendChild(actions);
        }

        this.userList.appendChild(row);
      }
    }

    // Morph target options
    const prevVal = this.selectedMorphTarget;
    this.morphSelect.innerHTML = '';
    const factoryGroup = document.createElement('optgroup');
    factoryGroup.label = 'Factory Scenes';
    for (const p of PRESETS) {
      const opt = document.createElement('option');
      opt.value = `preset:${p.id}`;
      opt.textContent = p.label;
      factoryGroup.appendChild(opt);
    }
    this.morphSelect.appendChild(factoryGroup);

    if (userScenes.length > 0) {
      const userGroup = document.createElement('optgroup');
      userGroup.label = 'My Scenes';
      for (const s of userScenes) {
        const opt = document.createElement('option');
        opt.value = `user:${s.id}`;
        opt.textContent = s.name;
        userGroup.appendChild(opt);
      }
      this.morphSelect.appendChild(userGroup);
    }

    const allValues = Array.from(this.morphSelect.options).map((o) => o.value);
    if (prevVal && allValues.includes(prevVal)) {
      this.morphSelect.value = prevVal;
    } else {
      const alt = PRESETS.find((p) => p.label !== activeSceneLabel) ?? PRESETS[0];
      this.morphSelect.value = `preset:${alt.id}`;
      this.selectedMorphTarget = this.morphSelect.value;
    }
    this.updateMorphEndpoints();
  }
}
