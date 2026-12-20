import { ORGANIC_CATALOG, type OrganicMetadata } from '../audio/organic';
import type { OrganicSoundId, OrganicState } from '../types';
import { icons, organicSigils } from './icons';

export interface BiosphereCallbacks {
  onToggleEnabled: () => void;
  onSetMaster: (val: number) => void;
  onSetReverb: (val: number) => void;
  onToggleSound: (id: OrganicSoundId) => void;
  onSetLevel: (id: OrganicSoundId, val: number) => void;
}

interface CapsuleRefs {
  meta: OrganicMetadata;
  el: HTMLElement;
  orbBtn: HTMLButtonElement;
  valEl: HTMLElement;
  sliderHit: HTMLElement;
  fillEl: HTMLElement;
  beadEl: HTMLElement;
}

export class BiospherePanel {
  public readonly el: HTMLElement;
  private callbacks: BiosphereCallbacks;
  private countEl!: HTMLElement;
  private powerBtn!: HTMLButtonElement;
  private masterSlider!: HTMLInputElement;
  private reverbSlider!: HTMLInputElement;
  private capsules = new Map<OrganicSoundId, CapsuleRefs>();
  private latestOrganic: OrganicState | null = null;

  constructor(callbacks: BiosphereCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('section');
    this.el.className = 'biosphere-panel';
    this.el.setAttribute('aria-label', 'Biosphere Organic Layer');
    this.build();
  }

  private build(): void {
    this.el.innerHTML = '';

    // 1. Header
    const head = document.createElement('div');
    head.className = 'bio-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'bio-title-wrap';
    titleWrap.innerHTML = `
      <span class="bio-icon">${icons.biosphere}</span>
      <span class="bio-heading">BIOSPHERE</span>
      <span class="bio-count" id="bio-live-count">0 / 6 LIVE</span>
    `;
    this.countEl = titleWrap.querySelector('#bio-live-count')!;

    const controls = document.createElement('div');
    controls.className = 'bio-head-controls';

    const spaceWrap = document.createElement('label');
    spaceWrap.className = 'bio-mini-slider-wrap';
    spaceWrap.dataset.midiScope = 'biosphere';
    spaceWrap.dataset.midiParam = 'reverbSend';
    spaceWrap.title = 'Organic layer spatial reverb send';
    const spaceLbl = document.createElement('span');
    spaceLbl.textContent = 'SPACE';
    this.reverbSlider = document.createElement('input');
    this.reverbSlider.type = 'range';
    this.reverbSlider.className = 'mini-slider bio-mini-slider';
    this.reverbSlider.min = '0';
    this.reverbSlider.max = '1';
    this.reverbSlider.step = '0.01';
    this.reverbSlider.value = '0.35';
    this.reverbSlider.setAttribute('aria-label', 'Biosphere reverb send');
    this.reverbSlider.addEventListener('input', () => {
      this.callbacks.onSetReverb(parseFloat(this.reverbSlider.value));
    });
    spaceWrap.appendChild(spaceLbl);
    spaceWrap.appendChild(this.reverbSlider);

    const mixWrap = document.createElement('label');
    mixWrap.className = 'bio-mini-slider-wrap';
    mixWrap.dataset.midiScope = 'biosphere';
    mixWrap.dataset.midiParam = 'master';
    mixWrap.title = 'Biosphere master mix level';
    const mixLbl = document.createElement('span');
    mixLbl.textContent = 'MIX';
    this.masterSlider = document.createElement('input');
    this.masterSlider.type = 'range';
    this.masterSlider.className = 'mini-slider bio-mini-slider';
    this.masterSlider.min = '0';
    this.masterSlider.max = '1';
    this.masterSlider.step = '0.01';
    this.masterSlider.value = '0.75';
    this.masterSlider.setAttribute('aria-label', 'Biosphere master level');
    this.masterSlider.addEventListener('input', () => {
      this.callbacks.onSetMaster(parseFloat(this.masterSlider.value));
    });
    mixWrap.appendChild(mixLbl);
    mixWrap.appendChild(this.masterSlider);

    this.powerBtn = document.createElement('button');
    this.powerBtn.type = 'button';
    this.powerBtn.id = 'bio-power-btn';
    this.powerBtn.className = 'bio-power-btn';
    this.powerBtn.textContent = 'OFF';
    this.powerBtn.setAttribute('aria-pressed', 'false');
    this.powerBtn.title = 'Toggle Biosphere organic layer';
    this.powerBtn.addEventListener('click', () => this.callbacks.onToggleEnabled());

    controls.appendChild(spaceWrap);
    controls.appendChild(mixWrap);
    controls.appendChild(this.powerBtn);

    head.appendChild(titleWrap);
    head.appendChild(controls);
    this.el.appendChild(head);

    // 2. 3x2 Biosphere Capsule Grid
    const grid = document.createElement('div');
    grid.className = 'bio-grid';

    for (const meta of ORGANIC_CATALOG) {
      const cap = document.createElement('div');
      cap.className = 'bio-capsule';
      cap.dataset.organicId = meta.id;
      cap.dataset.midiScope = 'biosphere';
      cap.dataset.midiParam = meta.id;
      cap.style.setProperty('--bio-color', meta.color);

      const topRow = document.createElement('div');
      topRow.className = 'bio-cap-top';

      const orbBtn = document.createElement('button');
      orbBtn.type = 'button';
      orbBtn.className = 'bio-orb';
      orbBtn.innerHTML = organicSigils[meta.id];
      orbBtn.setAttribute('aria-pressed', 'false');
      orbBtn.setAttribute('aria-label', `Toggle ${meta.label}`);
      orbBtn.title = `${meta.label} — ${meta.subtitle} (click to toggle)`;
      orbBtn.addEventListener('click', () => this.callbacks.onToggleSound(meta.id));

      const labels = document.createElement('div');
      labels.className = 'bio-cap-labels';
      labels.innerHTML = `<span class="bio-cap-name">${meta.label}</span><span class="bio-cap-sub">${meta.subtitle}</span>`;
      labels.addEventListener('click', () => this.callbacks.onToggleSound(meta.id));

      const valEl = document.createElement('span');
      valEl.className = 'bio-cap-val';
      valEl.textContent = '0%';

      topRow.appendChild(orbBtn);
      topRow.appendChild(labels);
      topRow.appendChild(valEl);

      // Direct pointer-captured horizontal mix bar
      const sliderHit = document.createElement('div');
      sliderHit.className = 'bio-fader-hit';
      sliderHit.setAttribute('role', 'slider');
      sliderHit.setAttribute('tabindex', '0');
      sliderHit.setAttribute('aria-label', `${meta.label} mix level`);
      sliderHit.setAttribute('aria-valuemin', '0');
      sliderHit.setAttribute('aria-valuemax', '100');
      sliderHit.setAttribute('aria-valuenow', '0');

      const track = document.createElement('div');
      track.className = 'bio-fader-track';

      const fillEl = document.createElement('div');
      fillEl.className = 'bio-fader-fill';
      fillEl.style.width = '0%';

      const beadEl = document.createElement('div');
      beadEl.className = 'bio-fader-bead';
      beadEl.style.left = 'calc(0% - 4px)';

      track.appendChild(fillEl);
      track.appendChild(beadEl);
      sliderHit.appendChild(track);

      const applyVal = (next: number) => {
        const clamped = Math.max(0, Math.min(1, Math.round(next * 100) / 100));
        this.callbacks.onSetLevel(meta.id, clamped);
      };

      const updateFromClientX = (clientX: number) => {
        const rect = track.getBoundingClientRect();
        if (rect.width <= 0) return;
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        applyVal(ratio);
      };

      let activePointerId: number | null = null;
      sliderHit.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        sliderHit.focus();
        activePointerId = e.pointerId;
        try {
          sliderHit.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        sliderHit.classList.add('is-dragging');
        updateFromClientX(e.clientX);
      });

      sliderHit.addEventListener('pointermove', (e) => {
        if (activePointerId !== e.pointerId) return;
        updateFromClientX(e.clientX);
      });

      const endDrag = (e: PointerEvent) => {
        if (activePointerId !== e.pointerId) return;
        activePointerId = null;
        sliderHit.classList.remove('is-dragging');
        try {
          sliderHit.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      };
      sliderHit.addEventListener('pointerup', endDrag);
      sliderHit.addEventListener('pointercancel', endDrag);

      sliderHit.addEventListener('keydown', (e) => {
        const cur = this.latestOrganic?.levels[meta.id] ?? 0;
        const step = 0.04;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          applyVal(cur + step);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          applyVal(cur - step);
        } else if (e.key === 'Home') {
          e.preventDefault();
          applyVal(0);
        } else if (e.key === 'End') {
          e.preventDefault();
          applyVal(1);
        }
      });

      cap.appendChild(topRow);
      cap.appendChild(sliderHit);
      grid.appendChild(cap);

      this.capsules.set(meta.id, {
        meta,
        el: cap,
        orbBtn,
        valEl,
        sliderHit,
        fillEl,
        beadEl,
      });
    }

    this.el.appendChild(grid);
  }

  public sync(organic: OrganicState, loadingIds: Set<OrganicSoundId>): void {
    this.latestOrganic = organic;

    this.masterSlider.value = String(organic.master);
    this.reverbSlider.value = String(organic.reverbSend);

    let liveCount = 0;
    for (const ref of this.capsules.values()) {
      const lvl = organic.levels[ref.meta.id] ?? 0;
      const pct = Math.round(lvl * 100);
      const isLive = organic.enabled && lvl > 0.005;
      const isLoading = loadingIds.has(ref.meta.id);
      if (isLive) liveCount++;

      ref.el.classList.toggle('is-active', isLive);
      ref.el.classList.toggle('is-armed', !organic.enabled && lvl > 0.005);
      ref.el.classList.toggle('is-loading', isLoading);
      ref.orbBtn.setAttribute('aria-pressed', isLive ? 'true' : 'false');
      ref.valEl.textContent = `${pct}%`;
      ref.fillEl.style.width = `${pct}%`;
      ref.beadEl.style.left = `calc(${pct}% - 4px)`;
      ref.sliderHit.setAttribute('aria-valuenow', String(pct));
    }

    this.el.classList.toggle('is-live', organic.enabled && liveCount > 0);
    this.countEl.textContent = `${liveCount} / ${ORGANIC_CATALOG.length} LIVE`;
    this.powerBtn.textContent = organic.enabled ? 'ON' : 'OFF';
    this.powerBtn.classList.toggle('is-on', organic.enabled);
    this.powerBtn.setAttribute('aria-pressed', organic.enabled ? 'true' : 'false');
  }
}
