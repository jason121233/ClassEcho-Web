import type { AsrProvider } from '../types';
import { encodeWav, TARGET_RATE, VoiceSegmenter } from './audio';
import { redactSecrets } from './util';

export interface AsrCallbacks {
  onPartial: (text: string) => void;
  onFinal: (text: string, startMs: number, endMs: number) => void;
  onStatus: (text: string) => void;
  onError: (message: string) => void;
}

export class AsrError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(redactSecrets(message));
    this.name = 'AsrError';
  }
}

function audioUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  if (/\/audio\/transcriptions$/i.test(base)) return base;
  if (/\/v\d+(beta)?$/i.test(base)) return `${base}/audio/transcriptions`;
  return `${base}/v1/audio/transcriptions`;
}

async function readError(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const json = JSON.parse(text) as { error?: { message?: string }; message?: string };
      return json.error?.message ?? json.message ?? text.slice(0, 200);
    } catch {
      return text.slice(0, 200) || `${res.status} ${res.statusText}`;
    }
  } catch {
    return `${res.status} ${res.statusText}`;
  }
}

/**
 * 云端语音识别：把 VAD 切好的每一句编码成 16k WAV，逐句 POST 到
 * OpenAI 兼容的 /audio/transcriptions。逐句上传而不是整段上传，是为了
 * 在课堂上尽快拿到字幕；一句 5-10 秒，按量计费也只花一遍钱。
 */
export class CloudAsr {
  private segmenter: VoiceSegmenter;
  private queue: Array<{ pcm: Float32Array; startMs: number; endMs: number }> = [];
  private busy = false;
  private stopped = false;
  private failures = 0;
  private abort: AbortController | null = null;

  constructor(
    private readonly provider: AsrProvider,
    private readonly language: 'zh' | 'en' | 'auto',
    private readonly cb: AsrCallbacks,
  ) {
    this.segmenter = new VoiceSegmenter((pcm, startMs, endMs) => {
      this.queue.push({ pcm, startMs, endMs });
      this.cb.onStatus(this.queue.length > 1 ? `识别中 · 排队 ${this.queue.length - 1}` : '识别中');
      void this.drain();
    });
  }

  push(frame: Float32Array): void {
    if (this.stopped) return;
    this.segmenter.push(frame);
  }

  flush(): void {
    this.segmenter.flush();
  }

  stop(): void {
    this.stopped = true;
    this.queue = [];
    this.abort?.abort();
  }

  /** 结束课堂时用：先把已经切出来的句子传完，最多等 timeoutMs。 */
  async finish(timeoutMs = 9000): Promise<void> {
    this.segmenter.flush();
    const deadline = Date.now() + timeoutMs;
    while ((this.busy || this.queue.length > 0) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 150));
    }
    this.stopped = true;
    this.queue = [];
  }

  private async drain(): Promise<void> {
    if (this.busy || this.stopped) return;
    this.busy = true;
    while (this.queue.length > 0 && !this.stopped) {
      const item = this.queue.shift();
      if (!item) break;
      try {
        const text = await this.transcribe(item.pcm);
        this.failures = 0;
        if (text) this.cb.onFinal(text, item.startMs, item.endMs);
        this.cb.onStatus(this.queue.length > 0 ? `识别中 · 排队 ${this.queue.length}` : '聆听中');
      } catch (e) {
        if (this.stopped) break;
        this.failures += 1;
        const msg = e instanceof Error ? e.message : String(e);
        this.cb.onError(msg);
        if (this.failures >= 3) {
          this.cb.onStatus('识别出错');
          this.queue = [];
          break;
        }
      }
    }
    this.busy = false;
  }

  private async transcribe(pcm: Float32Array): Promise<string> {
    const wav = encodeWav(pcm, TARGET_RATE);
    const blob = new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' });
    const form = new FormData();
    const name = `segment-${Date.now()}.wav`;
    form.append('file', blob, name);
    form.append('model', this.provider.model);
    if (this.language !== 'auto') form.append('language', this.language);
    form.append('response_format', 'json');
    form.append('temperature', '0');

    this.abort = new AbortController();
    const timer = setTimeout(() => this.abort?.abort(), 45_000);
    try {
      const res = await fetch(audioUrl(this.provider.baseUrl), {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.provider.apiKey}` },
        body: form,
        signal: this.abort.signal,
      });
      if (!res.ok) {
        const msg = await readError(res);
        if (res.status === 401 || res.status === 403) {
          throw new AsrError('语音识别 Key 无效或没有权限。', res.status);
        }
        if (res.status === 404) {
          throw new AsrError(`语音识别地址或模型名不对：${this.provider.model}`, res.status);
        }
        if (res.status === 429) throw new AsrError('语音识别被限流或余额不足。', res.status);
        throw new AsrError(msg, res.status);
      }
      const json = (await res.json()) as { text?: string; error?: { message?: string } };
      if (json.error?.message) throw new AsrError(json.error.message);
      return (json.text ?? '').replace(/\s+/g, ' ').trim();
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        throw new AsrError('语音识别请求超时。');
      }
      if (e instanceof TypeError) {
        throw new AsrError(
          '浏览器连不上语音识别服务（网络或跨域限制）。可换成 Groq / 硅基流动，或检查网络代理。',
        );
      }
      throw e instanceof Error ? e : new AsrError(String(e));
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * 浏览器系统识别（Safari 的 webkitSpeechRecognition）。
 * 优点：免费、延迟低、不用配置；缺点：依赖 Apple/Google 的服务，长课堂会
 * 时不时自动结束，需要自动续接；有些版本对 continuous 支持不好。
 * 因此这里做了 onend 自动重启和无结果看门狗。
 */
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

interface SpeechResultEventLike {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string }; length: number }>;
}

type SpeechCtor = new () => SpeechRecognitionLike;

export function systemSpeechSupported(): boolean {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export class SystemAsr {
  private rec: SpeechRecognitionLike | null = null;
  private stopped = true;
  private fatal = false;
  private restartTimer: number | null = null;
  private watchdog: number | null = null;
  private lastResultAt = 0;
  private utteranceStart = 0;
  private restarts = 0;

  constructor(
    private readonly language: 'zh' | 'en' | 'auto',
    private readonly cb: AsrCallbacks,
    /** 返回相对课程开始的毫秒数，用来给字幕打时间戳 */
    private readonly elapsed: () => number,
  ) {}

  start(): void {
    const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      this.cb.onError('这个浏览器不支持系统语音识别，请到设置里改用云端识别。');
      return;
    }
    this.stopped = false;
    this.utteranceStart = this.elapsed();
    this.lastResultAt = performance.now();
    const rec = new Ctor();
    this.rec = rec;
    rec.lang =
      this.language === 'en'
        ? 'en-US'
        : this.language === 'zh'
          ? 'zh-CN'
          : navigator.language || 'zh-CN';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      this.restarts = 0;
      this.lastResultAt = performance.now();
      this.cb.onStatus('聆听中');
      this.armWatchdog();
    };

    rec.onresult = (event) => {
      this.lastResultAt = performance.now();
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text = result[0]?.transcript ?? '';
        if (result.isFinal) {
          const finalText = text.trim();
          if (finalText) {
            const now = this.elapsed();
            this.cb.onFinal(finalText, Math.min(this.utteranceStart, now), now);
            this.utteranceStart = now;
          }
        } else {
          interim += text;
        }
      }
      this.cb.onPartial(interim.trim());
    };

    rec.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.fatal = true;
        this.stopped = true;
        this.cb.onError('麦克风或语音识别权限被拒绝，请在浏览器设置里允许后重新开始课堂。');
        return;
      }
      if (event.error === 'network') {
        this.cb.onError('系统识别需要网络，当前网络不可用；可以改用云端识别。');
        return;
      }
      this.cb.onError(`系统识别出错：${event.error}`);
    };

    rec.onend = () => {
      if (this.stopped || this.fatal) return;
      // iOS 的 continuous 经常被系统悄悄结束，这里 500ms 后新建一个实例续接。
      this.restarts += 1;
      const delay = Math.min(2000, 500 + this.restarts * 200);
      this.restartTimer = window.setTimeout(() => {
        if (!this.stopped && !this.fatal) {
          this.utteranceStart = this.elapsed();
          this.start();
        }
      }, delay);
    };

    try {
      rec.start();
    } catch (e) {
      this.cb.onError(e instanceof Error ? e.message : '无法启动系统识别。');
    }
  }

  private armWatchdog(): void {
    if (this.watchdog) window.clearInterval(this.watchdog);
    this.watchdog = window.setInterval(() => {
      if (this.stopped) return;
      if (performance.now() - this.lastResultAt > 35_000) {
        // 长时间没有任何结果，认为识别器已经假死，重启一次
        this.lastResultAt = performance.now();
        try {
          this.rec?.abort();
        } catch {
          /* ignore */
        }
      }
    }, 10_000);
  }

  stop(): void {
    this.stopped = true;
    if (this.restartTimer) window.clearTimeout(this.restartTimer);
    if (this.watchdog) window.clearInterval(this.watchdog);
    try {
      this.rec?.stop();
    } catch {
      /* ignore */
    }
    this.rec = null;
    this.cb.onPartial('');
  }
}

/** 设置页「测试识别」：发 1 秒静音，验证 Key / 地址 / 模型是否能通。 */
export async function testAsr(provider: AsrProvider): Promise<string> {
  if (!provider.apiKey || !provider.baseUrl || !provider.model) {
    throw new AsrError('先填 API Key、Base URL 和模型名。');
  }
  const wav = encodeWav(new Float32Array(TARGET_RATE), TARGET_RATE);
  const form = new FormData();
  form.append('file', new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' }), 'test.wav');
  form.append('model', provider.model);
  form.append('response_format', 'json');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(audioUrl(provider.baseUrl), {
      method: 'POST',
      headers: { Authorization: `Bearer ${provider.apiKey}` },
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) {
      const msg = await readError(res);
      throw new AsrError(msg || `HTTP ${res.status}`, res.status);
    }
    const json = (await res.json()) as { text?: string };
    return (json.text ?? '').trim();
  } catch (e) {
    if (e instanceof AsrError) throw e;
    if (e instanceof DOMException && e.name === 'AbortError') throw new AsrError('请求超时。');
    if (e instanceof TypeError) throw new AsrError('浏览器连不上这个地址（网络或跨域限制）。');
    throw e instanceof Error ? e : new AsrError(String(e));
  } finally {
    clearTimeout(timer);
  }
}
