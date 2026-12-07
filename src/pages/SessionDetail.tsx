import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../App';
import { Icon } from '../components/Icon';
import { Dialog, EmptyState, ProgressOverlay, Sheet, Spinner } from '../components/ui';
import { deleteAudio, deleteSession, getAudio } from '../lib/db';
import { buildMarkdown, markdownFileName } from '../lib/export';
import { findAsr, findLlm, TARGET_LANG_LABEL } from '../lib/settings';
import { refineRecording, summarizeLecture } from '../lib/summary';
import { describeLlmError } from '../lib/llm';
import { downloadBlob, formatClock, formatDateTime, formatDuration, formatSize } from '../lib/util';
import type { LectureSummary, Session } from '../types';

type Tab = 'summary' | 'realtime' | 'refined' | 'qa';

function SummaryView({ summary }: { summary: LectureSummary }) {
  const Section = ({ title, items }: { title: string; items: string[] }) =>
    items.length ? (
      <div className="summary-section">
        <h3>{title}</h3>
        <ul>
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <div className="summary">
      {summary.title && <h2 className="summary__title">{summary.title}</h2>}
      <Section title="大纲" items={summary.outline} />
      {summary.keyPoints.length > 0 && (
        <div className="summary-section">
          <h3>关键结论</h3>
          <ul>
            {summary.keyPoints.map((k, i) => (
              <li key={i}>
                {k.timestamp && <span className="summary__ts">{k.timestamp}</span>}
                {k.point}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Section title="公式" items={summary.formulas} />
      <Section title="作业 / 考试范围" items={summary.assignments} />
      <Section title="老师提问" items={summary.questionsAsked} />
      <Section title="未确认内容" items={summary.unclear} />
    </div>
  );
}

export function SessionDetail({ id }: { id: string }) {
  const { sessions, loadSession, saveSession, settings, navigate, toast } = useApp();
  const [session, setSession] = useState<Session | undefined>(() => sessions.find((s) => s.id === id));
  const [tab, setTab] = useState<Tab>('realtime');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDeleteAudio, setConfirmDeleteAudio] = useState(false);
  const [progress, setProgress] = useState<{ title: string; label: string; ratio: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const found = session ?? (await loadSession(id));
      if (!alive) return;
      if (found) {
        setSession(found);
        setRenameValue(found.courseName);
        setTab(found.summary ? 'summary' : found.refinedText ? 'refined' : 'realtime');
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const transcriptText = useMemo(() => {
    if (!session) return '';
    if (tab === 'refined') return session.refinedText ?? '';
    return session.rows.map((r) => r.text).join('\n');
  }, [session, tab]);

  if (!session) {
    return (
      <div className="page">
        <header className="detail-head">
          <button className="icon-btn" onClick={() => navigate('/')} aria-label="返回">
            <Icon name="chevron-left" size={22} />
          </button>
        </header>
        <EmptyState icon="file" title="找不到这节课" text="它可能已经被删除，或者本地数据被浏览器清理了。" />
      </div>
    );
  }

  const save = async (patch: Partial<Session>) => {
    const next = { ...session, ...patch };
    setSession(next);
    await saveSession(next);
  };

  const playAudio = async () => {
    if (audioUrl) return;
    setLoadingAudio(true);
    try {
      const blob = await getAudio(session.id);
      if (!blob) {
        toast('这节课没有保存录音。', 'error');
        return;
      }
      setAudioUrl(URL.createObjectURL(blob));
    } finally {
      setLoadingAudio(false);
    }
  };

  const downloadAudio = async () => {
    const blob = await getAudio(session.id);
    if (!blob) {
      toast('这节课没有保存录音。', 'error');
      return;
    }
    const ext = (session.audioMime ?? blob.type).includes('mp4') ? 'm4a' : 'webm';
    downloadBlob(blob, `${session.courseName}_${session.id.slice(-6)}.${ext}`);
  };

  const doRefine = async () => {
    const asr = findAsr(settings, settings.routing.asr);
    if (!asr?.apiKey) {
      toast('精修需要语音识别 Key，请先到设置里配置。', 'error');
      return;
    }
    const blob = await getAudio(session.id);
    if (!blob) {
      toast('这节课没有录音，无法精修。', 'error');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ title: '云端精修', label: '准备中', ratio: 0.02 });
    try {
      const text = await refineRecording(
        asr,
        blob,
        session.durationMs,
        settings.asr.language,
        (ratio, label) => setProgress({ title: '云端精修', label, ratio }),
        controller.signal,
      );
      await save({ refinedText: text, refinedAt: Date.now() });
      setTab('refined');
      toast('精修完成。', 'success');
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        toast(`精修失败：${e instanceof Error ? e.message : String(e)}`, 'error');
      }
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
  };

  const doSummary = async () => {
    const provider = findLlm(settings, settings.routing.summary);
    if (!provider?.apiKey) {
      toast('生成总结需要大模型 Key，请先到设置里配置。', 'error');
      return;
    }
    const realtime = session.rows.map((r) => r.text).join('\n');
    // 精修偶尔会因识别失败只剩一两句，别让它把整节课的总结能力拖没。
    const text =
      session.refinedText && session.refinedText.length >= realtime.length
        ? session.refinedText
        : realtime;
    if (text.trim().length < 120) {
      toast('转写内容太短，至少 120 字才能生成总结。', 'error');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ title: '生成课程总结', label: '准备中', ratio: 0.02 });
    try {
      const summary = await summarizeLecture(
        provider,
        text,
        (ratio, label) => setProgress({ title: '生成课程总结', label, ratio }),
        controller.signal,
      );
      await save({ summary });
      setTab('summary');
      toast('总结已生成。', 'success');
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        toast(`总结失败：${describeLlmError(e)}`, 'error');
      }
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
  };

  const doExport = () => {
    const md = buildMarkdown(session);
    downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), markdownFileName(session));
    setMenuOpen(false);
  };

  const copyText = async () => {
    const text = tab === 'summary' ? '' : transcriptText;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制到剪贴板。', 'success');
    } catch {
      toast('复制失败，浏览器没给剪贴板权限。', 'error');
    }
  };

  const doRename = async () => {
    const name = renameValue.trim() || '未命名课程';
    await save({ courseName: name.slice(0, 40) });
    setRenameOpen(false);
  };

  const doDelete = async () => {
    await deleteSession(session.id);
    navigate('/');
  };

  const doDeleteAudio = async () => {
    await deleteAudio(session.id);
    await save({ audioSize: undefined, audioMime: undefined });
    setConfirmDeleteAudio(false);
    toast('录音已删除。', 'success');
  };

  const qaCount = session.qa.filter((q) => q.answer).length;

  return (
    <div className="page page--detail">
      <header className="detail-head">
        <button className="icon-btn" onClick={() => navigate('/')} aria-label="返回">
          <Icon name="chevron-left" size={22} />
        </button>
        <div className="detail-head__title">
          <h1>{session.courseName}</h1>
          <p>{formatDateTime(session.startedAt)}</p>
        </div>
        <button className="icon-btn" onClick={() => setMenuOpen(true)} aria-label="更多">
          <Icon name="more" size={22} />
        </button>
      </header>

      <section className="detail-meta">
        <div>
          <strong>{formatDuration(session.durationMs)}</strong>
          <span>时长</span>
        </div>
        <div>
          <strong>{session.rowCount}</strong>
          <span>句字幕</span>
        </div>
        <div>
          <strong>{qaCount}</strong>
          <span>条问答</span>
        </div>
        <div>
          <strong>{session.audioSize ? formatSize(session.audioSize) : '—'}</strong>
          <span>录音</span>
        </div>
      </section>

      <div className="chips">
        <span className="chip">{session.config.asrLabel}</span>
        {session.config.translationEnabled && <span className="chip">译成 {TARGET_LANG_LABEL[session.config.targetLang]}</span>}
        {session.config.recordingEnabled ? <span className="chip">录音</span> : <span className="chip">无录音</span>}
      </div>

      {(session.audioSize || session.refinedText || session.summary) && (
        <div className="audio-block">
          {session.audioSize ? (
            audioUrl ? (
              <audio controls src={audioUrl} className="audio-player" />
            ) : (
              <button className="btn btn--ghost" onClick={playAudio} disabled={loadingAudio}>
                {loadingAudio ? <Spinner size={16} /> : <Icon name="headphones" size={18} />}
                播放录音
              </button>
            )
          ) : null}
          <div className="audio-block__actions">
            {session.audioSize ? (
              <button className="text-btn" onClick={downloadAudio}>
                <Icon name="download" size={15} /> 下载录音
              </button>
            ) : null}
            {session.audioSize ? (
              <button className="text-btn text-btn--danger" onClick={() => setConfirmDeleteAudio(true)}>
                <Icon name="trash" size={15} /> 删除录音
              </button>
            ) : null}
          </div>
        </div>
      )}

      <div className="detail-actions">
        <button className="action-card" onClick={doRefine} disabled={!!progress || !session.audioSize}>
          <span className="action-card__icon action-card__icon--blue">
            <Icon name="wand" size={20} />
          </span>
          <span>
            <strong>{session.refinedText ? '重新精修' : '云端精修'}</strong>
            <small>{session.audioSize ? '把录音重新识别成更准的文字稿' : '需要先有录音'}</small>
          </span>
        </button>
        <button className="action-card" onClick={doSummary} disabled={!!progress}>
          <span className="action-card__icon action-card__icon--teal">
            <Icon name="sparkles" size={20} />
          </span>
          <span>
            <strong>{session.summary ? '重新总结' : '生成总结'}</strong>
            <small>大纲、关键结论、公式、作业</small>
          </span>
        </button>
        <button className="action-card" onClick={doExport}>
          <span className="action-card__icon action-card__icon--mint">
            <Icon name="download" size={20} />
          </span>
          <span>
            <strong>导出 Markdown</strong>
            <small>总结 + 问答 + 全文</small>
          </span>
        </button>
      </div>

      <div className="detail-tabs">
        {(['summary', 'realtime', 'refined', 'qa'] as Tab[]).map((t) => {
          const label =
            t === 'summary' ? '总结' : t === 'realtime' ? '实时稿' : t === 'refined' ? '精修稿' : `问答 ${qaCount}`;
          const disabled = (t === 'summary' && !session.summary) || (t === 'refined' && !session.refinedText);
          return (
            <button
              key={t}
              className={`detail-tab ${tab === t ? 'is-active' : ''}`}
              onClick={() => !disabled && setTab(t)}
              disabled={disabled}
            >
              {label}
            </button>
          );
        })}
      </div>

      <section className="detail-content">
        {tab === 'summary' &&
          (session.summary ? (
            <SummaryView summary={session.summary} />
          ) : (
            <EmptyState
              icon="sparkles"
              title="还没有总结"
              text="用云端大模型把整节课压缩成大纲、关键结论、公式和作业。"
              action={
                <button className="btn btn--primary btn--small" onClick={doSummary}>
                  生成总结
                </button>
              }
            />
          ))}

        {tab === 'realtime' && (
          <>
            <div className="content-toolbar">
              <span>{session.rows.length} 句 · {transcriptText.length} 字</span>
              <button className="text-btn" onClick={copyText}>
                复制全文
              </button>
            </div>
            {session.rows.length === 0 ? (
              <EmptyState icon="wave" title="没有转写内容" text="这节课可能只录了音，或者识别没有启动。" />
            ) : (
              <div className="transcript-list">
                {session.rows.map((row) => (
                  <div className="tr-row" key={row.id}>
                    <span className="tr-time">{formatClock(row.startMs)}</span>
                    <div className="tr-content">
                      <p className="tr-text">{row.text}</p>
                      {row.translation && <p className="tr-trans">{row.translation}</p>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'refined' && (
          <>
            <div className="content-toolbar">
              <span>{session.refinedText?.length ?? 0} 字</span>
              <button className="text-btn" onClick={copyText}>
                复制全文
              </button>
            </div>
            <div className="refined-text">
              {(session.refinedText ?? '').split(/\n+/).filter(Boolean).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          </>
        )}

        {tab === 'qa' && (
          <div className="qa-history">
            {session.qa.length === 0 && <EmptyState icon="sparkles" title="没有课堂问答" text="这节课没有检测到提问，或答题功能没有开启。" />}
            {session.qa.map((qa) => (
              <div className="qa-card" key={qa.id}>
                <div className="qa-card__q">
                  <span className="qa-card__badge">Q</span>
                  <p>{qa.question}</p>
                </div>
                <div className="qa-card__a">
                  <span className="qa-card__badge qa-card__badge--a">A</span>
                  <p>{qa.answer}</p>
                </div>
                <span className="qa-card__time">{formatClock(qa.at - session.startedAt)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="课程操作">
        <div className="menu-list">
          <button className="menu-row" onClick={() => { setMenuOpen(false); setRenameOpen(true); }}>
            <Icon name="edit" size={18} /> 重命名课程
          </button>
          <button className="menu-row" onClick={doExport}>
            <Icon name="download" size={18} /> 导出 Markdown
          </button>
          <button className="menu-row menu-row--danger" onClick={() => { setMenuOpen(false); setConfirmDelete(true); }}>
            <Icon name="trash" size={18} /> 删除整节课
          </button>
        </div>
      </Sheet>

      <Dialog
        open={renameOpen}
        title="重命名课程"
        onClose={() => setRenameOpen(false)}
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setRenameOpen(false)}>取消</button>
            <button className="btn btn--primary" onClick={doRename}>保存</button>
          </>
        }
      >
        <input
          className="field__input field__input--dialog"
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          maxLength={40}
          autoFocus
        />
      </Dialog>

      <Dialog
        open={confirmDelete}
        title="删除整节课？"
        onClose={() => setConfirmDelete(false)}
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setConfirmDelete(false)}>取消</button>
            <button className="btn btn--danger" onClick={doDelete}>删除</button>
          </>
        }
      >
        <p className="dialog__text">转写、总结、问答和录音都会一起删除，无法恢复。</p>
      </Dialog>

      <Dialog
        open={confirmDeleteAudio}
        title="删除录音？"
        onClose={() => setConfirmDeleteAudio(false)}
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setConfirmDeleteAudio(false)}>取消</button>
            <button className="btn btn--danger" onClick={doDeleteAudio}>删除录音</button>
          </>
        }
      >
        <p className="dialog__text">只删除音频文件，字幕、问答和总结会保留。</p>
      </Dialog>

      <ProgressOverlay
        open={!!progress}
        title={progress?.title ?? ''}
        label={progress?.label ?? ''}
        ratio={progress?.ratio ?? 0}
        onCancel={() => abortRef.current?.abort()}
      />
    </div>
  );
}
