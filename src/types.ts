export type Lang = 'zh' | 'en';

/** 大模型协议族。openai = 任何 OpenAI 兼容的 /chat/completions。 */
export type ProviderKind = 'openai' | 'anthropic' | 'gemini';

export type AsrEngine = 'cloud' | 'system';

/** 课堂预设：与 Android 版四项一致。 */
export type SessionMode = 'full' | 'answer' | 'quiet' | 'record';

/** 译文显示方式：只原文 / 双语 / 只译文。 */
export type DisplayMode = 'source' | 'bilingual' | 'target';

export type TargetLang = 'zh' | 'en' | 'ja' | 'ko' | 'fr' | 'de' | 'es' | 'ru';

export interface LlmProvider {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AsrProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface Settings {
  schema: 1;
  lang: Lang;
  onboardingDone: boolean;
  llmProviders: LlmProvider[];
  asrProviders: AsrProvider[];
  routing: {
    qa: string;
    translate: string;
    summary: string;
    asr: string;
  };
  asr: {
    engine: AsrEngine;
    language: 'zh' | 'en' | 'auto';
  };
  translation: {
    enabled: boolean;
    target: TargetLang;
    display: DisplayMode;
  };
  qa: {
    enabled: boolean;
  };
  recording: {
    enabled: boolean;
  };
}

export interface TranscriptRow {
  id: string;
  /** 相对课程开始的毫秒数 */
  startMs: number;
  endMs: number;
  text: string;
  translation?: string;
  /** system = 系统识别，cloud = 云端识别 */
  source: AsrEngine;
}

export interface QaEntry {
  id: string;
  at: number;
  question: string;
  answer: string;
  confidence: number;
  pending?: boolean;
  error?: string;
}

export interface KeyPoint {
  point: string;
  timestamp?: string;
}

export interface LectureSummary {
  title: string;
  outline: string[];
  keyPoints: KeyPoint[];
  formulas: string[];
  assignments: string[];
  questionsAsked: string[];
  unclear: string[];
}

export interface SessionConfigSnapshot {
  mode: SessionMode;
  asrEngine: AsrEngine;
  asrLabel: string;
  translationEnabled: boolean;
  targetLang: TargetLang;
  display: DisplayMode;
  qaEnabled: boolean;
  recordingEnabled: boolean;
  llmLabel: string;
}

export interface Session {
  id: string;
  courseName: string;
  startedAt: number;
  endedAt?: number;
  durationMs: number;
  status: 'recording' | 'review';
  mode: SessionMode;
  config: SessionConfigSnapshot;
  rows: TranscriptRow[];
  qa: QaEntry[];
  translationReference?: { source: string; target: string };
  summary?: LectureSummary;
  refinedText?: string;
  refinedAt?: number;
  audio?: Blob;
  audioMime?: string;
  audioSize?: number;
  rowCount: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  at: number;
  error?: boolean;
}

export interface Toast {
  id: string;
  text: string;
  kind: 'info' | 'error' | 'success';
}

export interface LiveSnapshot {
  session: Session;
  partial: string;
  partialTranslation: string;
  level: number;
  status: 'idle' | 'starting' | 'listening' | 'paused' | 'stopping' | 'error';
  statusText: string;
  asrState: string;
  qaBusy: boolean;
  elapsedMs: number;
  error?: string;
}
