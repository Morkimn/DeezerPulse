window.CleanDeezer.register({
    id: "queues",
    title: "Сохранённые очереди",
    description: "Сохраняет порядок треков и номер текущей песни на этом компьютере.",
    setup(CD) {
      this._CD = CD;
      CD.registerTab("queues", { title: "Очереди", group: "Аудио и плеер", order: 25, render: el => this._render(el) });
    },
    teardown(CD) { CD.tabs.delete("queues"); },

    _capture(name) {
      const player = this._CD.dz.raw();
      const list = player?.getTrackList?.();
      if (!Array.isArray(list) || !list.length) return null;
      const ids = list.map(t => String(t?.SNG_ID ?? t?.id ?? t));
      if (ids.some(id => !/^\d{1,12}$/.test(id))) return null;
      const index = Math.max(0, Math.min(ids.length - 1, Number(player.getIndexSong?.()) || 0));
      return { name: name.trim() || new Date().toLocaleString(), ids, index };
    },

    _render(el) {
      const CD = this._CD;
      const items = CD.getSetting("queues:saved", []);
      el.innerHTML = '<div class="cd-card"><div class="cd-card-title">Текущая очередь</div><div class="cd-row" style="flex-wrap:wrap;margin-top:12px"><input class="cd-input" maxlength="60" placeholder="Название очереди"><button class="cd-btn">Сохранить</button></div><p class="cd-muted">Восстановление заменит очередь и запустит сохранённый трек с начала.</p></div>';
      const save = next => {
        CD.setSetting("queues:saved", next);
        if (JSON.stringify(CD.getSetting("queues:saved", [])) !== JSON.stringify(next)) CD.toast("Не удалось сохранить очередь. Проверьте свободное место.");
        this._render(el);
      };
      el.querySelector("button").onclick = () => {
        const snapshot = this._capture(el.querySelector("input").value);
        if (!snapshot) return CD.toast("Очередь пуста или содержит неподдерживаемые записи");
        save([snapshot, ...items]);
      };
      items.forEach((entry, i) => {
        const card = document.createElement("div");
        card.className = "cd-card";
        card.innerHTML = '<div class="cd-card-title" style="overflow-wrap:anywhere"></div><div class="cd-row" style="margin-top:10px;flex-wrap:wrap"><button class="cd-btn">Восстановить</button><button class="cd-btn secondary">В конец очереди</button><button class="cd-btn danger">Удалить</button></div>';
        card.firstChild.textContent = entry.name + " · " + (entry.index + 1) + " / " + entry.ids.length;
        const [play, append, remove] = card.querySelectorAll("button");
        play.onclick = () => { if (!CD.dz.play(entry.ids, entry.index)) CD.toast("Плеер недоступен"); };
        append.onclick = () => CD.toast(CD.dz.queue(entry.ids) ? "Добавлено в очередь" : "Плеер недоступен");
        remove.onclick = () => save(items.filter((_, n) => n !== i));
        el.appendChild(card);
      });
    }
  });
