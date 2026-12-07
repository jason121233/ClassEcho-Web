import type { LlmProvider } from '../types';
import { redactSecrets } from './util';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /** 提示模型只输出 JSON。部分兼容服务不支持 response_format，所以只作为提示词之外的软约束。 */
  json?: boolean;
}

const DEFAULT_TIMEOUT = 90_000;

export class LlmError extends Error {
  status?: number;
  hint?: string;

  constructor(message: string, status?: number, hint?: string) {
    super(redactSecrets(message));
    this.name = 'LlmError';
    this.status = status;
    this.hint = hint;
  }
}

function trimBase(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function openAiChatUrl(baseUrl: string): string {
  const base = trimBase(baseUrl);
  if (/\/chat\/completions$/i.test(base)) return base;
  if (/\/v\d+(beta)?$/i.test(base)) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

function openAiModelsUrl(baseUrl: string): string {
  const base = trimBase(baseUrl);
  if (/\/models$/i.test(base)) return base;
  if (/\/v\d+(beta)?$/i.test(base)) return `${base}/models`;
  return `${base}/v1/models`;
}

function anthropicUrl(baseUrl: string, path: string): string {
  const base = trimBase(baseUrl);
  if (/\/v1$/i.test(base)) return `${base}${path}`;
  return `${base}/v1${path}`;
}

function geminiUrl(baseUrl: string, path: string): string {
  const base = trimBase(baseUrl);
  if (/\/v1beta$/i.test(base)) return `${base}${path}`;
  return `${base}/v1beta${path}`;
}

async function readError(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const json = JSON.parse(text) as {
        error?: { message?: string } | string;
        message?: string;
      };
      if (typeof json.error === 'string') return json.error;
      return json.error?.message ?? json.message ?? text.slice(0, 300);
    } catch {
      return text.slice(0, 300) || `${res.status} ${res.statusText}`;
    }
  } catch {
    return `${res.status} ${res.statusText}`;
  }
}

function hintForStatus(status: number, provider: LlmProvider): string {
  if (status === 401 || status === 403) return 'API Key 无效或没有该模型的权限，请到服务商控制台确认。';
  if (status === 404) return `Base URL 或模型名可能不对：${provider.baseUrl} / ${provider.model}`;
  if (status === 429) return '触发限流或余额不足，请稍后再试或检查账户余额。';
  if (status >= 500) return '服务商返回服务器错误，稍后重试。';
  return '';
}

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  });
}

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('请求超时', 'TimeoutError')), DEFAULT_TIMEOUT);
  const onAbort = () => controller.abort(parent?.reason);
  parent?.addEventListener('abort', onAbort, { once: true });
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', onAbort);
  }
}

function wrapNetworkError(e: unknown): never {
  if (e instanceof DOMException && e.name === 'TimeoutError') {
    throw new LlmError('请求超时。课堂网络不稳或服务商太慢，可以换一个更近的服务商。');
  }
  if (e instanceof DOMException && e.name === 'AbortError') {
    throw e;
  }
  if (e instanceof TypeError) {
    throw new LlmError(
      '浏览器没能连上服务商（网络错误或跨域限制）。检查 Base URL、网络代理；若该服务商不允许浏览器直连，请换 DeepSeek / 通义 / 硅基流动等支持 CORS 的服务。',
    );
  }
  throw e instanceof Error ? e : new Error(String(e));
}

export async function chatComplete(
  provider: LlmProvider,
  messages: ChatMessage[],
  opts: ChatOptions = {},
): Promise<string> {
  if (!provider.baseUrl) throw new LlmError('还没有填写 Base URL。');
  if (!provider.model) throw new LlmError('还没有填写模型名。');

  return withTimeout(async (signal) => {
    try {
      if (provider.kind === 'anthropic') {
        return await anthropicChat(provider, messages, opts, signal);
      }
      if (provider.kind === 'gemini') {
        return await geminiChat(provider, messages, opts, signal);
      }
      return await openAiChat(provider, messages, opts, signal);
    } catch (e) {
      if (e instanceof LlmError) throw e;
      wrapNetworkError(e);
    }
  }, opts.signal);
}

function splitSystem(messages: ChatMessage[]): { system: string; rest: ChatMessage[] } {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const rest = messages.filter((m) => m.role !== 'system');
  return { system, rest };
}

async function openAiChat(
  provider: LlmProvider,
  messages: ChatMessage[],
  opts: ChatOptions,
  signal: AbortSignal,
): Promise<string> {
  const body: Record<string, unknown> = {
    model: provider.model,
    messages,
    temperature: opts.temperature ?? 0.3,
    max_tokens: opts.maxTokens ?? 1024,
  };
  if (opts.json) body.response_format = { type: 'json_object' };

  let res = await postJson(
    openAiChatUrl(provider.baseUrl),
    { Authorization: `Bearer ${provider.apiKey}` },
    body,
    signal,
  );

  // 一些服务（o1 / 新版推理模型、某些兼容网关）不接受 temperature / max_tokens / response_format，
  // 400 时按最小参数重试一次，避免用户因为一个可选字段就用不了。
  if (res.status === 400) {
    const firstError = await readError(res);
    const minimal: Record<string, unknown> = { model: provider.model, messages };
    res = await postJson(
      openAiChatUrl(provider.baseUrl),
      { Authorization: `Bearer ${provider.apiKey}` },
      minimal,
      signal,
    );
    if (!res.ok) {
      const msg = await readError(res);
      throw new LlmError(msg || firstError, res.status, hintForStatus(res.status, provider));
    }
  }

  if (!res.ok) {
    const msg = await readError(res);
    throw new LlmError(msg, res.status, hintForStatus(res.status, provider));
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    error?: { message?: string };
  };
  if (json.error?.message) throw new LlmError(json.error.message);
  const content = json.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) return content.map((p) => p.text ?? '').join('').trim();
  throw new LlmError('模型返回了空内容。');
}

async function anthropicChat(
  provider: LlmProvider,
  messages: ChatMessage[],
  opts: ChatOptions,
  signal: AbortSignal,
): Promise<string> {
  const { system, rest } = splitSystem(messages);
  const res = await postJson(
    anthropicUrl(provider.baseUrl, '/messages'),
    {
      'x-api-key': provider.apiKey,
      'anthropic-version': '2023-06-01',
      // Anthropic 默认拒绝浏览器直连，这个头是官方提供的显式开关。
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    {
      model: provider.model,
      max_tokens: opts.maxTokens ?? 1024,
      temperature: opts.temperature ?? 0.3,
      system: system || undefined,
      messages: rest.map((m) => ({ role: m.role, content: m.content })),
    },
    signal,
  );
  if (!res.ok) {
    const msg = await readError(res);
    throw new LlmError(msg, res.status, hintForStatus(res.status, provider));
  }
  const json = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  return (json.content ?? [])
    .filter((p) => p.type === 'text')
    .map((p) => p.text ?? '')
    .join('')
    .trim();
}

async function geminiChat(
  provider: LlmProvider,
  messages: ChatMessage[],
  opts: ChatOptions,
  signal: AbortSignal,
): Promise<string> {
  const { system, rest } = splitSystem(messages);
  const url = `${geminiUrl(provider.baseUrl, `/models/${encodeURIComponent(provider.model)}:generateContent`)}?key=${encodeURIComponent(provider.apiKey)}`;
  const res = await postJson(
    url,
    {},
    {
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      contents: rest.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        temperature: opts.temperature ?? 0.3,
        maxOutputTokens: opts.maxTokens ?? 1024,
      },
    },
    signal,
  );
  if (!res.ok) {
    const msg = await readError(res);
    throw new LlmError(msg, res.status, hintForStatus(res.status, provider));
  }
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return (json.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();
}

/** 设置页「拉取模型」：尽量拿到服务商的完整模型 ID，避免用户手打错。 */
export async function fetchModels(provider: LlmProvider): Promise<string[]> {
  if (!provider.baseUrl || !provider.apiKey) throw new LlmError('先填 Base URL 和 API Key。');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    let url = '';
    const headers: Record<string, string> = {};
    if (provider.kind === 'anthropic') {
      url = anthropicUrl(provider.baseUrl, '/models');
      headers['x-api-key'] = provider.apiKey;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (provider.kind === 'gemini') {
      url = `${geminiUrl(provider.baseUrl, '/models')}?key=${encodeURIComponent(provider.apiKey)}&pageSize=100`;
    } else {
      url = openAiModelsUrl(provider.baseUrl);
      headers.Authorization = `Bearer ${provider.apiKey}`;
    }
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) {
      const msg = await readError(res);
      throw new LlmError(msg, res.status, hintForStatus(res.status, provider));
    }
    const json = (await res.json()) as {
      data?: Array<{ id?: string; name?: string }>;
      models?: Array<{ name?: string; displayName?: string }>;
    };
    const rawList: string[] = json.data
      ? json.data.map((m) => m.id ?? m.name ?? '')
      : (json.models ?? []).map((m) => m.name ?? '');
    const list = rawList.map((id) => id.replace(/^models\//, '')).filter(Boolean);
    return Array.from(new Set(list)).sort();
  } catch (e) {
    wrapNetworkError(e);
  } finally {
    clearTimeout(timer);
  }
}

/** 从模型输出里抠出第一个 JSON 对象，容忍 ```json 围栏和前后解释。 */
export function extractJson<T = unknown>(raw: string): T | null {
  const trimmed = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(trimmed.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

export function describeLlmError(e: unknown): string {
  if (e instanceof LlmError) return redactSecrets(e.hint ? `${e.message}（${e.hint}）` : e.message);
  if (e instanceof DOMException && e.name === 'AbortError') return '已取消。';
  return redactSecrets(e instanceof Error ? e.message : String(e));
}
