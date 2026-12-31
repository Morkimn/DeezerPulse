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
      this._interval = CD.every(1000, st => this._tick(st));
    },

    teardown(CD) {
      this._cancel(false);
      this._interval?.();
      CD.tabs.delete("sleep");
    },

    _startMinutes(minutes) {
      this._state = {
        mode: "duration",
        endAt: Date.now() + minutes * 60 * 1000,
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
        index: st.index,
        fading: false
      };
      this._CD.toast("Пауза после текущего трека.");
      this._CD.renderPanel();
    },

    _cancel(notify = true) {
      if (this._state?.fading) this._CD.volume.apply("sleep", 1);
      this._state = null;
      if (notify) this._CD?.toast("Таймер сна отменён");
      this._CD?.renderPanel();
    },

    _tick(state) {
      if (!this._state) return;
      const CD = this._CD;
      const st = state === undefined ? CD.dz.state() : state;

      const timer = this._state;
      if (timer.mode === "track" && st?.playing === false && st.count === 0 && !st.song?.id) {
        this._cancel(false);
        return;
      }
      if (timer.mode === "track" && !timer.attempts) {
        if (!st?.song?.id) return;
        const moved = Number.isInteger(timer.index) && Number.isInteger(st.index) &&
          st.index !== timer.index && st.position < 2;
        if (st.song.id === timer.trackId && !moved) return;
      }

      const leftMs = timer.mode === "track" ? 0 : timer.endAt - Date.now();
      if (leftMs <= 0) {
        // Confirm on a later sample, even if the player accepted the command.
        if ((st?.song?.id && st.playing === false && timer.attempts) ||
            (timer.mode === "duration" && st && !st.song?.id)) {
          this._cancel(false);
          CD.toast("Таймер сна: воспроизведение остановлено");
        } else if (timer.attempts >= 3) {
          this._cancel(false);
          CD.toast("Таймер сна: не удалось подтвердить остановку воспроизведения");
        } else {
          timer.attempts = (timer.attempts || 0) + 1;
          try { CD.dz.pause(); } catch (error) { CD.diag("sleep-timer", error); }
        }
        return;
      }

      if (leftMs <= 60000) {
        this._state.fading = true;
        CD.volume.apply("sleep", leftMs / 60000, st?.volume);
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
            <div class="cd-field-copy">
              <div class="cd-card-title">Таймер активен</div>
              <div class="cd-muted" style="margin-top:4px">${statusText}</div>
            </div>
            <button type="button" class="cd-btn danger" id="cd-sleep-cancel">Отменить</button>
          </div>
        `;
        card.querySelector("#cd-sleep-cancel").addEventListener("click", () => this._cancel(true));
      } else {
        card.innerHTML = `
          <div class="cd-card-title" style="margin-bottom:12px">Поставить на паузу через</div>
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
