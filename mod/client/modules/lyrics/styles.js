  Object.assign(window.CleanDeezer.modules.get("lyrics"), {
    _injectLyricsStyles(CD) {
      CD.addStyle(
        "lyrics",
        `
        [data-cd-orig-lyrics="1"],
        #page_player [data-testid="lyrics_button"],
        #page_player button[data-testid*="lyrics" i]:not(#cd-player-lyrics-btn),
        [data-testid="player_bar"] [data-testid="lyrics_button"],
        [data-testid="player_bar"] button[data-testid*="lyrics" i]:not(#cd-player-lyrics-btn) {
          display: none !important;
        }
        #cd-player-lyrics-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 32px;
          height: 32px;
          padding: 0;
          margin: 0;
          background: transparent;
          border: none;
          border-radius: 50%;
          color: inherit;
          opacity: 0.78;
          cursor: pointer;
          vertical-align: middle;
          align-self: center;
          transition: opacity 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), color 150ms cubic-bezier(0.22, 1, 0.36, 1);
          flex-shrink: 0;
        }
        #cd-player-lyrics-btn:hover {
          opacity: 1;
          background: rgba(128, 128, 128, 0.16);
        }
        #cd-player-lyrics-btn.active {
          opacity: 1;
          color: #a238ff;
        }
        #cd-player-lyrics-btn svg {
          width: 20px;
          height: 20px;
          display: block;
        }
        html.cd-lyrics-lock,
        body.cd-lyrics-lock {
          overflow: hidden !important;
          scrollbar-gutter: auto !important;
          background: #0e0e10 !important;
        }
        html.cd-lyrics-lock::-webkit-scrollbar,
        body.cd-lyrics-lock::-webkit-scrollbar {
          display: none !important;
          width: 0 !important;
          height: 0 !important;
        }
        #cd-lyrics-overlay {
          position: fixed;
          inset: -2px;
          width: calc(100% + 4px);
          height: calc(100% + 4px);
          box-sizing: border-box;
          z-index: 2147483635;
          background: #0e0e10;
          color: #f5f5f7;
          display: none;
          grid-template-columns: minmax(320px, 44%) 1fr;
          align-items: center;
          gap: 48px;
          padding: 48px 64px;
          overflow: hidden;
          font-family: inherit;
          -webkit-app-region: no-drag !important;
        }
        #cd-lyrics-overlay * {
          -webkit-app-region: no-drag !important;
        }
        #cd-lyrics-overlay.open { display: grid; }
        #cd-lyrics-overlay.open.cd-lyr-centered {
          grid-template-columns: 1fr;
          justify-items: center;
          gap: 0;
        }
        #cd-lyrics-overlay.cd-lyr-centered .cd-lyr-right {
          display: none;
        }
        .cd-lyr-bg {
          position: absolute;
          inset: -60px;
          background-size: cover;
          background-position: center;
          filter: blur(72px) brightness(0.45) saturate(1.15);
          transform: scale(1.18);
          z-index: 0;
          transition: background-image 400ms ease;
          pointer-events: none;
        }
        .cd-lyr-bg::after {
          content: "";
          position: absolute;
          inset: 0;
          background: radial-gradient(circle at 30% 50%, rgba(0, 0, 0, 0.12), rgba(0, 0, 0, 0.52));
        }
        .cd-lyr-actions {
          position: fixed;
          top: 24px;
          right: 28px;
          z-index: 5;
          display: flex;
          align-items: center;
          padding: 4px;
          margin: -4px;
        }
        .cd-lyr-icon-btn {
          position: relative;
          z-index: 2;
          width: 36px;
          height: 36px;
          padding: 0;
          line-height: 0;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.1);
          color: #ffffff;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          flex-shrink: 0;
          backdrop-filter: blur(12px);
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-lyr-icon-btn svg { pointer-events: none; }
        .cd-lyr-icon-btn:hover { background: rgba(255, 255, 255, 0.22); }
        .cd-lyr-icon-btn:active { transform: scale(0.94); }
        #cd-lyr-native { display: none; }
        #cd-lyr-native.show { display: inline-flex; }
        .cd-lyr-actions #cd-lyr-float ~ .cd-lyr-icon-btn { margin-left: 10px; }
        .cd-lyr-offset-group {
          display: none;
          align-items: center;
          gap: 2px;
          height: 36px;
          max-width: 0;
          padding: 0;
          margin-right: 0;
          border-radius: 18px;
          border: 1px solid transparent;
          background: rgba(255, 255, 255, 0.1);
          backdrop-filter: blur(12px);
          color: #ffffff;
          font-size: 12px;
          font-variant-numeric: tabular-nums;
          opacity: 0;
          overflow: hidden;
          white-space: nowrap;
          pointer-events: none;
          transform: translateX(18px) scale(0.92);
          transform-origin: right center;
          transition:
            max-width 300ms cubic-bezier(0.22, 1, 0.36, 1),
            padding 300ms cubic-bezier(0.22, 1, 0.36, 1),
            margin-right 300ms cubic-bezier(0.22, 1, 0.36, 1),
            opacity 240ms cubic-bezier(0.22, 1, 0.36, 1),
            transform 300ms cubic-bezier(0.22, 1, 0.36, 1),
            border-color 240ms ease;
        }
        .cd-lyr-offset-group.show { display: inline-flex; }
        .cd-lyr-actions:hover .cd-lyr-offset-group.show,
        .cd-lyr-actions:focus-within .cd-lyr-offset-group.show {
          max-width: 140px;
          padding: 0 6px;
          margin-right: 10px;
          border-color: rgba(255, 255, 255, 0.14);
          opacity: 1;
          pointer-events: auto;
          transform: translateX(0) scale(1);
        }
        .cd-lyr-offset-btn {
          width: 24px;
          height: 24px;
          padding: 0;
          border: none;
          border-radius: 50%;
          background: transparent;
          color: #ffffff;
          font-size: 15px;
          line-height: 1;
          cursor: pointer;
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: background-color 140ms ease, transform 120ms ease;
        }
        .cd-lyr-offset-btn:hover { background: rgba(255, 255, 255, 0.2); }
        .cd-lyr-offset-btn:active { transform: scale(0.9); }
        .cd-lyr-offset-val {
          min-width: 46px;
          text-align: center;
          cursor: pointer;
          opacity: 0.92;
          user-select: none;
          flex-shrink: 0;
        }

        .cd-lyr-left {
          position: relative;
          z-index: 2;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 18px;
          width: 100%;
        }
        .cd-lyr-cover-box {
          position: relative;
          width: clamp(300px, min(33vw, 52vh), 500px);
          aspect-ratio: 1;
          border-radius: 14px;
          overflow: hidden;
          box-shadow: 0 28px 72px rgba(0, 0, 0, 0.55);
          background: #1b1b1e;
        }
        .cd-lyr-cover {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .cd-lyr-controls {
          position: absolute;
          inset: 0;
          background: rgba(0, 0, 0, 0.46);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 20px;
          opacity: 0;
          pointer-events: none;
          transition: opacity 180ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-lyr-cover-box:hover .cd-lyr-controls {
          opacity: 1;
          pointer-events: auto;
        }
        .cd-lyr-ctrl-btn {
          width: 44px;
          height: 44px;
          padding: 0;
          line-height: 0;
          border-radius: 50%;
          border: none;
          background: rgba(255, 255, 255, 0.14);
          color: #ffffff;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-lyr-ctrl-btn.primary {
          width: 56px;
          height: 56px;
          background: #ffffff;
          color: #141415;
        }
        .cd-lyr-ctrl-btn:hover { background: rgba(255, 255, 255, 0.26); }
        .cd-lyr-ctrl-btn.primary:hover { background: #f0f0f2; }
        .cd-lyr-ctrl-btn:active { transform: scale(0.95); }
        .cd-lyr-cover-lyr-btn {
          position: absolute;
          right: 14px;
          bottom: 14px;
          z-index: 3;
          width: 36px;
          height: 36px;
          padding: 0;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.18);
          background: rgba(18, 18, 22, 0.62);
          backdrop-filter: blur(10px);
          color: rgba(255, 255, 255, 0.85);
          display: none;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          opacity: 0;
          pointer-events: none;
          transition: opacity 180ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease, color 150ms ease, transform 120ms ease;
        }
        .cd-lyr-cover-lyr-btn.show { display: inline-flex; }
        .cd-lyr-cover-box:hover .cd-lyr-cover-lyr-btn.show,
        #cd-lyrics-overlay.cd-lyr-centered .cd-lyr-cover-lyr-btn.show {
          opacity: 1;
          pointer-events: auto;
        }
        .cd-lyr-cover-lyr-btn.active {
          color: #ffffff;
          background: rgba(162, 56, 255, 0.72);
          border-color: rgba(162, 56, 255, 0.9);
        }
        .cd-lyr-cover-lyr-btn:hover { transform: scale(1.06); }
        .cd-lyr-cover-lyr-btn:active { transform: scale(0.94); }
        .cd-lyr-source-footer {
          margin-top: 28px;
          padding-top: 14px;
          border-top: 1px solid rgba(255, 255, 255, 0.08);
          font-size: 13px;
          font-weight: 400;
          color: rgba(255, 255, 255, 0.48);
          user-select: text;
        }

        .cd-lyr-info {
          width: clamp(300px, min(33vw, 52vh), 500px);
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
        }
        .cd-lyr-track {
          font-size: clamp(16px, 1.2vw, 20px);
          font-weight: 600;
          line-height: 1.3;
          color: #ffffff;
          max-width: 100%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-lyr-artist {
          font-size: clamp(14px, 1vw, 17px);
          font-weight: 400;
          color: rgba(255, 255, 255, 0.68);
          max-width: 100%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-lyr-meta {
          font-size: 11px;
          color: rgba(255, 255, 255, 0.42);
          margin-top: 2px;
        }
        .cd-lyr-progress {
          width: clamp(300px, min(33vw, 52vh), 500px);
          height: 14px;
          display: flex;
          align-items: center;
          cursor: pointer;
        }
        .cd-lyr-progress-track {
          width: 100%;
          height: 3px;
          border-radius: 2px;
          background: rgba(255, 255, 255, 0.2);
          overflow: hidden;
          transition: height 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-lyr-progress:hover .cd-lyr-progress-track { height: 5px; }
        .cd-lyr-progress-fill {
          height: 100%;
          width: 0%;
          background: #ffffff;
          border-radius: 2px;
          transition: width 220ms linear;
        }

        .cd-lyr-right {
          position: relative;
          z-index: 2;
          height: 78vh;
          overflow-y: auto;
          scroll-behavior: auto !important;
          scrollbar-width: none;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 26px;
          padding: 34vh 24px;
          -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 18%, #000 78%, transparent 100%);
          mask-image: linear-gradient(to bottom, transparent 0%, #000 18%, #000 78%, transparent 100%);
        }
        .cd-lyr-right::-webkit-scrollbar { display: none; }
        #cd-lyr-canvas {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          z-index: 0;
          pointer-events: none;
          display: none;
        }
        #cd-lyr-canvas.active { display: block; }
        .cd-lyr-line {
          max-width: 660px;
          text-align: center;
          font-size: var(--cd-lyr-size, clamp(22px, 2.4vw, 34px));
          line-height: 1.34;
          font-weight: 700;
          color: #ffffff;
          opacity: 0.22;
          filter: blur(1.4px);
          transform: scale(0.95);
          transform-origin: center center;
          will-change: transform, opacity, filter;
          cursor: pointer;
          transition:
            opacity 650ms cubic-bezier(0.25, 0.8, 0.25, 1),
            filter 650ms cubic-bezier(0.25, 0.8, 0.25, 1),
            transform 650ms cubic-bezier(0.25, 0.8, 0.25, 1),
            text-shadow 650ms cubic-bezier(0.25, 0.8, 0.25, 1);
        }
        .cd-lyr-line.near {
          opacity: 0.48;
          filter: blur(0.45px);
          transform: scale(0.985);
        }
        .cd-lyr-line:hover {
          opacity: 0.88;
          filter: blur(0px);
          transform: scale(1);
        }
        .cd-lyr-line.active {
          opacity: 1;
          filter: blur(0px);
          transform: scale(1.045);
          text-shadow: 0 4px 26px rgba(255, 255, 255, 0.22);
        }
        .cd-lyr-line.syllable {
          text-shadow: none;
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          align-items: baseline;
          row-gap: 4px;
        }
        .cd-lyr-line.syllable.duet {
          opacity: 0.24;
          font-style: italic;
        }
        .cd-lyr-line.syllable.active {
          transform: scale(1.035);
          opacity: 1;
          filter: none;
        }
        .cd-lyr-word {
          display: inline-flex;
          align-items: baseline;
          white-space: nowrap;
        }
        .cd-lyr-word.sp {
          margin-right: 0.28em;
        }
        .cd-lyr-syl {
          display: inline-block;
          background: linear-gradient(
            90deg,
            #ffffff 0%,
            #ffffff calc(var(--p, 0%) - 16%),
            rgba(255, 255, 255, 0.32) var(--p, 0%),
            rgba(255, 255, 255, 0.32) 100%
          );
          -webkit-background-clip: text;
          background-clip: text;
          -webkit-text-fill-color: transparent;
          transform: translate3d(0, var(--y, 0px), 0) scale(var(--s, 1));
          filter: drop-shadow(0 0 var(--g, 0px) rgba(255, 255, 255, var(--ga, 0)));
          will-change: transform;
        }
        .cd-lyr-line.syllable:not(.active) .cd-lyr-syl {
          -webkit-text-fill-color: #ffffff;
          background: none;
          transform: none;
          filter: none;
        }
        .cd-lyr-line.plain {
          opacity: 0.88;
          filter: none;
          cursor: default;
          font-weight: 500;
          font-size: clamp(18px, 1.8vw, 24px);
        }
        @media (max-width: 860px) {
          #cd-lyrics-overlay { grid-template-columns: 1fr; padding: 32px 24px; gap: 24px; }
          .cd-lyr-cover-box, .cd-lyr-info, .cd-lyr-progress { width: min(260px, 64vw); }
          .cd-lyr-right { height: 42vh; padding: 14vh 12px; }
        }
        `
      );
    }
  });
