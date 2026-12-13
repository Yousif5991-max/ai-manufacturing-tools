// Landing page: cursor-following light on glass surfaces. No dependencies; respects reduced motion.
(function () {
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia && matchMedia("(pointer: fine)").matches;
  if (reduce) return; // reduced motion: no pointer-following highlight or cursor glow
  var els = document.querySelectorAll(".glass, .cert");
  Array.prototype.forEach.call(els, function (el) {
    el.addEventListener("pointermove", function (e) {
      var r = el.getBoundingClientRect();
      el.style.setProperty("--mx", (e.clientX - r.left) + "px");
      el.style.setProperty("--my", (e.clientY - r.top) + "px");
    }, { passive: true });
  });
  if (reduce || !fine) return;
  var g = document.querySelector(".cursor-glow");
  if (!g) return;
  var x = 0, y = 0, raf = 0;
  window.addEventListener("pointermove", function (e) {
    x = e.clientX; y = e.clientY; g.classList.add("on");
    if (!raf) raf = requestAnimationFrame(function () { g.style.transform = "translate(" + x + "px," + y + "px)"; raf = 0; });
  }, { passive: true });
  document.addEventListener("pointerleave", function () { g.classList.remove("on"); });
})();

// Mobile (<=768px): two tiles that expand the AI Tools / Certifications sections (one open at a time).
// Without JS nothing is collapsed, so both sections stay visible.
(function () {
  var split = document.querySelector(".split");
  var tiles = document.querySelector(".mtiles");
  if (!split || !tiles) return;
  var tools = document.getElementById("ai-tools");
  var certs = document.getElementById("certifications");
  var featured = certs.querySelector(".featured-group");
  var featuredHome = featured.nextSibling;
  var mq = window.matchMedia("(max-width: 768px)");
  var btns = Array.prototype.slice.call(tiles.querySelectorAll(".mtile"));
  function setOpen(id) {
    [tools, certs].forEach(function (sec) {
      var open = sec.id === id;
      sec.classList.toggle("is-open", open);
      if (mq.matches) { if (open) sec.removeAttribute("inert"); else sec.setAttribute("inert", ""); }
      else sec.removeAttribute("inert");
    });
    btns.forEach(function (b) { b.setAttribute("aria-expanded", String(b.getAttribute("aria-controls") === id)); });
  }
  function layout() {
    if (mq.matches) {
      document.body.classList.add("acc-on");
      if (featured.parentNode !== split || featured.previousSibling !== tiles) split.insertBefore(featured, tiles.nextSibling);
      var open = tools.classList.contains("is-open") ? "ai-tools" : certs.classList.contains("is-open") ? "certifications" : null;
      setOpen(open);
    } else {
      document.body.classList.remove("acc-on");
      if (featured.parentNode !== certs.querySelector(".acc-inner")) {
        var head = certs.querySelector(".sec-head");
        head.parentNode.insertBefore(featured, head.nextSibling);
      }
      tools.classList.remove("is-open"); certs.classList.remove("is-open");
      tools.removeAttribute("inert"); certs.removeAttribute("inert");
      btns.forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
    }
  }
  btns.forEach(function (b) {
    b.addEventListener("click", function () {
      var id = b.getAttribute("aria-controls");
      setOpen(b.getAttribute("aria-expanded") === "true" ? null : id);
    });
  });
  if (mq.addEventListener) mq.addEventListener("change", layout); else mq.addListener(layout);
  layout();
})();
