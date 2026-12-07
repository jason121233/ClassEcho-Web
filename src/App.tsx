import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, Settings, Toast } from './types';
import { getSession, listSessions, putSession, saveSettings } from './lib/db';
import { loadAppSettings } from './lib/settings';
import { LiveEngine, type StartOptions } from './lib/live';
import { uid } from './lib/util';
import { Home } from './pages/Home';
import { LiveScreen } from './pages/Live';
import { SessionDetail } from './pages/SessionDetail';
import { Assistant } from './pages/Assistant';
import { SettingsPage } from './pages/Settings';
import { Onboarding } from './pages/Onboarding';
import { TabBar } from './components/TabBar';
import { LogoMark } from './components/Icon';
import { ToastHost } from './components/ui';

export type Route =
  | { name: 'home' }
  | { name: 'assistant' }
  | { name: 'settings' }
  | { name: 'session'; id: string };

interface AppApi {
  settings: Settings;
  updateSettings: (next: Settings) => Promise<void>;
  sessions: Session[];
  refreshSessions: () => Promise<void>;
  toast: (text: string, kind?: Toast['kind']) => void;
  startClass: (opts: StartOptions) => Promise<void>;
  endClass: () => Promise<string | null>;
  live: LiveEngine | null;
  navigate: (path: string) => void;
  saveSession: (session: Session) => Promise<void>;
  loadSession: (id: string) => Promise<Session | undefined>;
}

const Ctx = createContext<AppApi | null>(null);

export function useApp(): AppApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp 必须在 App 内使用');
  return ctx;
}

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  if (raw.startsWith('session/')) return { name: 'session', id: decodeURIComponent(raw.slice(8)) };
  if (raw === 'assistant') return { name: 'assistant' };
  if (raw === 'settings') return { name: 'settings' };
  return { name: 'home' };
}

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [live, setLive] = useState<LiveEngine | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [route, setRoute] = useState<Route>(parseHash);
  const [bootError, setBootError] = useState('');

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const item: Toast = { id: uid('t_'), text, kind };
    setToasts((prev) => [...prev.slice(-2), item]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== item.id));
    }, kind === 'error' ? 6000 : 3500);
  }, []);

  const refreshSessions = useCallback(async () => {
    const list = await listSessions();
    setSessions(list);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const loaded = await loadAppSettings();
        // 上次课堂被系统杀掉：把 recording 状态的课标记为已结束，至少保留已识别的文字
        const list = await listSessions();
        for (const s of list) {
          if (s.status === 'recording') {
            s.status = 'review';
            s.endedAt = s.endedAt ?? s.startedAt + s.durationMs;
            await putSession(s);
          }
        }
        setSettings(loaded);
        setSessions(list.map((s) => (s.status === 'recording' ? { ...s, status: 'review' } : s)));
      } catch (e) {
        setBootError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  const updateSettings = useCallback(async (next: Settings) => {
    setSettings(next);
    await saveSettings(next);
  }, []);

  const saveSession = useCallback(async (session: Session) => {
    await putSession(session);
    await refreshSessions();
  }, [refreshSessions]);

  const startClass = useCallback(
    async (opts: StartOptions) => {
      if (!settings) throw new Error('设置还没加载完。');
      const invalid = LiveEngine.validate(settings, opts.mode);
      if (invalid) throw new Error(invalid);
      const engine = await LiveEngine.create(settings, opts, { toast });
      setLive(engine);
    },
    [settings, toast],
  );

  const endClass = useCallback(async () => {
    if (!live) return null;
    const id = await live.stop();
    setLive(null);
    await refreshSessions();
    window.location.hash = `#/session/${id}`;
    return id;
  }, [live, refreshSessions]);

  const navigate = useCallback((path: string) => {
    window.location.hash = path.startsWith('#') ? path : `#${path}`;
    window.scrollTo({ top: 0 });
  }, []);

  const api = useMemo<AppApi | null>(
    () =>
      settings
        ? {
            settings,
            updateSettings,
            sessions,
            refreshSessions,
            toast,
            startClass,
            endClass,
            live,
            navigate,
            saveSession,
            loadSession: getSession,
          }
        : null,
    [settings, updateSettings, sessions, refreshSessions, toast, startClass, endClass, live, navigate, saveSession],
  );

  if (bootError) {
    return (
      <div className="boot">
        <LogoMark size={54} />
        <h1>课堂回声</h1>
        <p>本地数据打不开：{bootError}</p>
        <p className="muted">请确认浏览器没有禁用 IndexedDB（无痕模式可能禁用），然后刷新页面。</p>
      </div>
    );
  }

  if (!api) {
    return (
      <div className="boot">
        <LogoMark size={54} />
        <h1>课堂回声</h1>
        <p className="muted">正在读取本地数据…</p>
      </div>
    );
  }

  if (!settings?.onboardingDone) {
    return (
      <Ctx.Provider value={api}>
        <Onboarding
          onDone={async () => {
            await updateSettings({ ...settings!, onboardingDone: true });
            navigate('/');
          }}
        />
        <ToastHost toasts={toasts} dismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
      </Ctx.Provider>
    );
  }

  const showTabs = !live && (route.name === 'home' || route.name === 'assistant' || route.name === 'settings');

  return (
    <Ctx.Provider value={api}>
      <div className={`app ${showTabs ? 'has-tabbar' : ''}`}>
        {route.name === 'home' && <Home />}
        {route.name === 'assistant' && <Assistant />}
        {route.name === 'settings' && <SettingsPage />}
        {route.name === 'session' && <SessionDetail id={route.id} />}
        {showTabs && <TabBar current={route.name} />}
        {live && <LiveScreen live={live} />}
      </div>
      <ToastHost toasts={toasts} dismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
    </Ctx.Provider>
  );
}
