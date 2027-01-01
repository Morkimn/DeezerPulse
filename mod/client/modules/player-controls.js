  window.CleanDeezer.register({
    id: "player-controls",
    title: "Симметричные Лайк и Дизлайк в плеере",
    description: "Переносит Дизлайк (с меню Flow / Flow+) слева от перемешивания и Лайк справа от повтора, скрывая дубликаты",
    defaultEnabled: true,

    _observer: null,
    _syncTimer: null,
    _menuEl: null,
    _onDocClick: null,
    _onKeyDown: null,

    setup(CD) {
      this._CD = CD;
      CD.addStyle(
        "player-controls",
        `
        [data-cd-orig-like="1"] { display: none !important; }
        body.cd-native-dm-stealth [data-popper-placement],
        body.cd-native-dm-stealth [role="dialog"]:not(#cd-dislike-menu),
        body.cd-native-dm-stealth .chakra-popover__popper {
          opacity: 0 !important;
          pointer-events: none !important;
        }
        [data-cd-pc-pos="left"], #cd-dislike-btn { order: -999 !important; margin-left: 0 !important; }
        [data-cd-pc-pos="right"], #cd-like-btn { order: 999 !important; margin-right: 0 !important; }
        @media (max-width: 1200px) {
          .cd-transport-btn { width: 26px !important; height: 26px !important; }
          .cd-transport-btn svg { width: 17px !important; height: 17px !important; }
        }
        .cd-transport-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 32px;
          height: 32px;
          padding: 0;
          margin: 0;
          line-height: 0;
          background: transparent;
          border: none;
          border-radius: 50%;
          color: inherit;
          opacity: 0.72;
          cursor: pointer;
          vertical-align: middle;
          align-self: center;
          flex-shrink: 0;
          transition: opacity 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), color 150ms cubic-bezier(0.22, 1, 0.36, 1), transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-transport-btn:hover {
          opacity: 1;
          background: rgba(128, 128, 128, 0.16);
        }
        .cd-transport-btn:active { transform: scale(0.92); }
        .cd-transport-btn.liked {
          opacity: 1;
          color: #a238ff;
        }
        .cd-transport-btn.menu-open {
          opacity: 1;
          background: rgba(162, 56, 255, 0.18);
          color: #c084fc;
        }
        .cd-transport-btn svg {
          width: 19px;
          height: 19px;
          display: block;
        }
        #cd-dislike-menu {
          position: fixed;
          z-index: 99998;
          width: 300px;
          background: #1b1b20;
          color: #ededed;
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 14px;
          box-shadow: 0 18px 46px rgba(0, 0, 0, 0.56);
          padding: 8px 0;
          font-family: inherit;
          user-select: none;
          animation: cdDislikePop 140ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        #cd-dislike-menu.cd-light {
          background: #ffffff;
          color: #16161a;
          border-color: rgba(16, 16, 24, 0.12);
          box-shadow: 0 16px 40px rgba(0, 0, 0, 0.16);
        }
        @keyframes cdDislikePop {
          from { opacity: 0; transform: translateY(6px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .cd-dm-head {
          padding: 10px 16px 10px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          margin-bottom: 4px;
        }
        #cd-dislike-menu.cd-light .cd-dm-head {
          border-bottom-color: rgba(16, 16, 24, 0.08);
        }
        .cd-dm-title {
          font-size: 14px;
          font-weight: 700;
          line-height: 1.3;
        }
        .cd-dm-sub {
          font-size: 11px;
          opacity: 0.62;
          margin-top: 2px;
        }
        .cd-dm-item {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 16px;
          border: none;
          background: transparent;
          color: inherit;
          font: inherit;
          font-size: 13.5px;
          text-align: left;
          cursor: pointer;
          transition: background-color 120ms ease;
        }
        .cd-dm-item:hover {
          background: rgba(255, 255, 255, 0.08);
        }
        #cd-dislike-menu.cd-light .cd-dm-item:hover {
          background: rgba(16, 16, 24, 0.06);
        }
        .cd-dm-item:disabled {
          opacity: 0.42;
          cursor: default;
        }
        .cd-dm-item svg {
          width: 18px;
          height: 18px;
          flex-shrink: 0;
          opacity: 0.85;
        }
        .cd-dm-item-text {
          flex: 1;
          min-width: 0;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-dm-sep {
          height: 1px;
          background: rgba(255, 255, 255, 0.08);
          margin: 4px 0;
        }
        #cd-dislike-menu.cd-light .cd-dm-sep {
          background: rgba(16, 16, 24, 0.08);
        }
        .cd-dm-foot {
          justify-content: space-between;
          font-size: 13px;
          opacity: 0.85;
        }
        `
      );

      this._onDocClick = (e) => {
        if (!this._menuEl) return;
        const t = e.target;
        if (t?.closest?.("#cd-dislike-menu") || t?.closest?.("#cd-dislike-btn")) return;
        this._closeDislikeMenu();
      };
      this._onKeyDown = (e) => {
        if (e.key === "Escape" && this._menuEl) this._closeDislikeMenu();
      };
      document.addEventListener?.("click", this._onDocClick, true);
      window.addEventListener?.("keydown", this._onKeyDown);

      this._mount();
      this._observer = this._CD.on("dom:layout", () => this._mount());
      this._syncTimer = CD.every(400, () => this._syncState(), true);
    },

    teardown(CD) {
      this._closeDislikeMenu();
      if (this._onDocClick) document.removeEventListener?.("click", this._onDocClick, true);
      if (this._onKeyDown) window.removeEventListener?.("keydown", this._onKeyDown);
      this._onDocClick = this._onKeyDown = null;
      this._syncTimer?.();
      this._observer?.();
      this._observer = null;
      document.querySelectorAll('[data-cd-pc-wrap="1"]').forEach((el) => el.remove());
      document.getElementById("cd-dislike-btn")?.remove();
      document.getElementById("cd-like-btn")?.remove();
      document.querySelectorAll('[data-cd-orig-like="1"]').forEach((el) => el.removeAttribute("data-cd-orig-like"));
      CD.removeStyle("player-controls");
    },

    _findNativeLike() {
      const player = document.getElementById("page_player") || document.querySelector('[data-testid="player_bar"]') || document;
      return (
        player.querySelector('[data-testid="add_to_favorite_button_off"], [data-testid="add_to_favorite_button_on"]') ||
        player.querySelector('[data-testid*="favorite_button"]') ||
        player.querySelector('button:not(.cd-transport-btn)[aria-label*="Избран"], button:not(.cd-transport-btn)[aria-label*="Favorite"], button:not(.cd-transport-btn)[aria-label*="Favourite"], button:not(.cd-transport-btn)[aria-label*="Любим"]')
      );
    },

    _findAllNativeDislikes() {
      const player = document.getElementById("page_player") || document.querySelector('[data-testid="player_bar"]') || document;
      const found = new Set();
      const sel = [
        '[data-testid="dislike_button"]',
        '[data-testid="dont_recommend_button"]',
        '[data-testid="flow_dislike_button"]',
        '[data-testid*="ban_button"]',
        '[data-testid*="dislike"]',
        '[data-testid*="dont_recommend"]',
        '[data-testid*="not_interested"]',
        '[data-testid*="unhappy"]',
        '[data-testid*="exclude"]'
      ].join(", ");

      for (const el of player.querySelectorAll?.(sel) || []) {
        if (!el || el.id === "cd-dislike-btn" || el.classList?.contains("cd-transport-btn") || el.closest?.("#cd-dislike-menu")) continue;
        found.add(el);
      }

      const labelRe = /недовольн|не предлага|не рекоменд|не нрав|исключ|удалить из рекомендац|dislike|don['’]t recommend|do not recommend|not interested|unhappy|not satisfied|exclude|\bban\b/i;
      for (const btn of player.querySelectorAll?.("button:not(.cd-transport-btn)") || []) {
        if (!btn || btn.id === "cd-dislike-btn" || btn.id === "cd-like-btn" || btn.closest?.("#cd-dislike-menu")) continue;
        const hay = `${btn.getAttribute("aria-label") || ""} ${btn.getAttribute("title") || ""} ${btn.getAttribute("data-testid") || ""}`;
        if (labelRe.test(hay)) found.add(btn);
      }

      return [...found];
    },

    _findNativeDislike() {
      const all = this._findAllNativeDislikes();
      return all[0] || null;
    },

    _isNativeLiked(btn) {
      if (!btn) return false;
      const tid = btn.getAttribute("data-testid") || "";
      if (tid.includes("button_on")) return true;
      if (btn.getAttribute("aria-pressed") === "true") return true;
      const label = (btn.getAttribute("aria-label") || "").toLowerCase();
      if (label.includes("удалить из избран") || label.includes("remove from favorite") || label.includes("убрать из избран")) return true;
      return false;
    },

    _findTransportAnchors() {
      const player = document.getElementById("page_player") || document.querySelector('[data-testid="player_bar"]') || document;
      const prevBtn = player.querySelector('[data-testid="previous_track_button"]');
      const nextBtn = player.querySelector('[data-testid="next_track_button"]');
      if (!prevBtn || !nextBtn) return null;

      const shuffleBtn =
        player.querySelector('[data-testid="shuffle_button"], [data-testid*="shuffle"]') ||
        player.querySelector('button[aria-label*="Перемеш" i], button[aria-label*="Shuffle" i]');
      const repeatBtn =
        player.querySelector('[data-testid="repeat_button"], [data-testid*="repeat"]') ||
        player.querySelector('button[aria-label*="Повтор" i], button[aria-label*="Repeat" i]');

      const leftAnchor = shuffleBtn || prevBtn;
      const rightAnchor = repeatBtn || nextBtn;

      const leftItem = leftAnchor.closest("li") || leftAnchor;
      const rightItem = rightAnchor.closest("li") || rightAnchor;
      return {
        leftContainer: leftItem.parentElement,
        leftItem,
        rightContainer: rightItem.parentElement,
        rightItem
      };
    },

    _mount() {
      const syncOriginals = () => {
        const hidden = new Set();
        const likeRep = document.getElementById("cd-like-btn");
        const dislikeRep = document.getElementById("cd-dislike-btn");

        const nativeLike = this._findNativeLike();
        if (nativeLike && likeRep && nativeLike !== likeRep) {
          const box = nativeLike.closest("li") || nativeLike;
          if (!box.contains(likeRep)) hidden.add(box);
        }

        if (dislikeRep) {
          const dislikes = typeof this._findAllNativeDislikes === "function"
            ? this._findAllNativeDislikes()
            : [this._findNativeDislike()].filter(Boolean);
          for (const nativeDislike of dislikes) {
            if (!nativeDislike || nativeDislike === dislikeRep) continue;
            const box = nativeDislike.closest("li") || nativeDislike;
            if (!box.contains(dislikeRep)) hidden.add(box);
          }
        }

        document.querySelectorAll('[data-cd-orig-like="1"]').forEach(el => {
          if (!hidden.has(el)) el.removeAttribute("data-cd-orig-like");
        });
        hidden.forEach(el => el.setAttribute("data-cd-orig-like", "1"));
      };
      syncOriginals();
      if (document.getElementById("cd-dislike-btn") && document.getElementById("cd-like-btn")) {
        this._syncState();
        return;
      }

      const anchors = this._findTransportAnchors();
      if (!anchors || !anchors.leftContainer || !anchors.rightContainer) return;

      const wrapIfList = (container, btn, pos) => {
        if (container.tagName !== "UL" && container.tagName !== "OL") return btn;
        const li = document.createElement("li");
        li.setAttribute("data-cd-pc-wrap", "1");
        li.setAttribute("data-cd-pc-pos", pos);
        li.style.cssText = "display:inline-flex;align-items:center;list-style:none;";
        li.appendChild(btn);
        return li;
      };

      if (!document.getElementById("cd-dislike-btn")) {
        const dislikeBtn = document.createElement("button");
        dislikeBtn.id = "cd-dislike-btn";
        dislikeBtn.type = "button";
        dislikeBtn.className = "cd-transport-btn";
        dislikeBtn.title = "Недовольны потоком? (Shift+клик или ПКМ — быстрый дизлайк трека)";
        dislikeBtn.setAttribute("aria-label", "Недовольны потоком / Не рекомендовать");
        dislikeBtn.innerHTML = `
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M19.5 12.6 12 20l-7.5-7.4a5 5 0 0 1 1.1-7.8"></path>
            <path d="M10.2 5.4A5 5 0 0 1 19.5 12.6"></path>
            <line x1="3" y1="3" x2="21" y2="21"></line>
          </svg>
        `;
        dislikeBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.shiftKey) {
            this._closeDislikeMenu();
            this._onDislike();
            return;
          }
          this._toggleDislikeMenu(dislikeBtn);
        });
        dislikeBtn.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this._closeDislikeMenu();
          this._onDislike();
        });
        anchors.leftContainer.insertBefore(wrapIfList(anchors.leftContainer, dislikeBtn, "left"), anchors.leftItem);
      }

      if (!document.getElementById("cd-like-btn")) {
        const likeBtn = document.createElement("button");
        likeBtn.id = "cd-like-btn";
        likeBtn.type = "button";
        likeBtn.className = "cd-transport-btn";
        likeBtn.title = "Добавить в избранное";
        likeBtn.setAttribute("aria-label", "Избранное");
        likeBtn.innerHTML = this._heartSvg(false);
        likeBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this._onLike();
        });
        anchors.rightContainer.insertBefore(wrapIfList(anchors.rightContainer, likeBtn, "right"), anchors.rightItem.nextSibling);
      }

      syncOriginals();
      this._syncState();
    },

    _heartSvg(filled) {
      if (filled) {
        return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
      }
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`;
    },

    _syncState() {
      const likeBtn = document.getElementById("cd-like-btn");
      if (!likeBtn) return;
      const nativeLike = this._findNativeLike();
      const liked = this._isNativeLiked(nativeLike);
      const wasLiked = likeBtn.classList.contains("liked");
      if (liked !== wasLiked) {
        likeBtn.classList.toggle("liked", liked);
        likeBtn.innerHTML = this._heartSvg(liked);
        likeBtn.title = liked ? "Убрать из избранного" : "Добавить в избранное";
      }
    },

    _closeDislikeMenu() {
      this._menuEl?.remove?.();
      this._menuEl = null;
      document.getElementById("cd-dislike-btn")?.classList?.remove("menu-open");
    },

    _findNativePopoverItem(reList) {
      const candidates = document.querySelectorAll?.(
        '[data-popper-placement] button, [data-popper-placement] a, [data-popper-placement] [role="menuitem"], [data-popper-placement] li, [role="menu"] button, [role="menu"] a, [role="menuitem"], [role="dialog"] button, [role="dialog"] a, [class*="popover" i] button, [class*="popover" i] a'
      ) || [];
      for (const el of candidates) {
        if (!el || el.closest?.("#cd-dislike-menu, #cd-panel-backdrop, #page_player")) continue;
        const txt = `${el.textContent || ""} ${el.getAttribute?.("aria-label") || ""}`.trim();
        if (!txt || txt.length > 90) continue;
        if (reList.some((re) => re.test(txt))) return el;
      }
      // Broader fallback: any button/link in body matching exact menu text
      for (const el of document.querySelectorAll?.("button, a, [role='menuitem']") || []) {
        if (!el || el.closest?.("#cd-dislike-menu, #cd-panel-backdrop, #page_player, #cd-flow-page")) continue;
        const txt = (el.textContent || "").trim();
        if (!txt || txt.length > 70) continue;
        if (reList.some((re) => re.test(txt))) return el;
      }
      return null;
    },

    _dismissNativePopover() {
      try {
        document.dispatchEvent?.(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
      } catch {}
    },

    _triggerNativeFlowMenuAction(patterns) {
      const nativeBtn = this._findNativeDislike();
      if (!nativeBtn) return Promise.resolve(false);
      const reList = Array.isArray(patterns) ? patterns : [patterns];

      const existing = this._findNativePopoverItem(reList);
      if (existing) {
        existing.click();
        setTimeout(() => this._dismissNativePopover(), 80);
        return Promise.resolve(true);
      }

      return new Promise((resolve) => {
        document.body?.classList?.add("cd-native-dm-stealth");
        nativeBtn.click();

        let done = false;
        const finish = (clicked) => {
          if (done) return;
          done = true;
          if (!clicked) this._dismissNativePopover();
          else setTimeout(() => this._dismissNativePopover(), 80);
          setTimeout(() => document.body?.classList?.remove("cd-native-dm-stealth"), 140);
          resolve(clicked);
        };

        const attempt = (triesLeft) => {
          if (done) return;
          const item = this._findNativePopoverItem(reList);
          if (item) {
            item.click();
            finish(true);
            return;
          }
          if (triesLeft <= 0) {
            finish(false);
            return;
          }
          setTimeout(() => attempt(triesLeft - 1), 45);
        };

        setTimeout(() => attempt(4), 30);
      });
    },

    _openExclusionsPage() {
      const CD = this._CD;
      const flowMod = CD.modules.get("flow");
      flowMod?.close?.();
      // Navigate directly. Opening the hidden player button leaves its popover on screen.
      if (window.location) {
        const locale = window.location.hash?.match(/^#\/(\w{2}(?:-\w{2})?)\//)?.[1]
          || window.location.pathname?.match(/^\/(\w{2}(?:-\w{2})?)\//)?.[1];
        window.location.hash = "#/" + (locale ? locale + "/" : "") + "exclusions/tracks";
      } else {
        CD.openPanel?.("mixes");
      }
    },

    _toggleDislikeMenu(anchorBtn) {
      if (this._menuEl) {
        this._closeDislikeMenu();
        return;
      }
      this._dismissNativePopover();
      const CD = this._CD;
      const song = CD.dz.state()?.song || null;
      const reco = CD.modules.get("reco");
      const isFlowPlus = Boolean(reco?._flowPlusActive);

      const menu = document.createElement("div");
      menu.id = "cd-dislike-menu";
      menu.setAttribute("role", "menu");
      if (CD.isLightTheme?.()) menu.classList.add("cd-light");

      const headerTitle = isFlowPlus ? "Недовольны своим Flow+?" : "Недовольны своим Flow?";
      const trackLabel = "Не предлагать этот трек";
      const artistLabel = song?.artist ? `Не предлагать ${song.artist}` : "Не предлагать этого исполнителя";

      menu.innerHTML = `
        <div class="cd-dm-head">
          <div class="cd-dm-title">${CD.esc(headerTitle)}</div>
          <div class="cd-dm-sub">Исключения влияют на Flow и Flow+ одновременно</div>
        </div>
        <button type="button" class="cd-dm-item" data-act="more_favorites" role="menuitem">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
          </svg>
          <span class="cd-dm-item-text">Хочу больше любимых треков</span>
        </button>
        <button type="button" class="cd-dm-item" data-act="change_style" role="menuitem">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="16 3 21 3 21 8"></polyline>
            <line x1="4" y1="20" x2="21" y2="3"></line>
            <polyline points="21 16 21 21 16 21"></polyline>
            <line x1="15" y1="15" x2="21" y2="21"></line>
            <line x1="4" y1="4" x2="9" y2="9"></line>
          </svg>
          <span class="cd-dm-item-text">Изменить стиль</span>
        </button>
        <button type="button" class="cd-dm-item" data-act="ban_track" role="menuitem" ${song?.id ? "" : "disabled"}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 18V5l12-2v10"></path>
            <circle cx="6" cy="18" r="3"></circle>
            <circle cx="18" cy="17" r="3"></circle>
            <line x1="15.8" y1="14.8" x2="20.2" y2="19.2"></line>
          </svg>
          <span class="cd-dm-item-text">${CD.esc(trackLabel)}</span>
        </button>
        <button type="button" class="cd-dm-item" data-act="ban_artist" role="menuitem" ${song?.artistId ? "" : "disabled"}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
            <circle cx="8.5" cy="7" r="4"></circle>
            <circle cx="18.5" cy="8.5" r="3.5"></circle>
            <line x1="16" y1="6" x2="21" y2="11"></line>
          </svg>
          <span class="cd-dm-item-text">${CD.esc(artistLabel)}</span>
        </button>
        <div class="cd-dm-sep"></div>
        <button type="button" class="cd-dm-item cd-dm-foot" data-act="manage_exclusions" role="menuitem">
          <span class="cd-dm-item-text">Управлять моими исключениями</span>
          <span aria-hidden="true">›</span>
        </button>
      `;

      menu.querySelectorAll("button[data-act]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const act = btn.dataset.act;
          this._closeDislikeMenu();
          this._handleDislikeMenuAction(act, song);
        });
      });

      document.body.appendChild(menu);
      this._menuEl = menu;
      anchorBtn?.classList?.add("menu-open");

      const rect = anchorBtn?.getBoundingClientRect?.();
      if (rect) {
        const mw = menu.offsetWidth || 300;
        const mh = menu.offsetHeight || 260;
        const left = Math.max(12, Math.min((window.innerWidth || 1280) - mw - 12, rect.left - mw / 2 + rect.width / 2));
        const top = Math.max(12, rect.top - mh - 12);
        menu.style.left = `${Math.round(left)}px`;
        menu.style.top = `${Math.round(top)}px`;
      }
    },

    _handleDislikeMenuAction(action, song = this._CD?.dz?.state?.()?.song) {
      const CD = this._CD;
      const reco = CD.modules.get("reco");
      const isFlowPlus = Boolean(reco?._flowPlusActive);

      if (action === "more_favorites") {
        if (isFlowPlus && reco?.active && typeof reco.adjustWave === "function") {
          reco.adjustWave("more_favorites");
        } else {
          if (reco?.active && typeof reco.adjustWave === "function") {
            reco.adjustWave("more_favorites", { regenerate: false, silent: true });
          }
          Promise.resolve(this._triggerNativeFlowMenuAction([/больше любимых|more favou?rite/i])).then((ok) => {
            if (!ok) CD.toast("Больше любимых треков включено для Flow+");
          });
        }
        return;
      }

      if (action === "change_style") {
        if (isFlowPlus && reco?.active && typeof reco.adjustWave === "function") {
          reco.adjustWave("change_style");
        } else {
          Promise.resolve(this._triggerNativeFlowMenuAction([/изменить стиль|change style|change mood/i])).then((ok) => {
            if (!ok) {
              const flowMod = CD.modules.get("flow");
              if (flowMod?.active) {
                flowMod.open?.();
                flowMod._openCustomize?.();
              } else {
                CD.toast("Откройте вкладку Flow для смены стиля");
              }
            }
          });
        }
        return;
      }

      if (action === "ban_track") {
        if (song?.id && reco?.active && typeof reco.dislikeTrack === "function") {
          reco.dislikeTrack(song, {
            triggerNative: () => this._triggerNativeFlowMenuAction([/не предлагать этот трек|don['’]t recommend this track|do not recommend this track/i])
          });
        } else {
          this._onDislike();
        }
        return;
      }

      if (action === "ban_artist") {
        if (song?.artistId && reco?.active && typeof reco.dislikeArtist === "function") {
          reco.dislikeArtist(song, {
            triggerNative: () => this._triggerNativeFlowMenuAction([/не предлагать этого исполнителя|don['’]t recommend this artist|do not recommend this artist/i])
          });
        } else if (song?.artistId) {
          const beforeId = String(song.id || "");
          const beforeIndex = CD.dz.state()?.index;
          Promise.resolve(
            this._triggerNativeFlowMenuAction([/не предлагать этого исполнителя|don['’]t recommend this artist|do not recommend this artist/i])
          ).then((clicked) => {
            const advance = () => {
              const st = CD.dz.state();
              if (this.active && (!beforeId || String(st?.song?.id) === beforeId) && st?.index === beforeIndex) {
                CD.dz.next();
              }
            };
            if (clicked) setTimeout(advance, 220);
            else advance();
          });
        }
        return;
      }

      if (action === "manage_exclusions") {
        this._openExclusionsPage();
      }
    },

    _onLike() {
      const nativeLike = this._findNativeLike();
      if (nativeLike) {
        nativeLike.click();
        setTimeout(() => this._syncState(), 120);
      } else {
        this._CD.toast("Кнопка избранного недоступна для текущего трека");
      }
    },

    _onDislike() {
      const CD = this._CD;
      const nativeDislike = this._findNativeDislike();
      const song = CD.dz.state()?.song;
      const recoMod = CD.modules.get("reco");
      if (song && recoMod?.active) {
        if (typeof recoMod.dislikeTrack === "function") {
          recoMod.dislikeTrack(song, {
            triggerNative: nativeDislike
              ? () => this._triggerNativeFlowMenuAction([/не предлагать этот трек|don['’]t recommend this track|do not recommend this track/i])
              : null
          });
          return;
        }
        if (recoMod._blockTrack) recoMod._blockTrack(song);
      }
      if (nativeDislike) {
        nativeDislike.click();
      } else {
        CD.dz.next();
      }
    }
  });
