(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  // 由《牛马日常.mp3》按 48 段 RMS 音量生成的真实波形轮廓（最矮 20%，最高 100%）
  const WAVEFORM = [
    0.27, 0.32, 0.44, 0.39, 0.4, 0.43, 0.43, 0.43, 0.42, 0.48, 0.4, 0.46, 0.38, 0.26, 0.58, 0.67,
    0.75, 0.67, 0.74, 0.58, 0.38, 0.52, 0.67, 0.66, 0.65, 0.73, 0.57, 0.32, 0.46, 0.79, 0.75, 0.8,
    0.77, 0.86, 0.77, 1, 0.92, 0.96, 0.53, 0.2, 0.23, 0.24, 0.32, 0.47, 0.45, 0.54, 0.52, 0.41,
  ];

  const PHASE_COPY = {
    idle: { status: '正在响铃', answer: '接听试听', hero: '先听一遍' },
    playing: { status: '通话中', answer: '暂停', hero: '暂停试听' },
    paused: { status: '已暂停', answer: '继续试听', hero: '继续试听' },
    ended: { status: '通话结束', answer: '再听一遍', hero: '再听一遍' },
  };

  const audio = $('#audio');
  const stage = $('[data-stage]');
  const answerButton = $('[data-action="play"]');
  const answerLabel = $('[data-answer-label]', answerButton);
  const heroPlayButton = $('[data-featured-play]');
  const heroPlayLabel = $('[data-featured-play-label]', heroPlayButton);
  const progress = $('[data-progress]');
  const callStatus = $('[data-call-status]');
  const callName = $('[data-call-name]');
  const callDesc = $('[data-call-desc]');
  const callAvatar = $('[data-call-avatar]');
  const callFormat = $('[data-call-format]');
  const waveform = $('[data-waveform]');
  const currentLabel = $('[data-current]');
  const durationLabel = $('[data-duration]');
  const durationFact = $('[data-featured-duration]');
  const sizeFact = $('[data-featured-size]');
  const plainTitle = $('[data-featured-title-plain]');
  const retryButton = $('[data-action="retry"]');
  const downloadLinks = $$('[data-download]');
  const ringtoneMetaLabels = $$('[data-ringtone-meta]');
  const toastEl = $('#toast');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const state = {
    song: null,
    mode: 'loading', // loading | ready | error | empty
    phase: 'idle', // idle | playing | paused | ended
    metaReady: false,
    loadToken: 0,
  };

  let toastTimer = 0;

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

  function showToast(message) {
    window.clearTimeout(toastTimer);
    toastEl.textContent = message;
    toastEl.hidden = false;
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 3600);
  }

  function buildWaveform() {
    const fragment = document.createDocumentFragment();
    WAVEFORM.forEach((value, index) => {
      const bar = document.createElement('span');
      bar.className = 'wave-bar';
      bar.style.height = `${Math.round(value * 100)}%`;
      bar.style.animationDelay = `${(-((index * 7) % 13) * 0.06).toFixed(2)}s`;
      fragment.appendChild(bar);
    });
    waveform.replaceChildren(fragment);
  }

  function renderTime(current, duration) {
    const fallbackMax = Number(progress.max) || 0;
    const max = Number.isFinite(duration) && duration > 0 ? duration : fallbackMax;
    const clamped = Math.min(Math.max(Number(current) || 0, 0), max || 0);
    const ratio = max > 0 ? clamped / max : 0;
    progress.value = String(clamped);
    progress.style.setProperty('--progress', `${(ratio * 100).toFixed(2)}%`);
    currentLabel.textContent = formatTime(clamped);
  }

  function resetProgress() {
    progress.value = '0';
    progress.style.setProperty('--progress', '0%');
    currentLabel.textContent = '00:00';
  }

  function setLinkDisabled(link, disabled) {
    if (disabled) {
      link.setAttribute('aria-disabled', 'true');
      link.setAttribute('tabindex', '-1');
    } else {
      link.removeAttribute('aria-disabled');
      link.removeAttribute('tabindex');
    }
  }

  function setDownloadLinksDisabled(disabled) {
    const hasRingtone = !disabled && Boolean(state.song && state.song.ringtoneDownloadUrl);
    downloadLinks.forEach((link) => {
      const isRingtone = link.hasAttribute('data-download-ringtone');
      setLinkDisabled(link, disabled || (isRingtone && !hasRingtone));
    });
  }

  function syncUI() {
    const ready = state.mode === 'ready' && Boolean(state.song);
    let status = '正在连接…';
    let answerText = '接听试听';
    let heroText = '先听一遍';
    let visualState = 'idle';
    let answerAria = '暂无可用铃声';
    let heroAria = '暂无可用铃声';

    if (state.mode === 'error') {
      status = '连接失败';
      visualState = 'off';
    } else if (state.mode === 'empty') {
      status = '等待上新';
      visualState = 'off';
    } else if (ready) {
      const copy = PHASE_COPY[state.phase] || PHASE_COPY.idle;
      const title = state.song.title;
      status = copy.status;
      answerText = copy.answer;
      heroText = copy.hero;
      visualState = state.phase;
      if (state.phase === 'playing') {
        answerAria = `暂停《${title}》`;
        heroAria = `暂停试听《${title}》`;
      } else if (state.phase === 'paused') {
        answerAria = `继续播放《${title}》`;
        heroAria = `继续试听《${title}》`;
      } else if (state.phase === 'ended') {
        answerAria = `重新播放《${title}》`;
        heroAria = `重新试听《${title}》`;
      } else {
        answerAria = `接听并播放《${title}》`;
        heroAria = `先听一遍《${title}》`;
      }
    }

    const playing = ready && state.phase === 'playing';
    stage.dataset.state = visualState;
    callStatus.textContent = status;
    answerLabel.textContent = answerText;
    heroPlayLabel.textContent = heroText;
    answerButton.disabled = !ready;
    heroPlayButton.disabled = !ready;
    progress.disabled = !(ready && state.metaReady);
    answerButton.classList.toggle('is-playing', playing);
    heroPlayButton.classList.toggle('is-playing', playing);
    answerButton.setAttribute('aria-label', answerAria);
    heroPlayButton.setAttribute('aria-label', heroAria);
    retryButton.hidden = state.mode !== 'error';
  }

  function applySong(song) {
    const title = song.title;
    const size = formatSize(song.sizeBytes);
    const durationSec = Number(song.durationSeconds) > 0 ? Number(song.durationSeconds) : 1;

    state.song = song;
    state.metaReady = false;

    if (plainTitle) plainTitle.textContent = title;
    callName.textContent = title;
    callDesc.textContent = song.subtitle || '彩铃铺子精选铃声';
    callAvatar.textContent = Array.from(title)[0] || '铃';
    durationFact.textContent = formatTime(durationSec);
    sizeFact.textContent = size;
    callFormat.textContent = `MP3 铃声，${size}`;
    durationLabel.textContent = formatTime(durationSec);
    progress.max = String(durationSec);
    progress.setAttribute('aria-label', `播放进度：${title}`);

    downloadLinks.forEach((link) => {
      if (link.hasAttribute('data-download-ringtone')) {
        if (song.ringtoneDownloadUrl) link.href = song.ringtoneDownloadUrl;
        else link.removeAttribute('href');
      } else {
        link.href = song.downloadUrl;
      }
    });

    const hasRingtone = Boolean(song.ringtoneDownloadUrl);
    const ringtoneSeconds = Number(song.ringtoneDurationSeconds);
    const ringtoneSize = Number(song.ringtoneSizeBytes);
    ringtoneMetaLabels.forEach((label) => {
      label.hidden = !hasRingtone;
      if (!hasRingtone) return;
      const secondsText = Number.isFinite(ringtoneSeconds) && ringtoneSeconds > 0
        ? `${Number.isInteger(ringtoneSeconds) ? ringtoneSeconds : ringtoneSeconds.toFixed(1)} 秒`
        : '30 秒内';
      const sizeText = Number.isFinite(ringtoneSize) && ringtoneSize > 0 ? ` · ${formatSize(ringtoneSize)}` : '';
      label.textContent = `M4A · ${secondsText}${sizeText}，下载后保存到「文件」。`;
    });
    setDownloadLinksDisabled(false);
    document.title = `彩铃铺子 · 把《${title}》设成来电铃声`;

    resetProgress();
    audio.src = song.streamUrl;
    audio.load();
  }

  function showUnavailable(mode, name, desc) {
    state.song = null;
    state.mode = mode;
    state.phase = 'idle';
    state.metaReady = false;

    callName.textContent = name;
    callDesc.textContent = desc;
    callAvatar.textContent = mode === 'empty' ? '铃' : '!';
    callFormat.textContent = '暂时没有可下载的铃声';
    durationLabel.textContent = '--:--';
    progress.disabled = true;
    resetProgress();
    setDownloadLinksDisabled(true);

    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    syncUI();
  }

  async function loadSongs() {
    const token = ++state.loadToken;
    const wasError = state.mode === 'error';
    state.mode = 'loading';
    state.phase = 'idle';
    state.metaReady = false;
    if (wasError) callDesc.textContent = '正在重新连接铃声信息…';
    syncUI();

    try {
      const response = await fetch('/api/songs', { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (token !== state.loadToken) return;

      const songs = Array.isArray(data.songs) ? data.songs : [];
      if (songs.length === 0) {
        showUnavailable('empty', '新铃声准备中', '小店正在挑选下一首，先收藏本页。');
        return;
      }

      applySong(songs[0]);
      state.mode = 'ready';
      state.phase = 'idle';
      syncUI();
    } catch (error) {
      if (token !== state.loadToken) return;
      showUnavailable('error', '加载失败', '没能取到铃声信息，请确认服务已启动后重试。');
    }
  }

  function isStageInView() {
    const rect = stage.getBoundingClientRect();
    return rect.top < window.innerHeight * 0.8 && rect.bottom > 120;
  }

  async function togglePlayback({ scroll = false } = {}) {
    if (state.mode !== 'ready' || !state.song) {
      if (state.mode === 'error') showToast('铃声还没加载好，请点「重新加载」再试。');
      else if (state.mode === 'empty') showToast('新铃声还在准备中，再等等。');
      return;
    }

    if (state.phase === 'playing') {
      state.phase = 'paused';
      syncUI();
      audio.pause();
      return;
    }

    if (scroll && !isStageInView()) {
      stage.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'center' });
    }

    const maxDuration = audio.duration || state.song.durationSeconds;
    if (state.phase === 'ended' || audio.ended) {
      audio.currentTime = 0;
      renderTime(0, maxDuration);
    }

    const previousPhase = state.phase;
    state.phase = 'playing';
    syncUI();

    try {
      await audio.play();
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      if (state.mode === 'ready') {
        state.phase = audio.currentTime > 0 ? 'paused' : previousPhase === 'ended' ? 'ended' : 'idle';
        syncUI();
        showToast('播放失败了，请稍后再点一次试试。');
      }
    }
  }

  answerButton.addEventListener('click', () => {
    togglePlayback();
  });

  heroPlayButton.addEventListener('click', () => {
    togglePlayback({ scroll: true });
  });

  retryButton.addEventListener('click', () => {
    loadSongs();
  });

  progress.addEventListener('input', () => {
    if (state.mode !== 'ready' || !state.metaReady) return;
    const value = Number(progress.value);
    if (!Number.isFinite(value)) return;
    audio.currentTime = value;
    renderTime(value, audio.duration || Number(progress.max));
    if (state.phase !== 'playing') {
      state.phase = value > 0.05 ? 'paused' : 'idle';
      syncUI();
    }
  });

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const link = target.closest('[data-download]');
    if (!link) return;
    if (link.getAttribute('aria-disabled') === 'true') {
      event.preventDefault();
      return;
    }
    if (state.mode === 'ready' && state.song) {
      if (link.hasAttribute('data-download-ringtone')) {
        const seconds = Number(state.song.ringtoneDurationSeconds);
        const durationText = Number.isFinite(seconds) && seconds > 0 ? `（${seconds} 秒 M4A）` : '（M4A）';
        showToast(`已开始下载《${state.song.title}》iPhone 铃声版${durationText}。下载完成后，在「文件」里按下面的方法设为铃声。`);
      } else {
        showToast(`已开始下载《${state.song.title}》MP3。下载完成后，按下面的方法设成铃声。`);
      }
    }
  });

  audio.addEventListener('loadedmetadata', () => {
    if (!state.song) return;
    const trackDuration = Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : Number(state.song.durationSeconds) || 0;
    if (trackDuration > 0) {
      progress.max = String(trackDuration);
      durationLabel.textContent = formatTime(trackDuration);
    }
    state.metaReady = true;
    renderTime(audio.currentTime, trackDuration);
    syncUI();
  });

  audio.addEventListener('play', () => {
    if (state.mode !== 'ready') return;
    state.phase = 'playing';
    syncUI();
  });

  audio.addEventListener('pause', () => {
    if (state.mode !== 'ready' || state.phase !== 'playing') return;
    if (audio.paused && !audio.ended) {
      state.phase = 'paused';
      syncUI();
    }
  });

  audio.addEventListener('timeupdate', () => {
    if (state.mode !== 'ready' || !Number.isFinite(audio.duration)) return;
    renderTime(audio.currentTime, audio.duration);
  });

  audio.addEventListener('ended', () => {
    if (state.mode !== 'ready') return;
    state.phase = 'ended';
    if (Number.isFinite(audio.duration)) renderTime(audio.duration, audio.duration);
    syncUI();
  });

  audio.addEventListener('error', () => {
    if (!state.song || !audio.error) return;
    state.phase = audio.currentTime > 0 ? 'paused' : 'idle';
    syncUI();
    showToast('音频加载失败了，请检查网络后再试。');
  });

  buildWaveform();
  syncUI();
  loadSongs();
})();
