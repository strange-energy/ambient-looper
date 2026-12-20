/**
 * Procedural stereo algorithmic hall impulse response generator.
 * Produces a silky, non-metallic ambient tail with smooth bloom onset,
 * subtle early reflections, and high-frequency air absorption.
 */
export function generateAmbientReverbIR(
  ctx: AudioContext,
  duration = 4.4,
  decayRate = 2.6
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * duration);
  const buffer = ctx.createBuffer(2, length, sampleRate);

  const attackSamples = Math.floor(sampleRate * 0.028); // 28ms bloom onset

  // Deterministic PRNG for clean, repeatable stereo decorrelation
  let seedL = 1337421;
  let seedR = 9876543;
  const randL = () => {
    seedL = (seedL * 1664525 + 1013904223) >>> 0;
    return (seedL / 0xffffffff) * 2 - 1;
  };
  const randR = () => {
    seedR = (seedR * 1664525 + 1013904223) >>> 0;
    return (seedR / 0xffffffff) * 2 - 1;
  };

  // Early reflection tap times (in seconds) with gentle amplitudes
  const earlyTaps = [
    { time: 0.018, ampL: 0.32, ampR: 0.2 },
    { time: 0.029, ampL: 0.18, ampR: 0.29 },
    { time: 0.043, ampL: 0.24, ampR: 0.16 },
    { time: 0.061, ampL: 0.14, ampR: 0.21 },
  ];

  const channels = [buffer.getChannelData(0), buffer.getChannelData(1)];
  const rands = [randL, randR];

  for (let ch = 0; ch < 2; ch++) {
    const data = channels[ch];
    const rand = rands[ch];

    // Sum two uniform randoms for smoother, Gaussian-like noise density
    // and run a gentle rolling 1-pole lowpass whose cutoff tightens over time
    let lpState = 0;
    let maxPeak = 0.0001;

    for (let i = 0; i < length; i++) {
      const t = i / length;
      const bloom = i < attackSamples ? Math.sin((i / attackSamples) * (Math.PI * 0.5)) : 1;
      const env = bloom * Math.pow(1 - t, decayRate) * Math.exp(-t * 1.15);

      const white = (rand() + rand()) * 0.5;
      // Progressive high-frequency air damping as tail decays
      const lpCoeff = Math.max(0.14, 0.72 - t * 0.55);
      lpState = lpState + lpCoeff * (white - lpState);

      const sample = lpState * env;
      data[i] = sample;
      const abs = Math.abs(sample);
      if (abs > maxPeak) maxPeak = abs;
    }

    // Add soft diffused early reflections
    for (const tap of earlyTaps) {
      const idx = Math.floor(tap.time * sampleRate);
      if (idx > 0 && idx < length - 8) {
        const amp = ch === 0 ? tap.ampL : tap.ampR;
        data[idx] += amp * 0.35;
        data[idx + 2] += amp * 0.2;
      }
    }

    // RMS-normalized for predictable unity gain with convolver.normalize = false
    let sumSq = 0;
    for (let i = 0; i < length; i++) {
      sumSq += data[i] * data[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, length));
    const targetRms = 0.022;
    const peakLimit = 0.35;
    const rmsScale = rms > 0.00001 ? targetRms / rms : 1;
    const norm = Math.min(rmsScale, peakLimit / maxPeak);
    for (let i = 0; i < length; i++) {
      data[i] *= norm;
    }
  }

  return buffer;
}
