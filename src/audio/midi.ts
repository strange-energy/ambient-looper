export type MidiStatus = 'idle' | 'connected' | 'unsupported' | 'denied';

export interface MidiInputInfo {
  id: string;
  name: string;
}

export interface MidiActivity {
  kind: 'cc' | 'note';
  channel: number;
  data1: number;
  data2: number;
  deviceName: string;
  timestamp: number;
}

export interface MidiCallbacks {
  onCC: (cc: number, norm01: number, midiChannel: number, deviceName: string) => void;
  onNoteOn: (midiNote: number, velocity01: number, midiChannel: number, deviceName: string) => void;
  onStateChange: () => void;
}

// Local minimal Web MIDI interfaces to keep tsconfig independent of optional DOM lib versions
interface WebMidiMessageEvent {
  data: Uint8Array | null;
}

interface WebMidiInput {
  id: string;
  name?: string | null;
  state?: string;
  onmidimessage: ((event: WebMidiMessageEvent) => void) | null;
}

interface WebMidiAccess {
  inputs: {
    values(): IterableIterator<WebMidiInput>;
  };
  onstatechange: (() => void) | null;
}

interface NavigatorWithMidi {
  requestMIDIAccess?: (options?: { sysex?: boolean }) => Promise<WebMidiAccess>;
}

export class MidiManager {
  private callbacks: MidiCallbacks;
  private access: WebMidiAccess | null = null;
  private status: MidiStatus = 'idle';
  private selectedInputId: string | 'all' = 'all';
  private boundInputs = new Map<string, WebMidiInput>();
  private lastActivity: MidiActivity | null = null;

  constructor(callbacks: MidiCallbacks) {
    this.callbacks = callbacks;
    if (typeof navigator === 'undefined' || !('requestMIDIAccess' in navigator)) {
      this.status = 'unsupported';
    }
  }

  public getStatus(): MidiStatus {
    return this.status;
  }

  public getInputs(): MidiInputInfo[] {
    const out: MidiInputInfo[] = [];
    for (const input of this.boundInputs.values()) {
      out.push({
        id: input.id,
        name: input.name || `MIDI Input ${input.id}`,
      });
    }
    return out;
  }

  public getSelectedInputId(): string | 'all' {
    return this.selectedInputId;
  }

  public setSelectedInputId(id: string | 'all'): void {
    this.selectedInputId = id;
    this.callbacks.onStateChange();
  }

  public getLastActivity(): MidiActivity | null {
    return this.lastActivity;
  }

  public async connect(): Promise<MidiStatus> {
    const nav = navigator as unknown as NavigatorWithMidi;
    if (!nav || typeof nav.requestMIDIAccess !== 'function') {
      this.status = 'unsupported';
      this.callbacks.onStateChange();
      return this.status;
    }

    try {
      const access = await nav.requestMIDIAccess({ sysex: false });
      this.access = access;
      this.status = 'connected';
      this.refreshInputs();
      access.onstatechange = () => {
        this.refreshInputs();
        this.callbacks.onStateChange();
      };
      this.callbacks.onStateChange();
      return this.status;
    } catch {
      this.status = 'denied';
      this.callbacks.onStateChange();
      return this.status;
    }
  }

  private refreshInputs(): void {
    for (const prev of this.boundInputs.values()) {
      prev.onmidimessage = null;
    }
    this.boundInputs.clear();

    if (!this.access) return;
    for (const input of this.access.inputs.values()) {
      if (input.state === 'disconnected') continue;
      this.boundInputs.set(input.id, input);
      input.onmidimessage = (ev: WebMidiMessageEvent) => {
        if (!ev.data) return;
        if (this.selectedInputId !== 'all' && this.selectedInputId !== input.id) {
          return;
        }
        this.parseMessage(ev.data, input.name || 'MIDI Device');
      };
    }

    if (this.selectedInputId !== 'all' && !this.boundInputs.has(this.selectedInputId)) {
      this.selectedInputId = 'all';
    }
  }

  /**
   * Injects a raw MIDI message directly into the parser (used for testing & virtual controllers).
   */
  public injectMessage(data: Uint8Array, deviceName = 'Virtual MIDI'): void {
    this.parseMessage(data, deviceName);
  }

  private parseMessage(data: Uint8Array, deviceName: string): void {
    if (data.length < 3) return;
    const status = data[0];
    const type = status & 0xf0;
    const channel = (status & 0x0f) + 1;
    const data1 = data[1] & 0x7f;
    const data2 = data[2] & 0x7f;

    if (type === 0xb0) {
      // Control Change
      this.lastActivity = {
        kind: 'cc',
        channel,
        data1,
        data2,
        deviceName,
        timestamp: Date.now(),
      };
      this.callbacks.onCC(data1, data2 / 127, channel, deviceName);
      return;
    }

    if (type === 0x90 && data2 > 0) {
      // Note On
      this.lastActivity = {
        kind: 'note',
        channel,
        data1,
        data2,
        deviceName,
        timestamp: Date.now(),
      };
      this.callbacks.onNoteOn(data1, data2 / 127, channel, deviceName);
    }
  }

  public destroy(): void {
    if (this.access) {
      this.access.onstatechange = null;
    }
    for (const input of this.boundInputs.values()) {
      input.onmidimessage = null;
    }
    this.boundInputs.clear();
    this.access = null;
  }
}
