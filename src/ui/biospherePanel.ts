import { ORGANIC_CATALOG, type OrganicMetadata } from '../audio/organic';
import { ORGANIC_SOUND_IDS, type OrganicSoundId, type OrganicState } from '../types';
import { icons, organicSigils } from './icons';

export interface BiosphereCallbacks {
  onToggleEnabled: () => void;
  onSetMaster: (val: number) => void;
  onSetReverb: (val: number) => void;
  onToggleSound: (id: OrganicSoundId) => void;
  onSetLevel: (id: OrganicSoundId, val: number) => void;
  onClose: () => void;
  onApplyMood: (levels: Record<OrganicSoundId, number>, label: string) => void;
  onClearAll: () => void;
}

interface BiomeMood {
  id: string;
  label: string;
  title: string;
  levels: Record<OrganicSoundId, number>;
}

const BIOME_MOODS: readonly BiomeMood[] = [
  {
    id: 'dawn',
    label: 'Dawn',
    title: 'Birds, brook & breeze',
    levels: { birds: 0.56, rain: 0, brook: 0.44, wind: 0.28, waves: 0, crickets: 0 },
  },
  {
    id: 'rain',
    label: 'Rain',
    title: 'Canopy rain & mist',
    levels: { birds: 0, rain: 0.68, brook: 0.24, wind: 0.34, waves: 0, crickets: 0 },
  },
  {
    id: 'tide',
    label: 'Tide',
    title: 'Ocean surf & night field',
    levels: { birds: 0, rain: 0, brook: 0, wind: 0.26, waves: 0.62, crickets: 0.42 },
  },
];

interface RibbonRefs {
  meta: OrganicMetadata;
  el: HTMLElement;
  orbBtn: HTMLButtonElement;
  valEl: HTMLElement;
  washEl: HTMLElement;
  barFillEl: HTMLElement;
}

/**
 * Right-Side Biosphere Wing featuring 6 full-width bioluminescent drag-ribbons,
 * curated biome mood presets, and dedicated atmosphere bus controls.
 */
export class BiospherePanel {
  public readonly el: HTMLElement;
  private callbacks: BiosphereCallbacks;
  private countEl!: HTMLElement;
  private powerBtn!: HTMLButtonElement;
  private masterSlider!: HTMLInputElement;
  private masterValEl!: HTMLElement;
  private reverbSlider!: HTMLInputElement;
  private reverbValEl!: HTMLElement;
  private moodBtns = new Map<string, HTMLButtonElement>();
  private clearBtn!: HTMLButtonElement;
  private ribbons = new Map<OrganicSoundId, RibbonRefs>();
  private latestOrganic: OrganicState | null = null;

  constructor(callbacks: BiosphereCallbacks) {
    this.callbacks = callbacks;
    this.el = document.createElement('section');
    this.el.id = 'biosphere-panel';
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

    const actions = document.createElement('div');
    actions.className = 'bio-head-actions';

    this.powerBtn = document.createElement('button');
    this.powerBtn.type = 'button';
    this.powerBtn.id = 'bio-power-btn';
    this.powerBtn.className = 'bio-power-btn';
    this.powerBtn.textContent = 'OFF';
    this.powerBtn.setAttribute('aria-pressed', 'false');
    this.powerBtn.title = 'Enable / bypass Biosphere';
    this.powerBtn.addEventListener('click', () => this.callbacks.onToggleEnabled());

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'bio-close-btn';
    closeBtn.className = 'scene-icon-btn';
    closeBtn.innerHTML = icons.close;
    closeBtn.title = 'Close Biosphere (B)';
    closeBtn.setAttribute('aria-label', 'Close Biosphere');
    closeBtn.addEventListener('click', () => this.callbacks.onClose());

    actions.appendChild(this.powerBtn);
    actions.appendChild(closeBtn);
    head.appendChild(titleWrap);
    head.appendChild(actions);
    this.el.appendChild(head);

    // 2. 6 Full-Width Bioluminescent Drag-Ribbons
    const list = document.createElement('div');
    list.className = 'bio-ribbon-list';

    for (const meta of ORGANIC_CATALOG) {
      const ribbon = document.createElement('div');
      ribbon.className = 'bio-ribbon';
      ribbon.dataset.organicId = meta.id;
      ribbon.dataset.midiScope = 'biosphere';
      ribbon.dataset.midiParam = meta.id;
      ribbon.style.setProperty('--bio-color', meta.color);
      ribbon.setAttribute('role', 'slider');
      ribbon.setAttribute('tabindex', '0');
      ribbon.setAttribute('aria-label', `${meta.label} mix level`);
      ribbon.setAttribute('aria-valuemin', '0');
      ribbon.setAttribute('aria-valuemax', '100');
      ribbon.setAttribute('aria-valuenow', '0');
      ribbon.title = 'Drag to swell · orb toggles';

      const washEl = document.createElement('div');
      washEl.className = 'bio-ribbon-wash';
      washEl.style.width = '0%';
      const edgeEl = document.createElement('span');
      edgeEl.className = 'bio-ribbon-edge';
      washEl.appendChild(edgeEl);

      const content = document.createElement('div');
      content.className = 'bio-ribbon-content';

      const orbBtn = document.createElement('button');
      orbBtn.type = 'button';
      orbBtn.className = 'bio-orb';
      orbBtn.innerHTML = organicSigils[meta.id];
      orbBtn.setAttribute('aria-pressed', 'false');
      orbBtn.setAttribute('aria-label', `Toggle ${meta.label}`);
      orbBtn.title = `Toggle ${meta.label}`;
      orbBtn.addEventListener('pointerdown', (e) => {
        if (!document.body.classList.contains('is-midi-learning')) {
          e.stopPropagation();
        }
      });
      orbBtn.addEventListener('click', (e) => {
        if (!document.body.classList.contains('is-midi-learning')) {
          e.stopPropagation();
          this.callbacks.onToggleSound(meta.id);
        }
      });

      const labels = document.createElement('div');
      labels.className = 'bio-ribbon-labels';
      labels.innerHTML = `<span class="bio-ribbon-name">${meta.label}</span><span class="bio-ribbon-sub">${meta.subtitle}</span>`;

      const valEl = document.createElement('span');
      valEl.className = 'bio-ribbon-val';
      valEl.textContent = '0%';

      content.appendChild(orbBtn);
      content.appendChild(labels);
      content.appendChild(valEl);

      const bar = document.createElement('div');
      bar.className = 'bio-ribbon-bar';
      const barFillEl = document.createElement('div');
      barFillEl.className = 'bio-ribbon-bar-fill';
      barFillEl.style.width = '0%';
      bar.appendChild(barFillEl);

      const applyVal = (next: number) => {
        const clamped = Math.max(0, Math.min(1, Math.round(next * 100) / 100));
        this.callbacks.onSetLevel(meta.id, clamped);
      };

      const updateFromClientX = (clientX: number) => {
        const rect = ribbon.getBoundingClientRect();
        if (rect.width <= 0) return;
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        applyVal(ratio);
      };

      let activePointerId: number | null = null;
      ribbon.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        if (document.body.classList.contains('is-midi-learning')) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('.bio-orb')) return;
        e.preventDefault();
        ribbon.focus();
        activePointerId = e.pointerId;
        try {
          ribbon.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        ribbon.classList.add('is-dragging');
        updateFromClientX(e.clientX);
      });

      ribbon.addEventListener('pointermove', (e) => {
        if (activePointerId !== e.pointerId) return;
        updateFromClientX(e.clientX);
      });

      const endDrag = (e: PointerEvent) => {
        if (activePointerId !== e.pointerId) return;
        activePointerId = null;
        ribbon.classList.remove('is-dragging');
        try {
          ribbon.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      };
      ribbon.addEventListener('pointerup', endDrag);
      ribbon.addEventListener('pointercancel', endDrag);

      ribbon.addEventListener('keydown', (e) => {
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
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.callbacks.onToggleSound(meta.id);
        }
      });

      ribbon.appendChild(washEl);
      ribbon.appendChild(content);
      ribbon.appendChild(bar);
      list.appendChild(ribbon);

      this.ribbons.set(meta.id, {
        meta,
        el: ribbon,
        orbBtn,
        valEl,
        washEl,
        barFillEl,
      });
    }

    this.el.appendChild(list);

    // 3. Curated Biome Moods Row
    const moodsWrap = document.createElement('div');
    moodsWrap.className = 'bio-moods';
    moodsWrap.setAttribute('role', 'group');
    moodsWrap.setAttribute('aria-label', 'Biome mood presets');

    this.moodBtns.clear();
    for (const mood of BIOME_MOODS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bio-mood-btn';
      btn.dataset.moodId = mood.id;
      btn.textContent = mood.label;
      btn.title = mood.title;
      btn.addEventListener('click', () => this.callbacks.onApplyMood(mood.levels, mood.label));
      this.moodBtns.set(mood.id, btn);
      moodsWrap.appendChild(btn);
    }

    this.clearBtn = document.createElement('button');
    this.clearBtn.type = 'button';
    this.clearBtn.className = 'bio-mood-btn is-clear';
    this.clearBtn.textContent = 'Clear';
    this.clearBtn.title = 'Silence all layers';
    this.clearBtn.addEventListener('click', () => this.callbacks.onClearAll());
    moodsWrap.appendChild(this.clearBtn);

    this.el.appendChild(moodsWrap);

    // 4. Atmospheric Bus Footer
    const bus = document.createElement('div');
    bus.className = 'bio-bus';

    // Atmosphere Mix
    const mixRow = document.createElement('label');
    mixRow.className = 'bio-bus-row';
    mixRow.dataset.midiScope = 'biosphere';
    mixRow.dataset.midiParam = 'master';
    mixRow.title = 'Biosphere master level';

    const mixHead = document.createElement('div');
    mixHead.className = 'bio-bus-head';
    const mixLbl = document.createElement('span');
    mixLbl.textContent = 'ATMOSPHERE MIX';
    this.masterValEl = document.createElement('span');
    this.masterValEl.className = 'bio-bus-val';
    this.masterValEl.textContent = '75%';
    mixHead.appendChild(mixLbl);
    mixHead.appendChild(this.masterValEl);

    this.masterSlider = document.createElement('input');
    this.masterSlider.type = 'range';
    this.masterSlider.className = 'mini-slider';
    this.masterSlider.min = '0';
    this.masterSlider.max = '1';
    this.masterSlider.step = '0.01';
    this.masterSlider.value = '0.75';
    this.masterSlider.setAttribute('aria-label', 'Atmosphere master level');
    this.masterSlider.addEventListener('input', () => {
      const v = parseFloat(this.masterSlider.value);
      this.masterValEl.textContent = `${Math.round(v * 100)}%`;
      this.callbacks.onSetMaster(v);
    });
    mixRow.appendChild(mixHead);
    mixRow.appendChild(this.masterSlider);

    // Hall Space Send
    const spaceRow = document.createElement('label');
    spaceRow.className = 'bio-bus-row';
    spaceRow.dataset.midiScope = 'biosphere';
    spaceRow.dataset.midiParam = 'reverbSend';
    spaceRow.title = 'Biosphere reverb send';

    const spaceHead = document.createElement('div');
    spaceHead.className = 'bio-bus-head';
    const spaceLbl = document.createElement('span');
    spaceLbl.textContent = 'HALL SPACE';
    this.reverbValEl = document.createElement('span');
    this.reverbValEl.className = 'bio-bus-val';
    this.reverbValEl.textContent = '35%';
    spaceHead.appendChild(spaceLbl);
    spaceHead.appendChild(this.reverbValEl);

    this.reverbSlider = document.createElement('input');
    this.reverbSlider.type = 'range';
    this.reverbSlider.className = 'mini-slider';
    this.reverbSlider.min = '0';
    this.reverbSlider.max = '1';
    this.reverbSlider.step = '0.01';
    this.reverbSlider.value = '0.35';
    this.reverbSlider.setAttribute('aria-label', 'Biosphere hall space reverb send');
    this.reverbSlider.addEventListener('input', () => {
      const v = parseFloat(this.reverbSlider.value);
      this.reverbValEl.textContent = `${Math.round(v * 100)}%`;
      this.callbacks.onSetReverb(v);
    });
    spaceRow.appendChild(spaceHead);
    spaceRow.appendChild(this.reverbSlider);

    bus.appendChild(mixRow);
    bus.appendChild(spaceRow);
    this.el.appendChild(bus);
  }

  public sync(organic: OrganicState, loadingIds: Set<OrganicSoundId>): void {
    this.latestOrganic = organic;

    this.masterSlider.value = String(organic.master);
    this.masterValEl.textContent = `${Math.round(organic.master * 100)}%`;
    this.reverbSlider.value = String(organic.reverbSend);
    this.reverbValEl.textContent = `${Math.round(organic.reverbSend * 100)}%`;

    let liveCount = 0;
    let anyAboveZero = false;
    for (const ref of this.ribbons.values()) {
      const lvl = organic.levels[ref.meta.id] ?? 0;
      const pct = Math.round(lvl * 100);
      if (lvl > 0.005) anyAboveZero = true;
      const isLive = organic.enabled && lvl > 0.005;
      const isLoading = loadingIds.has(ref.meta.id);
      if (isLive) liveCount++;

      ref.el.classList.toggle('is-active', isLive);
      ref.el.classList.toggle('is-armed', !organic.enabled && lvl > 0.005);
      ref.el.classList.toggle('is-loading', isLoading);
      ref.el.setAttribute('aria-valuenow', String(pct));
      ref.orbBtn.setAttribute('aria-pressed', isLive ? 'true' : 'false');
      ref.valEl.textContent = `${pct}%`;
      ref.washEl.style.width = `${pct}%`;
      ref.barFillEl.style.width = `${pct}%`;
    }

    for (const mood of BIOME_MOODS) {
      const btn = this.moodBtns.get(mood.id);
      if (!btn) continue;
      const matches =
        organic.enabled &&
        ORGANIC_SOUND_IDS.every((id) => Math.abs((organic.levels[id] ?? 0) - mood.levels[id]) <= 0.03);
      btn.classList.toggle('is-active', matches);
      btn.setAttribute('aria-pressed', matches ? 'true' : 'false');
    }

    this.clearBtn.disabled = !anyAboveZero;

    this.el.classList.toggle('is-live', organic.enabled && liveCount > 0);
    this.countEl.textContent = `${liveCount} / ${ORGANIC_CATALOG.length} LIVE`;
    this.powerBtn.textContent = organic.enabled ? 'ON' : 'OFF';
    this.powerBtn.classList.toggle('is-on', organic.enabled);
    this.powerBtn.setAttribute('aria-pressed', organic.enabled ? 'true' : 'false');
  }
}
