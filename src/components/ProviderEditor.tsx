import { useEffect, useMemo, useState } from 'react';
import type { AsrProvider, LlmProvider, ProviderKind } from '../types';
import { Icon } from './Icon';
import { Field, Segmented, Sheet, Spinner } from './ui';
import { ASR_PRESETS, LLM_PRESETS, newAsrProvider, newLlmProvider } from '../lib/presets';
import { chatComplete, describeLlmError, fetchModels } from '../lib/llm';
import { testAsr } from '../lib/asr';

interface Props {
  open: boolean;
  kind: 'llm' | 'asr';
  initial?: LlmProvider | AsrProvider;
  onClose: () => void;
  onSave: (provider: LlmProvider | AsrProvider) => void;
  onDelete?: () => void;
}

function isLlm(p: LlmProvider | AsrProvider): p is LlmProvider {
  return 'kind' in p;
}

export function ProviderEditor({ open, kind, initial, onClose, onSave, onDelete }: Props) {
  const [draft, setDraft] = useState<LlmProvider | AsrProvider | null>(null);
  const [presetId, setPresetId] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setShowKey(false);
    setModels([]);
    setTestResult(null);
    if (initial) {
      setDraft({ ...initial });
      setPresetId('');
    } else {
      setDraft(null);
      setPresetId('');
    }
  }, [open, initial]);

  const llmPreset = useMemo(() => LLM_PRESETS.find((p) => p.id === presetId), [presetId]);
  const asrPreset = useMemo(() => ASR_PRESETS.find((p) => p.id === presetId), [presetId]);

  const applyPreset = (id: string) => {
    setPresetId(id);
    setTestResult(null);
    if (kind === 'llm') {
      const preset = LLM_PRESETS.find((p) => p.id === id);
      if (!preset) return;
      setDraft(newLlmProvider(preset));
    } else {
      const preset = ASR_PRESETS.find((p) => p.id === id);
      if (!preset) return;
      setDraft(newAsrProvider(preset));
    }
  };

  const patch = (part: Partial<LlmProvider & AsrProvider>) => {
    setDraft((prev) => (prev ? ({ ...prev, ...part } as LlmProvider | AsrProvider) : prev));
    setTestResult(null);
  };

  const doFetchModels = async () => {
    if (!draft || !isLlm(draft)) return;
    setFetching(true);
    try {
      const list = await fetchModels(draft);
      setModels(list);
      setTestResult({ ok: true, text: `拿到 ${list.length} 个模型，可从下面选。` });
    } catch (e) {
      setTestResult({ ok: false, text: describeLlmError(e) });
    } finally {
      setFetching(false);
    }
  };

  const doTest = async () => {
    if (!draft) return;
    setTesting(true);
    setTestResult(null);
    try {
      if (isLlm(draft)) {
        const reply = await chatComplete(
          draft,
          [
            { role: 'system', content: '只回复两个字符：OK' },
            { role: 'user', content: '连通性测试' },
          ],
          { maxTokens: 8, temperature: 0 },
        );
        setTestResult({ ok: true, text: `连接成功，模型回复：${reply.slice(0, 40) || '（空）'}` });
      } else {
        const text = await testAsr(draft);
        setTestResult({
          ok: true,
          text: text ? `连接成功，返回：${text.slice(0, 40)}` : '连接成功（静音返回空文本，属于正常）。',
        });
      }
    } catch (e) {
      setTestResult({ ok: false, text: isLlm(draft) ? describeLlmError(e) : e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  const canSave = Boolean(draft && draft.name.trim() && draft.baseUrl.trim() && draft.model.trim());
  const title = initial ? '编辑服务' : kind === 'llm' ? '添加大模型服务' : '添加语音识别服务';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle={kind === 'llm' ? 'OpenAI 兼容 / Claude / Gemini 都可以' : '任何兼容 /audio/transcriptions 的服务'}
      full
      footer={
        <div className="editor-footer">
          {onDelete ? (
            <button className="btn btn--ghost btn--danger-text" onClick={onDelete}>
              删除
            </button>
          ) : null}
          <button className="btn btn--ghost" onClick={onClose}>
            取消
          </button>
          <button
            className="btn btn--primary"
            disabled={!canSave}
            onClick={() => {
              if (draft) onSave({ ...draft, name: draft.name.trim(), baseUrl: draft.baseUrl.trim(), model: draft.model.trim() });
            }}
          >
            保存
          </button>
        </div>
      }
    >
      <div className="editor-body">
        {!initial && (
          <div className="preset-grid">
            {(kind === 'llm' ? LLM_PRESETS : ASR_PRESETS).map((p) => (
              <button
                key={p.id}
                className={`preset ${presetId === p.id ? 'is-active' : ''}`}
                onClick={() => applyPreset(p.id)}
              >
                <strong>{p.label}</strong>
                <span>{p.hint}</span>
              </button>
            ))}
          </div>
        )}

        {!draft && !initial && <p className="muted editor-hint">先选一个服务商，或者选「自定义」自己填地址。</p>}

        {draft && (
          <>
            <Field
              label="名称"
              value={draft.name}
              onChange={(v) => patch({ name: v })}
              placeholder={kind === 'llm' ? '例如：DeepSeek 主账号' : '例如：Groq 语音'}
            />

            {isLlm(draft) && (
              <div className="field">
                <span className="field__label">协议</span>
                <Segmented
                  compact
                  value={draft.kind}
                  options={[
                    { value: 'openai', label: 'OpenAI 兼容' },
                    { value: 'anthropic', label: 'Claude' },
                    { value: 'gemini', label: 'Gemini' },
                  ]}
                  onChange={(v: ProviderKind) => patch({ kind: v })}
                />
              </div>
            )}

            <Field
              label="Base URL"
              value={draft.baseUrl}
              onChange={(v) => patch({ baseUrl: v })}
              placeholder={isLlm(draft) ? 'https://api.deepseek.com/v1' : 'https://api.groq.com/openai/v1'}
              inputMode="url"
              hint={
                isLlm(draft) && draft.kind === 'anthropic'
                  ? 'Claude 填 https://api.anthropic.com 即可，会自动补 /v1/messages'
                  : isLlm(draft) && draft.kind === 'gemini'
                    ? '填 https://generativelanguage.googleapis.com'
                    : '结尾带不带 /v1 都行，会自动补全'
              }
            />

            <Field
              label="API Key"
              value={draft.apiKey}
              onChange={(v) => patch({ apiKey: v })}
              placeholder={kind === 'llm' ? 'sk-...' : 'gsk_...'}
              type={showKey ? 'text' : 'password'}
              secret
              onToggleSecret={() => setShowKey((v) => !v)}
              hint="只保存在这台设备的 IndexedDB，不会上传到任何中转服务器"
            />

            <Field
              label="模型"
              value={draft.model}
              onChange={(v) => patch({ model: v })}
              placeholder={kind === 'llm' ? 'deepseek-chat' : 'whisper-large-v3-turbo'}
            />

            {isLlm(draft) &&
              (llmPreset?.modelOptions.length || models.length > 0) && (
                <div className="model-picks">
                  {(models.length > 0 ? models.slice(0, 30) : llmPreset?.modelOptions ?? []).map((m) => (
                    <button
                      key={m}
                      className={`model-chip ${draft.model === m ? 'is-active' : ''}`}
                      onClick={() => patch({ model: m })}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}

            {!isLlm(draft) && asrPreset && asrPreset.modelOptions.length > 0 && (
              <div className="model-picks">
                {asrPreset.modelOptions.map((m) => (
                  <button
                    key={m}
                    className={`model-chip ${draft.model === m ? 'is-active' : ''}`}
                    onClick={() => patch({ model: m })}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            <div className="editor-actions">
              {isLlm(draft) && (
                <button className="btn btn--soft btn--small" onClick={doFetchModels} disabled={fetching}>
                  {fetching ? <Spinner size={15} /> : <Icon name="refresh" size={15} />} 拉取模型列表
                </button>
              )}
              <button className="btn btn--soft btn--small" onClick={doTest} disabled={testing}>
                {testing ? <Spinner size={15} /> : <Icon name="check" size={15} />} 测试连接
              </button>
            </div>

            {testResult && (
              <div className={`test-result ${testResult.ok ? 'is-ok' : 'is-bad'}`}>
                <Icon name={testResult.ok ? 'check' : 'alert'} size={15} />
                <span>{testResult.text}</span>
              </div>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
