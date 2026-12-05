/**
 * MULTI-SAFE Physics & Signal Processing Engine
 * Exact mathematical implementation per GEMASTIK 2026 Kelompok 13 specification.
 */

export const CONSTANTS = {
  G: 9.81,                  // Gravitational acceleration (m/s^2)
  EARTH_RADIUS: 6371000,    // Earth radius R_E (m)
  // Default Truck (20ft container trailer) physical parameters
  TRUCK: {
    L: 5.85,                // Longitudinal sensor spacing (m)
    W: 2.26,                // Lateral sensor spacing (m)
    T: 2.05,                // Track width (m)
    ETA: 0.65,              // Safety factor (0 < eta < 1)
    T_REACTION: 1.5,        // Driver reaction time (s)
    A_DECEL: 2.8,           // Comfortable deceleration (m/s^2)
    DELTA_X: 0.25,          // Longitudinal CoG shift threshold (m)
    DELTA_Y: 0.14,          // Lateral CoG shift threshold (m)
    T_P: 3.0,               // Persistence duration threshold (s)
    NOMINAL_MASS: 18000,    // Nominal container + cargo mass (kg)
    NOMINAL_H_CG: 1.55,     // Nominal CoG height (m)
  },
  // Default Railway (flatcar container wagon) physical parameters
  RAIL: {
    L: 12.2,                // Longitudinal spacing (m)
    W: 2.26,                // Lateral spacing (m)
    T: 1.067,               // Indonesian standard Cape gauge track width (m)
    ETA: 0.60,              // Safety factor
    T_REACTION: 2.0,        // Machinist reaction time (s)
    A_DECEL: 1.0,           // Freight train service deceleration (m/s^2)
    DELTA_X: 0.45,          // Longitudinal CoG shift threshold (m)
    DELTA_Y: 0.12,          // Lateral CoG shift threshold (m)
    T_P: 3.0,               // Persistence duration threshold (s)
    NOMINAL_MASS: 24000,    // Nominal container + cargo mass (kg)
    NOMINAL_H_CG: 1.65,     // Nominal CoG height (m)
  }
};

/**
 * 1) Horizontal CoG Projection & Imbalance Ratios
 * x_CG = (L/2) * [(F_RL + F_RR) - (F_FL + F_FR)] / F_T
 * y_CG = (W/2) * [(F_FR + F_RR) - (F_FL + F_RL)] / F_T
 * F_T  = F_FL + F_FR + F_RL + F_RR
 */
export function computeCoGAndImbalance(forces, L, W) {
  const { fl, fr, rl, rr } = forces;
  const fT = fl + fr + rl + rr;

  if (fT <= 1e-3) {
    return {
      fT: 0,
      xCG: 0,
      yCG: 0,
      iLR: 0,
      iFB: 0,
      deltaF: 0,
      valid: false
    };
  }

  const fLeft = fl + rl;
  const fRight = fr + rr;
  const fFront = fl + fr;
  const fRear = rl + rr;

  const deltaF = fRight - fLeft;
  const iLR = deltaF / fT;
  const iFB = (fRear - fFront) / fT;

  const xCG = (L / 2) * iFB;
  const yCG = (W / 2) * iLR;

  return {
    fT,
    xCG,
    yCG,
    iLR,
    iFB,
    deltaF,
    fLeft,
    fRight,
    fFront,
    fRear,
    valid: true
  };
}

/**
 * 2) Recursive Least Squares (RLS) Estimator for Effective CoG Height (h_CG)
 * Model: DeltaF / F_T = k * a_y + b
 * h_CG = (DeltaF * T * g) / (2 * F_T * a_y) = (k * T * g) / 2
 * Updates ONLY under quasi-static conditions.
 */
export class RLSCoGHeightEstimator {
  constructor(initialHcg = 1.55, trackWidth = 2.05, lambda = 0.985) {
    this.trackWidth = trackWidth;
    this.lambda = lambda;
    this.reset(initialHcg, trackWidth);
  }

  reset(initialHcg = 1.55, trackWidth = this.trackWidth) {
    this.trackWidth = trackWidth;
    // Initial slope k derived from initial h_CG: k = 2 * h_CG / (T * g)
    const k0 = (2 * initialHcg) / (this.trackWidth * CONSTANTS.G);
    this.theta = [k0, 0.0]; // [k, b]
    // 2x2 Covariance matrix P (higher initial uncertainty on slope k, tight prior on calibrated bias b)
    this.P = [
      [5.0, 0.0],
      [0.0, 0.02]
    ];
    this.hCG = initialHcg;
    this.updateCount = 0;
    this.lastQuasiStatic = false;
  }

  /**
   * Update RLS if quasi-static condition holds.
   * @param {number} deltaFOverFT - Measured (F_right - F_left) / F_T
   * @param {number} ay - Lateral acceleration (m/s^2)
   * @param {number} ayDot - Rate of change of lateral acceleration (m/s^3)
   * @param {number} rollRate - Roll angular velocity (deg/s)
   */
  update(deltaFOverFT, ay, ayDot, rollRate) {
    // Quasi-static gate: meaningful lateral acceleration, low jerk, low roll rate
    const isQuasiStatic =
      Math.abs(ay) >= 0.45 &&
      Math.abs(ayDot) <= 1.2 &&
      Math.abs(rollRate) <= 6.0;

    this.lastQuasiStatic = isQuasiStatic;
    if (!isQuasiStatic) {
      return this.hCG;
    }

    const phi = [ay, 1.0];
    const P = this.P;
    const lam = this.lambda;

    // P * phi
    const pPhi0 = P[0][0] * phi[0] + P[0][1] * phi[1];
    const pPhi1 = P[1][0] * phi[0] + P[1][1] * phi[1];

    // Denominator: lambda + phi^T * P * phi
    const denom = lam + phi[0] * pPhi0 + phi[1] * pPhi1;
    if (denom <= 1e-9) return this.hCG;

    // Kalman gain K = (P * phi) / denom
    const K0 = pPhi0 / denom;
    const K1 = pPhi1 / denom;

    // Prediction error e = y - phi^T * theta
    const yHat = phi[0] * this.theta[0] + phi[1] * this.theta[1];
    const err = deltaFOverFT - yHat;

    // Update parameters theta = theta + K * err
    this.theta[0] += K0 * err;
    this.theta[1] += K1 * err;

    // Update covariance P = (P - K * phi^T * P) / lambda
    const nextP00 = (P[0][0] - K0 * pPhi0) / lam;
    const nextP01 = (P[0][1] - K0 * pPhi1) / lam;
    const nextP10 = (P[1][0] - K1 * pPhi0) / lam;
    const nextP11 = (P[1][1] - K1 * pPhi1) / lam;

    this.P = [
      [nextP00, nextP01],
      [nextP10, nextP11]
    ];

    // Compute h_CG = k * T * g / 2, clamped to physical container bounds [0.6 m, 3.2 m]
    const rawHcg = (this.theta[0] * this.trackWidth * CONSTANTS.G) / 2;
    this.hCG = Math.max(0.6, Math.min(3.2, rawHcg));
    this.updateCount += 1;

    return this.hCG;
  }
}

/**
 * 3) Offline Curve Radius via Menger Curvature
 * Planar projection:
 *   x = R_E * (lambda - lambda_0) * cos(phi_0)
 *   y = R_E * (phi - phi_0)
 * Curvature radius:
 *   R = (a * b * c) / (2 * D)
 *   D = |(x2 - x1)*(y3 - y1) - (y2 - y1)*(x3 - x1)|
 */
export function latLonToPlanar(latDeg, lonDeg, refLatDeg, refLonDeg) {
  const deg2rad = Math.PI / 180;
  const phi = latDeg * deg2rad;
  const lam = lonDeg * deg2rad;
  const phi0 = refLatDeg * deg2rad;
  const lam0 = refLonDeg * deg2rad;

  return {
    x: CONSTANTS.EARTH_RADIUS * (lam - lam0) * Math.cos(phi0),
    y: CONSTANTS.EARTH_RADIUS * (phi - phi0)
  };
}

export function computeMengerRadius(p1, p2, p3) {
  const a = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const b = Math.hypot(p3.x - p2.x, p3.y - p2.y);
  const c = Math.hypot(p3.x - p1.x, p3.y - p1.y);

  const D = Math.abs((p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x));

  if (D < 1e-3 || a < 1e-3 || b < 1e-3 || c < 1e-3) {
    return { radius: 9999, isStraight: true, a, b, c, D };
  }

  const radius = (a * b * c) / (2 * D);
  return {
    radius: Math.min(radius, 9999),
    isStraight: radius > 1500,
    a,
    b,
    c,
    D
  };
}

export function computeMengerRadiusFromWaypoints(wp1, wp2, wp3) {
  const p1 = latLonToPlanar(wp1.lat, wp1.lon, wp1.lat, wp1.lon);
  const p2 = latLonToPlanar(wp2.lat, wp2.lon, wp1.lat, wp1.lon);
  const p3 = latLonToPlanar(wp3.lat, wp3.lon, wp1.lat, wp1.lon);
  return computeMengerRadius(p1, p2, p3);
}

/**
 * 4) Truck Stability Model (Rollover Risk & Safe Speed Limit)
 * SSF = T / (2 * h_CG)
 * a_y,allow = eta * SSF * g
 * v_safe = sqrt(R * a_y,allow)
 * d_required = v_current * T_reaction + max(0, v_current^2 - v_safe^2) / (2 * a_decel)
 * psi = v_current / v_safe
 */
export function computeTruckStability({
  trackWidth,
  hCG,
  eta,
  curveRadius,
  vCurrentMs,
  tReaction = CONSTANTS.TRUCK.T_REACTION,
  aDecel = CONSTANTS.TRUCK.A_DECEL,
  yCGOffset = 0
}) {
  // Effective track margin reduced slightly if lateral CoG shifted persistently
  const effectiveTrack = Math.max(0.5, trackWidth - 2 * Math.abs(yCGOffset));
  const safeHcg = Math.max(0.5, hCG);
  const ssf = effectiveTrack / (2 * safeHcg);
  const ayAllow = eta * ssf * CONSTANTS.G;

  // On straight road (R >= 1500m), cap v_safe to realistic highway maximum (90 km/h = 25 m/s)
  const rawVsafe = Math.sqrt(Math.max(10, curveRadius) * ayAllow);
  const vSafeMs = Math.min(rawVsafe, 25.0);

  const brakingTerm =
    vCurrentMs > vSafeMs
      ? (vCurrentMs * vCurrentMs - vSafeMs * vSafeMs) / (2 * aDecel)
      : 0;
  const dRequired = vCurrentMs > vSafeMs ? vCurrentMs * tReaction + brakingTerm : 0;

  const psi = vSafeMs > 1e-3 ? vCurrentMs / vSafeMs : 0;

  return {
    ssf,
    ayAllow,
    vSafeMs,
    vSafeKmh: vSafeMs * 3.6,
    vCurrentKmh: vCurrentMs * 3.6,
    dRequired,
    psi
  };
}

/**
 * 5) Railway Stability Model (Wheel Unloading & Lateral Load Transfer Ratio)
 * U = (Q_0 - Q_min) / Q_0
 * LTR_rail = (Q_R - Q_L) / (Q_R + Q_L)
 */
export function computeRailwayStability(forces) {
  const { fl, fr, rl, rr } = forces;
  const fT = fl + fr + rl + rr;
  if (fT <= 1e-3) {
    return {
      q0: 0,
      qMin: 0,
      qLeft: 0,
      qRight: 0,
      unloadingRatio: 0,
      ltrRail: 0
    };
  }

  const q0 = fT / 4;
  const qMin = Math.min(fl, fr, rl, rr);
  const qLeft = fl + rl;
  const qRight = fr + rr;

  const unloadingRatio = Math.max(0, (q0 - qMin) / q0);
  const ltrRail = (qRight - qLeft) / (qRight + qLeft);

  return {
    q0,
    qMin,
    qLeft,
    qRight,
    unloadingRatio,
    ltrRail
  };
}

/**
 * 6) Independent Twist-Lock Integrity
 * S_lock = prod(i=1..4) S_i, S_i in {0, 1}
 */
export function computeTwistLockIntegrity(locks) {
  const sFL = locks.fl ? 1 : 0;
  const sFR = locks.fr ? 1 : 0;
  const sRL = locks.rl ? 1 : 0;
  const sRR = locks.rr ? 1 : 0;
  const sLock = sFL * sFR * sRL * sRR;

  const unlockedCorners = [];
  if (!sFL) unlockedCorners.push('FL');
  if (!sFR) unlockedCorners.push('FR');
  if (!sRL) unlockedCorners.push('RL');
  if (!sRR) unlockedCorners.push('RR');

  return {
    sLock,
    allLocked: sLock === 1,
    unlockedCorners
  };
}

/**
 * Real-time Signal Filters:
 * - 3-point Median Filter (removes impulsive spikes)
 * - 1st/2nd-order Low-Pass Butterworth-style exponential filter (attenuates road vibration)
 */
export class SignalFilterBank {
  constructor(alpha = 0.25) {
    this.alpha = alpha;
    this.reset();
  }

  reset() {
    this.history = { fl: [], fr: [], rl: [], rr: [] };
    this.lpf = { fl: null, fr: null, rl: null, rr: null };
  }

  median3(arr, val) {
    arr.push(val);
    if (arr.length > 3) arr.shift();
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  filterForces(rawForces) {
    const out = {};
    for (const key of ['fl', 'fr', 'rl', 'rr']) {
      const med = this.median3(this.history[key], rawForces[key]);
      if (this.lpf[key] === null) {
        this.lpf[key] = med;
      } else {
        this.lpf[key] = this.alpha * med + (1 - this.alpha) * this.lpf[key];
      }
      out[key] = this.lpf[key];
    }
    return out;
  }
}

/**
 * Generate offline microSD waypoint road geometry with a configurable curve radius R.
 * Produces realistic WGS84 (lat, lon) coordinates so Menger Curvature computes the actual R.
 */
export function generateOfflineWaypoints(curveRadius = 120, curveStartDist = 140, curveArcLen = 110) {
  const refLat = -7.0500; // Semarang / Undip reference
  const refLon = 110.4380;
  const step = 15; // 15m waypoint spacing
  const pointsPlanar = [];

  // 1) Straight approach segment
  let x = 0;
  let y = 0;
  let heading = 0; // moving along +x

  for (let d = 0; d < curveStartDist; d += step) {
    pointsPlanar.push({ x, y, dist: d, segment: 'straight' });
    x += step * Math.cos(heading);
    y += step * Math.sin(heading);
  }

  // 2) Circular curve segment of exact radius R (turns left, +y)
  const isCurve = curveRadius < 1500;
  const numCurveSteps = Math.max(4, Math.round(curveArcLen / step));
  const dTheta = isCurve ? step / curveRadius : 0;

  let distAcc = curveStartDist;
  for (let i = 0; i < numCurveSteps; i++) {
    pointsPlanar.push({ x, y, dist: distAcc, segment: isCurve ? 'curve' : 'straight' });
    heading += dTheta;
    x += step * Math.cos(heading);
    y += step * Math.sin(heading);
    distAcc += step;
  }

  // 3) Straight exit segment
  for (let i = 0; i < 10; i++) {
    pointsPlanar.push({ x, y, dist: distAcc, segment: 'exit' });
    x += step * Math.cos(heading);
    y += step * Math.sin(heading);
    distAcc += step;
  }

  // Convert planar back to WGS84 lat/lon for realistic microSD CSV representation
  const cosPhi0 = Math.cos((refLat * Math.PI) / 180);
  return pointsPlanar.map((pt, idx) => {
    const lat = refLat + (pt.y / CONSTANTS.EARTH_RADIUS) * (180 / Math.PI);
    const lon = refLon + (pt.x / (CONSTANTS.EARTH_RADIUS * cosPhi0)) * (180 / Math.PI);
    return {
      idx,
      x: pt.x,
      y: pt.y,
      lat,
      lon,
      dist: pt.dist,
      segment: pt.segment
    };
  });
}

/**
 * Scan ahead along offline waypoints within look-ahead distance D_look
 * and compute minimum Menger Curvature radius ahead.
 */
export function scanLookAheadCurve(waypoints, currentDist, lookAheadDist = 150) {
  let minRadius = 9999;
  let minIdx = -1;
  let distToCurve = lookAheadDist;
  let activeTriple = null;

  for (let i = 0; i < waypoints.length - 2; i++) {
    const wpMid = waypoints[i + 1];
    if (wpMid.dist >= currentDist - 10 && wpMid.dist <= currentDist + lookAheadDist) {
      const res = computeMengerRadiusFromWaypoints(waypoints[i], waypoints[i + 1], waypoints[i + 2]);
      if (res.radius < minRadius) {
        minRadius = res.radius;
        minIdx = i + 1;
        distToCurve = Math.max(0, wpMid.dist - currentDist);
        activeTriple = [waypoints[i], waypoints[i + 1], waypoints[i + 2]];
      }
    }
  }

  return {
    minRadius,
    distToCurve,
    minIdx,
    activeTriple,
    isStraight: minRadius > 1500
  };
}
