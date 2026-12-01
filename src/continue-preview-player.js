(() => {
  'use strict';

  // Runs only inside the native preview frame. Keep its temporary playback
  // separate from the normal player's volume and resume preferences.
  function prepareContinuePreviewFrame(position, autoConfirmRating = false) {
    if (globalThis.__aniContinuePreviewPrepared) return;
    globalThis.__aniContinuePreviewPrepared = true;
    const saveItem = Storage.prototype.setItem;
    const temporaryKeys = new Set(['ANIME_volume', 'ANIME_mute', 'ANIME_BP']);
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && temporaryKeys.has(key)) return;
      return saveItem.call(this, key, value);
    };
    const soundEnabled = () => document.documentElement?.dataset.aniContinuePreviewSound === 'true';
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!soundEnabled()) this.defaultMuted = this.muted = true;
      return play.call(this);
    };
    const muteMedia = () => {
      if (document.documentElement) document.documentElement.dataset.aniContinuePreviewPrepared = 'true';
      if (soundEnabled()) return;
      for (const media of document.querySelectorAll('video, audio')) {
        media.defaultMuted = media.muted = true;
      }
    };
    new MutationObserver(muteMedia).observe(document, { childList: true, subtree: true });
    document.addEventListener('volumechange', event => {
      if (!soundEnabled() && event.target instanceof HTMLMediaElement && !event.target.muted) event.target.muted = true;
    }, true);
    muteMedia();
    let seekAttempts = 0;
    let starting = false;
    const confirmedButtons = new WeakSet();
    const check = setInterval(() => {
      const root = document.documentElement;
      if (!root) return;
      const video = document.querySelector('#ani_video video');
      const player = document.querySelector('#ani_video')?.player || video?.player;
      const playback = player?.m3u8?.();
      if (playback?.isShowAgeGate?.()) {
        root.dataset.aniContinuePreviewPhase = autoConfirmRating ? 'opening' : 'rating';
        if (autoConfirmRating) {
          const agree = document.querySelector('#ani_video .choose-btn-agree:not(:disabled):not([aria-disabled="true"])');
          if (agree && !confirmedButtons.has(agree)) {
            confirmedButtons.add(agree);
            agree.click();
          }
        }
        return;
      }
      if (player?.error?.() || document.querySelector('.video > .vjs-error')) {
        root.dataset.aniContinuePreviewError = 'player';
        clearInterval(check);
        return;
      }
      const token = playback?.getTokenData?.();
      root.dataset.aniContinuePreviewPhase = playback?.isVideoLoaded?.() ? 'buffering' : 'opening';
      if (!playback?.isVideoLoaded?.() || ![true, 1, '1'].includes(token?.vip) || token.time !== 1) return;
      if (!video || video.seeking || video.readyState < 1) return;
      player.breakPoint?.()?.stop?.();
      const destination = Math.max(0, Math.min(position, video.duration - 0.35));
      if (!Number.isFinite(destination)) return;
      if (Math.abs(video.currentTime - destination) > 0.5) {
        if (seekAttempts++ >= 2) clearInterval(check);
        else video.currentTime = destination;
        return;
      }
      if (video.paused) {
        if (!starting) {
          starting = true;
          video.play().catch(error => {
            document.documentElement.dataset.aniContinuePreviewError = error.name;
          }).finally(() => { starting = false; });
        }
        return;
      }
      if (video.readyState < 2) return;
      clearInterval(check);
      root.dataset.aniContinuePreviewReady = 'true';
    }, 75);
  }

  if (window === window.top) {
    globalThis.AniPrepareContinuePreviewFrame = prepareContinuePreviewFrame;
    return;
  }
  const previewParams = new URLSearchParams(location.search);
  const rawPosition = previewParams.get('aniContinuePreview');
  if (location.pathname !== '/animeVideo.php' || rawPosition === null) return;
  const position = Number(rawPosition);
  if (!Number.isFinite(position) || position < 0) return;
  try {
    if (window.parent.location.origin !== location.origin || !['/', '/index.php'].includes(window.parent.location.pathname)) return;
  } catch { return; }
  prepareContinuePreviewFrame(position, true);
})();
