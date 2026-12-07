import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useApp } from '../App';
import { Icon } from '../components/Icon';
import { Dialog, ProgressOverlay, Sheet, Spinner } from '../components/ui';
import type { LiveEngine } from '../lib/live';
import { formatClock } from '../lib/util';
import type { QaEntry, TranscriptRow } from '../types';

function TranscriptLine({
  row,
  display,
  partial,
  pendingTranslation,
}: {
  row: TranscriptRow;
  display: string;
  partial?: boolean;
  pendingTranslation?: boolean;
}) {
  const showSource = display !== 'target' || !row.translation;
  const showTranslation =
    display !== 'source' && Boolean(row.translation) && row.translation!.trim() !== row.text.trim();
  return (
    <div className={`tr-row ${partial ? 'tr-row--partial' : ''}`}>
      <span className="tr-time">{partial ? '···' : formatClock(row.startMs)}</span>
      <div className="tr-content">
        {showSource && <p className={`tr-text ${pendingTranslation ? 'is-pending' : ''}`}>{row.text}</p>}
        {showTranslation && <p className="tr-trans">{row.translation}</p>}
        {partial && <span className="tr-caret" />}
      </div>
    </div>
  );
}

function QaCard({ qa, compact }: { qa: QaEntry; compact?: boolean }) {
  return (
    <div className={`qa-card ${compact ? 'qa-card--compact' : ''}`}>
      <div className="qa-card__q">
        <span className="qa-card__badge">Q</span>
        <p>{qa.question}</p>
      </div>
      {qa.pending ? (
        <div className="qa-card__thinking">
          <Spinner size={15} /> 正在结合上下文思考…
        </div>
      ) : (
        <div className="qa-card__a">
          <span className="qa-card__badge qa-card__badge--a">A</span>
          <p>{qa.answer || '（没有生成答案）'}</p>
        </div>
      )}
    </div>
  );
}

export function LiveScreen({ live }: { live: LiveEngine }) {
  const { endClass, toast } = useApp();
  const snap = useSyncExternalStore(live.subscribe, live.getSnapshot, live.getSnapshot);
  const session = snap.session;
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ending, setEnding] = useState(false);
  const [qaOpen, setQaOpen] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);

  const display = session.config.display;
  const rows = session.rows;
  const latestQa = session.qa.filter((q) => q.pending || q.answer).slice(-1)[0];
  const qaCount = session.qa.filter((q) => q.answer).length;

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(() => {
    if (!autoScroll) return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rows.length, snap.partial, autoScroll]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    setAutoScroll(el.scrollHeight - el.scrollTop - el.clientHeight < 90);
  };

  const doEnd = async () => {
    setConfirmEnd(false);
    setEnding(true);
    try {
      await endClass();
    } catch (e) {
      toast(`结束课堂失败：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setEnding(false);
    }
  };

  const recordOnly = session.config.mode === 'record';

  const partialRow: TranscriptRow | null = snap.partial
    ? { id: '__partial', startMs: snap.elapsedMs, endMs: snap.elapsedMs, text: snap.partial, source: session.config.asrEngine, translation: snap.partialTranslation }
    : null;

  return (
    <div className="live">
      <header className="live-head">
        <div className="live-head__top">
          <div className="live-head__course">
            <span className={`live-dot ${snap.status === 'listening' ? 'is-live' : ''}`} />
            <div>
              <h1>{session.courseName}</h1>
              <p>
                {formatClock(snap.elapsedMs)} · {snap.status === 'paused' ? '已暂停' : recordOnly ? '录音中' : snap.statusText}
              </p>
            </div>
          </div>
          <button className="live-end-btn" onClick={() => setConfirmEnd(true)} disabled={ending}>
            <Icon name="stop" size={14} filled /> 结束
          </button>
        </div>
        <div className="live-meta">
          {!recordOnly && (
            <span className="live-chip">{session.config.asrEngine === 'system' ? '系统识别' : '云端识别'}</span>
          )}
          {session.config.translationEnabled && <span className="live-chip">译成 {session.config.targetLang.toUpperCase()}</span>}
          {session.config.qaEnabled && <span className="live-chip">自动答题</span>}
          {session.config.recordingEnabled && <span className="live-chip live-chip--rec">● 录音</span>}
        </div>
      </header>

      <div className="live-body">
        <div className="subtitle-area" ref={listRef} onScroll={onScroll}>
          {rows.length === 0 && !partialRow && (
            <div className="live-empty">
              <div className="live-empty__pulse">
                <span />
                <span />
                <span />
              </div>
              <h3>{recordOnly ? '正在录音' : '正在听'}</h3>
              <p>
                {recordOnly
                  ? '这节只保存音频，不做识别。下课后可以在课程详情里回放、下载或精修。'
                  : '把手机放在前排，麦克风朝向讲台。第一句话识别出来后会显示在这里。'}
              </p>
            </div>
          )}
          {rows.slice(-400).map((row) => (
            <TranscriptLine key={row.id} row={row} display={display} />
          ))}
          {partialRow && (
            <TranscriptLine
              row={partialRow}
              display={display}
              partial
              pendingTranslation={session.config.translationEnabled && !snap.partialTranslation}
            />
          )}
          {autoScroll ? null : (
            <button
              className="jump-bottom"
              onClick={() => {
                const el = listRef.current;
                if (el) el.scrollTop = el.scrollHeight;
                setAutoScroll(true);
              }}
            >
              <Icon name="chevron-down" size={15} /> 回到最新
            </button>
          )}
        </div>

        {session.config.qaEnabled && (
        <div className="qa-dock">
          <button className="qa-dock__head" onClick={() => setQaOpen(true)}>
            <span className="qa-dock__title">
              <Icon name="sparkles" size={15} /> 课堂问答
              <span className="qa-dock__count">{qaCount}</span>
            </span>
            <span className="qa-dock__action">{latestQa?.pending ? '思考中' : '全部'}</span>
          </button>
          <div className="qa-dock__body">
            {latestQa ? (
              <QaCard qa={latestQa} compact />
            ) : (
              <p className="qa-dock__hint">老师提问时，这里会自动出现一条可以参考的答案。也可以点开查看历史。</p>
            )}
          </div>
        </div>
        )}
      </div>

      <footer className="live-foot">
        <div className="level-meter" aria-hidden="true">
          {Array.from({ length: 18 }).map((_, i) => (
            <span
              key={i}
              className={snap.level * 18 > i ? 'is-on' : ''}
              style={{
                opacity: snap.level > 0.02 ? 1 : 0.4,
                height: snap.level * 18 > i ? 5 + Math.round(Math.abs(Math.sin(i * 1.15)) * 9) : undefined,
              }}
            />
          ))}
        </div>
        <div className="live-controls">
          {snap.status === 'paused' ? (
            <button className="round-btn round-btn--primary" onClick={() => live.resume()} aria-label="继续">
              <Icon name="play" size={22} filled />
            </button>
          ) : (
            <button className="round-btn" onClick={() => live.pause()} aria-label="暂停">
              <Icon name="pause" size={20} filled />
            </button>
          )}
          <div className="live-controls__label">
            {snap.status === 'paused'
              ? '已暂停识别，录音继续'
              : snap.qaBusy
                ? '答题中… 保持前台，屏幕常亮'
                : '保持前台 · 屏幕常亮'}
          </div>
        </div>
      </footer>

      <Sheet open={qaOpen} onClose={() => setQaOpen(false)} title="课堂问答" subtitle={`共 ${qaCount} 条 · 按时间顺序`} full>
        <div className="qa-history">
          {session.qa.length === 0 && <p className="muted">还没有检测到提问。</p>}
          {session.qa.map((qa) => (
            <QaCard key={qa.id} qa={qa} />
          ))}
        </div>
      </Sheet>

      <Dialog
        open={confirmEnd}
        title="结束这节课？"
        onClose={() => setConfirmEnd(false)}
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setConfirmEnd(false)}>
              继续上课
            </button>
            <button className="btn btn--danger" onClick={doEnd}>
              结束并保存
            </button>
          </>
        }
      >
        <p className="dialog__text">
          已经记录 {session.rowCount} 句字幕、{qaCount} 条问答。
          {session.config.recordingEnabled ? '录音会在后台合并保存，课后可以精修和生成总结。' : '本模式没有录音。'}
        </p>
      </Dialog>

      <ProgressOverlay
        open={ending}
        title="正在保存课堂"
        label="收尾最后几句识别、合并录音…最多需要十几秒"
        ratio={0.72}
      />
    </div>
  );
}
