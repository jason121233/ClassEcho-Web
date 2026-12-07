import { useEffect, useState } from 'react';
import { useApp } from '../App';
import { Icon } from '../components/Icon';
import { Segmented, Sheet, Spinner, Toggle } from '../components/ui';
import type { DisplayMode, SessionMode, TargetLang } from '../types';
import { hasLlm, MODE_META, TARGET_LANG_LABEL } from '../lib/settings';
import { systemSpeechSupported } from '../lib/asr';

const MODES: SessionMode[] = ['full', 'answer', 'quiet', 'record'];

export function StartSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, updateSettings, startClass, navigate } = useApp();
  const [courseName, setCourseName] = useState('');
  const [mode, setMode] = useState<SessionMode>('full');
  const [target, setTarget] = useState<TargetLang>(settings.translation.target);
  const [display, setDisplay] = useState<DisplayMode>(settings.translation.display);
  const [translationEnabled, setTranslationEnabled] = useState(settings.translation.enabled);
  const [asrEngine, setAsrEngine] = useState(settings.asr.engine);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const sysSupported = systemSpeechSupported();

  useEffect(() => {
    if (!open) return;
    const now = new Date();
    setCourseName((prev) => prev || `${now.getMonth() + 1}月${now.getDate()}日课堂`);
    setMode('full');
    setTarget(settings.translation.target);
    setDisplay(settings.translation.display);
    setTranslationEnabled(settings.translation.enabled);
    setAsrEngine(settings.asr.engine);
    setError('');
  }, [open, settings]);

  const asrProvider = settings.asrProviders.find((p) => p.id === settings.routing.asr);
  const qaReady = hasLlm(settings, settings.routing.qa);
  const translationReady = hasLlm(settings, settings.routing.translate);
  const asrReady = asrEngine === 'system' ? sysSupported : Boolean(asrProvider?.apiKey && asrProvider?.baseUrl && asrProvider?.model);

  const handleStart = async () => {
    setError('');
    setLoading(true);
    try {
      if (asrEngine !== settings.asr.engine) {
        await updateSettings({ ...settings, asr: { ...settings.asr, engine: asrEngine } });
      }
      if (
        translationEnabled !== settings.translation.enabled ||
        target !== settings.translation.target ||
        display !== settings.translation.display
      ) {
        await updateSettings({
          ...settings,
          asr: { ...settings.asr, engine: asrEngine },
          translation: { ...settings.translation, enabled: translationEnabled, target, display },
        });
      }
      await startClass({ courseName, mode });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const translationActive = mode === 'full' && translationEnabled;
  const qaActive = (mode === 'full' || mode === 'answer') && settings.qa.enabled;
  const recordingActive = mode !== 'answer';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="开始一节课"
      subtitle="选一个模式，课堂会自动跑完整条链路"
      full
      footer={
        <div className="start-footer">
          {error && (
            <div className="inline-error">
              <Icon name="alert" size={16} />
              <span>{error}</span>
            </div>
          )}
          <button className="btn btn--primary btn--large" onClick={handleStart} disabled={loading || !asrReady}>
            {loading ? <Spinner size={18} /> : <Icon name="mic" size={19} />}
            {loading ? '正在启动麦克风…' : '开始上课'}
          </button>
          {!asrReady && (
            <p className="start-hint start-hint--warn">
              {asrEngine === 'system' ? '当前浏览器不支持系统识别，请改用云端识别。' : '云端识别还没填 API Key。'}
            </p>
          )}
          <p className="start-hint">
            <Icon name="info" size={13} /> iPhone 需要保持页面在前台、屏幕常亮；息屏或切到别的 App 会中断录音。
          </p>
        </div>
      }
    >
      <div className="start-body">
        <label className="field">
          <span className="field__label">课程名</span>
          <span className="field__input-wrap">
            <input
              className="field__input"
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              placeholder="例如：高等数学 · 泰勒展开"
              maxLength={40}
            />
          </span>
        </label>

        <div className="mode-grid">
          {MODES.map((m) => {
            const meta = MODE_META[m];
            return (
              <button
                key={m}
                className={`mode-card ${mode === m ? 'is-active' : ''}`}
                onClick={() => setMode(m)}
                type="button"
              >
                <span className="mode-card__icon">
                  <Icon name={meta.icon} size={20} />
                </span>
                <span className="mode-card__title">{meta.title}</span>
                <span className="mode-card__desc">{meta.desc}</span>
                {mode === m && (
                  <span className="mode-card__check">
                    <Icon name="check" size={12} />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="settings-block">
          <div className="block-head">
            <span className="block-title">语音识别</span>
            <span className={`mini-status ${asrReady ? 'is-ok' : 'is-bad'}`}>{asrReady ? '就绪' : '未配置'}</span>
          </div>
          <Segmented
            value={asrEngine}
            options={[
              { value: 'cloud', label: '云端识别' },
              { value: 'system', label: '系统识别', disabled: !sysSupported },
            ]}
            onChange={setAsrEngine}
          />
          <p className="block-hint">
            {asrEngine === 'cloud'
              ? `${asrProvider?.name ?? '云端'} · ${asrProvider?.model ?? '未配置'}。逐句上传音频，按服务商价格计费，长课堂更稳。`
              : '免费、低延迟，依赖 Safari / Chrome 自带识别；长课堂可能自动断句，会自动续接。'}
          </p>
        </div>

        <div className={`settings-block ${mode !== 'full' ? 'is-muted' : ''}`}>
          <div className="block-head">
            <span className="block-title">实时翻译</span>
            <Toggle
              checked={translationEnabled && mode === 'full'}
              onChange={(v) => {
                setTranslationEnabled(v);
                if (mode !== 'full' && v) setMode('full');
              }}
              disabled={mode !== 'full'}
              label="实时翻译"
            />
          </div>
          {translationEnabled && mode === 'full' && (
            <>
              <div className="field-row">
                <label className="field field--half">
                  <span className="field__label">译成</span>
                  <select
                    className="field__input field__select"
                    value={target}
                    onChange={(e) => setTarget(e.target.value as TargetLang)}
                  >
                    {Object.entries(TARGET_LANG_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="field field--half">
                  <span className="field__label">显示</span>
                  <Segmented
                    compact
                    value={display}
                    options={[
                      { value: 'source', label: '原文' },
                      { value: 'bilingual', label: '双语' },
                      { value: 'target', label: '译文' },
                    ]}
                    onChange={setDisplay}
                  />
                </div>
              </div>
              {!translationReady && (
                <button className="inline-link" onClick={() => { onClose(); navigate('/settings'); }}>
                  <Icon name="alert" size={14} /> 翻译需要大模型 Key，去配置
                </button>
              )}
            </>
          )}
          {mode !== 'full' && <p className="block-hint">当前模式不翻译；切到「全功能」才能开。</p>}
        </div>

        <div className="start-status">
          <span>
            <Icon name="sparkles" size={14} /> 自动答题 {qaActive ? (qaReady ? '开启' : '缺少 Key') : '关闭'}
          </span>
          <span>
            <Icon name="headphones" size={14} /> 录音 {recordingActive ? '开启' : '关闭'}
          </span>
          <span>
            <Icon name="translate" size={14} /> 翻译 {translationActive ? '开启' : '关闭'}
          </span>
        </div>
      </div>
    </Sheet>
  );
}
