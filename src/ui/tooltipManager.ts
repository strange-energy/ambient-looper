const SHORTCUT_RE = /\s+\(([A-Za-z0-9 /+]{1,10})\)$/;
const COLD_DELAY_MS = 520;
const WARM_DELAY_MS = 160;
const WARM_WINDOW_MS = 280;
const AUTO_DISMISS_MS = 2600;
const EDGE_MARGIN_PX = 10;
const GAP_PX = 8;

/**
 * Lightweight, non-intrusive floating tooltip controller for desktop web pointers.
 * - Promotes native `title` attributes to `data-tip` on hover/focus to prevent double tooltips.
 * - Extracts trailing shortcut hints like `(Space)` or `(S)` into compact `<kbd>` chips.
 * - Uses hover-intent delay, warm transfer, auto-dismiss, and instant dismissal on interaction.
 */
export class TooltipManager {
  private el: HTMLElement;
  private textEl: HTMLElement;
  private keyEl: HTMLElement;
  private activeTarget: HTMLElement | null = null;
  private showTimer: number | null = null;
  private dismissTimer: number | null = null;
  private lastHideMs = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'aether-tooltip';
    this.el.className = 'aether-tooltip';
    this.el.setAttribute('role', 'tooltip');
    this.el.setAttribute('aria-hidden', 'true');

    this.textEl = document.createElement('span');
    this.textEl.className = 'aether-tip-text';

    this.keyEl = document.createElement('kbd');
    this.keyEl.className = 'aether-tip-key';
    this.keyEl.hidden = true;

    this.el.appendChild(this.textEl);
    this.el.appendChild(this.keyEl);
    document.body.appendChild(this.el);

    const finePointer =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);
    if (!finePointer) return;

    this.bindEvents();
  }

  private bindEvents(): void {
    document.addEventListener('pointerover', this.handlePointerOver, true);
    document.addEventListener('pointerout', this.handlePointerOut, true);
    document.addEventListener('focusin', this.handleFocusIn, true);
    document.addEventListener('focusout', this.handleFocusOut, true);

    const hideNow = () => this.hide(true);
    document.addEventListener('pointerdown', hideNow, true);
    document.addEventListener('click', hideNow, true);
    document.addEventListener('keydown', hideNow, true);
    document.addEventListener('wheel', hideNow, { capture: true, passive: true });
    document.addEventListener('scroll', hideNow, { capture: true, passive: true });
    window.addEventListener('resize', hideNow);
    window.addEventListener('blur', hideNow);
  }

  private promoteTitle(el: HTMLElement): string {
    const nativeTitle = el.getAttribute('title');
    if (nativeTitle !== null) {
      const trimmed = nativeTitle.trim();
      if (trimmed) {
        el.setAttribute('data-tip', trimmed);
      } else {
        el.removeAttribute('data-tip');
      }
      el.removeAttribute('title');
      return trimmed;
    }
    return (el.getAttribute('data-tip') ?? '').trim();
  }

  private findTarget(raw: EventTarget | null): HTMLElement | null {
    if (!(raw instanceof Element)) return null;
    const candidate = raw.closest('[data-tip], [title]') as HTMLElement | null;
    if (!candidate) return null;
    if (candidate === this.el || this.el.contains(candidate)) return null;
    const text = this.promoteTitle(candidate);
    return text ? candidate : null;
  }

  private handlePointerOver = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    const target = this.findTarget(e.target);
    if (!target) return;
    if (target === this.activeTarget && this.el.classList.contains('is-visible')) return;
    this.scheduleShow(target);
  };

  private handlePointerOut = (e: PointerEvent): void => {
    if (!this.activeTarget) return;
    const related = e.relatedTarget as Node | null;
    if (related && this.activeTarget.contains(related)) return;
    const next = this.findTarget(related);
    if (next === this.activeTarget) return;
    this.hide(false);
  };

  private handleFocusIn = (e: FocusEvent): void => {
    const target = this.findTarget(e.target);
    if (!target) return;
    let focusVisible = false;
    try {
      focusVisible = target.matches(':focus-visible');
    } catch {
      focusVisible = false;
    }
    if (!focusVisible) return;
    this.scheduleShow(target, WARM_DELAY_MS);
  };

  private handleFocusOut = (e: FocusEvent): void => {
    if (!this.activeTarget) return;
    const related = e.relatedTarget as Node | null;
    if (related && this.activeTarget.contains(related)) return;
    this.hide(false);
  };

  private clearTimers(): void {
    if (this.showTimer !== null) {
      window.clearTimeout(this.showTimer);
      this.showTimer = null;
    }
    if (this.dismissTimer !== null) {
      window.clearTimeout(this.dismissTimer);
      this.dismissTimer = null;
    }
  }

  private scheduleShow(target: HTMLElement, explicitDelay?: number): void {
    this.clearTimers();
    this.activeTarget = target;
    const isWarm = performance.now() - this.lastHideMs <= WARM_WINDOW_MS;
    const delay = explicitDelay ?? (isWarm ? WARM_DELAY_MS : COLD_DELAY_MS);

    this.showTimer = window.setTimeout(() => {
      this.showTimer = null;
      if (!this.activeTarget || !document.body.contains(this.activeTarget)) {
        this.hide(false);
        return;
      }
      this.show(this.activeTarget);
    }, delay);
  }

  private show(target: HTMLElement): void {
    const rawText = this.promoteTitle(target);
    if (!rawText) {
      this.hide(false);
      return;
    }

    const explicitKey = target.getAttribute('data-tip-key')?.trim() ?? '';
    let mainText = rawText;
    let keyText = explicitKey;

    if (!keyText) {
      const m = rawText.match(SHORTCUT_RE);
      if (m) {
        keyText = m[1].trim();
        mainText = rawText.slice(0, m.index).trim();
      }
    }

    this.textEl.textContent = mainText;
    if (keyText) {
      this.keyEl.textContent = keyText;
      this.keyEl.hidden = false;
    } else {
      this.keyEl.textContent = '';
      this.keyEl.hidden = true;
    }

    // Measure & place within viewport
    this.el.style.left = '0px';
    this.el.style.top = '0px';
    const rect = target.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      this.hide(false);
      return;
    }

    const tipW = this.el.offsetWidth || 120;
    const tipH = this.el.offsetHeight || 28;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const preferAbove = rect.top > vh * 0.55;
    let top = preferAbove ? rect.top - tipH - GAP_PX : rect.bottom + GAP_PX;
    if (preferAbove && top < EDGE_MARGIN_PX) {
      top = rect.bottom + GAP_PX;
    } else if (!preferAbove && top + tipH > vh - EDGE_MARGIN_PX) {
      top = rect.top - tipH - GAP_PX;
    }
    top = Math.max(EDGE_MARGIN_PX, Math.min(vh - tipH - EDGE_MARGIN_PX, top));

    let left = rect.left + rect.width * 0.5 - tipW * 0.5;
    left = Math.max(EDGE_MARGIN_PX, Math.min(vw - tipW - EDGE_MARGIN_PX, left));

    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
    this.el.setAttribute('aria-hidden', 'false');
    this.el.classList.add('is-visible');

    this.dismissTimer = window.setTimeout(() => {
      this.dismissTimer = null;
      this.hide(false);
    }, AUTO_DISMISS_MS);
  }

  private hide(instant: boolean): void {
    const wasVisible = this.el.classList.contains('is-visible');
    this.clearTimers();
    this.activeTarget = null;
    if (wasVisible) {
      this.lastHideMs = performance.now();
    }
    if (instant) {
      this.el.style.transitionDuration = '0ms';
      this.el.classList.remove('is-visible');
      this.el.setAttribute('aria-hidden', 'true');
      void this.el.offsetWidth;
      this.el.style.transitionDuration = '';
    } else {
      this.el.classList.remove('is-visible');
      this.el.setAttribute('aria-hidden', 'true');
    }
  }
}
