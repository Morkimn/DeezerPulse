  window.CleanDeezer.register({
    id: "hide-promos",
    title: "Скрытие промо-баннеров",
    description: "Скрывает баннеры подписки, рекламные блоки, спонсорские плейлисты и назойливые всплывашки очереди.",
    defaultEnabled: true,

    _domOff: null,
    _queueOff: null,
    _sweepTimers: null,

    settingsSchema: [
      {
        key: "hide-promos:hideQueueToast",
        type: "toggle",
        label: "Скрывать всплывашку «Следующий трек» / «Добавлено в очередь»",
        hint: "Убирает уведомление Deezer при автодоборе и перестройке очереди Flow+",
        default: true
      }
    ],

    _isQueueToastText(text) {
      const clean = String(text || "").replace(/\s+/g, " ").trim();
      if (!clean || clean.length > 120) return false;
      return /(?:^|[\s✓✔•·:])(?:следующий трек|добавлен[оаы]? в очередь|трек добавлен в очередь|next track|playing next|listening next|up next|added to(?: the)? queue)(?:[.!?\s]|$)/i.test(clean);
    },

    _hideQueueToasts(root) {
      if (!root || root.nodeType !== 1) return;
      if (this._CD?.getSetting("hide-promos:hideQueueToast", true) === false) return;
      const excluded = "#cd-toast, #cd-toast-host, #cd-panel-backdrop, #cd-flow-page, #cd-lyrics-overlay, #page_sidebar, nav, aside, [role='menu']";
      if (root.closest?.(excluded)) return;

      const toastSel = '[role="status"], [role="alert"], [aria-live], [id*="toast" i], [class*="toast" i], [data-testid*="toast" i], [class*="snackbar" i], [class*="notification" i], [data-testid*="notification" i], [data-state="open"]';
      const isContainerBoundary = (node) => {
        if (!node || node === document.body || node === document.documentElement) return true;
        const id = String(node.id || "");
        if (id === "dzr-app" || id === "root" || id === "page_player" || /toast[-_]?manager|toaster|portal/i.test(id)) return true;
        if (node.tagName === "OL" || node.tagName === "UL" || node.tagName === "MAIN") return true;
        if (node.getAttribute?.("role") === "region" || node.getAttribute?.("role") === "main") return true;
        return false;
      };

      const seen = new Set();
      const candidates = [];
      const addCandidate = (el) => {
        if (!el || el.nodeType !== 1 || seen.has(el)) return;
        seen.add(el);
        const id = String(el.id || "");
        if (/toast[-_]?manager|toaster|portal/i.test(id) || el.getAttribute?.("role") === "region") {
          for (const child of el.children || []) addCandidate(child);
          return;
        }
        candidates.push(el);
      };

      addCandidate(root);
      const nested = root.querySelectorAll?.(toastSel);
      if (nested?.length) {
        for (const n of nested) addCandidate(n);
      }
      const openBtns = root.querySelectorAll?.('button, a, [role="button"]');
      if (openBtns?.length) {
        for (const b of openBtns) {
          if (/^(?:открыть|open|view|see queue)$/i.test(String(b.textContent || "").trim())) {
            let p = b.parentElement;
            for (let depth = 0; depth < 4 && p && !isContainerBoundary(p); depth++, p = p.parentElement) {
              if (this._isQueueToastText(p.textContent)) {
                addCandidate(p);
                break;
              }
            }
          }
        }
      }

      for (const el of candidates) {
        if (!el || el.nodeType !== 1) continue;
        if (el.closest?.(excluded)) continue;
        const text = String(el.textContent || "").replace(/\s+/g, " ").trim();
        if (!this._isQueueToastText(text)) continue;

        let target = el;
        while (
          target.parentElement &&
          !isContainerBoundary(target.parentElement) &&
          (target.parentElement.children?.length === 1 || this._isQueueToastText(target.parentElement.textContent))
        ) {
          target = target.parentElement;
        }
        if (target.dataset?.cdHiddenToast === "1") continue;

        const isToastLike = Boolean(target.matches?.(toastSel) || target.closest?.(toastSel) || target.querySelector?.(toastSel));
        const hasOpenBtn = Boolean(
          [...(target.querySelectorAll?.('button, a, [role="button"]') || [])].some((b) =>
            /^(?:открыть|open|view|see queue)$/i.test(String(b.textContent || "").trim())
          )
        );
        let isFloating = false;
        if (!isToastLike && !hasOpenBtn && typeof getComputedStyle === "function") {
          try {
            const pos = getComputedStyle(target).position;
            isFloating = pos === "fixed" || pos === "absolute";
          } catch {}
        }
        if (!isToastLike && !hasOpenBtn && !isFloating) continue;

        target.dataset.cdHiddenToast = "1";
        target.style?.setProperty?.("display", "none", "important");
      }
    },

    _sweepQueueToasts() {
      if (!this.active || this._CD?.getSetting("hide-promos:hideQueueToast", true) === false) return;
      if (!document.body) return;
      const toastSel = '[role="status"], [role="alert"], [aria-live], [id*="toast" i], [class*="toast" i], [data-testid*="toast" i], [class*="snackbar" i], [class*="notification" i], [data-testid*="notification" i]';
      for (const el of document.querySelectorAll?.(toastSel) || []) {
        this._hideQueueToasts(el);
      }
      for (const b of document.querySelectorAll?.('button, a, [role="button"]') || []) {
        if (/^(?:открыть|open|view|see queue)$/i.test(String(b.textContent || "").trim())) {
          let p = b.parentElement;
          for (let depth = 0; depth < 4 && p && p !== document.body && p !== document.documentElement; depth++, p = p.parentElement) {
            if (this._isQueueToastText(p.textContent)) {
              this._hideQueueToasts(p);
              break;
            }
          }
        }
      }
    },

    setup(CD, scope) {
      this._CD = CD;
      this._sweepTimers = [];
      const css = `
        [data-testid="conversionBanner"],
        [data-testid="conversionBannerCTA"],
        [data-testid="conversionBoxCTA"],
        [data-testid="minibanner-root"],
        [data-testid="subscriptionBanner"],
        [data-testid^="adslot"],
        [data-testid="sponsored_playlist"],
        [data-cd-hidden-toast="1"] {
          display: none !important;
        }
        [data-cd-hidden-toast="1"] {
          opacity: 0 !important;
          visibility: hidden !important;
          pointer-events: none !important;
        }
      `;
      if (scope) scope.style("hide-promos", css);
      else CD.addStyle("hide-promos", css);

      const onDom = (records) => {
        if (!this.active || CD.getSetting("hide-promos:hideQueueToast", true) === false) return;
        for (const rec of records || []) {
          for (const node of rec.addedNodes || []) {
            const el = node?.nodeType === 1 ? node : node?.parentElement;
            if (el) this._hideQueueToasts(el);
          }
          if (rec.target?.nodeType === 1 && rec.target !== document.body && rec.target !== document.documentElement) {
            this._hideQueueToasts(rec.target);
          }
        }
      };

      const onQueueAuto = () => {
        if (!this.active || CD.getSetting("hide-promos:hideQueueToast", true) === false) return;
        for (const t of this._sweepTimers || []) clearTimeout(t);
        this._sweepTimers = [0, 50, 150, 350, 700, 1200, 2000, 3000].map((ms) => setTimeout(() => this._sweepQueueToasts(), ms));
      };

      if (scope) {
        scope.on("dom:changes", onDom);
        scope.on("player:queue-auto", onQueueAuto);
        scope.add(() => {
          for (const t of this._sweepTimers || []) clearTimeout(t);
          this._sweepTimers = null;
        });
      } else {
        this._domOff = CD.on("dom:changes", onDom);
        this._queueOff = CD.on("player:queue-auto", onQueueAuto);
      }

      if (document.body) {
        for (const child of document.body.children || []) {
          this._hideQueueToasts(child);
        }
      }
    },

    teardown(CD) {
      this._domOff?.();
      this._queueOff?.();
      this._domOff = this._queueOff = null;
      for (const t of this._sweepTimers || []) clearTimeout(t);
      this._sweepTimers = null;
      document.querySelectorAll?.('[data-cd-hidden-toast="1"]').forEach((el) => {
        el.style?.removeProperty?.("display");
        delete el.dataset.cdHiddenToast;
      });
      CD.removeStyle("hide-promos");
    }
  });
