  Object.assign(window.CleanDeezer.modules.get("visuals"), {
    _findScrollContainer(el) {
      let cur = el?.parentElement;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (typeof getComputedStyle === "function") {
          const oy = getComputedStyle(cur).overflowY;
          if ((oy === "auto" || oy === "scroll" || oy === "overlay") && cur.scrollHeight > cur.clientHeight + 20) {
            return cur;
          }
        }
        cur = cur.parentElement;
      }
      return document.scrollingElement || document.documentElement;
    },

    _startHomeDrag(row, startEvent) {
      if (this._draggingHome || !row?.parentElement) return;
      const list = row.parentElement;
      const cfg = this._getHomeConfig();
      const rowMap = new Map();
      for (const child of list.children) {
        const k = child.getAttribute?.("data-cd-home-row");
        if (k && !cfg.hidden.has(k)) rowMap.set(k, child);
      }
      const orderedKeys = this._sortHomeKeys([...rowMap.keys()], cfg.order);
      const orderedRows = orderedKeys.map((k) => rowMap.get(k)).filter(Boolean);
      const fromIdx = orderedRows.indexOf(row);
      if (fromIdx < 0 || orderedRows.length < 2) return;

      const rects = orderedRows.map((el) => el.getBoundingClientRect());
      // Calculate visual slot stride (height + vertical gap) so siblings shift by the exact distance
      const gap = orderedRows.length > 1
        ? Math.max(0, rects[1].top - rects[0].bottom)
        : 0;
      const dragStride = rects[fromIdx].height + gap;
      const scrollEl = this._findScrollContainer(list);
      const startScrollTop = scrollEl ? scrollEl.scrollTop : 0;
      const startY = startEvent.clientY;
      let curY = startY;
      let targetIdx = fromIdx;
      let scrollRaf = 0;

      this._draggingHome = true;
      document.body?.classList.add("cd-home-dragging-body");
      row.classList.add("cd-home-dragging");
      for (let i = 0; i < orderedRows.length; i++) {
        if (i !== fromIdx) orderedRows[i].classList.add("cd-home-shiftable");
      }

      const updateLayout = () => {
        const curScrollTop = scrollEl ? scrollEl.scrollTop : 0;
        const scrollDelta = curScrollTop - startScrollTop;
        const dy = (curY - startY) + scrollDelta;
        row.style.transform = `translate3d(0, ${dy}px, 0) scale(1.008)`;

        // Compare dragged block's virtual center against each slot's initial center (in document coords)
        const dragCenter = rects[fromIdx].top + rects[fromIdx].height / 2 + dy;
        let nextIdx = fromIdx;
        if (dy > 0) {
          for (let i = fromIdx + 1; i < rects.length; i++) {
            const slotCenter = rects[i].top + rects[i].height / 2;
            if (dragCenter > slotCenter) nextIdx = i;
            else break;
          }
        } else if (dy < 0) {
          for (let i = fromIdx - 1; i >= 0; i--) {
            const slotCenter = rects[i].top + rects[i].height / 2;
            if (dragCenter < slotCenter) nextIdx = i;
            else break;
          }
        }
        targetIdx = nextIdx;

        for (let i = 0; i < orderedRows.length; i++) {
          if (i === fromIdx) continue;
          let shift = 0;
          if (fromIdx < targetIdx && i > fromIdx && i <= targetIdx) shift = -dragStride;
          else if (fromIdx > targetIdx && i >= targetIdx && i < fromIdx) shift = dragStride;
          orderedRows[i].style.transform = shift ? `translate3d(0, ${shift}px, 0)` : "";
        }
      };

      const autoScroll = () => {
        if (!this._draggingHome) return;
        const scRect = scrollEl && scrollEl !== document.documentElement && scrollEl !== document.body
          ? scrollEl.getBoundingClientRect()
          : { top: 0, bottom: window.innerHeight || 800 };
        const topZone = scRect.top + 110;
        const bottomZone = Math.min(scRect.bottom, (window.innerHeight || 800) - 92) - 110;
        let speed = 0;
        if (curY < topZone) {
          speed = -Math.ceil(16 * Math.min(1, (topZone - curY) / 110));
        } else if (curY > bottomZone) {
          speed = Math.ceil(16 * Math.min(1, (curY - bottomZone) / 110));
        }
        if (speed !== 0 && scrollEl) {
          const prev = scrollEl.scrollTop;
          scrollEl.scrollTop += speed;
          if (scrollEl.scrollTop !== prev) updateLayout();
        }
        scrollRaf = requestAnimationFrame(autoScroll);
      };

      const onMove = (ev) => {
        curY = ev.clientY;
        updateLayout();
      };

      const finish = (commit) => {
        if (!this._draggingHome) return;
        this._draggingHome = false;
        this._cancelHomeDrag = null;
        if (scrollRaf) cancelAnimationFrame(scrollRaf);
        window.removeEventListener?.("pointermove", onMove);
        window.removeEventListener?.("pointerup", onUp);
        window.removeEventListener?.("pointercancel", onCancel);
        window.removeEventListener?.("keydown", onKey);
        document.body?.classList.remove("cd-home-dragging-body");
        for (const el of orderedRows) {
          el.classList.remove("cd-home-dragging", "cd-home-shiftable");
          el.style.transform = "";
        }
        if (commit && targetIdx !== fromIdx) {
          const keepScroll = scrollEl ? scrollEl.scrollTop : 0;
          const srcKey = orderedKeys[fromIdx];
          orderedKeys.splice(fromIdx, 1);
          orderedKeys.splice(targetIdx, 0, srcKey);
          this._saveHomeConfig(orderedKeys);
          if (scrollEl) {
            scrollEl.scrollTop = keepScroll;
            requestAnimationFrame(() => { if (scrollEl) scrollEl.scrollTop = keepScroll; });
          }
        }
      };

      const onUp = () => finish(true);
      const onCancel = () => finish(false);
      const onKey = (ev) => { if (ev.key === "Escape") finish(false); };

      this._cancelHomeDrag = () => finish(false);
      window.addEventListener?.("pointermove", onMove, { passive: true });
      window.addEventListener?.("pointerup", onUp);
      window.addEventListener?.("pointercancel", onCancel);
      window.addEventListener?.("keydown", onKey);
      updateLayout();
      scrollRaf = requestAnimationFrame(autoScroll);
    },

    _startDockCardDrag(key, label, startEvent) {
      if (this._draggingHome) return;
      const list = document.querySelector('[data-cd-home-rows="1"]');
      const cfg = this._getHomeConfig();
      const rowMap = new Map();
      if (list) {
        for (const child of list.children) {
          const k = child.getAttribute?.("data-cd-home-row");
          if (k && !cfg.hidden.has(k)) rowMap.set(k, child);
        }
      }
      const orderedKeys = this._sortHomeKeys([...rowMap.keys()], cfg.order);
      const orderedRows = orderedKeys.map((k) => rowMap.get(k)).filter(Boolean);
      const rects = orderedRows.map((el) => el.getBoundingClientRect());
      const listRect = list ? list.getBoundingClientRect() : { left: 260, width: Math.max(320, (window.innerWidth || 1024) - 300) };
      const scrollEl = list ? this._findScrollContainer(list) : null;
      const startScrollTop = scrollEl ? scrollEl.scrollTop : 0;
      const slotShift = 72;

      let curX = startEvent.clientX;
      let curY = startEvent.clientY;
      let targetIdx = orderedRows.length;
      let overDock = false;
      let scrollRaf = 0;

      const ghost = document.createElement("div");
      ghost.id = "cd-home-dock-ghost";
      ghost.innerHTML = `<span class="cd-home-hidden-grip">⋮⋮</span><span class="cd-home-dock-ghost-name"></span>`;
      ghost.querySelector(".cd-home-dock-ghost-name").textContent = label;
      document.body?.appendChild(ghost);
      const gRect = ghost.getBoundingClientRect();
      const halfW = (gRect.width || 160) / 2;
      const halfH = (gRect.height || 36) / 2;

      const slot = document.createElement("div");
      slot.id = "cd-home-drop-slot";
      slot.textContent = label;
      document.body?.appendChild(slot);

      this._draggingHome = true;
      document.body?.classList.add("cd-home-dragging-body");
      for (const el of orderedRows) el.classList.add("cd-home-shiftable");

      const updateLayout = () => {
        ghost.style.transform = `translate3d(${Math.round(curX - halfW)}px, ${Math.round(curY - halfH)}px, 0)`;

        const dock = document.getElementById("cd-home-hidden-dock");
        if (dock) {
          const dr = dock.getBoundingClientRect();
          overDock = curX >= dr.left - 16 && curX <= dr.right + 16 && curY >= dr.top - 12 && curY <= dr.bottom + 16;
        } else {
          overDock = false;
        }
        ghost.classList.toggle("over-dock", overDock);

        if (overDock || !orderedRows.length) {
          for (const el of orderedRows) el.style.transform = "";
          slot.style.opacity = "0";
          targetIdx = orderedRows.length;
          return;
        }

        const curScrollTop = scrollEl ? scrollEl.scrollTop : 0;
        const scrollDelta = curScrollTop - startScrollTop;
        let nextIdx = orderedRows.length;
        for (let i = 0; i < rects.length; i++) {
          const centerY = rects[i].top - scrollDelta + rects[i].height / 2;
          if (curY < centerY) {
            nextIdx = i;
            break;
          }
        }
        targetIdx = nextIdx;

        for (let i = 0; i < orderedRows.length; i++) {
          orderedRows[i].style.transform = i >= targetIdx ? `translate3d(0, ${slotShift}px, 0)` : "";
        }

        let slotY = rects[0].top - scrollDelta;
        if (targetIdx > 0 && targetIdx < rects.length) {
          slotY = rects[targetIdx].top - scrollDelta;
        } else if (targetIdx >= rects.length) {
          slotY = rects[rects.length - 1].bottom - scrollDelta + 10;
        }
        slot.style.left = `${Math.round(listRect.left)}px`;
        slot.style.width = `${Math.round(Math.max(240, listRect.width))}px`;
        slot.style.transform = `translate3d(0, ${Math.round(slotY + 8)}px, 0)`;
        slot.style.opacity = "1";
      };

      const autoScroll = () => {
        if (!this._draggingHome) return;
        const scRect = scrollEl && scrollEl !== document.documentElement && scrollEl !== document.body
          ? scrollEl.getBoundingClientRect()
          : { top: 0, bottom: window.innerHeight || 800 };
        const topZone = scRect.top + 110;
        const bottomZone = Math.min(scRect.bottom, (window.innerHeight || 800) - 92) - 110;
        let speed = 0;
        if (!overDock && curY < topZone) {
          speed = -Math.ceil(16 * Math.min(1, (topZone - curY) / 110));
        } else if (!overDock && curY > bottomZone) {
          speed = Math.ceil(16 * Math.min(1, (curY - bottomZone) / 110));
        }
        if (speed !== 0 && scrollEl) {
          const prev = scrollEl.scrollTop;
          scrollEl.scrollTop += speed;
          if (scrollEl.scrollTop !== prev) updateLayout();
        }
        scrollRaf = requestAnimationFrame(autoScroll);
      };

      const onMove = (ev) => {
        curX = ev.clientX;
        curY = ev.clientY;
        updateLayout();
      };

      const finish = (commit) => {
        if (!this._draggingHome) return;
        this._draggingHome = false;
        this._cancelHomeDrag = null;
        if (scrollRaf) cancelAnimationFrame(scrollRaf);
        window.removeEventListener?.("pointermove", onMove);
        window.removeEventListener?.("pointerup", onUp);
        window.removeEventListener?.("pointercancel", onCancel);
        window.removeEventListener?.("keydown", onKey);
        document.body?.classList.remove("cd-home-dragging-body");
        ghost.remove();
        slot.remove();
        for (const el of orderedRows) {
          el.classList.remove("cd-home-shiftable");
          el.style.transform = "";
        }
        if (commit && !overDock) {
          const keepScroll = scrollEl ? scrollEl.scrollTop : 0;
          const nextOrder = orderedKeys.filter((k) => k !== key);
          const idx = Math.max(0, Math.min(nextOrder.length, targetIdx));
          nextOrder.splice(idx, 0, key);
          cfg.hidden.delete(key);
          this._saveHomeConfig(nextOrder, cfg.hidden, cfg.labels);
          if (scrollEl) {
            scrollEl.scrollTop = keepScroll;
            requestAnimationFrame(() => { if (scrollEl) scrollEl.scrollTop = keepScroll; });
          }
        }
      };

      const onUp = () => finish(true);
      const onCancel = () => finish(false);
      const onKey = (ev) => { if (ev.key === "Escape") finish(false); };

      this._cancelHomeDrag = () => finish(false);
      window.addEventListener?.("pointermove", onMove, { passive: true });
      window.addEventListener?.("pointerup", onUp);
      window.addEventListener?.("pointercancel", onCancel);
      window.addEventListener?.("keydown", onKey);
      updateLayout();
      scrollRaf = requestAnimationFrame(autoScroll);
    }
  });
