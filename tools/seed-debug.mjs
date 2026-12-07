import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/local/bin/chromium', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('console', m => console.log('console', m.type(), m.text()));
page.on('pageerror', e => console.log('pageerror', e.message));
page.on('framenavigated', f => console.log('navigated', f.url()));
await page.goto('https://jason121233.github.io/ClassEcho-Web/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
console.log('before', page.url());
try {
  const r = await page.evaluate(() => new Promise((resolve) => {
    console.log('inside promise');
    const q = indexedDB.open('class-echo-web', 1);
    q.onerror = () => resolve('error ' + q.error);
    q.onsuccess = () => {
      console.log('open success');
      const db = q.result;
      const tx = db.transaction('kv', 'readwrite');
      tx.oncomplete = () => { console.log('tx complete'); resolve('ok'); };
      tx.onerror = () => resolve('tx error ' + tx.error);
      tx.objectStore('kv').put({ k: 'probe', v: 1 });
    };
  }));
  console.log('result', r);
} catch (e) { console.log('evaluate error', e.message); }
console.log('after', page.url());
await page.waitForTimeout(2000);
await browser.close();
