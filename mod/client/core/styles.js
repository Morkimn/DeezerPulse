  Object.assign(window.CleanDeezer, {
    _injectCoreStyles() {
      const styles = window.__CD_STYLES__ || {};
      if (styles.tokens) this.addStyle("tokens", styles.tokens);
      if (styles.core) this.addStyle("core", styles.core);
    }
  });
