(function () {
  const $ = id => document.getElementById(id);

  // 3D Mechanical Primitive Builders
  function makeCylinder(r, h, segs = 18, ox = 0, oy = 0, oz = 0) {
    const verts = [], edges = [], faces = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const x = Math.cos(a) * r + ox, z = Math.sin(a) * r + oz;
      verts.push([x, oy - h / 2, z], [x, oy + h / 2, z]);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2, b = ((i + 1) % segs) * 2;
      edges.push([a, b], [a + 1, b + 1], [a, a + 1]);
      faces.push([a, b, b + 1, a + 1]);
    }
    return { verts, edges, faces };
  }
  function makeGear(rOut, rIn, h, teeth = 12, ox = 0, oy = 0, oz = 0) {
    const verts = [], edges = [], faces = [], pts = teeth * 2;
    for (let i = 0; i < pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const r = i % 2 === 0 ? rOut : rIn;
      const x = Math.cos(a) * r + ox, z = Math.sin(a) * r + oz;
      verts.push([x, oy - h / 2, z], [x, oy + h / 2, z]);
    }
    for (let i = 0; i < pts; i++) {
      const a = i * 2, b = ((i + 1) % pts) * 2;
      edges.push([a, b], [a + 1, b + 1], [a, a + 1]);
      faces.push([a, b, b + 1, a + 1]);
    }
    return { verts, edges, faces };
  }
  function makeRing(rOut, rIn, h, segs = 20, ox = 0, oy = 0, oz = 0) {
    const g1 = makeCylinder(rOut, h, segs, ox, oy, oz);
    const g2 = makeCylinder(rIn, h, segs, ox, oy, oz);
    const off = g1.verts.length;
    const verts = g1.verts.concat(g2.verts);
    const edges = g1.edges.concat(g2.edges.map(([a, b]) => [a + off, b + off]));
    for (let i = 0; i < segs; i += 3) edges.push([i * 2, i * 2 + off], [i * 2 + 1, i * 2 + 1 + off]);
    const faces = g1.faces.concat(g2.faces.map(f => f.map(i => i + off)));
    return { verts, edges, faces };
  }
  function makeBox(w, h, d, ox = 0, oy = 0, oz = 0) {
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const verts = [
      [ox - hw, oy - hh, oz - hd], [ox + hw, oy - hh, oz - hd], [ox + hw, oy + hh, oz - hd], [ox - hw, oy + hh, oz - hd],
      [ox - hw, oy - hh, oz + hd], [ox + hw, oy - hh, oz + hd], [ox + hw, oy + hh, oz + hd], [ox - hw, oy + hh, oz + hd]
    ];
    const edges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    const faces = [[0,1,2,3],[4,5,6,7],[0,1,5,4],[2,3,7,6],[1,2,6,5],[0,3,7,4]];
    return { verts, edges, faces };
  }

  // 4 Easy-to-Explode Multi-Part Mechanical Assemblies
  const ASSEMBLIES = {
    gearbox: {
      name: 'PLANETARY GEARBOX',
      parts: [
        { name: 'Ring Housing', color: '#5ce6ff', exp: [0, 0, 0], mesh: makeRing(1.5, 1.25, 0.72, 22) },
        { name: 'Sun Gear', color: '#ffae34', exp: [0, -1.65, 0], mesh: makeGear(0.46, 0.35, 0.66, 10) },
        { name: 'Planet #1', color: '#3ee5a0', exp: [1.65, 0.35, 0], mesh: makeGear(0.39, 0.29, 0.54, 9, 0.84, 0, 0) },
        { name: 'Planet #2', color: '#3ee5a0', exp: [-0.82, 0.35, 1.42], mesh: makeGear(0.39, 0.29, 0.54, 9, -0.42, 0, 0.72) },
        { name: 'Planet #3', color: '#3ee5a0', exp: [-0.82, 0.35, -1.42], mesh: makeGear(0.39, 0.29, 0.54, 9, -0.42, 0, -0.72) },
        { name: 'Carrier Plate', color: '#7dd3fc', exp: [0, 1.5, 0], mesh: makeCylinder(1.18, 0.16, 20, 0, 0.48, 0) },
        { name: 'Bearing Race', color: '#ffae34', exp: [0, 2.2, 0], mesh: makeRing(0.86, 0.56, 0.22, 18, 0, 0.68, 0) },
        { name: 'Drive Shaft', color: '#ff6b7d', exp: [0, 2.95, 0], mesh: makeCylinder(0.24, 1.1, 14, 0, 1.0, 0) },
        { name: 'End Flange', color: '#a78bfa', exp: [0, -2.4, 0], mesh: makeRing(1.42, 0.92, 0.16, 20, 0, -0.5, 0) }
      ]
    },
    turbo: {
      name: 'TURBOCHARGER',
      parts: [
        { name: 'Compressor Volute', color: '#5ce6ff', exp: [0, 0, -2.2], mesh: makeRing(1.55, 0.94, 0.62, 22, 0, 0, -0.55) },
        { name: 'Billet Impeller', color: '#ffae34', exp: [0, 0, -1.2], mesh: makeGear(1.06, 0.54, 0.44, 12, 0, 0, -0.35) },
        { name: 'Backplate', color: '#7dd3fc', exp: [0, 0, -0.45], mesh: makeRing(1.28, 0.42, 0.14, 20, 0, 0, -0.1) },
        { name: 'CHRA Core', color: '#3ee5a0', exp: [0, 0, 0], mesh: makeCylinder(0.7, 0.85, 18) },
        { name: 'Rotor Shaft', color: '#ff6b7d', exp: [0, 1.85, 0], mesh: makeCylinder(0.18, 2.0, 14) },
        { name: 'Turbine Wheel', color: '#ffae34', exp: [0, 0, 1.2], mesh: makeGear(0.95, 0.52, 0.44, 11, 0, 0, 0.48) },
        { name: 'Exhaust Scroll', color: '#a78bfa', exp: [0, 0, 2.2], mesh: makeRing(1.42, 0.88, 0.58, 20, 0, 0, 0.72) },
        { name: 'V-Band Clamp', color: '#5ce6ff', exp: [0, -1.7, 0.5], mesh: makeRing(1.38, 1.22, 0.18, 20, 0, -0.45, 0.2) }
      ]
    },
    engine: {
      name: 'PISTON CYLINDER',
      parts: [
        { name: 'Cylinder Liner', color: '#5ce6ff', exp: [0, 0, 0], mesh: makeRing(1.05, 0.86, 1.85, 22) },
        { name: 'Piston Crown', color: '#ffae34', exp: [0, 1.5, 0], mesh: makeCylinder(0.82, 0.62, 20, 0, 0.25, 0) },
        { name: 'Top Ring', color: '#3ee5a0', exp: [0, 2.25, 0], mesh: makeRing(0.86, 0.78, 0.08, 20, 0, 0.52, 0) },
        { name: 'Oil Ring', color: '#7dd3fc', exp: [0, 1.9, 0], mesh: makeRing(0.86, 0.78, 0.08, 20, 0, 0.36, 0) },
        { name: 'Wrist Pin', color: '#ff6b7d', exp: [1.85, 0.75, 0], mesh: makeCylinder(0.18, 1.15, 14, 0, 0.05, 0) },
        { name: 'Con-Rod', color: '#a78bfa', exp: [0, -1.45, 0], mesh: makeBox(0.34, 1.45, 0.26, 0, -0.75, 0) },
        { name: 'Crank Journal', color: '#ffae34', exp: [0, -2.45, 0], mesh: makeRing(0.55, 0.32, 0.42, 18, 0, -1.35, 0) },
        { name: 'Cylinder Head', color: '#5ce6ff', exp: [0, 2.85, 0], mesh: makeBox(1.85, 0.34, 1.85, 0, 1.18, 0) }
      ]
    },
    valve: {
      name: 'HYDRAULIC VALVE',
      parts: [
        { name: 'Honed Barrel', color: '#5ce6ff', exp: [0, 0, 0], mesh: makeRing(0.86, 0.7, 1.95, 20) },
        { name: 'Piston Head', color: '#3ee5a0', exp: [0, 1.4, 0], mesh: makeCylinder(0.66, 0.34, 18, 0, 0.2, 0) },
        { name: 'Chrome Rod', color: '#ffae34', exp: [0, 2.65, 0], mesh: makeCylinder(0.26, 1.75, 16, 0, 1.0, 0) },
        { name: 'Gland Cap', color: '#7dd3fc', exp: [0, 1.95, 0], mesh: makeBox(1.95, 0.26, 1.95, 0, 1.08, 0) },
        { name: 'Manifold Base', color: '#a78bfa', exp: [0, -1.8, 0], mesh: makeBox(2.05, 0.36, 2.05, 0, -1.12, 0) },
        { name: 'Spool Valve', color: '#ff6b7d', exp: [1.9, -0.65, 0], mesh: makeCylinder(0.32, 0.9, 14, 1.15, -0.75, 0) },
        { name: 'Solenoid Coil', color: '#ffae34', exp: [-1.9, -0.65, 0], mesh: makeBox(0.65, 0.65, 0.65, -1.15, -0.75, 0) }
      ]
    }
  };

  // Official MediaPipe 21-point hand skeleton connections
  const HAND_CONNS = [
    [0,1],[1,2],[2,3],[3,4],
    [0,5],[5,6],[6,7],[7,8],
    [5,9],[9,10],[10,11],[11,12],
    [9,13],[13,14],[14,15],[15,16],
    [13,17],[17,18],[18,19],[19,20],[0,17]
  ];

  let curModel = ASSEMBLIES.gearbox;
  let renderMode = 'holo', autoSpin = true;
  let rotY = 0.55, rotX = 0.35, zoom = 1.0;
  let explodeTarget = 0, explodeCur = 0;
  let camStream = null, facingMode = 'user', mpHands = null, mpSending = false, trackRaf = null;
  let lastLandmarks = null, lastHandX = null, lastHandY = null;
  let drag = null, t = 0, speechRec = null, voiceOn = false;

  function setStatus(txt) { $('hudSub').textContent = txt; }
  function setExplode(pct, txt) {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    explodeTarget = p / 100;
    $('orbPct').textContent = Math.round(p) + '%';
    $('explodeSlider').value = Math.round(p);
    $('btnExplodeOrb').classList.toggle('active', p > 45);
    if (txt) setStatus(txt);
  }

  // Real MediaPipe Hands (classic UMD window.Hands — ultra-reliable on Android Chrome)
  function initMediaPipeHands() {
    if (mpHands || typeof window.Hands !== 'function') return Boolean(mpHands);
    mpHands = new window.Hands({
      locateFile: file => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`
    });
    mpHands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.55,
      minTrackingConfidence: 0.55
    });
    mpHands.onResults(res => {
      if (res && res.multiHandLandmarks && res.multiHandLandmarks.length) {
        const lm = res.multiHandLandmarks[0];
        lastLandmarks = lm;

        // 1. Measure 5-finger unfold ratio (avg distance of fingertips 4,8,12,16,20 from palm center 0 & 9)
        const palmX = (lm[0].x + lm[9].x) / 2, palmY = (lm[0].y + lm[9].y) / 2;
        const scale = Math.hypot(lm[9].x - lm[0].x, lm[9].y - lm[0].y) || 0.14;
        const tips = [4, 8, 12, 16, 20];
        let avgSpread = 0;
        tips.forEach(i => { avgSpread += Math.hypot(lm[i].x - palmX, lm[i].y - palmY) / scale; });
        avgSpread /= 5;

        // 2. Measure pinch distance between thumb tip (4) & index tip (8)
        const pinchDist = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y) / scale;

        // Map 5-finger bloom: bunched/pinched (~0.62) -> 0%, wide-open 5 fingers (~1.42) -> 100%
        const pct = Math.max(0, Math.min(100, ((avgSpread - 0.66) / 0.72) * 100));
        const curX = facingMode === 'user' ? (1 - lm[9].x) : lm[9].x;
        const curY = lm[9].y;

        if (pinchDist < 0.42 || pct < 18) {
          // GRABBED / PINCHED -> SPIN hologram smoothly with hand movement!
          setExplode(0, 'HAND: GRABBED — SPIN!');
          if (lastHandX !== null) {
            rotY += (curX - lastHandX) * 6.5;
            rotX = Math.max(-1.15, Math.min(1.15, rotX + (curY - lastHandY) * 4.5));
          }
        } else {
          // UNFOLDING 5 FINGERS -> EXPLODE assembly!
          setExplode(pct, pct > 65 ? 'HAND: 5 FINGERS UNFOLDED — EXPLODE!' : `HAND: UNFOLDING — ${Math.round(pct)}%`);
          if (lastHandX !== null) {
            rotY += (curX - lastHandX) * 2.5;
          }
        }
        lastHandX = curX;
        lastHandY = curY;
      } else {
        lastLandmarks = null;
        lastHandX = null;
        lastHandY = null;
        if (camStream) setStatus('CAM LIVE — SHOW 1 HAND');
      }
    });
    $('trackerInfo').textContent = 'Hand Engine: MediaPipe Hands 21-Landmark Live. Pinch 🤏 to grab & spin, unfold 5 fingers 🖐🏻 to explode.';
    return true;
  }

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus('CAMERA BLOCKED IN PREVIEW');
      return;
    }
    try {
      stopCamera();
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      const vid = $('camVideo');
      vid.srcObject = camStream;
      vid.classList.toggle('rear', facingMode !== 'user');
      await vid.play();
      vid.classList.add('live');
      $('btnCam').classList.add('on');
      const ok = initMediaPipeHands();
      setStatus(ok ? 'CAM LIVE — SHOW 1 HAND' : 'CAM LIVE — LOADING HAND AI...');

      async function pump() {
        if (!camStream) return;
        if (!mpHands) initMediaPipeHands();
        if (mpHands && !mpSending && vid.readyState >= 2) {
          mpSending = true;
          try { await mpHands.send({ image: vid }); } catch {}
          mpSending = false;
        }
        trackRaf = requestAnimationFrame(pump);
      }
      pump();
    } catch {
      setStatus('TAP CAM & ALLOW CAMERA');
    }
  }

  function stopCamera() {
    if (trackRaf) { cancelAnimationFrame(trackRaf); trackRaf = null; }
    if (camStream) { camStream.getTracks().forEach(tr => tr.stop()); camStream = null; }
    lastLandmarks = null; lastHandX = null; lastHandY = null;
    $('camVideo').classList.remove('live');
    $('btnCam').classList.remove('on');
    setStatus('TAP CAM FOR HAND TRACKING');
  }

  // Voice commands (matching VOICE button in screenshot)
  function toggleVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { setStatus('VOICE NOT SUPPORTED HERE'); return; }
    if (voiceOn && speechRec) {
      voiceOn = false; speechRec.stop(); $('btnVoice').classList.remove('voice-on'); setStatus('VOICE OFF'); return;
    }
    speechRec = new SR();
    speechRec.continuous = true; speechRec.lang = 'en-US';
    speechRec.onresult = ev => {
      const phrase = ev.results[ev.results.length - 1][0].transcript.toLowerCase();
      if (phrase.includes('explode') || phrase.includes('open')) setExplode(100, 'VOICE: EXPLODE 100%');
      else if (phrase.includes('assemble') || phrase.includes('close')) setExplode(0, 'VOICE: ASSEMBLE 0%');
      else if (phrase.includes('gear')) selectModel('gearbox');
      else if (phrase.includes('turbo')) selectModel('turbo');
      else if (phrase.includes('engine') || phrase.includes('piston')) selectModel('engine');
      else if (phrase.includes('valve')) selectModel('valve');
      else if (phrase.includes('stop')) { autoSpin = false; setStatus('VOICE: SPIN PAUSED'); }
      else if (phrase.includes('spin')) { autoSpin = true; setStatus('VOICE: AUTO-SPIN'); }
    };
    speechRec.onend = () => { if (voiceOn) try { speechRec.start(); } catch {} };
    speechRec.start();
    voiceOn = true; $('btnVoice').classList.add('voice-on'); setStatus('VOICE LISTENING...');
  }

  // Full-Screen 3D Hologram + Volumetric Cone + Identical J.A.R.V.I.S. Hand Skeleton
  const cv = $('holoCanvas'), ctx = cv.getContext('2d');
  let W = 0, H = 0;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize, { passive: true });

  function project(x, y, z) {
    const cy = Math.cos(rotY), sy = Math.sin(rotY);
    const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
    const cx = Math.cos(rotX), sx = Math.sin(rotX);
    const y2 = y * cx - z1 * sx, z2 = y * sx + z1 * cx;
    const dist = 6.2 / zoom;
    const sc = (Math.min(W, H) * 0.66) / (dist + z2 + 3.2);
    return { x: W / 2 + x1 * sc, y: H * 0.44 - y2 * sc, z: z2 };
  }

  function drawJarvisHand() {
    if (!lastLandmarks) return;
    const pts = lastLandmarks.map(p => ({
      x: (facingMode === 'user' ? (1 - p.x) : p.x) * W,
      y: p.y * H
    }));
    const holoCenter = project(0, 0, 0);
    ctx.save();
    // Dashed orange tether from index fingertip (8) to hologram center (exact screenshot detail!)
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = 'rgba(255,174,52,0.82)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pts[8].x, pts[8].y);
    ctx.lineTo(holoCenter.x, holoCenter.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Glowing orange hand bones
    ctx.strokeStyle = '#ffae34';
    ctx.lineWidth = 2.6;
    ctx.shadowColor = 'rgba(255,174,52,0.85)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    HAND_CONNS.forEach(([a, b]) => {
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
    });
    ctx.stroke();

    // Cyan landmark joints
    ctx.shadowColor = '#5ce6ff';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#5ce6ff';
    pts.forEach(p => { ctx.beginPath(); ctx.arc(p.x, p.y, 4.2, 0, Math.PI * 2); ctx.fill(); });

    // Concentric glowing orange target reticle on index tip (8)
    const tip = pts[8];
    ctx.shadowColor = '#ffae34';
    ctx.strokeStyle = '#ffae34';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(tip.x, tip.y, 15 + Math.sin(t * 5) * 2, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(tip.x, tip.y, 26, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  function drawFrame() {
    t += 0.018;
    if (autoSpin && !drag && !lastLandmarks) rotY += 0.007;
    explodeCur += (explodeTarget - explodeCur) * 0.14;

    ctx.clearRect(0, 0, W, H);

    // Volumetric Cyan Projection Cone (matching screenshot)
    const baseY = H * 0.72;
    const cone = ctx.createLinearGradient(W * 0.5, baseY, W * 0.5, H * 0.12);
    cone.addColorStop(0, 'rgba(92,230,255,0.28)');
    cone.addColorStop(0.55, 'rgba(92,230,255,0.1)');
    cone.addColorStop(1, 'rgba(92,230,255,0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(W * 0.24, baseY);
    ctx.lineTo(W * 0.76, baseY);
    ctx.lineTo(W * 0.98, H * 0.1);
    ctx.lineTo(W * 0.02, H * 0.1);
    ctx.closePath();
    ctx.fill();

    // Elliptical holographic projector base ring
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(W * 0.5, baseY, W * 0.28, H * 0.055, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(92,230,255,0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(92,230,255,0.38)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Draw 3D mechanical assembly
    const originP = project(0, 0, 0);
    curModel.parts.forEach(part => {
      const dx = part.exp[0] * explodeCur, dy = part.exp[1] * explodeCur, dz = part.exp[2] * explodeCur;
      const pVerts = part.mesh.verts.map(([vx, vy, vz]) => project(vx + dx, vy + dy, vz + dz));

      if (explodeCur > 0.05 && (dx || dy || dz)) {
        const c = project(dx, dy, dz);
        ctx.save();
        ctx.setLineDash([4, 5]);
        ctx.strokeStyle = 'rgba(92,230,255,0.5)';
        ctx.beginPath(); ctx.moveTo(originP.x, originP.y); ctx.lineTo(c.x, c.y); ctx.stroke();
        ctx.restore();
      }

      if (renderMode !== 'wire' && part.mesh.faces.length) {
        ctx.fillStyle = part.color;
        ctx.globalAlpha = renderMode === 'xray' ? 0.1 : 0.22;
        part.mesh.faces.forEach(f => {
          ctx.beginPath();
          f.forEach((idx, k) => {
            const pt = pVerts[idx];
            if (k === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
          });
          ctx.closePath(); ctx.fill();
        });
      }

      ctx.globalAlpha = 0.96;
      ctx.strokeStyle = part.color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      part.mesh.edges.forEach(([a, b]) => {
        if (!pVerts[a] || !pVerts[b]) return;
        ctx.moveTo(pVerts[a].x, pVerts[a].y);
        ctx.lineTo(pVerts[b].x, pVerts[b].y);
      });
      ctx.stroke();

      if (explodeCur > 0.28) {
        const lbl = project(dx, dy + 0.42, dz);
        ctx.fillStyle = '#fff';
        ctx.font = '700 10px ui-monospace,monospace';
        ctx.textAlign = 'center';
        ctx.fillText(part.name, lbl.x, lbl.y);
      }
      ctx.globalAlpha = 1;
    });

    drawJarvisHand();
    requestAnimationFrame(drawFrame);
  }

  function selectModel(key) {
    if (!ASSEMBLIES[key]) return;
    curModel = ASSEMBLIES[key];
    document.querySelectorAll('[data-model]').forEach(x => x.classList.toggle('active', x.getAttribute('data-model') === key));
    setStatus('LOADED: ' + curModel.name);
  }

  // Custom CAD loader
  $('cadFile').addEventListener('change', e => {
    const f = e.target.files?.[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      const ext = f.name.split('.').pop().toLowerCase(), txt = String(rd.result || '');
      let parts = [];
      if (ext === 'step' || ext === 'stp') {
        const names = [...txt.matchAll(/PRODUCT\s*\(\s*'([^']+)'/gi)].map(m => m[1]).filter(Boolean).slice(0, 7);
        const list = names.length ? names : ['STEP Body 1', 'STEP Gear', 'STEP Flange', 'STEP Shaft'];
        const cols = ['#5ce6ff', '#ffae34', '#3ee5a0', '#ff6b7d', '#a78bfa', '#7dd3fc'];
        parts = list.map((nm, i) => {
          const ang = (i / list.length) * Math.PI * 2;
          return {
            name: nm.slice(0, 22), color: cols[i % cols.length],
            exp: [Math.cos(ang) * 1.65, (i % 2 ? 1.15 : -1.15), Math.sin(ang) * 1.65],
            mesh: i % 2 === 0 ? makeCylinder(0.58, 0.45, 16, Math.cos(ang) * 0.35, (i - 1.5) * 0.25, Math.sin(ang) * 0.35)
                              : makeRing(0.88, 0.55, 0.32, 18, Math.cos(ang) * 0.3, (i - 1.5) * 0.25, Math.sin(ang) * 0.3)
          };
        });
      } else {
        parts = ASSEMBLIES.gearbox.parts.map((p, i) => ({ ...p, name: i === 0 ? f.name.slice(0, 22) : p.name }));
      }
      curModel = { name: f.name.toUpperCase(), parts };
      setStatus('LOADED: ' + f.name.toUpperCase());
    };
    rd.readAsText(f);
  });

  // Orbit & Zoom
  cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    if (!drag) return;
    rotY += (e.clientX - drag.x) * 0.011;
    rotX = Math.max(-1.2, Math.min(1.2, rotX + (e.clientY - drag.y) * 0.011));
    drag = { x: e.clientX, y: e.clientY };
  });
  cv.addEventListener('pointerup', () => { drag = null; });
  cv.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(0.55, Math.min(2.1, zoom - e.deltaY * 0.001)); }, { passive: false });

  // Bindings
  $('btnCam').addEventListener('click', () => { if (camStream) stopCamera(); else startCamera(); });
  $('btnVoice').addEventListener('click', toggleVoice);
  $('btnGear').addEventListener('click', () => $('drawer').classList.toggle('open'));
  $('btnSpin').addEventListener('click', () => { autoSpin = !autoSpin; $('btnSpin').classList.toggle('on', autoSpin); });
  $('btnFlip').addEventListener('click', () => { facingMode = facingMode === 'user' ? 'environment' : 'user'; if (camStream) startCamera(); });
  $('btnSnap').addEventListener('click', () => {
    const a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = 'jarvis-hologram.png'; a.click();
  });
  document.querySelectorAll('[data-mode]').forEach(b => {
    b.addEventListener('click', () => {
      document.querySelectorAll('[data-mode]').forEach(x => x.classList.remove('on'));
      b.classList.add('on'); renderMode = b.getAttribute('data-mode');
    });
  });
  document.querySelectorAll('[data-model]').forEach(b => b.addEventListener('click', () => selectModel(b.getAttribute('data-model'))));
  $('explodeSlider').addEventListener('input', e => setExplode(e.target.value));

  let holdInt = null, held = false;
  $('btnExplodeOrb').addEventListener('pointerdown', () => {
    held = false;
    holdInt = setInterval(() => { held = true; setExplode(Math.min(100, explodeTarget * 100 + 8), 'EXPLODING ASSEMBLY...'); }, 45);
  });
  function endOrb() {
    if (holdInt) { clearInterval(holdInt); holdInt = null; }
    if (!held) setExplode(explodeTarget > 0.5 ? 0 : 100, explodeTarget > 0.5 ? 'ASSEMBLED (0%)' : 'EXPLODED (100%)');
  }
  $('btnExplodeOrb').addEventListener('pointerup', endOrb);
  $('btnExplodeOrb').addEventListener('pointerleave', () => { if (holdInt) { clearInterval(holdInt); holdInt = null; } });

  // Auto-start camera + MediaPipe Hands immediately (just like J.A.R.V.I.S.)
  drawFrame();
  startCamera();
})();
