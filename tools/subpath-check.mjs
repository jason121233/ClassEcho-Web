import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/local/bin/chromium', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN' });
const page = await ctx.newPage();
const bad = [];
page.on('response', r => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
page.on('pageerror', e => bad.push(`pageerror ${e.message}`));
await page.goto('http://127.0.0.1:4180/ClassEcho-Web/', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
const manifest = await page.evaluate(async () => {
  const r = await fetch('./manifest.webmanifest');
  return { status: r.status, json: await r.json() };
});
const sw = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? { scope: reg.scope, active: Boolean(reg.active) } : null;
});
// 写配置，验证刷新后 hash 路由和图标
await page.evaluate(async () => {
  const s = { schema: 1, lang: 'zh', onboardingDone: true,
    llmProviders: [{ id: 'l', name: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-x', model: 'deepseek-chat' }],
    asrProviders: [{ id: 'a', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'g', model: 'whisper-large-v3-turbo' }],
    routing: { qa: 'l', translate: 'l', summary: 'l', asr: 'a' }, asr: { engine: 'cloud', language: 'zh' },
    translation: { enabled: true, target: 'en', display: 'bilingual' }, qa: { enabled: true }, recording: { enabled: true } };
  await new Promise((res, rej) => { const q = indexedDB.open('class-echo-web', 1); q.onsuccess = () => { const db = q.result; const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ k: 'settings', v: s }); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }; q.onerror = () => rej(q.error); });
});
await page.goto('http://127.0.0.1:4180/ClassEcho-Web/#/settings', { waitUntil: 'networkidle' });
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(700);
const heading = await page.locator('h1').first().innerText();
const iconOk = await page.evaluate(async () => (await fetch('./icons/icon-192.png')).status);
console.log(JSON.stringify({ manifestStatus: manifest.status, name: manifest.json.name, sw, heading, iconOk, bad }, null, 2));
await page.screenshot({ path: '/tmp/shots/13-subpath-settings.png' });
await browser.close();
