(function () {
  const KEY = 'cnc_ai_command_v4';
  const MACHINES = ['Trumpf Laser 3030', 'CO2 Laser 2kW', 'TruPunch 3000', 'Press Brake 120T'];
  const ALARMS = {
    'E-1042': { name: 'Laser head capacitive drift', sub: 'Optics / Z-Axis', part: 'Ceramic nozzle ring + 1.5mm copper nozzle' },
    'E-2107': { name: 'Assist gas pressure drop', sub: 'Pneumatics / N2-O2', part: 'Proportional gas valve seal + inline 5µm filter' },
    'E-3301': { name: 'Punch tool wear / tonnage spike', sub: 'Tooling / Hydraulic', part: 'Resharpened punch die + stripper spring kit' },
    'E-4410': { name: 'Sheet jam / clamp sensor fault', sub: 'Material Handling', part: 'Inductive proximity sensor (M12 PNP)' },
    'E-5522': { name: 'Servo axis overload', sub: 'Drive / Ballscrew', part: 'Y-axis ballscrew grease cartridge + encoder cable' },
    'E-6604': { name: 'Chiller coolant temp high', sub: 'Thermal / Chiller', part: 'De-ionized coolant filter + condenser coil flush' }
  };
  const COST_PER_MIN_EGP = 42;

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let events = [];
  let selectedMachine = 'ALL';
  let simTimer = null;
  let lastDiagnosis = null;

  function nowStr(offsetMin = 0) {
    const d = new Date(Date.now() - offsetMin * 60000);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function makePreset(type) {
    if (type === 'laser') return [
      { id: 1, t: nowStr(95), machine: 'Trumpf Laser 3030', alarm: 'E-2107', down: 4, cycle: 43.2, temp: 24.5, vib: 1.8, src: 'preset' },
      { id: 2, t: nowStr(74), machine: 'Trumpf Laser 3030', alarm: 'E-1042', down: 9, cycle: 45.8, temp: 26.2, vib: 2.4, src: 'preset' },
      { id: 3, t: nowStr(58), machine: 'CO2 Laser 2kW', alarm: 'E-6604', down: 6, cycle: 51.0, temp: 31.4, vib: 1.6, src: 'preset' },
      { id: 4, t: nowStr(41), machine: 'Trumpf Laser 3030', alarm: 'E-1042', down: 14, cycle: 48.1, temp: 28.0, vib: 3.1, src: 'preset' },
      { id: 5, t: nowStr(28), machine: 'Trumpf Laser 3030', alarm: 'E-2107', down: 11, cycle: 49.5, temp: 29.1, vib: 3.4, src: 'preset' },
      { id: 6, t: nowStr(19), machine: 'TruPunch 3000', alarm: 'E-3301', down: 5, cycle: 34.0, temp: 27.2, vib: 2.2, src: 'preset' },
      { id: 7, t: nowStr(11), machine: 'Trumpf Laser 3030', alarm: 'E-1042', down: 22, cycle: 53.4, temp: 31.8, vib: 4.3, src: 'preset' },
      { id: 8, t: nowStr(4),  machine: 'Trumpf Laser 3030', alarm: 'E-1042', down: 18, cycle: 55.2, temp: 33.0, vib: 4.8, src: 'preset' }
    ];
    if (type === 'chiller') return [
      { id: 1, t: nowStr(80), machine: 'CO2 Laser 2kW', alarm: 'E-6604', down: 5, cycle: 48.0, temp: 32.5, vib: 1.7, src: 'preset' },
      { id: 2, t: nowStr(60), machine: 'CO2 Laser 2kW', alarm: 'E-6604', down: 10, cycle: 50.2, temp: 35.8, vib: 1.9, src: 'preset' },
      { id: 3, t: nowStr(38), machine: 'CO2 Laser 2kW', alarm: 'E-6604', down: 16, cycle: 52.1, temp: 38.9, vib: 2.1, src: 'preset' },
      { id: 4, t: nowStr(21), machine: 'Trumpf Laser 3030', alarm: 'E-2107', down: 4, cycle: 42.0, temp: 24.0, vib: 1.5, src: 'preset' },
      { id: 5, t: nowStr(9),  machine: 'CO2 Laser 2kW', alarm: 'E-6604', down: 24, cycle: 55.6, temp: 41.7, vib: 2.5, src: 'preset' }
    ];
    if (type === 'servo') return [
      { id: 1, t: nowStr(90), machine: 'Press Brake 120T', alarm: 'E-5522', down: 7, cycle: 28.4, temp: 36.0, vib: 3.1, src: 'preset' },
      { id: 2, t: nowStr(65), machine: 'Press Brake 120T', alarm: 'E-5522', down: 12, cycle: 30.8, temp: 39.2, vib: 4.0, src: 'preset' },
      { id: 3, t: nowStr(44), machine: 'TruPunch 3000', alarm: 'E-4410', down: 6, cycle: 35.1, temp: 29.0, vib: 2.3, src: 'preset' },
      { id: 4, t: nowStr(25), machine: 'Press Brake 120T', alarm: 'E-5522', down: 19, cycle: 33.6, temp: 43.5, vib: 5.2, src: 'preset' },
      { id: 5, t: nowStr(8),  machine: 'Press Brake 120T', alarm: 'E-5522', down: 21, cycle: 35.9, temp: 46.1, vib: 5.9, src: 'preset' }
    ];
    return [
      { id: 1, t: nowStr(60), machine: 'Trumpf Laser 3030', alarm: 'E-2107', down: 2, cycle: 41.2, temp: 23.1, vib: 1.3, src: 'preset' },
      { id: 2, t: nowStr(30), machine: 'TruPunch 3000', alarm: 'E-4410', down: 3, cycle: 32.8, temp: 25.4, vib: 1.6, src: 'preset' }
    ];
  }

  function save() { try { localStorage.setItem(KEY, JSON.stringify(events)); } catch {} }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { const p = JSON.parse(raw); if (Array.isArray(p) && p.length) { events = p; return; } }
    } catch {}
    events = makePreset('laser');
  }

  function filteredEvents() {
    return selectedMachine === 'ALL' ? events : events.filter(e => e.machine === selectedMachine);
  }

  function computeMachineStats(m) {
    const list = m === 'ALL' ? events : events.filter(e => e.machine === m);
    const win = list.slice(-20);
    const down = list.reduce((a, b) => a + (Number(b.down) || 0), 0);
    const counts = {};
    win.forEach(e => { counts[e.alarm] = (counts[e.alarm] || 0) + 1; });
    const topEntry = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || null;
    const maxTemp = win.reduce((mx, e) => Math.max(mx, Number(e.temp) || 0), 0);
    const maxVib = win.reduce((mx, e) => Math.max(mx, Number(e.vib) || 0), 0);
    let cycleDrift = 0;
    if (win.length >= 3) {
      const first = win[0].cycle || 40, last = win[win.length - 1].cycle || 40;
      cycleDrift = first > 0 ? ((last - first) / first) * 100 : 0;
    }
    let risk = Math.min(100,
      win.length * 7 +
      (topEntry ? Math.max(0, topEntry[1] - 1) * 15 : 0) +
      Math.min(28, down * 0.45) +
      (maxTemp > 36 ? (maxTemp - 36) * 3 : 0) +
      (maxVib > 3.5 ? (maxVib - 3.5) * 8 : 0) +
      (cycleDrift > 10 ? 12 : 0)
    );
    risk = Math.round(risk);
    const health = Math.max(12, 100 - risk);
    const status = risk >= 65 ? 'critical' : risk >= 35 ? 'warning' : 'healthy';
    const rul = status === 'critical' ? Math.max(2, Math.round((100 - risk) * 0.4)) : status === 'warning' ? Math.round((100 - risk) * 1.1) : 168;
    return { count: list.length, winCount: win.length, down: Math.round(down * 10) / 10, topEntry, maxTemp, maxVib, cycleDrift: Math.round(cycleDrift * 10) / 10, risk, health, status, rul };
  }

  function buildLocalDiagnosis(m, symptom) {
    const st = computeMachineStats(m);
    const list = m === 'ALL' ? events : events.filter(e => e.machine === m);
    const code = st.topEntry ? st.topEntry[0] : 'E-1042';
    const info = ALARMS[code] || { name: 'Recurring CNC fault', sub: 'Control / Mechanical', part: 'Inspection kit' };
    const targetName = m === 'ALL' ? (list[list.length - 1]?.machine || 'CNC Fleet') : m;

    if (list.length === 0) {
      return {
        source: 'AI Predictive Engine',
        headline: 'Fleet Nominal — No Active Fault Signatures',
        severity: 'healthy',
        confidence: 96,
        predicted_failure_mode: 'No imminent fault detected',
        estimated_rul_hours: 240,
        downtime_risk_min: 0,
        summary: 'All monitored CNC axes, chiller loops, and assist-gas circuits are operating within baseline tolerances. Load a scenario or log machine events to trigger predictive root-cause analysis.',
        root_causes: [{ cause: 'Baseline operation within SPC limits', probability: 96, evidence: '0 recent alarms logged in active window.' }],
        technician_steps: [{ step: 'Continue routine shift start nozzle & lens cleanliness check', eta_min: 5, safety: 'Standard PPE' }],
        spare_parts: ['Standard shift consumable kit'],
        pm_work_order: { priority: 'P3 Scheduled PM', interval: 'Weekly', check_item: 'Verify chiller conductivity and assist-gas dew point' }
      };
    }

    const symNote = symptom.trim() ? ` Operator notes ("${symptom.trim().slice(0, 90)}") further reinforce this failure path.` : '';
    const map = {
      'E-1042': {
        headline: `Capacitive Height-Sensor Drift & Nozzle Collision Cascade on ${targetName}`,
        mode: 'Protective window thermal lensing + warped ceramic sensor ring',
        causes: [
          { cause: 'Spatter-contaminated ceramic ring causing capacitive Z-height drift', probability: 68, evidence: `${st.topEntry?.[1] || 1}× E-1042 alarms with cycle time creeping +${Math.max(0, st.cycleDrift)}%` },
          { cause: 'Protective glass / focus lens thermal shift elevating piercing dwell', probability: 22, evidence: `Peak head/chiller temp ${st.maxTemp || 28}°C and rising downtime per stop` },
          { cause: 'Low assist-gas flow causing blowback spatter onto nozzle tip', probability: 10, evidence: 'Correlated E-2107 gas drop events in same shift window' }
        ],
        steps: [
          { step: 'Engage LOTO, remove nozzle & ceramic sensor ring, inspect for hairline cracks or slag', eta_min: 10, safety: 'Laser interlock OFF + Key switch removed' },
          { step: 'Inspect & clean/replace protective glass; verify beam centering with tape shot', eta_min: 15, safety: 'Class 4 laser goggles required for alignment' },
          { step: 'Run capacitive sensor calibration routine and verify N2/O2 regulator dynamic pressure', eta_min: 12, safety: 'Bleed assist gas line before filter swap' }
        ],
        parts: ['Ceramic sensor ring (OEM)', '1.5 mm double-chrome copper nozzle', 'Protective quartz window', 'Inline 5 µm gas filter'],
        pm: { priority: st.risk >= 65 ? 'P1 Immediate' : 'P2 Next Shift', interval: 'Every 40 cutting hours', check_item: 'Log capacitive calibration curve & inspect protective window under angled LED' }
      },
      'E-6604': {
        headline: `Chiller Thermal Runaway & Resonator Dew-Point Risk on ${targetName}`,
        mode: 'Fouled condenser coil or degraded DI water flow causing thermal trip',
        causes: [
          { cause: 'Clogged chiller air condenser fins / ambient heat load', probability: 64, evidence: `Coolant temperature climbed to ${st.maxTemp || 39}°C with ${st.topEntry?.[1] || 1}× E-6604 trips` },
          { cause: 'Restricted DI coolant filter cartridge reducing flow rate', probability: 26, evidence: 'Progressive downtime increase per thermal trip' },
          { cause: 'Chiller circulation pump impeller wear or low refrigerant charge', probability: 10, evidence: 'Elevated vibration / recovery lag after reset' }
        ],
        steps: [
          { step: 'Blow out chiller condenser fins with dry compressed air and verify fan RPM', eta_min: 15, safety: 'Isolate chiller breaker before opening grille' },
          { step: 'Check DI water conductivity (<10 µS/cm) and replace 5 µm sediment cartridge', eta_min: 20, safety: 'Depressurize coolant loop' },
          { step: 'Verify flow switch setpoint and log delta-T across laser source inlet/outlet', eta_min: 10, safety: 'Confirm no leaks before high-voltage enable' }
        ],
        parts: ['5 µm DI water filter cartridge', 'De-ionized coolant (20L)', 'Condenser intake mesh pre-filter'],
        pm: { priority: 'P1 Immediate', interval: 'Bi-weekly in summer / Monthly', check_item: 'Clean chiller intake screens & record coolant conductivity + delta-T' }
      },
      'E-5522': {
        headline: `Axis Servo Overload & Mechanical Binding on ${targetName}`,
        mode: 'Starved ballscrew lubrication or gib misalignment driving servo current spike',
        causes: [
          { cause: 'Ballscrew / linear guide dry-running increasing friction torque', probability: 62, evidence: `Vibration hit ${st.maxVib || 5.2} mm/s and temp ${st.maxTemp || 44}°C alongside ${st.topEntry?.[1] || 1}× E-5522` },
          { cause: 'Hydraulic proportional valve lag or ram parallelism drift', probability: 25, evidence: `Cycle time slowed by +${Math.max(0, st.cycleDrift)}% over recent strokes` },
          { cause: 'Servo drive heatsink dust buildup / encoder feedback noise', probability: 13, evidence: 'Repeated overload trips under sustained load' }
        ],
        steps: [
          { step: 'Inspect auto-lube manifold pressure and purge Y1/Y2 guideway grease lines', eta_min: 20, safety: 'Support ram on mechanical safety blocks + LOTO' },
          { step: 'Compare Y1 vs Y2 servo torque trace in CNC diagnostics during empty stroke', eta_min: 15, safety: 'Keep hands clear of die space; slow jog mode only' },
          { step: 'Check servo cabinet cooling fans and tighten motor power/encoder connectors', eta_min: 15, safety: 'Wait 5 min for DC bus capacitor discharge' }
        ],
        parts: ['NLGI-2 lithium complex grease cartridge', 'Cabinet filter mat', 'Encoder shielded cable (spare)'],
        pm: { priority: 'P1 Immediate', interval: 'Every 250 operating hours', check_item: 'Benchmark peak servo torque % at 100% rapid and inspect guideway film' }
      }
    };

    const tpl = map[code] || {
      headline: `Recurring ${code} (${info.name}) Anomaly on ${targetName}`,
      mode: `${info.sub} degradation with escalating downtime`,
      causes: [
        { cause: `${info.name} recurring in ${info.sub}`, probability: 66, evidence: `${st.topEntry?.[1] || 1}× ${code} events totaling ${st.down} min downtime` },
        { cause: 'Sensor drift or loose interconnect under vibration', probability: 24, evidence: `Peak vibration ${st.maxVib || 2.5} mm/s` },
        { cause: 'Preventive maintenance interval overdue', probability: 10, evidence: 'Pattern repeated across active 20-event window' }
      ],
      steps: [
        { step: `Inspect ${info.sub} assembly and clear fault source for ${code}`, eta_min: 15, safety: 'Apply LOTO before mechanical access' },
        { step: `Test sensor/actuator response and replace worn ${info.part}`, eta_min: 20, safety: 'Verify zero stored energy' },
        { step: 'Run 10-cycle validation test and confirm cycle time returns to baseline', eta_min: 10, safety: 'Guards closed' }
      ],
      parts: [info.part, 'Contact cleaner & torque seal'],
      pm: { priority: st.risk >= 65 ? 'P1 Immediate' : 'P2 Next Shift', interval: 'Every 100 operating hours', check_item: `Add ${code} early-warning check to operator TPM sheet` }
    };

    return {
      source: 'AI Predictive Engine',
      headline: tpl.headline,
      severity: st.status,
      confidence: Math.min(97, 74 + Math.min(20, list.length * 3)),
      predicted_failure_mode: tpl.mode,
      estimated_rul_hours: st.rul,
      downtime_risk_min: Math.round(st.down * 1.8 + (st.risk >= 65 ? 90 : 30)),
      summary: `AI detected ${st.winCount} fault events (${st.down} min downtime, risk ${st.risk}/100) dominated by ${code} (${info.name}). Left unaddressed, predicted unplanned stop within ~${st.rul} operating hours.${symNote}`,
      root_causes: tpl.causes,
      technician_steps: tpl.steps,
      spare_parts: tpl.parts,
      pm_work_order: tpl.pm
    };
  }

  function renderDiagnosis(d, sourceLabel) {
    lastDiagnosis = d;
    const sevCls = d.severity === 'critical' ? 'bad' : d.severity === 'warning' ? 'warn' : 'ok';
    const sevTxt = d.severity === 'critical' ? 'CRITICAL RISK' : d.severity === 'warning' ? 'WATCH / PM SOON' : 'HEALTHY';
    $('aiResults').innerHTML = `
      <div class="ai-box span2">
        <div class="verdict-head">
          <div>
            <h3>AI Diagnosis · ${esc(sourceLabel || d.source || 'AI Engine')}</h3>
            <p class="verdict-title">${esc(d.headline)}</p>
          </div>
          <span class="badge ${sevCls}">${sevTxt} · ${esc(d.confidence)}% CONFIDENCE</span>
        </div>
        <p style="margin:6px 0 0;color:var(--muted);font-size:.89rem">${esc(d.summary)}</p>
        <div class="verdict-kpis">
          <div class="vk"><span>Predicted Failure Mode</span><strong style="font-size:.88rem">${esc(d.predicted_failure_mode)}</strong></div>
          <div class="vk"><span>Est. Remaining Useful Life</span><strong style="color:${d.estimated_rul_hours < 24 ? 'var(--bad)' : 'var(--ok)'}">${esc(d.estimated_rul_hours)} hrs</strong></div>
          <div class="vk"><span>Unplanned Downtime Avoided</span><strong style="color:var(--accent)">${esc(d.downtime_risk_min)} min (~EGP ${(Number(d.downtime_risk_min || 0) * COST_PER_MIN_EGP).toLocaleString()})</strong></div>
        </div>
      </div>

      <div class="ai-box">
        <h3>Ranked Root Causes</h3>
        ${(d.root_causes || []).map(c => `
          <div class="cause-item">
            <div class="cause-top"><span>${esc(c.cause)}</span><span style="color:var(--accent)">${esc(c.probability)}%</span></div>
            <div class="cause-bar"><div class="cause-fill" style="width:${Math.min(100, Number(c.probability) || 0)}%"></div></div>
            <div class="cause-ev">${esc(c.evidence)}</div>
          </div>
        `).join('')}
        <h3 style="margin-top:14px">Recommended Spare Parts</h3>
        <div class="parts-wrap">${(d.spare_parts || []).map(p => `<span class="part-tag">${esc(p)}</span>`).join('')}</div>
        ${d.pm_work_order ? `<div class="pm-card"><b>PM Work Order · ${esc(d.pm_work_order.priority)}</b><br>Interval: ${esc(d.pm_work_order.interval)} · ${esc(d.pm_work_order.check_item)}</div>` : ''}
      </div>

      <div class="ai-box">
        <h3>Interactive Technician Playbook</h3>
        <ul class="step-list">
          ${(d.technician_steps || []).map((s, idx) => `
            <li class="step-item">
              <input type="checkbox" id="st_${idx}">
              <label for="st_${idx}" style="display:block;color:var(--text);font-weight:500;cursor:pointer">
                <span>${esc(s.step)} <span class="pill" style="margin-left:4px">${esc(s.eta_min || 10)} min</span></span>
                ${s.safety ? `<span class="step-meta">⚠ ${esc(s.safety)}</span>` : ''}
              </label>
            </li>
          `).join('')}
        </ul>
      </div>
    `;
    $('aiResults').querySelectorAll('.step-item input[type=checkbox]').forEach(cb => {
      cb.addEventListener('change', () => cb.closest('.step-item').classList.toggle('done', cb.checked));
    });
  }

  async function runAIDiagnosis(useLiveApi) {
    const btn = $('btnRunAI');
    const m = selectedMachine;
    const symptom = $('aiSymptom').value || '';
    const st = computeMachineStats(m);
    const evs = filteredEvents().slice(-25);

    if (!useLiveApi) {
      renderDiagnosis(buildLocalDiagnosis(m, symptom), 'Predictive AI Engine');
      return;
    }

    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Analyzing...';
    try {
      const r = await fetch('/api/cnc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ machine: m === 'ALL' ? 'All CNC Fleet' : m, symptom, stats: st, events: evs })
      });
      if (!r.ok) throw new Error('API unavailable');
      const j = await r.json();
      if (j && j.ok && j.diagnosis) {
        $('aiModeBadge').textContent = 'Live AI · Interfaze Connected';
        renderDiagnosis(j.diagnosis, 'Live Interfaze AI');
        return;
      }
      throw new Error('Bad payload');
    } catch {
      renderDiagnosis(buildLocalDiagnosis(m, symptom), 'Predictive AI Engine (Local)');
    } finally {
      btn.disabled = false;
      btn.textContent = '✦ Run AI Diagnosis';
    }
  }

  function renderFleet() {
    $('fleetGrid').innerHTML = MACHINES.map(m => {
      const st = computeMachineStats(m);
      const col = st.status === 'critical' ? '#ff6b7d' : st.status === 'warning' ? '#ffbe5c' : '#3ee5a0';
      const r = 20, circ = 2 * Math.PI * r, off = circ * (1 - st.health / 100);
      const pillCls = st.status === 'critical' ? 'bad' : st.status === 'warning' ? 'possible' : 'ok';
      return `
        <div class="m-card ${selectedMachine === m ? 'selected' : ''}" data-machine="${esc(m)}">
          <div class="m-top">
            <span class="m-name">${esc(m)}</span>
            <span class="pill ${pillCls}">${st.status.toUpperCase()}</span>
          </div>
          <div class="m-ring-row">
            <div class="ring-wrap">
              <svg viewBox="0 0 48 48">
                <circle cx="24" cy="24" r="${r}" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="5"/>
                <circle cx="24" cy="24" r="${r}" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/>
              </svg>
              <div class="ring-val">${st.health}%</div>
            </div>
            <div class="m-meta">
              Faults: <b>${st.count}</b> · Down: <b>${st.down}m</b><br>
              Top: <b>${st.topEntry ? esc(st.topEntry[0]) : 'None'}</b><br>
              RUL: <b style="color:${col}">~${st.rul} hrs</b>
            </div>
          </div>
          <div class="m-foot">
            <span>Temp ${st.maxTemp ? st.maxTemp.toFixed(1) + '°C' : '—'}</span>
            <span>Vib ${st.maxVib ? st.maxVib.toFixed(1) + ' mm/s' : '—'}</span>
          </div>
        </div>
      `;
    }).join('');
    $('fleetGrid').querySelectorAll('.m-card').forEach(el => {
      el.addEventListener('click', () => {
        const m = el.getAttribute('data-machine');
        selectedMachine = selectedMachine === m ? 'ALL' : m;
        renderAll(false);
      });
    });
  }

  function renderKPIsAndAlerts() {
    const st = computeMachineStats(selectedMachine);
    $('activeMachineLabel').textContent = selectedMachine === 'ALL' ? 'All CNC Fleet' : selectedMachine;
    $('kActive').textContent = st.winCount;
    $('kTotal').textContent = st.count;
    $('kScore').textContent = st.risk;
    $('kRisk').textContent = st.status === 'critical' ? 'Critical' : st.status === 'warning' ? 'Elevated' : 'Low';
    $('kRiskCard').className = 'card kpi ' + (st.status === 'critical' ? 'risk-high' : st.status === 'warning' ? 'risk-medium' : 'risk-low');
    $('kTop').textContent = st.topEntry ? st.topEntry[0] : '—';
    $('kTopSub').textContent = st.topEntry ? `${st.topEntry[1]}× · ${ALARMS[st.topEntry[0]]?.name || 'Recurring'}` : 'no faults in window';
    $('kDown').textContent = st.down + ' min';
    $('kDownSub').textContent = 'Est. cost impact: EGP ' + Math.round(st.down * COST_PER_MIN_EGP).toLocaleString();

    const alerts = [];
    if (st.risk >= 65) alerts.push({ cls: 'high', t: `Predicted Failure Imminent (${st.risk}/100)`, m: `Est. RUL ~${st.rul} hrs. Run AI Diagnosis and schedule P1 intervention.` });
    if (st.topEntry && st.topEntry[1] >= 2) alerts.push({ cls: st.topEntry[1] >= 3 ? 'high' : 'medium', t: `Recurrence Cluster: ${st.topEntry[0]} (${st.topEntry[1]}×)`, m: ALARMS[st.topEntry[0]]?.name || 'Repeated alarm code in active window.' });
    if (st.maxTemp >= 36) alerts.push({ cls: st.maxTemp >= 40 ? 'high' : 'medium', t: `Thermal Excursion (${st.maxTemp.toFixed(1)}°C)`, m: 'Exceeds 36°C threshold — inspect chiller & cooling loop.' });
    if (st.maxVib >= 3.5) alerts.push({ cls: st.maxVib >= 4.5 ? 'high' : 'medium', t: `Vibration Spike (${st.maxVib.toFixed(1)} mm/s)`, m: 'Exceeds ISO 10816 warning band — check axis lubrication & fasteners.' });
    if (st.cycleDrift >= 10) alerts.push({ cls: 'medium', t: `Cycle-Time Drift (+${st.cycleDrift}%)`, m: 'Progressive slowdown indicates tool/nozzle wear or feed-rate throttling.' });
    if (!alerts.length) alerts.push({ cls: '', t: 'All Parameters Nominal', m: 'No active anomaly thresholds triggered.' });

    $('alertsList').innerHTML = alerts.map(a => `<li class="alert ${a.cls}"><span class="t">${esc(a.t)}</span><span class="m">${esc(a.m)}</span></li>`).join('');
  }

  function setupCanvas(id) {
    const cv = $(id);
    const rect = cv.parentElement.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width)), h = 220;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function drawCharts() {
    const list = filteredEvents();
    // 1. Trend area chart
    {
      const { ctx, w, h } = setupCanvas('cTime');
      const pad = { l: 34, r: 14, t: 18, b: 26 };
      if (!list.length) {
        ctx.fillStyle = 'rgba(203,218,242,0.55)'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('No events yet', w / 2, h / 2);
      } else {
        const pts = list.slice(-14).map((e, i) => ({ x: i, y: Number(e.down) || 0, bad: (Number(e.down) || 0) >= 15 }));
        const maxY = Math.max(20, ...pts.map(p => p.y)) * 1.15;
        const X = i => pad.l + (pts.length === 1 ? (w - pad.l - pad.r) / 2 : (i / (pts.length - 1)) * (w - pad.l - pad.r));
        const Y = v => h - pad.b - (v / maxY) * (h - pad.t - pad.b);
        ctx.strokeStyle = 'rgba(168,205,255,0.14)'; ctx.fillStyle = 'rgba(203,218,242,0.68)'; ctx.font = '10px sans-serif'; ctx.textAlign = 'right';
        for (let g = 0; g <= 3; g++) {
          const val = (maxY / 3) * g, yy = Y(val);
          ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(w - pad.r, yy); ctx.stroke();
          ctx.fillText(Math.round(val) + 'm', pad.l - 5, yy + 3);
        }
        const grad = ctx.createLinearGradient(0, pad.t, 0, h - pad.b);
        grad.addColorStop(0, 'rgba(102,200,255,0.36)'); grad.addColorStop(1, 'rgba(102,200,255,0.01)');
        ctx.beginPath();
        pts.forEach((p, i) => { if (i === 0) ctx.moveTo(X(i), Y(p.y)); else ctx.lineTo(X(i), Y(p.y)); });
        ctx.lineTo(X(pts.length - 1), h - pad.b); ctx.lineTo(X(0), h - pad.b); ctx.closePath();
        ctx.fillStyle = grad; ctx.fill();
        ctx.beginPath();
        pts.forEach((p, i) => { if (i === 0) ctx.moveTo(X(i), Y(p.y)); else ctx.lineTo(X(i), Y(p.y)); });
        ctx.strokeStyle = '#66c8ff'; ctx.lineWidth = 2.2; ctx.stroke();
        pts.forEach((p, i) => {
          ctx.beginPath(); ctx.arc(X(i), Y(p.y), 3.6, 0, Math.PI * 2);
          ctx.fillStyle = p.bad ? '#ff6b7d' : '#3ee5a0'; ctx.fill();
        });
      }
    }
    // 2. Downtime by Machine
    {
      const { ctx, w, h } = setupCanvas('cMachine');
      const totals = MACHINES.map(m => ({ label: m.replace('Trumpf ', '').replace('Press ', ''), v: events.filter(e => e.machine === m).reduce((a, b) => a + (Number(b.down) || 0), 0) }));
      const maxV = Math.max(10, ...totals.map(t => t.v));
      const rowH = (h - 24) / totals.length;
      totals.forEach((t, i) => {
        const y = 14 + i * rowH;
        ctx.fillStyle = 'rgba(203,218,242,0.82)'; ctx.font = '11px sans-serif'; ctx.textAlign = 'left';
        ctx.fillText(t.label, 8, y + 12);
        const bw = Math.max(4, (t.v / maxV) * (w - 86));
        const grad = ctx.createLinearGradient(8, 0, 8 + bw, 0);
        grad.addColorStop(0, '#2588ff'); grad.addColorStop(1, t.v > 45 ? '#ff6b7d' : '#66c8ff');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.roundRect(8, y + 18, bw, 12, 6); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.textAlign = 'right';
        ctx.fillText(Math.round(t.v) + 'm', w - 8, y + 28);
      });
    }
    // 3. Alarm Pareto
    {
      const { ctx, w, h } = setupCanvas('cAlarms');
      const map = {};
      list.forEach(e => { map[e.alarm] = (map[e.alarm] || 0) + 1; });
      const top = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 5);
      if (!top.length) {
        ctx.fillStyle = 'rgba(203,218,242,0.55)'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('No alarms logged', w / 2, h / 2);
      } else {
        const maxV = Math.max(1, top[0][1]);
        const rowH = (h - 20) / top.length;
        top.forEach(([code, cnt], i) => {
          const y = 12 + i * rowH;
          ctx.fillStyle = '#fff'; ctx.font = 'bold 11px monospace'; ctx.textAlign = 'left';
          ctx.fillText(code, 8, y + 14);
          ctx.fillStyle = 'rgba(203,218,242,0.65)'; ctx.font = '10px sans-serif';
          ctx.fillText((ALARMS[code]?.name || '').slice(0, 26), 64, y + 14);
          const bw = Math.max(8, (cnt / maxV) * (w - 60));
          ctx.fillStyle = i === 0 ? '#ff6b7d' : '#66c8ff';
          ctx.beginPath(); ctx.roundRect(8, y + 20, bw, 10, 5); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.textAlign = 'right'; ctx.font = 'bold 11px sans-serif';
          ctx.fillText(cnt + '×', w - 8, y + 29);
        });
      }
    }
  }

  function renderTable() {
    const list = filteredEvents().slice().reverse();
    $('histCount').textContent = list.length + ' event' + (list.length === 1 ? '' : 's');
    $('tbody').innerHTML = list.length ? list.map((e, idx) => `
      <tr>
        <td>${list.length - idx}</td>
        <td class="mono">${esc(e.t)}</td>
        <td>${esc(e.machine)}</td>
        <td><b>${esc(e.alarm)}</b> <span class="small muted">${esc(ALARMS[e.alarm]?.name || '')}</span></td>
        <td class="num">${esc(e.down)} min</td>
        <td class="num">${esc(e.cycle)} s</td>
        <td class="mono small">${e.temp ? e.temp + '°C' : '—'} / ${e.vib ? e.vib + ' mm/s' : '—'}</td>
        <td><span class="pill ${e.src === 'manual' ? 'manual' : 'sim'}">${esc(e.src)}</span></td>
        <td><button type="button" class="ghost sm" data-del="${e.id}">×</button></td>
      </tr>
    `).join('') : '<tr><td colspan="9" class="empty">No events logged for this selection.</td></tr>';
    $('tbody').querySelectorAll('[data-del]').forEach(b => {
      b.addEventListener('click', () => {
        const id = Number(b.getAttribute('data-del'));
        events = events.filter(x => x.id !== id);
        save(); renderAll(false);
      });
    });
  }

  function renderAll(triggerLiveApi = false) {
    renderFleet();
    renderKPIsAndAlerts();
    drawCharts();
    renderTable();
    runAIDiagnosis(triggerLiveApi);
  }

  function addSimEvent() {
    const m = selectedMachine === 'ALL' ? MACHINES[Math.floor(Math.random() * MACHINES.length)] : selectedMachine;
    const codes = Object.keys(ALARMS);
    const code = codes[Math.floor(Math.random() * codes.length)];
    events.push({
      id: Date.now() + Math.random(),
      t: nowStr(),
      machine: m,
      alarm: code,
      down: Math.round((3 + Math.random() * 18) * 2) / 2,
      cycle: Math.round((30 + Math.random() * 25) * 10) / 10,
      temp: Math.round((24 + Math.random() * 19) * 10) / 10,
      vib: Math.round((1.4 + Math.random() * 4.2) * 10) / 10,
      src: 'sim'
    });
    save(); renderAll(false);
  }

  // Event bindings
  document.querySelectorAll('[data-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-preset]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      events = makePreset(btn.getAttribute('data-preset'));
      selectedMachine = 'ALL';
      save(); renderAll(false);
    });
  });

  $('btnAllFleet').addEventListener('click', () => { selectedMachine = 'ALL'; renderAll(false); });
  $('btnRunAI').addEventListener('click', () => runAIDiagnosis(true));
  $('btnPrintPM').addEventListener('click', () => window.print());
  $('btnOne').addEventListener('click', addSimEvent);
  $('btnSim').addEventListener('click', () => {
    if (simTimer) { clearInterval(simTimer); simTimer = null; $('btnSim').textContent = '▶ Start Live Stream'; }
    else { addSimEvent(); simTimer = setInterval(addSimEvent, 2600); $('btnSim').textContent = '⏸ Stop Live Stream'; }
  });
  $('btnClear').addEventListener('click', () => { events = []; save(); renderAll(false); });
  $('btnExport').addEventListener('click', () => {
    const rows = [['time', 'machine', 'alarm', 'downtime_min', 'cycle_s', 'temp_c', 'vib_mms', 'source']].concat(
      events.map(e => [e.t, e.machine, e.alarm, e.down, e.cycle, e.temp || '', e.vib || '', e.src])
    );
    const blob = new Blob([rows.map(r => r.map(x => '"' + String(x).replace(/"/g, '""') + '"').join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cnc-fault-log.csv'; a.click();
  });

  $('csvUpload').addEventListener('change', ev => {
    const f = ev.target.files?.[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      const lines = String(rd.result || '').trim().split(/\r?\n/);
      if (lines.length < 2) return;
      const parsed = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map(s => s.replace(/^"|"$/g, '').trim());
        if (cols.length < 3) continue;
        parsed.push({
          id: Date.now() + i, t: cols[0] || nowStr(), machine: cols[1] || MACHINES[0],
          alarm: cols[2] || 'E-1042', down: Number(cols[3]) || 5, cycle: Number(cols[4]) || 40,
          temp: Number(cols[5]) || 28, vib: Number(cols[6]) || 2.1, src: 'csv'
        });
      }
      if (parsed.length) { events = parsed; selectedMachine = 'ALL'; save(); renderAll(false); }
    };
    rd.readAsText(f);
  });

  $('eventForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const alarm = $('fAlarm').value.trim().toUpperCase();
    if (!alarm) { $('formErr').textContent = 'Enter an alarm code (e.g. E-1042).'; return; }
    $('formErr').textContent = '';
    events.push({
      id: Date.now(), t: nowStr(), machine: $('fMachine').value, alarm,
      down: Number($('fDown').value) || 0, cycle: Number($('fCycle').value) || 40,
      temp: Number($('fTemp').value) || 26, vib: Number($('fVib').value) || 1.8, src: 'manual'
    });
    $('fAlarm').value = '';
    save(); renderAll(false);
  });

  window.addEventListener('resize', drawCharts, { passive: true });
  load();
  renderAll(false);
})();
