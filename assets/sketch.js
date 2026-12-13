// Sketch: freehand drawing on a canvas with pointer events (mouse, touch, pen). No libraries, no network calls.
(function () {
  "use strict";
  var canvas = document.getElementById("canvas");
  var ctx = canvas.getContext("2d");
  var stage = document.getElementById("stage");
  var $ = function (id) { return document.getElementById(id); };
  var KEY = "yousif-sketch-v1";
  var COLORS = ["#f1f3fb", "#111318", "#ff5c5c", "#ffb020", "#ffe14d", "#3ddc84", "#3aa0ff", "#b79cff"];
  var BG = { dark: "#0b0d16", white: "#ffffff" };

  var strokes = [];    // {tool:'pen'|'eraser', color, size, pts:[[x,y],...]} in CSS pixels
  var undoStack = [];  // entries: {stroke} removed by undo, or {clear:true, strokes} 
  var redoStack = [];
  var bgMode = "dark";
  var tool = "pen";
  var color = COLORS[0];
  var size = 4;
  var current = null;
  var activeId = null;
  var W = 0, H = 0, dpr = 1;

  var layer = document.createElement("canvas");
  var lctx = layer.getContext("2d");

  function resize() {
    var r = stage.getBoundingClientRect();
    var nw = Math.max(1, Math.round(r.width)), nh = Math.max(1, Math.round(r.height));
    W = nw; H = nh;
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    redraw();
  }

  function drawStroke(c, s) {
    c.save();
    c.globalCompositeOperation = s.tool === "eraser" ? "destination-out" : "source-over";
    c.strokeStyle = s.color; c.fillStyle = s.color;
    c.lineWidth = s.tool === "eraser" ? s.size * 2 : s.size;
    c.lineCap = "round"; c.lineJoin = "round";
    var p = s.pts;
    if (p.length === 1) {
      c.beginPath(); c.arc(p[0][0], p[0][1], c.lineWidth / 2, 0, Math.PI * 2); c.fill();
    } else {
      c.beginPath(); c.moveTo(p[0][0], p[0][1]);
      for (var i = 1; i < p.length - 1; i++) {
        c.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
      }
      c.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
      c.stroke();
    }
    c.restore();
  }

  function redraw() {
    if (layer.width !== canvas.width || layer.height !== canvas.height) { layer.width = canvas.width; layer.height = canvas.height; }
    lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lctx.clearRect(0, 0, W, H);
    for (var i = 0; i < strokes.length; i++) drawStroke(lctx, strokes[i]);
    if (current) drawStroke(lctx, current);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = BG[bgMode]; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(layer, 0, 0);
  }

  function pos(e) {
    var r = canvas.getBoundingClientRect();
    return [Math.round((e.clientX - r.left) * 10) / 10, Math.round((e.clientY - r.top) * 10) / 10];
  }

  canvas.addEventListener("pointerdown", function (e) {
    if (activeId !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    activeId = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch (x) {}
    var eraser = tool === "eraser" || (e.pointerType === "pen" && (e.buttons & 32));
    var pr = e.pointerType === "pen" && e.pressure ? Math.max(0.3, e.pressure * 1.6) : 1;
    current = { tool: eraser ? "eraser" : "pen", color: color, size: Math.round(size * pr * 10) / 10, pts: [pos(e)] };
    redraw();
  });
  canvas.addEventListener("pointermove", function (e) {
    if (activeId !== e.pointerId || !current) return;
    e.preventDefault();
    var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
    if (!evs || !evs.length) evs = [e];
    for (var i = 0; i < evs.length; i++) {
      var p = pos(evs[i]), last = current.pts[current.pts.length - 1];
      if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) >= 0.8) current.pts.push(p);
    }
    redraw();
  });
  function finish(e) {
    if (activeId !== e.pointerId || !current) return;
    activeId = null;
    strokes.push(current); current = null;
    redoStack = [];
    redraw(); syncButtons(); save();
  }
  canvas.addEventListener("pointerup", finish);
  canvas.addEventListener("pointercancel", finish);
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  // ---------- tools ----------
  function setTool(t) {
    tool = t;
    $("pen").classList.toggle("on", t === "pen"); $("pen").setAttribute("aria-pressed", String(t === "pen"));
    $("eraser").classList.toggle("on", t === "eraser"); $("eraser").setAttribute("aria-pressed", String(t === "eraser"));
    canvas.classList.toggle("eraser", t === "eraser");
  }
  $("pen").addEventListener("click", function () { setTool("pen"); });
  $("eraser").addEventListener("click", function () { setTool("eraser"); });

  var sw = $("swatches");
  COLORS.forEach(function (c) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "swatch"; b.style.background = c; b.dataset.color = c;
    b.setAttribute("aria-label", "Colour " + c); b.title = c;
    b.addEventListener("click", function () { setColor(c); setTool("pen"); });
    sw.appendChild(b);
  });
  function setColor(c) {
    color = c;
    Array.prototype.forEach.call(sw.children, function (b) {
      var on = b.dataset.color.toLowerCase() === String(c).toLowerCase();
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
    });
    if (/^#[0-9a-f]{6}$/i.test(c)) $("picker").value = c;
  }
  $("picker").addEventListener("input", function (e) { setColor(e.target.value); setTool("pen"); });

  $("size").addEventListener("input", function (e) { size = Number(e.target.value) || 4; $("sizeOut").textContent = String(size); });

  // ---------- undo / redo ----------
  function undo() {
    if (strokes.length) { redoStack.push({ stroke: strokes.pop() }); }
    else if (undoStack.length && undoStack[undoStack.length - 1].clear) { var c = undoStack.pop(); strokes = c.strokes; redoStack.push({ cleared: true }); }
    else return;
    redraw(); syncButtons(); save();
  }
  function redo() {
    if (!redoStack.length) return;
    var t = redoStack.pop();
    if (t.cleared) { undoStack.push({ clear: true, strokes: strokes }); strokes = []; }
    else strokes.push(t.stroke);
    redraw(); syncButtons(); save();
  }
  $("undo").addEventListener("click", undo);
  $("redo").addEventListener("click", redo);
  function syncButtons() {
    $("undo").disabled = !(strokes.length || (undoStack.length && undoStack[undoStack.length - 1].clear && !redoStack.length));
    $("redo").disabled = !redoStack.length;
  }

  function setBg(m) {
    bgMode = m === "white" ? "white" : "dark";
    $("bg").textContent = bgMode === "dark" ? "◐ White background" : "◑ Dark background";
    $("bg").setAttribute("aria-pressed", String(bgMode === "white"));
    redraw();
  }
  $("bg").addEventListener("click", function () { setBg(bgMode === "dark" ? "white" : "dark"); save(); });

  $("clear").addEventListener("click", function () {
    if (!strokes.length) return;
    if (!window.confirm("Clear the whole drawing? You can still undo.")) return;
    undoStack.push({ clear: true, strokes: strokes });
    strokes = []; redoStack = [];
    redraw(); syncButtons(); save();
  });

  document.addEventListener("keydown", function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    var k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
  });

  $("save").addEventListener("click", function () {
    redraw();
    var a = document.createElement("a");
    a.download = "sketch-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") + ".png";
    a.href = canvas.toDataURL("image/png");
    document.body.appendChild(a); a.click(); a.remove();
  });

  // ---------- persistence (local only) ----------
  var saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify({ v: 1, bg: bgMode, strokes: strokes })); $("status").textContent = "Saved in this browser"; }
      catch (e) { $("status").textContent = "Not saved"; }
    }, 250);
  }
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY) || "null");
      if (d && Array.isArray(d.strokes)) {
        strokes = d.strokes.filter(function (s) { return s && Array.isArray(s.pts) && s.pts.length; });
        if (d.bg === "white" || d.bg === "dark") bgMode = d.bg;
      }
    } catch (e) {}
  }

  load();
  setColor(color);
  setBg(bgMode);
  $("size").value = String(size); $("sizeOut").textContent = String(size);
  resize();
  syncButtons();
  window.addEventListener("resize", resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);

  window.__sketch = { count: function () { return strokes.length; }, bg: function () { return bgMode; } };
})();
