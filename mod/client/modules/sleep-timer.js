  window.CleanDeezer.register({
    id: "sleep-timer",
    title: "Таймер сна",
    description: "Ставит музыку на паузу через заданное время или в конце трека с плавным затуханием громкости за 60 секунд.",
    defaultEnabled: true,

    _state: null,
    _interval: null,

    setup(CD) {
      this._CD = CD;
      CD.registerTab("sleep", {
        title: "Таймер сна",
        group: "Аудио и плеер",
        order: 20,
        render: (el) => this._render(el)
      });
      this._interval = setInterval(() => this._tick(), 1000);
    },

    teardown(CD) {
      this._cancel(false);
      clearInterval(this._interval);
      CD.tabs.delete("sleep");
    },

    _startMinutes(minutes) {
      const st = this._CD.dz.state();
      this._state = {
        mode: "duration",
        endAt: Date.now() + minutes * 60 * 1000,
        startVolume: st?.volume ?? null,
        fading: false
      };
      this._CD.toast(`Таймер сна: ${minutes} мин.`);
      this._CD.renderPanel();
    },

    _startEndOfTrack() {
      const st = this._CD.dz.state();
      if (!st?.song?.id) {
        this._CD.toast("Сейчас ничего не играет.");
        return;
      }
      this._state = {
        mode: "track",
        trackId: st.song.id,
        startVolume: st.volume ?? null
      };
      this._CD.toast("Пауза после текущего трека.");
      this._CD.renderPanel();
    },

    _cancel(notify = true) {
      if (this._CD) this._CD._sleepFading = false;
      if (this._state?.fading && this._state.startVolume !== null) {
        this._CD.dz.setVolume(this._state.startVolume);
      }
      this._state = null;
      if (notify) this._CD?.toast("Таймер сна отменён");
      this._CD?.renderPanel();
    },

    _tick() {
      if (!this._state) return;
      const CD = this._CD;
      const st = CD.dz.state();

      if (this._state.mode === "track") {
        if (!st?.song?.id || st.song.id !== this._state.trackId) {
          CD._sleepFading = false;
          CD.dz.pause();
          this._state = null;
          CD.toast("Таймер сна: воспроизведение остановлено");
          CD.renderPanel();
        }
        return;
      }

      const leftMs = this._state.endAt - Date.now();
      if (leftMs <= 0) {
        CD._sleepFading = false;
        CD.dz.pause();
        if (this._state.startVolume !== null) {
          setTimeout(() => CD.dz.setVolume(this._state.startVolume), 600);
        }
        this._state = null;
        CD.toast("Таймер сна: воспроизведение остановлено");
        CD.renderPanel();
        return;
      }

      if (leftMs <= 60000 && this._state.startVolume !== null) {
        this._state.fading = true;
        CD._sleepFading = true;
        const ratio = Math.max(0.02, leftMs / 60000);
        CD.dz.setVolume(this._state.startVolume * ratio);
      }
    },

    _render(el) {
      el.innerHTML = "";
      const card = document.createElement("div");
      card.className = "cd-card";

      if (this._state) {
        const statusText =
          this._state.mode === "track"
            ? "Остановка после завершения текущего трека"
            : `Осталось: ${Math.max(1, Math.ceil((this._state.endAt - Date.now()) / 60000))} мин.`;
        card.innerHTML = `
          <div class="cd-row">
            <div>
              <div style="font-weight:600">Таймер активен</div>
              <div class="cd-muted" style="margin-top:4px">${statusText}</div>
            </div>
            <button type="button" class="cd-btn danger" id="cd-sleep-cancel">Отменить</button>
          </div>
        `;
        card.querySelector("#cd-sleep-cancel").addEventListener("click", () => this._cancel(true));
      } else {
        card.innerHTML = `
          <div style="font-weight:600;margin-bottom:10px">Поставить на паузу через:</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            <button type="button" class="cd-btn secondary" data-min="15">15 мин</button>
            <button type="button" class="cd-btn secondary" data-min="30">30 мин</button>
            <button type="button" class="cd-btn secondary" data-min="45">45 мин</button>
            <button type="button" class="cd-btn secondary" data-min="60">60 мин</button>
            <button type="button" class="cd-btn" data-track="1">В конце трека</button>
          </div>
        `;
        card.querySelectorAll("button[data-min]").forEach((btn) => {
          btn.addEventListener("click", () => this._startMinutes(Number(btn.dataset.min)));
        });
        card.querySelector("button[data-track]").addEventListener("click", () => this._startEndOfTrack());
      }

      el.appendChild(card);
    }
  });
