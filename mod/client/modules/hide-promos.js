  window.CleanDeezer.register({
    id: "hide-promos",
    title: "Скрытие промо-баннеров",
    description: "Скрывает баннеры подписки, рекламные блоки, спонсорские плейлисты и назойливые всплывашки очереди.",
    defaultEnabled: true,

    _domOff: null,

    settingsSchema: [
      {
        key: "hide-promos:hideQueueToast",
        type: "toggle",
        label: "Скрывать всплывашку «Следующий трек» / «Добавлено в очередь»",
        hint: "Убирает белое уведомление Deezer при автодоборе и перестройке очереди Flow+",
        default: true
      }
    ],

    _isQueueToastText(text) {
      const clean = String(text || "").replace(/\s+/g, " ").trim();
      if (!clean || clean.length > 120) return false;
      return /^(?:следующий трек|добавлен[оаы]? в очередь|трек добавлен в очередь|next track|playing next|listening next|up next|added to(?: the)? queue)(?:[.!?\s]|$)/i.test(clean);
    },

    _hideQueueToasts(root) {
      if (!root || root.nodeType !== 1) return;
      if (this._CD?.getSetting("hide-promos:hideQueueToast", true) === false) return;
      const excluded = "#cd-toast, #cd-panel-backdrop, #cd-flow-page, #cd-lyrics-overlay, #page_player, #page_sidebar, nav, aside, main, [role='main'], [role='menu']";
      if (root.closest?.(excluded)) return;

      const toastSel = '[role="status"], [role="alert"], [aria-live], [id*="toast" i], [class*="toast" i], [data-testid*="toast" i], [class*="snackbar" i], [data-state="open"]';
      const candidates = [];
      if (root.matches?.(toastSel)) candidates.push(root);
      const nested = root.querySelectorAll?.(toastSel);
      if (nested?.length) candidates.push(...nested);
      if (!candidates.length) candidates.push(root);

      for (const el of candidates) {
        if (!el || el.nodeType !== 1 || el.dataset?.cdHiddenToast === "1") continue;
        if (el.closest?.(excluded)) continue;
        const id = String(el.id || "");
        if (/toast[-_]?manager|toaster|portal/i.test(id) || el.getAttribute?.("role") === "region") continue;
        const text = String(el.textContent || "").replace(/\s+/g, " ").trim();
        if (!this._isQueueToastText(text)) continue;

        let target = el;
        while (
          target.parentElement &&
          target.parentElement !== document.body &&
          target.parentElement !== document.documentElement &&
          target.parentElement.id !== "dzr-app" &&
          target.parentElement.id !== "root" &&
          target.parentElement.tagName !== "OL" &&
          target.parentElement.tagName !== "UL" &&
          !/toast[-_]?manager|toaster|portal/i.test(target.parentElement.id || "") &&
          target.parentElement.getAttribute?.("role") !== "region" &&
          (target.parentElement.children?.length === 1 || this._isQueueToastText(target.parentElement.textContent))
        ) {
          target = target.parentElement;
        }
        if (target.dataset?.cdHiddenToast === "1") continue;

        const isToastLike = Boolean(target.matches?.(toastSel) || target.closest?.(toastSel) || target.querySelector?.(toastSel));
        const hasOpenBtn = Boolean(
          [...(target.querySelectorAll?.("button, a") || [])].some((b) =>
            /^(?:открыть|open|view|see queue)$/i.test(String(b.textContent || "").trim())
          )
        );
        if (!isToastLike && !hasOpenBtn) continue;

        target.dataset.cdHiddenToast = "1";
        target.style?.setProperty?.("display", "none", "important");
      }
    },

    setup(CD) {
      this._CD = CD;
      CD.addStyle(
        "hide-promos",
        `
        [data-testid="conversionBanner"],
        [data-testid="conversionBannerCTA"],
        [data-testid="conversionBoxCTA"],
        [data-testid="minibanner-root"],
        [data-testid="subscriptionBanner"],
        [data-testid^="adslot"],
        [data-testid="sponsored_playlist"] {
          display: none !important;
        }
        `
      );

      this._domOff = CD.on("dom:changes", (records) => {
        if (!this.active || CD.getSetting("hide-promos:hideQueueToast", true) === false) return;
        for (const rec of records || []) {
          for (const node of rec.addedNodes || []) {
            const el = node?.nodeType === 1 ? node : node?.parentElement;
            if (el) this._hideQueueToasts(el);
          }
        }
      });

      if (document.body) {
        for (const child of document.body.children || []) {
          this._hideQueueToasts(child);
        }
      }
    },

    teardown(CD) {
      this._domOff?.();
      this._domOff = null;
      document.querySelectorAll?.('[data-cd-hidden-toast="1"]').forEach((el) => {
        el.style?.removeProperty?.("display");
        delete el.dataset.cdHiddenToast;
      });
      CD.removeStyle("hide-promos");
    }
  });
