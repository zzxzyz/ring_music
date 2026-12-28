'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer, parseRange } = require('../server');

let server;
let baseUrl;
let song;

before(async () => {
  server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  const response = await fetch(`${baseUrl}/api/songs`);
  const data = await response.json();
  song = data.songs[0];
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('parseRange 支持常规、开区间、后缀区间并拒绝非法值', () => {
  assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=900-', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange('bytes=0-99999', 1000), { start: 0, end: 999 });
  assert.equal(parseRange('bytes=1000-', 1000), null);
  assert.equal(parseRange('bytes=50-10', 1000), null);
  assert.equal(parseRange('bytes=-0', 1000), null);
  assert.equal(parseRange('bytes=0-1,5-6', 1000), null);
  assert.equal(parseRange('items=0-1', 1000), null);
});

test('首页返回 HTML 并带基础安全响应头', async () => {
  const response = await fetch(`${baseUrl}/`);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(html, /彩铃铺子/);
  assert.match(html, /来电显示/);
  assert.match(html, /rel="canonical" href="https:\/\/music\.ixriver\.com\/"/);
  assert.match(html, /music\.ixriver\.com/);
  assert.match(html, /粤ICP备2022100634号-1/);
  assert.match(html, /Copyright © 2026 - IXRIVER\. All Rights Reserved\. 版权所有/);
  assert.match(html, /\/app\.js/);
  assert.match(html, /data-download-ringtone/);
  assert.match(html, /29\.5 秒/);
  assert.match(html, /用作铃声/);
  assert.match(html, /库乐队/);
});

test('静态资源可访问，且不能越权读取项目文件', async () => {
  const js = await fetch(`${baseUrl}/app.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);

  const font = await fetch(`${baseUrl}/assets/fonts/SmileySans-Oblique.ttf.woff2`, { method: 'HEAD' });
  assert.equal(font.status, 200);
  assert.equal(font.headers.get('content-type'), 'font/woff2');
  assert.match(font.headers.get('cache-control'), /max-age/);

  const traversal = await fetch(`${baseUrl}/%2e%2e%2fserver.js`);
  assert.equal(traversal.status, 404);

  const missing = await fetch(`${baseUrl}/not-found`);
  assert.equal(missing.status, 404);
});

test('歌曲接口只返回已上架的一首歌曲', async () => {
  const response = await fetch(`${baseUrl}/api/songs`);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.songs.length, 1);
  assert.equal(song.id, 'niuma-richang');
  assert.equal(song.title, '牛马日常');
  assert.equal(song.durationSeconds, 196);
  assert.ok(song.sizeBytes > 0);
  assert.equal(song.streamUrl, '/api/songs/niuma-richang/audio');
  assert.equal(song.downloadUrl, '/api/songs/niuma-richang/download');
  assert.equal(song.downloadFileName, '牛马日常.mp3');
  assert.equal(song.ringtoneDownloadUrl, '/api/songs/niuma-richang/ringtone');
  assert.equal(song.ringtoneDownloadFileName, '牛马日常.m4a');
  assert.equal(song.ringtoneDurationSeconds, 29.5);
  assert.ok(song.ringtoneDurationSeconds <= 30);
  assert.ok(song.ringtoneSizeBytes > 0);
  assert.deepEqual(song.tags, ['魔性', '搞笑', '职场']);
});

test('音频流支持完整 GET 与 HEAD', async () => {
  const getResponse = await fetch(`${baseUrl}${song.streamUrl}`);
  const fullBody = await getResponse.arrayBuffer();
  assert.equal(getResponse.status, 200);
  assert.equal(getResponse.headers.get('content-type'), 'audio/mpeg');
  assert.equal(getResponse.headers.get('accept-ranges'), 'bytes');
  assert.equal(Number(getResponse.headers.get('content-length')), song.sizeBytes);
  assert.equal(fullBody.byteLength, song.sizeBytes);

  const headResponse = await fetch(`${baseUrl}${song.streamUrl}`, {
    method: 'HEAD',
    headers: { Range: 'bytes=0-9' },
  });
  assert.equal(headResponse.status, 206);
  assert.equal(headResponse.headers.get('content-range'), `bytes 0-9/${song.sizeBytes}`);
  assert.equal(headResponse.headers.get('content-length'), '10');
});

test('音频流支持 Range 断点请求', async () => {
  const response = await fetch(`${baseUrl}${song.streamUrl}`, {
    headers: { Range: 'bytes=100-199' },
  });
  const body = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), `bytes 100-199/${song.sizeBytes}`);
  assert.equal(response.headers.get('content-length'), '100');
  assert.equal(body.length, 100);

  const suffix = await fetch(`${baseUrl}${song.streamUrl}`, {
    headers: { Range: 'bytes=-16' },
  });
  const suffixBody = Buffer.from(await suffix.arrayBuffer());
  assert.equal(suffix.status, 206);
  assert.equal(suffix.headers.get('content-range'), `bytes ${song.sizeBytes - 16}-${song.sizeBytes - 1}/${song.sizeBytes}`);
  assert.equal(suffixBody.length, 16);

  const invalid = await fetch(`${baseUrl}${song.streamUrl}`, {
    headers: { Range: `bytes=${song.sizeBytes}-` },
  });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), `bytes */${song.sizeBytes}`);
});

test('下载接口强制以中文文件名附件下载', async () => {
  const response = await fetch(`${baseUrl}${song.downloadUrl}`, {
    method: 'HEAD',
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/mpeg');
  assert.equal(Number(response.headers.get('content-length')), song.sizeBytes);
  const disposition = response.headers.get('content-disposition');
  assert.match(disposition, /^attachment;/);
  assert.match(disposition, /filename="niuma-richang\.mp3"/);
  assert.match(disposition, /filename\*=UTF-8''%E7%89%9B%E9%A9%AC%E6%97%A5%E5%B8%B8\.mp3/);
});

test('iPhone 铃声版以 m4a 附件下载并支持 Range', async () => {
  const response = await fetch(`${baseUrl}${song.ringtoneDownloadUrl}`);
  const body = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/mp4');
  assert.equal(response.headers.get('accept-ranges'), 'bytes');
  assert.equal(Number(response.headers.get('content-length')), song.ringtoneSizeBytes);
  assert.equal(body.length, song.ringtoneSizeBytes);
  const disposition = response.headers.get('content-disposition');
  assert.match(disposition, /^attachment;/);
  assert.match(disposition, /filename="niuma-richang\.m4a"/);
  assert.match(disposition, /filename\*=UTF-8''%E7%89%9B%E9%A9%AC%E6%97%A5%E5%B8%B8\.m4a/);

  const range = await fetch(`${baseUrl}${song.ringtoneDownloadUrl}`, {
    method: 'HEAD',
    headers: { Range: 'bytes=0-9' },
  });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-range'), `bytes 0-9/${song.ringtoneSizeBytes}`);
  assert.equal(range.headers.get('content-length'), '10');
});

test('未知歌曲、未知接口与不支持的请求方法返回正确状态码', async () => {
  const unknownSong = await fetch(`${baseUrl}/api/songs/unknown/audio`);
  assert.equal(unknownSong.status, 404);
  assert.deepEqual(await unknownSong.json(), { error: '未找到该铃声' });

  const unknownApi = await fetch(`${baseUrl}/api/unknown`);
  assert.equal(unknownApi.status, 404);

  const post = await fetch(`${baseUrl}/api/songs`, { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
});
