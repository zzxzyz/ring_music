(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const audio = $('#audio');
  const songList = $('#song-list');
  const toastEl = $('#toast');
  const stage = $('[data-stage]');
  const heroPlayButton = $('[data-featured-play]');
  const heroDownloadLink = $('[data-featured-download]');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const ICONS = {
    play: '<svg class="icon-play" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.2 5.6v12.8a1 1 0 0 0 1.54.84l9.6-6.4a1 1 0 0 0 0-1.68l-9.6-6.4a1 1 0 0 0-1.54.84Z"/></svg>',
    pause: '<svg class="icon-pause" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5M4 20h16"/></svg>',
  };

  const state = {
    songs: [],
    songMap: new Map(),
    currentSongId: null,
    isPlaying: false,
    loadToken: 0,
  };

  let toastTimer = 0;

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => {
      switch (char) {
        case '&': return '&amp;';
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '"': return '&quot;';
        default: return '&#39;';
      }
    });
  }

  function formatTime(seconds) {
    const value = Number(seconds);
    if (!Number.isFinite(value) || value < 0) return '00:00';
    const whole = Math.floor(value);
    const minutes = Math.floor(whole / 60);
    const secs = whole % 60;
    return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function formatSize(bytes) {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) return '未知大小';
    if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  }

  function splitTitle(title) {
    const chars = Array.from(String(title));
    if (chars.length < 3) return [String(title), ''];
    const mid = Math.ceil(chars.length / 2);
    return [chars.slice(0, mid).join(''), chars.slice(mid).join('')];
  }

  function coverTitleHtml(title) {
    const [first, second] = splitTitle(title);
    return second ? `${escapeHtml(first)}<br>${escapeHtml(second)}` : escapeHtml(first);
  }

  function showToast(message) {
    window.clearTimeout(toastTimer);
    toastEl.textContent = message;
    toastEl.hidden = false;
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 3400);
  }

  function announceDownload(song) {
    showToast(`已开始下载《${song.title}》，下载完成后按下方教程设置铃声。`);
  }

  function songCardTemplate(song, index, total) {
    const number = String(index + 1).padStart(2, '0');
    const title = escapeHtml(song.title);
    const subtitle = escapeHtml(song.subtitle || '彩铃铺子精选铃声');
    const tags = song.tags.length
      ? `<ul class="tag-list" aria-label="铃声标签">${song.tags.map((tag) => `<li>${escapeHtml(tag)}</li>`).join('')}</ul>`
      : '';
    const highlight = total === 1 ? '本期唯一' : index === 0 ? '本期推荐' : '';
    const duration = Math.max(1, Number(song.durationSeconds) || 1);

    return `
      <article class="player-card" data-song-id="${escapeHtml(song.id)}" aria-label="${title} 播放器">
        <div class="player-head">
          <div class="mini-cover" aria-hidden="true">
            <span class="mini-cover-top">VOL.${number}</span>
            <span class="mini-cover-title">${coverTitleHtml(song.title)}</span>
            <span class="mini-cover-dot"></span>
          </div>
          <div class="player-info">
            <div class="player-meta">
              <span class="player-index">NO.${number}</span>
              ${highlight ? `<span class="player-highlight">${highlight}</span>` : ''}
            </div>
            <h3 class="player-title">${title}</h3>
            <p class="player-sub">${subtitle}</p>
            ${tags}
          </div>
        </div>
        <div class="player-console">
          <div class="player-controls">
            <button class="play-toggle" type="button" data-action="play" aria-label="播放 ${title}" aria-pressed="false">
              ${ICONS.play}${ICONS.pause}
            </button>
            <div class="player-timeline">
              <div class="time-row">
                <span class="time-current" data-current>00:00</span>
                <span class="time-total" data-duration>${formatTime(duration)}</span>
              </div>
              <input class="progress" type="range" min="0" max="${duration}" step="0.1" value="0" data-progress aria-label="播放进度：${title}" disabled>
            </div>
          </div>
          <div class="player-actions">
            <span class="player-format">MP3 · ${formatSize(song.sizeBytes)} · 完整版</span>
            <a class="btn btn-primary" href="${escapeHtml(song.downloadUrl)}" data-download>
              ${ICONS.download}
              <span>下载 MP3</span>
            </a>
          </div>
        </div>
      </article>`;
  }

  function getCard(songId) {
    if (!songId) return null;
    return $$('.player-card', songList).find((card) => card.dataset.songId === songId) || null;
  }

  function renderTime(card, current, duration) {
    if (!card) return;
    const progress = $('[data-progress]', card);
    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const clamped = Math.min(Math.max(Number(current) || 0, 0), safeDuration || 0);
    const ratio = safeDuration > 0 ? clamped / safeDuration : 0;
    progress.value = String(clamped);
    progress.style.setProperty('--progress', `${(ratio * 100).toFixed(2)}%`);
    $('[data-current]', card).textContent = formatTime(clamped);
  }

  function resetCardProgress(card, song) {
    if (!card) return;
    const duration = Math.max(1, Number(song && song.durationSeconds) || 1);
    const progress = $('[data-progress]', card);
    progress.max = String(duration);
    progress.value = '0';
    progress.disabled = true;
    progress.style.setProperty('--progress', '0%');
    $('[data-current]', card).textContent = '00:00';
    $('[data-duration]', card).textContent = formatTime(duration);
  }

  function syncPlayerUI() {
    $$('.player-card', songList).forEach((card) => {
      const song = state.songMap.get(card.dataset.songId);
      const isActive = card.dataset.songId === state.currentSongId;
      const playing = isActive && state.isPlaying;
      card.classList.toggle('is-playing', playing);
      const playButton = $('.play-toggle', card);
      const title = song ? song.title : '';
      playButton.setAttribute('aria-pressed', String(playing));
      if (playing) {
        playButton.setAttribute('aria-label', `暂停 ${title}`);
      } else if (isActive && audio.ended) {
        playButton.setAttribute('aria-label', `重新播放 ${title}`);
      } else {
        playButton.setAttribute('aria-label', `播放 ${title}`);
      }
    });

    const featured = state.songs[0] || null;
    const featuredActive = Boolean(featured && state.currentSongId === featured.id);
    const featuredPlaying = Boolean(featuredActive && state.isPlaying);
    const playLabel = $('[data-featured-play-label]', heroPlayButton);
    const nowTitle = $('[data-now-title]');
    const nowSub = $('[data-now-sub]');

    stage.classList.toggle('is-playing', featuredPlaying);
    heroPlayButton.classList.toggle('is-playing', featuredPlaying);
    heroPlayButton.setAttribute('aria-pressed', String(featuredPlaying));

    if (!featured) {
      heroPlayButton.setAttribute('aria-label', '在线试听');
      return;
    }

    const hasProgress = featuredActive && audio.currentTime > 0.05 && !audio.ended;
    heroPlayButton.setAttribute('aria-label', featuredPlaying ? `暂停试听《${featured.title}》` : `在线试听《${featured.title}》`);
    if (featuredPlaying) {
      playLabel.textContent = '暂停试听';
    } else if (featuredActive && audio.ended) {
      playLabel.textContent = '重新试听';
    } else if (hasProgress) {
      playLabel.textContent = '继续试听';
    } else {
      playLabel.textContent = '在线试听';
    }

    nowSub.textContent = `《${featured.title}》`;
    if (featuredPlaying) {
      nowTitle.textContent = '正在播放';
    } else if (featuredActive && audio.ended) {
      nowTitle.textContent = '播放完毕';
    } else if (hasProgress) {
      nowTitle.textContent = '已暂停';
    } else {
      nowTitle.textContent = '点击试听';
    }
  }

  async function playSong(song) {
    if (!song) return;
    const card = getCard(song.id);

    if (state.currentSongId !== song.id) {
      const previousSong = state.songMap.get(state.currentSongId);
      if (previousSong) resetCardProgress(getCard(previousSong.id), previousSong);
      state.currentSongId = song.id;
      state.isPlaying = false;
      audio.src = song.streamUrl;
      audio.load();
      resetCardProgress(card, song);
      syncPlayerUI();
    } else if (audio.ended) {
      audio.currentTime = 0;
      renderTime(card, 0, audio.duration || song.durationSeconds);
      syncPlayerUI();
    }

    try {
      await audio.play();
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      if (state.currentSongId === song.id) {
        state.isPlaying = false;
        syncPlayerUI();
      }
      showToast('播放失败了，请稍后再点一次试试。');
    }
  }

  function pausePlayback() {
    state.isPlaying = false;
    audio.pause();
    syncPlayerUI();
  }

  function applyFeatured(song) {
    if (!song) return;
    $('[data-featured-title]').textContent = `《${song.title}》`;
    const plainTitle = $('[data-featured-title-plain]');
    if (plainTitle) plainTitle.textContent = song.title;
    $('[data-featured-duration]').textContent = formatTime(song.durationSeconds);
    $('[data-featured-size]').textContent = formatSize(song.sizeBytes);
    heroDownloadLink.href = song.downloadUrl;
    heroDownloadLink.setAttribute('aria-label', `免费下载《${song.title}》MP3`);
    document.title = `彩铃铺子 · 把《${song.title}》设成来电铃声`;
  }

  function applyCounts(count) {
    $$('[data-count-label]').forEach((el) => {
      el.textContent = count > 0 ? `在架 ${count} 首` : '待上新';
    });
    $$('[data-footer-count]').forEach((el) => {
      el.textContent = String(count);
    });
    const stagePill = $('[data-stage-pill]');
    if (stagePill) {
      stagePill.textContent = count === 1 ? '本期上新 · 仅 1 首' : `本期上新 · 共 ${count} 首`;
    }
  }

  async function loadSongs() {
    const token = ++state.loadToken;
    songList.innerHTML = '<p class="song-status" role="status">铃声加载中…</p>';

    try {
      const response = await fetch('/api/songs', { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (token !== state.loadToken) return;

      const songs = Array.isArray(data.songs) ? data.songs : [];
      state.songs = songs;
      state.songMap = new Map(songs.map((song) => [song.id, song]));

      if (songs.length === 0) {
        state.currentSongId = null;
        state.isPlaying = false;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        songList.innerHTML = '<p class="song-status" role="status">新铃声正在路上，敬请期待。</p>';
        applyCounts(0);
        syncPlayerUI();
        return;
      }

      applyFeatured(songs[0]);
      applyCounts(songs.length);
      songList.innerHTML = songs.map((song, index) => songCardTemplate(song, index, songs.length)).join('');

      if (state.currentSongId && !state.songMap.has(state.currentSongId)) {
        state.currentSongId = null;
        state.isPlaying = false;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
      syncPlayerUI();
    } catch (error) {
      if (token !== state.loadToken) return;
      songList.innerHTML = `
        <div class="song-status song-error" role="alert">
          <p>铃声加载失败了，请确认服务已启动后再试。</p>
          <button class="btn btn-ghost" type="button" data-action="retry">重新加载</button>
        </div>`;
    }
  }

  heroPlayButton.addEventListener('click', () => {
    const featured = state.songs[0];
    if (!featured) {
      showToast('铃声还在准备中，请稍后再试。');
      return;
    }
    if (state.currentSongId === featured.id && state.isPlaying) {
      pausePlayback();
      return;
    }
    const songsSection = document.getElementById('songs');
    songsSection.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
    playSong(featured);
  });

  heroDownloadLink.addEventListener('click', () => {
    const featured = state.songs[0];
    if (featured && heroDownloadLink.getAttribute('href') === featured.downloadUrl) {
      announceDownload(featured);
    }
  });

  songList.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const playButton = target.closest('[data-action="play"]');
    if (playButton) {
      const card = playButton.closest('.player-card');
      const song = card ? state.songMap.get(card.dataset.songId) : null;
      if (!song) return;
      if (state.currentSongId === song.id && state.isPlaying) {
        pausePlayback();
      } else {
        playSong(song);
      }
      return;
    }

    const retryButton = target.closest('[data-action="retry"]');
    if (retryButton) {
      loadSongs();
      return;
    }

    const downloadLink = target.closest('[data-download]');
    if (downloadLink) {
      const card = downloadLink.closest('.player-card');
      const song = card ? state.songMap.get(card.dataset.songId) : null;
      if (song) announceDownload(song);
    }
  });

  songList.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.matches('[data-progress]')) return;
    const card = target.closest('.player-card');
    if (!card || card.dataset.songId !== state.currentSongId) return;
    if (audio.readyState < 1) return;

    const value = Number(target.value);
    if (!Number.isFinite(value)) return;
    audio.currentTime = value;
    renderTime(card, value, audio.duration);
    if (audio.paused) syncPlayerUI();
  });

  audio.addEventListener('loadedmetadata', () => {
    if (!state.currentSongId) return;
    const card = getCard(state.currentSongId);
    const song = state.songMap.get(state.currentSongId);
    if (!card) return;
    const trackDuration = Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : (song && song.durationSeconds) || 0;
    const progress = $('[data-progress]', card);
    if (trackDuration > 0) {
      progress.max = String(trackDuration);
      $('[data-duration]', card).textContent = formatTime(trackDuration);
    }
    progress.disabled = false;
    renderTime(card, audio.currentTime, trackDuration);
  });

  audio.addEventListener('play', () => {
    state.isPlaying = true;
    syncPlayerUI();
  });

  audio.addEventListener('pause', () => {
    if (!audio.paused || audio.ended) return;
    state.isPlaying = false;
    syncPlayerUI();
  });

  audio.addEventListener('timeupdate', () => {
    if (!state.currentSongId || !Number.isFinite(audio.duration)) return;
    renderTime(getCard(state.currentSongId), audio.currentTime, audio.duration);
  });

  audio.addEventListener('ended', () => {
    state.isPlaying = false;
    const card = getCard(state.currentSongId);
    if (card && Number.isFinite(audio.duration)) {
      renderTime(card, audio.duration, audio.duration);
    }
    syncPlayerUI();
  });

  audio.addEventListener('error', () => {
    if (!state.currentSongId || !audio.error) return;
    state.isPlaying = false;
    syncPlayerUI();
    showToast('音频加载失败了，请检查网络后再试。');
  });

  loadSongs();
})();
