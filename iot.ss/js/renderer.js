/**
 * MULTI-SAFE Smooth 60 FPS Animated Visual Renderers
 * 1. Silky-smooth interpolated Vehicle & Container Scene:
 *    - Parallax sky, clouds, hills, trees, road/railway & ground shadow
 *    - Detailed Truck / Freight Train with spinning wheels, headlights, brake/hazard lights
 *    - X-Ray ISO Container with strapped cargo crates that visibly slide & show force arrows
 *    - Animated GNSS dome ping, ESP-NOW wireless waves (or broken signal), Twist-Lock latches, Load Cell sparks
 *    - Upgraded Rear-View Tilt Inset with live compressing suspension springs, wheel unloading & CoG plumb line
 * 2. Real-Time Sensor Signal Oscilloscope (for collapsible Technical Details)
 */

function setupHiDPI(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(120, Math.round(rect.width));
  const h = Math.max(120, Math.round(rect.height));
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function getStatusColor(level) {
  switch (level) {
    case 'NORMAL': return '#16a34a';
    case 'WASPADA': return '#d97706';
    case 'TINGGI': return '#ea580c';
    case 'KRITIS': return '#dc2626';
    case 'DEGRADASI': return '#7c3aed';
    default: return '#2563eb';
  }
}

// Persistent smooth visual state for true 60 FPS interpolation between 10 Hz physics steps
const vis = {
  initialized: false,
  dist: 0,
  rollDeg: 0,
  xCG: 0,
  yCG: 0,
  hCG: 1.55,
  unloading: 0,
  speedMs: 0
};

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function drawWheel(ctx, cx, cy, r, angle, isRail = false) {
  ctx.save();
  ctx.translate(cx, cy);

  // Subtle tire shadow
  ctx.beginPath();
  ctx.ellipse(0, r - 1, r * 0.95, 3, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.fill();

  ctx.rotate(angle);

  // Tire / steel wheel body
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = isRail ? '#475569' : '#1e293b';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = isRail ? '#cbd5e1' : '#0f172a';
  ctx.stroke();

  // Inner metallic rim
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
  ctx.fillStyle = '#e2e8f0';
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Hub & lug bolts so rotation looks crisp
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 0.38, Math.sin(a) * r * 0.38, Math.max(1.2, r * 0.08), 0, Math.PI * 2);
    ctx.fillStyle = '#334155';
    ctx.fill();
  }

  ctx.restore();
}

function drawCoilSpring(ctx, x, yTop, yBottom, coils = 4) {
  const h = Math.max(6, yBottom - yTop);
  const step = h / coils;
  ctx.beginPath();
  ctx.moveTo(x, yTop);
  for (let i = 0; i < coils; i++) {
    const dir = i % 2 === 0 ? 4.5 : -4.5;
    ctx.lineTo(x + dir, yTop + step * (i + 0.5));
  }
  ctx.lineTo(x, yBottom);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

function drawCalloutPill(ctx, x, y, text, bgColor, textColor = '#ffffff', align = 'center') {
  ctx.save();
  ctx.font = '700 10.5px system-ui, -apple-system, sans-serif';
  const metrics = ctx.measureText(text);
  const padX = 8;
  const pillW = metrics.width + padX * 2;
  const pillH = 21;

  let drawX = x - pillW / 2;
  if (align === 'left') drawX = x;
  if (align === 'right') drawX = x - pillW;

  ctx.shadowColor = 'rgba(15, 23, 42, 0.2)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(drawX, y - pillH / 2, pillW, pillH, 999);
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, drawX + pillW / 2, y + 0.5);
  ctx.restore();
}

/**
 * 1. Main Smooth 60 FPS Animated Vehicle & Container Scene
 */
export function renderVehicleAnimationCanvas(canvas, state, params, animPhase, dtSec = 0.016, isPlaying = true) {
  const { ctx, w, h } = setupHiDPI(canvas);
  ctx.clearRect(0, 0, w, h);

  // Smoothly interpolate visual parameters at 60 FPS
  const smoothRate = Math.min(1, dtSec * 8.5);
  if (!vis.initialized || Math.abs(state.distTraveled - vis.dist) > 25) {
    vis.initialized = true;
    vis.dist = state.distTraveled;
    vis.rollDeg = state.rollDeg;
    vis.xCG = state.cog.xCG;
    vis.yCG = state.cog.yCG;
    vis.hCG = state.rls.hCG;
    vis.unloading = state.railStability.unloadingRatio;
    vis.speedMs = state.speedMs;
  } else {
    if (isPlaying) {
      vis.dist += state.speedMs * dtSec;
      // Gently pull toward authoritative physics distance to prevent drift
      vis.dist = lerp(vis.dist, state.distTraveled, 0.12);
    }
    vis.rollDeg = lerp(vis.rollDeg, state.rollDeg, smoothRate);
    vis.xCG = lerp(vis.xCG, state.cog.xCG, smoothRate);
    vis.yCG = lerp(vis.yCG, state.cog.yCG, smoothRate);
    vis.hCG = lerp(vis.hCG, state.rls.hCG, smoothRate);
    vis.unloading = lerp(vis.unloading, state.railStability.unloadingRatio, smoothRate);
    vis.speedMs = lerp(vis.speedMs, state.speedMs, smoothRate);
  }

  const isRail = state.mode === 'RAIL';
  const statusColor = getStatusColor(state.decision.level);
  const isWarning = state.decision.level !== 'NORMAL';
  const isCritical = state.decision.level === 'KRITIS';
  const pulse = 0.5 + 0.5 * Math.sin(animPhase * 7);
  const blink = Math.sin(animPhase * 10) > 0;

  const groundY = Math.round(h * 0.74);

  // --- 1. SKY & PARALLAX SCENERY ---
  const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGrad.addColorStop(0, '#dbeafe');
  skyGrad.addColorStop(0.65, '#eff6ff');
  skyGrad.addColorStop(1, '#f8fafc');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, groundY);

  // Soft distant hills (slow parallax)
  const hillOffset = (vis.dist * 2.5) % 320;
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  for (let x = -320; x <= w + 320; x += 160) {
    const hx = x - hillOffset;
    ctx.quadraticCurveTo(hx + 80, groundY - 46, hx + 160, groundY);
  }
  ctx.lineTo(w, groundY);
  ctx.closePath();
  ctx.fill();

  // Soft clouds
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  const cloudOffset = (animPhase * 10 + vis.dist * 1.2) % (w + 180);
  for (let i = 0; i < 3; i++) {
    const cx = w + 90 - ((cloudOffset + i * 220) % (w + 180));
    const cy = 36 + (i % 2) * 20;
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.arc(cx + 15, cy - 5, 19, 0, Math.PI * 2);
    ctx.arc(cx + 32, cy, 13, 0, Math.PI * 2);
    ctx.fill();
  }

  // Roadside trees / distance posts (medium parallax)
  const treeSpacing = 170;
  const treeOffset = (vis.dist * 14) % treeSpacing;
  for (let x = w + 40 - treeOffset; x > -40; x -= treeSpacing) {
    // Trunk
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x - 2, groundY - 24, 4, 20);
    // Foliage
    ctx.beginPath();
    ctx.arc(x, groundY - 30, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#bbf7d0';
    ctx.fill();
  }

  // --- 2. ROAD / RAILWAY TRACK ---
  ctx.fillStyle = '#dcfce7';
  ctx.fillRect(0, groundY - 5, w, 9);

  if (isRail) {
    // Gravel ballast bed
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, groundY, w, h - groundY);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, groundY + 26, w, h - groundY - 26);

    const tieOffset = (vis.dist * 26) % 24;
    ctx.fillStyle = '#64748b';
    for (let x = -tieOffset; x < w + 24; x += 24) {
      ctx.fillRect(x, groundY + 5, 9, 18);
    }
    // Steel rails with highlight
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, groundY + 6, w, 4);
    ctx.fillRect(0, groundY + 18, w, 4);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, groundY + 6, w, 1.5);
    ctx.fillRect(0, groundY + 18, w, 1.5);
  } else {
    // Asphalt road
    const roadGrad = ctx.createLinearGradient(0, groundY, 0, h);
    roadGrad.addColorStop(0, '#334155');
    roadGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = roadGrad;
    ctx.fillRect(0, groundY, w, h - groundY);

    // Crisp white shoulder line
    ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.fillRect(0, groundY + 3, w, 2.5);

    // Moving highway center dashes
    const dashOffset = (vis.dist * 28) % 56;
    ctx.fillStyle = '#facc15';
    for (let x = -dashOffset; x < w + 56; x += 56) {
      ctx.beginPath();
      ctx.roundRect(x, groundY + 28, 28, 4, 2);
      ctx.fill();
    }
  }

  // --- 3. UPCOMING CURVE WARNING SIGN (Smoothly slides in as curve approaches) ---
  if (!state.lookAhead.isStraight) {
    const approachFrac = Math.max(0, Math.min(1, state.lookAhead.distToCurve / 150));
    const signX = w - 42 - (1 - approachFrac) * 28;
    const signY = groundY - 58;

    ctx.fillStyle = '#64748b';
    ctx.fillRect(signX - 2, signY + 14, 4, 46);

    ctx.save();
    ctx.translate(signX, signY);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-14, -14, 28, 28, 3);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Curve arrow inside diamond
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(signX + 4, signY + 7);
    ctx.quadraticCurveTo(signX + 4, signY - 5, signX - 6, signY - 5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(signX - 3, signY - 8);
    ctx.lineTo(signX - 7, signY - 5);
    ctx.lineTo(signX - 3, signY - 2);
    ctx.stroke();

    drawCalloutPill(
      ctx,
      signX,
      signY - 29,
      `R=${Math.round(state.lookAhead.minRadius)}m (${Math.round(state.lookAhead.distToCurve)}m)`,
      state.truckStability.psi >= 1.0 ? '#dc2626' : '#d97706'
    );
  }

  // --- 4. VEHICLE (TRUCK OR FREIGHT TRAIN) ---
  const vehScale = Math.min(1.04, w / 520);
  const wheelAngle = vis.dist * 2.1;
  const speedBounce = vis.speedMs > 0.5 ? Math.sin(animPhase * 15) * 0.9 : 0;

  const baseX = Math.round(w * 0.06);
  const chassisY = groundY - 25 * vehScale + speedBounce;
  const contW = 215 * vehScale;
  const contH = 92 * vehScale;
  const contX = baseX + 12 * vehScale;
  const contY = chassisY - contH - 7 * vehScale;

  // Soft vehicle ground shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.beginPath();
  ctx.ellipse(
    contX + (contW + (isRail ? 10 : 72) * vehScale) / 2,
    groundY + 4,
    (contW + (isRail ? 30 : 95) * vehScale) / 2,
    6,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Motion speed lines behind vehicle when fast
  if (vis.speedMs > 15) {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const ly = contY + 18 + i * 28;
      const lx = contX - 10 - ((animPhase * 120 + i * 19) % 24);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx - 18, ly);
      ctx.stroke();
    }
  }

  // Chassis / Flatcar frame
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.roundRect(contX - 8, chassisY - 6 * vehScale, contW + (isRail ? 30 : 88) * vehScale, 12 * vehScale, 4);
  ctx.fill();

  // Brake tail-light on rear of trailer
  ctx.fillStyle = isWarning ? '#ef4444' : '#991b1b';
  ctx.fillRect(contX - 9, chassisY - 5 * vehScale, 4, 8 * vehScale);
  if (isWarning) {
    ctx.beginPath();
    ctx.arc(contX - 9, chassisY - 1 * vehScale, 8 + pulse * 4, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(239, 68, 68, ${0.25 + pulse * 0.25})`;
    ctx.fill();
  }

  let cabX = contX + contW + 10 * vehScale;
  const cabW = 68 * vehScale;
  const cabH = 76 * vehScale;
  const cabY = chassisY - cabH;

  if (isRail) {
    // Bogie frames + steel wheels
    ctx.fillStyle = '#334155';
    ctx.fillRect(contX + 14 * vehScale, chassisY + 3 * vehScale, 52 * vehScale, 7 * vehScale);
    ctx.fillRect(contX + contW - 66 * vehScale, chassisY + 3 * vehScale, 52 * vehScale, 7 * vehScale);

    drawWheel(ctx, contX + 26 * vehScale, groundY - 11 * vehScale, 11.5 * vehScale, wheelAngle, true);
    drawWheel(ctx, contX + 54 * vehScale, groundY - 11 * vehScale, 11.5 * vehScale, wheelAngle, true);
    drawWheel(ctx, contX + contW - 54 * vehScale, groundY - 11 * vehScale, 11.5 * vehScale, wheelAngle, true);
    drawWheel(ctx, contX + contW - 26 * vehScale, groundY - 11 * vehScale, 11.5 * vehScale, wheelAngle, true);

    // Locomotive coupler nose on right
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.roundRect(contX + contW + 12, chassisY - 18 * vehScale, 20 * vehScale, 20 * vehScale, 4);
    ctx.fill();
  } else {
    // Detailed Truck Cab
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(cabX, cabY, cabW, cabH, [8, 18, 4, 4]);
    ctx.fill();
    ctx.stroke();

    // Aerodynamic roof fairing
    ctx.fillStyle = '#2563eb';
    ctx.beginPath();
    ctx.moveTo(cabX + 2, cabY);
    ctx.lineTo(cabX + cabW * 0.55, cabY);
    ctx.lineTo(cabX + 2, cabY - 12 * vehScale);
    ctx.closePath();
    ctx.fill();

    // Cab side stripe & door line
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(cabX + 2, cabY + cabH * 0.56, cabW - 4, 8 * vehScale);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(cabX + 12 * vehScale, cabY + 12 * vehScale, cabW * 0.45, cabH * 0.65);

    // Windshield with subtle reflection
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.roundRect(cabX + cabW * 0.44, cabY + 10 * vehScale, cabW * 0.48, cabH * 0.35, [4, 11, 4, 4]);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.moveTo(cabX + cabW * 0.52, cabY + 12 * vehScale);
    ctx.lineTo(cabX + cabW * 0.66, cabY + 12 * vehScale);
    ctx.lineTo(cabX + cabW * 0.55, cabY + 34 * vehScale);
    ctx.lineTo(cabX + cabW * 0.46, cabY + 34 * vehScale);
    ctx.closePath();
    ctx.fill();

    // Front grille
    ctx.fillStyle = '#334155';
    ctx.fillRect(cabX + cabW - 10, cabY + cabH * 0.56, 8, 16 * vehScale);

    // Headlight + soft beam
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(cabX + cabW - 6, cabY + cabH - 16 * vehScale, 6, 8 * vehScale);
    ctx.fillStyle = 'rgba(254, 240, 138, 0.25)';
    ctx.beginPath();
    ctx.moveTo(cabX + cabW, cabY + cabH - 15 * vehScale);
    ctx.lineTo(cabX + cabW + 32, cabY + cabH - 22 * vehScale);
    ctx.lineTo(cabX + cabW + 32, cabY + cabH - 4 * vehScale);
    ctx.lineTo(cabX + cabW, cabY + cabH - 8 * vehScale);
    ctx.closePath();
    ctx.fill();

    // Blinking hazard amber light on cab roof when alerting
    if (isWarning && blink) {
      ctx.beginPath();
      ctx.arc(cabX + cabW * 0.55, cabY - 3, 5, 0, Math.PI * 2);
      ctx.fillStyle = isCritical ? '#ef4444' : '#f59e0b';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cabX + cabW * 0.55, cabY - 3, 11, 0, Math.PI * 2);
      ctx.fillStyle = isCritical ? 'rgba(239,68,68,0.3)' : 'rgba(245,158,11,0.3)';
      ctx.fill();
    }

    // Truck Wheels
    const wr = 15 * vehScale;
    drawWheel(ctx, contX + 34 * vehScale, groundY - wr + 1, wr, wheelAngle, false);
    drawWheel(ctx, contX + 70 * vehScale, groundY - wr + 1, wr, wheelAngle, false);
    drawWheel(ctx, cabX + cabW * 0.55, groundY - wr + 1, wr, wheelAngle, false);
  }

  // --- 5. ISO CONTAINER WITH X-RAY CUTAWAY & ANIMATED CARGO ---
  // Outer blue container frame
  ctx.fillStyle = '#1d4ed8';
  ctx.strokeStyle = '#1e3a8a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(contX, contY, contW, contH, 5);
  ctx.fill();
  ctx.stroke();

  // GNSS Dome on top of container with gentle ping ring
  const gnssX = contX + contW * 0.22;
  const gnssY = contY;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(gnssX, gnssY - 2, 7, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // GNSS pulse ring
  const pingR = 8 + ((animPhase * 18) % 16);
  const pingAlpha = Math.max(0, 1 - (pingR - 8) / 16) * 0.55;
  ctx.beginPath();
  ctx.arc(gnssX, gnssY - 5, pingR, Math.PI * 1.15, Math.PI * 1.85);
  ctx.strokeStyle = `rgba(37, 99, 235, ${pingAlpha})`;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // X-Ray Cutaway Interior
  const padIn = 7 * vehScale;
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#93c5fd';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(contX + padIn, contY + padIn, contW - padIn * 2, contH - padIn * 2, 4);
  ctx.fill();
  ctx.stroke();

  // Subtle vertical interior ribs
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  for (let rx = contX + padIn + 24; rx < contX + contW - padIn - 10; rx += 26) {
    ctx.beginPath();
    ctx.moveTo(rx, contY + padIn + 15);
    ctx.lineTo(rx, contY + contH - padIn);
    ctx.stroke();
  }

  ctx.fillStyle = '#64748b';
  ctx.font = `700 ${Math.max(9, Math.round(9.5 * vehScale))}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('X-RAY ISI KONTAINER', contX + padIn + 6, contY + padIn + 12);

  // Smoothly animated Cargo Crates
  const normShiftX = Math.max(-1, Math.min(1, -vis.xCG / (params.L * 0.20)));
  const maxSlidePx = 38 * vehScale;
  const slideOffsetPx = normShiftX * maxSlidePx;

  const crateW = 37 * vehScale;
  const crateH = 32 * vehScale;
  const floorY = contY + contH - padIn - 3;
  const groupCenterX = contX + contW / 2 + slideOffsetPx;
  const isShifted = state.tinyml.className === 'Cargo Shifting';

  const crateFill = isShifted ? '#f97316' : '#f59e0b';
  const crateStroke = isShifted ? '#9a3412' : '#92400e';

  const crates = [
    { x: groupCenterX - crateW - 2, y: floorY - crateH, tilt: 0 },
    { x: groupCenterX + 2, y: floorY - crateH, tilt: 0 },
    { x: groupCenterX - crateW * 0.5 + slideOffsetPx * 0.12, y: floorY - crateH * 2 - 2, tilt: normShiftX * 0.06 }
  ];

  for (const c of crates) {
    ctx.save();
    ctx.translate(c.x + crateW / 2, c.y + crateH / 2);
    ctx.rotate(c.tilt);

    ctx.fillStyle = crateFill;
    ctx.strokeStyle = crateStroke;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-crateW / 2, -crateH / 2, crateW, crateH, 3);
    ctx.fill();
    ctx.stroke();

    // Diagonal crate brace + tape
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-crateW / 2 + 4, -crateH / 2 + 4);
    ctx.lineTo(crateW / 2 - 4, crateH / 2 - 4);
    ctx.stroke();

    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(-crateW * 0.12, -crateH / 2, crateW * 0.24, 7 * vehScale);
    ctx.restore();
  }

  // Animated kinetic shift arrows & callout when Cargo Shifting occurs
  if (isShifted) {
    const arrowDir = normShiftX >= 0 ? 1 : -1;
    const arrowX = groupCenterX + arrowDir * (crateW + 14);
    const arrowY = floorY - crateH;
    const nudge = Math.sin(animPhase * 12) * 3;
    ctx.fillStyle = '#dc2626';
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(arrowDir > 0 ? '»' : '«', arrowX + nudge, arrowY);

    drawCalloutPill(ctx, contX + contW / 2, contY - 14, '⚠ MUATAN BERGESER!', '#ea580c');
  }

  // --- 6. ESP-NOW WIRELESS SIGNAL BETWEEN CONTAINER & CAB ---
  if (!isRail) {
    const sigX = contX + contW + 5 * vehScale;
    const sigY = contY + 26 * vehScale;
    const commOk = state.commHealth.heartbeatOk && state.commHealth.checksumOk;

    if (commOk) {
      for (let i = 0; i < 2; i++) {
        const r = 6 + ((animPhase * 16 + i * 7) % 13);
        const a = Math.max(0, 1 - (r - 6) / 13) * 0.7;
        ctx.beginPath();
        ctx.arc(sigX - 2, sigY, r, -0.7, 0.7);
        ctx.strokeStyle = `rgba(22, 163, 74, ${a})`;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    } else {
      drawCalloutPill(ctx, sigX, contY - 14, '✕ SINYAL ESP-NOW PUTUS', '#7c3aed');
    }
  }

  // --- 7. TWIST-LOCK LATCHES & LOAD CELL FAULT ---
  const frontLocked = state.locks.fl && state.locks.fr;
  const rearLocked = state.locks.rl && state.locks.rr;

  const drawLockLatch = (lx, ly, locked, cornerName) => {
    if (!locked) {
      ctx.beginPath();
      ctx.arc(lx, ly, 9 + pulse * 6, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(220, 38, 38, ${0.35 + pulse * 0.35})`;
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(lx, ly, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = locked ? '#16a34a' : '#dc2626';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    if (!locked) {
      drawCalloutPill(ctx, lx + 12, ly + 22, `🔓 TWIST-LOCK ${cornerName} TERBUKA!`, '#dc2626');
    }
  };

  drawLockLatch(contX + contW - 8, chassisY - 4, frontLocked, state.locks.fr ? 'FL' : 'FR');
  drawLockLatch(contX + 8, chassisY - 4, rearLocked, state.locks.rr ? 'RL' : 'RR');

  // Load Cell RL Disconnected Spark
  if (state.rawForces.rl <= 10) {
    const sx = contX + 10;
    const sy = chassisY - 4;
    if (blink) {
      ctx.strokeStyle = '#7c3aed';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx - 6, sy - 8);
      ctx.lineTo(sx + 2, sy - 2);
      ctx.lineTo(sx - 2, sy + 2);
      ctx.lineTo(sx + 6, sy + 8);
      ctx.stroke();
    }
    drawCalloutPill(ctx, contX + 68, contY - 14, '⚡ LOAD CELL RL PUTUS (0 N)', '#7c3aed');
  }

  // --- 8. UPGRADED REAR-VIEW TILT & SUSPENSION INSET (TOP RIGHT) ---
  const insetW = 140;
  const insetH = 132;
  const insetX = w - insetW - 12;
  const insetY = 12;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.12)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(insetX, insetY, insetW, insetH, 11);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#334155';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TAMPAK BELAKANG (ROLL)', insetX + insetW / 2, insetY + 16);

  const rx = insetX + insetW / 2;
  const ry = insetY + 95;
  const bW = 58;
  const bH = 54;

  // Ground line inside inset
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(insetX + 14, ry + 15);
  ctx.lineTo(insetX + insetW - 14, ry + 15);
  ctx.stroke();

  // Rear wheels (with visible wheel unloading lift in Rail mode!)
  const leftLift = isRail && vis.unloading >= 0.40 ? Math.min(7, (vis.unloading - 0.35) * 16) : 0;
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.roundRect(rx - bW * 0.44, ry + 3 - leftLift, 10, 12, 2);
  ctx.roundRect(rx + bW * 0.44 - 10, ry + 3, 10, 12, 2);
  ctx.fill();

  // Live coil suspension springs between axle & tilted container
  const rollRad = Math.max(-0.34, Math.min(0.34, (vis.rollDeg * Math.PI) / 180));
  const leftSpringTop = ry - Math.sin(rollRad) * (bW * 0.35);
  const rightSpringTop = ry + Math.sin(rollRad) * (bW * 0.35);
  drawCoilSpring(ctx, rx - bW * 0.35, leftSpringTop, ry + 5 - leftLift, 3);
  drawCoilSpring(ctx, rx + bW * 0.35, rightSpringTop, ry + 5, 3);

  // Tilted container body
  ctx.save();
  ctx.translate(rx, ry - 2);
  ctx.rotate(rollRad);

  ctx.fillStyle = '#eff6ff';
  ctx.strokeStyle = statusColor;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(-bW / 2, -bH, bW, bH, 5);
  ctx.fill();
  ctx.stroke();

  // Lateral sliding cargo block inside rear view
  const latNorm = Math.max(-1, Math.min(1, vis.yCG / (params.W * 0.34)));
  const blockW = 24;
  const blockH = 24;
  const blockX = latNorm * (bW / 2 - blockW / 2 - 4) - blockW / 2;
  ctx.fillStyle = crateFill;
  ctx.strokeStyle = crateStroke;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(blockX, -blockH - 3, blockW, blockH, 3);
  ctx.fill();
  ctx.stroke();

  // CoG Plumb line & glowing dot
  const cgY = -Math.max(0.26, Math.min(0.84, vis.hCG / 2.5)) * bH;
  const cgX = latNorm * (bW * 0.32);

  ctx.strokeStyle = statusColor;
  ctx.setLineDash([2, 2]);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cgX, cgY);
  ctx.lineTo(cgX, 0);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.arc(cgX, cgY, 5, 0, Math.PI * 2);
  ctx.fillStyle = statusColor;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.restore();

  // Inset footer
  ctx.fillStyle = '#475569';
  ctx.font = '700 9.5px ui-monospace, monospace';
  ctx.textAlign = 'center';
  const rearInfo = isRail
    ? `U=${(vis.unloading * 100).toFixed(0)}% · Roll ${vis.rollDeg.toFixed(1)}°`
    : `Roll ${vis.rollDeg.toFixed(1)}° · h=${vis.hCG.toFixed(2)}m`;
  ctx.fillText(rearInfo, rx, insetY + insetH - 6);

  // --- 9. TOP-LEFT MODE / OFFLINE BADGE ---
  const badgeText = !state.mqttOnline
    ? '💾 OFFLINE-FIRST (microSD)'
    : isRail
      ? '🚂 KERETA BARANG'
      : '🚚 TRUK KONTAINER';
  drawCalloutPill(
    ctx,
    12,
    24,
    badgeText,
    !state.mqttOnline ? '#fef3c7' : '#ffffff',
    !state.mqttOnline ? '#92400e' : '#1e293b',
    'left'
  );
}

/**
 * 2. Real-Time Sensor Signal Oscilloscope (used inside collapsible Technical Details)
 */
export function renderOscilloscopeCanvas(canvas, history) {
  const { ctx, w, h } = setupHiDPI(canvas);
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const y = (h / 4) * i;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  if (!history || history.length < 2) return;

  const padTop = 22;
  const padBot = 10;
  const plotH = h - padTop - padBot;
  const maxForceKn = 110;

  const series = [
    { key: 'fl', color: '#2563eb', label: 'FL' },
    { key: 'fr', color: '#16a34a', label: 'FR' },
    { key: 'rl', color: '#d97706', label: 'RL' },
    { key: 'rr', color: '#dc2626', label: 'RR' }
  ];

  for (const s of series) {
    ctx.beginPath();
    for (let i = 0; i < history.length; i++) {
      const x = (i / Math.max(1, history.length - 1)) * w;
      const val = Math.max(0, Math.min(maxForceKn, history[i][s.key]));
      const y = padTop + plotH * (1 - val / maxForceKn);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  ctx.font = '700 10.5px ui-monospace, monospace';
  ctx.textAlign = 'left';
  let lx = 10;
  for (const s of series) {
    ctx.fillStyle = s.color;
    ctx.fillText(`● ${s.label}`, lx, 14);
    lx += 42;
  }
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'right';
  ctx.fillText('Gaya 4 Sudut (kN)', w - 10, 14);
}
