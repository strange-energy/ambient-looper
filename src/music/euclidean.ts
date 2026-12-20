/**
 * Bjorklund-equivalent Euclidean rhythm generator and pattern evolution helpers.
 */

export function generateEuclideanSteps(
  length: number,
  pulses: number,
  rotation = 0
): boolean[] {
  const len = Math.max(1, Math.floor(length));
  const p = Math.max(0, Math.min(len, Math.floor(pulses)));

  if (p === 0) return new Array<boolean>(len).fill(false);
  if (p === len) return new Array<boolean>(len).fill(true);

  const base = new Array<boolean>(len).fill(false);
  for (let i = 0; i < len; i++) {
    base[i] = (i * p) % len < p;
  }

  const rot = ((Math.round(rotation) % len) + len) % len;
  if (rot === 0) return base;

  const out = new Array<boolean>(len).fill(false);
  for (let i = 0; i < len; i++) {
    out[(i + rot) % len] = base[i];
  }
  return out;
}

export function rotateSteps(steps: boolean[], delta: number): boolean[] {
  const len = steps.length;
  if (len <= 1) return [...steps];
  const shift = ((Math.round(delta) % len) + len) % len;
  if (shift === 0) return [...steps];
  const out = new Array<boolean>(len).fill(false);
  for (let i = 0; i < len; i++) {
    out[(i + shift) % len] = Boolean(steps[i]);
  }
  return out;
}

export function countActivePulses(steps: boolean[]): number {
  let count = 0;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i]) count++;
  }
  return count;
}

export function evolvePattern(steps: boolean[]): boolean[] {
  const len = steps.length;
  if (len <= 1) return [true];

  const active = countActivePulses(steps);
  const differs = (candidate: boolean[]) => candidate.some((v, i) => v !== steps[i]);

  for (let attempt = 0; attempt < 8; attempt++) {
    let candidate: boolean[];
    if (active >= 1 && active < len && Math.random() < 0.5) {
      const dir = Math.random() < 0.5 ? 1 : -1;
      candidate = rotateSteps(steps, dir);
    } else {
      const maxPulses = Math.max(2, Math.min(len, Math.ceil(len * 0.65)));
      let nextPulses: number;
      if (active <= 1) {
        nextPulses = len >= 3 ? 2 : 1;
      } else if (active >= maxPulses) {
        nextPulses = Math.max(1, maxPulses - 1);
      } else {
        nextPulses = Math.max(1, Math.min(maxPulses, active + (Math.random() < 0.5 ? 1 : -1)));
      }
      const rot = len > 1 ? Math.floor(Math.random() * Math.min(4, len)) : 0;
      candidate = generateEuclideanSteps(len, nextPulses, rot);
    }
    if (differs(candidate)) return candidate;
  }

  // Guaranteed deterministic fallback so Mutate is never a no-op
  const rotated = rotateSteps(steps, 1);
  if (differs(rotated)) return rotated;

  const toggled = [...steps];
  const flipIdx = len >= 3 ? Math.floor(len / 2) : 1;
  toggled[flipIdx] = !toggled[flipIdx];
  return toggled;
}
