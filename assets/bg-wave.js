(function(){
  if (document.getElementById('bgWaveCanvas')) return;
  const bg = document.createElement('div');
  bg.className = 'mlg-bg';
  bg.setAttribute('aria-hidden', 'true');
  bg.innerHTML = '<div class="mlg-orb o1"></div><div class="mlg-orb o2"></div>';
  const cv = document.createElement('canvas');
  cv.id = 'bgWaveCanvas';
  cv.setAttribute('aria-hidden', 'true');
  document.body.prepend(cv);
  document.body.prepend(bg);

  const ctx = cv.getContext('2d');
  if (!ctx) return;
  let W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
  function resize(){
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize, { passive: true });
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let t = 0;
  function frame(){
    ctx.clearRect(0, 0, W, H);
    const cols = W < 640 ? 28 : 46;
    const rows = W < 640 ? 18 : 24;
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      const yBase = H * 0.14 + v * H * 0.84;
      const persp = 0.55 + v * 0.85;
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1);
        const x = (u - 0.5) * W * 1.18 * persp + W * 0.5;
        const w1 = Math.sin(u * 6.2 + t * 0.9 + v * 3.1) * 16 * persp;
        const w2 = Math.cos(u * 3.4 - t * 0.65 + v * 4.2) * 10 * persp;
        const y = yBase + w1 + w2;
        const glow = 0.14 + 0.34 * ((Math.sin(u * 5 + v * 4 + t) + 1) * 0.5) * v;
        const rad = (0.9 + v * 1.35);
        ctx.fillStyle = `rgba(126, 198, 255, ${glow.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (!reduce) { t += 0.016; requestAnimationFrame(frame); }
  }
  frame();
})();
