import { useMemo, useState } from 'react';
import { useApp } from '../App';
import { Icon, LogoMark } from '../components/Icon';
import { EmptyState } from '../components/ui';
import { StartSheet } from '../components/StartSheet';
import { findAsr, findLlm, hasLlm, TARGET_LANG_LABEL } from '../lib/settings';
import { formatDuration, formatSize, relativeDay } from '../lib/util';
import type { Session } from '../types';

function SessionCard({ session, onClick }: { session: Session; onClick: () => void }) {
  const date = new Date(session.startedAt);
  const qaCount = session.qa.filter((q) => q.answer).length;
  return (
    <button className="session-card" onClick={onClick}>
      <div className="session-card__date">
        <span className="session-card__day">{date.getDate()}</span>
        <span className="session-card__month">{date.getMonth() + 1}月</span>
      </div>
      <div className="session-card__main">
        <div className="session-card__title-row">
          <h3>{session.courseName}</h3>
          <span className="session-card__time">{relativeDay(session.startedAt)}</span>
        </div>
        <p className="session-card__meta">
          {formatDuration(session.durationMs)} · {session.rowCount} 句
          {session.audioSize ? ` · ${formatSize(session.audioSize)}` : ''}
        </p>
        <div className="badge-row">
          {session.summary && <span className="badge badge--teal">总结</span>}
          {session.refinedText && <span className="badge badge--blue">精修</span>}
          {qaCount > 0 && <span className="badge">问答 {qaCount}</span>}
          {session.audioSize ? <span className="badge">录音</span> : null}
        </div>
      </div>
      <Icon name="chevron-right" size={18} className="session-card__arrow" />
    </button>
  );
}

export function Home() {
  const { sessions, settings, navigate } = useApp();
  const [startOpen, setStartOpen] = useState(false);
  const [installTip, setInstallTip] = useState(() => {
    if (localStorage.getItem('ce-install-tip') === 'off') return false;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return isIOS && !standalone;
  });

  const stats = useMemo(() => {
    const totalMs = sessions.reduce((n, s) => n + s.durationMs, 0);
    const totalQa = sessions.reduce((n, s) => n + s.qa.filter((q) => q.answer).length, 0);
    return { count: sessions.length, totalMs, totalQa };
  }, [sessions]);

  const asr = findAsr(settings, settings.routing.asr);
  const qaProvider = findLlm(settings, settings.routing.qa);
  const asrLabel =
    settings.asr.engine === 'system' ? '系统识别（实验）' : asr ? `${asr.name}` : '未配置';
  const qaOk = hasLlm(settings, settings.routing.qa);

  return (
    <div className="page page--home">
      <header className="home-head">
        <div className="home-head__brand">
          <LogoMark size={38} />
          <div>
            <span className="home-head__name">课堂回声</span>
            <span className="home-head__tag">ClassEcho Web</span>
          </div>
        </div>
        <button className="icon-btn icon-btn--glass" onClick={() => navigate('/settings')} aria-label="设置">
          <Icon name="settings" size={20} />
        </button>
      </header>

      <section className="hero">
        <div className="hero__text">
          <p className="hero__eyebrow">今天的课，听起来轻松一点</p>
          <h1>
            把课听清楚
            <br />
            把问题答出来
          </h1>
          <p className="hero__desc">实时字幕、双语翻译、老师一提问就给出参考答案。</p>
        </div>
        <button className="btn btn--white btn--hero" onClick={() => setStartOpen(true)}>
          <span className="btn__icon">
            <Icon name="mic" size={19} />
          </span>
          开始一节课
        </button>
        <div className="hero__wave" aria-hidden="true">
          {Array.from({ length: 24 }).map((_, i) => (
            <span key={i} style={{ ['--i' as string]: i }} />
          ))}
        </div>
      </section>

      <section className="stat-row">
        <div className="stat">
          <strong>{stats.count}</strong>
          <span>节课</span>
        </div>
        <div className="stat">
          <strong>{stats.totalMs >= 3600000 ? (stats.totalMs / 3600000).toFixed(1) : Math.round(stats.totalMs / 60000)}</strong>
          <span>{stats.totalMs >= 3600000 ? '小时' : '分钟'}</span>
        </div>
        <div className="stat">
          <strong>{stats.totalQa}</strong>
          <span>次问答</span>
        </div>
      </section>

      <section className="config-card">
        <div className="config-card__head">
          <h2>上课配置</h2>
          <button className="link-btn" onClick={() => navigate('/settings')}>
            调整 <Icon name="chevron-right" size={13} />
          </button>
        </div>
        <button className="config-row" onClick={() => navigate('/settings')}>
          <span className="config-row__icon config-row__icon--teal">
            <Icon name="wave" size={18} />
          </span>
          <span className="config-row__label">语音识别</span>
          <span className={`config-row__value ${settings.asr.engine === 'system' || asr?.apiKey ? '' : 'is-warn'}`}>
            {asrLabel}
          </span>
        </button>
        <button className="config-row" onClick={() => navigate('/settings')}>
          <span className="config-row__icon config-row__icon--blue">
            <Icon name="sparkles" size={18} />
          </span>
          <span className="config-row__label">自动答题</span>
          <span className={`config-row__value ${qaOk ? '' : 'is-warn'}`}>{qaOk ? qaProvider?.name : '未配置 Key'}</span>
        </button>
        <button className="config-row" onClick={() => navigate('/settings')}>
          <span className="config-row__icon config-row__icon--mint">
            <Icon name="translate" size={18} />
          </span>
          <span className="config-row__label">实时翻译</span>
          <span className="config-row__value">
            {settings.translation.enabled ? TARGET_LANG_LABEL[settings.translation.target] : '关闭'}
          </span>
        </button>
      </section>

      {installTip && (
        <div className="tip-card">
          <Icon name="info" size={18} />
          <div>
            <strong>添加到主屏幕，用起来像 App</strong>
            <p>Safari 里点底部「分享」→「添加到主屏幕」，下次从桌面直接打开。</p>
          </div>
          <button
            className="icon-btn"
            aria-label="关闭提示"
            onClick={() => {
              localStorage.setItem('ce-install-tip', 'off');
              setInstallTip(false);
            }}
          >
            <Icon name="x" size={16} />
          </button>
        </div>
      )}

      <section className="sessions">
        <div className="section-head">
          <h2>我的课堂</h2>
          {sessions.length > 0 && <span className="section-head__count">{sessions.length}</span>}
        </div>
        {sessions.length === 0 ? (
          <EmptyState
            icon="book"
            title="还没有课堂记录"
            text="点上面的「开始一节课」，把手机放在前排，字幕会自己滚起来。"
            action={
              <button className="btn btn--primary btn--small" onClick={() => setStartOpen(true)}>
                开始第一节课
              </button>
            }
          />
        ) : (
          <div className="session-list">
            {sessions.map((s) => (
              <SessionCard key={s.id} session={s} onClick={() => navigate(`/session/${s.id}`)} />
            ))}
          </div>
        )}
      </section>

      <p className="home-footnote">
        <Icon name="lock" size={13} /> 录音、转写和课程记录只保存在这台设备的浏览器里
      </p>

      <StartSheet open={startOpen} onClose={() => setStartOpen(false)} />
    </div>
  );
}
