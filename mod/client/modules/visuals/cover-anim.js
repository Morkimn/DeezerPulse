  /* ---------- Cover2Anim-inspired Palette, Silk WebGL & Orbs Visualizer ---------- */
  (function () {
    const mod = window.CleanDeezer?.modules?.get("visuals");
    if (!mod) return;

    const VERT_SRC = `
      attribute vec2 a_pos;
      varying vec2 v_uv;
      void main() {
        v_uv = a_pos * 0.5 + 0.5;
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;

    // Domain-warped flowing silk shader inspired by Cover2Anim
    const FRAG_SRC = `
      precision mediump float;
      varying vec2 v_uv;
      uniform float u_time;
      uniform vec2 u_res;
      uniform vec3 u_c1;
      uniform vec3 u_c2;
      uniform float u_scale;
      uniform float u_sat;
      uniform float u_bright;
      uniform float u_shadow;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.02;
          a *= 0.5;
        }
        return v;
      }
      void main() {
        vec2 aspect = vec2(u_res.x / max(1.0, u_res.y), 1.0);
        vec2 p = (v_uv - 0.5) * aspect * (1.8 * u_scale);
        float t = u_time * 0.22;
        vec2 q = vec2(fbm(p + vec2(t, t * 0.6)), fbm(p + vec2(-t * 0.7, t * 0.9) + 3.2));
        float f = fbm(p + 2.4 * q + vec2(t * 0.4, -t * 0.3));
        float fold = sin((p.x + p.y + f * 3.8) * 2.2) * 0.5 + 0.5;
        float sheen = pow(clamp(fold * f * 1.45, 0.0, 1.0), 2.4) * 0.32;
        float mixAmt = smoothstep(0.18, 0.82, f * 0.75 + fold * 0.25);
        vec3 col = mix(u_c1, u_c2, mixAmt);
        col = max(col, vec3(u_shadow));
        col = col * (0.72 + 0.48 * fold) + vec3(sheen);
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(lum), col, u_sat) * u_bright;
        // Soft vignette for lyrics legibility
        float vig = 1.0 - 0.38 * length((v_uv - 0.5) * vec2(1.15, 1.15));
        gl_FragColor = vec4(clamp(col * vig, 0.0, 1.0), 1.0);
      }
    `;

    function rgbToSat(r, g, b) {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      return mx > 0 ? (mx - mn) / mx : 0;
    }

    function extractTwoColorPalette(img, shadowLift = 0.12) {
      const canvas = document.createElement("canvas");
      canvas.width = 48;
      canvas.height = 48;
      const ctx = canvas.getContext("2d");
      if (!ctx) return [[0.45, 0.2, 0.78], [0.16, 0.12, 0.34]];
      ctx.drawImage(img, 0, 0, 48, 48);
      const data = ctx.getImageData(0, 0, 48, 48).data;
      const buckets = new Map();

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const qr = r >> 4, qg = g >> 4, qb = b >> 4;
        const key = (qr << 8) | (qg << 4) | qb;
        let bkt = buckets.get(key);
        if (!bkt) {
          bkt = { r: 0, g: 0, b: 0, n: 0 };
          buckets.set(key, bkt);
        }
        bkt.r += r;
        bkt.g += g;
        bkt.b += b;
        bkt.n++;
      }

      const scored = [];
      for (const bkt of buckets.values()) {
        const r = bkt.r / bkt.n / 255;
        const g = bkt.g / bkt.n / 255;
        const b = bkt.b / bkt.n / 255;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const sat = rgbToSat(r, g, b);
        const satBonus = lum > 0.12 ? 1 + sat * 2.2 : 1;
        scored.push({ rgb: [r, g, b], score: Math.sqrt(bkt.n) * satBonus * (0.45 + lum * 0.55) });
      }
      scored.sort((a, b) => b.score - a.score);
      if (!scored.length) return [[0.45, 0.2, 0.78], [0.16, 0.12, 0.34]];

      const c1 = scored[0].rgb;
      let c2 = null;
      for (let i = 1; i < scored.length; i++) {
        const c = scored[i].rgb;
        const dist = Math.hypot(c[0] - c1[0], c[1] - c1[1], c[2] - c1[2]);
        if (dist > 0.28) { c2 = c; break; }
      }
      if (!c2) {
        c2 = [
          Math.max(shadowLift, Math.min(0.95, c1[0] * 0.55 + 0.14)),
          Math.max(shadowLift, Math.min(0.95, c1[1] * 0.55 + 0.1)),
          Math.max(shadowLift, Math.min(0.95, c1[2] * 0.55 + 0.2))
        ];
      }
      const lift = (c) => [Math.max(shadowLift, c[0]), Math.max(shadowLift, c[1]), Math.max(shadowLift, c[2])];
      return [lift(c1), lift(c2)];
    }

    Object.assign(mod, {
      _bgRaf: 0,
      _bgGl: null,
      _bgProg: null,
      _bgUniforms: null,
      _bgCanvas: null,
      _bgCurC1: [0.35, 0.16, 0.62],
      _bgCurC2: [0.12, 0.1, 0.24],
      _bgTgtC1: [0.35, 0.16, 0.62],
      _bgTgtC2: [0.12, 0.1, 0.24],
      _bgTime: 0,
      _bgLastFrame: 0,

      _extractBgPalette(img) {
        const lift = Number(this._CD?.getSetting("visuals:bgShadowLift", 0.12)) || 0.12;
        const [c1, c2] = extractTwoColorPalette(img, lift);
        this._bgTgtC1 = c1;
        this._bgTgtC2 = c2;
      },

      getCoverPalette() {
        return [this._bgTgtC1.slice(), this._bgTgtC2.slice()];
      },

      ensureCoverPalette(song) {
        if (!song?.cover || song.cover === this._lastCover) return;
        this._lastCover = song.cover;
        this._sampleAccent?.(this._CD?.dz?.coverUrl?.(song.cover, 96));
      },

      _stopCoverAnim() {
        if (this._bgRaf && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(this._bgRaf);
        }
        this._bgRaf = 0;
        const canvas = document.getElementById("cd-lyr-canvas");
        const bg = document.getElementById("cd-lyr-bg");
        if (canvas) canvas.classList.remove("active");
        if (bg) bg.style.opacity = "";
      },

      _initSilkGl(canvas) {
        if (this._bgGl && this._bgCanvas === canvas) return this._bgGl;
        this._bgCanvas = canvas;
        this._bgGl = null;
        this._bgProg = null;
        try {
          const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: false });
          if (!gl) return null;
          const compile = (type, src) => {
            const sh = gl.createShader(type);
            gl.shaderSource(sh, src);
            gl.compileShader(sh);
            if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null;
            return sh;
          };
          const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
          const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
          if (!vs || !fs) return null;
          const prog = gl.createProgram();
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
          const buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
          const loc = gl.getAttribLocation(prog, "a_pos");
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
          this._bgGl = gl;
          this._bgProg = prog;
          this._bgUniforms = {
            time: gl.getUniformLocation(prog, "u_time"),
            res: gl.getUniformLocation(prog, "u_res"),
            c1: gl.getUniformLocation(prog, "u_c1"),
            c2: gl.getUniformLocation(prog, "u_c2"),
            scale: gl.getUniformLocation(prog, "u_scale"),
            sat: gl.getUniformLocation(prog, "u_sat"),
            bright: gl.getUniformLocation(prog, "u_bright"),
            shadow: gl.getUniformLocation(prog, "u_shadow")
          };
          return gl;
        } catch {
          return null;
        }
      },

      _drawOrbs2d(canvas, t, c1, c2, scale, sat, bright, shadow) {
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const w = canvas.width, h = canvas.height;
        const toCss = (c, a) => {
          const lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
          const ch = (v) => Math.max(0, Math.min(255, Math.round((lum + (v - lum) * sat) * bright * 255)));
          return `rgba(${ch(c[0])}, ${ch(c[1])}, ${ch(c[2])}, ${a})`;
        };
        const baseLum = Math.round(Math.max(8, shadow * 110));
        ctx.fillStyle = `rgb(${baseLum}, ${baseLum}, ${Math.round(baseLum * 1.15)})`;
        ctx.fillRect(0, 0, w, h);

        const mixC = [
          (c1[0] + c2[0]) * 0.5,
          (c1[1] + c2[1]) * 0.5,
          (c1[2] + c2[2]) * 0.5
        ];
        const orbs = [
          { x: 0.26 + Math.sin(t * 0.37) * 0.22, y: 0.32 + Math.cos(t * 0.29) * 0.2, r: 0.42 * scale, c: c1 },
          { x: 0.74 + Math.cos(t * 0.31) * 0.2, y: 0.66 + Math.sin(t * 0.41) * 0.2, r: 0.46 * scale, c: c2 },
          { x: 0.52 + Math.sin(t * 0.23 + 1.8) * 0.28, y: 0.28 + Math.cos(t * 0.35 + 1.1) * 0.24, r: 0.34 * scale, c: mixC },
          { x: 0.34 + Math.cos(t * 0.43 + 2.6) * 0.24, y: 0.76 + Math.sin(t * 0.27 + 0.7) * 0.16, r: 0.32 * scale, c: c2 },
          { x: 0.78 + Math.sin(t * 0.29 + 3.9) * 0.16, y: 0.24 + Math.cos(t * 0.33 + 2.1) * 0.18, r: 0.3 * scale, c: c1 }
        ];
        ctx.globalCompositeOperation = "lighter";
        for (const o of orbs) {
          const cx = o.x * w, cy = o.y * h, rad = Math.max(80, o.r * Math.min(w, h));
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          g.addColorStop(0, toCss(o.c, 0.78));
          g.addColorStop(0.55, toCss(o.c, 0.28));
          g.addColorStop(1, toCss(o.c, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = "source-over";
      },

      _syncCoverAnim() {
        const CD = this._CD;
        if (!CD || !this.active) return this._stopCoverAnim();
        const mode = CD.getSetting("visuals:bgMode", "cover");
        const canvas = document.getElementById("cd-lyr-canvas");
        const bg = document.getElementById("cd-lyr-bg");
        if (mode === "cover" || !CD._lyricsOpen || document.hidden || !canvas || typeof requestAnimationFrame !== "function") {
          this._stopCoverAnim();
          return;
        }
        canvas.classList.add("active");
        if (bg) bg.style.opacity = "0";
        if (this._bgRaf) return;

        this._bgLastFrame = typeof performance !== "undefined" ? performance.now() : Date.now();
        const loop = (now) => {
          if (!this.active || !CD._lyricsOpen || document.hidden) {
            this._stopCoverAnim();
            return;
          }
          const curMode = CD.getSetting("visuals:bgMode", "cover");
          if (curMode === "cover") {
            this._stopCoverAnim();
            return;
          }
          const fpsCap = Number(CD.getSetting("visuals:bgFps", 60)) || 60;
          const minStep = 1000 / Math.max(15, Math.min(120, fpsCap));
          const dtMs = now - this._bgLastFrame;
          if (dtMs >= minStep - 1) {
            this._bgLastFrame = now;
            const dt = Math.min(0.1, Math.max(0.001, dtMs / 1000));
            const speed = Number(CD.getSetting("visuals:bgSpeed", 1)) || 1;
            const scale = Number(CD.getSetting("visuals:bgFolds", 1.2)) || 1.2;
            const sat = Number(CD.getSetting("visuals:bgSaturation", 1.15)) || 1.15;
            const bright = Number(CD.getSetting("visuals:bgBrightness", 0.95)) || 0.95;
            const shadow = Number(CD.getSetting("visuals:bgShadowLift", 0.12)) || 0.12;
            this._bgTime += dt * speed;

            // Smoothly interpolate current palette toward target cover colors
            const lerp = Math.min(1, dt * 2.2);
            for (let i = 0; i < 3; i++) {
              this._bgCurC1[i] += (this._bgTgtC1[i] - this._bgCurC1[i]) * lerp;
              this._bgCurC2[i] += (this._bgTgtC2[i] - this._bgCurC2[i]) * lerp;
            }

            const targetW = Math.max(320, Math.round((window.innerWidth || 1280) * 0.5));
            const targetH = Math.max(240, Math.round((window.innerHeight || 720) * 0.5));
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }

            if (curMode === "silk") {
              const gl = this._initSilkGl(canvas);
              if (gl && this._bgProg && this._bgUniforms) {
                gl.viewport(0, 0, canvas.width, canvas.height);
                gl.useProgram(this._bgProg);
                gl.uniform1f(this._bgUniforms.time, this._bgTime);
                gl.uniform2f(this._bgUniforms.res, canvas.width, canvas.height);
                gl.uniform3fv(this._bgUniforms.c1, this._bgCurC1);
                gl.uniform3fv(this._bgUniforms.c2, this._bgCurC2);
                gl.uniform1f(this._bgUniforms.scale, scale);
                gl.uniform1f(this._bgUniforms.sat, sat);
                gl.uniform1f(this._bgUniforms.bright, bright);
                gl.uniform1f(this._bgUniforms.shadow, shadow);
                gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
              } else {
                this._drawOrbs2d(canvas, this._bgTime, this._bgCurC1, this._bgCurC2, scale, sat, bright, shadow);
              }
            } else {
              // Note: if canvas previously had WebGL context, replace canvas cleanly for 2D orbs
              if (this._bgGl && this._bgCanvas === canvas) {
                const fresh = document.createElement("canvas");
                fresh.id = "cd-lyr-canvas";
                fresh.className = "active";
                fresh.width = targetW;
                fresh.height = targetH;
                canvas.replaceWith(fresh);
                this._bgGl = null;
                this._bgProg = null;
                this._bgCanvas = fresh;
                this._drawOrbs2d(fresh, this._bgTime, this._bgCurC1, this._bgCurC2, scale, sat, bright, shadow);
              } else {
                this._drawOrbs2d(canvas, this._bgTime, this._bgCurC1, this._bgCurC2, scale, sat, bright, shadow);
              }
            }
          }
          this._bgRaf = requestAnimationFrame(loop);
        };
        this._bgRaf = requestAnimationFrame(loop);
      }
    });
  })();
