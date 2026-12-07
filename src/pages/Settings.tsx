import { useEffect, useState } from 'react';
import { useApp } from '../App';
import { Icon, LogoMark } from '../components/Icon';
import { Dialog, Segmented, Toggle } from '../components/ui';
import { ProviderEditor } from '../components/ProviderEditor';
import { clearAllData, clearChat, storageEstimate } from '../lib/db';
import { defaultSettings, hasLlm, TARGET_LANG_LABEL } from '../lib/settings';
import { formatSize } from '../lib/util';
import type { AsrProvider, LlmProvider, Settings } from '../types';

const REPO_URL = 'https://github.com/jason121233/ClassEcho-Web';

export function SettingsPage() {
  const { settings, updateSettings, toast } = useApp();
  const [editor, setEditor] = useState<{ kind: 'llm' | 'asr'; initial?: LlmProvider | AsrProvider } | null>(null);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'llm' | 'asr'; id: string; name: string } | null>(null);

  useEffect(() => {
    storageEstimate().then(setStorage).catch(() => setStorage(null));
  }, []);

  const patch = async (part: Partial<Settings>) => {
    await updateSettings({ ...settings, ...part });
  };

  const saveProvider = async (provider: LlmProvider | AsrProvider) => {
    if (!editor) return;
    if (editor.kind === 'llm') {
      const p = provider as LlmProvider;
      const exists = settings.llmProviders.some((x) => x.id === p.id);
      const llmProviders = exists
        ? settings.llmProviders.map((x) => (x.id === p.id ? p : x))
        : [...settings.llmProviders, p];
      const routing = { ...settings.routing };
      if (!routing.qa) routing.qa = p.id;
      if (!routing.translate) routing.translate = p.id;
      if (!routing.summary) routing.summary = p.id;
      await patch({ llmProviders, routing });
    } else {
      const p = provider as AsrProvider;
      const exists = settings.asrProviders.some((x) => x.id === p.id);
      const asrProviders = exists
        ? settings.asrProviders.map((x) => (x.id === p.id ? p : x))
        : [...settings.asrProviders, p];
      const routing = { ...settings.routing, asr: settings.routing.asr || p.id };
      await patch({ asrProviders, routing });
    }
    setEditor(null);
    toast('已保存。', 'success');
  };

  const doDelete = async () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === 'llm') {
      const llmProviders = settings.llmProviders.filter((p) => p.id !== deleteTarget.id);
      const routing = { ...settings.routing };
      (['qa', 'translate', 'summary'] as const).forEach((key) => {
        if (routing[key] === deleteTarget.id) routing[key] = llmProviders[0]?.id ?? '';
      });
      await patch({ llmProviders, routing });
    } else {
      const asrProviders = settings.asrProviders.filter((p) => p.id !== deleteTarget.id);
      const routing = { ...settings.routing };
      if (routing.asr === deleteTarget.id) routing.asr = asrProviders[0]?.id ?? '';
      await patch({ asrProviders, routing });
    }
    setDeleteTarget(null);
    setEditor(null);
    toast('已删除。', 'success');
  };

  const qaReady = hasLlm(settings, settings.routing.qa);

  return (
    <div className="page page--settings">
      <header className="settings-head">
        <p className="eyebrow">设置</p>
        <h1>把课堂调到顺手</h1>
      </header>

      <section className="settings-section">
        <div className="section-head">
          <h2>AI 服务</h2>
          <button className="link-btn" onClick={() => setEditor({ kind: 'llm' })}>
            <Icon name="plus" size={14} /> 添加
          </button>
        </div>
        <div className="settings-card">
          {settings.llmProviders.length === 0 && <p className="muted card-empty">还没有大模型服务。</p>}
          {settings.llmProviders.map((p) => {
            const ready = Boolean(p.apiKey && p.baseUrl && p.model);
            return (
              <button key={p.id} className="provider-row" onClick={() => setEditor({ kind: 'llm', initial: p })}>
                <span className={`provider-icon provider-icon--${p.kind}`}>
                  <Icon name="sparkles" size={17} />
                </span>
                <span className="provider-main">
                  <strong>{p.name}</strong>
                  <small>{p.model || '未填模型'}</small>
                </span>
                <span className={`mini-status ${ready ? 'is-ok' : 'is-bad'}`}>{ready ? '已配置' : '缺 Key'}</span>
                <Icon name="chevron-right" size={16} />
              </button>
            );
          })}
        </div>
        <p className="settings-note">
          Key 只保存在本机浏览器。课堂文本会直接发给你选的服务商，开发者不运营中转服务器。
        </p>

        <div className="settings-label">功能分配</div>
        <div className="settings-card">
          <div className="select-row">
            <span>自动答题</span>
            <select
              value={settings.routing.qa}
              onChange={(e) => patch({ routing: { ...settings.routing, qa: e.target.value } })}
            >
              {settings.llmProviders.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="select-row">
            <span>实时翻译</span>
            <select
              value={settings.routing.translate}
              onChange={(e) => patch({ routing: { ...settings.routing, translate: e.target.value } })}
            >
              {settings.llmProviders.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="select-row">
            <span>课程总结</span>
            <select
              value={settings.routing.summary}
              onChange={(e) => patch({ routing: { ...settings.routing, summary: e.target.value } })}
            >
              {settings.llmProviders.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        {!qaReady && (
          <p className="settings-note is-warn">
            <Icon name="alert" size={14} /> 还没配好可用的 Key，自动答题不会工作。
          </p>
        )}
      </section>

      <section className="settings-section">
        <div className="section-head">
          <h2>语音识别</h2>
        </div>
        <Segmented
          value={settings.asr.engine}
          options={[
            { value: 'cloud', label: '云端识别' },
            { value: 'system', label: '系统识别（实验）' },
          ]}
          onChange={(engine) => patch({ asr: { ...settings.asr, engine } })}
        />
        <p className="settings-note">
          云端识别逐句上传，稳、适合长课堂，按服务商价格计费；系统识别免费、低延迟，但长课堂可能自动断开，且依赖
          Safari / Chrome 自带服务。
        </p>
        <div className="settings-label">云端服务</div>
        <div className="settings-card">
          {settings.asrProviders.length === 0 && <p className="muted card-empty">还没有语音识别服务。</p>}
          {settings.asrProviders.map((p) => {
            const ready = Boolean(p.apiKey && p.baseUrl && p.model);
            return (
              <button key={p.id} className="provider-row" onClick={() => setEditor({ kind: 'asr', initial: p })}>
                <span className="provider-icon provider-icon--asr">
                  <Icon name="wave" size={17} />
                </span>
                <span className="provider-main">
                  <strong>{p.name}</strong>
                  <small>{p.model || '未填模型'}</small>
                </span>
                <span className={`mini-status ${ready ? 'is-ok' : 'is-bad'}`}>{ready ? '已配置' : '缺 Key'}</span>
                <Icon name="chevron-right" size={16} />
              </button>
            );
          })}
          <button className="add-row" onClick={() => setEditor({ kind: 'asr' })}>
            <Icon name="plus" size={16} /> 添加语音识别服务
          </button>
        </div>
        <div className="settings-card">
          <div className="select-row">
            <span>识别语言</span>
            <select
              value={settings.asr.language}
              onChange={(e) => patch({ asr: { ...settings.asr, language: e.target.value as 'zh' | 'en' | 'auto' } })}
            >
              <option value="zh">中文 / 中英混说</option>
              <option value="en">English</option>
              <option value="auto">自动检测</option>
            </select>
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="section-head">
          <h2>课堂默认</h2>
        </div>
        <div className="settings-card">
          <div className="toggle-row">
            <div>
              <strong>实时翻译</strong>
              <small>开始课堂时默认打开</small>
            </div>
            <Toggle
              checked={settings.translation.enabled}
              onChange={(v) => patch({ translation: { ...settings.translation, enabled: v } })}
              label="实时翻译"
            />
          </div>
          <div className="select-row">
            <span>译成</span>
            <select
              value={settings.translation.target}
              onChange={(e) =>
                patch({
                  translation: { ...settings.translation, target: e.target.value as Settings['translation']['target'] },
                })
              }
            >
              {Object.entries(TARGET_LANG_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="select-row">
            <span>显示方式</span>
            <select
              value={settings.translation.display}
              onChange={(e) =>
                patch({
                  translation: { ...settings.translation, display: e.target.value as Settings['translation']['display'] },
                })
              }
            >
              <option value="source">只显示原文</option>
              <option value="bilingual">原文 + 译文</option>
              <option value="target">只显示译文</option>
            </select>
          </div>
          <div className="toggle-row">
            <div>
              <strong>自动答题</strong>
              <small>检测到老师提问时调用大模型</small>
            </div>
            <Toggle
              checked={settings.qa.enabled}
              onChange={(v) => patch({ qa: { ...settings.qa, enabled: v } })}
              label="自动答题"
            />
          </div>
          <div className="toggle-row">
            <div>
              <strong>保存录音</strong>
              <small>存成 m4a / webm，课后可精修、下载</small>
            </div>
            <Toggle
              checked={settings.recording.enabled}
              onChange={(v) => patch({ recording: { ...settings.recording, enabled: v } })}
              label="保存录音"
            />
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="section-head">
          <h2>数据</h2>
        </div>
        <div className="settings-card">
          <div className="select-row">
            <span>本机占用</span>
            <span className="muted">
              {storage ? `${formatSize(storage.usage)}${storage.quota ? ` / ${formatSize(storage.quota)}` : ''}` : '—'}
            </span>
          </div>
          <button
            className="menu-row"
            onClick={async () => {
              await clearChat();
              toast('助手对话已清空。', 'success');
            }}
          >
            <Icon name="trash" size={17} /> 清空助手对话
          </button>
          <button className="menu-row menu-row--danger" onClick={() => setClearOpen(true)}>
            <Icon name="alert" size={17} /> 清空全部课堂与设置
          </button>
        </div>
      </section>

      <section className="settings-section">
        <div className="section-head">
          <h2>关于</h2>
        </div>
        <div className="settings-card about-card">
          <div className="about-brand">
            <LogoMark size={42} />
            <div>
              <strong>课堂回声 · Web 版</strong>
              <small>v1.0.0 · 与 Android 版同源思路</small>
            </div>
          </div>
          <p>
            手机浏览器里的实时字幕、双语翻译、课堂问答和课后总结。iPhone 不需要装 App，Safari 打开即可，也可以添加到主屏幕。
          </p>
          <a className="menu-row" href={REPO_URL} target="_blank" rel="noreferrer">
            <Icon name="globe" size={17} /> GitHub 源码与说明
          </a>
          <details className="about-details">
            <summary>隐私与数据流向</summary>
            <p>没有账号、没有后端。API Key、录音、转写、总结都存在浏览器 IndexedDB 里。</p>
            <p>
              开启云端识别时，每一句音频会直连你配置的服务商；自动答题、翻译、总结会把对应文本直连你配置的大模型。
              开发者不经过、不保存这些内容。
            </p>
            <p>清理浏览器数据、卸载主屏幕图标或在无痕模式使用，都可能让本地记录消失。</p>
          </details>
          <details className="about-details">
            <summary>iPhone 使用限制</summary>
            <p>
              iOS 不允许网页在锁屏或切到后台后继续录音。上课时要保持页面在前台，屏幕会请求常亮；接电话或切 App
              可能中断本句识别，回到页面后会自动续接。
            </p>
          </details>
          <details className="about-details">
            <summary>免责声明</summary>
            <p>
              自动答案由大模型生成，可能出错，不能作为考试、申诉或专业决策依据。云端识别与模型调用产生的费用由你的服务商账户承担。
              本项目源码公开、禁止商业使用。
            </p>
          </details>
        </div>
        <p className="settings-version">课堂回声 Web · 用浏览器做一间安静的教室</p>
      </section>

      <ProviderEditor
        open={!!editor}
        kind={editor?.kind ?? 'llm'}
        initial={editor?.initial}
        onClose={() => setEditor(null)}
        onSave={saveProvider}
        onDelete={
          editor?.initial
            ? () => setDeleteTarget({ kind: editor.kind, id: editor.initial!.id, name: editor.initial!.name })
            : undefined
        }
      />

      <Dialog
        open={!!deleteTarget}
        title={`删除「${deleteTarget?.name ?? ''}」？`}
        onClose={() => setDeleteTarget(null)}
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button className="btn btn--danger" onClick={doDelete}>
              删除
            </button>
          </>
        }
      >
        <p className="dialog__text">服务配置和 Key 会一起删除，已生成的课堂记录不受影响。</p>
      </Dialog>

      <Dialog
        open={clearOpen}
        title="清空全部数据？"
        onClose={() => setClearOpen(false)}
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setClearOpen(false)}>
              取消
            </button>
            <button
              className="btn btn--danger"
              onClick={async () => {
                await clearAllData();
                await updateSettings({ ...defaultSettings(), onboardingDone: false });
                setClearOpen(false);
              }}
            >
              全部清空
            </button>
          </>
        }
      >
        <p className="dialog__text">所有课程、录音、问答、总结、助手对话和 API 配置都会删除，无法恢复。</p>
      </Dialog>
    </div>
  );
}
