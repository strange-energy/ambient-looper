export interface LoadedSample {
  id: string;
  name: string;
  duration: number;
  buffer: AudioBuffer;
}

const sampleStore = new Map<string, LoadedSample>();

const SUPPORTED_EXTENSIONS = /\.(wav|mp3|ogg|flac|m4a|aac|webm)$/i;

export function getSample(sampleId: string): LoadedSample | undefined {
  return sampleStore.get(sampleId);
}

export function hasSample(sampleId: string): boolean {
  return sampleStore.has(sampleId);
}

export function listLoadedSamples(): LoadedSample[] {
  return Array.from(sampleStore.values());
}

export async function loadSampleFile(ctx: AudioContext, file: File): Promise<LoadedSample> {
  if (!SUPPORTED_EXTENSIONS.test(file.name) && !file.type.startsWith('audio/')) {
    throw new Error(`Unsupported file "${file.name}". Drop a .wav, .mp3, .ogg, .flac, or .m4a file.`);
  }

  const arrayBuffer = await file.arrayBuffer();
  let audioBuffer: AudioBuffer;
  try {
    audioBuffer = await ctx.decodeAudioData(arrayBuffer);
  } catch {
    throw new Error(`Could not decode audio in "${file.name}". Please try a valid WAV or MP3 file.`);
  }

  const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 32) || 'Custom Sample';
  const id = `smp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const loaded: LoadedSample = {
    id,
    name: cleanName,
    duration: audioBuffer.duration,
    buffer: audioBuffer,
  };
  sampleStore.set(id, loaded);
  return loaded;
}
