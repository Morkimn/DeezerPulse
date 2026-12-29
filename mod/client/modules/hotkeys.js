  const DEFAULT_HOTKEYS = [
    { id: "open-settings", label: "Открыть настройки мода", combo: "Alt+KeyM", display: "Alt + M" },
    { id: "toggle-lyrics", label: "Открыть / закрыть тексты песен", combo: "Alt+KeyL", display: "Alt + L" },
    { id: "toggle-pip", label: "Открыть / закрыть мини-плеер (PiP)", combo: "Alt+KeyP", display: "Alt + P" },
    { id: "block-track", label: "Добавить текущий трек в «Не рекомендовать»", combo: "Alt+KeyB", display: "Alt + B" },
    { id: "play-mix", label: "Запустить микс «Для тебя»", combo: "Alt+Shift+KeyM", display: "Alt + Shift + M" }
  ];

  function formatEventCombo(e) {
    const parts = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");
    if (e.code && !["ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight"].includes(e.code)) {
      parts.push(e.code);
    }
    return parts.join("+");
  }

  function prettyCombo(combo) {
    return String(combo || "")
      .replace(/Key([A-Z])/g, "$1")
      .replace(/Digit(\d)/g, "$1")
      .replace(/\+/g, " + ");
  }

  window.CleanDeezer.register({
    id: "hotkeys",
    title: "Горячие клавиши",
    description: "Быстрое управление окном настроек, текстами, мини-плеером, миксами и чёрным списком",
    defaultEnabled: true,
    ownTab: true,

    _onKey: null,

    setup(CD) {
      this._CD = CD;
      CD.registerTab("hotkeys", {
        title: "Горячие клавиши",
        group: "Общие",
        order: 40,
        render: (el) => this._render(el)
      });

      this._onKey = (e) => {
        if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const combo = formatEventCombo(e);
        if (!combo) return;

        const map = this._getMap();
        if (combo === map["block-track"]) {
          e.preventDefault();
          const song = CD.dz.state()?.song;
          const recoMod = CD.modules.get("reco");
          if (song && recoMod?.active && recoMod._blockTrack) {
            recoMod._blockTrack(song);
            CD.dz.raw()?.control?.nextSong?.();
          } else {
            CD.toast(song ? "Включите «Мою волну» для блокировки" : "Сейчас ничего не играет");
          }
        } else if (combo === map["play-mix"]) {
          e.preventDefault();
          const recoMod = CD.modules.get("reco");
          if (recoMod?.generateMix) recoMod.generateMix("foryou");
        }
      };
      document.addEventListener("keydown", this._onKey);
    },

    teardown(CD) {
      if (this._onKey) document.removeEventListener("keydown", this._onKey);
      CD.tabs.delete("hotkeys");
    },

    _getMap() {
      const saved = this._CD.getSetting("hotkeys:map", {}) || {};
      const out = {};
      for (const hk of DEFAULT_HOTKEYS) {
        out[hk.id] = saved[hk.id] || hk.combo;
      }
      return out;
    },

    _render(el) {
      const map = this._getMap();
      el.innerHTML = "";

      const card = document.createElement("div");
      card.className = "cd-card";
      card.innerHTML = `
        <div class="cd-card-title" style="margin-bottom:4px">Сочетания клавиш</div>
        <div class="cd-muted" style="margin-bottom:12px">Работают внутри окна Deezer, когда курсор не находится в поле ввода</div>
      `;

      const list = document.createElement("div");
      list.className = "cd-schema";
      for (const hk of DEFAULT_HOTKEYS) {
        const row = document.createElement("div");
        row.className = "cd-row cd-schema-row";
        row.innerHTML = `
          <div class="cd-field-label">${hk.label}</div>
          <kbd class="cd-kbd">${prettyCombo(map[hk.id])}</kbd>
        `;
        list.appendChild(row);
      }
      card.appendChild(list);
      el.appendChild(card);
    }
  });
