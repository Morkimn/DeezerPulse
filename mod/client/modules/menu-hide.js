  const SECTION_META = {
    nav: { title: "Навигация", order: 1, canHideWhole: false },
    library: { title: "Библиотека", order: 2, canHideWhole: true, headings: ["библиотека", "library", "ma musique", "favorites"] },
    playlists: { title: "Плейлисты", order: 3, canHideWhole: true, headings: ["плейлисты", "playlists"] },
    other: { title: "Прочее", order: 4, canHideWhole: false }
  };

  window.CleanDeezer.register({
    id: "menu-hide",
    title: "Скрытие разделов меню",
    description: "Группирует пункты левого меню Deezer по разделам и позволяет скрывать отдельные пункты или разделы целиком",
    defaultEnabled: true,
    ownTab: true,

    _observer: null,
    _timer: null,
    _raf: 0,

    setup(CD) {
      this._CD = CD;
      CD.addStyle("menu-hide-base", `[data-cd-menu-hidden="1"] { display: none !important; }`);

      CD.registerTab("menu-hide", {
        title: "Разделы приложения",
        group: "Общие",
        order: 20,
        render: (el) => this._render(el)
      });

      this._schedule();
      this._observer = new MutationObserver(() => this._schedule());
      this._observer.observe(document.body, { childList: true, subtree: true });
      this._timer = setInterval(() => this._apply(), 2000);
    },

    teardown(CD) {
      clearInterval(this._timer);
      if (this._raf) cancelAnimationFrame(this._raf);
      this._observer?.disconnect();
      this._observer = null;
      document.querySelectorAll('[data-cd-menu-hidden="1"]').forEach((el) => el.removeAttribute("data-cd-menu-hidden"));
      CD.removeStyle("menu-hide-base");
      CD.tabs.delete("menu-hide");
    },

    _schedule() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => {
        this._raf = 0;
        this._apply();
      });
    },

    _itemLabel(el) {
      return (
        (el.textContent || "").replace(/\s+/g, " ").trim() ||
        (el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim() ||
        (el.getAttribute("title") || "").replace(/\s+/g, " ").trim()
      );
    },

    _itemKey(el) {
      const rawHref = (el.getAttribute("href") || "").trim();
      if (rawHref) {
        const normHref = rawHref.replace(/^\/[a-z]{2}(?=\/)/i, "").toLowerCase();
        return `href:${normHref}`;
      }
      const label = this._itemLabel(el);
      if (label) return `text:${label.toLowerCase()}`;
      return "";
    },

    _classifySection(key, label) {
      const k = String(key || "").toLowerCase();
      const l = String(label || "").toLowerCase();

      if (
        l.includes("создать плейлист") ||
        l.includes("create a playlist") ||
        l.includes("new playlist")
      ) {
        return "playlists";
      }
      if (
        l.includes("свернуть") ||
        l.includes("развернуть") ||
        l.includes("collapse") ||
        l.includes("expand")
      ) {
        return "other";
      }
      if (
        k.includes("/channels/explore") ||
        k === "href:/" ||
        l === "главная" ||
        l === "home" ||
        l.includes("исследуйте") ||
        l.includes("explore") ||
        l.includes("обзор") ||
        l.includes("радио") ||
        l.includes("radio") ||
        l.includes("концерт") ||
        l.includes("concerts")
      ) {
        return "nav";
      }
      if (
        k.includes("/profile/") ||
        k.includes("/loved") ||
        k.includes("/playlists") ||
        k.includes("/albums") ||
        k.includes("/artists") ||
        k.includes("/podcasts") ||
        k.includes("/shows") ||
        k.includes("/downloads") ||
        l.includes("любимые треки") ||
        l.includes("перемешать мою музыку") ||
        l.includes("плейлисты") ||
        l.includes("альбомы") ||
        l.includes("исполнители") ||
        l.includes("подкасты") ||
        l.includes("загрузки") ||
        l.includes("избранн") ||
        l.includes("favorites") ||
        l.includes("shuffle my music") ||
        l.includes("downloads")
      ) {
        return "library";
      }
      return "other";
    },

    _findVisibleRect(el) {
      let cur = el;
      for (let i = 0; i < 6 && cur; i++) {
        const r = cur.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return r;
        cur = cur.parentElement;
      }
      return null;
    },

    _scanSidebarElements() {
      const maxBottom = Math.max(200, window.innerHeight - 85);
      const nodes = document.querySelectorAll('a, button, [role="link"]');
      const results = [];
      const seenKeys = new Set();

      for (const el of nodes) {
        if (el.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player")) continue;

        const box = el.closest("li") || el;
        const wasHidden = box.getAttribute("data-cd-menu-hidden") === "1";

        // When all items in a <ul> are hidden, <ul> collapses to height 0 — walk up to find sidebar bounds
        const rect = wasHidden ? this._findVisibleRect(box.parentElement) : el.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) continue;
        if (rect.left < 0 || rect.left > 230 || rect.right > 320) continue;
        if (!wasHidden && (rect.top < 40 || rect.bottom > maxBottom)) continue;

        const href = (el.getAttribute("href") || "").toLowerCase();
        if (href.includes("/playlist/") || href.includes("/album/") || href.includes("/artist/") || href.includes("/track/")) {
          continue;
        }

        const key = this._itemKey(el);
        if (!key || seenKeys.has(key)) continue;

        const label = this._itemLabel(el);
        if (!href && (!label || label.length < 2 || label.length > 36)) continue;
        if (label && label.length > 36) continue;

        const known = this._CD.getSetting("menu:knownItems", {}) || {};
        const effectiveLabel = label || known[key] || "";
        const section = this._classifySection(key, effectiveLabel);

        seenKeys.add(key);
        results.push({ key, label: effectiveLabel, box, section });
      }
      return results;
    },

    _findSectionBlocks() {
      // Find sidebar section headings ("Библиотека", "Плейлисты") and their container blocks
      const blocks = { library: [], playlists: [] };
      const maxBottom = Math.max(200, window.innerHeight - 85);
      const els = document.querySelectorAll("h1, h2, h3, h4, p, span, div");
      for (const el of els) {
        if (el.children.length > 1) continue;
        if (el.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player")) continue;
        const txt = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
        if (!txt || txt.length > 24) continue;

        let secId = "";
        if (SECTION_META.library.headings.includes(txt)) secId = "library";
        else if (SECTION_META.playlists.headings.includes(txt)) secId = "playlists";
        if (!secId) continue;

        const wasHidden = el.getAttribute("data-cd-menu-hidden") === "1";
        const rect = wasHidden ? this._findVisibleRect(el.parentElement) : el.getBoundingClientRect();
        if (!rect || rect.left < 0 || rect.left > 230 || rect.right > 310) continue;
        if (!wasHidden && (rect.top < 40 || rect.bottom > maxBottom)) continue;

        blocks[secId].push(el);
      }
      return blocks;
    },

    _hidePlaylistCards(hide) {
      const maxBottom = Math.max(200, window.innerHeight - 85);
      const links = document.querySelectorAll('a[href*="/playlist/"], a[href*="/loved"]');
      for (const a of links) {
        if (a.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player")) continue;
        const box = a.closest("li") || a;
        const wasHidden = box.getAttribute("data-cd-menu-hidden") === "1";
        const rect = wasHidden ? this._findVisibleRect(box.parentElement) : a.getBoundingClientRect();
        if (!rect || rect.left < 0 || rect.left > 230 || rect.right > 310) continue;
        if (!wasHidden && (rect.top < 40 || rect.bottom > maxBottom)) continue;
        // Only playlist cards below the "Плейлисты" section (they have cover images or /playlist/ href)
        if (a.getAttribute("href")?.includes("/playlist/") || a.querySelector("img, svg")) {
          if (a.getAttribute("href")?.includes("/playlist/") || box.closest('[class*="playlist" i]')) {
            if (hide) box.setAttribute("data-cd-menu-hidden", "1");
          }
        }
      }
    },

    _getHiddenSet() {
      return new Set((this._CD.getSetting("menu:hiddenKeys", []) || []).map(String));
    },

    _getHiddenSections() {
      return new Set((this._CD.getSetting("menu:hiddenSections", []) || []).map(String));
    },

    _setHidden(key, hide) {
      const set = this._getHiddenSet();
      if (hide) set.add(key);
      else set.delete(key);
      this._CD.setSetting("menu:hiddenKeys", [...set]);
      this._apply();
    },

    _setSectionHidden(secId, hide) {
      const set = this._getHiddenSections();
      if (hide) set.add(secId);
      else set.delete(secId);
      this._CD.setSetting("menu:hiddenSections", [...set]);
      this._apply();
    },

    _apply() {
      const hidden = this._getHiddenSet();
      const hiddenSecs = this._getHiddenSections();
      const found = this._scanSidebarElements();

      if (found.length) {
        const known = { ...(this._CD.getSetting("menu:knownItems", {}) || {}) };
        let changed = false;
        for (const item of found) {
          if (item.label && known[item.key] !== item.label) {
            known[item.key] = item.label;
            changed = true;
          }
        }
        if (changed) this._CD.setSetting("menu:knownItems", known);
      }

      // Compute exact set of elements to hide BEFORE mutating attributes (prevents flicker & collapse bugs)
      const toHide = new Set();

      const sectionItems = { library: [], playlists: [] };
      for (const item of found) {
        if (sectionItems[item.section]) sectionItems[item.section].push(item);
        if (hidden.has(item.key) || hiddenSecs.has(item.section)) {
          toHide.add(item.box);
        }
      }

      // Hide section headings (and their empty wrapper so no vertical gap remains)
      const headings = this._findSectionBlocks();
      for (const secId of ["library", "playlists"]) {
        const itemsInSec = sectionItems[secId] || [];
        const allItemsHidden = itemsInSec.length > 0 && itemsInSec.every((it) => toHide.has(it.box));
        if (hiddenSecs.has(secId) || (secId === "library" && allItemsHidden)) {
          for (const h of headings[secId] || []) {
            toHide.add(h);
            // Walk up 1-2 levels to collapse empty section wrapper (eliminates blank vertical gap)
            let wrap = h.parentElement;
            for (let depth = 0; depth < 2 && wrap; depth++) {
              if (wrap.id === "page_sidebar" || wrap.tagName === "NAV" || wrap.tagName === "ASIDE") break;
              const children = [...wrap.children];
              const otherVisible = children.some((c) => {
                if (c === h || toHide.has(c)) return false;
                // Check if child is a list whose items are all in toHide
                const listItems = [...c.querySelectorAll("li")];
                if (listItems.length && listItems.every((li) => toHide.has(li))) return false;
                return true;
              });
              if (!otherVisible) {
                toHide.add(wrap);
                wrap = wrap.parentElement;
              } else {
                break;
              }
            }
          }
        }
      }

      // Apply diff cleanly
      document.querySelectorAll('[data-cd-menu-hidden="1"]').forEach((el) => {
        if (!toHide.has(el)) el.removeAttribute("data-cd-menu-hidden");
      });
      for (const el of toHide) {
        el.setAttribute("data-cd-menu-hidden", "1");
      }

      // If whole "Плейлисты" section is hidden, also hide playlist items under it
      if (hiddenSecs.has("playlists")) {
        this._hidePlaylistCards(true);
      }
    },

    _render(el) {
      const CD = this._CD;
      this._apply();
      const found = this._scanSidebarElements();
      const known = CD.getSetting("menu:knownItems", {}) || {};
      const hidden = this._getHiddenSet();
      const hiddenSecs = this._getHiddenSections();

      const list = [];
      const seen = new Set();
      for (const item of found) {
        const displayLabel = item.label || known[item.key] || "";
        if (!displayLabel) continue;
        list.push({ key: item.key, label: displayLabel, section: item.section });
        seen.add(item.key);
      }
      for (const key of hidden) {
        if (!seen.has(key) && known[key]) {
          list.push({ key, label: known[key], section: this._classifySection(key, known[key]) });
          seen.add(key);
        }
      }

      el.innerHTML = "";

      const headCard = document.createElement("div");
      headCard.className = "cd-card";
      const anyHidden = hidden.size > 0 || hiddenSecs.size > 0;
      headCard.innerHTML = `
        <div class="cd-row">
          <div class="cd-field-copy">
            <div class="cd-card-title">Разделы левого меню Deezer</div>
            <div class="cd-muted" style="margin-top:2px">Пункты сгруппированы по разделам. Можно скрывать как отдельные пункты, так и разделы целиком</div>
          </div>
          ${anyHidden ? `<button type="button" class="cd-btn secondary" id="cd-menu-reset">Показать все</button>` : ""}
        </div>
      `;
      headCard.querySelector("#cd-menu-reset")?.addEventListener("click", () => {
        CD.setSetting("menu:hiddenKeys", []);
        CD.setSetting("menu:hiddenSections", []);
        this._apply();
        this._render(el);
      });
      el.appendChild(headCard);

      if (!list.length) {
        const emptyCard = document.createElement("div");
        emptyCard.className = "cd-card";
        emptyCard.innerHTML = `<div class="cd-muted">Пункты меню ещё не загружены — закрой окно, подожди секунду и открой снова</div>`;
        el.appendChild(emptyCard);
        return;
      }

      const grouped = new Map();
      for (const item of list) {
        if (!grouped.has(item.section)) grouped.set(item.section, []);
        grouped.get(item.section).push(item);
      }

      const orderedSecs = [...grouped.keys()].sort(
        (a, b) => (SECTION_META[a]?.order || 99) - (SECTION_META[b]?.order || 99)
      );

      for (const secId of orderedSecs) {
        const meta = SECTION_META[secId] || { title: "Прочее", canHideWhole: false };
        const items = grouped.get(secId);
        const secHidden = hiddenSecs.has(secId);

        const card = document.createElement("div");
        card.className = "cd-card";

        const secHead = document.createElement("div");
        secHead.className = "cd-row";
        secHead.innerHTML = `
          <div class="cd-field-copy">
            <div class="cd-card-title">${meta.title}</div>
            ${meta.canHideWhole ? `<div class="cd-muted" style="font-size:12px">Скрыть весь раздел вместе с заголовком</div>` : ""}
          </div>
          ${
            meta.canHideWhole
              ? `<label class="cd-switch"><input type="checkbox" class="cd-sec-toggle" ${secHidden ? "checked" : ""}><span class="cd-slider"></span></label>`
              : ""
          }
        `;
        secHead.querySelector(".cd-sec-toggle")?.addEventListener("change", (e) => {
          this._setSectionHidden(secId, e.target.checked);
          this._render(el);
        });
        card.appendChild(secHead);

        const wrap = document.createElement("div");
        wrap.className = "cd-schema";
        if (secHidden) wrap.style.opacity = "0.45";

        for (const item of items) {
          const row = document.createElement("div");
          row.className = "cd-row cd-schema-row";
          row.innerHTML = `
            <div class="cd-field-label">Скрыть «${CD.esc(item.label)}»</div>
            <label class="cd-switch">
              <input type="checkbox" ${secHidden || hidden.has(item.key) ? "checked" : ""} ${secHidden ? "disabled" : ""}>
              <span class="cd-slider"></span>
            </label>
          `;
          row.querySelector("input").addEventListener("change", (e) => {
            this._setHidden(item.key, e.target.checked);
            this._render(el);
          });
          wrap.appendChild(row);
        }
        card.appendChild(wrap);
        el.appendChild(card);
      }
    }
  });
