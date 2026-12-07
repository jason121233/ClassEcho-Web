import { useState } from 'react';
import { useApp } from '../App';
import { Icon, LogoMark } from '../components/Icon';
import { ProviderEditor } from '../components/ProviderEditor';
import { hasLlm } from '../lib/settings';
import { systemSpeechSupported } from '../lib/asr';
import type { AsrProvider, LlmProvider } from '../types';

export function Onboarding({ onDone }: { onDone: () => Promise<void> }) {
  const { settings, updateSettings, toast } = useApp();
  const [editor, setEditor] = useState<'llm' | 'asr' | null>(null);
  const sys = systemSpeechSupported();
  const llm = settings.llmProviders[0];
  const asr = settings.asrProviders[0];
  const llmReady = hasLlm(settings, settings.routing.qa);
  const asrReady = Boolean(asr?.apiKey && asr?.baseUrl && asr?.model);

  const saveProvider = async (provider: LlmProvider | AsrProvider) => {
    if (editor === 'llm') {
      const p = provider as LlmProvider;
      const exists = settings.llmProviders.some((x) => x.id === p.id);
      const llmProviders = exists ? settings.llmProviders.map((x) => (x.id === p.id ? p : x)) : [...settings.llmProviders, p];
      const routing = { ...settings.routing, qa: p.id, translate: p.id, summary: p.id };
      await updateSettings({ ...settings, llmProviders, routing });
    } else if (editor === 'asr') {
      const p = provider as AsrProvider;
      const exists = settings.asrProviders.some((x) => x.id === p.id);
      const asrProviders = exists ? settings.asrProviders.map((x) => (x.id === p.id ? p : x)) : [...settings.asrProviders, p];
      await updateSettings({ ...settings, asrProviders, routing: { ...settings.routing, asr: p.id } });
    }
    setEditor(null);
    toast('配置已保存。', 'success');
  };

  const finish = async () => {
    const ready = hasLlm(settings, settings.routing.qa);
    await updateSettings({
      ...settings,
      onboardingDone: true,
      qa: { enabled: ready },
      translation: { ...settings.translation, enabled: ready },
    });
    await onDone();
  };

  return (
    <div className="onboarding">
      <div className="onboarding__bg" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>

      <header className="onboarding__head">
        <LogoMark size={46} />
        <div>
          <strong>课堂回声</strong>
          <span>ClassEcho · Web</span>
        </div>
      </header>

      <main className="onboarding__main">
        <section className="onboarding__hero">
          <p className="eyebrow">不用装 App，Safari 打开就能用</p>
          <h1>
            把手机放在桌上
            <br />
            剩下的交给它
          </h1>
          <p className="onboarding__desc">
            实时字幕、双语翻译、老师一提问就给出参考答案；下课后还能精修文字稿、生成课程总结。
          </p>
        </section>

        <section className="onboarding__features">
          <div>
            <Icon name="wave" size={20} />
            <strong>实时字幕</strong>
            <span>中英混说也能跟上</span>
          </div>
          <div>
            <Icon name="translate" size={20} />
            <strong>双语翻译</strong>
            <span>三档显示，术语一致</span>
          </div>
          <div>
            <Icon name="sparkles" size={20} />
            <strong>自动答题</strong>
            <span>结合上下文回答</span>
          </div>
        </section>

        <section className="onboarding__section">
          <div className="onboarding__section-head">
            <span className="step">1</span>
            <div>
              <h2>选择语音识别方式</h2>
              <p>决定字幕从哪里来</p>
            </div>
          </div>
          <div className="choice-list">
            <button
              className={`choice ${settings.asr.engine === 'system' ? 'is-active' : ''}`}
              onClick={() => updateSettings({ ...settings, asr: { ...settings.asr, engine: 'system' } })}
              disabled={!sys}
            >
              <span className="choice__icon">
                <Icon name="mic" size={19} />
              </span>
              <span className="choice__main">
                <strong>系统识别 {sys ? '' : '（不可用）'}</strong>
                <small>免费、低延迟，使用 Safari / Chrome 自带识别；长课堂可能自动断开</small>
              </span>
              <span className="choice__radio">{settings.asr.engine === 'system' && <Icon name="check" size={13} />}</span>
            </button>
            <button
              className={`choice ${settings.asr.engine === 'cloud' ? 'is-active' : ''}`}
              onClick={() => updateSettings({ ...settings, asr: { ...settings.asr, engine: 'cloud' } })}
            >
              <span className="choice__icon choice__icon--blue">
                <Icon name="wave" size={19} />
              </span>
              <span className="choice__main">
                <strong>云端识别</strong>
                <small>逐句上传，稳定适合长课堂，按服务商价格计费</small>
              </span>
              <span className="choice__radio">{settings.asr.engine === 'cloud' && <Icon name="check" size={13} />}</span>
            </button>
          </div>
          {settings.asr.engine === 'cloud' && !asrReady && (
            <button className="config-cta" onClick={() => setEditor('asr')}>
              <Icon name="key" size={17} />
              <span>填写云端识别 Key</span>
              <Icon name="chevron-right" size={15} />
            </button>
          )}
          {settings.asr.engine === 'cloud' && asrReady && (
            <button className="config-cta is-done" onClick={() => setEditor('asr')}>
              <Icon name="check" size={17} />
              <span>{asr?.name} · {asr?.model}</span>
              <Icon name="chevron-right" size={15} />
            </button>
          )}
        </section>

        <section className="onboarding__section">
          <div className="onboarding__section-head">
            <span className="step">2</span>
            <div>
              <h2>配置大模型（可选）</h2>
              <p>自动答题、翻译、总结都靠它</p>
            </div>
          </div>
          <button className={`config-cta ${llmReady ? 'is-done' : ''}`} onClick={() => setEditor('llm')}>
            <Icon name={llmReady ? 'check' : 'key'} size={17} />
            <span>{llmReady ? `${llm?.name} · ${llm?.model}` : '填写 API Key（DeepSeek / 通义 / 硅基流动…）'}</span>
            <Icon name="chevron-right" size={15} />
          </button>
          <p className="onboarding__note">
            不配也能用：只出字幕和录音，不会自动答题、翻译或总结。稍后可以在「设置」里补。
          </p>
        </section>

        <section className="onboarding__warn">
          <Icon name="alert" size={18} />
          <div>
            <strong>iPhone 的限制，先说清楚</strong>
            <p>
              iOS 不允许网页在锁屏或切到别的 App 后继续录音。上课时请保持这个页面在前台，屏幕会请求常亮。
              接电话、切 App 可能中断当前一句，回来后会自动续接。
            </p>
          </div>
        </section>

        <section className="onboarding__privacy">
          <Icon name="shield" size={17} />
          <p>
            没有账号、没有后端。API Key 和课堂数据只存在这台设备的浏览器里；课堂音频只发给你自己配置的服务商。
          </p>
        </section>
      </main>

      <footer className="onboarding__footer">
        <button className="btn btn--primary btn--large" onClick={finish}>
          开始使用
          <Icon name="arrow-right" size={18} />
        </button>
        <p>继续即表示知悉：自动答案可能出错，不能作为考试或专业决策依据。</p>
      </footer>

      <ProviderEditor
        open={!!editor}
        kind={editor ?? 'llm'}
        initial={editor === 'llm' ? settings.llmProviders[0] : settings.asrProviders[0]}
        onClose={() => setEditor(null)}
        onSave={saveProvider}
      />
    </div>
  );
}
