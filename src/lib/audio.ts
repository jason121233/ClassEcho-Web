/** 浏览器端音频工具：PCM 采集、重采样、WAV 编码、录音。 */

export const TARGET_RATE = 16000;

/** 流式线性重采样：输入任意采样率，输出 16 kHz，跨块保持相位连续。 */
export class StreamingResampler {
  private readonly ratio: number;
  private last = 0;
  private pos = 1;
  private hasLast = false;

  constructor(private readonly inRate: number) {
    this.ratio = inRate / TARGET_RATE;
  }

  push(input: Float32Array): Float32Array {
    if (this.inRate === TARGET_RATE) return input;
    if (input.length === 0) return input;
    const out: number[] = [];
    if (!this.hasLast) {
      this.last = input[0];
      this.hasLast = true;
    }
    let pos = this.pos;
    // pos 是「输出采样点在输入序列中的位置」，跨块保留小数部分
    while (pos < input.length) {
      const i = Math.floor(pos);
      const frac = pos - i;
      const a = i === 0 ? this.last : input[i - 1];
      const b = input[i] ?? input[input.length - 1];
      out.push(a + (b - a) * frac);
      pos += this.ratio;
    }
    this.pos = pos - input.length;
    this.last = input[input.length - 1];
    return Float32Array.from(out);
  }
}

/** 16-bit PCM 单声道 WAV。 */
export function encodeWav(pcm: Float32Array, sampleRate = TARGET_RATE): Uint8Array {
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.length * 2, true);
  let offset = 44;
  for (let i = 0; i < pcm.length; i += 1) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Uint8Array(buffer);
}

/**
 * 基于能量的流式 VAD + 断句。
 *
 * 教室是远场单麦克风，不可能像耳机那样干净，所以策略是：
 * - 自适应噪声底：跟着环境噪声走，不写死阈值；
 * - 起始要连续 60ms 人声，避免咳嗽/翻书触发；
 * - 静音 700ms 才收句，老师换气、看 PPT 的短停顿不会被切断；
 * - 单句最长 12 秒，超长时带 300ms 重叠硬切，避免一直不返回字幕；
 * - 保留 500ms 预卷，句首不丢字。
 */
export class VoiceSegmenter {
  private frameSize = 320; // 20ms @16k
  private pending: number[] = [];
  private segment: number[] = [];
  private preRoll: number[][] = [];
  private preRollFrames = 25;
  private speechRun = 0;
  private silenceRun = 0;
  private speaking = false;
  private noise = 0.004;
  private totalSamples = 0;
  private segStartSample = 0;
  private level = 0;

  constructor(
    private readonly onSegment: (pcm: Float32Array, startMs: number, endMs: number) => void,
    private readonly onLevel?: (level: number) => void,
  ) {}

  get isSpeaking(): boolean {
    return this.speaking;
  }

  push(chunk: Float32Array): void {
    for (let i = 0; i < chunk.length; i += 1) this.pending.push(chunk[i]);
    while (this.pending.length >= this.frameSize) {
      const frame = this.pending.slice(0, this.frameSize);
      this.pending = this.pending.slice(this.frameSize);
      this.processFrame(frame);
    }
  }

  /** 暂停 / 结束时把残留音频收成一句。 */
  flush(): void {
    if (this.speaking && this.segment.length > TARGET_RATE * 0.4) {
      this.emit();
    }
    this.reset();
  }

  private reset(): void {
    this.segment = [];
    this.preRoll = [];
    this.speechRun = 0;
    this.silenceRun = 0;
    this.speaking = false;
    this.level = 0;
    this.onLevel?.(0);
  }

  private processFrame(frame: number[]): void {
    this.totalSamples += frame.length;
    let sum = 0;
    for (let i = 0; i < frame.length; i += 1) sum += frame[i] * frame[i];
    const rms = Math.sqrt(sum / frame.length);
    this.level = this.level * 0.7 + Math.min(1, rms * 12) * 0.3;
    this.onLevel?.(this.level);

    const threshold = Math.min(0.055, Math.max(0.006, this.noise * 2.8 + 0.0035));
    const isSpeech = rms > threshold;

    if (!isSpeech && !this.speaking) {
      this.noise = this.noise * 0.97 + rms * 0.03;
      this.noise = Math.max(0.0015, Math.min(0.03, this.noise));
    }

    if (!this.speaking) {
      this.preRoll.push(frame);
      if (this.preRoll.length > this.preRollFrames) this.preRoll.shift();
      if (isSpeech) {
        this.speechRun += 1;
        if (this.speechRun >= 3) {
          this.speaking = true;
          this.silenceRun = 0;
          this.segment = this.preRoll.flat();
          this.segStartSample = this.totalSamples - this.segment.length;
          this.preRoll = [];
          this.speechRun = 0;
        }
      } else {
        this.speechRun = 0;
      }
      return;
    }

    this.segment.push(...frame);
    if (isSpeech) {
      this.silenceRun = 0;
    } else {
      this.silenceRun += 1;
    }

    const segmentMs = (this.segment.length / TARGET_RATE) * 1000;
    const silenceMs = ((this.silenceRun * this.frameSize) / TARGET_RATE) * 1000;

    if (silenceMs >= 700 && segmentMs >= 500) {
      this.emit();
      return;
    }
    if (segmentMs >= 12_000) {
      // 硬切时保留 300ms 尾巴进下一句，避免切在字中间丢音节。
      const tail = this.segment.slice(-TARGET_RATE * 0.3);
      this.emit();
      this.speaking = true;
      this.segment = tail;
      this.segStartSample = this.totalSamples - tail.length;
      this.silenceRun = 0;
    }
  }

  private emit(): void {
    const pcm = Float32Array.from(this.segment);
    const startMs = (this.segStartSample / TARGET_RATE) * 1000;
    const endMs = ((this.segStartSample + pcm.length) / TARGET_RATE) * 1000;
    if (pcm.length >= TARGET_RATE * 0.35) this.onSegment(pcm, startMs, endMs);
    this.segment = [];
    this.speaking = false;
    this.silenceRun = 0;
    this.speechRun = 0;
    this.preRoll = [];
    this.onLevel?.(0);
  }
}

interface CaptureOptions {
  onFrame: (frame: Float32Array, sampleRate: number) => void;
  onLevel?: (level: number) => void;
}

/**
 * 麦克风 PCM 采集：优先 AudioWorklet，老浏览器退回 ScriptProcessor。
 * echoCancellation / noiseSuppression 全部关闭 —— 和 Android 版课堂用 MIC 原始采集同理，
 * 远场人声被 AGC/NS 压掉比环境噪声更致命。
 */
export class PcmCapture {
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | ScriptProcessorNode | null = null;
  private stopped = false;

  constructor(
    private readonly stream: MediaStream,
    private readonly opts: CaptureOptions,
  ) {}

  async start(): Promise<void> {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    this.ctx = ctx;
    if (ctx.state === 'suspended') await ctx.resume();
    this.source = ctx.createMediaStreamSource(this.stream);

    if (ctx.audioWorklet) {
      try {
        const workletUrl = new URL('pcm-worklet.js', document.baseURI).href;
        await ctx.audioWorklet.addModule(workletUrl);
        const node = new AudioWorkletNode(ctx, 'pcm-processor');
        node.port.onmessage = (event: MessageEvent<Float32Array>) => {
          if (!this.stopped) this.opts.onFrame(event.data, ctx.sampleRate);
        };
        this.source.connect(node);
        // 不接 destination：避免把麦克风回放出来；Worklet 不输出也要保持图活跃。
        const mute = ctx.createGain();
        mute.gain.value = 0;
        node.connect(mute).connect(ctx.destination);
        this.node = node;
        return;
      } catch (e) {
        console.warn('AudioWorklet 不可用，退回 ScriptProcessor', e);
      }
    }

    const node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (event) => {
      if (this.stopped) return;
      const data = event.inputBuffer.getChannelData(0);
      this.opts.onFrame(new Float32Array(data), ctx.sampleRate);
    };
    this.source.connect(node);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(ctx.destination);
    this.node = node;
  }

  stop(): void {
    this.stopped = true;
    try {
      this.node?.disconnect();
      this.source?.disconnect();
    } catch {
      /* ignore */
    }
    if (this.ctx && this.ctx.state !== 'closed') void this.ctx.close();
    this.ctx = null;
  }
}

function pickMimeType(): string {
  const candidates = [
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

/** 课堂录音：浏览器原生编码，iPhSSafari 走 m4a，Chrome 走 webm。 */
export class AudioRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private mime = '';
  private startedAt = 0;

  get supported(): boolean {
    return typeof MediaRecorder !== 'undefined';
  }

  get recording(): boolean {
    return this.recorder?.state === 'recording';
  }

  start(stream: MediaStream): void {
    if (!this.supported) return;
    const mime = pickMimeType();
    this.mime = mime;
    this.chunks = [];
    this.recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined);
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.recorder.start(5000);
    this.startedAt = Date.now();
  }

  async stop(): Promise<{ blob: Blob; mime: string; durationMs: number } | null> {
    const recorder = this.recorder;
    if (!recorder) return null;
    const durationMs = Date.now() - this.startedAt;
    await new Promise<void>((resolve) => {
      if (recorder.state === 'inactive') {
        resolve();
        return;
      }
      recorder.onstop = () => resolve();
      try {
        recorder.stop();
      } catch {
        resolve();
      }
    });
    this.recorder = null;
    const blob = new Blob(this.chunks, { type: this.mime || recorder.mimeType || 'audio/webm' });
    this.chunks = [];
    if (blob.size === 0) return null;
    return { blob, mime: blob.type || this.mime, durationMs };
  }
}

/** 把浏览器能解码的音频文件转成 16k 单声道 Float32，供课后精修分片上传。 */
export async function decodeToMono16k(blob: Blob): Promise<Float32Array> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channels = decoded.numberOfChannels;
    const length = decoded.length;
    const mono = new Float32Array(length);
    for (let c = 0; c < channels; c += 1) {
      const data = decoded.getChannelData(c);
      for (let i = 0; i < length; i += 1) mono[i] += data[i] / channels;
    }
    if (decoded.sampleRate === TARGET_RATE) return mono;
    const resampler = new StreamingResampler(decoded.sampleRate);
    return resampler.push(mono);
  } finally {
    void ctx.close();
  }
}

/** 按静音位置把长音频切成若干段，每段不超过 maxSeconds。 */
export function splitPcmBySilence(pcm: Float32Array, maxSeconds = 480): Float32Array[] {
  const maxSamples = maxSeconds * TARGET_RATE;
  if (pcm.length <= maxSamples) return [pcm];
  const parts: Float32Array[] = [];
  let start = 0;
  while (start < pcm.length) {
    let end = Math.min(start + maxSamples, pcm.length);
    if (end < pcm.length) {
      // 在最后 30 秒里找一段最安静的位置切，避免切在字上
      const windowStart = end - 30 * TARGET_RATE;
      let best = end;
      let bestRms = Infinity;
      for (let pos = windowStart; pos < end; pos += TARGET_RATE / 2) {
        let sum = 0;
        for (let i = pos; i < pos + TARGET_RATE / 2 && i < pcm.length; i += 1) sum += pcm[i] * pcm[i];
        const rms = Math.sqrt(sum / (TARGET_RATE / 2));
        if (rms < bestRms) {
          bestRms = rms;
          best = pos;
        }
      }
      end = best;
    }
    parts.push(pcm.subarray(start, end));
    start = end;
  }
  return parts;
}
