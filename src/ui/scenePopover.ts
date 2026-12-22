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
}

/**
 * Focused Scene & Preset Manager popover (decoupled from the Dual-Deck Morph panel).
 */
export class ScenePopover {
  private el: HTMLElement;
  private cb: ScenePopoverCallbacks;
  private saveRow!: HTMLElement;
  private saveInput!: HTMLInputElement;
  private fileInput!: HTMLInputElement;
  private factoryGrid!: HTMLElement;
  private userList!: HTMLElement;

  private activeSceneLabel = '';
  private userScenes: UserScene[] = [];
  private isSaving = false;
  private editingId: string | null = null;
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
    head.innerHTML = `<span>SCENES</span>`;

    const headActions = document.createElement('div');
    headActions.className = 'scene-head-actions';

    const saveToggleBtn = document.createElement('button');
    saveToggleBtn.type = 'button';
    saveToggleBtn.className = 'scene-chip-btn is-accent';
    saveToggleBtn.innerHTML = `${icons.save}<span>Save</span>`;
    saveToggleBtn.title = 'Save current scene';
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
    importBtn.title = 'Import scene JSON';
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
    exportCurBtn.title = 'Export current scene JSON';
    exportCurBtn.addEventListener('click', () => this.cb.onExportScene());
    userHead.appendChild(exportCurBtn);
    this.el.appendChild(userHead);

    this.userList = document.createElement('div');
    this.userList.className = 'scene-user-list';
    this.el.appendChild(this.userList);
  }

  public sync(activeSceneLabel: string, userScenes: UserScene[]): void {
    this.activeSceneLabel = activeSceneLabel;
    this.userScenes = userScenes;

    const sig = `${activeSceneLabel}::${this.editingId ?? ''}::${userScenes
      .map((s) => `${s.id}:${s.name}`)
      .join('|')}`;
    if (sig === this.lastListSignature) return;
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
      return;
    }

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
        overwriteBtn.title = 'Overwrite with live mix';
        overwriteBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.cb.onOverwriteScene(scene.id);
        });

        const exportBtn = document.createElement('button');
        exportBtn.type = 'button';
        exportBtn.className = 'scene-icon-btn';
        exportBtn.innerHTML = icons.download;
        exportBtn.title = 'Export scene JSON';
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
}
