import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:4173/';
const OUT = process.env.OUT ?? '/tmp/shots';
fs.mkdirSync(OUT, { recursive: true });

const settings = {
  schema: 1,
  lang: 'zh',
  onboardingDone: true,
  llmProviders: [
    {
      id: 'llm_test',
      name: 'DeepSeek 测试',
      kind: 'openai',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-test',
      model: 'deepseek-chat',
    },
  ],
  asrProviders: [
    {
      id: 'asr_test',
      name: 'Groq 测试',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'gsk-test',
      model: 'whisper-large-v3-turbo',
    },
  ],
  routing: { qa: 'llm_test', translate: 'llm_test', summary: 'llm_test', asr: 'asr_test' },
  asr: { engine: 'cloud', language: 'zh' },
  translation: { enabled: true, target: 'en', display: 'bilingual' },
  qa: { enabled: true },
  recording: { enabled: true },
};

const asrTexts = [
  '软件生命周期包括需求分析、设计、编码、测试和维护五个阶段。',
  '那它一共包括哪几个阶段？',
  '我们再看下一个概念，耦合和内聚是衡量模块独立性的两个指标。',
  '大家想想，为什么高内聚低耦合更好？',
];

const summaryJson = {
  title: '软件工程基础',
  outline: ['软件生命周期五阶段', '高内聚低耦合'],
  keyPoints: [{ point: '生命周期：需求、设计、编码、测试、维护', timestamp: '00:10' }],
  formulas: [],
  assignments: ['阅读第 3 章'],
  questionsAsked: ['软件生命周期包括哪几个阶段？'],
  unclear: [],
};

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--use-file-for-fake-audio-capture=/tmp/fake-mic.wav',
    '--autoplay-policy=no-user-gesture-required',
    '--no-sandbox',
  ],
});

const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ['microphone'],
  locale: 'zh-CN',
});

const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

let asrIndex = 0;
await page.route('**/audio/transcriptions', async (route) => {
  const text = asrTexts[Math.min(asrIndex, asrTexts.length - 1)];
  asrIndex += 1;
  await new Promise((r) => setTimeout(r, 250));
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ text }),
  });
});

await page.route('**/chat/completions', async (route) => {
  const body = JSON.parse(route.request().postData() ?? '{}');
  const system = body.messages?.[0]?.content ?? '';
  let content = '这是测试回复。';
  if (system.includes('课堂实时答题助手')) {
    content = JSON.stringify({
      is_question: true,
      confidence: 0.88,
      question: '软件生命周期包括哪几个阶段？',
      answer: '需求分析、设计、编码、测试、维护五个阶段，最后还要做运行维护。',
    });
  } else if (system.includes('real-time speech translation')) {
    content = 'The software lifecycle consists of five stages: requirements, design, coding, testing, and maintenance.';
  } else if (system.includes('课堂笔记整理助手')) {
    content = JSON.stringify({
      outline: summaryJson.outline,
      keyPoints: summaryJson.keyPoints,
      formulas: [],
      assignments: summaryJson.assignments,
      questionsAsked: summaryJson.questionsAsked,
      unclear: [],
    });
  } else if (system.includes('课程总结编辑')) {
    content = JSON.stringify(summaryJson);
  }
  await new Promise((r) => setTimeout(r, 300));
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ choices: [{ message: { content } }] }),
  });
});

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/01-onboarding.png`, fullPage: true });

// 通过 IndexedDB 直接写入测试配置，跳过手工填表
await page.evaluate(async (value) => {
  await new Promise((resolve, reject) => {
    const req = indexedDB.open('class-echo-web', 1);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put({ k: 'settings', v: value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}, settings);

await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/02-home.png`, fullPage: true });

await page.getByRole('button', { name: /开始一节课/ }).first().click();
await page.waitForTimeout(450);
await page.screenshot({ path: `${OUT}/03-start-sheet.png` });

await page.getByRole('button', { name: /开始上课/ }).click();
await page.locator('.live').waitFor({ state: 'visible', timeout: 15000 });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/04-live-listening.png` });

// 等假麦克风走出几句 + 一次自动答题
await page.waitForTimeout(18000);
await page.getByRole('button', { name: '暂停' }).click();
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/12-live-paused.png` });
await page.getByRole('button', { name: '继续' }).click();
await page.waitForTimeout(27000);
await page.screenshot({ path: `${OUT}/05-live-qa.png` });
const rowCount = await page.locator('.tr-row').count();
const qaCount = await page.locator('.qa-card').count();

await page.getByRole('button', { name: /结束$/ }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/06-end-dialog.png` });
await page.getByRole('button', { name: /结束并保存/ }).click();
await page.locator('.live').waitFor({ state: 'detached', timeout: 25000 });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/07-detail.png`, fullPage: true });

const refineBtn = page.locator('.action-card', { hasText: '云端精修' });
await refineBtn.click();
await page.getByText('精修完成。').waitFor({ timeout: 90000 });
await page.waitForTimeout(600);
const refinedChars = (await page.locator('.refined-text').innerText()).replace(/\s/g, '').length;
await page.screenshot({ path: `${OUT}/12-refined.png`, fullPage: true });

const summaryBtn = page.locator('.action-card', { hasText: '生成总结' });
if (await summaryBtn.count()) {
  await summaryBtn.first().click();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${OUT}/08-summary.png`, fullPage: true });
}

let exportBytes = 0;
const downloadPromise = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
await page.locator('.action-card', { hasText: '导出 Markdown' }).click();
const download = await downloadPromise;
if (download) {
  const file = await download.path();
  exportBytes = fs.statSync(file).size;
}

await page.locator('.detail-head .icon-btn').first().click();
await page.waitForTimeout(600);
await page.locator('.tabbar__item', { hasText: '助手' }).click();
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/09-assistant.png`, fullPage: true });

await page.locator('.suggestion').first().click();
await page.waitForTimeout(2200);
const assistantReplies = await page.locator('.bubble:not(.bubble--user):not(.bubble--typing)').count();
await page.screenshot({ path: `${OUT}/11-assistant-reply.png` });

await page.locator('.tabbar__item', { hasText: '设置' }).click();
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/10-settings.png`, fullPage: true });

console.log(JSON.stringify({ rowCount, qaCount, asrCalls: asrIndex, refinedChars, assistantReplies, exportBytes, errors }, null, 2));
await browser.close();
