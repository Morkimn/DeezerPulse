  /* ---------- Deezer Player & DOM Adapter ---------- */
  (function () {
    const CD = window.CleanDeezer;
    if (!CD) return;

    const SELECTORS = Object.freeze({
      playBtn: '[data-testid="play_button_play"]',
      pauseBtn: '[data-testid="play_button_pause"]',
      prevBtn: '[data-testid="previous_track_button"]',
      nextBtn: '[data-testid="next_track_button"]',
      playerBar: '#page_player, [data-testid="player_bar"]',
      playerRange: '#page_player input[type="range"], [data-testid="player_bar"] input[type="range"]',
      sidebar: '#page_sidebar, nav, [data-testid="sidebar"]'
    });

    const adapter = {
      SELECTORS,

      raw() {
        return typeof window.dzPlayer === "object" && window.dzPlayer ? window.dzPlayer : null;
      },

      findAudio() {
        return document.querySelector?.("audio") || null;
      },

      health() {
        const p = this.raw();
        return {
          ok: Boolean(p && (p.control || this.findAudio())),
          player: Boolean(p),
          control: Boolean(p?.control),
          audio: Boolean(this.findAudio()),
          playerBar: Boolean(document.querySelector?.(SELECTORS.playerBar)),
          sidebar: Boolean(document.querySelector?.(SELECTORS.sidebar))
        };
      },

      song(s) {
        if (!s || !s.SNG_ID) return null;
        const gainVal = s.GAIN !== undefined && s.GAIN !== null && s.GAIN !== "" ? Number(s.GAIN) : null;
        return {
          id: String(s.SNG_ID),
          title: String(s.SNG_TITLE || ""),
          version: String(s.VERSION || ""),
          artistId: String(s.ART_ID || ""),
          artist: String(s.ART_NAME || ""),
          albumId: String(s.ALB_ID || ""),
          album: String(s.ALB_TITLE || ""),
          cover: /^[0-9a-f]{32}$/.test(s.ALB_PICTURE || "") ? s.ALB_PICTURE : "",
          duration: Number(s.DURATION) || 0,
          explicit: String(s.EXPLICIT_LYRICS) === "1",
          gain: Number.isFinite(gainVal) ? gainVal : null,
          filesizeFlac: Number(s.FILESIZE_FLAC) || 0,
          filesizeMp3_320: Number(s.FILESIZE_MP3_320) || 0,
          filesizeMp3_128: Number(s.FILESIZE_MP3_128) || 0,
          rawQuality: s.QUALITY ?? s.FORMAT ?? null
        };
      },

      coverUrl(md5, size = 250) {
        if (!md5) return "";
        return `https://cdn-images.dzcdn.net/images/cover/${md5}/${size}x${size}-000000-80-0-0.jpg`;
      },

      state() {
        const p = this.raw();
        if (!p) return null;
        const list = typeof p.getTrackList === "function" ? p.getTrackList() : [];
        const index = Number(p.getIndexSong?.()) || 0;
        const fmt = typeof p.getAudioQuality === "function"
          ? p.getAudioQuality()
          : (typeof p.getCurrentFormat === "function" ? p.getCurrentFormat() : null);
        return {
          song: this.song(p.getCurrentSong?.()),
          position: Number(p.getPosition?.()) || 0,
          duration: Number(p.getDuration?.()) || 0,
          playing: Boolean(p.isPlaying?.()),
          volume: typeof p.getVolume === "function" ? Number(p.getVolume()) : null,
          audioFormat: fmt,
          index,
          count: Array.isArray(list) ? list.length : 0
        };
      },

      // Only the latest user request may replace playback after an async lookup.
      beginPlayback() {
        this.playbackSession = Symbol();
        return this.playbackRequest = this.playbackSession;
      },

      _paused() {
        // Cancel pending starts while keeping the current queue resumable.
        this.playbackRequest = Symbol();
        CD.emit("player:pause-request");
        return true;
      },

      play(ids, index = 0) {
        const p = this.raw();
        const clean = (ids || []).map(String).filter((id) => /^\d{1,12}$/.test(id));
        if (!p || !clean.length || typeof p.play !== "function") return false;
        this.beginPlayback();
        p.play({
          type: "track",
          id: clean,
          context: { ID: clean[0], TYPE: "track_page" },
          index: Math.max(0, Math.min(clean.length - 1, index)),
          autoplay: true,
          radio: false
        });
        return true;
      },

      queue(ids) {
        const p = this.raw();
        const clean = (ids || []).map(String).filter((id) => /^\d{1,12}$/.test(id));
        if (!p || !clean.length || typeof p.play !== "function") return false;
        p.play({
          type: "track",
          id: clean,
          context: { ID: clean[0], TYPE: "track_page" },
          addQueue: true,
          insertIndex: Number(p.getNbSongs?.()) || 0,
          autoplay: false,
          radio: false
        });
        CD.emit("player:queue-auto");
        return true;
      },

      queueNext(ids, onFallback) {
        const p = this.raw();
        const clean = (ids || []).map(String).filter((id) => /^\d{1,12}$/.test(id));
        if (!p || !clean.length || typeof p.play !== "function") return false;
        const curIdx = Number(p.getIndexSong?.());
        const insertIndex = Number.isFinite(curIdx) && curIdx >= 0 ? curIdx + 1 : 1;
        try {
          p.play({
            type: "track",
            id: clean,
            context: { ID: clean[0], TYPE: "track_page" },
            addNext: true,
            addQueue: false,
            insertIndex,
            autoplay: false,
            radio: false
          });
          CD.emit("player:queue-auto");
          CD.diag?.("queueNext:", clean.length, "tracks at index", insertIndex);
          return true;
        } catch (err) {
          CD.diag?.("queueNext failed, falling back to queue:", err);
          const queued = this.queue(clean);
          if (queued) onFallback?.();
          return queued;
        }
      },

      pause() {
        const p = this.raw();
        if (p?.control?.pause) {
          if (p.control.pause() === false) return false;
          return this._paused();
        }
        const btn = document.querySelector?.(SELECTORS.pauseBtn);
        if (btn && !btn.disabled && btn.getAttribute?.("aria-disabled") !== "true") {
          btn.click();
          return this._paused();
        }
        const audio = this.findAudio();
        if (audio && !audio.paused) {
          audio.pause();
          return this._paused();
        }
        return false;
      },

      togglePlay() {
        const p = this.raw();
        const playing = Boolean(p?.isPlaying?.());
        if (playing) return this.pause();
        if (p?.control?.play) { p.control.play(); return true; }
        const btn = document.querySelector?.(SELECTORS.playBtn);
        if (btn) { btn.click(); return true; }
        const audio = this.findAudio();
        if (audio) {
          if (audio.paused) audio.play().catch(() => {});
          else {
            audio.pause();
            return this._paused();
          }
          return true;
        }
        return false;
      },

      prev() {
        const p = this.raw();
        if (p?.control?.prevSong) { p.control.prevSong(); return true; }
        const btn = document.querySelector?.(SELECTORS.prevBtn);
        if (btn) { btn.click(); return true; }
        return false;
      },

      next() {
        const p = this.raw();
        if (p?.control?.nextSong) return p.control.nextSong() !== false;
        const btn = document.querySelector?.(SELECTORS.nextBtn);
        if (btn && !btn.disabled && btn.getAttribute?.("aria-disabled") !== "true") { btn.click(); return true; }
        return false;
      },

      setVolume(val) {
        const p = this.raw();
        const clamped = Math.max(0, Math.min(1, Number(val)));
        if (p?.control?.setVolume) {
          p.control.setVolume(clamped);
          return true;
        }
        const audio = this.findAudio();
        if (audio) {
          audio.volume = clamped;
          return true;
        }
        return false;
      },

      seek(seconds) {
        const p = this.raw();
        const dur = Number(p?.getDuration?.()) || Number(this.findAudio()?.duration) || 0;
        if (dur <= 0) return false;
        const targetSec = Math.max(0, Math.min(dur, Number(seconds) || 0));
        const frac = targetSec / dur;
        let acted = false;
        try {
          if (typeof p?.control?.seek === "function") {
            p.control.seek(frac);
            acted = true;
          } else if (typeof p?.seek === "function") {
            p.seek(frac);
            acted = true;
          }
        } catch {}
        const audio = this.findAudio();
        if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
          try {
            if (!acted || Math.abs(audio.currentTime - targetSec) > 1.5) {
              audio.currentTime = targetSec;
              acted = true;
            }
          } catch {}
        }
        if (!acted) {
          const slider = document.querySelector?.(SELECTORS.playerRange);
          if (slider) {
            const max = Number(slider.max) || 100;
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement?.prototype || {}, "value")?.set;
            if (setter) setter.call(slider, String(frac * max));
            else slider.value = String(frac * max);
            slider.dispatchEvent(new Event("input", { bubbles: true }));
            slider.dispatchEvent(new Event("change", { bubbles: true }));
            acted = true;
          }
        }
        return acted;
      }
    };

    CD.dz = adapter;
    CD.adapter = adapter;
  })();
