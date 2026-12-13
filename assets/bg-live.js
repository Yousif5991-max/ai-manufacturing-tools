// BG-LIVE MODULE (isolated, replaceable): pause the gradient-mesh animation while the tab is hidden.
(function () {
  function sync() { document.body.classList.toggle("bg-paused", document.hidden); }
  document.addEventListener("visibilitychange", sync);
  sync();
})();
