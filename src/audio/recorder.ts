export interface RecordedSession {
  blob: Blob;
  filename: string;
  durationSec: number;
  sampleRate: number;
  sizeBytes: number;
}

const registeredContexts = new WeakSet<AudioContext>();

const WORKLET_CODE = `
class AetherWavRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunkSize = 4096;
    this.left = new Float32Array(this.chunkSize);
    this.right = new Float32Array(this.chunkSize);
    this.offset = 0;
    this.active = true;
    this.port.onmessage = (e) => {
      if (e.data === 'stop') {
        this.flush();
        this.active = false;
      }
    };
  }
  flush() {
    if (this.offset > 0) {
      this.port.postMessage({
        left: this.left.slice(0, this.offset),
        right: this.right.slice(0, this.offset),
      });
      this.offset = 0;
    }
  }
  process(inputs) {
    if (!this.active) return false;
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const inL = input[0];
    const inR = input.length > 1 ? input[1] : inL;
    if (!inL) return true;
    for (let i = 0; i < inL.length; i++) {
      this.left[this.offset] = inL[i];
      this.right[this.offset] = inR[i];
      this.offset++;
      if (this.offset >= this.chunkSize) {
        this.port.postMessage({
          left: this.left.slice(),
          right: this.right.slice(),
        });
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('aether-wav-recorder', AetherWavRecorderProcessor);
`;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Encodes stereo Float32 chunk arrays into a standard 44-byte RIFF/WAVE
 * interleaved 16-bit signed PCM Blob.
 */
export function encodeStereoWav(
  leftChunks: Float32Array[],
  rightChunks: Float32Array[],
  totalFrames: number,
  sampleRate: number
): Blob {
  const numChannels = 2;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = totalFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let writeOffset = 44;
  for (let c = 0; c < leftChunks.length; c++) {
    const lArr = leftChunks[c];
    const rArr = rightChunks[c];
    const len = lArr.length;
    for (let i = 0; i < len; i++) {
      const l = Math.max(-1, Math.min(1, lArr[i]));
      const r = Math.max(-1, Math.min(1, rArr[i]));
      view.setInt16(writeOffset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
      writeOffset += 2;
      view.setInt16(writeOffset, r < 0 ? r * 0x8000 : r * 0x7fff, true);
      writeOffset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function buildFilename(sceneLabel?: string): string {
  const slug = (sceneLabel || 'session')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'session';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `aether-${slug}-${stamp}.wav`;
}

export class SessionRecorder {
  private tapNode: AudioNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private silentSink: GainNode | null = null;
  private leftChunks: Float32Array[] = [];
  private rightChunks: Float32Array[] = [];
  private totalFrames = 0;
  private recording = false;
  private startedAtMs = 0;
  private sampleRate = 48000;

  public async start(ctx: AudioContext, tapNode: AudioNode): Promise<void> {
    if (this.recording) return;
    this.tapNode = tapNode;
    this.sampleRate = ctx.sampleRate;
    this.leftChunks = [];
    this.rightChunks = [];
    this.totalFrames = 0;

    const silentSink = ctx.createGain();
    silentSink.gain.value = 0;
    silentSink.connect(ctx.destination);
    this.silentSink = silentSink;

    let usedWorklet = false;
    if (typeof ctx.audioWorklet !== 'undefined' && typeof AudioWorkletNode !== 'undefined') {
      try {
        if (!registeredContexts.has(ctx)) {
          const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
          const url = URL.createObjectURL(blob);
          try {
            await ctx.audioWorklet.addModule(url);
            registeredContexts.add(ctx);
          } finally {
            URL.revokeObjectURL(url);
          }
        }
        const node = new AudioWorkletNode(ctx, 'aether-wav-recorder', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 2,
          outputChannelCount: [2],
        });
        node.port.onmessage = (e: MessageEvent<{ left: Float32Array; right: Float32Array }>) => {
          const { left, right } = e.data;
          if (!left || left.length === 0) return;
          this.leftChunks.push(left);
          this.rightChunks.push(right);
          this.totalFrames += left.length;
        };
        tapNode.connect(node);
        node.connect(silentSink);
        this.workletNode = node;
        usedWorklet = true;
      } catch {
        usedWorklet = false;
      }
    }

    if (!usedWorklet) {
      const sp = ctx.createScriptProcessor(4096, 2, 2);
      sp.onaudioprocess = (ev) => {
        if (!this.recording) return;
        const inL = ev.inputBuffer.getChannelData(0);
        const inR = ev.inputBuffer.numberOfChannels > 1
          ? ev.inputBuffer.getChannelData(1)
          : inL;
        const copyL = new Float32Array(inL.length);
        const copyR = new Float32Array(inR.length);
        copyL.set(inL);
        copyR.set(inR);
        this.leftChunks.push(copyL);
        this.rightChunks.push(copyR);
        this.totalFrames += copyL.length;
      };
      tapNode.connect(sp);
      sp.connect(silentSink);
      this.scriptNode = sp;
    }

    this.recording = true;
    this.startedAtMs = performance.now();
  }

  public stop(sceneLabel?: string): RecordedSession | null {
    if (!this.recording) return null;
    this.recording = false;

    const elapsedSec = Math.max(0.01, (performance.now() - this.startedAtMs) / 1000);
    if (this.workletNode) {
      try {
        this.workletNode.port.postMessage('stop');
      } catch {
        // ignore
      }
    }

    this.disconnectNodes();

    // Ensure non-empty valid WAV even on very quick clicks
    if (this.totalFrames === 0) {
      const fallbackFrames = Math.max(128, Math.round(elapsedSec * this.sampleRate));
      const clamped = Math.min(fallbackFrames, this.sampleRate * 2);
      this.leftChunks.push(new Float32Array(clamped));
      this.rightChunks.push(new Float32Array(clamped));
      this.totalFrames = clamped;
    }

    const blob = encodeStereoWav(
      this.leftChunks,
      this.rightChunks,
      this.totalFrames,
      this.sampleRate
    );
    const durationSec = this.totalFrames / this.sampleRate;
    const result: RecordedSession = {
      blob,
      filename: buildFilename(sceneLabel),
      durationSec,
      sampleRate: this.sampleRate,
      sizeBytes: blob.size,
    };

    this.leftChunks = [];
    this.rightChunks = [];
    this.totalFrames = 0;
    return result;
  }

  public isRecording(): boolean {
    return this.recording;
  }

  public getElapsedSec(): number {
    if (!this.recording) return 0;
    return Math.max(0, (performance.now() - this.startedAtMs) / 1000);
  }

  private disconnectNodes(): void {
    try {
      if (this.tapNode && this.workletNode) {
        this.tapNode.disconnect(this.workletNode);
      }
      if (this.tapNode && this.scriptNode) {
        this.tapNode.disconnect(this.scriptNode);
      }
    } catch {
      // ignore
    }
    try {
      this.workletNode?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.scriptNode?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.silentSink?.disconnect();
    } catch {
      // ignore
    }
    this.workletNode = null;
    this.scriptNode = null;
    this.silentSink = null;
    this.tapNode = null;
  }

  public dispose(): void {
    this.recording = false;
    this.disconnectNodes();
    this.leftChunks = [];
    this.rightChunks = [];
    this.totalFrames = 0;
  }
}
