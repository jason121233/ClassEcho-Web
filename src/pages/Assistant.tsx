import { useEffect, useRef, useState } from 'react';
import { useApp } from '../App';
import { Icon } from '../components/Icon';
import { Spinner } from '../components/ui';
import { askAssistant } from '../lib/assistant';
import { clearChat, loadChat, saveChat } from '../lib/db';
import { describeLlmError } from '../lib/llm';
import { findLlm, hasLlm } from '../lib/settings';
import { uid } from '../lib/util';
import type { ChatMessage } from '../types';

const SUGGESTIONS = [
  '帮我总结这节课最可能考的三个点',
  '用更通俗的话解释老师刚讲的概念',
  '把这节课整理成一份复习提纲',
];

export function Assistant() {
  const { settings, sessions, navigate, toast } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [contextId, setContextId] = useState<string>('');
  const [loaded, setLoaded] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadChat().then((list) => {
      setMessages(list);
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (loaded) void saveChat(messages);
  }, [messages, loaded]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  const provider = findLlm(settings, settings.routing.qa);
  const ready = hasLlm(settings, settings.routing.qa);
  const contextSession = sessions.find((s) => s.id === contextId) ?? null;

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    if (!ready || !provider) {
      toast('助手需要大模型 Key，请先到设置里配置。', 'error');
      return;
    }
    const userMsg: ChatMessage = { id: uid('m_'), role: 'user', content: question, at: Date.now() };
    const history = [...messages];
    setMessages([...history, userMsg]);
    setInput('');
    setBusy(true);
    try {
      const answer = await askAssistant(provider, history, question, contextSession);
      setMessages((prev) => [
        ...prev,
        { id: uid('m_'), role: 'assistant', content: answer || '（模型返回了空内容）', at: Date.now() },
      ]);
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        { id: uid('m_'), role: 'assistant', content: describeLlmError(e), at: Date.now(), error: true },
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page page--assistant">
      <header className="assistant-head">
        <div>
          <p className="eyebrow">学习助手</p>
          <h1>接着课堂往下问</h1>
        </div>
        <button
          className="icon-btn"
          aria-label="清空对话"
          onClick={async () => {
            await clearChat();
            setMessages([]);
          }}
        >
          <Icon name="trash" size={19} />
        </button>
      </header>

      <div className="context-bar">
        <Icon name="book" size={15} />
        <span className="context-bar__label">带入课程</span>
        <select value={contextId} onChange={(e) => setContextId(e.target.value)}>
          <option value="">不带课程上下文</option>
          {sessions.slice(0, 20).map((s) => (
            <option key={s.id} value={s.id}>
              {s.courseName}
            </option>
          ))}
        </select>
        {contextSession ? (
          <span className="context-bar__meta">{contextSession.rowCount} 句</span>
        ) : (
          <Icon name="chevron-down" size={13} />
        )}
      </div>

      <div className="chat-scroll" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="chat-empty">
            <div className="chat-empty__icon">
              <Icon name="sparkles" size={26} />
            </div>
            <h2>问点什么？</h2>
            <p>
              可以选一节课带入上下文，也可以直接问学习上的问题。
              {!ready && '（现在还没配置大模型 Key）'}
            </p>
            <div className="suggestion-list">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="suggestion" onClick={() => send(s)} disabled={!ready}>
                  {s}
                </button>
              ))}
            </div>
            {!ready && (
              <button className="btn btn--primary btn--small" onClick={() => navigate('/settings')}>
                去配置 AI 服务
              </button>
            )}
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`bubble-row ${m.role === 'user' ? 'is-user' : ''}`}>
            {m.role === 'assistant' && (
              <span className="bubble-avatar">
                <Icon name="sparkles" size={14} />
              </span>
            )}
            <div className={`bubble ${m.role === 'user' ? 'bubble--user' : ''} ${m.error ? 'bubble--error' : ''}`}>
              {m.content}
            </div>
          </div>
        ))}
        {busy && (
          <div className="bubble-row">
            <span className="bubble-avatar">
              <Icon name="sparkles" size={14} />
            </span>
            <div className="bubble bubble--typing">
              <Spinner size={14} /> 正在想
            </div>
          </div>
        )}
      </div>

      <div className="composer">
        <input
          className="composer__input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={ready ? '问老师刚讲的内容、要一份提纲…' : '先到设置里配置大模型 Key'}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) void send(input);
          }}
          disabled={busy}
        />
        <button className="composer__send" onClick={() => send(input)} disabled={busy || !input.trim() || !ready} aria-label="发送">
          <Icon name="arrow-up" size={20} />
        </button>
      </div>
    </div>
  );
}
