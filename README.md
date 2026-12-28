# 彩铃铺子

一个简单的彩铃试听与下载网站，目前上架 1 首铃声：《牛马日常》。

零依赖，只需要 Node.js 18 及以上版本。

## 功能

- 在线试听：自定义播放器、进度拖动、暂停 / 继续 / 重播
- 一键下载：下载接口强制以中文文件名（如 `牛马日常.mp3`）保存附件
- 音频流支持 HTTP Range 请求，浏览器可拖动进度、断点续播
- 首屏黑胶唱片 + 封套视觉，播放时唱片旋转、均衡器跳动
- iPhone / 安卓设置来电铃声的图文步骤
- 移动端、平板、桌面端自适应；支持 `prefers-reduced-motion`
- 下载提示、播放失败提示、加载失败重试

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
├── data/songs.json        # 已上架歌曲目录
├── 牛马日常.mp3            # 歌曲原文件
├── public/
│   ├── index.html         # 单页首页
│   ├── styles.css         # 样式与响应式布局
│   ├── app.js             # 拉取歌曲、渲染播放器、播放与下载交互
│   └── assets/favicon.svg
└── test/server.test.js    # 接口与 Range 行为测试
```

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/songs` | 返回已上架歌曲列表（含流地址、下载地址、大小等） |
| GET / HEAD | `/api/songs/:id/audio` | MP3 音频流，支持 `Range`，用于试听 |
| GET / HEAD | `/api/songs/:id/download` | 以 `Content-Disposition: attachment` 下载，中文文件名 |
| GET | `/*` | `public/` 下的静态文件 |

## 上架新歌

1. 把 MP3 放到项目目录（如 `assets/audio/xxx.mp3`）。
2. 在 `data/songs.json` 中追加一条记录：

```json
{
  "id": "song-id",
  "title": "歌曲名",
  "subtitle": "一句简介",
  "tags": ["标签一", "标签二"],
  "file": "assets/audio/xxx.mp3",
  "durationSeconds": 196
}
```

3. 重启服务。首页播放器列表和导航上的在架数量会自动更新。

首屏主打歌取列表第一首；封面黑胶、滚动字幕和教程文案目前围绕《牛马日常》定制，上架不同主题的歌曲时按需调整 `public/index.html` 即可。
