import type { AsrProvider, LectureSummary, LlmProvider } from '../types';
import { encodeWav, decodeToMono16k, splitPcmBySilence, TARGET_RATE } from './audio';
import { chatComplete, extractJson } from './llm';
import {
  parseSummary,
  summaryMapPrompt,
  summaryReducePrompt,
  SUMMARY_MAP_SYSTEM,
  SUMMARY_REDUCE_SYSTEM,
} from './prompts';

const CHUNK_SIZE = 3000;

function splitChunks(text: string, chunkSize = CHUNK_SIZE): string[] {
  if (text.length <= chunkSize) return [text];
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);
    if (end < text.length) {
      const window = text.slice(start, end);
      const cut = Math.max(
        window.lastIndexOf('\n'),
        window.lastIndexOf('。'),
        window.lastIndexOf('！'),
        window.lastIndexOf('？'),
        window.lastIndexOf('. '),
      );
      if (cut > chunkSize / 2) end = start + cut + 1;
    }
    chunks.push(text.slice(start, end));
    start = end;
  }
  return chunks;
}

function compactPartial(raw: string): string {
  const obj = extractJson<Record<string, unknown>>(raw);
  if (!obj) return raw.slice(0, 1200);
  const list = (v: unknown): string[] =>
    Array.isArray(v) ? v.map((x) => String(x ?? '').trim()).filter(Boolean) : [];
  const keyPoints = Array.isArray(obj.keyPoints)
    ? obj.keyPoints.map((k) =>
        typeof k === 'string'
          ? k
          : `${String((k as { point?: unknown }).point ?? '')}${
              (k as { timestamp?: unknown }).timestamp
                ? ` (${String((k as { timestamp?: unknown }).timestamp)})`
                : ''
            }`,
      )
    : [];
  return JSON.stringify({
    outline: list(obj.outline),
    keyPoints: keyPoints.filter(Boolean),
    formulas: list(obj.formulas),
    assignments: list(obj.assignments),
    questionsAsked: list(obj.questionsAsked),
    unclear: list(obj.unclear),
  });
}

async function reducePartials(
  provider: LlmProvider,
  partials: string[],
  signal?: AbortSignal,
): Promise<string> {
  // 2 小时课程可能有 30+ 个片段，一次塞给模型会超上下文；按 6 个一批先粗合并。
  if (partials.join('').length > 22_000 && partials.length > 1) {
    const batchSize = 6;
    const batches: string[][] = [];
    for (let i = 0; i < partials.length; i += batchSize) batches.push(partials.slice(i, i + batchSize));
    const merged: string[] = [];
    for (const batch of batches) {
      const raw = await chatComplete(
        provider,
        [
          { role: 'system', content: SUMMARY_REDUCE_SYSTEM },
          { role: 'user', content: summaryReducePrompt(batch) },
        ],
        { temperature: 0.1, maxTokens: 4096, signal },
      );
      merged.push(compactPartial(raw));
    }
    return reducePartials(provider, merged, signal);
  }
  return chatComplete(
    provider,
    [
      { role: 'system', content: SUMMARY_REDUCE_SYSTEM },
      { role: 'user', content: summaryReducePrompt(partials) },
    ],
    { temperature: 0.1, maxTokens: 4096, signal },
  );
}

/** 课程总结：Map（逐段抽取）→ Reduce（合并去重）。只把转写稿发给用户自己配置的模型。 */
export async function summarizeLecture(
  provider: LlmProvider,
  text: string,
  onProgress?: (ratio: number, label: string) => void,
  signal?: AbortSignal,
): Promise<LectureSummary> {
  const clean = text.trim();
  if (clean.length < 120) throw new Error('转写稿太短，至少 120 字才能生成有意义的总结。');
  const chunks = splitChunks(clean);
  const partials: string[] = [];
  for (let i = 0; i < chunks.length; i += 1) {
    onProgress?.(Math.min(0.7, (i / chunks.length) * 0.7), `整理第 ${i + 1}/${chunks.length} 段`);
    const raw = await chatComplete(
      provider,
      [
        { role: 'system', content: SUMMARY_MAP_SYSTEM },
        { role: 'user', content: summaryMapPrompt(chunks[i], i, chunks.length) },
      ],
      { temperature: 0.1, maxTokens: 1800, signal },
    );
    partials.push(compactPartial(raw));
  }
  onProgress?.(0.75, '合并课程总结');
  const finalRaw = await reducePartials(provider, partials, signal);
  onProgress?.(0.96, '解析结果');
  const summary = parseSummary(finalRaw);
  if (!summary) {
    throw new Error('模型没有返回可解析的总结 JSON，可以重试一次或换一个模型。');
  }
  onProgress?.(1, '完成');
  return summary;
}

/** 课后精修：把录音解码成 16k 单声道，按静音切块后逐块转写。 */
export async function refineRecording(
  asr: AsrProvider,
  blob: Blob,
  durationMs: number,
  language: 'zh' | 'en' | 'auto',
  onProgress?: (ratio: number, label: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const { apiKey, baseUrl, model } = asr;
  if (blob.size > 220 * 1024 * 1024) {
    throw new Error('录音超过 220MB，浏览器内存可能不够，建议在电脑上处理或分段导出。');
  }
  if (durationMs > 1000 * 60 * 150) {
    throw new Error('录音超过 2.5 小时，浏览器解码容易内存不足。建议先下载录音，用电脑端处理。');
  }
  onProgress?.(0.02, '解码录音');
  const pcm = await decodeToMono16k(blob);
  const parts = splitPcmBySilence(pcm, 480);
  const texts: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    onProgress?.(0.05 + (i / parts.length) * 0.9, `转写第 ${i + 1}/${parts.length} 段`);
    const wav = encodeWav(parts[i], TARGET_RATE);
    const form = new FormData();
    form.append('file', new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' }), `refine-${i + 1}.wav`);
    form.append('model', model);
    if (language !== 'auto') form.append('language', language);
    form.append('response_format', 'json');
    form.append('temperature', '0');
    const url = /\/audio\/transcriptions$/i.test(baseUrl.trim())
      ? baseUrl.trim()
      : `${baseUrl.trim().replace(/\/+$/, '')}${/\/v\d+(beta)?$/i.test(baseUrl.trim()) ? '' : '/v1'}/audio/transcriptions`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`精修失败（${res.status}）：${text.slice(0, 160)}`);
    }
    const json = (await res.json()) as { text?: string };
    const part = (json.text ?? '').trim();
    if (part) texts.push(part);
  }
  onProgress?.(1, '完成');
  return texts.join('\n\n');
}

export function fallbackSummary(courseName: string, text: string): LectureSummary {
  const sentences = text
    .split(/\n|(?<=[。！？.!?])\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);
  return {
    title: courseName,
    outline: sentences.slice(0, 8),
    keyPoints: [],
    formulas: [],
    assignments: [],
    questionsAsked: [],
    unclear: ['总结生成失败，这里只是按原文截取的大纲。'],
  };
}
