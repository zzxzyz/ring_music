'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SONGS_FILE = path.join(ROOT_DIR, 'data', 'songs.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; media-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'",
};

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendText(res, status, text, extraHeaders = {}) {
  const body = Buffer.from(text);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    ...extraHeaders,
  });
  res.end(body);
}

function encodeRfc5987(value) {
  return encodeURIComponent(value).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function contentDisposition(fileName, fallbackName) {
  const safeFallback = fallbackName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${safeFallback}"; filename*=UTF-8''${encodeRfc5987(fileName)}`;
}

function safeDownloadName(title, extension = 'mp3') {
  return `${String(title).replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_')}.${extension}`;
}

function resolveSongFile(file, songId, label) {
  if (typeof file !== 'string' || !file) {
    throw new Error(`歌曲 ${songId} 缺少 ${label}`);
  }
  const filePath = path.resolve(ROOT_DIR, file);
  if (!filePath.startsWith(ROOT_DIR + path.sep)) {
    throw new Error(`歌曲 ${songId} 的 ${label} 路径不合法`);
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    throw new Error(`找不到歌曲文件：${file}`);
  }
  if (!stat.isFile()) {
    throw new Error(`歌曲路径不是文件：${file}`);
  }
  return { filePath, sizeBytes: stat.size };
}

function loadCatalog() {
  const raw = fs.readFileSync(SONGS_FILE, 'utf8');
  const entries = JSON.parse(raw);
  if (!Array.isArray(entries)) {
    throw new Error('data/songs.json 必须是数组');
  }

  const seenIds = new Set();
  return entries.map((entry, index) => {
    if (!entry || typeof entry.id !== 'string' || !/^[a-z0-9-]+$/.test(entry.id)) {
      throw new Error(`第 ${index + 1} 首歌曲缺少合法的 id`);
    }
    if (seenIds.has(entry.id)) {
      throw new Error(`歌曲 id 重复：${entry.id}`);
    }
    seenIds.add(entry.id);
    if (typeof entry.title !== 'string' || !entry.title.trim()) {
      throw new Error(`歌曲 ${entry.id} 缺少 title`);
    }
    const source = resolveSongFile(entry.file, entry.id, 'file');

    let ringtone = null;
    if (entry.ringtone !== undefined && entry.ringtone !== null) {
      if (typeof entry.ringtone !== 'object' || Array.isArray(entry.ringtone)) {
        throw new Error(`歌曲 ${entry.id} 的 ringtone 必须是对象`);
      }
      const ringtoneFile = resolveSongFile(entry.ringtone.file, entry.id, 'ringtone.file');
      ringtone = {
        filePath: ringtoneFile.filePath,
        sizeBytes: ringtoneFile.sizeBytes,
        durationSeconds: Number.isFinite(entry.ringtone.durationSeconds) && entry.ringtone.durationSeconds > 0
          ? Math.round(entry.ringtone.durationSeconds * 10) / 10
          : 0,
      };
    }

    return {
      id: entry.id,
      title: entry.title.trim(),
      subtitle: typeof entry.subtitle === 'string' ? entry.subtitle.trim() : '',
      tags: Array.isArray(entry.tags) ? entry.tags.filter((tag) => typeof tag === 'string' && tag.trim()).map((tag) => tag.trim()) : [],
      durationSeconds: Number.isFinite(entry.durationSeconds) && entry.durationSeconds > 0 ? entry.durationSeconds : 0,
      filePath: source.filePath,
      sizeBytes: source.sizeBytes,
      ringtone,
    };
  });
}

function toPublicSong(song) {
  const payload = {
    id: song.id,
    title: song.title,
    subtitle: song.subtitle,
    tags: song.tags,
    durationSeconds: song.durationSeconds,
    sizeBytes: song.sizeBytes,
    streamUrl: `/api/songs/${encodeURIComponent(song.id)}/audio`,
    downloadUrl: `/api/songs/${encodeURIComponent(song.id)}/download`,
    downloadFileName: safeDownloadName(song.title),
  };
  if (song.ringtone) {
    payload.ringtoneDownloadUrl = `/api/songs/${encodeURIComponent(song.id)}/ringtone`;
    payload.ringtoneDownloadFileName = safeDownloadName(song.title, 'm4r');
    payload.ringtoneDurationSeconds = song.ringtone.durationSeconds;
    payload.ringtoneSizeBytes = song.ringtone.sizeBytes;
  }
  return payload;
}

function serveFile(req, res, filePath, { contentType, cacheControl, headers = {} }) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    sendText(res, 404, '404 Not Found');
    return;
  }
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
    ...headers,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function parseRange(rangeHeader, total) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return null;
  const [, startText, endText] = match;
  if (startText === '' && endText === '') return null;
  if (total <= 0) return null;

  let start;
  let end;
  if (startText === '') {
    const suffixLength = Number(endText);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(total - suffixLength, 0);
    end = total - 1;
  } else {
    start = Number(startText);
    end = endText === '' ? total - 1 : Number(endText);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
    if (start >= total || start > end) return null;
    end = Math.min(end, total - 1);
  }
  return { start, end };
}

function serveAudio(req, res, { filePath, contentType, downloadName, fallbackName, download }) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=3600',
  };
  if (download) {
    headers['Content-Disposition'] = contentDisposition(downloadName, fallbackName);
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const range = parseRange(rangeHeader, total);
    if (!range) {
      res.writeHead(416, {
        ...SECURITY_HEADERS,
        'Content-Range': `bytes */${total}`,
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': 0,
      });
      res.end();
      return;
    }
    const { start, end } = range;
    res.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': end - start + 1,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    ...headers,
    'Content-Length': total,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function createServer() {
  const songs = loadCatalog();
  const songMap = new Map(songs.map((song) => [song.id, song]));

  return http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendText(res, 405, '405 Method Not Allowed', { Allow: 'GET, HEAD' });
        return;
      }

      if (pathname === '/api/songs') {
        sendJson(res, 200, { songs: songs.map(toPublicSong) });
        return;
      }

      const songRoute = /^\/api\/songs\/([^/]+)\/(audio|download|ringtone)$/.exec(pathname);
      if (songRoute) {
        let songId;
        try {
          songId = decodeURIComponent(songRoute[1]);
        } catch {
          sendJson(res, 404, { error: '未找到该铃声' });
          return;
        }
        const song = songMap.get(songId);
        if (!song) {
          sendJson(res, 404, { error: '未找到该铃声' });
          return;
        }
        const action = songRoute[2];
        if (action === 'ringtone') {
          if (!song.ringtone) {
            sendJson(res, 404, { error: '该铃声暂无 iPhone 铃声版' });
            return;
          }
          serveAudio(req, res, {
            filePath: song.ringtone.filePath,
            contentType: 'audio/mp4',
            download: true,
            downloadName: safeDownloadName(song.title, 'm4r'),
            fallbackName: `${song.id}.m4r`,
          });
          return;
        }
        serveAudio(req, res, {
          filePath: song.filePath,
          contentType: 'audio/mpeg',
          download: action === 'download',
          downloadName: safeDownloadName(song.title),
          fallbackName: `${song.id}.mp3`,
        });
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: '接口不存在' });
        return;
      }

      let decodedPath;
      try {
        decodedPath = decodeURIComponent(pathname);
      } catch {
        sendText(res, 400, '400 Bad Request');
        return;
      }

      const relativePath = decodedPath === '/' ? '/index.html' : decodedPath;
      const filePath = path.resolve(PUBLIC_DIR, `.${relativePath}`);
      if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
        sendText(res, 404, '404 Not Found');
        return;
      }

      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch {
        stat = null;
      }
      if (!stat || !stat.isFile()) {
        sendText(res, 404, '404 Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const isAsset = filePath.startsWith(path.join(PUBLIC_DIR, 'assets') + path.sep);
      serveFile(req, res, filePath, {
        contentType: MIME_TYPES[ext] || 'application/octet-stream',
        cacheControl: isAsset ? 'public, max-age=86400' : 'no-cache',
      });
    } catch (error) {
      console.error('[server error]', error);
      if (!res.headersSent) {
        sendJson(res, 500, { error: '服务器开小差了，请稍后再试' });
      } else {
        res.destroy();
      }
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  let server;
  try {
    server = createServer();
  } catch (error) {
    console.error(`启动失败：${error.message}`);
    process.exit(1);
  }
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`端口 ${port} 已被占用，请换一个端口：PORT=${port + 1} npm start`);
    } else {
      console.error('服务启动失败：', error.message);
    }
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    const shownHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
    console.log(`彩铃铺子已开张：http://${shownHost}:${port}`);
  });
}

module.exports = { createServer, parseRange };
