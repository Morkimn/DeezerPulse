  Object.assign(window.CleanDeezer.modules.get("visuals"), {
    _clearHomeProximity() {
      if (this._homeProxMove) {
        document.removeEventListener?.("mousemove", this._homeProxMove);
        this._homeProxMove = null;
      }
      if (this._homeProxRaf) {
        cancelAnimationFrame(this._homeProxRaf);
        this._homeProxRaf = 0;
      }
    },

    _ensureHomeProximity() {
      if (this._homeProxMove || typeof document === "undefined" || typeof requestAnimationFrame !== "function") return;
      const RADIUS = 110;
      let mx = -9999, my = -9999;
      const update = () => {
        this._homeProxRaf = 0;
        if (this._draggingHome) return;
        const ctrls = document.querySelectorAll?.(".cd-home-ctrl") || [];
        for (const ctrl of ctrls) {
          const handle = ctrl.querySelector?.(".cd-home-drag") || ctrl;
          const r = handle.getBoundingClientRect?.();
          if (!r || !r.width || !r.height) continue;
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const dist = Math.hypot(mx - cx, my - cy);
          const prox = dist < RADIUS ? Math.max(0, Math.min(1, (RADIUS - dist) / RADIUS)) : 0;
          ctrl.style.setProperty("--cd-prox", prox.toFixed(2));
          ctrl.classList.toggle("cd-prox-near", prox > 0.05);
        }
      };
      this._homeProxMove = (e) => {
        mx = e.clientX;
        my = e.clientY;
        if (!this._homeProxRaf) this._homeProxRaf = requestAnimationFrame(update);
      };
      document.addEventListener?.("mousemove", this._homeProxMove, { passive: true });
    },

    _clearFlowMarks() {
      this._cancelHomeDrag?.();
      this._clearHomeProximity();
      document.getElementById("cd-home-hidden-dock")?.remove();
      for (const attr of ["data-cd-home-rows", "data-cd-flow-row", "data-cd-home-row", "data-cd-home-pinned", "data-cd-home-hidden"]) {
        document.querySelectorAll(`[${attr}]`).forEach((el) => {
          el.removeAttribute(attr);
          if (attr === "data-cd-home-row") {
            el.style.order = "";
            el.style.transform = "";
          }
        });
      }
      document.querySelectorAll(".cd-home-ctrl").forEach((el) => el.remove());
    },

    _syncLayoutMarks() {
      const CD = this._CD;
      if (!CD) return;
      if (CD.getSetting("visuals:cleanSidebarHeader", true) !== false || CD.getSetting("visuals:yandexSidebar", true) !== false) {
        this._markSidebarLayout();
      }
      if (CD.getSetting("visuals:flowFirst", true) !== false || CD.getSetting("visuals:homeLayout", true) !== false) {
        this._markFlowFirst();
      }
    },

    _isHomeRoute() {
      const path = typeof location !== "undefined" ? String(location.pathname || "/") : "/";
      return /^\/(?:[a-z]{2}\/)?$/i.test(path);
    },

    _sectionKey(row, idx) {
      if (row.querySelector?.('[data-testid*="flow_section" i], [data-testid="flow" i]')) return "flow";
      const h = row.querySelector?.('h1, h2, h3, h4, [role="heading"]');
      const txt = (h?.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (/^flow(\b|:|\s|—|-|$)/i.test(txt)) return "flow";
      if (txt) return txt.slice(0, 48);
      const tid = (row.getAttribute?.("data-testid") || "").trim().toLowerCase();
      return tid || `section-${idx}`;
    },

    _sectionLabel(row, key) {
      const h = row?.querySelector?.('h1, h2, h3, h4, [role="heading"]');
      const txt = (h?.textContent || "").replace(/\s+/g, " ").trim();
      if (txt) return txt.slice(0, 48);
      return key === "flow" ? "Flow" : key;
    },

    _getHomeConfig() {
      const CD = this._CD;
      const customized = CD.getSetting("visuals:homeCustomized", false) === true;
      const order = Array.isArray(CD.getSetting("visuals:homeOrder", [])) ? [...CD.getSetting("visuals:homeOrder", [])] : [];
      if (!customized && CD.getSetting("visuals:flowFirst", true) !== false && !order.includes("flow")) {
        order.unshift("flow");
      }
      const hidden = new Set(CD.getSetting("visuals:homeHidden", []) || []);
      const labels = { ...(CD.getSetting("visuals:homeLabels", {}) || {}) };
      return { order, hidden, labels };
    },

    _saveHomeConfig(order, hiddenSet, labels) {
      const CD = this._CD;
      CD.setSetting("visuals:homeCustomized", true);
      if (order) CD.setSetting("visuals:homeOrder", order);
      if (hiddenSet) CD.setSetting("visuals:homeHidden", [...hiddenSet]);
      if (labels) CD.setSetting("visuals:homeLabels", labels);
      this._markFlowFirst();
    },

    _hideHomeBlock(row, key) {
      const cfg = this._getHomeConfig();
      cfg.hidden.add(key);
      cfg.labels[key] = this._sectionLabel(row, key);
      this._saveHomeConfig(cfg.order, cfg.hidden, cfg.labels);
    },

    _restoreHomeBlock(key) {
      const cfg = this._getHomeConfig();
      const list = document.querySelector('[data-cd-home-rows="1"]');
      const scrollEl = list ? this._findScrollContainer(list) : null;
      const keepScroll = scrollEl ? scrollEl.scrollTop : 0;
      cfg.hidden.delete(key);
      this._saveHomeConfig(cfg.order, cfg.hidden, cfg.labels);
      if (scrollEl) {
        scrollEl.scrollTop = keepScroll;
        requestAnimationFrame(() => { if (scrollEl) scrollEl.scrollTop = keepScroll; });
      }
    },

    _renderHiddenDock(entries, hiddenSet, labels) {
      const allowEdit = this._CD?.getSetting("visuals:homeLayout", true) !== false;
      const entryByKey = new Map((entries || []).map((e) => [e.key, e]));
      const hiddenKeys = [...(hiddenSet || [])];
      let dock = document.getElementById("cd-home-hidden-dock");
      if (!allowEdit || !hiddenKeys.length || !this._isHomeRoute()) {
        dock?.remove();
        return;
      }
      if (!dock) {
        dock = document.createElement("div");
        dock.id = "cd-home-hidden-dock";
        document.body?.appendChild(dock);
      }
      const sig = hiddenKeys.join("|");
      if (dock.dataset.sig === sig) return;
      dock.dataset.sig = sig;
      dock.innerHTML = `
        <div class="cd-home-hidden-tray" id="cd-home-hidden-tray"></div>
        <button type="button" class="cd-home-hidden-pill">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M1 1l22 22"/></svg>
          <span>Скрытые блоки (${hiddenKeys.length})</span>
        </button>
      `;
      const tray = dock.querySelector("#cd-home-hidden-tray");
      for (const key of hiddenKeys) {
        const entry = entryByKey.get(key);
        const label = labels[key] || (entry ? this._sectionLabel(entry.row, key) : (key === "flow" ? "Flow" : key));
        const card = document.createElement("div");
        card.className = "cd-home-hidden-card";
        card.title = "Нажмите, чтобы вернуть, или потяните вверх, чтобы сразу поставить на место";
        card.innerHTML = `
          <span class="cd-home-hidden-grip">⋮⋮</span>
          <span class="cd-home-hidden-name"></span>
          <span class="cd-home-hidden-plus">+</span>
        `;
        card.querySelector(".cd-home-hidden-name").textContent = label;
        card.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          const startX = e.clientX, startY = e.clientY;
          let moved = false;
          const onMove = (mv) => {
            if (Math.hypot(mv.clientX - startX, mv.clientY - startY) > 6) {
              moved = true;
              cleanup();
              this._startDockCardDrag(key, label, mv);
            }
          };
          const onUp = () => {
            cleanup();
            if (!moved) this._restoreHomeBlock(key);
          };
          const cleanup = () => {
            window.removeEventListener?.("pointermove", onMove);
            window.removeEventListener?.("pointerup", onUp);
            window.removeEventListener?.("pointercancel", cleanup);
          };
          window.addEventListener?.("pointermove", onMove, { passive: true });
          window.addEventListener?.("pointerup", onUp);
          window.addEventListener?.("pointercancel", cleanup);
        });
        tray.appendChild(card);
      }
    },

    _sortHomeKeys(keys, order) {
      const pos = new Map((order || []).map((k, i) => [k, i]));
      const nat = new Map(keys.map((k, i) => [k, i]));
      return [...keys].sort((a, b) => {
        const oa = pos.has(a) ? pos.get(a) : 10000 + nat.get(a);
        const ob = pos.has(b) ? pos.get(b) : 10000 + nat.get(b);
        return oa - ob;
      });
    },

    _mountHomeControls(row, key, sortedKeys) {
      const allowEdit = this._CD?.getSetting("visuals:homeLayout", true) !== false;
      const existing = row.querySelector(":scope > .cd-home-ctrl");
      if (!allowEdit) {
        existing?.remove();
        return;
      }

      let ctrl = existing;
      if (!ctrl) {
        ctrl = document.createElement("div");
        ctrl.className = "cd-home-ctrl";
        ctrl.innerHTML = `
          <div class="cd-home-actions">
            <button type="button" class="cd-home-btn cd-home-hide" title="Скрыть блок" aria-label="Скрыть блок">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
            </button>
            <button type="button" class="cd-home-btn cd-home-up" title="Выше" aria-label="Выше">↑</button>
            <button type="button" class="cd-home-btn cd-home-down" title="Ниже" aria-label="Ниже">↓</button>
          </div>
          <span class="cd-home-drag" title="Перетащить блок" aria-label="Перетащить блок">⋮⋮</span>
        `;
        const dragEl = ctrl.querySelector(".cd-home-drag");
        dragEl.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          this._startHomeDrag(row, e);
        });

        ctrl.querySelector(".cd-home-hide").addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const k = row.getAttribute("data-cd-home-row");
          if (k) this._hideHomeBlock(row, k);
        });

        const moveBy = (delta) => {
          const k = row.getAttribute("data-cd-home-row");
          const cfg = this._getHomeConfig();
          const curKeys = [...(row.parentElement?.children || [])]
            .map((c) => c.getAttribute?.("data-cd-home-row"))
            .filter(Boolean);
          const ordered = this._sortHomeKeys(curKeys, cfg.order);
          const i = ordered.indexOf(k);
          const j = i + delta;
          if (i < 0 || j < 0 || j >= ordered.length) return;
          [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
          this._saveHomeConfig(ordered);
        };

        ctrl.querySelector(".cd-home-up").addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          moveBy(-1);
        });
        ctrl.querySelector(".cd-home-down").addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          moveBy(1);
        });

        row.appendChild(ctrl);
      }

      const idx = sortedKeys.indexOf(key);
      const upBtn = ctrl.querySelector(".cd-home-up");
      const downBtn = ctrl.querySelector(".cd-home-down");
      if (upBtn) upBtn.disabled = idx <= 0;
      if (downBtn) downBtn.disabled = idx < 0 || idx >= sortedKeys.length - 1;
    },

    _markFlowFirst() {
      const flowFirst = this._CD?.getSetting("visuals:flowFirst", true) !== false;
      const homeLayout = this._CD?.getSetting("visuals:homeLayout", true) !== false;
      if (!flowFirst && !homeLayout) return;
      if (!this._isHomeRoute()) {
        this._clearFlowMarks();
        return;
      }
      const cfg = this._getHomeConfig();
      const root = document.querySelector?.("#page_content, main") || document;
      const isChrome = (el) => Boolean(
        !el ||
        el.id === "page_topbar" ||
        el.id === "page_sidebar" ||
        el.id === "page_player" ||
        el.tagName === "HEADER" ||
        el.tagName === "NAV" ||
        el.getAttribute?.("role") === "banner" ||
        el.querySelector?.('#page_topbar, [role="banner"], input[type="search"], [data-testid="search_input"]')
      );
      const headings = root.querySelectorAll('h1, h2, h3, h4, [role="heading"], [data-testid*="flow" i]');
      let anchorHeading = null;
      for (const h of headings) {
        if (h.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player, #page_topbar, [data-cd-home-hidden=\"1\"]")) continue;
        const txt = (h.textContent || "").replace(/\s+/g, " ").trim();
        const tid = (h.getAttribute?.("data-testid") || "").toLowerCase();
        if (/^flow(\b|:|\s|—|-|$)/i.test(txt) || tid.includes("flow_section") || tid === "flow") {
          anchorHeading = h;
          break;
        }
        if (!anchorHeading && txt.length >= 2) anchorHeading = h;
      }
      if (!anchorHeading) {
        this._renderHiddenDock([], cfg.hidden, cfg.labels);
        return;
      }
      // Walk up past any single-child React wrappers until we hit the multi-section Home rows container,
      // but NEVER walk past #page_content / main into the global shell containing the search bar.
      let cur = anchorHeading.closest("section") || anchorHeading.parentElement;
      let list = null;
      while (cur && cur !== root && cur.parentElement && cur.parentElement !== document.body && cur.parentElement !== document.documentElement) {
        const p = cur.parentElement;
        if (p.children.length >= 2) {
          const sibs = [...p.children].filter((c) => {
            if (isChrome(c)) return false;
            if (c.getAttribute?.("data-cd-home-hidden") === "1") return true;
            const r = c.getBoundingClientRect();
            return r.height > 120 && r.width > 360;
          });
          if (sibs.length >= 2 && cur.getBoundingClientRect().width > 360) {
            list = p;
            break;
          }
        }
        cur = p;
      }
      if (!list) {
        this._renderHiddenDock([], cfg.hidden, cfg.labels);
        return;
      }
      const rows = [...list.children].filter((c) => {
        if (isChrome(c)) return false;
        if (c.getAttribute?.("data-cd-home-hidden") === "1") return true;
        const r = c.getBoundingClientRect();
        if (r.width <= 360 || r.height <= 60) return false;
        if (typeof getComputedStyle === "function" && getComputedStyle(c).position === "absolute") return false;
        return true;
      });
      if (rows.length < 2) {
        this._renderHiddenDock([], cfg.hidden, cfg.labels);
        return;
      }

      list.setAttribute("data-cd-home-rows", "1");
      const { order, hidden, labels } = cfg;
      const used = new Set();
      const entries = rows.map((row, idx) => {
        let key = this._sectionKey(row, idx);
        if (used.has(key)) key = `${key}#${idx}`;
        used.add(key);
        return { row, key };
      });
      const visibleEntries = entries.filter((e) => !hidden.has(e.key));
      const sortedKeys = this._sortHomeKeys(visibleEntries.map((e) => e.key), order);
      const rankOf = new Map(sortedKeys.map((k, i) => [k, i]));

      for (const { row, key } of entries) {
        row.setAttribute("data-cd-home-row", key);
        if (hidden.has(key)) {
          row.setAttribute("data-cd-home-hidden", "1");
          continue;
        }
        row.removeAttribute("data-cd-home-hidden");
        const rank = rankOf.get(key) ?? 0;
        if (row.style.order !== String(rank)) row.style.order = String(rank);
        this._mountHomeControls(row, key, sortedKeys);
      }
      this._renderHiddenDock(entries, hidden, labels);
      if (homeLayout) this._ensureHomeProximity();
      else this._clearHomeProximity();
    }
  });
