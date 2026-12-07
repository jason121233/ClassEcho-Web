import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/local/bin/chromium', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto('https://jason121233.github.io/ClassEcho-Web/', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
const result = await page.evaluate(() => new Promise((resolve, reject) => {
  const q = indexedDB.open('class-echo-web', 1);
  q.onerror = () => reject(String(q.error));
  q.onsuccess = () => {
    const db = q.result;
    const tx = db.transaction('kv', 'readwrite');
    tx.oncomplete = () => resolve('ok');
    tx.onerror = () => reject(String(tx.error));
    tx.objectStore('kv').put({ k: 'probe', v: { at: Date.now() } });
  };
}));
console.log(result);
await browser.close();
