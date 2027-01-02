  /* ---------- Scoped Disposables & Module Error Boundaries ---------- */
  (function () {
    const CD = window.CleanDeezer;
    if (!CD) return;

    function createScope(ownerId = "anonymous") {
      const cleanups = [];
      let disposed = false;

      const guard = (label, fn) => {
        if (typeof fn !== "function") return fn;
        return function (...args) {
          if (disposed) return;
          try {
            const res = fn.apply(this, args);
            if (res && typeof res.then === "function") {
              return Promise.resolve(res).catch((err) => {
                CD.recordModuleError?.(ownerId, label, err);
              });
            }
            return res;
          } catch (err) {
            CD.recordModuleError?.(ownerId, label, err);
          }
        };
      };

      const add = (cleanup) => {
        if (typeof cleanup !== "function") return () => {};
        if (disposed) {
          try { cleanup(); } catch {}
          return () => {};
        }
        cleanups.push(cleanup);
        return () => {
          const idx = cleanups.indexOf(cleanup);
          if (idx !== -1) cleanups.splice(idx, 1);
          try { cleanup(); } catch {}
        };
      };

      return {
        ownerId,
        get disposed() { return disposed; },
        get size() { return cleanups.length; },
        add,
        guard,
        on(event, fn) {
          return add(CD.on(event, guard(`on:${event}`, fn)));
        },
        every(ms, fn, visual = false) {
          return add(CD.every(ms, guard(`every:${ms}`, fn), visual));
        },
        listen(target, event, fn, opts) {
          if (!target?.addEventListener) return () => {};
          const wrapped = guard(`dom:${event}`, fn);
          target.addEventListener(event, wrapped, opts);
          return add(() => target.removeEventListener?.(event, wrapped, opts));
        },
        timeout(fn, ms) {
          if (disposed) return () => {};
          let active = true;
          const wrapped = guard(`timeout:${ms}`, fn);
          const cleanup = () => {
            if (!active) return;
            active = false;
            clearTimeout(id);
          };
          const id = setTimeout(() => {
            if (!active) return;
            active = false;
            const idx = cleanups.indexOf(cleanup);
            if (idx !== -1) cleanups.splice(idx, 1);
            wrapped();
          }, ms);
          return add(cleanup);
        },
        interval(fn, ms) {
          const id = setInterval(guard(`interval:${ms}`, fn), ms);
          return add(() => clearInterval(id));
        },
        style(id, css) {
          CD.addStyle(id, css);
          return add(() => CD.removeStyle(id));
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          while (cleanups.length) {
            const fn = cleanups.pop();
            try { fn(); } catch (err) { CD.diag?.("scope dispose", ownerId, err); }
          }
        }
      };
    }

    Object.assign(CD, {
      _moduleHealth: new Map(),

      createScope,

      recordModuleError(id, context, err) {
        const entry = this._moduleHealth.get(id) || { status: "active", setupMs: 0, errors: 0, lastError: null };
        entry.errors += 1;
        entry.lastError = { at: Date.now(), context, message: String(err?.message || err) };
        this._moduleHealth.set(id, entry);
        this.log(`Ошибка модуля ${id} (${context}):`, err);
      },

      getModuleHealth() {
        const out = {};
        for (const [id, mod] of this.modules) {
          const h = this._moduleHealth.get(id);
          out[id] = {
            active: Boolean(mod.active),
            status: h?.status || (mod.active ? "active" : "stopped"),
            setupMs: h?.setupMs ?? 0,
            scopeSize: mod._scope?.size ?? 0,
            errors: h?.errors ?? 0,
            lastError: h?.lastError ?? null
          };
        }
        return out;
      }
    });
  })();
