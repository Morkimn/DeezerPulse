  Object.assign(window.CleanDeezer.modules.get("flow"), {
    _injectStyles() {
      this._CD.addStyle(
        "flow",
        `
        .cd-flow-host-active > :not(#cd-flow-page) {
          display: none !important;
        }
        .cd-flow-nav-item {
          list-style: none;
          margin: var(--cd-nav-mt, 0px) 0 var(--cd-nav-mb, 0px);
          padding: 0;
          width: 100%;
          box-sizing: border-box;
        }
        .cd-flow-nav-link {
          display: flex;
          align-items: center;
          gap: var(--cd-nav-gap, 12px);
          height: var(--cd-nav-h, 40px);
          margin: 0 var(--cd-nav-mr, 0px) 0 var(--cd-nav-ml, 0px);
          padding: 0 var(--cd-nav-pr, 12px) 0 var(--cd-nav-pl, 12px);
          border-radius: var(--cd-nav-radius, 999px);
          color: inherit;
          text-decoration: none;
          font-family: var(--cd-nav-ff, inherit);
          font-size: var(--cd-nav-fs, 15px);
          font-weight: var(--cd-nav-fw, 600);
          letter-spacing: var(--cd-nav-ls, normal);
          line-height: 1.2;
          opacity: 0.85;
          box-sizing: border-box;
          transition: background-color 140ms ease, color 140ms ease, opacity 140ms ease;
        }
        .cd-flow-nav-link:hover {
          background: rgba(255, 255, 255, 0.06);
          opacity: 1;
        }
        .cd-flow-nav-item.cd-flow-nav-active .cd-flow-nav-link {
          background: rgba(255, 255, 255, 0.09);
          color: #ffffff;
          opacity: 1;
        }
        .cd-flow-nav-item.cd-flow-nav-active .cd-flow-nav-icon {
          color: #e879f9;
        }
        .cd-flow-nav-icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: var(--cd-nav-icon-w, 20px);
          height: var(--cd-nav-icon-h, 20px);
          flex-shrink: 0;
        }
        .cd-flow-nav-icon svg {
          width: 100%;
          height: 100%;
          display: block;
        }
        .cd-flow-nav-item.cd-flow-nav-collapsed {
          display: flex;
          justify-content: center;
          width: 100%;
          overflow: hidden;
        }
        .cd-flow-nav-item.cd-flow-nav-collapsed .cd-flow-nav-link {
          width: 100%;
          height: var(--cd-nav-h, 40px);
          margin: 0;
          padding: 0;
          gap: 0;
          justify-content: center;
          border-radius: var(--cd-nav-radius, 999px);
        }
        .cd-flow-nav-item.cd-flow-nav-collapsed .cd-flow-nav-label {
          display: none;
        }
        /* Suppress native active highlight on Home/other tabs while Flow is open */
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item),
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) a,
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) div,
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) button,
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item)::before,
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) a::before {
          background: transparent !important;
          background-color: transparent !important;
          box-shadow: none !important;
        }
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item):hover {
          background: rgba(255, 255, 255, 0.06) !important;
          border-radius: 999px;
        }
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) svg,
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) svg path {
          color: rgba(255, 255, 255, 0.72) !important;
          fill: currentColor !important;
        }

        .cd-flow-page {
          width: 100%;
          min-height: 100%;
          padding: 0 0 110px;
          box-sizing: border-box;
          color: var(--cd-text, #f3f3f5);
          font-family: inherit;
        }
        .cd-flow-wrap {
          width: 100%;
          margin: 0;
          display: flex;
          flex-direction: column;
          gap: 20px;
        }
        .cd-flow-section {
          width: 100%;
          padding: 0 32px;
          box-sizing: border-box;
        }
        .cd-flow-hero {
          position: relative;
          width: 100%;
          height: clamp(420px, 58vh, 620px);
          border-radius: 0;
          overflow: hidden;
          background: transparent;
          border: none;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
        }
        .cd-flow-canvas {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          display: block;
          pointer-events: none;
        }
        .cd-flow-hero-top {
          position: absolute;
          top: 18px;
          left: 32px;
          right: 32px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          z-index: 2;
        }
        .cd-flow-seg-wrap {
          display: inline-flex;
          align-items: center;
          gap: 0;
        }
        .cd-flow-seg {
          display: grid;
          grid-template-columns: 1fr 1fr;
          padding: 3px;
          border-radius: 999px;
          background: rgba(15, 15, 20, 0.65);
          border: 1px solid rgba(255, 255, 255, 0.12);
          backdrop-filter: blur(12px);
          position: relative;
          z-index: 2;
        }
        .cd-flow-seg-pill {
          position: absolute;
          top: 3px;
          bottom: 3px;
          left: 3px;
          width: calc(50% - 3px);
          border-radius: 999px;
          background: linear-gradient(135deg, #a238ff 0%, #8b2cff 100%);
          box-shadow: 0 2px 14px rgba(162, 56, 255, 0.5);
          transform: translateX(0);
          transition:
            transform 340ms cubic-bezier(0.22, 1, 0.36, 1),
            background 340ms ease,
            box-shadow 340ms ease;
          pointer-events: none;
          z-index: 0;
        }
        .cd-flow-seg.is-plus .cd-flow-seg-pill {
          transform: translateX(100%);
          background: linear-gradient(135deg, #a238ff 0%, #ec4899 58%, #ff7a45 100%);
          box-shadow: 0 2px 18px rgba(236, 72, 153, 0.52);
        }
        .cd-flow-help-wrap {
          position: relative;
          display: inline-flex;
          align-items: center;
          margin-left: -28px;
          opacity: 0;
          pointer-events: none;
          transform: translateX(-8px) scale(0.85);
          transition: margin-left 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
          z-index: 3;
        }
        .cd-flow-seg-wrap:hover .cd-flow-help-wrap,
        .cd-flow-help-wrap:focus-within,
        .cd-flow-help-wrap:hover {
          margin-left: 8px;
          opacity: 1;
          pointer-events: auto;
          transform: translateX(0) scale(1);
        }
        .cd-flow-help-btn {
          width: 28px;
          height: 28px;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.18);
          background: rgba(18, 18, 24, 0.82);
          color: rgba(255, 255, 255, 0.86);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 13px;
          font-weight: 700;
          cursor: help;
          backdrop-filter: blur(10px);
          transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
        }
        .cd-flow-help-wrap:hover .cd-flow-help-btn,
        .cd-flow-help-wrap:focus-within .cd-flow-help-btn {
          background: rgba(162, 56, 255, 0.28);
          border-color: rgba(162, 56, 255, 0.65);
          color: #ffffff;
        }
        .cd-flow-help-tip {
          position: absolute;
          top: calc(100% + 10px);
          left: 0;
          width: 280px;
          padding: 12px 14px;
          border-radius: 14px;
          background: rgba(18, 18, 24, 0.96);
          border: 1px solid rgba(255, 255, 255, 0.12);
          color: rgba(255, 255, 255, 0.88);
          font-size: 12.5px;
          line-height: 1.48;
          box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
          backdrop-filter: blur(14px);
          opacity: 0;
          visibility: hidden;
          transform: translateY(-4px);
          transition: opacity 160ms ease, transform 160ms ease, visibility 160ms ease;
          pointer-events: none;
          text-align: left;
        }
        .cd-flow-help-wrap:hover .cd-flow-help-tip,
        .cd-flow-help-wrap:focus-within .cd-flow-help-tip {
          opacity: 1;
          visibility: visible;
          transform: translateY(0);
        }
        .cd-flow-seg-btn {
          position: relative;
          z-index: 1;
          min-width: 78px;
          height: 30px;
          padding: 0 16px;
          border: none;
          border-radius: 999px;
          background: transparent;
          color: rgba(255, 255, 255, 0.72);
          font-family: inherit;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: color 220ms ease;
        }
        .cd-flow-seg-btn:hover { color: #ffffff; }
        .cd-flow-seg-btn.active {
          color: #ffffff;
        }
        .cd-flow-icon-btn {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          height: 34px;
          padding: 0 13px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.12);
          background: rgba(15, 15, 20, 0.62);
          color: rgba(255, 255, 255, 0.85);
          font-family: inherit;
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
          backdrop-filter: blur(12px);
          transition: background-color 150ms ease, border-color 150ms ease;
        }
        .cd-flow-icon-btn:hover {
          background: rgba(255, 255, 255, 0.12);
          border-color: rgba(255, 255, 255, 0.24);
        }
        .cd-flow-icon-btn:disabled {
          opacity: 0.55;
          cursor: default;
          pointer-events: none;
        }
        .cd-flow-hero-actions {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          opacity: 0;
          transform: translateY(-4px);
          pointer-events: none;
          transition: opacity 220ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-flow-hero.is-plus .cd-flow-hero-actions {
          opacity: 1;
          transform: translateY(0);
          pointer-events: auto;
        }
        .cd-flow-hero-center {
          position: relative;
          z-index: 2;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
          text-align: center;
          padding: 0 16px;
        }
        .cd-flow-play-cta {
          display: inline-flex;
          align-items: center;
          gap: 12px;
          border: none;
          background: transparent;
          color: #ffffff;
          font-family: inherit;
          font-size: clamp(30px, 4vw, 42px);
          font-weight: 800;
          letter-spacing: -0.02em;
          cursor: pointer;
          text-shadow: 0 4px 24px rgba(0, 0, 0, 0.45);
          transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;
        }
        .cd-flow-play-cta:hover { transform: scale(1.04); }
        .cd-flow-play-cta:active { transform: scale(0.97); }
        .cd-flow-play-icon {
          font-size: 0.78em;
          line-height: 1;
        }
        .cd-flow-play-title {
          display: inline-flex;
          align-items: baseline;
        }
        .cd-flow-plus-badge {
          display: inline-block;
          max-width: 0;
          opacity: 0;
          color: #ffffff;
          transform: scale(0.45) rotate(-45deg);
          filter: blur(4px);
          pointer-events: none;
          transition:
            max-width 360ms cubic-bezier(0.22, 1, 0.36, 1),
            opacity 280ms ease,
            transform 380ms cubic-bezier(0.22, 1, 0.36, 1),
            filter 320ms ease;
        }
        .cd-flow-hero.is-plus .cd-flow-plus-badge {
          max-width: 1.1ch;
          opacity: 1;
          transform: scale(1) rotate(0deg);
          filter: none;
        }
        @keyframes cdFlowModePulse {
          0% { transform: scale(0.95); opacity: 0.85; }
          55% { transform: scale(1.03); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        .cd-flow-hero.cd-flow-switching .cd-flow-play-cta {
          animation: cdFlowModePulse 420ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-flow-subtitle {
          font-size: 13px;
          color: rgba(255, 255, 255, 0.76);
          max-width: 460px;
          text-shadow: 0 2px 10px rgba(0, 0, 0, 0.5);
          min-height: 18px;
          transition: opacity 240ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-flow-cfg-btn {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          height: 36px;
          padding: 0 16px;
          margin-top: 4px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          background: rgba(15, 15, 20, 0.52);
          color: #ffffff;
          font-family: inherit;
          font-size: 13.5px;
          font-weight: 600;
          cursor: pointer;
          backdrop-filter: blur(10px);
          transition: background-color 150ms ease, transform 150ms ease;
        }
        .cd-flow-cfg-btn:hover {
          background: rgba(255, 255, 255, 0.16);
          transform: translateY(-1px);
        }
        .cd-flow-cfg-dot {
          display: none;
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #a238ff;
          box-shadow: 0 0 8px #a238ff;
        }
        .cd-flow-cfg-dot.show { display: inline-block; }

        .cd-flow-pills-stage {
          display: grid;
          width: 100%;
        }
        .cd-flow-pills {
          grid-area: 1 / 1;
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
          width: 100%;
          box-sizing: border-box;
          transition: opacity 220ms ease, transform 260ms cubic-bezier(0.22, 1, 0.36, 1), visibility 0ms linear 260ms;
        }
        .cd-flow-pills-native {
          opacity: 1;
          transform: translateY(0);
          pointer-events: auto;
          visibility: visible;
          transition: opacity 240ms ease 40ms, transform 280ms cubic-bezier(0.22, 1, 0.36, 1) 40ms, visibility 0ms;
        }
        .cd-flow-pills-plus {
          opacity: 0;
          transform: translateY(8px);
          pointer-events: none;
          visibility: hidden;
        }
        .cd-flow-pills-stage.is-plus .cd-flow-pills-native {
          opacity: 0;
          transform: translateY(-8px);
          pointer-events: none;
          visibility: hidden;
          transition: opacity 200ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1), visibility 0ms linear 240ms;
        }
        .cd-flow-pills-stage.is-plus .cd-flow-pills-plus {
          opacity: 1;
          transform: translateY(0);
          pointer-events: auto;
          visibility: visible;
          transition: opacity 240ms ease 40ms, transform 280ms cubic-bezier(0.22, 1, 0.36, 1) 40ms, visibility 0ms;
        }
        .cd-flow-pill.active {
          background: rgba(162, 56, 255, 0.22);
          border-color: rgba(162, 56, 255, 0.72);
          color: #ffffff;
        }
        @media (max-width: 780px) {
          .cd-flow-pills { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        .cd-flow-pill {
          height: 44px;
          padding: 0 16px;
          border-radius: 999px;
          border: 1px solid var(--cd-line, rgba(255,255,255,0.1));
          background: var(--cd-card, rgba(255,255,255,0.05));
          color: var(--cd-text, #f3f3f5);
          font-family: inherit;
          font-size: 14px;
          font-weight: 600;
          text-align: center;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
        }
        .cd-flow-pill:hover {
          background: rgba(162, 56, 255, 0.16);
          border-color: rgba(162, 56, 255, 0.45);
          transform: translateY(-1px);
        }

        .cd-flow-shortcuts-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }
        @media (max-width: 780px) {
          .cd-flow-shortcuts-grid { grid-template-columns: 1fr; }
        }
        .cd-flow-shortcut {
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 14px 16px;
          border-radius: 16px;
          background: var(--cd-card, rgba(255, 255, 255, 0.045));
          border: 1px solid var(--cd-line, rgba(255, 255, 255, 0.08));
          cursor: pointer;
          transition: background-color 150ms ease, border-color 150ms ease, transform 140ms ease;
        }
        .cd-flow-shortcut:hover {
          background: rgba(255, 255, 255, 0.08);
          border-color: rgba(162, 56, 255, 0.35);
          transform: translateY(-1px);
        }
        .cd-flow-shortcut.active {
          border-color: rgba(162, 56, 255, 0.55);
          background: rgba(162, 56, 255, 0.12);
        }
        .cd-flow-sc-icon {
          width: 48px;
          height: 48px;
          border-radius: 12px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .cd-flow-sc-heart {
          background: linear-gradient(135deg, #ff3b6b 0%, #a238ff 100%);
          box-shadow: 0 6px 18px rgba(162, 56, 255, 0.32);
        }
        .cd-flow-sc-clock {
          background: rgba(255, 255, 255, 0.08);
          color: #f4f4f6;
        }
        .cd-flow-sc-body {
          flex: 1;
          min-width: 0;
        }
        .cd-flow-sc-title {
          font-size: 16px;
          font-weight: 700;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .cd-flow-sc-arrow {
          opacity: 0.55;
          font-weight: 400;
        }
        .cd-flow-sc-sub {
          margin-top: 3px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-flow-sc-thumb {
          width: 46px;
          height: 46px;
          border-radius: 10px;
          object-fit: cover;
          flex-shrink: 0;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
        }

        .cd-flow-sec-heading {
          font-size: 19px;
          font-weight: 800;
          letter-spacing: -0.015em;
          margin-bottom: 14px;
        }
        .cd-flow-artist-grid {
          display: grid;
          grid-template-columns: repeat(6, minmax(0, 1fr));
          gap: 16px;
        }
        @media (max-width: 1100px) {
          .cd-flow-artist-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        }
        @media (max-width: 640px) {
          .cd-flow-artist-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        .cd-flow-artist-card {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          text-align: left;
          padding: 10px;
          border-radius: 16px;
          border: 1px solid transparent;
          background: var(--cd-card, rgba(255, 255, 255, 0.035));
          color: inherit;
          font-family: inherit;
          cursor: pointer;
          transition: background-color 150ms ease, border-color 150ms ease, transform 150ms ease;
        }
        .cd-flow-artist-card:hover {
          background: rgba(255, 255, 255, 0.075);
          border-color: rgba(162, 56, 255, 0.32);
          transform: translateY(-2px);
        }
        .cd-flow-artist-art {
          position: relative;
          width: 100%;
          aspect-ratio: 1 / 1;
          border-radius: 12px;
          overflow: hidden;
          background: rgba(162, 56, 255, 0.14);
          margin-bottom: 10px;
        }
        .cd-flow-artist-art img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
          transition: transform 220ms ease;
        }
        .cd-flow-artist-card:hover .cd-flow-artist-art img {
          transform: scale(1.05);
        }
        .cd-flow-artist-ph {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 36px;
          font-weight: 800;
          color: rgba(255, 255, 255, 0.7);
          background: linear-gradient(135deg, rgba(162, 56, 255, 0.35), rgba(89, 82, 250, 0.35));
        }
        .cd-flow-artist-play {
          position: absolute;
          right: 8px;
          bottom: 8px;
          width: 34px;
          height: 34px;
          border-radius: 50%;
          background: #a238ff;
          color: #ffffff;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 13px;
          box-shadow: 0 6px 16px rgba(0, 0, 0, 0.45);
          opacity: 0;
          transform: translateY(4px);
          transition: opacity 150ms ease, transform 150ms ease;
        }
        .cd-flow-artist-card:hover .cd-flow-artist-play {
          opacity: 1;
          transform: translateY(0);
        }
        .cd-flow-artist-name {
          width: 100%;
          font-size: 14px;
          font-weight: 700;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-flow-artist-sub {
          font-size: 12px;
          margin-top: 2px;
        }
        .cd-flow-skel {
          pointer-events: none;
          opacity: 0.55;
        }
        .cd-flow-skel-line {
          width: 78%;
          height: 12px;
          border-radius: 6px;
          background: rgba(255, 255, 255, 0.08);
          margin-top: 4px;
        }
        .cd-flow-skel-line.short {
          width: 52%;
          height: 10px;
          margin-top: 6px;
        }

        .cd-flow-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }
        @media (max-width: 820px) {
          .cd-flow-grid { grid-template-columns: 1fr; }
        }
        .cd-flow-card {
          background: var(--cd-card, rgba(255, 255, 255, 0.04));
          border: 1px solid var(--cd-line, rgba(255, 255, 255, 0.08));
          border-radius: 16px;
          padding: 16px 18px;
        }
        .cd-flow-card-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 10px;
          font-size: 14px;
          font-weight: 700;
          margin-bottom: 10px;
        }
        .cd-flow-card-actions {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;
        }
        .cd-flow-badge {
          font-size: 11px;
          font-weight: 600;
          padding: 3px 9px;
          border-radius: 999px;
          background: rgba(162, 56, 255, 0.18);
          color: #c88cff;
        }
        .cd-flow-muted {
          color: var(--cd-muted, rgba(255, 255, 255, 0.6));
          font-size: 13px;
        }
        .cd-flow-now-row {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-bottom: 12px;
        }
        .cd-flow-cover {
          width: 54px;
          height: 54px;
          border-radius: 10px;
          object-fit: cover;
          background: rgba(255, 255, 255, 0.08);
          flex-shrink: 0;
        }
        .cd-flow-now-meta { min-width: 0; }
        .cd-flow-now-title {
          font-size: 15px;
          font-weight: 700;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-flow-now-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .cd-flow-act-btn {
          height: 30px;
          padding: 0 11px;
          border-radius: 8px;
          border: 1px solid var(--cd-line, rgba(255,255,255,0.1));
          background: var(--cd-surface-2, rgba(255,255,255,0.06));
          color: var(--cd-text, #f3f3f5);
          font-family: inherit;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 140ms ease, border-color 140ms ease;
        }
        .cd-flow-act-btn:hover { background: rgba(162, 56, 255, 0.18); border-color: rgba(162, 56, 255, 0.4); }
        .cd-flow-act-btn:disabled { opacity: 0.55; cursor: default; pointer-events: none; }
        .cd-flow-act-btn.danger:hover { background: rgba(239, 68, 68, 0.2); border-color: rgba(239, 68, 68, 0.45); color: #fca5a5; }

        .cd-flow-mini-toggles {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .cd-flow-mini-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 13px;
          cursor: pointer;
        }
        .cd-flow-mini-row input { accent-color: #a238ff; width: 16px; height: 16px; cursor: pointer; }

        .cd-flow-queue-list {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        #cd-flow-queue-list { max-height: 65vh; overflow-y: auto; }
        #cd-flow-queue-list > .cd-flow-q-row { flex-shrink: 0; }
        .cd-flow-q-row {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 6px 8px;
          border-radius: 10px;
          transition: background-color 120ms ease;
        }
        .cd-flow-q-row:hover { background: rgba(255, 255, 255, 0.05); }
        .cd-flow-q-row.active { background: rgba(162, 56, 255, 0.16); }
        .cd-flow-q-num {
          width: 22px;
          text-align: right;
          font-size: 12px;
          color: var(--cd-muted, rgba(255,255,255,0.5));
          font-variant-numeric: tabular-nums;
        }
        .cd-flow-q-img {
          width: 36px;
          height: 36px;
          border-radius: 6px;
          object-fit: cover;
          background: rgba(255, 255, 255, 0.08);
          flex-shrink: 0;
        }
        .cd-flow-q-meta { flex: 1; min-width: 0; }
        .cd-flow-q-title {
          font-size: 13.5px;
          font-weight: 600;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        /* Customize Modal (inspired by Yandex Music Customize My Vibe, refined in DeezerPulse style) */
        .cd-flow-modal-backdrop {
          position: fixed;
          inset: 0;
          z-index: 99998;
          background: rgba(6, 6, 10, 0.68);
          backdrop-filter: blur(8px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 18px;
        }
        .cd-flow-modal {
          width: min(460px, 100%);
          max-height: 86vh;
          overflow-y: auto;
          background: #141418;
          color: #f4f4f6;
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 22px;
          padding: 20px 22px 22px;
          box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
          scrollbar-width: thin;
        }
        .cd-flow-modal-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 18px;
        }
        .cd-flow-modal-title {
          font-size: 20px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }
        .cd-flow-modal-btns { display: flex; gap: 8px; }
        .cd-flow-round-btn {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.12);
          background: rgba(255, 255, 255, 0.06);
          color: #f4f4f6;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          font-size: 16px;
          transition: background-color 140ms ease;
        }
        .cd-flow-round-btn:hover { background: rgba(255, 255, 255, 0.14); }
        .cd-flow-sec-label {
          font-size: 13px;
          font-weight: 600;
          color: rgba(255, 255, 255, 0.56);
          margin: 16px 0 10px;
        }
        .cd-flow-chip-row {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .cd-flow-chip {
          height: 38px;
          padding: 0 16px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.08);
          background: #232329;
          color: #f4f4f6;
          font-family: inherit;
          font-size: 13.5px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
        }
        .cd-flow-chip:hover { background: #2d2d35; }
        .cd-flow-chip.active {
          background: #a238ff;
          border-color: #b763ff;
          color: #ffffff;
        }
        .cd-flow-char-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
        }
        .cd-flow-char-card {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 10px;
          padding: 16px 8px;
          border-radius: 16px;
          border: 1px solid rgba(255, 255, 255, 0.08);
          background: #232329;
          color: #f4f4f6;
          font-family: inherit;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
        }
        .cd-flow-char-card:hover { background: #2d2d35; transform: translateY(-1px); }
        .cd-flow-char-card.active {
          background: rgba(162, 56, 255, 0.22);
          border-color: #a238ff;
        }
        .cd-flow-mood-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 10px;
        }
        .cd-flow-mood-grid-3 {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .cd-flow-quick {
          display: grid;
          gap: 16px;
          margin-bottom: 20px;
          font-size: 14px;
          font-weight: 600;
        }
        .cd-flow-quick label {
          display: grid;
          grid-template-columns: 1fr auto;
          align-items: center;
          gap: 8px;
          cursor: pointer;
        }
        .cd-flow-quick input {
          margin: 0;
          accent-color: #a238ff;
          cursor: pointer;
        }
        .cd-flow-quick output {
          color: #c39bff;
          font-weight: 700;
          text-align: right;
          font-variant-numeric: tabular-nums;
        }
        body.cd-light-theme .cd-flow-quick output { color: #6922a8; }
        .cd-flow-quick input[type="range"] {
          --fill: calc(15px + (100% - 30px) * var(--progress, 0));
          --spacing: calc((100% - 30px) / 10);
          --rail: #48484f;
          --dot: #ffffff70;
          grid-column: 1 / -1;
          appearance: none;
          width: 100%;
          min-width: 0;
          height: 32px;
          background: transparent;
          border-radius: 999px;
        }
        body.cd-light-theme .cd-flow-quick input[type="range"] {
          --rail: #e2e2e8;
          --dot: #24203348;
        }
        .cd-flow-diversity input[type="range"] { --spacing: calc((100% - 30px) / 2); }
        .cd-flow-quick input[type="range"]::-webkit-slider-runnable-track {
          height: 26px;
          border-radius: 999px;
          background:
            radial-gradient(circle, var(--dot) 1.7px, transparent 2.4px) center / var(--spacing) 100% repeat-x,
            linear-gradient(to right, #a238ff, #9253ff var(--fill), var(--rail) var(--fill));
        }
        .cd-flow-quick input[type="range"]::-webkit-slider-thumb {
          appearance: none;
          width: 30px;
          height: 30px;
          margin-top: -2px;
          border-radius: 50%;
          background: white;
          box-shadow: 0 1px 5px #0004, 0 0 0 1px #0001;
        }
        .cd-flow-quick input[type="range"]:focus-visible { outline: 2px solid #a238ff; outline-offset: 3px; }
        .cd-flow-quick input[type="checkbox"] {
          appearance: none;
          width: 34px;
          height: 20px;
          border-radius: 12px;
          background: #797983;
        }
        .cd-flow-quick input[type="checkbox"]::before {
          content: "";
          display: block;
          width: 14px;
          height: 14px;
          margin: 3px;
          border-radius: 50%;
          background: white;
        }
        .cd-flow-quick input:checked { background: #a238ff; }
        .cd-flow-quick input:checked::before { transform: translateX(14px); }
        .cd-flow-pal-inline {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-top: 12px;
          padding: 8px 12px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(255, 255, 255, 0.07);
        }
        .cd-flow-pal-lbl {
          font-size: 12.5px;
          font-weight: 600;
          color: rgba(255, 255, 255, 0.72);
        }
        .cd-flow-pal-seg {
          display: inline-flex;
          padding: 2px;
          border-radius: 999px;
          background: rgba(0, 0, 0, 0.35);
          border: 1px solid rgba(255, 255, 255, 0.08);
        }
        .cd-flow-pal-opt {
          height: 26px;
          padding: 0 11px;
          border: none;
          border-radius: 999px;
          background: transparent;
          color: rgba(255, 255, 255, 0.68);
          font-family: inherit;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 140ms ease, color 140ms ease;
        }
        .cd-flow-pal-opt.active {
          background: #a238ff;
          color: #ffffff;
        }
        .cd-flow-chip-add {
          width: 34px;
          padding: 0;
          justify-content: center;
          font-size: 18px;
          font-weight: 500;
          border-style: dashed;
          border-color: rgba(255, 255, 255, 0.24);
        }
        .cd-flow-chip-rm {
          margin-left: 6px;
          opacity: 0.65;
          font-size: 14px;
          line-height: 1;
          padding: 0 2px;
          border-radius: 50%;
        }
        .cd-flow-chip-rm:hover {
          opacity: 1;
          background: rgba(255, 255, 255, 0.16);
        }
        .cd-flow-genre-picker {
          margin-top: 10px;
          padding: 10px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(255, 255, 255, 0.1);
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .cd-flow-genre-search {
          width: 100%;
          box-sizing: border-box;
          height: 34px;
          padding: 0 12px;
          border-radius: 9px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(0, 0, 0, 0.32);
          color: #ffffff;
          font-family: inherit;
          font-size: 13px;
          outline: none;
        }
        .cd-flow-genre-search:focus {
          border-color: #a238ff;
        }
        .cd-flow-genre-results {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          max-height: 150px;
          overflow-y: auto;
        }
        .cd-flow-mood-btn {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 8px 4px;
          border: none;
          background: transparent;
          color: #f4f4f6;
          font-family: inherit;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
        }
        .cd-flow-mood-orb {
          width: 54px;
          height: 54px;
          border-radius: 50%;
          transition: transform 150ms ease, box-shadow 150ms ease;
        }
        .cd-flow-mood-btn:hover .cd-flow-mood-orb { transform: scale(1.07); }
        .cd-flow-mood-btn.active .cd-flow-mood-orb {
          transform: scale(1.1);
          box-shadow: 0 0 0 3px #141418, 0 0 0 5px #ffffff;
        }
        .cd-flow-modal-foot {
          margin-top: 20px;
          padding-top: 14px;
          border-top: 1px solid rgba(255, 255, 255, 0.08);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }
        .cd-flow-apply-btn {
          height: 38px;
          padding: 0 20px;
          border-radius: 999px;
          border: none;
          background: #a238ff;
          color: #ffffff;
          font-family: inherit;
          font-size: 13.5px;
          font-weight: 700;
          cursor: pointer;
        }
        .cd-flow-apply-btn:hover { background: #b152ff; }

        /* Light theme overrides */
        body.cd-light-theme .cd-flow-nav-link:hover {
          background: rgba(16, 16, 24, 0.06);
        }
        body.cd-light-theme .cd-flow-nav-item.cd-flow-nav-active .cd-flow-nav-link {
          background: rgba(162, 56, 255, 0.12);
          color: #16161a;
        }
        body.cd-light-theme .cd-flow-nav-item.cd-flow-nav-active .cd-flow-nav-icon {
          color: #9333ea;
        }
        body.cd-light-theme.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item):hover {
          background: rgba(16, 16, 24, 0.06) !important;
        }
        body.cd-light-theme.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) svg,
        body.cd-light-theme.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) svg path {
          color: rgba(22, 22, 26, 0.78) !important;
          fill: currentColor !important;
        }
        body.cd-light-theme .cd-flow-page {
          --cd-text: #16161a;
          --cd-muted: #5a5a68;
          --cd-card: #f5f5f8;
          --cd-surface-2: #ececf2;
          --cd-line: rgba(16, 16, 24, 0.12);
          color: #16161a;
        }
        body.cd-light-theme .cd-flow-seg {
          background: rgba(255, 255, 255, 0.88);
          border-color: rgba(16, 16, 24, 0.14);
          box-shadow: 0 2px 10px rgba(16, 16, 24, 0.08);
        }
        body.cd-light-theme .cd-flow-seg-btn { color: rgba(22, 22, 26, 0.72); }
        body.cd-light-theme .cd-flow-seg-btn:hover { color: #16161a; }
        body.cd-light-theme .cd-flow-seg-btn.active { color: #ffffff; }
        body.cd-light-theme .cd-flow-help-btn {
          background: rgba(255, 255, 255, 0.9);
          border-color: rgba(16, 16, 24, 0.16);
          color: #16161a;
        }
        body.cd-light-theme .cd-flow-help-tip {
          background: #ffffff;
          border-color: rgba(16, 16, 24, 0.14);
          color: #16161a;
          box-shadow: 0 14px 36px rgba(16, 16, 24, 0.16);
        }
        body.cd-light-theme .cd-flow-icon-btn {
          background: rgba(255, 255, 255, 0.88);
          border-color: rgba(16, 16, 24, 0.14);
          color: #16161a;
        }
        body.cd-light-theme .cd-flow-icon-btn:hover {
          background: #ececf2;
          border-color: rgba(162, 56, 255, 0.4);
        }
        body.cd-light-theme .cd-flow-pill {
          background: #f3f3f7;
          border-color: rgba(16, 16, 24, 0.12);
          color: #16161a;
        }
        body.cd-light-theme .cd-flow-pill:hover {
          background: rgba(162, 56, 255, 0.12);
          border-color: rgba(162, 56, 255, 0.45);
        }
        body.cd-light-theme .cd-flow-pill.active {
          background: rgba(162, 56, 255, 0.16);
          border-color: #a238ff;
          color: #5b18b8;
        }
        body.cd-light-theme .cd-flow-shortcut {
          background: #f5f5f8;
          border-color: rgba(16, 16, 24, 0.1);
          color: #16161a;
        }
        body.cd-light-theme .cd-flow-shortcut:hover {
          background: #ececf3;
          border-color: rgba(162, 56, 255, 0.35);
        }
        body.cd-light-theme .cd-flow-sc-clock {
          background: rgba(16, 16, 24, 0.08);
          color: #16161a;
        }
        body.cd-light-theme .cd-flow-artist-card { background: #f5f5f8; }
        body.cd-light-theme .cd-flow-artist-card:hover { background: #ececf3; }
        body.cd-light-theme .cd-flow-skel-line { background: rgba(16, 16, 24, 0.08); }
        body.cd-light-theme .cd-flow-badge {
          background: rgba(162, 56, 255, 0.14);
          color: #7c22d8;
        }
        body.cd-light-theme .cd-flow-q-row:hover { background: rgba(16, 16, 24, 0.05); }
        body.cd-light-theme .cd-flow-q-img,
        body.cd-light-theme .cd-flow-cover { background: rgba(16, 16, 24, 0.08); }
        body.cd-light-theme .cd-flow-act-btn.danger:hover { color: #b91c1c; }
        body.cd-light-theme .cd-flow-modal-backdrop { background: rgba(16, 16, 24, 0.36); }
        body.cd-light-theme .cd-flow-modal {
          background: #ffffff;
          color: #16161a;
          border-color: rgba(16, 16, 24, 0.12);
          box-shadow: 0 24px 60px rgba(16, 16, 24, 0.18);
        }
        body.cd-light-theme .cd-flow-round-btn {
          background: rgba(16, 16, 24, 0.06);
          border-color: rgba(16, 16, 24, 0.12);
          color: #16161a;
        }
        body.cd-light-theme .cd-flow-round-btn:hover { background: rgba(16, 16, 24, 0.12); }
        body.cd-light-theme .cd-flow-sec-label { color: #5a5a68; }
        body.cd-light-theme .cd-flow-chip,
        body.cd-light-theme .cd-flow-char-card {
          background: #f2f2f7;
          border-color: rgba(16, 16, 24, 0.1);
          color: #16161a;
        }
        body.cd-light-theme .cd-flow-chip:hover,
        body.cd-light-theme .cd-flow-char-card:hover { background: #e7e7f0; }
        body.cd-light-theme .cd-flow-chip.active {
          background: #a238ff;
          border-color: #a238ff;
          color: #ffffff;
        }
        body.cd-light-theme .cd-flow-char-card.active {
          background: rgba(162, 56, 255, 0.14);
          border-color: #a238ff;
          color: #5b18b8;
        }
        body.cd-light-theme .cd-flow-mood-btn { color: #16161a; }
        body.cd-light-theme .cd-flow-mood-btn.active .cd-flow-mood-orb {
          box-shadow: 0 0 0 3px #ffffff, 0 0 0 5px #a238ff;
        }
        body.cd-light-theme .cd-flow-pal-inline,
        body.cd-light-theme .cd-flow-genre-picker {
          background: #f5f5f8;
          border-color: rgba(16, 16, 24, 0.1);
        }
        body.cd-light-theme .cd-flow-pal-lbl { color: #454552; }
        body.cd-light-theme .cd-flow-pal-seg {
          background: #e6e6ee;
          border-color: rgba(16, 16, 24, 0.1);
        }
        body.cd-light-theme .cd-flow-pal-opt { color: #454552; }
        body.cd-light-theme .cd-flow-pal-opt.active { color: #ffffff; }
        body.cd-light-theme .cd-flow-chip-add { border-color: rgba(16, 16, 24, 0.24); }
        body.cd-light-theme .cd-flow-genre-search {
          background: #ffffff;
          border-color: rgba(16, 16, 24, 0.16);
          color: #16161a;
        }
        body.cd-light-theme .cd-flow-modal-foot { border-top-color: rgba(16, 16, 24, 0.1); }
        `
      );
    }
  });
