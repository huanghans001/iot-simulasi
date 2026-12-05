/**
 * Automated Verification Suite for MULTI-SAFE Physics, TinyML & All 10 IoT Test Cases.
 * Run with: node tests/verify_simulation.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CONSTANTS,
  computeCoGAndImbalance,
  RLSCoGHeightEstimator,
  computeMengerRadius,
  computeMengerRadiusFromWaypoints,
  computeTruckStability,
  computeRailwayStability,
  computeTwistLockIntegrity,
  generateOfflineWaypoints
} from '../js/physics.js';
import { MultiSafeTinyML } from '../js/tinyml.js';
import { TEST_CASES, runTestCaseHeadless } from '../js/testcases.js';
import { render3DVehicleCanvas, renderOscilloscopeCanvas } from '../js/renderer3d.js';

let passedChecks = 0;
let failedChecks = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passedChecks++;
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.message}`);
    failedChecks++;
  }
}

console.log('=== 1. Unit Tests: Exact Mathematical Formulas ===');

check('CoG Projection & Imbalance (Balanced Load)', () => {
  const res = computeCoGAndImbalance({ fl: 40000, fr: 40000, rl: 40000, rr: 40000 }, 5.85, 2.26);
  assert.equal(res.fT, 160000);
  assert.ok(Math.abs(res.xCG) < 1e-9);
  assert.ok(Math.abs(res.yCG) < 1e-9);
  assert.ok(Math.abs(res.iLR) < 1e-9);
  assert.ok(Math.abs(res.iFB) < 1e-9);
});

check('CoG Projection Sign Convention (Rear-Right Shifted)', () => {
  const res = computeCoGAndImbalance({ fl: 20000, fr: 40000, rl: 40000, rr: 60000 }, 6.0, 2.0);
  // x_CG = (6/2) * [(40+60) - (20+40)] / 160 = 3 * 40 / 160 = +0.75 m
  // y_CG = (2/2) * [(40+60) - (20+40)] / 160 = 1 * 40 / 160 = +0.25 m
  assert.ok(Math.abs(res.xCG - 0.75) < 1e-9, `Expected xCG=0.75, got ${res.xCG}`);
  assert.ok(Math.abs(res.yCG - 0.25) < 1e-9, `Expected yCG=0.25, got ${res.yCG}`);
});

check('CoG Zero-Force Guard (No NaN / Division by Zero)', () => {
  const res = computeCoGAndImbalance({ fl: 0, fr: 0, rl: 0, rr: 0 }, 5.85, 2.26);
  assert.equal(res.valid, false);
  assert.ok(!Number.isNaN(res.xCG) && !Number.isNaN(res.yCG));
});

check('Menger Curvature Exact Circle Radius (R = 100 m)', () => {
  const R = 100;
  const p1 = { x: R * Math.cos(0), y: R * Math.sin(0) };
  const p2 = { x: R * Math.cos(0.15), y: R * Math.sin(0.15) };
  const p3 = { x: R * Math.cos(0.30), y: R * Math.sin(0.30) };
  const res = computeMengerRadius(p1, p2, p3);
  assert.ok(Math.abs(res.radius - 100) < 1e-6, `Expected R=100, got ${res.radius}`);
});

check('Offline Waypoint WGS84 -> Planar -> Menger Curvature (R = 65 m)', () => {
  const wps = generateOfflineWaypoints(65, 60, 90);
  const curveIdx = wps.findIndex(w => w.segment === 'curve') + 1;
  const res = computeMengerRadiusFromWaypoints(wps[curveIdx], wps[curveIdx + 1], wps[curveIdx + 2]);
  assert.ok(Math.abs(res.radius - 65) < 1.5, `Expected R≈65, got ${res.radius}`);
});

check('RLS Effective CoG Height Convergence (True h_CG = 2.0 m)', () => {
  const rls = new RLSCoGHeightEstimator(1.4, 2.05, 0.98);
  const trueK = (2 * 2.0) / (2.05 * CONSTANTS.G);
  for (let i = 0; i < 40; i++) {
    const ay = 1.2 + 0.3 * Math.sin(i * 0.2);
    const meas = trueK * ay;
    rls.update(meas, ay, 0.1, 1.0);
  }
  assert.ok(Math.abs(rls.hCG - 2.0) < 0.05, `Expected h_CG≈2.0, got ${rls.hCG}`);
});

check('Truck SSF, a_y,allow, v_safe, d_required, psi', () => {
  const st = computeTruckStability({
    trackWidth: 2.0,
    hCG: 2.0,
    eta: 0.65,
    curveRadius: 60,
    vCurrentMs: 20,
    tReaction: 1.5,
    aDecel: 2.5
  });
  // SSF = 2 / (2*2) = 0.5
  // ayAllow = 0.65 * 0.5 * 9.81 = 3.18825
  // vSafe = sqrt(60 * 3.18825) = 13.8309 m/s
  assert.ok(Math.abs(st.ssf - 0.5) < 1e-9);
  assert.ok(Math.abs(st.vSafeMs - Math.sqrt(60 * 0.65 * 0.5 * 9.81)) < 1e-6);
  assert.ok(st.psi > 1.4);
  assert.ok(st.dRequired > 50);
});

check('Railway Wheel Unloading U & LTR_rail', () => {
  // Balanced: 50k each -> U = 0, LTR = 0
  const eq = computeRailwayStability({ fl: 50000, fr: 50000, rl: 50000, rr: 50000 });
  assert.equal(eq.unloadingRatio, 0);
  assert.equal(eq.ltrRail, 0);

  // Unbalanced: left=20k each, right=80k each -> Q0=50k, Qmin=20k -> U=0.6, LTR=(160-40)/200=0.6
  const unb = computeRailwayStability({ fl: 20000, fr: 80000, rl: 20000, rr: 80000 });
  assert.ok(Math.abs(unb.unloadingRatio - 0.6) < 1e-9);
  assert.ok(Math.abs(unb.ltrRail - 0.6) < 1e-9);
});

check('Twist-Lock Product Formula S_lock = prod(S_i)', () => {
  assert.equal(computeTwistLockIntegrity({ fl: 1, fr: 1, rl: 1, rr: 1 }).sLock, 1);
  const fail = computeTwistLockIntegrity({ fl: 1, fr: 0, rl: 1, rr: 1 });
  assert.equal(fail.sLock, 0);
  assert.deepEqual(fail.unlockedCorners, ['FR']);
});

check('TinyML Exact Architecture (30-32-16-4) = 1,588 Parameters', () => {
  const model = new MultiSafeTinyML();
  const meta = model.getModelMetadata();
  assert.deepEqual(meta.layerParams, [992, 528, 68]);
  assert.equal(meta.totalParams, 1588);
});

console.log('\n=== 2. End-to-End Verification: All 10 MULTI-SAFE IoT Test Cases ===');

for (const tc of TEST_CASES) {
  const res = runTestCaseHeadless(tc);
  check(`${tc.id}: ${tc.title}`, () => {
    for (const a of res.assertions) {
      assert.ok(
        a.passed,
        `Assertion ${a.id} failed ("${a.label}") | state: level=${res.finalState.decision.level}, tinyml=${res.finalState.tinyml.className} (${res.finalState.tinyml.probabilities.map(p => p.toFixed(2)).join(',')}), sLock=${res.finalState.twistLock.sLock}, psi=${res.finalState.truckStability.psi.toFixed(2)}, R=${Math.round(res.finalState.lookAhead.minRadius)}, hCG=${res.finalState.rls.hCG.toFixed(2)} (rlsCnt=${res.finalState.rls.updateCount}), U=${res.finalState.railStability.unloadingRatio.toFixed(2)}`
      );
    }
  });
}

console.log('\n=== 3. UI DOM Integrity Check (index.html <-> js/app.js) ===');

check('All getElementById() references in js/app.js exist in index.html', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const ids = [...js.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
  const missing = ids.filter((id) => !html.includes(`id="${id}"`));
  assert.equal(missing.length, 0, `Missing DOM IDs in index.html: ${missing.join(', ')}`);
  assert.ok(ids.length >= 60, `Expected >=60 DOM bindings, found ${ids.length}`);
});

check('Renderer3D & Oscilloscope smoke test (no ReferenceError)', () => {
  const noop = () => {};
  const mockCtx = {
    setTransform: noop, clearRect: noop, fillRect: noop, fillText: noop,
    beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop, arc: noop,
    fill: noop, roundRect: noop, save: noop, restore: noop,
    measureText: () => ({ width: 50 })
  };
  const mockCanvas = {
    width: 0, height: 0,
    getBoundingClientRect: () => ({ width: 500, height: 340 }),
    getContext: () => mockCtx
  };
  const tcRes = runTestCaseHeadless(TEST_CASES[0]);
  render3DVehicleCanvas(mockCanvas, tcRes.finalState, CONSTANTS.TRUCK, 0.5, 0.016, true);
  renderOscilloscopeCanvas(mockCanvas, [{ fl: 40, fr: 40, rl: 40, rr: 40 }, { fl: 41, fr: 39, rl: 40, rr: 40 }]);
});

console.log(`\n=== SUMMARY: ${passedChecks} PASSED, ${failedChecks} FAILED ===`);
if (failedChecks > 0) {
  process.exit(1);
}
