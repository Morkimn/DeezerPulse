  /* ---------- Flow Audio-Reactive WebGL Orb Visualizer (with 2D Fallback) ---------- */
  (function () {
    const mod = window.CleanDeezer?.modules?.get("flow");
    if (!mod) return;

    const VERT_SRC = `
      attribute vec2 a_pos;
      varying vec2 v_uv;
      void main() {
        v_uv = a_pos * 0.5 + 0.5;
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;

    // Organic audio-reactive liquid metaball/orb shader
    const FRAG_SRC = `
      precision highp float;
      varying vec2 v_uv;
      uniform float u_time;
      uniform vec2 u_res;
      uniform vec3 u_c1;
      uniform vec3 u_c2;
      uniform vec3 u_c3;
      uniform float u_bass;
      uniform float u_mid;
      uniform float u_high;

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
          p = rot * p * 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 aspect = vec2(u_res.x / max(1.0, u_res.y), 1.0);
        vec2 p = (v_uv - 0.5) * aspect;
        float t = u_time;

        // Domain-warped polar distortion for organic liquid edges
        float n1 = fbm(p * 2.6 + vec2(t * 0.65, -t * 0.45));
        float n2 = fbm(p * 3.4 - vec2(t * 0.5, t * 0.72) + n1 * 1.4);
        vec2 warp = p + (vec2(n1, n2) - 0.5) * (0.26 + u_bass * 0.22);

        // Core liquid blob + orbiting satellite lobes
        float r0 = length(warp);
        float r1 = length(warp - vec2(cos(t * 0.9) * 0.14, sin(t * 1.1) * 0.12));
        float r2 = length(warp - vec2(sin(t * 0.7 + 2.1) * 0.16, cos(t * 0.85 + 1.3) * 0.14));
        float r3 = length(warp - vec2(cos(t * 0.6 + 4.2) * 0.15, sin(t * 0.75 + 3.5) * 0.13));

        float rad = 0.30 + u_bass * 0.10;
        float field =
          exp(-r0 * r0 / (rad * rad * 0.95)) * 1.15 +
          exp(-r1 * r1 / (rad * rad * 0.58)) * 0.68 +
          exp(-r2 * r2 / (rad * rad * 0.54)) * 0.64 +
          exp(-r3 * r3 / (rad * rad * 0.50)) * 0.58;

        float mask = smoothstep(0.20, 0.96, field);
        float glow = smoothstep(0.03, 0.60, field) * 0.48;

        // Multi-color fluid blend
        float m1 = clamp(n1 * 1.15 + sin(t * 0.5 + p.x * 3.0) * 0.2, 0.0, 1.0);
        float m2 = clamp(n2 * 1.2 + cos(t * 0.4 - p.y * 3.0) * 0.2, 0.0, 1.0);
        vec3 col = mix(u_c1, u_c2, m1);
        col = mix(col, u_c3, m2 * 0.68);
        col += (u_c1 * 0.35 + u_c2 * 0.25) * u_high * 0.55;

        // Transparent edges so the orb floats seamlessly over any Deezer theme
        float edgeFade = 1.0 - smoothstep(0.42, 0.50, max(abs(v_uv.x - 0.5), abs(v_uv.y - 0.5)));
        float alpha = clamp((glow + mask * 0.98) * edgeFade, 0.0, 1.0);
        vec3 outCol = clamp(col * (0.95 + u_bass * 0.25), 0.0, 1.0);
        gl_FragColor = vec4(outCol * alpha, alpha);
      }
    `;

    // Brand & Mood palettes (normalized 0..1 RGB)
    const DEEZER_PALETTE = [
      [0.635, 0.22, 1.0],   // #a238ff Deezer Violet
      [0.92, 0.22, 0.68],   // Magenta glow
      [0.35, 0.32, 0.98]    // Electric indigo
    ];

    const FLOW_PLUS_PALETTE = [
      [0.95, 0.26, 0.62],   // Vibrant rose-pink
      [1.0, 0.48, 0.24],    // Warm coral-orange
      [0.58, 0.22, 1.0]     // Deep electric violet
    ];

    const MOOD_PALETTES = {
      energetic: [[1.0, 0.35, 0.12], [1.0, 0.62, 0.05], [0.95, 0.16, 0.42]],
      cheerful: [[0.64, 0.90, 0.21], [0.15, 0.78, 0.38], [0.98, 0.80, 0.12]],
      calm: [[0.08, 0.72, 0.65], [0.05, 0.71, 0.84], [0.22, 0.74, 0.97]],
      sad: [[0.31, 0.27, 0.90], [0.23, 0.51, 0.96], [0.55, 0.24, 0.92]],
      // Native Deezer Flow moods
      motivation: [[1.0, 0.42, 0.10], [1.0, 0.70, 0.12], [0.96, 0.20, 0.38]],
      party: [[0.96, 0.22, 0.68], [0.68, 0.25, 1.0], [1.0, 0.50, 0.18]],
      chill: [[0.08, 0.74, 0.68], [0.14, 0.62, 0.92], [0.35, 0.82, 0.78]],
      focus: [[0.24, 0.54, 0.98], [0.46, 0.34, 0.96], [0.12, 0.72, 0.88]],
      melancholy: [[0.30, 0.28, 0.88], [0.22, 0.46, 0.94], [0.52, 0.24, 0.88]],
      you_and_me: [[0.98, 0.26, 0.46], [0.96, 0.46, 0.68], [0.76, 0.22, 0.84]]
    };

    function deriveThirdColor(c1, c2) {
      return [
        Math.min(1, Math.max(0.18, (c1[0] * 0.65 + c2[2] * 0.35) * 1.15)),
        Math.min(1, Math.max(0.18, (c2[1] * 0.7 + c1[0] * 0.3) * 1.1)),
        Math.min(1, Math.max(0.25, (c1[2] * 0.55 + c2[0] * 0.45) * 1.2))
      ];
    }

    Object.assign(mod, {
      _vizRaf: 0,
      _vizGl: null,
      _vizProg: null,
      _vizUniforms: null,
      _vizCanvas: null,
      _vizObserver: null,
      _vizInView: true,
      _vizTime: 0,
      _vizLastFrame: 0,
      _vizC1: DEEZER_PALETTE[0].slice(),
      _vizC2: DEEZER_PALETTE[1].slice(),
      _vizC3: DEEZER_PALETTE[2].slice(),
      _vizBass: 0,
      _vizMid: 0,
      _vizHigh: 0,

      _pulseVisualizer() {
        this._vizBass = Math.max(this._vizBass || 0, 0.85);
        this._vizMid = Math.max(this._vizMid || 0, 0.72);
        this._vizHigh = Math.max(this._vizHigh || 0, 0.9);
      },

      _resolveTargetPalette(song) {
        const CD = this._CD;
        const mode = this.getMode?.() || "flow";
        if (mode === "flow") {
          const nf = this.getNativeFlowFilters?.() || {};
          if (nf.mood && MOOD_PALETTES[nf.mood]) {
            return MOOD_PALETTES[nf.mood];
          }
        } else {
          const reco = CD?.modules?.get("reco");
          const filters = reco?.getFlowFilters?.() || {};
          if (filters.mood && MOOD_PALETTES[filters.mood]) {
            return MOOD_PALETTES[filters.mood];
          }
        }
        const palMode = CD?.getSetting("flow:paletteMode", "deezer");
        if (palMode === "cover") {
          const visuals = CD?.modules?.get("visuals");
          if (song) visuals?.ensureCoverPalette?.(song);
          const pair = visuals?.getCoverPalette?.();
          if (Array.isArray(pair) && pair.length === 2) {
            return [pair[0], pair[1], deriveThirdColor(pair[0], pair[1])];
          }
        }
        return mode === "flow_plus" ? FLOW_PLUS_PALETTE : DEEZER_PALETTE;
      },

      _initFlowGl(canvas) {
        if (this._vizCanvas === canvas) return this._vizGl;
        this._vizCanvas = canvas;
        this._vizGl = null;
        this._vizProg = null;
        let gl, prog, buf;
        const shaders = [];
        try {
          gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, preserveDrawingBuffer: false });
          if (!gl) return null;
          gl.clearColor(0, 0, 0, 0);
          const compile = (type, src) => {
            const sh = gl.createShader(type);
            shaders.push(sh);
            gl.shaderSource(sh, src);
            gl.compileShader(sh);
            if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null;
            return sh;
          };
          const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
          const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
          if (!vs || !fs) return null;
          prog = gl.createProgram();
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
          buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
          const loc = gl.getAttribLocation(prog, "a_pos");
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
          this._vizUniforms = {
            time: gl.getUniformLocation(prog, "u_time"),
            res: gl.getUniformLocation(prog, "u_res"),
            c1: gl.getUniformLocation(prog, "u_c1"),
            c2: gl.getUniformLocation(prog, "u_c2"),
            c3: gl.getUniformLocation(prog, "u_c3"),
            bass: gl.getUniformLocation(prog, "u_bass"),
            mid: gl.getUniformLocation(prog, "u_mid"),
            high: gl.getUniformLocation(prog, "u_high")
          };
          this._vizGl = gl;
          this._vizProg = prog;
          this._vizBuffer = buf;
          return gl;
        } catch {
          return null;
        } finally {
          for (const shader of shaders) gl.deleteShader?.(shader);
          if (gl && !this._vizGl) {
            if (buf) gl.deleteBuffer?.(buf);
            if (prog) gl.deleteProgram?.(prog);
            // A canvas with a WebGL context cannot also provide a 2D context.
            const fresh = canvas.cloneNode(false);
            this._vizObserver?.unobserve(canvas);
            canvas.replaceWith(fresh);
            this._vizCanvas = fresh;
            this._vizObserver?.observe(fresh);
          }
        }
      },

      _drawFlow2d(canvas, t, c1, c2, c3, bass) {
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const w = canvas.width, h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        const toRgba = (c, a) => `rgba(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)}, ${a})`;
        const scale = 1 + bass * 0.35;
        const orbs = [
          { x: 0.5 + Math.cos(t * 0.7) * 0.06, y: 0.5 + Math.sin(t * 0.8) * 0.06, r: 0.34 * scale, c: c1 },
          { x: 0.46 + Math.sin(t * 0.9 + 1.5) * 0.08, y: 0.52 + Math.cos(t * 0.6) * 0.08, r: 0.28 * scale, c: c2 },
          { x: 0.54 + Math.cos(t * 0.6 + 3.1) * 0.08, y: 0.47 + Math.sin(t * 0.75 + 2.0) * 0.08, r: 0.26 * scale, c: c3 }
        ];
        ctx.globalCompositeOperation = "lighter";
        for (const o of orbs) {
          const cx = o.x * w, cy = o.y * h, rad = Math.max(60, o.r * Math.min(w, h));
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          g.addColorStop(0, toRgba(o.c, 0.85));
          g.addColorStop(0.55, toRgba(o.c, 0.3));
          g.addColorStop(1, toRgba(o.c, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = "source-over";
      },

      _stopVisualizer() {
        if (this._onVizVisibility) document.removeEventListener?.("visibilitychange", this._onVizVisibility);
        this._onVizVisibility = null;
        if (this._vizRaf && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(this._vizRaf);
        }
        this._vizRaf = 0;
        this._vizObserver?.disconnect?.();
        this._vizObserver = null;
        if (this._vizBuffer) this._vizGl?.deleteBuffer(this._vizBuffer);
        if (this._vizProg) this._vizGl?.deleteProgram(this._vizProg);
        this._vizBuffer = this._vizUniforms = null;
        this._vizGl = null;
        this._vizProg = null;
        this._vizCanvas = null;
      },

      _startVisualizer() {
        if (!this.active || !this._isOpen || typeof requestAnimationFrame !== "function") return;
        let canvas = this._pageEl?.querySelector("#cd-flow-canvas");
        if (!canvas) return;

        // Smart power saving: pause rendering when scrolled out of view
        this._vizInView = true;
        if (typeof IntersectionObserver === "function" && !this._vizObserver) {
          this._vizObserver = new IntersectionObserver(
            (entries) => {
              this._vizInView = entries.some((e) => e.isIntersecting);
              this._onVizVisibility?.();
            },
            { threshold: 0.02 }
          );
          this._vizObserver.observe(canvas);
        }

        if (this._vizRaf) return;
        this._vizLastFrame = typeof performance !== "undefined" ? performance.now() : Date.now();

        const loop = (now) => {
          if (!this.active || !this._isOpen || !canvas.isConnected) {
            this._stopVisualizer();
            return;
          }
          if (document.hidden || this._CD._lyricsOpen || !this._vizInView) {
            this._vizRaf = 0;
            return;
          }

          const CD = this._CD;
          const state = CD._lastState;
          const playing = Boolean(state?.playing);
          const eco = CD.getSetting("system:eco", true) !== false;
          const targetFps = playing ? (eco ? 45 : 60) : 24;
          const minStep = 1000 / targetFps;
          const dtMs = now - this._vizLastFrame;

          if (dtMs >= minStep - 1) {
            this._vizLastFrame = now;
            const dt = Math.min(0.05, Math.max(0.001, dtMs / 1000));
            const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

            // Sample real audio levels or gentle organic idle pulse
            const audio = CD.modules.get("audio");
            const levels = audio?.getAudioLevels?.();
            let tgtBass = 0, tgtMid = 0, tgtHigh = 0;
            if (levels?.active) {
              tgtBass = clamp01(levels.bass);
              tgtMid = clamp01(levels.mid);
              tgtHigh = clamp01(levels.high);
            } else if (playing) {
              tgtBass = 0.22 + 0.14 * Math.sin(this._vizTime * 2.4) * Math.sin(this._vizTime * 1.1);
              tgtMid = 0.18 + 0.08 * Math.cos(this._vizTime * 1.7);
              tgtHigh = 0.12;
            } else {
              tgtBass = 0.06 + 0.03 * Math.sin(this._vizTime * 1.2);
            }

            const atk = Math.min(1, dt * 10);
            const rel = Math.min(1, dt * 4);
            this._vizBass = clamp01(this._vizBass + (tgtBass - this._vizBass) * (tgtBass > this._vizBass ? atk : rel));
            this._vizMid = clamp01(this._vizMid + (tgtMid - this._vizMid) * rel);
            this._vizHigh = clamp01(this._vizHigh + (tgtHigh - this._vizHigh) * rel);

            // Integrate phase per frame so audio mid spikes modulate speed smoothly instead of multiplying total u_time
            const speed = playing ? (0.42 + this._vizMid * 0.35) : 0.20;
            this._vizTime += dt * speed;

            // Smooth color transition
            const [tc1, tc2, tc3] = this._resolveTargetPalette(state?.song);
            const cLerp = Math.min(1, dt * 2.6);
            for (let i = 0; i < 3; i++) {
              this._vizC1[i] += (tc1[i] - this._vizC1[i]) * cLerp;
              this._vizC2[i] += (tc2[i] - this._vizC2[i]) * cLerp;
              this._vizC3[i] += (tc3[i] - this._vizC3[i]) * cLerp;
            }

            const rect = canvas.getBoundingClientRect?.() || { width: 800, height: 420 };
            const scaleDpr = eco ? 0.65 : 0.85;
            const targetW = Math.max(320, Math.round((rect.width || 800) * scaleDpr));
            const targetH = Math.max(200, Math.round((rect.height || 420) * scaleDpr));
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }

            const gl = this._initFlowGl(canvas);
            canvas = this._vizCanvas;
            if (gl && this._vizProg && this._vizUniforms) {
              gl.viewport(0, 0, canvas.width, canvas.height);
              gl.clear(gl.COLOR_BUFFER_BIT);
              gl.useProgram(this._vizProg);
              gl.uniform1f(this._vizUniforms.time, this._vizTime);
              gl.uniform2f(this._vizUniforms.res, canvas.width, canvas.height);
              gl.uniform3fv(this._vizUniforms.c1, this._vizC1);
              gl.uniform3fv(this._vizUniforms.c2, this._vizC2);
              gl.uniform3fv(this._vizUniforms.c3, this._vizC3);
              gl.uniform1f(this._vizUniforms.bass, this._vizBass);
              gl.uniform1f(this._vizUniforms.mid, this._vizMid);
              gl.uniform1f(this._vizUniforms.high, this._vizHigh);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            } else {
              this._drawFlow2d(canvas, this._vizTime, this._vizC1, this._vizC2, this._vizC3, this._vizBass);
            }
          }

          this._vizRaf = requestAnimationFrame(loop);
        };

        if (this._onVizVisibility) document.removeEventListener?.("visibilitychange", this._onVizVisibility);
        this._onVizVisibility = () => {
          if (document.hidden || this._CD._lyricsOpen || !this._vizInView) {
            if (this._vizRaf) cancelAnimationFrame(this._vizRaf);
            this._vizRaf = 0;
          } else if (this.active && this._isOpen && !this._vizRaf) {
            this._vizLastFrame = typeof performance !== "undefined" ? performance.now() : Date.now();
            this._vizRaf = requestAnimationFrame(loop);
          }
        };
        document.addEventListener?.("visibilitychange", this._onVizVisibility);
        this._onVizVisibility();
      }
    });
  })();
