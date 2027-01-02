  Object.assign(window.CleanDeezer.modules.get("flow"), {
    _injectStyles() {
      const css = window.__CD_STYLES__?.flow || "";
      if (css) this._CD.addStyle("flow", css);
    }
  });
