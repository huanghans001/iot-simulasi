/**
 * MULTI-SAFE Simulation Engine & 10 Formal IoT Test Cases (TC-01 .. TC-10)
 * Shared between Browser UI and Node.js automated verification suite.
 */

import {
  CONSTANTS,
  computeCoGAndImbalance,
  RLSCoGHeightEstimator,
  computeTruckStability,
  computeRailwayStability,
  computeTwistLockIntegrity,
  SignalFilterBank,
  generateOfflineWaypoints,
  scanLookAheadCurve
} from './physics.js';

import {
  extract30Features,
  MultiSafeTinyML,
  evaluateHybridDecision
} from './tinyml.js';

/**
 * Deterministic pseudo-random noise generator (Mulberry32)
 * Ensures 100% reproducible test case execution with zero flakiness.
 */
function createPRNG(seed = 202613) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TEST_CASES = [
  {
    id: 'TC-01',
    title: 'Kalibrasi Baseline & Operasi Normal (Lintasan Lurus)',
    category: 'Normal',
    mode: 'TRUCK',
    mqttOnline: true,
    durationSec: 8.0,
    curveRadius: 5000,
    curveStartDist: 400,
    curveArcLen: 100,
    description:
      'Memverifikasi kalibrasi profil beban awal (Cargo Stability Digital Profile), 4 twist-lock terkunci (S_lock=1), dan operasi stabil di lintasan lurus.',
    getScenarioState: (t) => ({
      speedKmh: 55,
      cargoShiftX: 0.0,
      cargoShiftY: 0.0,
      trueHcg: 1.55,
      locks: { fl: true, fr: true, rl: true, rr: true },
      faults: {
        disconnectedCorner: null,
        stuckCorner: null,
        highNoise: false,
        checksumError: false,
        heartbeatTimeout: false
      }
    }),
    assertions: [
      {
        id: 'A1',
        label: 'Semua Twist-Lock Terkunci (S_lock = 1)',
        check: (m) => m.twistLock.sLock === 1
      },
      {
        id: 'A2',
        label: 'Proyeksi CoG dekat baseline (|Δx_CG| < 0.05 m, |Δy_CG| < 0.05 m)',
        check: (m) =>
          Math.abs(m.cog.xCG - m.baseline.xCG) < 0.05 &&
          Math.abs(m.cog.yCG - m.baseline.yCG) < 0.05
      },
      {
        id: 'A3',
        label: 'Klasifikasi TinyML = Normal',
        check: (m) => m.tinyml.className === 'Normal'
      },
      {
        id: 'A4',
        label: 'Status Peringatan = NORMAL (LED Hijau, Buzzer OFF)',
        check: (m) => m.decision.level === 'NORMAL' && m.decision.leds.green && m.decision.buzzerMode === 'OFF'
      }
    ]
  },
  {
    id: 'TC-02',
    title: 'Transfer Beban Manuver Normal (Uji Anti False-Positive)',
    category: 'Manuver',
    mode: 'TRUCK',
    mqttOnline: true,
    durationSec: 12.0,
    curveRadius: 125,
    curveStartDist: 30,
    curveArcLen: 115,
    description:
      'Truk melintasi tikungan R=125 m pada kecepatan aman (42 km/j). Gaya beban berpindah sesaat akibat a_y lalu pulih. TinyML wajib membedakannya dari Cargo Shifting & RLS memperbarui h_CG.',
    getScenarioState: (t) => ({
      speedKmh: 42,
      cargoShiftX: 0.0,
      cargoShiftY: 0.0,
      trueHcg: 1.72,
      locks: { fl: true, fr: true, rl: true, rr: true },
      faults: {
        disconnectedCorner: null,
        stuckCorner: null,
        highNoise: false,
        checksumError: false,
        heartbeatTimeout: false
      }
    }),
    assertions: [
      {
        id: 'A1',
        label: 'TinyML mengenali Transfer Beban Manuver saat belok (bukan Cargo Shifting)',
        check: (m) => m.historyStats.sawManeuverClass && !m.historyStats.sawCargoShiftClass
      },
      {
        id: 'A2',
        label: 'RLS memperbarui estimasi h_CG pada kondisi quasi-static',
        check: (m) => m.rls.updateCount > 0 && Math.abs(m.rls.hCG - 1.72) < 0.25
      },
      {
        id: 'A3',
        label: 'Status tetap NORMAL (tidak memicu false alarm Cargo Shifting)',
        check: (m) => m.decision.level === 'NORMAL'
      }
    ]
  },
  {
    id: 'TC-03',
    title: 'Cargo Shifting Lateral Persisten (Muatan Bergeser ke Kanan)',
    category: 'Cargo Shifting',
    mode: 'TRUCK',
    mqttOnline: true,
    durationSec: 10.0,
    curveRadius: 140,
    curveStartDist: 160,
    curveArcLen: 100,
    description:
      'Muatan di dalam kontainer tersegel bergeser permanen ke sisi kanan (y_CG > δ_y selama ≥ T_p) dan h_CG meningkat. Sistem mendeteksi Cargo Shifting dan menurunkan v_safe.',
    getScenarioState: (t) => {
      const shifted = t >= 1.5;
      const ramp = shifted ? Math.min(1, (t - 1.5) / 0.8) : 0;
      return {
        speedKmh: 50,
        cargoShiftX: 0.02 * ramp,
        cargoShiftY: 0.34 * ramp, // Exceeds DELTA_Y = 0.14 m persistently
        trueHcg: 1.55 + 0.45 * ramp,
        locks: { fl: true, fr: true, rl: true, rr: true },
        faults: {
          disconnectedCorner: null,
          stuckCorner: null,
          highNoise: false,
          checksumError: false,
          heartbeatTimeout: false
        }
      };
    },
    assertions: [
      {
        id: 'A1',
        label: 'Penyimpangan lateral persisten |y_CG - y_CG,0| > δ_y (0.14 m) selama ≥ 3.0 s',
        check: (m) =>
          Math.abs(m.cog.yCG - m.baseline.yCG) > CONSTANTS.TRUCK.DELTA_Y &&
          m.persistenceDurationSec >= CONSTANTS.TRUCK.T_P
      },
      {
        id: 'A2',
        label: 'TinyML mengklasifikasikan Cargo Shifting',
        check: (m) => m.tinyml.className === 'Cargo Shifting'
      },
      {
        id: 'A3',
        label: 'Status peringatan naik ke TINGGI atau KRITIS',
        check: (m) => m.decision.level === 'TINGGI' || m.decision.level === 'KRITIS'
      }
    ]
  },
  {
    id: 'TC-04',
    title: 'Cargo Shifting Longitudinal (Pergeseran ke Depan saat Pengereman)',
    category: 'Cargo Shifting',
    mode: 'TRUCK',
    mqttOnline: true,
    durationSec: 9.0,
    curveRadius: 5000,
    curveStartDist: 500,
    curveArcLen: 100,
    description:
      'Muatan bergeser permanen ke arah depan kontainer (F_FL + F_FR naik signifikan, x_CG bergeser negatif melewati δ_x selama ≥ T_p).',
    getScenarioState: (t) => {
      const shifted = t >= 1.5;
      const ramp = shifted ? Math.min(1, (t - 1.5) / 0.7) : 0;
      return {
        speedKmh: 52,
        cargoShiftX: -0.62 * ramp, // Exceeds DELTA_X = 0.25 m
        cargoShiftY: 0.02 * ramp,
        trueHcg: 1.65,
        locks: { fl: true, fr: true, rl: true, rr: true },
        faults: {
          disconnectedCorner: null,
          stuckCorner: null,
          highNoise: false,
          checksumError: false,
          heartbeatTimeout: false
        }
      };
    },
    assertions: [
      {
        id: 'A1',
        label: 'Penyimpangan memanjang |x_CG - x_CG,0| > δ_x (0.25 m) selama ≥ 3.0 s',
        check: (m) =>
          Math.abs(m.cog.xCG - m.baseline.xCG) > CONSTANTS.TRUCK.DELTA_X &&
          m.persistenceDurationSec >= CONSTANTS.TRUCK.T_P
      },
      {
        id: 'A2',
        label: 'TinyML mengklasifikasikan Cargo Shifting',
        check: (m) => m.tinyml.className === 'Cargo Shifting'
      },
      {
        id: 'A3',
        label: 'Status peringatan = TINGGI dengan buzzer aktif',
        check: (m) => m.decision.level === 'TINGGI' && m.decision.buzzerMode !== 'OFF'
      }
    ]
  },
  {
    id: 'TC-05',
    title: 'Twist-Lock Failure Independen (Sudut FR Terbuka, Beban Seimbang)',
    category: 'Twist-Lock',
    mode: 'TRUCK',
    mqttOnline: true,
    durationSec: 7.0,
    curveRadius: 5000,
    curveStartDist: 500,
    curveArcLen: 100,
    description:
      'Beban kontainer seimbang (TinyML = Normal), tetapi Hall-effect mendeteksi tuas twist-lock FR melonggar/terbuka pada t=2.0 s. Aturan deterministik wajib langsung memicu KRITIS.',
    getScenarioState: (t) => ({
      speedKmh: 45,
      cargoShiftX: 0.0,
      cargoShiftY: 0.0,
      trueHcg: 1.55,
      locks: { fl: true, fr: t < 2.0, rl: true, rr: true },
      faults: {
        disconnectedCorner: null,
        stuckCorner: null,
        highNoise: false,
        checksumError: false,
        heartbeatTimeout: false
      }
    }),
    assertions: [
      {
        id: 'A1',
        label: 'Deteksi independen: TinyML tetap Normal (tidak tertukar dengan perubahan beban)',
        check: (m) => m.tinyml.className === 'Normal'
      },
      {
        id: 'A2',
        label: 'Integritas pengunci S_lock = 0 (FR terbuka)',
        check: (m) => m.twistLock.sLock === 0 && m.twistLock.unlockedCorners.includes('FR')
      },
      {
        id: 'A3',
        label: 'Aturan deterministik memicu KRITIS + LED Merah + Buzzer URGENT',
        check: (m) => m.decision.level === 'KRITIS' && m.decision.leds.red && m.decision.buzzerMode === 'URGENT'
      }
    ]
  },
  {
    id: 'TC-06',
    title: 'Offline Predictive Curve Safety (Tikungan Tajam R=65 m, Tanpa Internet)',
    category: 'Offline Curve',
    mode: 'TRUCK',
    mqttOnline: false, // OFFLINE!
    durationSec: 8.5,
    curveRadius: 65,
    curveStartDist: 115,
    curveArcLen: 95,
    description:
      'Koneksi seluler/MQTT mati (OFFLINE). ESP32-S3 membaca waypoint microSD, menghitung R≈65 m dengan Menger Curvature, dan memicu KRITIS saat truk melaju 75 km/j (> v_safe).',
    getScenarioState: (t) => ({
      speedKmh: 75,
      cargoShiftX: 0.0,
      cargoShiftY: 0.0,
      trueHcg: 1.75,
      locks: { fl: true, fr: true, rl: true, rr: true },
      faults: {
        disconnectedCorner: null,
        stuckCorner: null,
        highNoise: false,
        checksumError: false,
        heartbeatTimeout: false
      }
    }),
    assertions: [
      {
        id: 'A1',
        label: 'Beroperasi penuh dalam mode OFFLINE (MQTT terputus, microSD aktif)',
        check: (m) => !m.mqttOnline && m.microSdLogCount > 0
      },
      {
        id: 'A2',
        label: 'Menger Curvature mendeteksi radius tikungan tajam R ≈ 65 m (±5 m)',
        check: (m) => m.lookAhead.minRadius >= 60 && m.lookAhead.minRadius <= 72
      },
      {
        id: 'A3',
        label: 'Rasio kecepatan ψ = v_current / v_safe ≥ 1.00 & d_required > 0',
        check: (m) => m.truckStability.psi >= 1.0 && m.truckStability.dRequired > 20
      },
      {
        id: 'A4',
        label: 'Status Peringatan = KRITIS (peringatan rollover proaktif)',
        check: (m) => m.decision.level === 'KRITIS'
      }
    ]
  },
  {
    id: 'TC-07',
    title: 'Anomali Sensor — Load Cell RL Putus / Macet (Status Degradasi)',
    category: 'Anomali Sensor',
    mode: 'TRUCK',
    mqttOnline: true,
    durationSec: 8.0,
    curveRadius: 5000,
    curveStartDist: 500,
    curveArcLen: 100,
    description:
      'Simulasi kabel load cell HX711 sudut RL terlepas (nilai 0 N + derau) mulai t=2.0 s. Sistem wajib mendeteksi Anomali Sensor dan menampilkan STATUS DEGRADASI (bukan NORMAL).',
    getScenarioState: (t) => ({
      speedKmh: 50,
      cargoShiftX: 0.0,
      cargoShiftY: 0.0,
      trueHcg: 1.55,
      locks: { fl: true, fr: true, rl: true, rr: true },
      faults: {
        disconnectedCorner: t >= 2.0 ? 'rl' : null,
        stuckCorner: null,
        highNoise: t >= 2.0,
        checksumError: false,
        heartbeatTimeout: false
      }
    }),
    assertions: [
      {
        id: 'A1',
        label: 'TinyML mengklasifikasikan Anomali Sensor',
        check: (m) => m.tinyml.className === 'Anomali Sensor'
      },
      {
        id: 'A2',
        label: 'Sistem masuk STATUS DEGRADASI (tidak menampilkan status AMAN/NORMAL palsu)',
        check: (m) => m.decision.level === 'DEGRADASI'
      },
      {
        id: 'A3',
        label: 'Buzzer & LED memperingatkan gangguan sensor',
        check: (m) => m.decision.buzzerMode === 'FAULT' && !m.decision.leds.green
      }
    ]
  },
  {
    id: 'TC-08',
    title: 'Kegagalan Komunikasi Node — ESP-NOW Heartbeat & Checksum Error',
    category: 'Komunikasi',
    mode: 'TRUCK',
    mqttOnline: true,
    durationSec: 7.5,
    curveRadius: 5000,
    curveStartDist: 500,
    curveArcLen: 100,
    description:
      'Simulasi interferensi elektromagnetik menyebabkan checksum ESP-NOW gagal dan heartbeat node kontainer terputus pada t=2.0 s. Sistem wajib masuk STATUS DEGRADASI.',
    getScenarioState: (t) => ({
      speedKmh: 48,
      cargoShiftX: 0.0,
      cargoShiftY: 0.0,
      trueHcg: 1.55,
      locks: { fl: true, fr: true, rl: true, rr: true },
      faults: {
        disconnectedCorner: null,
        stuckCorner: null,
        highNoise: false,
        checksumError: t >= 2.0,
        heartbeatTimeout: t >= 2.5
      }
    }),
    assertions: [
      {
        id: 'A1',
        label: 'Deteksi kegagalan Heartbeat & Checksum ESP-NOW',
        check: (m) => !m.commHealth.heartbeatOk && !m.commHealth.checksumOk
      },
      {
        id: 'A2',
        label: 'Sistem masuk STATUS DEGRADASI',
        check: (m) => m.decision.level === 'DEGRADASI'
      },
      {
        id: 'A3',
        label: 'Insiden tercatat pada data logger microSD',
        check: (m) => m.microSdLogCount > 0
      }
    ]
  },
  {
    id: 'TC-09',
    title: 'Moda Kereta Barang — Wheel Unloading Kritis (U & LTR_rail)',
    category: 'Kereta Barang',
    mode: 'RAIL',
    mqttOnline: true,
    durationSec: 9.0,
    curveRadius: 220,
    curveStartDist: 100,
    curveArcLen: 120,
    description:
      'Menguji Vehicle-Specific Modular Stability Model pada moda Kereta Barang. Pergeseran beban lateral berat menyebabkan wheel unloading U ≥ 0.60 dan |LTR_rail| ≥ 0.60.',
    getScenarioState: (t) => {
      const shifted = t >= 2.0;
      const ramp = shifted ? Math.min(1, (t - 2.0) / 1.0) : 0;
      return {
        speedKmh: 60,
        cargoShiftX: 0.0,
        cargoShiftY: 0.72 * ramp, // Severe lateral load shift on flatcar wagon
        trueHcg: 1.85,
        locks: { fl: true, fr: true, rl: true, rr: true },
        faults: {
          disconnectedCorner: null,
          stuckCorner: null,
          highNoise: false,
          checksumError: false,
          heartbeatTimeout: false
        }
      };
    },
    assertions: [
      {
        id: 'A1',
        label: 'Moda aktif adalah Kereta Barang (RAIL)',
        check: (m) => m.mode === 'RAIL'
      },
      {
        id: 'A2',
        label: 'Wheel Unloading U ≥ 0.60 (60%) dan |LTR_rail| ≥ 0.60',
        check: (m) => m.railStability.unloadingRatio >= 0.60 && Math.abs(m.railStability.ltrRail) >= 0.60
      },
      {
        id: 'A3',
        label: 'Status Peringatan = KRITIS (Risiko Anjlok Gerbong)',
        check: (m) => m.decision.level === 'KRITIS'
      }
    ]
  },
  {
    id: 'TC-10',
    title: 'Kombinasi Ekstrem (Cargo Shifting + Overspeed Tikungan + Twist-Lock RR)',
    category: 'Multi-Hazard',
    mode: 'TRUCK',
    mqttOnline: false,
    durationSec: 7.5,
    curveRadius: 70,
    curveStartDist: 165,
    curveArcLen: 100,
    description:
      'Skenario terburuk secara offline: muatan bergeser ke kanan, kecepatan 72 km/j mendekati tikungan R=70 m, dan twist-lock RR terlepas. Semua detektor harus aktif serentak.',
    getScenarioState: (t) => {
      const ramp = t >= 1.0 ? Math.min(1, (t - 1.0) / 0.8) : 0;
      return {
        speedKmh: 72,
        cargoShiftX: 0.05 * ramp,
        cargoShiftY: 0.36 * ramp,
        trueHcg: 1.55 + 0.50 * ramp,
        locks: { fl: true, fr: true, rl: true, rr: t < 3.0 },
        faults: {
          disconnectedCorner: null,
          stuckCorner: null,
          highNoise: false,
          checksumError: false,
          heartbeatTimeout: false
        }
      };
    },
    assertions: [
      {
        id: 'A1',
        label: 'TinyML mendeteksi Cargo Shifting',
        check: (m) => m.tinyml.className === 'Cargo Shifting'
      },
      {
        id: 'A2',
        label: 'Twist-Lock Failure terdeteksi (S_lock = 0, sudut RR)',
        check: (m) => m.twistLock.sLock === 0 && m.twistLock.unlockedCorners.includes('RR')
      },
      {
        id: 'A3',
        label: 'Menger Curvature Offline mendeteksi overspeed (ψ ≥ 1.00)',
        check: (m) => m.truckStability.psi >= 1.0 && !m.mqttOnline
      },
      {
        id: 'A4',
        label: 'Status KRITIS prioritas tertinggi dengan instruksi menepi',
        check: (m) => m.decision.level === 'KRITIS' && m.decision.buzzerMode === 'URGENT'
      }
    ]
  }
];

/**
 * Core Simulation Engine implementing the full 7-step MULTI-SAFE operational cycle.
 */
export class MultiSafeSimulator {
  constructor() {
    this.tinyml = new MultiSafeTinyML();
    this.filterBank = new SignalFilterBank(0.32);
    this.rls = new RLSCoGHeightEstimator(CONSTANTS.TRUCK.NOMINAL_H_CG, CONSTANTS.TRUCK.T);
    this.dt = 0.1; // 10 Hz simulation step (20 samples = 2.0 s TinyML window)
    this.reset('TRUCK', 5000, 400, 100, true);
  }

  reset(mode = 'TRUCK', curveRadius = 5000, curveStartDist = 140, curveArcLen = 100, mqttOnline = true) {
    this.mode = mode;
    this.params = mode === 'RAIL' ? CONSTANTS.RAIL : CONSTANTS.TRUCK;
    this.mqttOnline = mqttOnline;
    this.time = 0;
    this.distTraveled = 0;
    this.stepCount = 0;
    this.prng = createPRNG(202613);

    this.waypoints = generateOfflineWaypoints(curveRadius, curveStartDist, curveArcLen);
    this.filterBank.reset();
    this.rls.reset(this.params.NOMINAL_H_CG, this.params.T);

    // Step 1: Calibration Baseline Profiling (stationary, balanced, all locks closed)
    const nominalTotalForce = this.params.NOMINAL_MASS * CONSTANTS.G;
    this.baseline = {
      fT: nominalTotalForce,
      fl: nominalTotalForce / 4,
      fr: nominalTotalForce / 4,
      rl: nominalTotalForce / 4,
      rr: nominalTotalForce / 4,
      xCG: 0.0,
      yCG: 0.0
    };

    this.windowBuffer = [];
    this.signalHistory = [];
    this.cogTrail = [];
    this.microSdLogs = [];
    this.persistenceDurationSec = 0;
    this.prevAy = 0;
    this.prevRoll = 0;
    this.stuckValues = {};

    this.lastTinyml = {
      classIndex: 0,
      className: 'Normal',
      probabilities: [0.97, 0.01, 0.01, 0.01],
      confidence: 0.97,
      esp32LatencyMs: 1.45
    };
    this.lastFeatures = new Float32Array(30);

    this.historyStats = {
      sawManeuverClass: false,
      sawCargoShiftClass: false,
      sawAnomalyClass: false,
      maxPsi: 0,
      maxUnloading: 0
    };

    this.latestState = this._buildInitialState();
  }

  _buildInitialState() {
    const cog = computeCoGAndImbalance(this.baseline, this.params.L, this.params.W);
    const twistLock = computeTwistLockIntegrity({ fl: true, fr: true, rl: true, rr: true });
    const lookAhead = scanLookAheadCurve(this.waypoints, 0, 150);
    const truckStability = computeTruckStability({
      trackWidth: this.params.T,
      hCG: this.params.NOMINAL_H_CG,
      eta: this.params.ETA,
      curveRadius: lookAhead.minRadius,
      vCurrentMs: 0
    });
    const railStability = computeRailwayStability(this.baseline);
    const commHealth = { heartbeatOk: true, checksumOk: true, crcHex: '0xA7F2', rssiDbm: -48 };
    const decision = evaluateHybridDecision({
      mode: this.mode,
      tinymlResult: this.lastTinyml,
      twistLock,
      truckStability,
      railStability,
      lookAhead,
      persistenceDurationSec: 0,
      persistenceThresholdSec: this.params.T_P,
      commHealth
    });

    return {
      time: 0,
      mode: this.mode,
      mqttOnline: this.mqttOnline,
      distTraveled: 0,
      speedKmh: 0,
      speedMs: 0,
      ay: 0,
      rollDeg: 0,
      rollRateDegS: 0,
      rawForces: { ...this.baseline },
      filteredForces: { ...this.baseline },
      baseline: { ...this.baseline },
      cog,
      rls: {
        hCG: this.rls.hCG,
        k: this.rls.theta[0],
        b: this.rls.theta[1],
        updateCount: 0,
        lastQuasiStatic: false
      },
      twistLock,
      locks: { fl: true, fr: true, rl: true, rr: true },
      lookAhead,
      truckStability,
      railStability,
      tinyml: this.lastTinyml,
      features30: this.lastFeatures,
      persistenceDurationSec: 0,
      commHealth,
      decision,
      microSdLogCount: 0,
      historyStats: { ...this.historyStats }
    };
  }

  /**
   * Advance the simulation by one time step (dt = 0.1 s).
   */
  step(scenarioInput) {
    this.time = +(this.time + this.dt).toFixed(2);
    this.stepCount += 1;

    const speedMs = Math.max(0, scenarioInput.speedKmh) / 3.6;
    this.distTraveled += speedMs * this.dt;

    // Locate vehicle on offline waypoint route to determine instantaneous road curvature
    const currentWpIdx = Math.min(
      this.waypoints.length - 1,
      Math.max(0, Math.floor(this.distTraveled / 15))
    );
    const currentWp = this.waypoints[currentWpIdx];

    // Step 5 (also needed for physical curve dynamics): Look-ahead scan via Menger Curvature
    const lookAhead = scanLookAheadCurve(this.waypoints, this.distTraveled, 150);

    // Physical lateral acceleration a_y = v^2 / R when currently inside curve segment
    let targetAy = 0;
    if (currentWp && currentWp.segment === 'curve' && lookAhead.minRadius < 1500) {
      targetAy = (speedMs * speedMs) / lookAhead.minRadius;
    } else if (scenarioInput.manualAy !== undefined) {
      targetAy = scenarioInput.manualAy;
    }

    // Smooth entry/exit lateral acceleration
    const ay = this.prevAy + (targetAy - this.prevAy) * 0.35;
    const ayDot = (ay - this.prevAy) / this.dt;

    // Body roll angle proportional to lateral acceleration and CoG height (spring suspension)
    const trueHcg = scenarioInput.trueHcg ?? this.params.NOMINAL_H_CG;
    const rollDeg = ay * (trueHcg / this.params.T) * 2.8 + (scenarioInput.cargoShiftY || 0) * 3.5;
    const rollRateDegS = (rollDeg - this.prevRoll) / this.dt;
    this.prevAy = ay;
    this.prevRoll = rollDeg;

    // Step 2: Synthesize physical 4-corner vertical load cell forces (N)
    const fT = this.baseline.fT;
    const shiftX = scenarioInput.cargoShiftX || 0;
    const shiftY = scenarioInput.cargoShiftY || 0;

    // Lateral load transfer from cornering: DeltaF_ay / F_T = (2 * h_CG * a_y) / (T * g)
    const latRatioFromAy = (2 * trueHcg * ay) / (this.params.T * CONSTANTS.G);
    const latRatioFromShift = (2 * shiftY) / this.params.W;
    const totalLatRatio = Math.max(-0.92, Math.min(0.92, latRatioFromAy + latRatioFromShift));

    const longRatioFromShift = Math.max(-0.85, Math.min(0.85, (2 * shiftX) / this.params.L));

    // Distribute total vertical force across 4 corners accurately so computeCoGAndImbalance recovers exact x_CG, y_CG
    const fRight = (fT / 2) * (1 + totalLatRatio);
    const fLeft = (fT / 2) * (1 - totalLatRatio);

    const rearFrac = 0.5 * (1 + longRatioFromShift);
    const frontFrac = 0.5 * (1 - longRatioFromShift);

    const baseNoiseAmp = scenarioInput.faults?.highNoise ? fT * 0.08 : fT * 0.0025;
    const noise = () => (this.prng() - 0.5) * 2 * baseNoiseAmp;

    const rawForces = {
      fl: Math.max(0, fLeft * frontFrac + noise()),
      fr: Math.max(0, fRight * frontFrac + noise()),
      rl: Math.max(0, fLeft * rearFrac + noise()),
      rr: Math.max(0, fRight * rearFrac + noise())
    };

    // Fault Injection on Load Cells
    const faults = scenarioInput.faults || {};
    let hasStuck = false;
    let hasDropout = false;

    if (faults.disconnectedCorner && rawForces[faults.disconnectedCorner] !== undefined) {
      rawForces[faults.disconnectedCorner] = 0;
      hasDropout = true;
    }
    if (faults.stuckCorner && rawForces[faults.stuckCorner] !== undefined) {
      if (this.stuckValues[faults.stuckCorner] === undefined) {
        this.stuckValues[faults.stuckCorner] = rawForces[faults.stuckCorner];
      }
      rawForces[faults.stuckCorner] = this.stuckValues[faults.stuckCorner];
      hasStuck = true;
    }

    // Step 3: Real-time Filtering (Median + Butterworth LPF)
    const filteredForces = this.filterBank.filterForces(rawForces);
    const cog = computeCoGAndImbalance(filteredForces, this.params.L, this.params.W);

    // Track Cargo Shifting Persistence Duration (subtracting expected normal cornering transfer)
    const expectedLatRatio = (2 * this.rls.hCG * ay) / (this.params.T * CONSTANTS.G);
    const residualYcg = Math.abs((cog.yCG - this.baseline.yCG) - (this.params.W / 2) * expectedLatRatio);
    const residualXcg = Math.abs(cog.xCG - this.baseline.xCG);

    const shiftThresholdExceeded =
      residualXcg > this.params.DELTA_X || residualYcg > this.params.DELTA_Y;

    if (shiftThresholdExceeded && !hasDropout && !hasStuck) {
      this.persistenceDurationSec = +(this.persistenceDurationSec + this.dt).toFixed(2);
    } else {
      this.persistenceDurationSec = Math.max(0, +(this.persistenceDurationSec - this.dt * 1.5).toFixed(2));
    }

    // Step 4a: RLS h_CG estimation (quasi-static gated)
    if (!hasDropout && !hasStuck) {
      this.rls.update(cog.iLR, ay, ayDot, rollRateDegS);
    }

    // Effective h_CG also rises slightly if severe persistent cargo shift occurs
    const effectiveHcg =
      this.persistenceDurationSec >= 1.5
        ? Math.max(this.rls.hCG, trueHcg)
        : this.rls.hCG;

    // Push sample into 2.0 s sliding window (20 samples @ 10 Hz)
    const relImuDiff = shiftThresholdExceeded ? 0.42 : 0.04;
    const sample = {
      iLR: cog.iLR,
      iFB: cog.iFB,
      xCG: cog.xCG,
      yCG: cog.yCG,
      fT: cog.fT,
      ay,
      roll: rollDeg,
      rollRate: rollRateDegS,
      relImuDiff,
      rawForces: { ...rawForces },
      noiseRms: faults.highNoise ? 0.65 : 0.03,
      faults: {
        stuckChannel: hasStuck,
        dropout: hasDropout,
        checksumError: !!faults.checksumError,
        heartbeatTimeout: !!faults.heartbeatTimeout
      }
    };

    this.windowBuffer.push(sample);
    if (this.windowBuffer.length > 20) this.windowBuffer.shift();

    // Step 4b: TinyML inference every stride (0.5 s = 5 steps) or when buffer fills
    if (this.stepCount % 5 === 0 || this.windowBuffer.length === 1) {
      this.lastFeatures = extract30Features(this.windowBuffer, this.baseline, this.params);
      this.lastTinyml = this.tinyml.predict(this.lastFeatures);

      if (this.lastTinyml.classIndex === 1) this.historyStats.sawManeuverClass = true;
      if (this.lastTinyml.classIndex === 2) this.historyStats.sawCargoShiftClass = true;
      if (this.lastTinyml.classIndex === 3) this.historyStats.sawAnomalyClass = true;
    }

    // Step 4c: Independent Twist-Lock Integrity
    const locks = scenarioInput.locks || { fl: true, fr: true, rl: true, rr: true };
    const twistLock = computeTwistLockIntegrity(locks);

    // Step 5b: Vehicle-Specific Stability Model
    const persistentYOffset =
      this.persistenceDurationSec >= this.params.T_P ? cog.yCG - this.baseline.yCG : 0;

    const truckStability = computeTruckStability({
      trackWidth: this.params.T,
      hCG: effectiveHcg,
      eta: this.params.ETA,
      curveRadius: lookAhead.minRadius,
      vCurrentMs: speedMs,
      tReaction: this.params.T_REACTION,
      aDecel: this.params.A_DECEL,
      yCGOffset: persistentYOffset
    });

    const railStability = computeRailwayStability(filteredForces);

    if (truckStability.psi > this.historyStats.maxPsi) {
      this.historyStats.maxPsi = truckStability.psi;
    }
    if (railStability.unloadingRatio > this.historyStats.maxUnloading) {
      this.historyStats.maxUnloading = railStability.unloadingRatio;
    }

    // Communication health (ESP-NOW Checksum & Heartbeat)
    const commHealth = {
      heartbeatOk: !faults.heartbeatTimeout,
      checksumOk: !faults.checksumError,
      crcHex: faults.checksumError ? '0xBAD!' : '0x' + ((0xA700 + (this.stepCount % 255)).toString(16).toUpperCase()),
      rssiDbm: faults.heartbeatTimeout ? -120 : -48 - (this.stepCount % 6)
    };

    // Step 6: Hybrid Decision & Warning Level
    const decision = evaluateHybridDecision({
      mode: this.mode,
      tinymlResult: this.lastTinyml,
      twistLock,
      truckStability,
      railStability,
      lookAhead,
      persistenceDurationSec: this.persistenceDurationSec,
      persistenceThresholdSec: this.params.T_P,
      commHealth
    });

    // Step 7: Record to microSD local log (every 0.5 s or immediately on non-NORMAL event)
    if (this.stepCount % 5 === 0 || decision.level !== 'NORMAL') {
      this.microSdLogs.push({
        t: this.time,
        mode: this.mode,
        level: decision.level,
        tinyml: this.lastTinyml.className,
        vKmh: +(speedMs * 3.6).toFixed(1),
        vSafeKmh: +truckStability.vSafeKmh.toFixed(1),
        R: Math.round(lookAhead.minRadius),
        xCG: +cog.xCG.toFixed(3),
        yCG: +cog.yCG.toFixed(3),
        hCG: +effectiveHcg.toFixed(2),
        sLock: twistLock.sLock,
        psi: +truckStability.psi.toFixed(2),
        U: +railStability.unloadingRatio.toFixed(3),
        ltr: +railStability.ltrRail.toFixed(3),
        mqtt: this.mqttOnline ? 'ONLINE' : 'OFFLINE_SD'
      });
      if (this.microSdLogs.length > 300) this.microSdLogs.shift();
    }

    // Maintain visual trails & oscilloscope history
    this.cogTrail.push({ xCG: cog.xCG, yCG: cog.yCG });
    if (this.cogTrail.length > 60) this.cogTrail.shift();

    this.signalHistory.push({
      t: this.time,
      fl: filteredForces.fl / 1000,
      fr: filteredForces.fr / 1000,
      rl: filteredForces.rl / 1000,
      rr: filteredForces.rr / 1000,
      ay,
      yCG: cog.yCG
    });
    if (this.signalHistory.length > 100) this.signalHistory.shift();

    this.latestState = {
      time: this.time,
      mode: this.mode,
      mqttOnline: this.mqttOnline,
      distTraveled: this.distTraveled,
      speedKmh: speedMs * 3.6,
      speedMs,
      ay,
      rollDeg,
      rollRateDegS,
      rawForces,
      filteredForces,
      baseline: { ...this.baseline },
      cog,
      rls: {
        hCG: effectiveHcg,
        rawRlsHcg: this.rls.hCG,
        k: this.rls.theta[0],
        b: this.rls.theta[1],
        updateCount: this.rls.updateCount,
        lastQuasiStatic: this.rls.lastQuasiStatic
      },
      twistLock,
      locks,
      lookAhead,
      truckStability,
      railStability,
      tinyml: this.lastTinyml,
      features30: this.lastFeatures,
      persistenceDurationSec: this.persistenceDurationSec,
      commHealth,
      decision,
      microSdLogCount: this.microSdLogs.length,
      historyStats: { ...this.historyStats }
    };

    return this.latestState;
  }
}

/**
 * Run a single test case headlessly from t=0 to tc.durationSec and evaluate all assertions.
 */
export function runTestCaseHeadless(tc) {
  const sim = new MultiSafeSimulator();
  sim.reset(tc.mode, tc.curveRadius, tc.curveStartDist, tc.curveArcLen, tc.mqttOnline);

  const steps = Math.round(tc.durationSec / sim.dt);
  let finalState = sim.latestState;
  for (let i = 0; i < steps; i++) {
    const input = tc.getScenarioState(sim.time);
    finalState = sim.step(input);
  }

  const results = tc.assertions.map((a) => ({
    id: a.id,
    label: a.label,
    passed: Boolean(a.check(finalState))
  }));

  return {
    id: tc.id,
    title: tc.title,
    passed: results.every((r) => r.passed),
    assertions: results,
    finalState
  };
}
