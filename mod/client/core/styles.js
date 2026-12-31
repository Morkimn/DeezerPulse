  Object.assign(window.CleanDeezer, {
    _injectCoreStyles() {
      this.addStyle(
        "core",
        `
        .cd-profile-entry {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 12px 16px;
          background: transparent;
          color: inherit;
          border: none;
          border-bottom: 1px solid rgba(128, 128, 128, 0.16);
          font-family: inherit;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          text-align: left;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-profile-entry:hover { background-color: rgba(128, 128, 128, 0.12); }
        .cd-profile-entry-left { display: inline-flex; align-items: center; gap: 10px; }
        .cd-profile-entry .cd-kbd {
          background: rgba(128, 128, 128, 0.14);
          border-color: rgba(128, 128, 128, 0.22);
          color: inherit;
          opacity: 0.75;
        }

        #cd-panel-backdrop {
          --cd-bg: #141415;
          --cd-sidebar: #0f0f10;
          --cd-card: #19191b;
          --cd-surface-2: #232325;
          --cd-surface-hover: #2c2c2f;
          --cd-line: rgba(237, 237, 237, 0.08);
          --cd-line-strong: rgba(237, 237, 237, 0.14);
          --cd-text: #ededed;
          --cd-text-2: #a1a1a6;
          --cd-muted: #85858b;
          --cd-btn-bg: #ededed;
          --cd-btn-fg: #141415;
          --cd-btn-hover: #ffffff;
          --cd-switch-off: #2c2c30;
          --cd-switch-knob: #ededed;
          --cd-shadow: rgba(0, 0, 0, 0.52);
          position: fixed;
          inset: 0;
          z-index: 2147483646;
          background: rgba(0, 0, 0, 0.56);
          display: none;
          align-items: center;
          justify-content: center;
          font-family: inherit;
          -webkit-app-region: no-drag !important;
        }
        #cd-panel-backdrop * {
          -webkit-app-region: no-drag !important;
        }
        #cd-panel-backdrop.cd-light,
        #cd-toast-host.cd-light {
          --cd-bg: #ffffff;
          --cd-sidebar: #f5f5f7;
          --cd-card: #f8f8fa;
          --cd-surface-2: #ececef;
          --cd-surface-hover: #e2e2e7;
          --cd-line: rgba(18, 18, 22, 0.1);
          --cd-line-strong: rgba(18, 18, 22, 0.18);
          --cd-text: #16161a;
          --cd-text-2: #4a4a52;
          --cd-muted: #6e6e77;
          --cd-btn-bg: #16161a;
          --cd-btn-fg: #ffffff;
          --cd-btn-hover: #2a2a30;
          --cd-switch-off: #d4d4dc;
          --cd-switch-knob: #ffffff;
          --cd-shadow: rgba(0, 0, 0, 0.22);
        }
        #cd-panel-backdrop.cd-light { background: rgba(18, 18, 22, 0.34); }
        #cd-panel-backdrop.open { display: flex; }

        @keyframes cd-enter {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        #cd-panel {
          width: min(920px, calc(100vw - 32px));
          height: min(680px, calc(100vh - 32px));
          background: var(--cd-bg);
          color: var(--cd-text);
          border: 1px solid var(--cd-line);
          border-radius: 16px;
          box-shadow: 0 24px 64px var(--cd-shadow);
          display: flex;
          flex-direction: column;
          overflow: hidden;
          font-family: inherit;
          animation: cd-enter 220ms cubic-bezier(0.22, 1, 0.36, 1);
        }

        .cd-head {
          height: 60px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 0 24px;
          background: var(--cd-bg);
          border-bottom: 1px solid var(--cd-line);
          flex-shrink: 0;
        }
        .cd-title {
          font-size: 18px;
          font-weight: 500;
          line-height: 1.2;
          color: var(--cd-text);
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .cd-head-right { display: flex; align-items: center; gap: 12px; flex-shrink: 0; position: relative; z-index: 2; }
        .cd-search-wrap { position: relative; display: flex; align-items: center; }
        .cd-search-wrap svg {
          position: absolute;
          left: 12px;
          width: 16px;
          height: 16px;
          color: var(--cd-muted);
          pointer-events: none;
        }
        #cd-search-input {
          width: 240px;
          height: 36px;
          background: var(--cd-card);
          color: var(--cd-text);
          border: 1px solid var(--cd-line);
          border-radius: 8px;
          padding: 0 12px 0 36px;
          font-family: inherit;
          font-size: 13px;
          outline: none;
          transition: border-color 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        #cd-search-input::placeholder { color: var(--cd-muted); }
        #cd-search-input:focus {
          background: var(--cd-surface-2);
          border-color: var(--cd-line-strong);
        }
        #cd-panel-close {
          background: transparent;
          border: 1px solid transparent;
          color: var(--cd-muted);
          width: 32px;
          height: 32px;
          padding: 0;
          line-height: 0;
          border-radius: 8px;
          cursor: pointer;
          flex-shrink: 0;
          position: relative;
          z-index: 3;
          pointer-events: auto !important;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        #cd-panel-close svg { pointer-events: none; }
        #cd-panel-close:hover { background: var(--cd-surface-2); color: var(--cd-text); }

        .cd-layout {
          display: grid;
          grid-template-columns: 240px 1fr;
          flex: 1;
          min-height: 0;
        }
        .cd-sidebar {
          background: var(--cd-sidebar);
          border-right: 1px solid var(--cd-line);
          padding: 14px 12px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .cd-sidebar > div {
          padding-top: 12px;
          border-top: 1px solid var(--cd-line);
        }
        .cd-sidebar > div:first-child {
          padding-top: 0;
          border-top: none;
        }
        .cd-nav-group-title {
          font-size: 11px;
          font-weight: 700;
          line-height: 16px;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--cd-muted);
          opacity: 0.85;
          padding: 0 10px 6px;
          user-select: none;
        }
        .cd-nav-list { display: flex; flex-direction: column; gap: 2px; }
        .cd-nav-item {
          position: relative;
          width: 100%;
          min-height: 34px;
          display: flex;
          align-items: center;
          gap: 10px;
          text-align: left;
          background: transparent;
          border: none !important;
          color: var(--cd-text-2);
          padding: 0 12px 0 14px;
          border-radius: 8px;
          font-family: inherit;
          font-size: 14px;
          font-weight: 400;
          cursor: pointer;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-nav-icon {
          width: 15px;
          height: 15px;
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          opacity: 0.72;
          transition: opacity 150ms ease, color 150ms ease;
        }
        .cd-nav-icon svg { width: 15px; height: 15px; display: block; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
        .cd-nav-item:hover .cd-nav-icon { opacity: 0.95; }
        .cd-nav-item.active .cd-nav-icon { opacity: 1; color: #a238ff; }
        .cd-nav-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .cd-nav-item:hover { background: var(--cd-line); color: var(--cd-text); }
        .cd-nav-item.active {
          background: var(--cd-surface-2);
          color: var(--cd-text);
          font-weight: 500;
        }
        .cd-nav-item.active::before {
          content: "";
          position: absolute;
          left: 0;
          top: 7px;
          bottom: 7px;
          width: 3px;
          border-radius: 0 3px 3px 0;
          background: var(--cd-accent, #a238ff);
        }

        .cd-content {
          padding: 24px 28px;
          overflow-y: auto;
          min-width: 0;
          background: var(--cd-bg);
        }
        .cd-section-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 16px;
        }
        .cd-section-title {
          font-size: 16px;
          font-weight: 500;
          line-height: 22px;
          color: var(--cd-text);
        }

        .cd-card {
          background: var(--cd-card);
          border: 1px solid var(--cd-line);
          border-radius: 12px;
          padding: 16px 20px;
          margin-bottom: 12px;
        }
        .cd-card-title { font-size: 14px; font-weight: 500; line-height: 20px; color: var(--cd-text); }
        .cd-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .cd-field-copy { min-width: 0; }
        .cd-field-label { font-size: 14px; font-weight: 400; line-height: 20px; color: var(--cd-text); }
        .cd-muted { color: var(--cd-muted); font-size: 13px; line-height: 18px; }
        .cd-num {
          color: var(--cd-text-2);
          font-size: 13px;
          font-variant-numeric: tabular-nums;
          min-width: 52px;
          text-align: right;
        }
        .cd-range-wrap { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
        .cd-range { width: 144px; accent-color: #a238ff; cursor: pointer; }

        .cd-schema {
          margin-top: 12px;
          padding-top: 12px;
          border-top: 1px solid var(--cd-line);
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .cd-schema-row { min-height: 32px; }

        .cd-input {
          height: 32px;
          background: var(--cd-surface-2);
          color: var(--cd-text);
          border: 1px solid var(--cd-line);
          border-radius: 8px;
          padding: 0 10px;
          font-family: inherit;
          font-size: 13px;
          outline: none;
          transition: border-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-input:focus { border-color: var(--cd-line-strong); }
        .cd-num-input { width: 84px; font-variant-numeric: tabular-nums; }

        .cd-btn {
          height: 32px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          background: var(--cd-btn-bg);
          color: var(--cd-btn-fg);
          border: 1px solid transparent;
          border-radius: 8px;
          padding: 0 14px;
          font-family: inherit;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-btn:hover { background: var(--cd-btn-hover); }
        .cd-btn:active { transform: scale(0.98); }
        .cd-btn:disabled { opacity: 0.45; cursor: default; }
        .cd-btn.secondary {
          background: var(--cd-surface-2);
          color: var(--cd-text);
          border-color: var(--cd-line);
        }
        .cd-btn.secondary:hover { background: var(--cd-surface-hover); }
        .cd-btn.danger {
          background: rgba(229, 72, 77, 0.14);
          color: #e5484d;
          border-color: rgba(229, 72, 77, 0.26);
        }
        .cd-btn.danger:hover { background: rgba(229, 72, 77, 0.22); }

        .cd-status {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          color: var(--cd-text-2);
          font-variant-numeric: tabular-nums;
        }
        .cd-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--cd-muted);
          flex-shrink: 0;
        }
        .cd-dot.live { background: #30a46c; }

        .cd-kbd {
          display: inline-flex;
          align-items: center;
          height: 20px;
          padding: 0 6px;
          border-radius: 4px;
          background: var(--cd-surface-2);
          border: 1px solid var(--cd-line);
          color: var(--cd-text-2);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11px;
          line-height: 1;
        }

        .cd-switch { position: relative; width: 40px; height: 22px; flex-shrink: 0; }
        .cd-switch input { opacity: 0; width: 0; height: 0; }
        .cd-slider {
          position: absolute;
          inset: 0;
          border-radius: 11px;
          background: var(--cd-switch-off, rgba(128, 128, 128, 0.32));
          border: 1px solid var(--cd-line, rgba(128, 128, 128, 0.22));
          cursor: pointer;
          transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1), border-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-slider::before {
          content: "";
          position: absolute;
          width: 16px;
          height: 16px;
          left: 2px;
          top: 2px;
          border-radius: 50%;
          background: var(--cd-switch-knob, #ffffff);
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
          transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-switch input:checked + .cd-slider {
          background: #a238ff;
          border-color: #a238ff;
        }
        .cd-switch input:checked + .cd-slider::before { transform: translateX(18px); }
        .cd-switch input:focus-visible + .cd-slider { outline: 2px solid #a238ff; outline-offset: 2px; }

        #cd-toast-host {
          --cd-card: #19191b;
          --cd-text: #ededed;
          --cd-line: rgba(237, 237, 237, 0.1);
          --cd-shadow: rgba(0, 0, 0, 0.45);
          position: fixed;
          right: 24px;
          bottom: 100px;
          z-index: 2147483647;
          display: flex;
          flex-direction: column;
          gap: 8px;
          pointer-events: none;
          font-family: inherit;
        }
        .cd-toast {
          background: var(--cd-card);
          color: var(--cd-text);
          padding: 10px 16px;
          border-radius: 10px;
          border: 1px solid var(--cd-line);
          font-size: 13px;
          box-shadow: 0 12px 32px var(--cd-shadow);
          transition: opacity 180ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-toast-out { opacity: 0; }

        @media (max-width: 720px) {
          .cd-layout { grid-template-columns: 1fr; }
          .cd-sidebar { border-right: none; border-bottom: 1px solid var(--cd-line); max-height: 180px; }
          #cd-search-input { width: 152px; }
        }
        `
      );
    }
  });
