// Runs inside the hidden YouTube embed that the picker opens (only when ?ytfp=1).
// It drives the real YouTube player at its highest quality and hands frames
// back to the Studio page. Runs in the page's MAIN world so it can use the
// player API (seekTo, setPlaybackQualityRange, ...).
(() => {
  if (window.top === window) return;
  if (new URLSearchParams(location.search).get('ytfp') !== '1') return;

  const STUDIO = 'https://studio.youtube.com';
  const post = (msg) => window.parent.postMessage({ ytfp: true, ...msg }, STUDIO);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Hide every bit of player chrome so only the picture shows.
  const style = document.createElement('style');
  style.textContent = `
    html, body { background:#000 !important; overflow:hidden !important; }
    .ytp-chrome-top, .ytp-chrome-bottom, .ytp-gradient-top, .ytp-gradient-bottom,
    .ytp-pause-overlay, .ytp-watermark, .ytp-impression-link, .html5-endscreen,
    .ytp-endscreen-content, .ytp-spinner, .ytp-cued-thumbnail-overlay,
    .ytp-paid-content-overlay, .ytp-ce-element, .iv-branding, .ytp-large-play-button,
    .ytp-show-cards-title, .ytp-title, .ytp-youtube-button, .ytp-contextmenu,
    .ytp-tooltip, .ytp-bezel, .ytp-bezel-text-wrapper, .caption-window,
    .ytp-caption-window-container { display:none !important; }
  `;
  (document.head || document.documentElement).appendChild(style);

  let player = null;
  let video = null;

  async function waitFor(fn, timeout = 20000, step = 100) {
    const t0 = performance.now();
    while (performance.now() - t0 < timeout) {
      let v = null;
      try { v = fn(); } catch (_) { /* keep polling */ }
      if (v) return v;
      await sleep(step);
    }
    return null;
  }

  function detectFps() {
    try {
      const s = player.getStatsForNerds && player.getStatsForNerds();
      const m = /@(\d+(?:\.\d+)?)/.exec((s && s.resolution) || '');
      if (m) return parseFloat(m[1]);
    } catch (_) { /* fall through */ }
    return null;
  }

  function seek(t) {
    return new Promise((resolve) => {
      if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return resolve();
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      const onSeeked = () => {
        if (video.requestVideoFrameCallback) {
          video.requestVideoFrameCallback(() => finish());
          setTimeout(finish, 500);
        } else {
          setTimeout(finish, 60);
        }
      };
      video.addEventListener('seeked', onSeeked);
      player.seekTo(t, true);
      setTimeout(finish, 8000);
    });
  }

  async function capture(maxW, mime, quality) {
    if (video.readyState < 2) await waitFor(() => video.readyState >= 2, 5000);
    const w = video.videoWidth;
    const h = video.videoHeight;
    const scale = maxW && maxW < w ? maxW / w : 1;
    const c = new OffscreenCanvas(Math.round(w * scale), Math.round(h * scale));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(video, 0, 0, c.width, c.height);
    const blob = await c.convertToBlob({ type: mime || 'image/png', quality });
    return { blob, width: c.width, height: c.height };
  }

  async function init() {
    player = await waitFor(() => {
      const p = document.getElementById('movie_player');
      return p && typeof p.seekTo === 'function' && typeof p.getAvailableQualityLevels === 'function' ? p : null;
    });
    if (!player) throw new Error('The YouTube player did not load.');

    player.mute && player.mute();
    player.playVideo && player.playVideo();

    const levels = await waitFor(() => {
      const l = player.getAvailableQualityLevels();
      return l && l.length ? l : null;
    }, 25000);
    if (!levels) {
      const reason = document.querySelector('.ytp-error-content-wrap-reason, .ytp-error');
      throw new Error((reason && reason.textContent.trim()) ||
        'The video would not start. It may still be processing, or embedding may be turned off for it.');
    }

    const best = levels.find((l) => l !== 'auto');
    try { player.setPlaybackQualityRange(best, best); } catch (_) { /* older API */ }
    try { player.setPlaybackQuality && player.setPlaybackQuality(best); } catch (_) { /* deprecated */ }

    video = await waitFor(() => player.querySelector('video'));
    if (!video) throw new Error('No video element found in the player.');

    // Let any pre-roll finish (rare on your own video, but possible).
    if (player.classList.contains('ad-showing')) {
      post({ type: 'status', message: 'Waiting for an ad to finish…' });
      await waitFor(() => !player.classList.contains('ad-showing'), 120000, 250);
    }

    // Play briefly so YouTube switches to the top quality and reports fps.
    await waitFor(() => player.getPlaybackQuality && player.getPlaybackQuality() === best && video.videoWidth > 0, 8000, 150);
    const fps = (await waitFor(detectFps, 3000, 150)) || 30;

    player.pauseVideo();
    await seek(0);

    return {
      duration: player.getDuration(),
      fps,
      width: video.videoWidth,
      height: video.videoHeight,
      quality: best,
    };
  }

  const ready = init()
    .then((info) => { post({ type: 'ready', ...info }); return info; })
    .catch((err) => { post({ type: 'error', message: String((err && err.message) || err) }); throw err; });

  async function handle(d) {
    await ready;
    switch (d.cmd) {
      case 'seek': {
        await seek(d.t);
        post({ type: 'seeked', id: d.id, t: video.currentTime });
        break;
      }
      case 'capture': {
        const out = await capture(d.maxW, d.mime, d.quality);
        post({ type: 'frame', id: d.id, ...out });
        break;
      }
      case 'strip': {
        for (let i = 0; i < d.times.length; i++) {
          await seek(d.times[i]);
          const out = await capture(d.maxW, 'image/jpeg', 0.8);
          post({ type: 'stripFrame', index: i, ...out });
        }
        post({ type: 'stripDone', id: d.id });
        break;
      }
      case 'info': {
        post({ type: 'info', id: d.id, width: video.videoWidth, height: video.videoHeight, quality: player.getPlaybackQuality() });
        break;
      }
      default:
        post({ type: 'error', id: d.id, message: 'Unknown command ' + d.cmd });
    }
  }

  let chain = Promise.resolve();
  window.addEventListener('message', (e) => {
    if (e.origin !== STUDIO || e.source !== window.parent) return;
    const d = e.data;
    if (!d || !d.ytfp || !d.cmd) return;
    chain = chain
      .then(() => handle(d))
      .catch((err) => post({ type: 'error', id: d.id, message: String((err && err.message) || err) }));
  });
})();
