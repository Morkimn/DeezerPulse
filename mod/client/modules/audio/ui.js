  /* ---------- Audio Settings Tab, Profiles & Local File Analysis ---------- */
  (function () {
    const AudioMath = window.CleanDeezerAudioMath;
    const mod = window.CleanDeezer?.modules?.get("audio");
    if (!mod) return;

    Object.assign(mod, {
      async _analyzeLocalFiles(files, statusEl) {
        if (this._analyzing || !files?.length) return;
        this._analyzing = true;
        const CD = this._CD;
        const map = { ...this._getLocalGainMap() };
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioCtx();

        try {
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            statusEl.textContent = `Анализ (${i + 1}/${files.length}): ${f.name}...`;
            try {
              const buf = await f.arrayBuffer();
              const audioBuf = await ctx.decodeAudioData(buf);
              let sumSq = 0;
              let count = 0;
              for (let ch = 0; ch < audioBuf.numberOfChannels; ch++) {
                const data = audioBuf.getChannelData(ch);
                for (let j = 0; j < data.length; j += 4) {
                  sumSq += data[j] * data[j];
                  count++;
                }
              }
              const rms = Math.sqrt(sumSq / Math.max(1, count));
              const db = 20 * Math.log10(Math.max(1e-6, rms));
              // Approximate LUFS adjustment relative to -14 dBFS RMS target
              const gainDb = Math.max(-14, Math.min(10, -14 - db));
              const cleanName = f.name.replace(/\.[^.]+$/, "").toLowerCase();
              map[cleanName] = Number(gainDb.toFixed(2));
            } catch {}
          }
          CD.setSetting("audio:localGains", map);
          statusEl.textContent = `Готово! Проанализировано файлов: ${files.length}.`;
          CD.toast(`Анализ громкости завершён (${files.length} файлов).`);
        } finally {
          ctx.close().catch(() => {});
          this._analyzing = false;
        }
      },

      _profiles(el) {
        const CD = this._CD;
        const defaults = { logVolume: true, logVolumeExp: 2.5, eqEnabled: false, eqGains: AudioMath.EQ_PRESETS.flat.gains,
          eqPreset: "flat", normalize: false, targetLufs: -14, crossfadeSec: 0, crossfadeMode: "overlap", smoothCurve: true };
        const card = document.createElement("div");
        card.className = "cd-card";
        card.innerHTML = '<div class="cd-card-title">Профили звука</div><p class="cd-muted">Эквалайзер, кривая, нормализация и переходы. Положение громкости сохраняется отдельно в плеере.</p>';
        for (const [id, label] of [["headphones", "Наушники"], ["speakers", "Колонки"], ["other", "Другой"]]) {
          const key = "audio:profile:" + id;
          const row = document.createElement("div");
          row.className = "cd-row";
          row.style.cssText = "flex-wrap:wrap;margin-top:10px";
          row.innerHTML = '<span style="flex:1"></span><button class="cd-btn secondary">Сохранить</button><button class="cd-btn">Применить</button>';
          row.firstChild.textContent = label;
          const [save, load] = row.querySelectorAll("button");
          load.disabled = !CD.getSetting(key, null);
          save.onclick = () => {
            const values = {};
            for (const [k, fallback] of Object.entries(defaults)) values[k] = CD.getSetting("audio:" + k, fallback);
            CD.setSetting(key, values);
            load.disabled = false;
            CD.toast("Сохранён профиль «" + label + "»");
          };
          load.onclick = () => {
            const values = CD.getSetting(key, {});
            for (const [k, fallback] of Object.entries(defaults)) CD.setSetting("audio:" + k, values[k] ?? fallback);
            this._reapplyLogVolume();
            this._syncEq();
            this._render(el);
            CD.toast("Применён профиль «" + label + "»");
          };
          card.appendChild(row);
        }
        el.appendChild(card);
      },

      _render(el) {
        const CD = this._CD;
        el.innerHTML = "";

        const volCard = document.createElement("div");
        volCard.className = "cd-card";
        volCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Громкость</div>`;
        CD.renderSettingsSchema(volCard, [
          {
            key: "audio:limitPercent", type: "range", min: 1, max: 100, step: 1, unit: "%", default: 10,
            label: "Предел громкости",
            hint: "При 10% весь ползунок охватывает прежние 0–10%. Увеличивай предел постепенно. Он общий для всех профилей.",
            onChange: () => this._reapplyLogVolume()
          },
          {
            key: "audio:logVolume",
            type: "toggle",
            label: "Степенная кривая громкости",
            hint: "Без кривой шкала линейная. Предел громкости остаётся в силе.",
            default: true,
            onChange: () => this._reapplyLogVolume()
          },
          {
            key: "audio:logVolumeExp",
            type: "range",
            label: "Плавность кривой",
            hint: "1 — линейная шкала. Чем выше значение, тем тише середина шкалы.",
            min: 1,
            max: 3.5,
            step: 0.1,
            unit: "x",
            default: 2.5,
            onChange: () => this._reapplyLogVolume()
          }
        ]);
        el.appendChild(volCard);
        this._profiles(el);

        const cfCard = document.createElement("div");
        cfCard.className = "cd-card";
        cfCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Кроссфейд</div>`;
        CD.renderSettingsSchema(cfCard, [
          {
            key: "audio:crossfadeMode",
            type: "select",
            label: "Переход между треками",
            hint: "Наложение: два трека звучат вместе на стыке (как в Spotify / Яндекс Музыке)",
            default: "overlap",
            options: [
              { value: "overlap", label: "Наложение треков (кроссфейд)" },
              { value: "fade", label: "Плавное затухание без наложения" }
            ]
          },
          {
            key: "audio:crossfadeSec",
            type: "range",
            label: "Длительность",
            hint: "Сколько секунд два трека звучат вместе (0 с — выключено)",
            min: 0,
            max: 12,
            step: 0.5,
            unit: " с",
            onChange: () => this._reapplyLogVolume(),
            default: 0
          },
          {
            key: "audio:smoothCurve",
            type: "toggle",
            label: "Громкость при переходе: ровнее (Equal-Power)",
            hint: "Меньше проседает громкость в середине перехода (cos/sin)",
            default: true
          },
          {
            key: "audio:playPauseFade",
            type: "toggle",
            label: "Плавный старт и пауза (~200 мс)",
            hint: "Мягко затухает звук при паузе и плавно выводит при продолжении (не мешает кроссфейду)",
            default: false,
            onChange: () => this._reapplyLogVolume()
          }
        ]);
        el.appendChild(cfCard);

        const normCard = document.createElement("div");
        normCard.className = "cd-card";
        normCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Нормализация громкости и качество</div>`;
        CD.renderSettingsSchema(normCard, [
          { key: "audio:normalize", type: "toggle", label: "Нормализация громкости треков", hint: "Приводит громкость к единому уровню по метаданным GAIN Deezer и локальному анализу", default: false },
          { key: "audio:targetLufs", type: "range", label: "Целевой уровень громкости", min: -18, max: -10, step: 1, unit: " LUFS", default: -14 },
          { key: "audio:showCodec", type: "toggle", label: "Показывать бейдж кодека и качества", hint: "FLAC / MP3 320 / MP3 128 в левом нижнем углу", default: true }
        ]);

        const analyzeBox = document.createElement("div");
        analyzeBox.className = "cd-schema";
        analyzeBox.innerHTML = `
          <div class="cd-row cd-schema-row">
            <div class="cd-field-copy">
              <div class="cd-field-label">Фоновый анализ локальных треков</div>
              <div class="cd-muted" id="cd-analyze-status">Если у загруженных MP3/FLAC нет данных громкости — проанализируйте их здесь</div>
            </div>
            <button type="button" class="cd-btn secondary" id="cd-analyze-btn">Выбрать файлы</button>
            <input type="file" id="cd-analyze-input" accept="audio/*" multiple style="display:none">
          </div>
        `;
        const fileInp = analyzeBox.querySelector("#cd-analyze-input");
        const statusEl = analyzeBox.querySelector("#cd-analyze-status");
        analyzeBox.querySelector("#cd-analyze-btn").addEventListener("click", () => fileInp.click());
        fileInp.addEventListener("change", () => this._analyzeLocalFiles(fileInp.files, statusEl));
        normCard.appendChild(analyzeBox);
        el.appendChild(normCard);
      }
    });
  })();
