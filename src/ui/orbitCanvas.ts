import { ORGANIC_CATALOG } from '../audio/organic';
import type { OrganicState, Sequence } from '../types';

export interface OrreryCallbacks {
  onToggleBeat: (sequenceId: string, beatIndex: number) => void;
  onSelectSequence: (sequenceId: string) => void;
  onToggleGlobalPlay: () => void;
}

interface Ripple {
  radius: number;
  maxRadius: number;
  color: string;
  bornAt: number;
  durationMs: number;
  dashed?: boolean;
}

interface ConstellationEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  bornAt: number;
  durationMs: number;
}

interface StardustParticle {
  angle: number;
  distFrac: number;
  speed: number;
  size: number;
  baseAlpha: number;
  twinklePhase: number;
  tint: string;
}

type HoverTarget =
  | { kind: 'core' }
  | { kind: 'beat'; seqId: string; beatIdx: number }
  | { kind: 'ring'; seqId: string }
  | null;

/**
 * Interactive Celestial Orrery & Acoustic Resonance Oscilloscope.
 * Renders concentric orbital rings, live waveform Star Core, harmonic chord lines,
 * 30° phosphor comet trails, and supports clicking beat nodes, rings, or the core directly.
 */
export class OrbitCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: OrreryCallbacks;
  private ripples: Ripple[] = [];
  private chordEdges: ConstellationEdge[] = [];
  private sequences: Sequence[] = [];
  private organic: OrganicState | null = null;
  private selectedSequenceId: string | null = null;
  private hoverTarget: HoverTarget = null;
  private isZenMode = false;
  private stardust: StardustParticle[] = [];
  private lastRenderMs = performance.now();
  private prefersReducedMotion = false;
  private width = 360;
  private height = 360;

  constructor(canvas: HTMLCanvasElement, callbacks: OrreryCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('2D canvas context not available');
    }
    this.ctx = context;
    this.prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.initStardust();
    this.resize();
    this.bindPointerEvents();
  }

  private initStardust(): void {
    const tints = ['#f6f2ea', '#e8cfa0', '#9ad5d8', '#c8c0e4'];
    this.stardust = [];
    for (let i = 0; i < 42; i++) {
      this.stardust.push({
        angle: (i / 42) * Math.PI * 2 + (Math.random() - 0.5) * 0.25,
        distFrac: 0.16 + Math.random() * 0.34,
        speed: (0.008 + Math.random() * 0.018) * (i % 2 === 0 ? 1 : -1),
        size: 0.65 + Math.random() * 1.45,
        baseAlpha: 0.16 + Math.random() * 0.38,
        twinklePhase: Math.random() * Math.PI * 2,
        tint: tints[i % tints.length],
      });
    }
  }

  public setZenMode(enabled: boolean): void {
    this.isZenMode = enabled;
    this.resize();
  }

  public resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(280, rect.width || 420);
    const height = Math.max(280, rect.height || 420);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public updateSequences(sequences: Sequence[]): void {
    this.sequences = sequences;
  }

  public updateOrganic(organic: OrganicState): void {
    this.organic = organic;
  }

  public setSelectedSequence(id: string | null): void {
    this.selectedSequenceId = id;
  }

  public triggerRipple(sequenceId: string): void {
    const idx = this.sequences.findIndex((s) => s.id === sequenceId);
    if (idx === -1) return;
    const seq = this.sequences[idx];
    const minDim = Math.min(this.width, this.height);
    const ringRadius = this.getRingRadius(idx, this.sequences.length, minDim);

    this.ripples.push({
      radius: ringRadius,
      maxRadius: ringRadius + 24,
      color: seq.color,
      bornAt: performance.now(),
      durationMs: 1350,
    });
  }

  public triggerGhostRipple(sequenceId: string): void {
    const idx = this.sequences.findIndex((s) => s.id === sequenceId);
    if (idx === -1) return;
    const seq = this.sequences[idx];
    const minDim = Math.min(this.width, this.height);
    const ringRadius = this.getRingRadius(idx, this.sequences.length, minDim);

    this.ripples.push({
      radius: ringRadius,
      maxRadius: ringRadius + 15,
      color: seq.color,
      bornAt: performance.now(),
      durationMs: 800,
      dashed: true,
    });
  }

  public triggerHarmonicChord(nodes: Array<{ seqId: string; stepIndex: number }>): void {
    if (nodes.length < 2) return;
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const minDim = Math.min(this.width, this.height);
    const total = this.sequences.length;
    const now = performance.now();

    const coords: Array<{ x: number; y: number; color: string }> = [];
    for (const item of nodes) {
      const seqIdx = this.sequences.findIndex((s) => s.id === item.seqId);
      if (seqIdx === -1) continue;
      const seq = this.sequences[seqIdx];
      const radius = this.getRingRadius(seqIdx, total, minDim);
      const angle = -Math.PI * 0.5 + (item.stepIndex / seq.length) * Math.PI * 2;
      coords.push({
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        color: seq.color,
      });
    }

    for (let i = 0; i < coords.length; i++) {
      const a = coords[i];
      const b = coords[(i + 1) % coords.length];
      if (i === coords.length - 1 && coords.length === 2) continue;
      this.chordEdges.push({
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        color: a.color,
        bornAt: now,
        durationMs: 950,
      });
    }
  }

  private getRingRadius(index: number, total: number, minDim: number): number {
    const maxR = minDim * 0.356;
    const minR = Math.max(36, minDim * 0.138);
    if (total <= 1) return (minR + maxR) * 0.52;
    const step = (maxR - minR) / Math.max(1, total - 1);
    return minR + index * step;
  }

  private bindPointerEvents(): void {
    this.canvas.addEventListener('pointermove', (e) => {
      const target = this.hitTest(e.clientX, e.clientY);
      this.hoverTarget = target;
      this.canvas.style.cursor = target ? 'pointer' : 'default';
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.hoverTarget = null;
      this.canvas.style.cursor = 'default';
    });

    this.canvas.addEventListener('click', (e) => {
      const target = this.hitTest(e.clientX, e.clientY);
      if (!target) return;
      if (target.kind === 'core') {
        this.callbacks.onToggleGlobalPlay();
      } else if (target.kind === 'beat') {
        this.callbacks.onSelectSequence(target.seqId);
        this.callbacks.onToggleBeat(target.seqId, target.beatIdx);
      } else if (target.kind === 'ring') {
        this.callbacks.onSelectSequence(target.seqId);
      }
    });
  }

  private hitTest(clientX: number, clientY: number): HoverTarget {
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const cx = rect.width * 0.5;
    const cy = rect.height * 0.5;
    const minDim = Math.min(rect.width, rect.height);

    // 1. Center Star Core hit test
    const coreDist = Math.hypot(px - cx, py - cy);
    if (coreDist <= Math.max(22, minDim * 0.085)) {
      return { kind: 'core' };
    }

    // 2. Beat crystal hit test (closest within 13px)
    let bestBeat: { seqId: string; beatIdx: number; dist: number } | null = null;
    const total = this.sequences.length;

    this.sequences.forEach((seq, seqIdx) => {
      const radius = this.getRingRadius(seqIdx, total, minDim);
      for (let i = 0; i < seq.length; i++) {
        const angle = -Math.PI * 0.5 + (i / seq.length) * Math.PI * 2;
        const bx = cx + Math.cos(angle) * radius;
        const by = cy + Math.sin(angle) * radius;
        const d = Math.hypot(px - bx, py - by);
        if (d <= 13 && (!bestBeat || d < bestBeat.dist)) {
          bestBeat = { seqId: seq.id, beatIdx: i, dist: d };
        }
      }
    });

    if (bestBeat) {
      const hit = bestBeat as { seqId: string; beatIdx: number; dist: number };
      return { kind: 'beat', seqId: hit.seqId, beatIdx: hit.beatIdx };
    }

    // 3. Orbital ring selection hit test
    let bestRing: { seqId: string; dist: number } | null = null;
    this.sequences.forEach((seq, seqIdx) => {
      const radius = this.getRingRadius(seqIdx, total, minDim);
      const d = Math.abs(coreDist - radius);
      if (d <= 11 && (!bestRing || d < bestRing.dist)) {
        bestRing = { seqId: seq.id, dist: d };
      }
    });

    if (bestRing) {
      return { kind: 'ring', seqId: (bestRing as { seqId: string }).seqId };
    }

    return null;
  }

  public render(
    sequenceSteps: Map<string, number>,
    beatProgress: number,
    audioEnergy: number,
    waveform: Uint8Array | null = null
  ): void {
    const width = this.width;
    const height = this.height;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minDim = Math.min(width, height);
    const ctx = this.ctx;

    ctx.clearRect(0, 0, width, height);

    const frameNow = performance.now();
    const dtSec = Math.min(0.1, Math.max(0, (frameNow - this.lastRenderMs) / 1000));
    this.lastRenderMs = frameNow;

    // 0. Subtle drifting stardust particles in Zen / Sanctuary Mode
    if (this.isZenMode) {
      for (const p of this.stardust) {
        if (!this.prefersReducedMotion) {
          p.angle += p.speed * dtSec * (1 + audioEnergy * 2.2);
          p.twinklePhase += dtSec * (0.9 + audioEnergy * 1.6);
        }
        const r = minDim * p.distFrac;
        const px = cx + Math.cos(p.angle) * r;
        const py = cy + Math.sin(p.angle) * r;
        const twinkle = this.prefersReducedMotion ? 1 : 0.65 + 0.35 * Math.sin(p.twinklePhase);
        const alpha = Math.min(0.85, p.baseAlpha * twinkle + audioEnergy * 0.22);
        ctx.fillStyle = this.hexToRgba(p.tint, alpha);
        ctx.beginPath();
        ctx.arc(px, py, p.size * (1 + audioEnergy * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 1. Subtle celestial phosphor wash
    const haloRadius = minDim * (0.36 + audioEnergy * 0.16);
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, haloRadius);
    grad.addColorStop(0, `rgba(232, 207, 160, ${0.065 + audioEnergy * 0.09})`);
    grad.addColorStop(0.45, `rgba(154, 213, 216, ${0.025 + audioEnergy * 0.04})`);
    grad.addColorStop(1, 'rgba(7, 8, 13, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    // 2. Polar observatory crosshairs & diagonal astrolabe rays
    const calRadius = minDim * 0.402;
    ctx.strokeStyle = 'rgba(232, 224, 210, 0.045)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(cx - calRadius, cy);
    ctx.lineTo(cx + calRadius, cy);
    ctx.moveTo(cx, cy - calRadius);
    ctx.lineTo(cx, cy + calRadius);
    const diag = calRadius * 0.7071;
    ctx.moveTo(cx - diag, cy - diag);
    ctx.lineTo(cx + diag, cy + diag);
    ctx.moveTo(cx - diag, cy + diag);
    ctx.lineTo(cx + diag, cy - diag);
    ctx.stroke();

    // 3. Outer calibrated astrolabe frame (72 micro-ticks + curved Starfleet brackets + degree readouts)
    ctx.strokeStyle = 'rgba(232, 224, 210, 0.10)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(cx, cy, calRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Delicate outer arc brackets
    const bracketR = calRadius + 9;
    ctx.strokeStyle = 'rgba(232, 207, 160, 0.18)';
    ctx.lineWidth = 0.85;
    for (let q = 0; q < 4; q++) {
      const centerAngle = -Math.PI * 0.5 + q * (Math.PI * 0.5);
      ctx.beginPath();
      ctx.arc(cx, cy, bracketR, centerAngle - 0.24, centerAngle + 0.24);
      ctx.stroke();
    }

    for (let t = 0; t < 72; t++) {
      const ang = -Math.PI * 0.5 + (t / 72) * Math.PI * 2;
      const isMajor = t % 18 === 0;
      const isMid = t % 6 === 0;
      const inner = calRadius - (isMajor ? 7 : isMid ? 4 : 2);
      const outer = calRadius + (isMajor ? 3 : 0);
      ctx.strokeStyle = isMajor
        ? 'rgba(232, 207, 160, 0.34)'
        : isMid
          ? 'rgba(232, 224, 210, 0.15)'
          : 'rgba(232, 224, 210, 0.07)';
      ctx.lineWidth = isMajor ? 1.0 : 0.65;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * inner, cy + Math.sin(ang) * inner);
      ctx.lineTo(cx + Math.cos(ang) * outer, cy + Math.sin(ang) * outer);
      ctx.stroke();
    }

    // Cardinal degree telemetry
    ctx.fillStyle = 'rgba(232, 224, 210, 0.34)';
    ctx.font = '300 9px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelR = calRadius + 16;
    ctx.fillText('000°', cx, cy - labelR);
    ctx.fillText('090°', cx + labelR + 2, cy);
    ctx.fillText('180°', cx, cy + labelR);
    ctx.fillText('270°', cx - labelR - 2, cy);

    // 3b. Subtle living Biosphere outer halo arcs (6 equal 60° organic sectors)
    if (this.organic && this.organic.enabled) {
      const bioRadius = minDim * 0.383;
      const sectorSpan = (Math.PI * 2) / ORGANIC_CATALOG.length;
      ctx.lineCap = 'round';
      for (let idx = 0; idx < ORGANIC_CATALOG.length; idx++) {
        const meta = ORGANIC_CATALOG[idx];
        const lvl = this.organic.levels[meta.id] ?? 0;
        if (lvl <= 0.005) continue;
        const eff = Math.min(1, lvl * (0.35 + 0.65 * this.organic.master));
        const breath = this.prefersReducedMotion
          ? 1
          : 0.8 + 0.2 * Math.sin((frameNow / 1000) * meta.breathHz * Math.PI * 2 * 4 + idx);
        const centerAngle = -Math.PI * 0.5 + idx * sectorSpan + sectorSpan * 0.5;
        const halfArc = sectorSpan * 0.38 * (0.28 + 0.72 * lvl);

        // Soft outer bioluminescent glow arc
        ctx.strokeStyle = this.hexToRgba(meta.color, (0.08 + eff * 0.14) * breath);
        ctx.lineWidth = 4.5 + eff * 3.5;
        ctx.beginPath();
        ctx.arc(cx, cy, bioRadius, centerAngle - halfArc, centerAngle + halfArc);
        ctx.stroke();

        // Crisp inner luminous arc
        ctx.strokeStyle = this.hexToRgba(meta.color, (0.32 + eff * 0.52) * breath);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, bioRadius, centerAngle - halfArc, centerAngle + halfArc);
        ctx.stroke();

        // Spore dot at arc midpoint
        const sx = cx + Math.cos(centerAngle) * bioRadius;
        const sy = cy + Math.sin(centerAngle) * bioRadius;
        ctx.fillStyle = this.hexToRgba(meta.color, (0.55 + eff * 0.4) * breath);
        ctx.beginPath();
        ctx.arc(sx, sy, 1.8 + eff * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.lineCap = 'butt';
    }

    // 4. Harmonic Constellation Chord Lines (connecting simultaneously triggered beat nodes)
    const now = performance.now();
    this.chordEdges = this.chordEdges.filter((e) => now - e.bornAt < e.durationMs);
    for (const edge of this.chordEdges) {
      const p = (now - edge.bornAt) / edge.durationMs;
      const alpha = Math.pow(1 - p, 1.6) * 0.38;
      ctx.strokeStyle = this.hexToRgba(edge.color, alpha);
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(edge.x1, edge.y1);
      ctx.lineTo(edge.x2, edge.y2);
      ctx.stroke();
    }

    // 5. Razor-thin expanding trigger ripples
    this.ripples = this.ripples.filter((r) => now - r.bornAt < r.durationMs);
    for (const ripple of this.ripples) {
      const p = (now - ripple.bornAt) / ripple.durationMs;
      const eased = 1 - Math.pow(1 - p, 3);
      const r = ripple.radius + (ripple.maxRadius - ripple.radius) * eased;
      const alpha = (1 - p) * (ripple.dashed ? 0.24 : 0.42);
      ctx.strokeStyle = this.hexToRgba(ripple.color, alpha);
      ctx.lineWidth = ripple.dashed ? 0.85 : 1.05 * (1 - p * 0.45);
      if (ripple.dashed) {
        ctx.setLineDash([3, 5]);
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      if (ripple.dashed) {
        ctx.setLineDash([]);
      }
    }

    // 6. Concentric Sequence Rings & Beat Crystals
    const total = this.sequences.length;
    const anySolo = this.sequences.some((s) => s.isPlaying && s.solo);
    const anyPlaying = this.sequences.some((s) => s.isPlaying);

    this.sequences.forEach((seq, seqIdx) => {
      const radius = this.getRingRadius(seqIdx, total, minDim);
      const isSelected = seq.id === this.selectedSequenceId;
      const isSeqPlaying = seq.isPlaying && sequenceSteps.has(seq.id);
      const isAudible = anySolo ? seq.solo && !seq.muted : !seq.muted;
      const isRingHovered =
        this.hoverTarget?.kind === 'ring' && this.hoverTarget.seqId === seq.id;

      // Subtle selected/hovered ring outer aura
      if (isSelected || isRingHovered) {
        ctx.strokeStyle = this.hexToRgba(seq.color, isSelected ? 0.14 : 0.09);
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      const ringAlpha = isSelected
        ? isAudible
          ? 0.42
          : 0.18
        : isSeqPlaying
          ? isAudible
            ? 0.28
            : 0.09
          : isAudible
            ? 0.14
            : 0.06;

      ctx.strokeStyle = this.hexToRgba(seq.color, ringAlpha);
      ctx.lineWidth = isSelected ? 1.25 : isSeqPlaying ? 1.05 : 0.8;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      const count = seq.length;
      const currentStep = isSeqPlaying ? sequenceSteps.get(seq.id)! : -1;

      // 30-degree phosphor persistence comet trail behind playhead
      if (isSeqPlaying && isAudible) {
        const continuousBeat = currentStep + beatProgress;
        const headAngle = -Math.PI * 0.5 + (continuousBeat / count) * Math.PI * 2;
        const trailSpan = (30 * Math.PI) / 180;
        const segments = 7;
        for (let s = 0; s < segments; s++) {
          const frac0 = s / segments;
          const frac1 = (s + 1) / segments;
          const a0 = headAngle - trailSpan * (1 - frac0);
          const a1 = headAngle - trailSpan * (1 - frac1);
          const segAlpha = 0.05 + frac1 * 0.42;
          ctx.strokeStyle = this.hexToRgba(seq.color, segAlpha);
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, a0, a1);
          ctx.stroke();
        }
      }

      // Beat crystal nodes
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI * 0.5 + (i / count) * Math.PI * 2;
        const x = cx + Math.cos(angle) * radius;
        const y = cy + Math.sin(angle) * radius;
        const isActive = seq.steps[i];
        const isCurrent = isSeqPlaying && i === currentStep;
        const isBeatHovered =
          this.hoverTarget?.kind === 'beat' &&
          this.hoverTarget.seqId === seq.id &&
          this.hoverTarget.beatIdx === i;

        if (isBeatHovered) {
          ctx.strokeStyle = this.hexToRgba(seq.color, 0.65);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(x, y, 8.5, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (isActive) {
          const dotRadius = isCurrent ? 4.8 : i === 0 ? 3.5 : 2.9;
          if (isCurrent) {
            ctx.fillStyle = this.hexToRgba(seq.color, 0.32);
            ctx.beginPath();
            ctx.arc(x, y, 10, 0, Math.PI * 2);
            ctx.fill();
          }

          if (i === 0) {
            ctx.strokeStyle = this.hexToRgba(seq.color, isCurrent ? 0.72 : 0.36);
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.arc(x, y, 6.8, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.fillStyle =
            isAudible && (isSeqPlaying || !anyPlaying || isSelected)
              ? seq.color
              : this.hexToRgba(seq.color, isAudible ? 0.55 : 0.28);
          ctx.beginPath();
          ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = isCurrent
            ? 'rgba(242, 237, 228, 0.62)'
            : isBeatHovered
              ? 'rgba(242, 237, 228, 0.45)'
              : isSelected
                ? 'rgba(232, 224, 210, 0.24)'
                : 'rgba(232, 224, 210, 0.14)';
          ctx.beginPath();
          ctx.arc(x, y, isCurrent ? 2.4 : isBeatHovered ? 2.5 : 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Luminous warm-white playhead bead
      if (isSeqPlaying && isAudible) {
        const continuousBeat = currentStep + beatProgress;
        const headAngle = -Math.PI * 0.5 + (continuousBeat / count) * Math.PI * 2;
        const hx = cx + Math.cos(headAngle) * radius;
        const hy = cy + Math.sin(headAngle) * radius;

        ctx.fillStyle = '#faf6ee';
        ctx.beginPath();
        ctx.arc(hx, hy, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // 7. Central Acoustic Waveform Star Core (clickable Play All / Stop toggle)
    const waveRadius = Math.max(18, minDim * 0.068);
    const coreHovered = this.hoverTarget?.kind === 'core';
    const anyBioLive = Boolean(
      this.organic?.enabled &&
        ORGANIC_CATALOG.some((m) => (this.organic!.levels[m.id] ?? 0) > 0.005)
    );
    const isCoreActive = anyPlaying || anyBioLive;

    if (waveform && waveform.length > 0 && (isCoreActive || audioEnergy > 0.015)) {
      const points = 64;
      const step = Math.floor(waveform.length / points);
      ctx.strokeStyle = 'rgba(154, 213, 216, 0.55)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const sampleIdx = (i % points) * step;
        const amp = ((waveform[sampleIdx] - 128) / 128) * 14;
        const ang = -Math.PI * 0.5 + (i / points) * Math.PI * 2;
        const r = waveRadius + amp;
        const wx = cx + Math.cos(ang) * r;
        const wy = cy + Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // Core reticle rings
    ctx.strokeStyle = coreHovered
      ? 'rgba(232, 207, 160, 0.8)'
      : isCoreActive
        ? 'rgba(232, 207, 160, 0.52)'
        : 'rgba(232, 224, 210, 0.26)';
    ctx.lineWidth = coreHovered ? 1.2 : 0.9;
    ctx.beginPath();
    ctx.arc(cx, cy, waveRadius * 0.68, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = isCoreActive ? 'rgba(232, 207, 160, 0.14)' : 'rgba(242, 237, 228, 0.03)';
    ctx.fill();

    // Subtle play triangle or stop square inside Star Core
    ctx.fillStyle = coreHovered
      ? '#faf6ee'
      : isCoreActive
        ? 'rgba(232, 207, 160, 0.88)'
        : 'rgba(232, 224, 210, 0.45)';
    if (isCoreActive) {
      ctx.fillRect(cx - 3.2, cy - 3.2, 6.4, 6.4);
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 2.6, cy - 4.2);
      ctx.lineTo(cx + 4.4, cy);
      ctx.lineTo(cx - 2.6, cy + 4.2);
      ctx.closePath();
      ctx.fill();
    }
  }

  private hexToRgba(hex: string, alpha: number): string {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return `rgba(232, 207, 160, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
}
