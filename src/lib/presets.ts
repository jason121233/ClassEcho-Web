import type { AsrProvider, LlmProvider, ProviderKind } from '../types';

export interface LlmPreset {
  id: string;
  label: string;
  hint: string;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  modelOptions: string[];
}

export const LLM_PRESETS: LlmPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    hint: '国内直连，便宜，答题和总结都够用',
    kind: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    modelOptions: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'qwen',
    label: '通义千问',
    hint: '阿里云百炼，OpenAI 兼容模式',
    kind: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    modelOptions: ['qwen-plus', 'qwen-turbo', 'qwen-max', 'qwen-long'],
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    hint: '国内直连，glm-4-flash 有免费额度',
    kind: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    modelOptions: ['glm-4-flash', 'glm-4-air', 'glm-4-plus'],
  },
  {
    id: 'siliconflow',
    label: '硅基流动',
    hint: '一个 Key 同时有大模型和语音识别',
    kind: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    modelOptions: [
      'Qwen/Qwen2.5-7B-Instruct',
      'Qwen/Qwen2.5-72B-Instruct',
      'deepseek-ai/DeepSeek-V3',
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    hint: '需要海外网络环境',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    modelOptions: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  },
  {
    id: 'anthropic',
    label: 'Claude',
    hint: 'Anthropic 官方接口，浏览器直连需要海外网络',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-4-5',
    modelOptions: ['claude-sonnet-4-5', 'claude-haiku-4-5'],
  },
  {
    id: 'gemini',
    label: 'Gemini',
    hint: 'Google AI Studio 的 Key，浏览器直连',
    kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    model: 'gemini-2.0-flash',
    modelOptions: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    hint: '一个 Key 调多家模型',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
    modelOptions: ['openai/gpt-4o-mini', 'anthropic/claude-sonnet-4.5', 'google/gemini-2.5-flash'],
  },
  {
    id: 'groq',
    label: 'Groq',
    hint: '速度极快，免费额度适合试水',
    kind: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    modelOptions: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  },
  {
    id: 'custom',
    label: '自定义',
    hint: '任何 OpenAI 兼容的 /chat/completions 地址',
    kind: 'openai',
    baseUrl: '',
    model: '',
    modelOptions: [],
  },
];

export interface AsrPreset {
  id: string;
  label: string;
  hint: string;
  baseUrl: string;
  model: string;
  modelOptions: string[];
}

export const ASR_PRESETS: AsrPreset[] = [
  {
    id: 'groq',
    label: 'Groq Whisper',
    hint: '免费额度慷慨，速度快，适合课堂连续识别',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'whisper-large-v3-turbo',
    modelOptions: ['whisper-large-v3-turbo', 'whisper-large-v3'],
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SenseVoice',
    hint: '国内直连，中文好，价格低',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'FunAudioLLM/SenseVoiceSmall',
    modelOptions: ['FunAudioLLM/SenseVoiceSmall', 'TeleAI/TeleSpeechASR'],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    hint: 'gpt-4o-mini-transcribe 更便宜，whisper-1 支持时间轴',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini-transcribe',
    modelOptions: ['gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'whisper-1'],
  },
  {
    id: 'custom',
    label: '自定义',
    hint: '任何兼容 /audio/transcriptions 的服务',
    baseUrl: '',
    model: '',
    modelOptions: [],
  },
];

export function newLlmProvider(preset: LlmPreset): LlmProvider {
  return {
    id: `llm_${Math.random().toString(36).slice(2, 9)}`,
    name: preset.label,
    kind: preset.kind,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.model,
  };
}

export function newAsrProvider(preset: AsrPreset): AsrProvider {
  return {
    id: `asr_${Math.random().toString(36).slice(2, 9)}`,
    name: preset.label,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.model,
  };
}
