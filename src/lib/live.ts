import type {
  AsrEngine,
  QaEntry,
  Session,
  SessionMode,
  Settings,
  LiveSnapshot,
  TranscriptRow,
} from '../types';
import { putAudio, putSession } from './db';
import { AudioRecorder, PcmCapture, StreamingResampler } from './audio';
import { CloudAsr, SystemAsr, systemSpeechSupported, type AsrCallbacks } from './asr';
import { chatComplete, describeLlmError } from './llm';
import { QA_SYSTEM, parseQa, qaUserPrompt, translationSystemPrompt } from './prompts';
import { isAutoAnswerable, normalizeQuestion, similarQuestion } from './qaRules';
import { findLlm, hasLlm, modeConfig } from './settings';
import { briefError, uid } from './util';

export interface StartOptions {
  courseName: string;
  mode: SessionMode;
}

export interface LiveCallbacks {
  toast: (text: string, kind?: 'info' | 'error' | 'success') => void;
}

const MAX_QA_HISTORY = 40;
const MAX_QA_CONTEXT_ROWS = 14;
const MAX_QA_CONTEXT_CHARS = 1800;
const PARTIAL_QA_DEBOUNCE_MS = 900;
const PARTIAL_TRANSLATE_DEBOUNCE_MS = 1400;
const SAME_QUESTION_WINDOW_MS = 15_000;

function sourceLabel(language: 'zh' | 'en' | 'auto'): string {
  if (language === 'zh') return 'Simplified Chinese';
  if (language === 'en') return 'English';
  return 'the source language (auto-detect)';
}

function targetLabel(lang: string): string {
  switch (lang) {
    case 'zh':
      return 'Simplified Chinese';
    case 'ja':
      return 'Japanese';
    case 'ko':
      return 'Korean';
    case 'fr':
      return 'French';
    case 'de':
      return 'German';
    case 'es':
      return 'Spanish';
    case 'ru':
      return 'Russian';
    default:
      return 'English';
  }
}

/**
 * 一节课的运行时：麦克风 → VAD/识别 → 字幕 → 翻译 → 自动答题 → 录音落库。
 *
 * 这个类不依赖 React，React 只通过 useSyncExternalStore 订阅快照；
 * 好处是页面重渲染不会打断音频链路，也方便单独测试。
 */
export class LiveEngine {
  private listeners = new Set<() => void>();
  private snapshot: LiveSnapshot;
  private session: Session;
  private settings: Settings;
  private readonly opts: StartOptions;
  private readonly cb: LiveCallbacks;

  private stream: MediaStream | null = null;
  private capture: PcmCapture | null = null;
  private resampler: StreamingResampler | null = null;
  private cloudAsr: CloudAsr | null = null;
  private systemAsr: SystemAsr | null = null;
  private recorder: AudioRecorder | null = null;
  private wakeLock: WakeLockSentinel | null = null;

  private originPerf = 0;
  private paused = false;
  private stopping = false;
  private tickTimer: number | null = null;
  private saveTimer: number | null = null;
  private dirty = false;

  private qaTimer: number | null = null;
  private qaInFlight = false;
  private pendingQaText: string | null = null;
  private lastAnsweredNorm = '';
  private lastAnsweredAt = 0;
  private contextStart = 0;
  private lastFinalNorm = '';
  private lastFinalAt = 0;

  private translationChain: Promise<void> = Promise.resolve();
  private partialTranslateTimer: number | null = null;
  private partialTranslateBusy = false;
  private pendingPartialTranslate: string | null = null;
  private translationErrorShown = 0;
  private lastLevelAt = 0;

  private constructor(settings: Settings, opts: StartOptions, cb: LiveCallbacks) {
    this.settings = settings;
    this.opts = opts;
    this.cb = cb;
    const overrides = modeConfig(opts.mode);
    const llm = findLlm(settings, settings.routing.qa);
    const translationEnabled =
      overrides.translationEnabled && Boolean(settings.translation.enabled) && hasLlm(settings, settings.routing.translate);
    const qaEnabled = overrides.qaEnabled && Boolean(settings.qa.enabled) && hasLlm(settings, settings.routing.qa);
    const recordingEnabled = overrides.recordingEnabled && Boolean(settings.recording.enabled);
    const asrProvider = settings.asrProviders.find((p) => p.id === settings.routing.asr);

    this.session = {
      id: uid('s_'),
      courseName: opts.courseName.trim() || `${new Date().getMonth() + 1}月${new Date().getDate()}日课堂`,
      startedAt: Date.now(),
      durationMs: 0,
      status: 'recording',
      mode: opts.mode,
      config: {
        mode: opts.mode,
        asrEngine: settings.asr.engine,
        asrLabel:
          settings.asr.engine === 'system'
            ? '浏览器系统识别'
            : `${asrProvider?.name ?? '云端识别'} · ${asrProvider?.model ?? ''}`,
        translationEnabled,
        targetLang: settings.translation.target,
        display: settings.translation.display,
        qaEnabled,
        recordingEnabled,
        llmLabel: llm ? `${llm.name} · ${llm.model}` : '未配置',
      },
      rows: [],
      qa: [],
      rowCount: 0,
    };

    this.snapshot = {
      session: this.session,
      partial: '',
      partialTranslation: '',
      level: 0,
      status: 'idle',
      statusText: '准备中',
      asrState: '准备中',
      qaBusy: false,
      elapsedMs: 0,
    };
  }

  static validate(settings: Settings, mode: SessionMode): string | null {
    if (mode === 'record') return null;
    if (settings.asr.engine === 'system') {
      if (!systemSpeechSupported()) {
        return '当前浏览器不支持系统语音识别。请到「设置 → 语音识别」改用云端识别（需要 API Key）。';
      }
    } else {
      const asr = settings.asrProviders.find((p) => p.id === settings.routing.asr);
      if (!asr?.apiKey || !asr?.baseUrl || !asr?.model) {
        return '还没有配置云端语音识别。请到「设置 → 语音识别」填写 API Key，或改用系统识别。';
      }
    }
    if (modeConfig(mode).qaEnabled && settings.qa.enabled && !hasLlm(settings, settings.routing.qa)) {
      return '自动答题需要大模型 API Key。请到「设置 → AI 服务」配置，或选择「静音记录」先只出字幕。';
    }
    return null;
  }

  static async create(settings: Settings, opts: StartOptions, cb: LiveCallbacks): Promise<LiveEngine> {
    const engine = new LiveEngine(settings, opts, cb);
    await engine.boot();
    return engine;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): LiveSnapshot => this.snapshot;

  private emit(): void {
    this.snapshot = { ...this.snapshot, session: this.session, elapsedMs: this.elapsed() };
    this.listeners.forEach((fn) => fn());
  }

  private elapsed(): number {
    if (!this.originPerf) return 0;
    return Math.max(0, Math.round(performance.now() - this.originPerf));
  }

  private status(text: string, status?: LiveSnapshot['status']): void {
    this.snapshot = { ...this.snapshot, statusText: text, status: status ?? this.snapshot.status };
    this.emit();
  }

  private markDirty(): void {
    this.dirty = true;
  }

  private async save(): Promise<void> {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      await putSession(this.session);
    } catch (e) {
      console.warn('保存课堂失败', e);
    }
  }

  private async boot(): Promise<void> {
    if (!window.isSecureContext) {
      throw new Error('浏览器的麦克风只能在 HTTPS 页面使用。请用部署后的 https 地址打开。');
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前浏览器不支持麦克风采集，请升级 iOS / Safari 或改用 Chrome。');
    }
    this.originPerf = performance.now();
    this.snapshot = { ...this.snapshot, status: 'starting', statusText: '正在请求麦克风' };
    this.emit();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        throw new Error(
          '麦克风权限被拒绝。iOS 请在「设置 → Safari → 麦克风」允许，或在地址栏权限提示里点允许；然后重新开始课堂。',
        );
      }
      if (name === 'NotFoundError') throw new Error('没有找到麦克风。');
      throw new Error(`无法打开麦克风：${briefError(e)}`);
    }
    this.stream = stream;

    await this.acquireWakeLock();

    const cfg = this.session.config;
    if (cfg.recordingEnabled) {
      this.recorder = new AudioRecorder();
      if (this.recorder.supported) this.recorder.start(stream);
    }

    if (this.opts.mode !== 'record') {
      if (this.settings.asr.engine === 'cloud') {
        const provider = this.settings.asrProviders.find((p) => p.id === this.settings.routing.asr);
        if (!provider) throw new Error('云端语音识别配置不存在。');
        this.cloudAsr = new CloudAsr(provider, this.settings.asr.language, this.asrCallbacks());
        this.startCapture(stream);
      } else {
        this.startSystemAsr();
      }
    }

    this.tickTimer = window.setInterval(() => {
      this.session = { ...this.session, durationMs: this.elapsed() };
      this.emit();
    }, 500);
    this.saveTimer = window.setInterval(() => {
      void this.save();
    }, 4000);

    window.addEventListener('pagehide', this.onPageHide);
    document.addEventListener('visibilitychange', this.onVisibility);

    this.snapshot = { ...this.snapshot, status: 'listening', statusText: '聆听中', asrState: '聆听中' };
    this.markDirty();
    void this.save();
    this.emit();

    if (!('wakeLock' in navigator)) {
      this.cb.toast('这个浏览器不支持屏幕常亮，请手动把自动锁屏调长，否则息屏会中断录音。', 'info');
    }
  }

  private startCapture(stream: MediaStream): void {
    this.capture = new PcmCapture(stream, {
      onFrame: (frame, sampleRate) => {
        if (this.paused || this.stopping) return;
        if (!this.resampler) this.resampler = new StreamingResampler(sampleRate);
        const pcm = this.resampler.push(frame);
        this.cloudAsr?.push(pcm);
      },
      onLevel: (level) => {
        // 电平条 10fps 就够，50Hz 会把整页字幕列表带着重渲染，手机上很卡。
        const now = performance.now();
        if (now - this.lastLevelAt < 90) return;
        this.lastLevelAt = now;
        this.snapshot = { ...this.snapshot, level };
        this.listeners.forEach((fn) => fn());
      },
    });
    this.capture.start().catch((e) => {
      this.status('音频采集启动失败', 'error');
      this.cb.toast(`音频采集启动失败：${briefError(e)}`, 'error');
    });
  }

  private asrCallbacks(): AsrCallbacks {
    return {
      onPartial: (text) => this.onPartial(text),
      onFinal: (text, startMs, endMs) => this.onFinal(text, startMs, endMs),
      onStatus: (text) => {
        this.snapshot = { ...this.snapshot, asrState: text };
        this.emit();
      },
      onError: (message) => {
        this.cb.toast(message, 'error');
        this.snapshot = { ...this.snapshot, asrState: '识别异常' };
        this.emit();
      },
    };
  }

  private startSystemAsr(): void {
    // 系统识别自己占用麦克风，不再需要 WebAudio 采集；录音仍由 MediaRecorder 完成。
    this.snapshot = { ...this.snapshot, asrState: '正在启动系统识别' };
    this.emit();
    this.systemAsr = new SystemAsr(this.settings.asr.language, this.asrCallbacks(), () => this.elapsed());
    this.systemAsr.start();
  }

  private async acquireWakeLock(): Promise<void> {
    try {
      const wl = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> };
      };
      if (wl.wakeLock) {
        this.wakeLock = await wl.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => {
          this.wakeLock = null;
        });
      }
    } catch {
      /* 不支持或被系统拒绝时静默降级，课堂开始后仍会提示用户 */
    }
  }

  private onVisibility = (): void => {
    if (document.hidden) return;
    if (this.snapshot.status === 'listening' && this.wakeLock === null) void this.acquireWakeLock();
    const track = this.stream?.getAudioTracks()[0];
    if (track && track.readyState === 'ended') {
      this.cb.toast('麦克风已被系统中断（可能切到了后台）。请结束本课重新开始。', 'error');
      this.status('麦克风已中断', 'error');
    }
  };

  private onPageHide = (): void => {
    if (!this.stopping) {
      // 页面被系统回收时尽量把已经识别的文字落库；录音可能来不及收尾。
      this.session = { ...this.session, durationMs: this.elapsed() };
      this.dirty = true;
      void this.save();
    }
  };

  private onPartial(text: string): void {
    const clean = text.trim();
    this.snapshot = { ...this.snapshot, partial: clean };
    this.emit();
    if (!clean) {
      this.snapshot = { ...this.snapshot, partialTranslation: '' };
      return;
    }
    this.schedulePartialTranslation(clean);
    if (this.session.config.qaEnabled) {
      if (this.qaTimer) window.clearTimeout(this.qaTimer);
      if (isAutoAnswerable(clean)) {
        this.qaTimer = window.setTimeout(() => {
          void this.maybeAsk(clean);
        }, PARTIAL_QA_DEBOUNCE_MS);
      }
    }
  }

  private onFinal(text: string, startMs: number, endMs: number): void {
    const clean = text.trim();
    if (!clean) return;
    const norm = normalizeQuestion(clean);
    // 系统识别在自动续接时经常把上一句再吐一遍；云端在硬切重叠时也可能重复。
    if (norm && norm === this.lastFinalNorm && Date.now() - this.lastFinalAt < 12_000) {
      return;
    }
    this.lastFinalNorm = norm;
    this.lastFinalAt = Date.now();

    const row: TranscriptRow = {
      id: uid('r_'),
      startMs: Math.max(0, Math.round(startMs)),
      endMs: Math.max(0, Math.round(endMs)),
      text: clean,
      source: this.settings.asr.engine,
    };
    const rows = [...this.session.rows, row];
    this.session = { ...this.session, rows, rowCount: rows.length };
    this.snapshot = { ...this.snapshot, partial: '', partialTranslation: '' };
    this.markDirty();
    this.emit();

    if (this.session.config.translationEnabled) this.enqueueTranslation(row.id, clean);
    if (this.session.config.qaEnabled) {
      if (this.qaTimer) window.clearTimeout(this.qaTimer);
      if (isAutoAnswerable(clean)) void this.maybeAsk(clean);
    }
    void this.save();
  }

  private schedulePartialTranslation(text: string): void {
    if (!this.session.config.translationEnabled) return;
    if (this.partialTranslateTimer) window.clearTimeout(this.partialTranslateTimer);
    this.partialTranslateTimer = window.setTimeout(() => {
      void this.translatePartial(text);
    }, PARTIAL_TRANSLATE_DEBOUNCE_MS);
  }

  private async translatePartial(text: string): Promise<void> {
    if (this.partialTranslateBusy) {
      this.pendingPartialTranslate = text;
      return;
    }
    const provider = findLlm(this.settings, this.settings.routing.translate);
    if (!provider) return;
    this.partialTranslateBusy = true;
    try {
      const result = await chatComplete(
        provider,
        [
          {
            role: 'system',
            content: translationSystemPrompt(
              sourceLabel(this.settings.asr.language),
              targetLabel(this.session.config.targetLang),
              this.session.translationReference,
            ),
          },
          { role: 'user', content: text },
        ],
        { temperature: 0, maxTokens: 300 },
      );
      if (this.snapshot.partial.trim() === text.trim()) {
        this.snapshot = { ...this.snapshot, partialTranslation: result.trim() };
        this.emit();
      }
    } catch {
      /* 局部翻译失败不打断主流程，等到 final 再翻一次 */
    } finally {
      this.partialTranslateBusy = false;
      const next = this.pendingPartialTranslate;
      this.pendingPartialTranslate = null;
      if (next) void this.translatePartial(next);
    }
  }

  private enqueueTranslation(rowId: string, text: string): void {
    this.translationChain = this.translationChain
      .then(() => this.translateRow(rowId, text))
      .catch(() => undefined);
  }

  private async translateRow(rowId: string, text: string): Promise<void> {
    const existing = this.session.rows.find((r) => r.id === rowId);
    if (!existing || existing.translation) return;
    const provider = findLlm(this.settings, this.settings.routing.translate);
    if (!provider) return;
    try {
      const translated = await chatComplete(
        provider,
        [
          {
            role: 'system',
            content: translationSystemPrompt(
              sourceLabel(this.settings.asr.language),
              targetLabel(this.session.config.targetLang),
              this.session.translationReference,
            ),
          },
          { role: 'user', content: text },
        ],
        { temperature: 0, maxTokens: 400 },
      );
      const clean = translated.trim();
      if (!clean) return;
      const rows = this.session.rows.map((r) => (r.id === rowId ? { ...r, translation: clean } : r));
      this.session = {
        ...this.session,
        rows,
        translationReference: { source: text, target: clean },
      };
      this.markDirty();
      this.emit();
    } catch (e) {
      const now = Date.now();
      if (now - this.translationErrorShown > 60_000) {
        this.translationErrorShown = now;
        this.cb.toast(`翻译失败：${describeLlmError(e)}`, 'error');
      }
    }
  }

  private buildContext(utterance: string): string[] {
    let rows = this.session.rows.slice(this.contextStart);
    if (rows.length > 0) {
      const last = rows[rows.length - 1];
      if (normalizeQuestion(last.text) === normalizeQuestion(utterance)) rows = rows.slice(0, -1);
    }
    const out: string[] = [];
    let chars = 0;
    for (let i = rows.length - 1; i >= 0 && out.length < MAX_QA_CONTEXT_ROWS; i -= 1) {
      const t = rows[i].text;
      if (out.length > 0 && chars + t.length > MAX_QA_CONTEXT_CHARS) break;
      out.unshift(t);
      chars += t.length;
    }
    return out;
  }

  private async maybeAsk(utterance: string): Promise<void> {
    const norm = normalizeQuestion(utterance);
    if (!norm) return;
    if (similarQuestion(norm, this.lastAnsweredNorm) && Date.now() - this.lastAnsweredAt < SAME_QUESTION_WINDOW_MS) {
      return;
    }
    if (this.qaInFlight) {
      this.pendingQaText = utterance;
      return;
    }
    await this.ask(utterance);
  }

  private async ask(utterance: string): Promise<void> {
    const provider = findLlm(this.settings, this.settings.routing.qa);
    if (!provider) return;
    this.qaInFlight = true;
    const pendingId = uid('q_');
    const pending: QaEntry = {
      id: pendingId,
      at: Date.now(),
      question: utterance,
      answer: '',
      confidence: 0,
      pending: true,
    };
    this.session = { ...this.session, qa: [...this.session.qa, pending].slice(-MAX_QA_HISTORY) };
    this.snapshot = { ...this.snapshot, qaBusy: true };
    this.emit();

    try {
      const raw = await chatComplete(
        provider,
        [
          { role: 'system', content: QA_SYSTEM },
          {
            role: 'user',
            content: qaUserPrompt(this.session.courseName, this.buildContext(utterance), utterance),
          },
        ],
        { temperature: 0.2, maxTokens: 500, json: true },
      );
      const payload = parseQa(raw);
      const removePending = (): void => {
        this.session = { ...this.session, qa: this.session.qa.filter((q) => q.id !== pendingId) };
      };
      if (!payload || !payload.is_question || !payload.answer?.trim()) {
        removePending();
        this.markDirty();
        return;
      }
      const answer = payload.answer.trim();
      const question = (payload.question || utterance).trim();
      const confidence = Math.max(0, Math.min(1, Number(payload.confidence) || 0));
      this.session = {
        ...this.session,
        qa: this.session.qa.map((q) =>
          q.id === pendingId ? { ...q, question, answer, confidence, pending: false } : q,
        ),
      };
      this.lastAnsweredNorm = normalizeQuestion(question);
      this.lastAnsweredAt = Date.now();
      // 下一次提问的上下文从“当前这一问之后”开始，避免模型反复回答旧问题。
      this.contextStart = this.session.rows.length;
      this.markDirty();
    } catch (e) {
      this.session = { ...this.session, qa: this.session.qa.filter((q) => q.id !== pendingId) };
      this.cb.toast(`自动答题失败：${describeLlmError(e)}`, 'error');
    } finally {
      this.qaInFlight = false;
      this.snapshot = { ...this.snapshot, qaBusy: false };
      this.emit();
      void this.save();
      const next = this.pendingQaText;
      this.pendingQaText = null;
      if (next) void this.maybeAsk(next);
    }
  }

  pause(): void {
    if (this.paused || this.stopping) return;
    this.paused = true;
    this.cloudAsr?.flush();
    this.systemAsr?.stop();
    this.systemAsr = null;
    this.snapshot = {
      ...this.snapshot,
      status: 'paused',
      statusText: '已暂停',
      asrState: '已暂停',
      partial: '',
      partialTranslation: '',
    };
    this.emit();
    this.markDirty();
    void this.save();
  }

  resume(): void {
    if (!this.paused || this.stopping) return;
    this.paused = false;
    if (this.opts.mode !== 'record') {
      if (this.settings.asr.engine === 'system') this.startSystemAsr();
      else this.snapshot = { ...this.snapshot, asrState: '聆听中' };
    }
    this.snapshot = { ...this.snapshot, status: 'listening', statusText: '聆听中' };
    this.emit();
  }

  async stop(): Promise<string> {
    if (this.stopping) return this.session.id;
    this.stopping = true;
    this.status('正在收尾', 'stopping');
    if (this.tickTimer) window.clearInterval(this.tickTimer);
    if (this.saveTimer) window.clearInterval(this.saveTimer);
    if (this.qaTimer) window.clearTimeout(this.qaTimer);
    if (this.partialTranslateTimer) window.clearTimeout(this.partialTranslateTimer);

    window.removeEventListener('pagehide', this.onPageHide);
    document.removeEventListener('visibilitychange', this.onVisibility);

    this.capture?.stop();
    this.capture = null;

    if (this.cloudAsr) {
      await this.cloudAsr.finish(9000);
      this.cloudAsr = null;
    }
    this.systemAsr?.stop();
    this.systemAsr = null;

    // 等翻译队列把最后几句翻完，最多 5 秒
    await Promise.race([
      this.translationChain.catch(() => undefined),
      new Promise((r) => setTimeout(r, 5000)),
    ]);

    let audioSize = 0;
    let audioMime = '';
    if (this.recorder) {
      const result = await this.recorder.stop();
      if (result) {
        audioSize = result.blob.size;
        audioMime = result.mime;
        try {
          await putAudio(this.session.id, result.blob);
        } catch (e) {
          this.cb.toast(`录音保存失败：${briefError(e)}`, 'error');
        }
      }
      this.recorder = null;
    }

    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    try {
      await this.wakeLock?.release();
    } catch {
      /* ignore */
    }
    this.wakeLock = null;

    this.session = {
      ...this.session,
      durationMs: this.elapsed(),
      endedAt: Date.now(),
      status: 'review',
      audioSize: audioSize || undefined,
      audioMime: audioMime || undefined,
    };
    this.snapshot = { ...this.snapshot, status: 'idle', statusText: '已结束', level: 0 };
    this.emit();
    try {
      await putSession(this.session);
    } catch (e) {
      this.cb.toast(`课堂保存失败：${briefError(e)}`, 'error');
    }
    return this.session.id;
  }

  /** 课堂中手动提问（助手式追问问答），不依赖 VAD。 */
  async askManual(question: string): Promise<void> {
    const text = question.trim();
    if (!text) return;
    if (this.qaInFlight) {
      this.pendingQaText = text;
      return;
    }
    await this.ask(text);
  }

  getSession(): Session {
    return this.session;
  }

  getAsrEngine(): AsrEngine {
    return this.settings.asr.engine;
  }
}
