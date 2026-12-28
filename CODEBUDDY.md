# CODEBUDDY.md

This file provides guidance to CodeBuddy Code when working with code in this repository.

## 项目概览

彩铃铺子：零依赖 Node.js（>=18）彩铃试听与下载网站，目前只上架《牛马日常》一首歌。服务端为原生 `node:http`，前端为原生 HTML/CSS/JS 单页，无构建步骤、无第三方运行时依赖。详尽的接口说明与上架新歌步骤见 `README.md`。

## 常用命令

```bash
npm start                 # 启动服务（默认 127.0.0.1:3000）
npm run dev               # node --watch 热重启
PORT=4173 npm start       # 换端口
HOST=0.0.0.0 npm start    # 允许局域网访问
npm test                  # node --test 运行 test/server.test.js
node --test --test-name-pattern="parseRange"   # 只跑单个用例
```

## 架构要点

- `server.js`：全部后端逻辑，导出 `{ createServer, parseRange }`；直接执行时监听端口。
  - 启动时（`createServer` 内）调用 `loadCatalog()` 校验并读取 `data/songs.json`，解析文件路径、大小与 ringtone 配置；歌曲列表缓存在内存，**修改歌曲目录或文件后需要重启服务**。
  - 音频路径相对项目根目录（`ROOT_DIR`），必须通过 `resolveSongFile` 的根目录前缀校验；静态资源仅从 `public/` 提供，禁止路径穿越。
  - 路由：`GET /api/songs`；`GET|HEAD /api/songs/:id/{audio,download,ringtone}`；其余非 `/api/` 路径映射到 `public/`（`/` -> `index.html`）。仅允许 GET/HEAD，其他返回 405。
  - `serveAudio` 统一处理音频：`Accept-Ranges`、单区间 `Range`（206/416，`parseRange` 负责常规/开区间/后缀区间）、下载附件 `Content-Disposition`（`filename*` RFC 5987 中文名 + ASCII fallback）、`download` 标志决定是否加 attachment。ringtone 使用 `audio/mp4` 内容类型、`.m4a` 扩展名；无 ringtone 配置返回 404。
  - 所有响应带 `SECURITY_HEADERS`，CSP 为 `default-src 'self'; style-src 'self'; script-src 'self'...`：**不要添加内联 `<script>`、内联 `style` 属性或 `onclick`，否则会被 CSP 拦截**。
  - 静态缓存策略：`public/assets/` 下 `max-age=86400`，HTML/CSS/JS `no-cache`，API `no-store`，音频 `max-age=3600`。
- `public/index.html` + `styles.css` + `app.js`：单页来电界面（待机/播放/暂停/结束状态机）。
  - `app.js` 启动后请求 `/api/songs`，取第一首歌填充页面（标题、时长、大小、下载链接、ringtone 入口）；HTML 中的默认文案/链接是首屏占位与无 JS 兜底。
  - 波形 `WAVEFORM` 是写死的 48 段数组（由《牛马日常.mp3》RMS 生成），头像字、教程文案也围绕这首歌定制；换歌时需同步修改这些内容。下载链接通过 `data-download` / `data-download-ringtone` 标记，无 ringtone 时禁用对应链接。
  - 样式使用 `prefers-reduced-motion` 处理动效降级；字体为 `assets/fonts/` 下的得意黑 woff2（OFL-1.1，许可证一并保留）。
- `data/songs.json`：歌曲数组，每项必填 `id`（仅小写字母/数字/连字符且唯一）、`title`、`file`；可选 `subtitle`、`tags`、`durationSeconds`、`ringtone: { file, durationSeconds }`。任一校验失败会导致服务启动失败。
- `test/server.test.js`：使用 `node:test` + `node:assert/strict` 和全局 `fetch`；`before` 中通过 `createServer()` 在随机端口启动。测试断言了首页文案（如“彩铃铺子”“来电显示”、备案号、版权行、`29.5 秒`、canonical/OG 域名）、静态资源、安全头和单曲目录，调整这些内容时需同步更新测试。

## 服务器信息

- 服务器 IP：`175.178.196.224`
- 线上源码目录：`/root/ring_music`
- 关联域名：`music.ixriver.com`

## 上架/更换歌曲时的联动点

1. 音频文件放项目内，更新 `data/songs.json`。
2. iPhone 铃声版用 ffmpeg 预剪为 <30 秒（建议 29.5 秒）AAC/M4A（命令见 README）；页面说明分 iOS 26 及以上「文件」分享为铃声与旧版 iOS 库乐队导入两条路径。
3. 同步更新 `public/index.html` 的标题/描述/OG/占位文案与下载链接、`public/app.js` 的 `WAVEFORM` 及定制文案、`test/server.test.js` 中硬编码断言。
