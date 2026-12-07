import type { AsrProvider, LlmProvider, SessionConfigSnapshot, SessionMode, Settings } from '../types';
import { loadSettings } from './db';

const DEFAULT_LLM_ID = 'llm_default';
const DEFAULT_ASR_ID = 'asr_default';

export function defaultSettings(): Settings {
  return {
    schema: 1,
    lang: 'zh',
    onboardingDone: false,
    llmProviders: [
      {
        id: DEFAULT_LLM_ID,
        name: 'DeepSeek',
        kind: 'openai',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: '',
        model: 'deepseek-chat',
      },
    ],
    asrProviders: [
      {
        id: DEFAULT_ASR_ID,
        name: '硅基流动 SenseVoice',
        baseUrl: 'https://api.siliconflow.cn/v1',
        apiKey: '',
        model: 'FunAudioLLM/SenseVoiceSmall',
      },
    ],
    routing: {
      qa: DEFAULT_LLM_ID,
      translate: DEFAULT_LLM_ID,
      summary: DEFAULT_LLM_ID,
      asr: DEFAULT_ASR_ID,
    },
    asr: { engine: 'cloud', language: 'zh' },
    translation: { enabled: true, target: 'en', display: 'bilingual' },
    qa: { enabled: true },
    recording: { enabled: true },
  };
}

/** 旧版本 / 手改 localStorage 的数据可能与新 schema 缺字段，这里做一次深合并兜底。 */
export function normalizeSettings(raw: Partial<Settings> | undefined): Settings {
  const base = defaultSettings();
  if (!raw) return base;
  const merged: Settings = {
    ...base,
    ...raw,
    llmProviders: raw.llmProviders ?? base.llmProviders,
    asrProviders: raw.asrProviders ?? base.asrProviders,
    routing: { ...base.routing, ...(raw.routing ?? {}) },
    asr: { ...base.asr, ...(raw.asr ?? {}) },
    translation: { ...base.translation, ...(raw.translation ?? {}) },
    qa: { ...base.qa, ...(raw.qa ?? {}) },
    recording: { ...base.recording, ...(raw.recording ?? {}) },
    schema: 1,
    lang: 'zh',
  };
  // 路由指向已删除的服务时，回落到第一项，避免开始课堂就报「未配置」。
  const llmIds = new Set(merged.llmProviders.map((p) => p.id));
  const asrIds = new Set(merged.asrProviders.map((p) => p.id));
  if (!llmIds.has(merged.routing.qa)) merged.routing.qa = merged.llmProviders[0]?.id ?? '';
  if (!llmIds.has(merged.routing.translate)) merged.routing.translate = merged.llmProviders[0]?.id ?? '';
  if (!llmIds.has(merged.routing.summary)) merged.routing.summary = merged.llmProviders[0]?.id ?? '';
  if (!asrIds.has(merged.routing.asr)) merged.routing.asr = merged.asrProviders[0]?.id ?? '';
  return merged;
}

export async function loadAppSettings(): Promise<Settings> {
  let raw: Settings | undefined;
  try {
    raw = await loadSettings();
  } catch {
    raw = undefined;
  }
  // 兼容早期版本存在 localStorage 里的设置
  if (!raw) {
    try {
      const legacy = localStorage.getItem('class-echo-settings');
      if (legacy) raw = JSON.parse(legacy) as Settings;
    } catch {
      /* ignore */
    }
  }
  return normalizeSettings(raw);
}

export function findLlm(settings: Settings, id: string): LlmProvider | undefined {
  return settings.llmProviders.find((p) => p.id === id) ?? settings.llmProviders[0];
}

export function findAsr(settings: Settings, id: string): AsrProvider | undefined {
  return settings.asrProviders.find((p) => p.id === id) ?? settings.asrProviders[0];
}

export function hasLlm(settings: Settings, id: string): boolean {
  const p = findLlm(settings, id);
  return Boolean(p?.apiKey && p?.baseUrl && p?.model);
}

export function hasAsr(settings: Settings): boolean {
  const p = findAsr(settings, settings.routing.asr);
  return Boolean(p?.apiKey && p?.baseUrl && p?.model);
}

export function modeConfig(
  mode: SessionMode,
): Pick<SessionConfigSnapshot, 'translationEnabled' | 'qaEnabled' | 'recordingEnabled'> {
  switch (mode) {
    case 'full':
      return { translationEnabled: true, qaEnabled: true, recordingEnabled: true };
    case 'answer':
      return { translationEnabled: false, qaEnabled: true, recordingEnabled: false };
    case 'quiet':
      return { translationEnabled: false, qaEnabled: false, recordingEnabled: true };
    case 'record':
      return { translationEnabled: false, qaEnabled: false, recordingEnabled: true };
  }
}

export const TARGET_LANG_LABEL: Record<string, string> = {
  zh: '中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  ru: 'Русский',
};

export const MODE_META: Record<
  SessionMode,
  { title: string; desc: string; icon: string }
> = {
  full: {
    title: '全功能',
    desc: '录音 + 实时字幕 + 翻译 + 自动答题',
    icon: 'sparkles',
  },
  answer: {
    title: '只看答案',
    desc: '实时字幕 + 自动答题，不录音不翻译',
    icon: 'chat',
  },
  quiet: {
    title: '静音记录',
    desc: '录音 + 字幕，不翻译不答题',
    icon: 'wave',
  },
  record: {
    title: '纯录音',
    desc: '只保存音频，不做识别',
    icon: 'mic',
  },
};
