# 课堂回声 · ClassEcho Web

把 Android 版「课堂回声」搬到浏览器里：**实时字幕、双语翻译、老师提问自动给参考答案、课后精修与总结**。iPhone 不用装 App，Safari 打开网页就能用，也可以“添加到主屏幕”当成轻应用。

- 在线使用：<https://jason121233.github.io/ClassEcho-Web/>
- Android 版源码：<https://github.com/jason121233/ClassEcho>
- 纯静态站点，没有开发者后端，也没有账号系统

<p>
  <img src="docs/screenshots/home.png" width="240" alt="首页" />
  <img src="docs/screenshots/detail.png" width="240" alt="课程详情" />
  <img src="docs/screenshots/summary.png" width="240" alt="课程总结" />
</p>

> 这是一个课堂辅助工具，不是学校官方产品。自动答案可能出错，不能作为考试或专业决策依据；录音前请取得必要知情同意。

## 为什么做成 Web 版

Android 版是原生 App，iPhone 用不上，上架 App Store 又要开发者账号、审核和签名维护。Web 版把同一套课堂流程放进浏览器：

- **iPhone / Android / 电脑都能开**：一个 URL，不用安装、不用签名、不用等审核。
- **数据不经过开发者服务器**：录音、字幕、总结存在浏览器 IndexedDB 里；API Key 也只存在本机。
- **可以添加到主屏幕**：Safari 分享 → 添加到主屏幕，打开后接近全屏 App。
- **更新即发布**：推到 GitHub Pages，所有人刷新就是新版本。

代价是浏览器沙箱的限制，见下文“与 Android 版的差异”。

## 现在能做什么

| 能力 | Web 版 | 说明 |
| --- | --- | --- |
| 实时字幕 | ✅ | 云端 ASR 逐句识别（OpenAI 兼容接口），本地 VAD 断句 |
| 双语翻译 | ✅ | 原文 / 译文 / 双语三档，逐句翻译，术语尽量一致 |
| 自动答题 | ✅ | 检测到老师提问后调用大模型，给出可参考的简短答案 |
| 课堂录音 | ✅ | 存在本机 IndexedDB，可回听、下载、删除 |
| 课后精修 | ✅ | 解码录音、按 8 分钟切块重新转写，生成更干净的文稿 |
| 课程总结 | ✅ | 大纲、关键结论、公式、作业/考试范围、老师提问、没听清的点 |
| 导出 | ✅ | Markdown（课程信息 + 总结 + 问答 + 全文） |
| 学习助手 | ✅ | 可带入某节课的上下文继续问 |
| 系统识别兜底 | 🧪 | Safari / Chrome 自带 `webkitSpeechRecognition`，实验性 |
| 离线可用 | 部分 | Service Worker 缓存应用壳；识别和 AI 仍需联网 |
| 锁屏/后台录音 | ❌ | iOS 不允许网页在锁屏或切到别的 App 后继续用麦克风 |

## 第一次使用

1. 用手机浏览器打开上面的网址。建议 Safari 或 Chrome。
2. 按引导选择识别方式：
   - **云端识别（推荐）**：填一个 OpenAI 兼容的语音识别服务。国内网络建议硅基流动 `https://api.siliconflow.cn/v1` + `FunAudioLLM/SenseVoiceSmall`；有海外网络可以用 Groq `https://api.groq.com/openai/v1` + `whisper-large-v3-turbo`。逐句上传，长课堂更稳，按服务商价格计费。
   - **系统识别（实验）**：不填 Key，用浏览器自带识别；免费、低延迟，但长课堂可能自动断开，且不同浏览器效果差异很大。
3. 配置一个大模型 Key（可选）：自动答题、翻译、总结都靠它。默认预置 DeepSeek `https://api.deepseek.com/v1` + `deepseek-chat`，也支持 OpenAI、Anthropic、Gemini 以及任何 OpenAI 兼容网关。
4. 回到首页点「开始一节课」，选模式：
   - **全功能**：录音 + 字幕 + 翻译 + 自动答题
   - **只看答案**：字幕 + 自动答题，不录音、不翻译
   - **静音记录**：录音 + 字幕，不翻译不答题
   - **纯录音**：只保存音频
5. 上课时把手机放在前排，麦克风朝向讲台。**保持页面在前台、屏幕常亮**。
6. 下课后点「结束」，在课程详情里回听、精修、生成总结、导出 Markdown。

### Key 怎么填

设置 → AI 服务 → 添加，或者第一次引导里直接填。字段：

- **接口类型**：OpenAI 兼容 / Anthropic / Gemini
- **Base URL**：例如 `https://api.deepseek.com/v1`、`https://api.groq.com/openai/v1`
- **模型**：例如 `deepseek-chat`、`whisper-large-v3-turbo`
- **API Key**：只保存在本机浏览器

> 建议给 Key 设消费限额，不要用主账号的无限额 Key。浏览器里保存的 Key 是明文，和 Android 版的 Keystore 加密不同。

## iPhone 上的真实限制

这些不是 bug，是 iOS 对网页的限制：

- **锁屏、切到别的 App、接电话**：麦克风会被系统中断，录音和识别会停。回到页面后会自动尝试续接，但中间那段补不回来。
- **屏幕常亮**：页面会请求 Screen Wake Lock；不支持时请手动把自动锁屏调长。
- **后台标签页**：Safari 会降频甚至冻结，实时性会变差。
- **首次授权**：必须 HTTPS + 用户点击后才能开麦克风；GitHub Pages 自带 HTTPS。
- **添加到主屏幕**：iOS 16.4+ 的 Web App 体验更完整；更早版本也能用，但全屏和安全区表现略差。

如果学校要求整节课锁屏录音，请继续用 Android 版，或带一台备用机。

## 隐私与数据

- 没有开发者账号、没有开发者后端、没有统计 SDK。
- 课程、字幕、问答、总结、录音、设置都存在浏览器 **IndexedDB**；早期版本遗留的 `localStorage` 设置只读兼容。
- API Key 存在本机浏览器，**明文**，不会上传到开发者服务器。
- 云端识别时，音频分片直接发给你配置的 ASR 服务商；自动答题、翻译、总结时，相关文本直接发给你配置的大模型服务商。请求不经过开发者。
- 系统识别由浏览器/操作系统提供，音频是否上传取决于 Apple / Google / 浏览器实现。
- Service Worker 只缓存同源应用壳，不缓存跨域 API 请求。
- 设置 → 数据 → 清空全部课堂与设置，可以删除本机数据；卸载/清除网站数据也会删除。

完整说明见 [PRIVACY.md](PRIVACY.md) 和 [DISCLAIMER.md](DISCLAIMER.md)。

## 本地开发

要求 Node.js 18+。

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc -b && vite build，产物在 dist/
npm run preview    # 预览生产构建
```

### 端到端冒烟测试

`tools/smoke.mjs` 用 Playwright 驱动 Chromium，模拟麦克风、拦截 ASR/LLM 请求，跑完“引导 → 开始课堂 → 字幕/翻译/答题 → 暂停 → 结束 → 详情 → 精修 → 总结 → 导出 → 助手”。

```bash
# 需要一个假麦克风 wav：16k 单声道，几秒人声 + 1 秒静音循环
python3 -m http.server 4173 --directory dist &
node tools/smoke.mjs
```

截图默认写到 `/tmp/shots`。脚本里的 `/tmp/fake-mic.wav` 和 `/usr/local/bin/chromium` 是本机路径，换机器时改一下。

### 部署到 GitHub Pages

仓库用 `main` 放源码、`gh-pages` 放构建产物：

```bash
npm run build
cd dist
git init -b gh-pages
git add -A
git commit -m "deploy"
git remote add origin git@github.com:jason121233/ClassEcho-Web.git
git push -f origin gh-pages
```

然后在仓库 Settings → Pages 里把 Source 设为 `gh-pages` 分支根目录。因为用 hash 路由和相对 `base`，不需要 404 重写。

## 目录结构

```
src/
  pages/       首页、实时课堂、课程详情、助手、设置、引导
  components/  弹层、TabBar、服务商编辑、开始课堂面板等
  lib/
    audio.ts   重采样、WAV 编码、能量 VAD、PCM 采集、录音
    asr.ts     云端 ASR 队列、系统识别兜底、连通性测试
    llm.ts     OpenAI / Anthropic / Gemini 适配
    prompts.ts 答题、翻译、总结 Prompt（移植自 Android）
    qaRules.ts 提问判定与去重（移植自 Android）
    live.ts    实时课堂运行时：字幕、翻译队列、答题、落库
    summary.ts MAP/REDUCE 总结、录音精修
    db.ts      IndexedDB：sessions / audio / kv / chat
    export.ts  Markdown 导出
public/
  sw.js        Service Worker
  manifest.webmanifest
  pcm-worklet.js
tools/
  smoke.mjs    Playwright 冒烟测试
```

## 与 Android 版的差异

Web 版复用了 Android 版的提问规则、答题/翻译/总结 Prompt、导出结构和主题色，但不是逐行移植：

- **没有本地离线 ASR**。浏览器里跑 Whisper 模型体积和 iOS WASM/内存限制都不现实，所以主链路是云端 ASR；系统识别只是实验兜底。
- **没有悬浮字幕**。网页不能覆盖别的 App。
- **不能锁屏/后台录音**（iOS 限制）。
- **没有本地大模型**。所有 AI 能力都走用户自己配置的在线服务。
- **数据不互通**。Android 的 Room 数据库和浏览器的 IndexedDB 是两套存储，暂不支持导入导出迁移。
- **系统识别依赖浏览器**。Safari 的 `webkitSpeechRecognition` 行为与 Chrome 不同，长课堂可能断。

## 许可证

代码沿用 Android 版的 [PolyForm Noncommercial License 1.0.0](LICENSE)：源码可见，禁止商业用途。上游 EyeOpener-Translator 的 Apache-2.0 部分见 [NOTICE](NOTICE) 与 [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)。

第三方服务、模型和商标归各自权利人所有；本项目不销售 API、不代充、不提供共享 Key。
