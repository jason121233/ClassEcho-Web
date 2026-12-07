import { chromium } from 'playwright-core';

const URL = 'https://jason121233.github.io/ClassEcho-Web/';
const browser = await chromium.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  args: [
    '--no-sandbox',
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--use-file-for-fake-audio-capture=/tmp/fake-mic.wav',
  ],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ['microphone'],
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const bad = [];
page.on('response', (r) => {
  if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`);
});
page.on('pageerror', (e) => bad.push(`pageerror ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') bad.push(`console ${m.text()}`);
});

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
const title = await page.title();
const manifest = await page.evaluate(async () => {
  const r = await fetch('./manifest.webmanifest');
  return { status: r.status, name: (await r.json()).name };
});
const sw = await page.evaluate(async () => {
  const r = await navigator.serviceWorker.getRegistration();
  return r ? { scope: r.scope, active: Boolean(r.active) } : null;
});
const iconStatus = await page.evaluate(async () => (await fetch('./icons/apple-touch-icon.png')).status);

await page.evaluate((s) => {
  window.__seedDone = false;
  window.__seedError = '';
  const q = indexedDB.open('class-echo-web', 1);
  q.onerror = () => {
    window.__seedError = String(q.error);
    window.__seedDone = true;
  };
  q.onsuccess = () => {
    try {
      const db = q.result;
      const tx = db.transaction('kv', 'readwrite');
      tx.oncomplete = () => {
        window.__seedDone = true;
      };
      tx.onerror = () => {
        window.__seedError = String(tx.error);
        window.__seedDone = true;
      };
      tx.objectStore('kv').put({ k: 'settings', v: s });
    } catch (e) {
      window.__seedError = String(e);
      window.__seedDone = true;
    }
  };
}, {
  schema: 1,
  lang: 'zh',
  onboardingDone: true,
  llmProviders: [
    { id: 'l', name: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-x', model: 'deepseek-chat' },
  ],
  asrProviders: [
    { id: 'a', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'g', model: 'whisper-large-v3-turbo' },
  ],
  routing: { qa: 'l', translate: 'l', summary: 'l', asr: 'a' },
  asr: { engine: 'cloud', language: 'zh' },
  translation: { enabled: true, target: 'en', display: 'bilingual' },
  qa: { enabled: true },
  recording: { enabled: true },
});
await page.waitForFunction(() => window.__seedDone === true, null, { timeout: 10000 });
const seedError = await page.evaluate(() => window.__seedError);
if (seedError) throw new Error(`seed failed: ${seedError}`);

await page.route('**/audio/transcriptions', (route) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: '这是一句线上冒烟测试字幕。' }) }),
);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(700);
await page.getByRole('button', { name: /开始一节课/ }).first().click();
await page.waitForTimeout(400);
await page.getByRole('button', { name: /开始上课/ }).click();
await page.locator('.live').waitFor({ state: 'visible', timeout: 15000 });
await page.waitForTimeout(7000);
const rows = await page.locator('.tr-row').count();
await page.screenshot({ path: '/tmp/shots/14-prod-live.png' });
console.log(JSON.stringify({ title, manifest, sw, iconStatus, rows, bad }, null, 2));
await browser.close();
