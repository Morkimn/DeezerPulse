  window.CleanDeezer.register({
    id: "player-controls",
    title: "Симметричные Лайк и Дизлайк в плеере",
    description: "Переносит Дизлайк (перечёркнутое сердце) слева от перемешивания и Лайк (сердце) справа от повтора, скрывая дубликаты",
    defaultEnabled: true,

    _observer: null,
    _syncTimer: null,

    setup(CD) {
      this._CD = CD;
      CD.addStyle(
        "player-controls",
        `
        [data-cd-orig-like="1"] { display: none !important; }
        [data-cd-pc-pos="left"], #cd-dislike-btn { order: -999 !important; margin-left: 6px !important; }
        [data-cd-pc-pos="right"], #cd-like-btn { order: 999 !important; margin-right: 2px !important; }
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
        .cd-transport-btn svg {
          width: 19px;
          height: 19px;
          display: block;
        }
        `
      );

      this._mount();
      this._observer = new MutationObserver(() => this._mount());
      this._observer.observe(document.body, { childList: true, subtree: true });
      this._syncTimer = setInterval(() => this._syncState(), 400);
    },

    teardown(CD) {
      clearInterval(this._syncTimer);
      this._observer?.disconnect();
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
        player.querySelector('button[aria-label*="Избран"], button[aria-label*="Favorite"], button[aria-label*="Favourite"], button[aria-label*="Любим"]')
      );
    },

    _findNativeDislike() {
      const player = document.getElementById("page_player") || document.querySelector('[data-testid="player_bar"]') || document;
      const direct =
        player.querySelector('[data-testid="dislike_button"], [data-testid="dont_recommend_button"], [data-testid*="ban_button"], [data-testid*="dislike"], [data-testid*="dont_recommend"], [data-testid*="not_interested"]') ||
        player.querySelector('button[aria-label*="Не рекоменд" i], button[aria-label*="Не нрав" i], button[aria-label*="Исключ" i], button[aria-label*="Удалить из рекомендац" i], button[aria-label*="Dislike" i], button[aria-label*="Don\'t recommend" i], button[aria-label*="Exclude" i]');
      if (direct && direct.id !== "cd-dislike-btn") return direct;

      // Fallback: look at sibling buttons next to nativeLike or add-to-playlist (+) in the left player controls
      const anchor =
        this._findNativeLike() ||
        player.querySelector('[data-testid*="add_to_playlist"], button[aria-label*="плейлист" i], button[aria-label*="playlist" i]');
      const row = anchor?.closest("ul") || anchor?.parentElement?.parentElement || anchor?.parentElement;
      if (row) {
        for (const btn of row.querySelectorAll("button")) {
          if (btn.id === "cd-dislike-btn" || btn.id === "cd-like-btn" || btn === anchor) continue;
          const lbl = `${btn.getAttribute("aria-label") || ""} ${btn.getAttribute("title") || ""} ${btn.getAttribute("data-testid") || ""}`.toLowerCase();
          if (lbl.includes("плейлист") || lbl.includes("playlist") || lbl.includes("очеред") || lbl.includes("queue") || lbl.includes("меню") || lbl.includes("more") || lbl.includes("ещё") || lbl.includes("опции")) {
            continue;
          }
          // Crossed-out heart icon sits directly next to like/+ on the left of the player bar
          const r = btn.getBoundingClientRect();
          if (r.width > 0 && r.left < window.innerWidth * 0.45 && btn.querySelector("svg")) {
            return btn;
          }
        }
      }
      return null;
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
      // Hide original native like/dislike buttons in player bar so there are no duplicates
      const nativeLike = this._findNativeLike();
      if (nativeLike && nativeLike.id !== "cd-like-btn") {
        const box = nativeLike.closest("li") || nativeLike;
        box.setAttribute("data-cd-orig-like", "1");
      }
      const nativeDislike = this._findNativeDislike();
      if (nativeDislike && nativeDislike.id !== "cd-dislike-btn") {
        const box = nativeDislike.closest("li") || nativeDislike;
        box.setAttribute("data-cd-orig-like", "1");
      }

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
        dislikeBtn.title = "Не рекомендовать этот трек";
        dislikeBtn.setAttribute("aria-label", "Не рекомендовать");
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
      if (song && recoMod?._blockTrack) {
        recoMod._blockTrack(song);
      }
      if (nativeDislike) {
        nativeDislike.click();
      } else {
        CD.dz.next();
      }
    }
  });
