  Object.assign(window.CleanDeezer.modules.get("lyrics"), {
    _closeFloatWin() {
      try { this._floatWin?.close(); } catch {}
      this._floatWin = null;
    },

    _toggleFloatWin() {
      if (this._floatWin && !this._floatWin.closed) {
        this._closeFloatWin();
        return;
      }
      try {
        const win = window.open("about:blank", "cd-lyrics-pip", "width=460,height=148,resizable=yes");
        if (!win) return this._CD.toast("Не удалось открыть плавающее окно текста");
        this._floatWin = win;
        if (!win.document.head || !win.document.body) {
          win.document.open();
          win.document.write('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>');
          win.document.close();
        }
        win.document.title = "Deezer · Текст";
        const style = win.document.createElement("style");
        style.textContent = `
          * { box-sizing: border-box; margin: 0; padding: 0; }
          html, body {
            width: 100%; height: 100%; overflow: hidden;
            background: rgba(16, 16, 22, 0.96); color: #f4f4f6;
            font-family: 'Segoe UI', system-ui, sans-serif;
            user-select: none; display: flex; flex-direction: column;
            border: 1px solid rgba(255,255,255,0.1);
          }
          .bar {
            height: 28px; flex-shrink: 0; display: flex; align-items: center;
            justify-content: space-between; padding: 0 10px;
            border-bottom: 1px solid rgba(255,255,255,0.07);
            -webkit-app-region: drag; font-size: 11px; color: rgba(255,255,255,0.55);
          }
          .bar-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 82%; }
          .bar-close {
            -webkit-app-region: no-drag; background: transparent; border: none;
            color: rgba(255,255,255,0.7); width: 24px; height: 24px; border-radius: 6px;
            cursor: pointer; font-size: 14px; line-height: 1;
          }
          .bar-close:hover { background: #e81123; color: #fff; }
          .body {
            flex: 1; display: flex; flex-direction: column; align-items: center;
            justify-content: center; text-align: center; padding: 10px 18px; gap: 6px; cursor: pointer;
          }
          .cur { font-size: 19px; font-weight: 700; line-height: 1.25; color: #fff; text-shadow: 0 2px 16px rgba(162,56,255,0.45); }
          .nxt { font-size: 13px; font-weight: 500; color: rgba(255,255,255,0.45); }
        `;
        win.document.head.appendChild(style);
        win.document.body.innerHTML = `
          <div class="bar"><span class="bar-title" id="fl-track">Deezer · Текст</span><button type="button" class="bar-close" id="fl-close">×</button></div>
          <div class="body" id="fl-body" title="Клик — пауза / играть"><div class="cur" id="fl-cur">…</div><div class="nxt" id="fl-nxt"></div></div>
        `;
        win.document.getElementById("fl-close").addEventListener("click", () => this._closeFloatWin());
        win.document.getElementById("fl-body").addEventListener("click", () => this._CD.dz.togglePlay());
        const onClose = () => { this._floatWin = null; };
        win.addEventListener("pagehide", onClose);
        win.addEventListener("beforeunload", onClose);
        this._tick(true);
      } catch {
        this._CD.toast("Не удалось открыть плавающее окно текста");
      }
    },

    _syncFloatWin(song, idx) {
      const win = this._floatWin;
      if (!win || win.closed) return;
      const doc = win.document;
      const tr = doc.getElementById("fl-track");
      const cur = doc.getElementById("fl-cur");
      const nxt = doc.getElementById("fl-nxt");
      if (tr && song) tr.textContent = `${song.artist ? song.artist + " — " : ""}${song.title || ""}`;
      if (cur) cur.textContent = idx >= 0 && this._lines[idx] ? this._lines[idx].text : (this._lines.length ? "♪" : "Нет синхронного текста");
      if (nxt) nxt.textContent = idx >= 0 && this._lines[idx + 1] ? this._lines[idx + 1].text : "";
    }
  });
