  Object.assign(window.CleanDeezer.modules.get("lyrics"), {
    _renderSyllableLines(bodyEl, lines) {
      this._pausedPosition = null;
      bodyEl.innerHTML = "";
      lines.forEach((line, idx) => {
        const div = document.createElement("div");
        div.className = "cd-lyr-line syllable" + (line.opposite ? " duet" : "");
        div.dataset.idx = String(idx);
        const sylEls = [];
        for (const word of line.words || []) {
          const wSpan = document.createElement("span");
          wSpan.className = "cd-lyr-word" + (word.spaceAfter ? " sp" : "");
          for (const syl of word.syllables || []) {
            const sSpan = document.createElement("span");
            sSpan.className = "cd-lyr-syl";
            sSpan.textContent = syl.text;
            wSpan.appendChild(sSpan);
            sylEls.push({ el: sSpan, start: syl.start, end: syl.end });
          }
          div.appendChild(wSpan);
        }
        line._sylEls = sylEls;
        line._el = div;
        div.addEventListener("click", () => this._CD.dz.seek(Math.max(0, line.time - this._getOffset())));
        bodyEl.appendChild(div);
      });
    },

    _getSmoothPosition() {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (!this._playing) return this._basePos;
      const dt = Math.max(0, Math.min(0.6, (now - this._posStamp) / 1000));
      return this._basePos + dt;
    },

    _startSyllableRaf() {
      if (!this._playing || this._sylRaf || typeof requestAnimationFrame !== "function") return;
      const step = () => {
        if (!this._playing || !this._open || !this._isSyllable) {
          this._sylRaf = 0;
          return;
        }
        const effPos = this._getSmoothPosition() + this._getOffset() + 0.08;
        this._animateSyllables(effPos);
        this._sylRaf = requestAnimationFrame(step);
      };
      this._sylRaf = requestAnimationFrame(step);
    },

    _stopSyllableRaf() {
      if (this._sylRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this._sylRaf);
      }
      this._sylRaf = 0;
    },

    _animateSyllables(effPos) {
      if (!this._isSyllable || !this._lines.length) return;
      if (!this._playing && this._pausedPosition === effPos) return;
      this._pausedPosition = this._playing ? null : effPos;
      let idx = -1;
      for (let i = 0; i < this._lines.length; i++) {
        if (effPos >= this._lines[i].time) idx = i;
        else break;
      }
      if (idx !== this._activeIdx) {
        const prevIdx = this._activeIdx;
        this._activeIdx = idx;
        for (let i = 0; i < this._lines.length; i++) {
          const el = this._lines[i]._el;
          if (!el) continue;
          el.classList.toggle("active", i === idx);
          el.classList.toggle("near", idx >= 0 && Math.abs(i - idx) === 1);
        }
        if (prevIdx >= 0 && this._lines[prevIdx]?._sylEls) {
          for (const s of this._lines[prevIdx]._sylEls) {
            s.el.style.removeProperty("--p");
            s.el.style.removeProperty("--y");
            s.el.style.removeProperty("--s");
            s.el.style.removeProperty("--g");
            s.el.style.removeProperty("--ga");
          }
        }
        if (idx >= 0 && this._lines[idx]?._el) {
          this._smoothScrollToLine(this._lines[idx]._el);
        }
      }
      if (idx < 0) return;
      const line = this._lines[idx];
      for (const s of line._sylEls || []) {
        const dur = Math.max(0.06, s.end - s.start);
        if (effPos <= s.start) {
          s.el.style.setProperty("--p", "0%");
          s.el.style.setProperty("--y", "0px");
          s.el.style.setProperty("--s", "1");
          s.el.style.setProperty("--g", "0px");
          s.el.style.setProperty("--ga", "0");
        } else if (effPos >= s.end) {
          s.el.style.setProperty("--p", "116%");
          s.el.style.setProperty("--y", "-0.6px");
          s.el.style.setProperty("--s", "1");
          s.el.style.setProperty("--g", "4px");
          s.el.style.setProperty("--ga", "0.14");
        } else {
          const p = (effPos - s.start) / dur;
          // Bell-curve lift & bloom peaking while syllable is actively sung (Spicy Lyrics style)
          const arc = Math.sin(p * Math.PI);
          const emph = Math.min(1.6, 0.75 + dur * 0.9);
          const lift = (-2.6 * arc * Math.min(1.25, emph)).toFixed(2);
          const scale = (1 + 0.032 * arc * Math.min(1.2, emph)).toFixed(4);
          const glowR = (10 * arc * emph).toFixed(1);
          const glowA = (0.42 * arc * Math.min(1.3, emph)).toFixed(3);
          s.el.style.setProperty("--p", `${(p * 116).toFixed(1)}%`);
          s.el.style.setProperty("--y", `${lift}px`);
          s.el.style.setProperty("--s", scale);
          s.el.style.setProperty("--g", `${glowR}px`);
          s.el.style.setProperty("--ga", glowA);
        }
      }
    }
  });
