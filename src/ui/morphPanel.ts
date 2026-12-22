import { PRESETS } from '../state/presets';
import type { UserScene } from '../types';
import { icons } from './icons';

export interface MorphPanelCallbacks {
  onClose: () => void;
  onCaptureDeckA: () => void;
  onSwapDecks: () => void;
  onSelectDeckA: (key: string) => void;
  onSelectDeckB: (key: string) => void;
  onMorphInput: (t: number) => void;
  onMorphCommit: (t: number) => void;
  onStartAutoGlide: (durationSec: number) => void;
  onStopAutoGlide: () => void;
}

/**
 * Dedicated floating Dual-Deck Scene Morph crossfader panel (Deck A <-> Deck B).
 */
export class MorphPanel {
  public readonly el: HTMLElement;
  private cb: MorphPanelCallbacks;
  private deckASelect!: HTMLSelectElement;
  private deckBSelect!: HTMLSelectElement;
  private crossfader!: HTMLInputElement;
  private endpointAEl!: HTMLElement;
  private endpointBEl!: HTMLElement;
  private blendReadoutEl!: HTMLElement;
  private directionHintEl!: HTMLElement;
  private stopBtn!: HTMLButtonElement;
  private autoBtns: HTMLButtonElement[] = [];

  private lastOptionsSig: string | null = null;
  private keyA = 'current';
  private keyB = '';
  private progress = 0;
  private activeSceneLabel = 'Current';

  constructor(callbacks: MorphPanelCallbacks) {
    this.cb = callbacks;
    this.el = document.createElement('section');
    this.el.id = 'morph-panel';
    this.el.className = 'morph-panel';
    this.el.hidden = true;
    this.el.setAttribute('aria-label', 'Scene Morph Crossfader');
    this.build();
  }

  private build(): void {
    this.el.innerHTML = '';

    // Header
    const head = document.createElement('div');
    head.className = 'morph-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'morph-title-wrap';
    titleWrap.innerHTML = `<span class="morph-title-icon">${icons.morph}</span><span class="morph-title">SCENE MORPH</span>`;

    const headActions = document.createElement('div');
    headActions.className = 'scene-head-actions';

    const swapBtn = document.createElement('button');
    swapBtn.type = 'button';
    swapBtn.id = 'morph-swap-btn';
    swapBtn.className = 'scene-chip-btn';
    swapBtn.textContent = 'Swap A ↔ B';
    swapBtn.title = 'Swap Deck A & B';
    swapBtn.addEventListener('click', () => this.cb.onSwapDecks());

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'scene-icon-btn';
    closeBtn.innerHTML = icons.close;
    closeBtn.title = 'Close Morph (X)';
    closeBtn.setAttribute('aria-label', 'Close Morph Panel');
    closeBtn.addEventListener('click', () => this.cb.onClose());

    headActions.appendChild(swapBtn);
    headActions.appendChild(closeBtn);
    head.appendChild(titleWrap);
    head.appendChild(headActions);
    this.el.appendChild(head);

    // Dual Deck Selectors
    const decks = document.createElement('div');
    decks.className = 'morph-decks';

    // Deck A
    const deckA = document.createElement('div');
    deckA.className = 'morph-deck-card';
    const deckAHead = document.createElement('div');
    deckAHead.className = 'morph-deck-head';
    deckAHead.innerHTML = `<span class="scene-morph-tag">DECK A</span>`;
    const captureBtn = document.createElement('button');
    captureBtn.type = 'button';
    captureBtn.id = 'morph-capture-btn';
    captureBtn.className = 'scene-mini-link';
    captureBtn.textContent = 'Capture Live';
    captureBtn.title = 'Capture live mix to A';
    captureBtn.addEventListener('click', () => this.cb.onCaptureDeckA());
    deckAHead.appendChild(captureBtn);

    this.deckASelect = document.createElement('select');
    this.deckASelect.id = 'morph-deck-a';
    this.deckASelect.className = 'scene-morph-select';
    this.deckASelect.title = 'Deck A source scene';
    this.deckASelect.setAttribute('aria-label', 'Deck A source scene');
    this.deckASelect.addEventListener('change', () => {
      this.keyA = this.deckASelect.value;
      this.cb.onSelectDeckA(this.keyA);
      this.updateEndpoints();
    });
    deckA.appendChild(deckAHead);
    deckA.appendChild(this.deckASelect);

    // Deck B
    const deckB = document.createElement('div');
    deckB.className = 'morph-deck-card is-b';
    const deckBHead = document.createElement('div');
    deckBHead.className = 'morph-deck-head';
    deckBHead.innerHTML = `<span class="scene-morph-tag is-b">DECK B</span><span class="morph-deck-sub">Destination</span>`;

    this.deckBSelect = document.createElement('select');
    this.deckBSelect.id = 'morph-deck-b';
    this.deckBSelect.className = 'scene-morph-select';
    this.deckBSelect.title = 'Deck B target scene';
    this.deckBSelect.setAttribute('aria-label', 'Deck B target scene');
    this.deckBSelect.addEventListener('change', () => {
      this.keyB = this.deckBSelect.value;
      this.cb.onSelectDeckB(this.keyB);
      this.updateEndpoints();
    });
    deckB.appendChild(deckBHead);
    deckB.appendChild(this.deckBSelect);

    decks.appendChild(deckA);
    decks.appendChild(deckB);
    this.el.appendChild(decks);

    // Wide Horizontal Crossfader with 50% detent tick
    const faderWrap = document.createElement('div');
    faderWrap.className = 'morph-crossfader-wrap';

    const faderTrack = document.createElement('div');
    faderTrack.className = 'morph-fader-track';
    const detent = document.createElement('span');
    detent.className = 'morph-detent';
    detent.title = '50% scene switch point';
    faderTrack.appendChild(detent);

    this.crossfader = document.createElement('input');
    this.crossfader.type = 'range';
    this.crossfader.id = 'morph-crossfader';
    this.crossfader.className = 'mini-slider morph-crossfader';
    this.crossfader.min = '0';
    this.crossfader.max = '1';
    this.crossfader.step = '0.005';
    this.crossfader.value = '0';
    this.crossfader.title = 'Crossfade A to B';
    this.crossfader.setAttribute('aria-label', 'Scene morph crossfader from Deck A to Deck B');
    this.crossfader.addEventListener('input', () => {
      const t = parseFloat(this.crossfader.value);
      this.setState(t, false);
      this.cb.onMorphInput(t);
    });
    this.crossfader.addEventListener('change', () => {
      const t = parseFloat(this.crossfader.value);
      this.cb.onMorphCommit(t);
    });
    faderTrack.appendChild(this.crossfader);
    faderWrap.appendChild(faderTrack);

    const endpoints = document.createElement('div');
    endpoints.className = 'scene-morph-endpoints';
    this.endpointAEl = document.createElement('span');
    this.endpointAEl.className = 'scene-endpoint';
    this.blendReadoutEl = document.createElement('span');
    this.blendReadoutEl.className = 'morph-blend-readout';
    this.endpointBEl = document.createElement('span');
    this.endpointBEl.className = 'scene-endpoint is-b';
    endpoints.appendChild(this.endpointAEl);
    endpoints.appendChild(this.blendReadoutEl);
    endpoints.appendChild(this.endpointBEl);
    faderWrap.appendChild(endpoints);
    this.el.appendChild(faderWrap);

    // Auto-Glide Footer
    const autoRow = document.createElement('div');
    autoRow.className = 'morph-auto-row';
    const autoLabel = document.createElement('span');
    autoLabel.className = 'scene-section-label';
    autoLabel.textContent = 'AUTO GLIDE';
    autoRow.appendChild(autoLabel);

    this.autoBtns = [];
    for (const dur of [4, 8, 16]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scene-dur-btn';
      btn.dataset.dur = String(dur);
      btn.textContent = `${dur}s`;
      btn.addEventListener('click', () => this.cb.onStartAutoGlide(dur));
      this.autoBtns.push(btn);
      autoRow.appendChild(btn);
    }

    this.directionHintEl = document.createElement('span');
    this.directionHintEl.className = 'morph-dir-hint';
    this.directionHintEl.textContent = '→ B';
    autoRow.appendChild(this.directionHintEl);

    this.stopBtn = document.createElement('button');
    this.stopBtn.type = 'button';
    this.stopBtn.className = 'scene-dur-btn is-cancel';
    this.stopBtn.textContent = 'Stop';
    this.stopBtn.title = 'Stop auto-glide';
    this.stopBtn.hidden = true;
    this.stopBtn.addEventListener('click', () => this.cb.onStopAutoGlide());
    autoRow.appendChild(this.stopBtn);

    this.el.appendChild(autoRow);
  }

  private labelForSelect(sel: HTMLSelectElement, fallback: string): string {
    const opt = sel.selectedOptions?.[0];
    return opt?.textContent?.trim() || fallback;
  }

  private updateEndpoints(): void {
    const aLbl =
      this.keyA === 'current'
        ? `Live (${this.activeSceneLabel})`
        : this.labelForSelect(this.deckASelect, 'Deck A');
    const bLbl =
      this.keyB === 'current'
        ? `Live (${this.activeSceneLabel})`
        : this.labelForSelect(this.deckBSelect, 'Deck B');
    this.endpointAEl.textContent = `A · ${aLbl}`;
    this.endpointAEl.title = aLbl;
    this.endpointBEl.textContent = `B · ${bLbl}`;
    this.endpointBEl.title = bLbl;
  }

  public setState(progress: number, isAuto: boolean): void {
    this.progress = Math.max(0, Math.min(1, progress));
    this.crossfader.value = String(this.progress);
    const pctB = Math.round(this.progress * 100);
    const pctA = 100 - pctB;
    if (pctB === 0) {
      this.blendReadoutEl.textContent = '100% A';
    } else if (pctB === 100) {
      this.blendReadoutEl.textContent = '100% B';
    } else {
      this.blendReadoutEl.textContent = `${pctA}% A · ${pctB}% B`;
    }

    const dir = this.progress < 0.5 ? '→ B' : '→ A';
    this.directionHintEl.textContent = dir;
    this.directionHintEl.hidden = isAuto;
    this.stopBtn.hidden = !isAuto;
    for (const btn of this.autoBtns) {
      btn.disabled = isAuto;
      btn.title = `Auto-glide ${dir} (${btn.dataset.dur}s)`;
    }
  }

  public sync(
    activeSceneLabel: string,
    userScenes: UserScene[],
    keyA: string,
    keyB: string,
    progress: number,
    isAutoGliding: boolean
  ): void {
    this.activeSceneLabel = activeSceneLabel || 'Current';
    this.keyA = keyA;
    this.keyB = keyB;

    const sig = `${userScenes.map((s) => `${s.id}:${s.name}`).join('|')}`;
    if (sig !== this.lastOptionsSig) {
      this.lastOptionsSig = sig;
      this.populateSelect(this.deckASelect, userScenes, true);
      this.populateSelect(this.deckBSelect, userScenes, false);
    }

    if (Array.from(this.deckASelect.options).some((o) => o.value === keyA)) {
      this.deckASelect.value = keyA;
    }
    if (Array.from(this.deckBSelect.options).some((o) => o.value === keyB)) {
      this.deckBSelect.value = keyB;
    }

    this.setState(progress, isAutoGliding);
    this.updateEndpoints();
  }

  private populateSelect(
    sel: HTMLSelectElement,
    userScenes: UserScene[],
    includeCurrent: boolean
  ): void {
    sel.innerHTML = '';
    if (includeCurrent) {
      const liveOpt = document.createElement('option');
      liveOpt.value = 'current';
      liveOpt.textContent = 'Current Live Mix';
      sel.appendChild(liveOpt);
    }

    const fGroup = document.createElement('optgroup');
    fGroup.label = 'Factory Scenes';
    for (const p of PRESETS) {
      const opt = document.createElement('option');
      opt.value = `preset:${p.id}`;
      opt.textContent = p.label;
      fGroup.appendChild(opt);
    }
    sel.appendChild(fGroup);

    if (userScenes.length > 0) {
      const uGroup = document.createElement('optgroup');
      uGroup.label = 'My Scenes';
      for (const s of userScenes) {
        const opt = document.createElement('option');
        opt.value = `user:${s.id}`;
        opt.textContent = s.name;
        uGroup.appendChild(opt);
      }
      sel.appendChild(uGroup);
    }
  }
}
