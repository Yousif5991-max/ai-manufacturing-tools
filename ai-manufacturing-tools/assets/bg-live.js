/*! bg-live.js: live gradient-mesh background (WebGL, dependency-free, no network).
 * Integration:  <link rel="stylesheet" href="/assets/bg-live.css"> + <script src="/assets/bg-live.js" defer><\/script>
 * It auto-inits on DOMContentLoaded (add data-auto="false" on the script tag to disable).
 * API: BgLive.init(container?, {colors, base, speed, grain, quality, fps}) -> {destroy, pause, resume, setTime, setColors, stats}
 * Script-tag options: data-speed="1" data-grain="0.025" data-colors="#0b1a3a,#4a2a8a,#0f5c6e,#2b2f7a,#1a3f86"
 */
(function () {
  "use strict";
  if (window.BgLive) return;

  var DEFAULTS = {
    // navy, violet, teal, indigo, azure (the 5th field is dropped on mobile)
    colors: ["#0b1a3a", "#4a2a8a", "#0f5c6e", "#2b2f7a", "#1a3f86"],
    base: "#04050a",   // near-black base under the fields
    speed: 1,          // 1 = calm drift; 0.5 slower, 2 faster
    grain: 0.022,      // dither / film grain amplitude (0 disables); also kills banding
    gain: 1.6,         // overall brightness of the fields
    quality: 1,        // multiplier on internal resolution
    fps: 0,            // 0 = auto (60 desktop, 30 mobile)
    adaptive: true,    // if the page can't hold its frame rate, step fps down, then freeze on a static frame
    maxDpr: 1.5
  };

  // Per-field motion recipe: centre (uv), orbit radius, angular speeds, phases, radius pulse, strength.
  var FIELDS = [
    { cx: .20, cy: .22, ax: .20, ay: .16, fx: .071, fy: .053, px: 0.0, py: 1.3, r: .46, ra: .10, fr: .043, pr: 0.4, k: 1.00 },
    { cx: .80, cy: .20, ax: .18, ay: .18, fx: .058, fy: .077, px: 2.1, py: 0.2, r: .38, ra: .09, fr: .061, pr: 2.2, k: 0.95 },
    { cx: .26, cy: .82, ax: .22, ay: .13, fx: .049, fy: .066, px: 4.0, py: 2.7, r: .42, ra: .10, fr: .052, pr: 4.1, k: 0.95 },
    { cx: .80, cy: .78, ax: .17, ay: .17, fx: .083, fy: .047, px: 1.0, py: 3.9, r: .36, ra: .09, fr: .069, pr: 1.1, k: 0.95 },
    { cx: .52, cy: .50, ax: .26, ay: .22, fx: .037, fy: .059, px: 3.3, py: 5.0, r: .28, ra: .08, fr: .074, pr: 5.2, k: 0.55 }
  ];
  var MAXF = FIELDS.length;

  var VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
  var FRAG = [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH", "precision highp float;", "#else", "precision mediump float;", "#endif",
    "uniform vec2 uRes;uniform float uT;uniform float uGrain;uniform float uGain;uniform vec3 uBase;",
    "uniform vec4 uF[" + MAXF + "];uniform vec3 uC[" + MAXF + "];uniform int uN;",
    "float h(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}",
    "void main(){",
    "  float A=uRes.x/uRes.y;vec2 uv=gl_FragCoord.xy/uRes;",
    "  vec2 p=(uv-.5)*vec2(A,1.)/sqrt(A);",
    // slow domain warp: makes the blobs morph instead of staying perfect circles
    "  p+=.07*vec2(sin(p.y*3.1+uT*.31),cos(p.x*2.7-uT*.27))+.035*vec2(sin(p.y*6.3-uT*.19),cos(p.x*5.9+uT*.23));",
    "  vec3 col=uBase;",
    "  for(int i=0;i<" + MAXF + ";i++){",
    "    if(i>=uN)break;",
    "    vec2 d=p-uF[i].xy;float w=exp(-dot(d,d)/(uF[i].z*uF[i].z));",
    "    col=mix(col,uC[i]*uGain,clamp(w*uF[i].w,0.,.96));",
    "  }",
        "  col+=(h(gl_FragCoord.xy+fract(uT)*61.)-.5)*uGrain;",
    "  gl_FragColor=vec4(col,1.);",
    "}"
  ].join("\n");

  function hex(s) {
    s = String(s).replace("#", "");
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    var n = parseInt(s, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  function mq(q) { return window.matchMedia ? window.matchMedia(q) : { matches: false, addEventListener: function () {}, removeEventListener: function () {} }; }
  function on(m, f) { if (m.addEventListener) m.addEventListener("change", f); else if (m.addListener) m.addListener(f); }
  function off(m, f) { if (m.removeEventListener) m.removeEventListener("change", f); else if (m.removeListener) m.removeListener(f); }
  function assign(a, b) { for (var k in b) if (b[k] !== undefined && b[k] !== null) a[k] = b[k]; return a; }

  function init(container, opts) {
    if (container && !container.nodeType) { opts = container; container = null; }
    var o = assign(assign({}, DEFAULTS), opts || {});
    var host = document.createElement("div");
    host.className = "bg-live";
    host.setAttribute("aria-hidden", "true");
    var parent = container || document.body;
    if (container) host.className += " bg-live--contained";
    parent.insertBefore(host, parent.firstChild);

    var reduceMQ = mq("(prefers-reduced-motion: reduce)");
    var mobileMQ = mq("(max-width: 768px), (pointer: coarse) and (max-width: 1024px)");
    var canvas = document.createElement("canvas");
    canvas.className = "bg-live__canvas";
    var gl = null;
    try {
      gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power", preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: false }) ||
           canvas.getContext("experimental-webgl");
    } catch (e) { gl = null; }

    var api = { destroy: destroy, pause: pause, resume: resume, setTime: setTime, setColors: setColors, stats: stats, mode: "webgl" };
    var colors = [], base = hex(o.base);
    function setColors(list) { colors = (list || o.colors).map(hex); }
    setColors(o.colors);

    var prog, locs = {}, buf, program_ok = false;
    var LEVELS_D = [60, 30, 20], LEVELS_M = [30, 20, 15];
    var level = 0, ivs = [], prevRaf = 0, skipN = 0;
    var t = 0, last = 0, raf = 0, running = false, visible = true, inView = true, destroyed = false;
    var w = 0, h = 0, drawMs = 0, draws = 0, drawSince = 0, lastDraw = 0;
    var isMobile = mobileMQ.matches, reduced = reduceMQ.matches;

    function fallback() {
      // CSS-only animated fallback (static under reduced motion, see bg-live.css)
      api.mode = "css";
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      host.className += " bg-live--css";
      for (var i = 0; i < 4; i++) { var b = document.createElement("i"); b.className = "bg-live__blob b" + (i + 1); b.style.setProperty("--c", o.colors[i % o.colors.length]); host.appendChild(b); }
      document.documentElement.classList.add("bg-live-on");
    }

    function compile(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    if (!gl) { fallback(); return api; }
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link");
      gl.useProgram(prog);
      ["uRes", "uT", "uGrain", "uGain", "uBase", "uN"].forEach(function (n) { locs[n] = gl.getUniformLocation(prog, n); });
      locs.uF = gl.getUniformLocation(prog, "uF[0]"); locs.uC = gl.getUniformLocation(prog, "uC[0]");
      buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // one oversized triangle
      var loc = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.DITHER);
      program_ok = true;
    } catch (e) { fallback(); return api; }
    host.appendChild(canvas);

    function size() {
      var cw = host.clientWidth || window.innerWidth, ch = host.clientHeight || window.innerHeight;
      var dpr = Math.min(window.devicePixelRatio || 1, o.maxDpr);
      // gradients are very low-frequency: render small and let the browser upscale (bilinear)
      var q = (isMobile ? 0.2 : 0.3) * o.quality * dpr;
      var px = cw * ch * q * q, cap = isMobile ? 90000 : 300000;
      if (px > cap) q *= Math.sqrt(cap / px);
      var nw = Math.max(32, Math.round(cw * q)), nh = Math.max(32, Math.round(ch * q));
      if (nw !== w || nh !== h) { w = canvas.width = nw; h = canvas.height = nh; gl.viewport(0, 0, w, h); }
    }

    var fa = new Float32Array(MAXF * 4), ca = new Float32Array(MAXF * 3);
    function draw() {
      var t0 = performance.now();
      var A = w / h, s = Math.sqrt(A), n = Math.min(isMobile ? 4 : MAXF, colors.length, MAXF);
      for (var i = 0; i < n; i++) {
        var f = FIELDS[i];
        var cx = f.cx + f.ax * Math.sin(t * f.fx * 6.2832 + f.px) + .05 * Math.sin(t * f.fx * 15.7 + f.py);
        var cy = f.cy + f.ay * Math.cos(t * f.fy * 6.2832 + f.py) + .05 * Math.cos(t * f.fy * 13.1 + f.px);
        var r = f.r * (1 + f.ra * Math.sin(t * f.fr * 6.2832 + f.pr) / f.r * .9);
        fa[i * 4] = (cx - .5) * A / s; fa[i * 4 + 1] = (.5 - cy) / s; fa[i * 4 + 2] = r * (isMobile ? 1.08 : 1);
        fa[i * 4 + 3] = f.k * (.88 + .12 * Math.sin(t * f.fr * 9.4 + f.px));
        ca[i * 3] = colors[i][0]; ca[i * 3 + 1] = colors[i][1]; ca[i * 3 + 2] = colors[i][2];
      }
      gl.uniform2f(locs.uRes, w, h); gl.uniform1f(locs.uT, t); gl.uniform1f(locs.uGrain, o.grain);
      gl.uniform1f(locs.uGain, o.gain); gl.uniform3f(locs.uBase, base[0], base[1], base[2]); gl.uniform1i(locs.uN, n);
      gl.uniform4fv(locs.uF, fa); gl.uniform3fv(locs.uC, ca);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      drawMs += performance.now() - t0; draws++;
      if (!host.firstDrawn) { host.firstDrawn = true; document.documentElement.classList.add("bg-live-on"); host.classList.add("is-ready"); }
    }

    function frame(now) {
      raf = 0;
      if (!running) return;
      raf = requestAnimationFrame(frame);
      if (o.adaptive && governor(now)) return;
      var lv = isMobile ? LEVELS_M : LEVELS_D;
      var minDt = 1000 / (o.fps && level === 0 ? o.fps : lv[level]) - 2;
      if (now - lastDraw < minDt) return;
      var dt = Math.min((now - (last || now)) / 1000, 0.1); // clamp: no jump after a stall or resume
      last = now; lastDraw = now;
      t += dt * o.speed;
      draw();
    }
    // Frame-rate governor: judges the page's raw rAF cadence. If it cannot keep up (weak GPU, heavy backdrop-filter,
    // throttled CPU), lower our fps; at the last step freeze on a static frame so the rest of the page stays smooth.
    function governor(now) {
      var d = prevRaf ? now - prevRaf : 0; prevRaf = now;
      if (!d) return false;
      if (skipN > 0) { skipN--; return false; }
      ivs.push(d);
      if (ivs.length < 40) return false;
      var sorted = ivs.slice().sort(function (a, b) { return a - b; }), med = sorted[20];
      ivs.length = 0;
      if (med <= 26) return false;
      var lv = isMobile ? LEVELS_M : LEVELS_D;
      if (level < lv.length - 1) { level++; skipN = 20; return false; }
      api.frozen = true; pause(); return true;   // static frame stays on screen
    }
    function shouldRun() { return !destroyed && !reduced && visible && inView && !document.hidden; }
    function sync() {
      if (running === false) { prevRaf = 0; ivs.length = 0; skipN = 20; }
      var want = shouldRun();
      if (want && !running) { running = true; last = 0; raf = requestAnimationFrame(frame); }
      else if (!want && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
      host.classList.toggle("is-paused", !running);
    }
    function pause() { visible = false; sync(); }
    function resume() { visible = true; sync(); }
    function setTime(sec) { t = sec; if (program_ok) draw(); }
    function stats() { var r = { draws: draws, avgDrawMs: draws ? drawMs / draws : 0, w: w, h: h, mobile: isMobile, reduced: reduced, running: running, t: t, level: level, frozen: !!api.frozen }; return r; }

    function onVis() { sync(); }
    function onResize() { clearTimeout(onResize.t); onResize.t = setTimeout(function () { isMobile = mobileMQ.matches; size(); if (!running) draw(); }, 120); }
    function onMotion() { reduced = reduceMQ.matches; sync(); if (reduced) { size(); draw(); } }
    function onCtxLost(e) { e.preventDefault(); running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
    function onCtxBack() { destroyed || (destroy(), init(container, opts)); }

    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("resize", onResize, { passive: true });
    on(reduceMQ, onMotion); on(mobileMQ, onResize);
    canvas.addEventListener("webglcontextlost", onCtxLost);
    canvas.addEventListener("webglcontextrestored", onCtxBack);
    var io = null;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(function (es) { inView = es[es.length - 1].isIntersecting; sync(); });
      io.observe(host);
    }

    size();
    t = reduced ? 14 : (Math.random() * 40);  // reduced motion: one fixed, pleasant frame
    draw();
    sync();

    function destroy() {
      destroyed = true; running = false; if (raf) cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("resize", onResize);
      off(reduceMQ, onMotion); off(mobileMQ, onResize);
      canvas.removeEventListener("webglcontextlost", onCtxLost); canvas.removeEventListener("webglcontextrestored", onCtxBack);
      if (io) io.disconnect();
      try { var ext = gl.getExtension("WEBGL_lose_context"); gl.deleteProgram(prog); gl.deleteBuffer(buf); if (ext) ext.loseContext(); } catch (e) {}
      if (host.parentNode) host.parentNode.removeChild(host);
      document.documentElement.classList.remove("bg-live-on");
      if (BgLive.instance === api) BgLive.instance = null;
    }
    BgLive.instance = api;
    return api;
  }

  var BgLive = window.BgLive = { init: init, defaults: DEFAULTS, instance: null };

  // ---- auto-init (one script tag, no config needed) ----
  var self = document.currentScript;
  function auto() {
    if (BgLive.instance) return;
    var d = (self && self.dataset) || {}, cfg = assign({}, window.BgLiveConfig || {});
    if (d.auto === "false" || cfg.auto === false) return;
    if (d.speed) cfg.speed = parseFloat(d.speed);
    if (d.grain) cfg.grain = parseFloat(d.grain);
    if (d.colors) cfg.colors = d.colors.split(",").map(function (s) { return s.trim(); });
    init(null, cfg);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", auto); else auto();
})();
