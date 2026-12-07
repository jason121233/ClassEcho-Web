import type { ChatMessage, Session, Settings } from '../types';

/**
 * 本地存储全部走 IndexedDB：
 * - sessions：课程元数据 / 实时稿 / 问答 / 总结
 * - audio：录音 Blob 单独放，列表页不把几十 MB 的音频读进内存
 * - kv：设置
 * - chat：助手对话
 *
 * 没有账号、没有后端，数据只在这台设备的浏览器里。
 */

const DB_NAME = 'class-echo-web';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('sessions')) {
        const store = db.createObjectStore('sessions', { keyPath: 'id' });
        store.createIndex('startedAt', 'startedAt');
      }
      if (!db.objectStoreNames.contains('audio')) {
        db.createObjectStore('audio', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'k' });
      }
      if (!db.objectStoreNames.contains('chat')) {
        db.createObjectStore('chat', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 打开失败'));
  });
  return dbPromise;
}

function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB 操作失败'));
      }),
  );
}

export async function getSetting<T>(key: string): Promise<T | undefined> {
  const row = await tx<{ k: string; v: T } | undefined>('kv', 'readonly', (s) => s.get(key));
  return row?.v;
}

export async function putSetting(key: string, value: unknown): Promise<void> {
  await tx('kv', 'readwrite', (s) => s.put({ k: key, v: value }));
}

export async function saveSettings(settings: Settings): Promise<void> {
  await putSetting('settings', settings);
}

export async function loadSettings(): Promise<Settings | undefined> {
  return getSetting<Settings>('settings');
}

export async function putSession(session: Session): Promise<void> {
  // audio 单独存，session 里不保留 Blob
  const { audio: _audio, ...meta } = session;
  void _audio;
  await tx('sessions', 'readwrite', (s) => s.put(meta));
}

export async function getSession(id: string): Promise<Session | undefined> {
  return tx<Session | undefined>('sessions', 'readonly', (s) => s.get(id));
}

export async function listSessions(): Promise<Session[]> {
  const rows = await tx<Session[]>('sessions', 'readonly', (s) => s.getAll());
  return rows.sort((a, b) => b.startedAt - a.startedAt);
}

export async function deleteSession(id: string): Promise<void> {
  await tx('sessions', 'readwrite', (s) => s.delete(id));
  await tx('audio', 'readwrite', (s) => s.delete(id));
}

export async function putAudio(id: string, blob: Blob): Promise<void> {
  await tx('audio', 'readwrite', (s) => s.put({ id, blob }));
}

export async function getAudio(id: string): Promise<Blob | undefined> {
  const row = await tx<{ id: string; blob: Blob } | undefined>('audio', 'readonly', (s) => s.get(id));
  return row?.blob;
}

export async function deleteAudio(id: string): Promise<void> {
  await tx('audio', 'readwrite', (s) => s.delete(id));
}

export async function loadChat(): Promise<ChatMessage[]> {
  const rows = await tx<{ id: string; messages: ChatMessage[] } | undefined>('chat', 'readonly', (s) =>
    s.get('assistant'),
  );
  return rows?.messages ?? [];
}

export async function saveChat(messages: ChatMessage[]): Promise<void> {
  const trimmed = messages.slice(-100);
  await tx('chat', 'readwrite', (s) => s.put({ id: 'assistant', messages: trimmed }));
}

export async function clearChat(): Promise<void> {
  await tx('chat', 'readwrite', (s) => s.delete('assistant'));
}

export async function clearAllData(): Promise<void> {
  await Promise.all([
    tx('sessions', 'readwrite', (s) => s.clear()),
    tx('audio', 'readwrite', (s) => s.clear()),
    tx('chat', 'readwrite', (s) => s.clear()),
  ]);
}

export async function storageEstimate(): Promise<{ usage: number; quota: number }> {
  if (!navigator.storage?.estimate) return { usage: 0, quota: 0 };
  const e = await navigator.storage.estimate();
  return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
}
