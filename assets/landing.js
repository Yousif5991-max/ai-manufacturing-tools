// Landing page: cursor-following light on glass surfaces. No dependencies; respects reduced motion.
(function () {
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia && matchMedia("(pointer: fine)").matches;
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
