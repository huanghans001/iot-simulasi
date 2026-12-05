/**
 * MULTI-SAFE Web Animation & Test Case Controller
 * Clean dropdown-driven UI:
 *  - Select any Test Case (TC-01..TC-10) or Manual Sandbox from the dropdown
 *  - Watch live vehicle/container animation + realistic Driver Cabin Dashboard side-by-side
 */

import { TINYML_CLASSES, FEATURE_NAMES } from './tinyml.js';
import { TEST_CASES, MultiSafeSimulator, runTestCaseHeadless } from './testcases.js';
import {
  render3DVehicleCanvas,
  renderOscilloscopeCanvas,
  camera3D,
  setCameraPreset,
  HARDWARE_CATALOG,
  hitTest3DHardwarePin,
  focusHardwareIn3D
} from './renderer3d.js';
import { CabinBuzzer } from './audio.js';

const sim = new MultiSafeSimulator();
const buzzer = new CabinBuzzer();

const appState = {
  isManualMode: false,
  activeTcIndex: 0,
  isPlaying: true,
  tcCompleted: false,
  animPhase: 0,
  manual: {
    mode: 'TRUCK',
    mqttOnline: true,
    speedKmh: 55,
    curveRadius: 5000,
    cargoShiftX: 0,
    cargoShiftY: 0,
    trueHcg: 1.55,
    locks: { fl: true, fr: true, rl: true, rr: true },
    faults: {
      disconnectedCorner: null,
      stuckCorner: null,
      highNoise: false,
      checksumError: false,
      heartbeatTimeout: false
    }
  }
};

// DOM References
const el = {
  tcSelect: document.getElementById('tcSelect'),
  btnPlayPause: document.getElementById('btnPlayPause'),
  btnReplay: document.getElementById('btnReplay'),
  btnAudioToggle: document.getElementById('btnAudioToggle'),
  btnRunAllTests: document.getElementById('btnRunAllTests'),

  activeTcBadge: document.getElementById('activeTcBadge'),
  activeTcTitle: document.getElementById('activeTcTitle'),
  activeTcDesc: document.getElementById('activeTcDesc'),
  simTimeDisplay: document.getElementById('simTimeDisplay'),

  vehicleStateTag: document.getElementById('vehicleStateTag'),
  vehicleCanvas: document.getElementById('vehicleCanvas'),
  btnTogglePins: document.getElementById('btnTogglePins'),
  hwSelectedBanner: document.getElementById('hwSelectedBanner'),
  hwSelName: document.getElementById('hwSelName'),
  hwSelSpec: document.getElementById('hwSelSpec'),
  hwSelLoc: document.getElementById('hwSelLoc'),
  hwSelDesc: document.getElementById('hwSelDesc'),
  btnCloseHwBanner: document.getElementById('btnCloseHwBanner'),
  hardwareGrid: document.getElementById('hardwareGrid'),
  mqttBadge: document.getElementById('mqttBadge'),

  cabinStatusBadge: document.getElementById('cabinStatusBadge'),
  cabinSpeed: document.getElementById('cabinSpeed'),
  cabinVsafe: document.getElementById('cabinVsafe'),
  cabinBalanceFill: document.getElementById('cabinBalanceFill'),
  cabinLeftPct: document.getElementById('cabinLeftPct'),
  cabinRightPct: document.getElementById('cabinRightPct'),
  miniLockFL: document.getElementById('miniLockFL'),
  miniLockFR: document.getElementById('miniLockFR'),
  miniLockRL: document.getElementById('miniLockRL'),
  miniLockRR: document.getElementById('miniLockRR'),
  cabinInstruction: document.getElementById('cabinInstruction'),
  ledGreen: document.getElementById('ledGreen'),
  ledYellow: document.getElementById('ledYellow'),
  ledRed: document.getElementById('ledRed'),
  buzzerVisual: document.getElementById('buzzerVisual'),
  buzzerText: document.getElementById('buzzerText'),

  manualPanel: document.getElementById('manualPanel'),
  btnModeTruck: document.getElementById('btnModeTruck'),
  btnModeRail: document.getElementById('btnModeRail'),
  btnMqttToggle: document.getElementById('btnMqttToggle'),
  btnManualReset: document.getElementById('btnManualReset'),
  slSpeed: document.getElementById('slSpeed'),
  valSpeed: document.getElementById('valSpeed'),
  slCurve: document.getElementById('slCurve'),
  valCurve: document.getElementById('valCurve'),
  slShiftY: document.getElementById('slShiftY'),
  valShiftY: document.getElementById('valShiftY'),
  slShiftX: document.getElementById('slShiftX'),
  valShiftX: document.getElementById('valShiftX'),
  slHcg: document.getElementById('slHcg'),
  valHcg: document.getElementById('valHcg'),
  chkFaultDisconnect: document.getElementById('chkFaultDisconnect'),
  chkFaultNoise: document.getElementById('chkFaultNoise'),
  chkFaultChecksum: document.getElementById('chkFaultChecksum'),
  chkFaultHeartbeat: document.getElementById('chkFaultHeartbeat'),

  activeTcPassBadge: document.getElementById('activeTcPassBadge'),
  assertionList: document.getElementById('assertionList'),

  telemetryModeTag: document.getElementById('telemetryModeTag'),
  mFT: document.getElementById('mFT'),
  mSLock: document.getElementById('mSLock'),
  mXcg: document.getElementById('mXcg'),
  mYcg: document.getElementById('mYcg'),
  mImb: document.getElementById('mImb'),
  mHcg: document.getElementById('mHcg'),
  mRadius: document.getElementById('mRadius'),
  mPersist: document.getElementById('mPersist'),
  truckMetricsBlock: document.getElementById('truckMetricsBlock'),
  railMetricsBlock: document.getElementById('railMetricsBlock'),
  mSsf: document.getElementById('mSsf'),
  mAyAllow: document.getElementById('mAyAllow'),
  mPsi: document.getElementById('mPsi'),
  mDreq: document.getElementById('mDreq'),
  mRailU: document.getElementById('mRailU'),
  mRailLtr: document.getElementById('mRailLtr'),
  mRailQ0: document.getElementById('mRailQ0'),
  mRailQmin: document.getElementById('mRailQmin'),

  mlLatency: document.getElementById('mlLatency'),
  mlProbBars: document.getElementById('mlProbBars'),
  featureGrid: document.getElementById('featureGrid'),
  scopeCanvas: document.getElementById('scopeCanvas'),

  espCrc: document.getElementById('espCrc'),
  busHx711: document.getElementById('busHx711'),
  busHall: document.getElementById('busHall'),
  busSd: document.getElementById('busSd'),
  busEspNow: document.getElementById('busEspNow'),
  busMqtt: document.getElementById('busMqtt'),
  btnExportCsv: document.getElementById('btnExportCsv'),

  batchDialog: document.getElementById('batchDialog'),
  batchSummaryText: document.getElementById('batchSummaryText'),
  btnCloseDialog: document.getElementById('btnCloseDialog'),
  batchResultsBody: document.getElementById('batchResultsBody')
};

// --- INITIALIZE DROPDOWN & STATIC ELEMENTS ---

function initDropdown() {
  const options = TEST_CASES.map(
    (tc, idx) => `<option value="${idx}">${tc.id}: ${tc.title}</option>`
  );
  options.push('<option value="manual">⚙ Mode Atur Manual (Sandbox)</option>');
  el.tcSelect.innerHTML = options.join('');
}

function initTinyMLBars() {
  const colors = ['#16a34a', '#2563eb', '#ea580c', '#7c3aed'];
  el.mlProbBars.innerHTML = TINYML_CLASSES.map(
    (name, idx) => `
      <div class="ml-bar-row">
        <div class="ml-bar-label">
          <span>${name}</span>
          <strong id="mlProbVal${idx}">0.0%</strong>
        </div>
        <div class="ml-bar-track">
          <div id="mlProbFill${idx}" class="ml-bar-fill" style="width: 0%; background: ${colors[idx]}"></div>
        </div>
      </div>
    `
  ).join('');

  el.featureGrid.innerHTML = FEATURE_NAMES.map(
    (name, idx) => `
      <div class="feat-cell" title="${name}">
        <span>${idx + 1}. ${name}</span>
        <strong id="featVal${idx}">0.00</strong>
      </div>
    `
  ).join('');
}

// --- LOAD TEST CASE OR MANUAL MODE ---

function loadTestCase(idx) {
  appState.isManualMode = false;
  appState.activeTcIndex = idx;
  appState.tcCompleted = false;
  appState.isPlaying = true;

  const tc = TEST_CASES[idx];
  sim.reset(tc.mode, tc.curveRadius, tc.curveStartDist, tc.curveArcLen, tc.mqttOnline);

  el.tcSelect.value = String(idx);
  el.manualPanel.classList.add('hidden');
  el.activeTcBadge.textContent = tc.id;
  el.activeTcTitle.textContent = tc.title;
  el.activeTcDesc.textContent = `— ${tc.description}`;
  el.btnPlayPause.textContent = '⏸ Jeda';

  updateUI(sim.latestState);
}

function enterManualMode() {
  appState.isManualMode = true;
  appState.tcCompleted = false;
  appState.isPlaying = true;

  const m = appState.manual;
  sim.reset(m.mode, m.curveRadius, 100, 120, m.mqttOnline);

  el.tcSelect.value = 'manual';
  el.manualPanel.classList.remove('hidden');
  el.activeTcBadge.textContent = 'MANUAL';
  el.activeTcTitle.textContent = 'Mode Simulasi Manual';
  el.activeTcDesc.textContent = '— Atur slider di bawah untuk melihat animasi kendaraan dan reaksi layar driver.';
  el.btnPlayPause.textContent = '⏸ Jeda';

  syncManualButtons();
  updateUI(sim.latestState);
}

function syncManualButtons() {
  el.btnModeTruck.classList.toggle('btn-primary', appState.manual.mode === 'TRUCK');
  el.btnModeRail.classList.toggle('btn-primary', appState.manual.mode === 'RAIL');
  el.btnMqttToggle.textContent = appState.manual.mqttOnline ? '📡 Online' : '💾 Offline (SD)';
}

// --- LIVE UI UPDATE ---

function updateUI(state) {
  // Clock
  const durStr = !appState.isManualMode ? ` / ${TEST_CASES[appState.activeTcIndex].durationSec.toFixed(1)} s` : '';
  el.simTimeDisplay.textContent = `${state.time.toFixed(1)} s${durStr}`;

  // Tags
  el.vehicleStateTag.textContent = state.tinyml.className;
  el.mqttBadge.textContent = state.mqttOnline ? 'MQTT: Online' : 'Offline (microSD)';

  // Cabin Monitor
  el.cabinStatusBadge.textContent = state.decision.level;
  el.cabinStatusBadge.className = `status-badge ${state.decision.level}`;
  el.cabinSpeed.textContent = Math.round(state.speedKmh);
  el.cabinVsafe.textContent =
    state.mode === 'TRUCK'
      ? `${Math.floor(state.truckStability.vSafeKmh)} km/j`
      : `U: ${(state.railStability.unloadingRatio * 100).toFixed(0)}%`;

  // Balance bar
  const totalF = state.cog.fT > 1 ? state.cog.fT : 1;
  const leftPct = Math.round(((state.cog.fLeft ?? totalF / 2) / totalF) * 100);
  const rightPct = 100 - leftPct;
  el.cabinLeftPct.textContent = `Kiri ${leftPct}%`;
  el.cabinRightPct.textContent = `Kanan ${rightPct}%`;
  el.cabinBalanceFill.style.left = `${Math.max(6, Math.min(94, rightPct))}%`;

  // 4 Twist-Lock chips
  const lockMap = [
    ['fl', el.miniLockFL, 'FL'],
    ['fr', el.miniLockFR, 'FR'],
    ['rl', el.miniLockRL, 'RL'],
    ['rr', el.miniLockRR, 'RR']
  ];
  for (const [k, node, lbl] of lockMap) {
    const ok = !!state.locks[k];
    node.textContent = ok ? `${lbl} ✓` : `${lbl} ✕`;
    node.className = `lock-chip ${ok ? 'ok' : 'open'}`;
  }

  // Instruction + border color
  el.cabinInstruction.textContent = state.decision.instruction;
  const borderColors = {
    NORMAL: '#16a34a',
    WASPADA: '#d97706',
    TINGGI: '#ea580c',
    KRITIS: '#dc2626',
    DEGRADASI: '#7c3aed'
  };
  el.cabinInstruction.style.borderLeftColor = borderColors[state.decision.level] || '#2563eb';

  // LEDs & Buzzer
  el.ledGreen.classList.toggle('on', state.decision.leds.green);
  el.ledYellow.classList.toggle('on', state.decision.leds.yellow);
  el.ledRed.classList.toggle('on', state.decision.leds.red);
  el.buzzerText.textContent = state.decision.buzzerMode;
  el.buzzerVisual.classList.toggle('active', state.decision.buzzerMode !== 'OFF');
  buzzer.update(state.decision.buzzerMode);

  // Verification Checklist
  updateAssertions(state);

  // Technical Drawer Metrics
  el.telemetryModeTag.textContent = state.mode === 'RAIL' ? 'RAILWAY MODEL' : 'TRUCK MODEL';
  el.mFT.textContent = `${(state.cog.fT / 1000).toFixed(1)} kN`;
  el.mSLock.textContent = state.twistLock.allLocked
    ? '1 (Terkunci)'
    : `0 (${state.twistLock.unlockedCorners.join(',')} Terbuka)`;
  el.mXcg.textContent = `${state.cog.xCG >= 0 ? '+' : ''}${state.cog.xCG.toFixed(3)} m`;
  el.mYcg.textContent = `${state.cog.yCG >= 0 ? '+' : ''}${state.cog.yCG.toFixed(3)} m`;
  el.mImb.textContent = `${state.cog.iLR.toFixed(2)} / ${state.cog.iFB.toFixed(2)}`;
  el.mHcg.textContent = `${state.rls.hCG.toFixed(2)} m`;
  el.mRadius.textContent = state.lookAhead.isStraight ? '>1500 m' : `${Math.round(state.lookAhead.minRadius)} m`;
  el.mPersist.textContent = `${state.persistenceDurationSec.toFixed(1)} / ${sim.params.T_P.toFixed(1)} s`;

  const isTruck = state.mode === 'TRUCK';
  el.truckMetricsBlock.classList.toggle('hidden', !isTruck);
  el.railMetricsBlock.classList.toggle('hidden', isTruck);

  if (isTruck) {
    el.mSsf.textContent = state.truckStability.ssf.toFixed(3);
    el.mAyAllow.textContent = `${state.truckStability.ayAllow.toFixed(2)} m/s²`;
    el.mPsi.textContent = state.truckStability.psi.toFixed(2);
    el.mDreq.textContent = `${Math.round(state.truckStability.dRequired)} m`;
  } else {
    el.mRailU.textContent = `${(state.railStability.unloadingRatio * 100).toFixed(1)}%`;
    el.mRailLtr.textContent = state.railStability.ltrRail.toFixed(3);
    el.mRailQ0.textContent = `${(state.railStability.q0 / 1000).toFixed(1)} kN`;
    el.mRailQmin.textContent = `${(state.railStability.qMin / 1000).toFixed(1)} kN`;
  }

  // TinyML
  el.mlLatency.textContent = `${state.tinyml.esp32LatencyMs.toFixed(2)} ms`;
  state.tinyml.probabilities.forEach((p, idx) => {
    const pct = (p * 100).toFixed(1);
    const v = document.getElementById(`mlProbVal${idx}`);
    const f = document.getElementById(`mlProbFill${idx}`);
    if (v) v.textContent = `${pct}%`;
    if (f) f.style.width = `${pct}%`;
  });

  if (state.features30) {
    for (let i = 0; i < 30; i++) {
      const fNode = document.getElementById(`featVal${i}`);
      if (fNode) fNode.textContent = state.features30[i].toFixed(2);
    }
  }

  // Hardware Bus
  el.espCrc.textContent = `CRC ${state.commHealth.crcHex}`;
  el.busHx711.textContent = state.rawForces.rl <= 10 ? 'FAULT (RL=0)' : 'OK · 100 Hz';
  el.busHall.textContent = state.twistLock.allLocked ? '4/4 LOCKED' : 'TERBUKA!';
  el.busSd.textContent = `${state.microSdLogCount} baris`;
  el.busEspNow.textContent =
    state.commHealth.heartbeatOk && state.commHealth.checksumOk ? 'HB OK · CRC OK' : 'TIMEOUT / ERR';
  el.busMqtt.textContent = state.mqttOnline ? 'ONLINE' : 'OFFLINE (SD)';

  // Oscilloscope (only draws cleanly when drawer is open)
  const techDrawer = document.querySelector('.tech-drawer');
  if (techDrawer && techDrawer.open) {
    renderOscilloscopeCanvas(el.scopeCanvas, sim.signalHistory);
  }
}

function updateAssertions(state) {
  if (appState.isManualMode) {
    el.activeTcPassBadge.textContent = 'MODE MANUAL';
    el.activeTcPassBadge.className = 'result-pill running';
    el.assertionList.innerHTML = state.decision.reasons.length
      ? state.decision.reasons.map((r) => `<li class="ok"><span>•</span><span>${r}</span></li>`).join('')
      : '<li class="ok"><span>✅</span><span>Kondisi kendaraan dan kontainer aman.</span></li>';
    return;
  }

  const tc = TEST_CASES[appState.activeTcIndex];
  const results = tc.assertions.map((a) => ({ ...a, passed: Boolean(a.check(state)) }));
  const allPass = results.every((r) => r.passed);

  if (appState.tcCompleted) {
    el.activeTcPassBadge.textContent = allPass ? 'LULUS (PASS) ✓' : 'GAGAL (FAIL)';
    el.activeTcPassBadge.className = `result-pill ${allPass ? 'pass' : 'fail'}`;
  } else {
    el.activeTcPassBadge.textContent = allPass ? 'SESUAI TARGET ✓' : 'MENJALANKAN...';
    el.activeTcPassBadge.className = `result-pill ${allPass ? 'pass' : 'running'}`;
  }

  el.assertionList.innerHTML = results
    .map(
      (r) => `
      <li class="${r.passed ? 'ok' : ''}">
        <span>${r.passed ? '✅' : '⏳'}</span>
        <span><strong>${r.id}:</strong> ${r.label}</span>
      </li>
    `
    )
    .join('');
}

// --- BATCH VERIFICATION ---

function runBatchVerification() {
  const reports = TEST_CASES.map((tc) => runTestCaseHeadless(tc));
  const passCount = reports.filter((r) => r.passed).length;

  el.batchSummaryText.textContent =
    passCount === TEST_CASES.length
      ? `SEMPURNA: ${passCount}/${TEST_CASES.length} Test Case LULUS (0 Kesalahan)`
      : `${passCount}/${TEST_CASES.length} Test Case Lulus`;

  el.batchResultsBody.innerHTML = reports
    .map((rep) => {
      const s = rep.finalState;
      return `
        <div class="batch-item ${rep.passed ? 'pass' : 'fail'}">
          <div class="batch-item-top">
            <span>${rep.id} — ${rep.title}</span>
            <span style="color:${rep.passed ? '#16a34a' : '#dc2626'}">${rep.passed ? 'PASS ✓' : 'FAIL ✕'}</span>
          </div>
          <div style="font-family:var(--mono); font-size:11px; color:#2563eb; margin-bottom:4px;">
            Status: ${s.decision.level} · TinyML: ${s.tinyml.className} · S_lock: ${s.twistLock.sLock} · R: ${s.lookAhead.isStraight ? '>1500m' : Math.round(s.lookAhead.minRadius) + 'm'}
          </div>
          <ul class="batch-assertions">
            ${rep.assertions.map((a) => `<li>${a.passed ? '✅' : '❌'} ${a.label}</li>`).join('')}
          </ul>
        </div>
      `;
    })
    .join('');

  el.batchDialog.showModal();
}

// --- CSV EXPORT ---

function exportMicroSdCsv() {
  if (!sim.microSdLogs.length) return;
  const headers = Object.keys(sim.microSdLogs[0]);
  const rows = [
    headers.join(','),
    ...sim.microSdLogs.map((row) => headers.map((h) => row[h]).join(','))
  ];
  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `multisafe_log_${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// --- EVENTS ---

function bindEvents() {
  el.tcSelect.addEventListener('change', () => {
    const val = el.tcSelect.value;
    if (val === 'manual') enterManualMode();
    else loadTestCase(Number(val));
  });

  el.btnPlayPause.addEventListener('click', () => {
    if (appState.tcCompleted) {
      loadTestCase(appState.activeTcIndex);
      return;
    }
    appState.isPlaying = !appState.isPlaying;
    el.btnPlayPause.textContent = appState.isPlaying ? '⏸ Jeda' : '▶ Lanjut';
  });

  el.btnReplay.addEventListener('click', () => {
    if (appState.isManualMode) enterManualMode();
    else loadTestCase(appState.activeTcIndex);
  });

  el.btnAudioToggle.addEventListener('click', () => {
    const on = buzzer.toggle();
    el.btnAudioToggle.textContent = on ? '🔊 Suara ON' : '🔇 Suara';
  });

  el.btnRunAllTests.addEventListener('click', runBatchVerification);
  el.btnCloseDialog.addEventListener('click', () => el.batchDialog.close());
  el.btnExportCsv.addEventListener('click', exportMicroSdCsv);

  // Manual Mode Controls
  el.btnModeTruck.addEventListener('click', () => {
    appState.manual.mode = 'TRUCK';
    enterManualMode();
  });
  el.btnModeRail.addEventListener('click', () => {
    appState.manual.mode = 'RAIL';
    enterManualMode();
  });
  el.btnMqttToggle.addEventListener('click', () => {
    appState.manual.mqttOnline = !appState.manual.mqttOnline;
    sim.mqttOnline = appState.manual.mqttOnline;
    syncManualButtons();
  });

  el.slSpeed.addEventListener('input', () => {
    appState.manual.speedKmh = Number(el.slSpeed.value);
    el.valSpeed.textContent = `${appState.manual.speedKmh} km/j`;
  });
  el.slCurve.addEventListener('input', () => {
    const v = Number(el.slCurve.value);
    appState.manual.curveRadius = v >= 300 ? 5000 : v;
    el.valCurve.textContent = v >= 300 ? 'Lurus' : `${v} m`;
    if (appState.isManualMode) {
      sim.reset(appState.manual.mode, appState.manual.curveRadius, 80, 120, appState.manual.mqttOnline);
    }
  });
  el.slShiftY.addEventListener('input', () => {
    appState.manual.cargoShiftY = Number(el.slShiftY.value);
    el.valShiftY.textContent = `${appState.manual.cargoShiftY.toFixed(2)} m`;
  });
  el.slShiftX.addEventListener('input', () => {
    appState.manual.cargoShiftX = Number(el.slShiftX.value);
    el.valShiftX.textContent = `${appState.manual.cargoShiftX.toFixed(2)} m`;
  });
  el.slHcg.addEventListener('input', () => {
    appState.manual.trueHcg = Number(el.slHcg.value);
    el.valHcg.textContent = `${appState.manual.trueHcg.toFixed(2)} m`;
  });

  document.querySelectorAll('.lock-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const corner = btn.dataset.corner;
      appState.manual.locks[corner] = !appState.manual.locks[corner];
      const ok = appState.manual.locks[corner];
      btn.classList.toggle('locked', ok);
      btn.classList.toggle('unlocked', !ok);
      btn.textContent = `${corner.toUpperCase()}: ${ok ? 'OK' : 'OPEN!'}`;
    });
  });

  el.chkFaultDisconnect.addEventListener('change', () => {
    appState.manual.faults.disconnectedCorner = el.chkFaultDisconnect.checked ? 'rl' : null;
  });
  el.chkFaultNoise.addEventListener('change', () => {
    appState.manual.faults.highNoise = el.chkFaultNoise.checked;
  });
  el.chkFaultChecksum.addEventListener('change', () => {
    appState.manual.faults.checksumError = el.chkFaultChecksum.checked;
  });
  el.chkFaultHeartbeat.addEventListener('change', () => {
    appState.manual.faults.heartbeatTimeout = el.chkFaultHeartbeat.checked;
  });

  el.btnManualReset.addEventListener('click', () => {
    appState.manual.speedKmh = 55;
    appState.manual.curveRadius = 5000;
    appState.manual.cargoShiftX = 0;
    appState.manual.cargoShiftY = 0;
    appState.manual.trueHcg = 1.55;
    appState.manual.locks = { fl: true, fr: true, rl: true, rr: true };
    appState.manual.faults = {
      disconnectedCorner: null,
      stuckCorner: null,
      highNoise: false,
      checksumError: false,
      heartbeatTimeout: false
    };

    el.slSpeed.value = '55'; el.valSpeed.textContent = '55 km/j';
    el.slCurve.value = '300'; el.valCurve.textContent = 'Lurus';
    el.slShiftY.value = '0'; el.valShiftY.textContent = '0.00 m';
    el.slShiftX.value = '0'; el.valShiftX.textContent = '0.00 m';
    el.slHcg.value = '1.55'; el.valHcg.textContent = '1.55 m';
    el.chkFaultDisconnect.checked = false;
    el.chkFaultNoise.checked = false;
    el.chkFaultChecksum.checked = false;
    el.chkFaultHeartbeat.checked = false;

    document.querySelectorAll('.lock-toggle').forEach((btn) => {
      btn.classList.add('locked');
      btn.classList.remove('unlocked');
      btn.textContent = `${btn.dataset.corner.toUpperCase()}: OK`;
    });
    enterManualMode();
  });

  const techDrawer = document.querySelector('.tech-drawer');
  if (techDrawer) {
    techDrawer.addEventListener('toggle', () => {
      if (techDrawer.open) updateUI(sim.latestState);
    });
  }

  // 3D Camera Preset Buttons
  document.querySelectorAll('.cam-btn[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setCameraPreset(btn.dataset.cam);
      document.querySelectorAll('.cam-btn[data-cam]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Toggle 3D Hardware Pins
  el.btnTogglePins.addEventListener('click', () => {
    camera3D.showPins = !camera3D.showPins;
    el.btnTogglePins.classList.toggle('active', camera3D.showPins);
    el.btnTogglePins.textContent = camera3D.showPins ? '📍 Titik Alat: ON' : '📍 Titik Alat: OFF';
  });

  // Helper to select & highlight an IoT device in both 3D scene and Hardware Grid
  function selectHardwareDevice(hwId, shouldFocusCamera = true) {
    el.hardwareGrid.querySelectorAll('.hw-card').forEach((c) => {
      c.classList.toggle('active', hwId && c.dataset.hw === hwId);
    });

    if (!hwId) {
      focusHardwareIn3D(null);
      el.hwSelectedBanner.classList.add('hidden');
      return;
    }

    const item = HARDWARE_CATALOG.find((h) => h.id === hwId);
    if (!item) return;

    if (shouldFocusCamera) {
      focusHardwareIn3D(hwId);
    } else {
      camera3D.highlightedHw = hwId;
    }

    el.hwSelName.textContent = `${item.short}. ${item.name}`;
    el.hwSelSpec.textContent = item.spec;
    el.hwSelLoc.textContent = `📍 Terpasang di: ${item.location}`;
    el.hwSelDesc.textContent = item.desc;
    el.hwSelectedBanner.classList.remove('hidden');
  }

  el.btnCloseHwBanner.addEventListener('click', () => selectHardwareDevice(null));

  // Interactive 3D Orbit Drag + Click-to-Inspect IoT Hotspots on vehicleCanvas
  let dragging = false;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;

  el.vehicleCanvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    downX = e.clientX;
    downY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    el.vehicleCanvas.setPointerCapture(e.pointerId);
  });

  el.vehicleCanvas.addEventListener('pointermove', (e) => {
    if (!dragging) {
      const rect = el.vehicleCanvas.getBoundingClientRect();
      const hit = hitTest3DHardwarePin(e.clientX - rect.left, e.clientY - rect.top);
      el.vehicleCanvas.style.cursor = hit ? 'pointer' : 'grab';
      return;
    }
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    camera3D.targetYaw += dx * 0.008;
    camera3D.targetPitch = Math.max(0.08, Math.min(1.25, camera3D.targetPitch + dy * 0.006));
  });

  const endDrag = (e) => {
    if (dragging && e && Math.hypot(e.clientX - downX, e.clientY - downY) < 7) {
      const rect = el.vehicleCanvas.getBoundingClientRect();
      const hit = hitTest3DHardwarePin(e.clientX - rect.left, e.clientY - rect.top);
      if (hit) {
        selectHardwareDevice(camera3D.highlightedHw === hit ? null : hit, false);
      }
    }
    dragging = false;
  };
  el.vehicleCanvas.addEventListener('pointerup', endDrag);
  el.vehicleCanvas.addEventListener('pointercancel', () => { dragging = false; });

  // Smooth Mouse-Wheel Zoom on 3D Canvas
  el.vehicleCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    camera3D.targetDistance = Math.max(6.5, Math.min(20.0, camera3D.targetDistance + e.deltaY * 0.01));
  }, { passive: false });

  // Hardware Card Click -> Focus Camera & Highlight Component in 3D Scene
  el.hardwareGrid.addEventListener('click', (e) => {
    const card = e.target.closest('.hw-card');
    if (!card) return;
    const hwId = card.dataset.hw;
    const alreadyActive = card.classList.contains('active');
    if (alreadyActive) {
      selectHardwareDevice(null);
    } else {
      selectHardwareDevice(hwId, true);
      el.vehicleCanvas.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });
}

// --- LOOPS: 10 Hz PHYSICS + 60 FPS SMOOTH ANIMATION ---

function startLoops() {
  // 10 Hz physics step
  setInterval(() => {
    if (!appState.isPlaying) return;

    if (appState.isManualMode) {
      if (sim.distTraveled > 320) sim.distTraveled = 0;
      const state = sim.step(appState.manual);
      updateUI(state);
    } else {
      const tc = TEST_CASES[appState.activeTcIndex];
      if (sim.time >= tc.durationSec) {
        if (!appState.tcCompleted) {
          appState.tcCompleted = true;
          appState.isPlaying = false;
          el.btnPlayPause.textContent = '↺ Putar Lagi';
          updateUI(sim.latestState);
        }
        return;
      }
      const state = sim.step(tc.getScenarioState(sim.time));
      updateUI(state);
    }
  }, 100);

  // Smooth 60 FPS visual animation for the vehicle scene
  let lastTs = performance.now();
  function animate(ts) {
    requestAnimationFrame(animate);
    const dtSec = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    if (appState.isPlaying) {
      appState.animPhase += dtSec;
    }
    try {
      render3DVehicleCanvas(el.vehicleCanvas, sim.latestState, sim.params, appState.animPhase, dtSec, appState.isPlaying);
    } catch (err) {
      console.error('3D render error:', err);
    }
  }
  requestAnimationFrame(animate);
}

// --- BOOTSTRAP ---
initDropdown();
initTinyMLBars();
bindEvents();
loadTestCase(0);
startLoops();
