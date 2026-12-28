# 彩铃铺子

一个简单的彩铃试听与下载网站，目前上架 1 首铃声：《牛马日常》。

线上地址：<https://music.ixriver.com/>（备案号：粤ICP备2022100634号-1）。

零依赖，只需要 Node.js 18 及以上版本。

## 功能

- 首屏来电界面：待机时响铃波纹呼吸，接听后按钮、状态和波形同步变化
- 在线试听：基于真实音频振幅生成的波形、进度拖动、暂停 / 继续 / 重播
- 一键下载：首屏、来电卡片和页脚均可下载完整 MP3；iPhone 另提供提前剪好的 29.5 秒铃声版（AAC / M4A，iPhone 铃声最长 30 秒）
- 下载接口强制以中文文件名（如 `牛马日常.mp3`、`牛马日常.m4a`）保存附件
- 音频流支持 HTTP Range 请求，浏览器可拖动进度、断点续播
- iPhone / 安卓设置来电铃声的分组步骤说明（iPhone 区分 iOS 26 及以上与旧版 iOS）
- 移动端、平板、桌面端自适应；支持 `prefers-reduced-motion`
- 下载提示、播放失败提示、加载失败重试

## iPhone 铃声设置

iPhone 来电铃声最长 30 秒，站点提供的 29.5 秒铃声版是 AAC 编码的 M4A（`audio/mp4`）。之前用的 `.m4r` 只是同一个 MP4 容器换了扩展名，但 iOS 的「文件」分享和库乐队对 `.m4r` 支持不稳定，所以统一改为 `.m4a`：

- **iOS 26 及以上**：下载后保存到「文件」（建议存到「我的 iPhone」本地），在「文件」里长按文件 → 分享 → 用作铃声（没有该选项就点「更多」或横向滑动操作行）。系统会跳到 设置 → 声音与触感 → 电话铃声，新铃声出现在列表顶部。
- **iOS 26 以下（如 iOS 18）**：用免费的库乐队（GarageBand）导入同一份 `.m4a`，在「我的乐曲」里长按项目 → 共享 → 电话铃声 → 导出，再选择「将声音用作…」→「标准电话铃声」。
- 若仍要通过 Finder / iTunes 同步，可把 `.m4a` 直接改名成 `.m4r`（内容无需转换）。

## 快速开始

```bash
npm start
```

打开 <http://127.0.0.1:3000>。默认只监听本机，换端口或让手机在同一局域网访问：

```bash
PORT=4173 npm start
HOST=0.0.0.0 PORT=3000 npm start
```

运行测试：

```bash
npm test
```

## 项目结构

```text
.
├── server.js              # 零依赖 Node HTTP 服务：静态资源、歌曲接口、Range 音频流、下载
├── data/songs.json        # 已上架歌曲目录（含 iPhone 铃声版配置）
├── 牛马日常.mp3            # 歌曲原文件
├── 牛马日常-铃声版.m4a      # 提前剪好的 29.5 秒 iPhone 铃声（AAC / M4A）
├── public/
│   ├── index.html         # 单页首页：来电界面、设置方法、页脚下载入口
│   ├── styles.css         # 样式与响应式布局
│   ├── app.js             # 歌曲数据、来电播放器、波形与下载交互
│   └── assets/
│       ├── favicon.svg
│       └── fonts/         # 得意黑 Smiley Sans（OFL-1.1）与许可证文本
└── test/server.test.js    # 接口与 Range 行为测试
```

界面标题字体为得意黑（Smiley Sans），采用 SIL Open Font License 1.1，许可证见 `public/assets/fonts/SmileySans-OFL.txt`。

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/songs` | 返回已上架歌曲列表（含流地址、下载地址、大小、iPhone 铃声版信息等） |
| GET / HEAD | `/api/songs/:id/audio` | MP3 音频流，支持 `Range`，用于试听 |
| GET / HEAD | `/api/songs/:id/download` | 以 `Content-Disposition: attachment` 下载完整 MP3，中文文件名 |
| GET / HEAD | `/api/songs/:id/ringtone` | 下载提前剪好的 iPhone 铃声版 `.m4a`（`audio/mp4`，支持 `Range`） |
| GET | `/*` | `public/` 下的静态文件 |

## 上架新歌

1. 把 MP3 放到项目目录（如 `assets/audio/xxx.mp3`）。
2. 用 ffmpeg 剪一段小于 30 秒的 iPhone 铃声版（建议 29.5 秒，避免刚好 30 秒被 iOS 拒绝，从副歌起点开始，首尾加淡入淡出），AAC 编码输出 `.m4a` 即可：

```bash
ffmpeg -y -ss 117.4 -t 29.5 -i 牛马日常.mp3 \
  -af "afade=t=in:st=0:d=0.05,afade=t=out:st=27.7:d=1.8" \
  -c:a aac -b:a 192k -ar 44100 -ac 2 -movflags +faststart 牛马日常-铃声版.m4a
```

iOS 26 及以上在「文件」里直接分享为铃声、旧版 iOS 的库乐队导入都识别 `.m4a`；只有 Finder / iTunes 同步才需要改名为 `.m4r`。

3. 在 `data/songs.json` 中追加一条记录（`ringtone` 可省略，省略后页面不会显示 iPhone 铃声下载入口）：

```json
{
  "id": "song-id",
  "title": "歌曲名",
  "subtitle": "一句简介",
  "tags": ["标签一", "标签二"],
  "file": "assets/audio/xxx.mp3",
  "durationSeconds": 196,
  "ringtone": {
    "file": "assets/audio/xxx-铃声版.m4a",
    "durationSeconds": 29.5
  }
}
```

4. 重启服务。首屏来电卡片、时长、大小、下载地址和 iPhone 铃声版信息会自动读取列表第一首。

目前页面文案、波形、头像字和教程围绕《牛马日常》定制；上架不同歌曲时，按需调整 `public/index.html`、`public/app.js` 里的波形数据和文案即可。
