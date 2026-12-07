import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/local/bin/chromium', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto('https://jason121233.github.io/ClassEcho-Web/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
const out = await page.evaluate(async () => {
  const dbs = await indexedDB.databases();
  const open = await new Promise((res, rej) => { const q = indexedDB.open('class-echo-web', 1); q.onsuccess = () => res(q.result); q.onerror = () => rej(String(q.error)); });
  return { dbs, stores: Array.from(open.objectStoreNames), version: open.version };
});
console.log(out);
await browser.close();
