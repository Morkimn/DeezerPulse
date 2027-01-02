  Object.assign(window.CleanDeezer.modules.get("lyrics"), {
    _injectLyricsStyles(CD) {
      const css = window.__CD_STYLES__?.lyrics || "";
      if (css) CD.addStyle("lyrics", css);
    }
  });
