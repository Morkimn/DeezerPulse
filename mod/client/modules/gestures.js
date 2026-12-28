  window.CleanDeezer.register({
    id: "gestures",
    title: "Жесты и колёсико мыши",
    description: "Колёсико на громкости меняет звук (±5%), колёсико на обложке плеера перематывает трек (±5 сек).",
    defaultEnabled: true,

    setup(CD) {
      this._onWheel = (e) => {
        const badge = document.getElementById("cd-codec-badge");
        const nextToBadge = (badge?.closest("li") || badge)?.nextElementSibling;
        const volEl =
          e.target.closest?.('[data-testid="volume_button"], [data-testid="volume_slider"], [aria-label*="Volume"], [aria-label*="Громк"], [aria-label*="Звук"], [aria-label*="Mute"]') ||
          (nextToBadge && nextToBadge.contains(e.target) ? nextToBadge : null);
        if (volEl) {
          const st = CD.dz.state();
          if (st?.volume === null || st?.volume === undefined) return;
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.05 : -0.05;
          CD.dz.setVolume(st.volume + delta);
          return;
        }

        const coverEl = e.target.closest?.('#page_player img, [data-testid="player_bar"] img');
        if (coverEl) {
          const st = CD.dz.state();
          if (!st || !st.duration) return;
          e.preventDefault();
          const delta = e.deltaY < 0 ? 5 : -5;
          CD.dz.seek(st.position + delta);
        }
      };

      document.addEventListener("wheel", this._onWheel, { passive: false, capture: true });
    },

    teardown() {
      if (this._onWheel) {
        document.removeEventListener("wheel", this._onWheel, { capture: true });
      }
    }
  });
