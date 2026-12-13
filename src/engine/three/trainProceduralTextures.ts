import * as THREE from 'three';

export interface TrainTextureSet {
  liveryMap: THREE.CanvasTexture;
  liveryBump: THREE.CanvasTexture;
  liveryRoughness: THREE.CanvasTexture;
  metalBump: THREE.CanvasTexture;
  metalRoughness: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  ballastMap: THREE.CanvasTexture;
  ballastBump: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  seatFabricMap: THREE.CanvasTexture;
  consoleHudMap: THREE.CanvasTexture;
  destinationMap: THREE.CanvasTexture;
  brakeRotorMap: THREE.CanvasTexture;
}

let cachedTextures: TrainTextureSet | null = null;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function buildLiveryMaps(maxAnisotropy: number) {
  const W = 2048;
  const H = 1024;
  const rand = mulberry32(8841);

  // 1. 2K Aerospace Metallic Albedo Livery (Pearl-Titanium + Crimson-Gold & Cobalt Shinkansen Ribbons)
  const albedoC = document.createElement('canvas');
  albedoC.width = W;
  albedoC.height = H;
  const aCtx = albedoC.getContext('2d')!;

  const baseGrad = aCtx.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0.0, '#f7f9fc');
  baseGrad.addColorStop(0.24, '#ebf1f8');
  baseGrad.addColorStop(0.50, '#dfe8f3');
  baseGrad.addColorStop(0.61, '#09172b');
  baseGrad.addColorStop(0.76, '#122238');
  baseGrad.addColorStop(0.92, '#182433');
  baseGrad.addColorStop(1.0, '#0f1722'); // subtle realistic underbody aerodynamic shadow/grime
  aCtx.fillStyle = baseGrad;
  aCtx.fillRect(0, 0, W, H);

  // Ultra-fine brushed titanium longitudinal grain
  for (let i = 0; i < 900; i++) {
    const y = Math.floor(rand() * H);
    aCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(15,23,42,0.028)';
    aCtx.fillRect(0, y, W, 1);
  }

  // Dual Shinkansen Heritage Racing Ribbons (Deep Metallic Cobalt + Luminous Cyan + Metallic Champagne Gold)
  const cobaltGrad = aCtx.createLinearGradient(0, H * 0.50, W, H * 0.50);
  cobaltGrad.addColorStop(0, '#0369a1');
  cobaltGrad.addColorStop(0.5, '#0284c7');
  cobaltGrad.addColorStop(1, '#0369a1');
  aCtx.fillStyle = cobaltGrad;
  aCtx.fillRect(0, H * 0.515, W, H * 0.056);

  // Metallic champagne-gold upper pinstripe
  aCtx.fillStyle = '#d4a359';
  aCtx.fillRect(0, H * 0.496, W, H * 0.013);

  // Luminous electric-cyan lower speed edge
  aCtx.fillStyle = '#38f0ff';
  aCtx.fillRect(0, H * 0.576, W, H * 0.015);

  // Subtle metallic crimson accent fillet
  aCtx.fillStyle = '#be123c';
  aCtx.fillRect(0, H * 0.596, W, H * 0.012);

  // Aerospace Aluminum Panel Seams + Micro-Rivets + Flush Service Hatches
  const panelXs = [128, 384, 640, 896, 1152, 1408, 1664, 1920];
  for (const px of panelXs) {
    aCtx.strokeStyle = 'rgba(15, 23, 42, 0.34)';
    aCtx.lineWidth = 3;
    aCtx.beginPath();
    aCtx.moveTo(px, 0);
    aCtx.lineTo(px, H);
    aCtx.stroke();

    aCtx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    aCtx.lineWidth = 1.5;
    aCtx.beginPath();
    aCtx.moveTo(px + 3, 0);
    aCtx.lineTo(px + 3, H);
    aCtx.stroke();

    // Precision aerospace countersunk fastener dots
    for (let ry = 28; ry < H; ry += 42) {
      aCtx.fillStyle = 'rgba(30, 41, 59, 0.32)';
      aCtx.beginPath();
      aCtx.arc(px - 10, ry, 2.2, 0, Math.PI * 2);
      aCtx.arc(px + 11, ry, 2.2, 0, Math.PI * 2);
      aCtx.fill();
    }
  }

  // Horizontal flush structural weld/expansion lines
  aCtx.strokeStyle = 'rgba(15, 23, 42, 0.32)';
  aCtx.lineWidth = 2.5;
  aCtx.beginPath();
  aCtx.moveTo(0, H * 0.16);
  aCtx.lineTo(W, H * 0.16);
  aCtx.moveTo(0, H * 0.72);
  aCtx.lineTo(W, H * 0.72);
  aCtx.moveTo(0, H * 0.90);
  aCtx.lineTo(W, H * 0.90);
  aCtx.stroke();

  // Lower skirt inspection doors, radiator intake louvers & yellow HV safety triangles
  for (const hx of [190, 702, 1214, 1726]) {
    aCtx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
    aCtx.lineWidth = 2.5;
    aCtx.strokeRect(hx, H * 0.75, 148, 126);

    // Flush latch handle recess
    aCtx.fillStyle = 'rgba(2, 6, 23, 0.78)';
    aCtx.fillRect(hx + 120, H * 0.765, 16, 28);

    // Slatted heat-exchanger louvers
    for (let lv = 0; lv < 7; lv++) {
      aCtx.fillStyle = 'rgba(2, 6, 23, 0.76)';
      aCtx.fillRect(hx + 18, H * 0.775 + lv * 14, 92, 6);
      aCtx.fillStyle = 'rgba(148, 163, 184, 0.25)';
      aCtx.fillRect(hx + 18, H * 0.775 + lv * 14 + 6, 92, 2);
    }

    // Crisp yellow/black 25kV HV technical warning badge
    aCtx.fillStyle = '#eab308';
    aCtx.beginPath();
    aCtx.moveTo(hx + 170, H * 0.77);
    aCtx.lineTo(hx + 186, H * 0.805);
    aCtx.lineTo(hx + 154, H * 0.805);
    aCtx.closePath();
    aCtx.fill();
  }

  // Authentic High-Speed Rail Typography & Series Crest
  aCtx.font = '700 32px "Oxanium", sans-serif';
  aCtx.fillStyle = 'rgba(15, 23, 42, 0.62)';
  aCtx.fillText('E8 · SHINKANSEN MAG-RAIL', 178, H * 0.468);
  aCtx.fillText('SERIES 8000 · GRAN CLASS', 1196, H * 0.468);

  aCtx.font = '600 18px "JetBrains Mono", monospace';
  aCtx.fillStyle = 'rgba(226, 232, 240, 0.55)';
  aCtx.fillText('MAX 320 KM/H · 25KV AC 50/60HZ · ATC-NS', 180, H * 0.685);
  aCtx.fillText('ACTIVE TILT SUSPENSION · MAG-BRAKE SYSTEM', 1198, H * 0.685);

  // 2. 2K Bump Map (Matching seams, countersunk rivets, radiator louvers & micro-brushing)
  const bumpC = document.createElement('canvas');
  bumpC.width = W;
  bumpC.height = H;
  const bCtx = bumpC.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, W, H);

  for (let i = 0; i < 800; i++) {
    const y = Math.floor(rand() * H);
    const v = 122 + Math.floor(rand() * 14);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(0, y, W, 1);
  }
  bCtx.strokeStyle = '#1e1e1e';
  bCtx.lineWidth = 4;
  for (const px of panelXs) {
    bCtx.beginPath();
    bCtx.moveTo(px, 0);
    bCtx.lineTo(px, H);
    bCtx.stroke();

    bCtx.fillStyle = '#b4b4b4';
    for (let ry = 28; ry < H; ry += 42) {
      bCtx.beginPath();
      bCtx.arc(px - 10, ry, 2.8, 0, Math.PI * 2);
      bCtx.arc(px + 11, ry, 2.8, 0, Math.PI * 2);
      bCtx.fill();
    }
  }
  bCtx.beginPath();
  bCtx.moveTo(0, H * 0.16);
  bCtx.lineTo(W, H * 0.16);
  bCtx.moveTo(0, H * 0.72);
  bCtx.lineTo(W, H * 0.72);
  bCtx.stroke();

  for (const hx of [190, 702, 1214, 1726]) {
    bCtx.strokeRect(hx, H * 0.75, 148, 126);
    bCtx.fillStyle = '#141414';
    for (let lv = 0; lv < 7; lv++) {
      bCtx.fillRect(hx + 18, H * 0.775 + lv * 14, 92, 6);
    }
  }

  // 3. 2K Roughness Map (Mirror clearcoat upper hull -> satin skirt -> matte seams & grime)
  const roughC = document.createElement('canvas');
  roughC.width = W;
  roughC.height = H;
  const rCtx = roughC.getContext('2d')!;
  const rGrad = rCtx.createLinearGradient(0, 0, 0, H);
  rGrad.addColorStop(0.0, '#222222'); // ultra-glossy clearcoat (~0.13)
  rGrad.addColorStop(0.60, '#2e2e2e');
  rGrad.addColorStop(0.63, '#545454'); // satin anodized metallic skirt
  rGrad.addColorStop(0.92, '#767676');
  rGrad.addColorStop(1.0, '#9a9a9a'); // dusty underbelly edge
  rCtx.fillStyle = rGrad;
  rCtx.fillRect(0, 0, W, H);

  rCtx.strokeStyle = '#d4d4d4';
  rCtx.lineWidth = 4;
  for (const px of panelXs) {
    rCtx.beginPath();
    rCtx.moveTo(px, 0);
    rCtx.lineTo(px, H);
    rCtx.stroke();
  }

  return {
    liveryMap: finalizeTexture(albedoC, true, maxAnisotropy, 1, 1),
    liveryBump: finalizeTexture(bumpC, false, maxAnisotropy, 1, 1),
    liveryRoughness: finalizeTexture(roughC, false, maxAnisotropy, 1, 1),
  };
}

function buildMachinedMetalMaps(maxAnisotropy: number) {
  const S = 512;
  const rand = mulberry32(4219);

  const bumpC = document.createElement('canvas');
  bumpC.width = S;
  bumpC.height = S;
  const bCtx = bumpC.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, S, S);

  for (let i = 0; i < 1100; i++) {
    const y = Math.floor(rand() * S);
    const x = Math.floor(rand() * S);
    const w = 28 + Math.floor(rand() * 150);
    const v = 108 + Math.floor(rand() * 40);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(x, y, w, 1);
  }
  bCtx.strokeStyle = '#323232';
  bCtx.lineWidth = 2;
  for (let p = 64; p < S; p += 128) {
    bCtx.beginPath();
    bCtx.moveTo(0, p);
    bCtx.lineTo(S, p);
    bCtx.stroke();
  }

  const roughC = document.createElement('canvas');
  roughC.width = S;
  roughC.height = S;
  const rCtx = roughC.getContext('2d')!;
  rCtx.fillStyle = '#484848';
  rCtx.fillRect(0, 0, S, S);
  for (let i = 0; i < 800; i++) {
    const y = Math.floor(rand() * S);
    const v = 54 + Math.floor(rand() * 48);
    rCtx.fillStyle = `rgb(${v},${v},${v})`;
    rCtx.fillRect(0, y, S, 1);
  }

  return {
    metalBump: finalizeTexture(bumpC, false, maxAnisotropy, 2, 2),
    metalRoughness: finalizeTexture(roughC, false, maxAnisotropy, 2, 2),
  };
}

function buildCarbonFiberMaps(maxAnisotropy: number) {
  const S = 256;
  const tile = 16;

  const mapC = document.createElement('canvas');
  mapC.width = S;
  mapC.height = S;
  const mCtx = mapC.getContext('2d')!;

  const bumpC = document.createElement('canvas');
  bumpC.width = S;
  bumpC.height = S;
  const bCtx = bumpC.getContext('2d')!;

  mCtx.fillStyle = '#0d1424';
  mCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#4c4c4c';
  bCtx.fillRect(0, 0, S, S);

  for (let y = 0; y < S; y += tile) {
    for (let x = 0; x < S; x += tile) {
      const shift = (x / tile + y / tile) % 2 === 0;
      const g1 = mCtx.createLinearGradient(x, y, x + tile, y + tile);
      if (shift) {
        g1.addColorStop(0, '#1e293b');
        g1.addColorStop(0.5, '#334155');
        g1.addColorStop(1, '#0f172a');
      } else {
        g1.addColorStop(0, '#0a1220');
        g1.addColorStop(0.5, '#1e293b');
        g1.addColorStop(1, '#080e1a');
      }
      mCtx.fillStyle = g1;
      mCtx.fillRect(x + 1, y + 1, tile - 2, tile - 2);

      bCtx.fillStyle = shift ? '#bcbcbc' : '#6c6c6c';
      bCtx.fillRect(x + 1, y + 1, tile - 2, tile - 2);
    }
  }

  return {
    carbonMap: finalizeTexture(mapC, true, maxAnisotropy, 6, 6),
    carbonBump: finalizeTexture(bumpC, false, maxAnisotropy, 6, 6),
  };
}

function buildBallastMaps(maxAnisotropy: number) {
  const S = 512;
  const rand = mulberry32(9137);

  const mapC = document.createElement('canvas');
  mapC.width = S;
  mapC.height = S;
  const mCtx = mapC.getContext('2d')!;
  mCtx.fillStyle = '#18202c';
  mCtx.fillRect(0, 0, S, S);

  const bumpC = document.createElement('canvas');
  bumpC.width = S;
  bumpC.height = S;
  const bCtx = bumpC.getContext('2d')!;
  bCtx.fillStyle = '#1c1c1c';
  bCtx.fillRect(0, 0, S, S);

  const palette = ['#334155', '#475569', '#2b3544', '#64748b', '#1e293b', '#525f70', '#3f4b5b', '#5c6673'];
  for (let i = 0; i < 4200; i++) {
    const cx = rand() * S;
    const cy = rand() * S;
    const rx = 2.8 + rand() * 6.8;
    const ry = 2.2 + rand() * 5.2;
    const rot = rand() * Math.PI;
    const col = palette[Math.floor(rand() * palette.length)];

    mCtx.save();
    mCtx.translate(cx, cy);
    mCtx.rotate(rot);
    mCtx.fillStyle = col;
    mCtx.beginPath();
    mCtx.moveTo(-rx, -ry * 0.4);
    mCtx.lineTo(rx * 0.3, -ry);
    mCtx.lineTo(rx, ry * 0.2);
    mCtx.lineTo(0, ry);
    mCtx.lineTo(-rx * 0.8, ry * 0.6);
    mCtx.closePath();
    mCtx.fill();
    mCtx.restore();

    const lum = 90 + Math.floor(rand() * 148);
    bCtx.save();
    bCtx.translate(cx, cy);
    bCtx.rotate(rot);
    bCtx.fillStyle = `rgb(${lum},${lum},${lum})`;
    bCtx.fillRect(-rx * 0.7, -ry * 0.7, rx * 1.4, ry * 1.4);
    bCtx.restore();
  }

  return {
    ballastMap: finalizeTexture(mapC, true, maxAnisotropy, 10, 2),
    ballastBump: finalizeTexture(bumpC, false, maxAnisotropy, 10, 2),
  };
}

function buildConcreteMaps(maxAnisotropy: number) {
  const S = 512;
  const rand = mulberry32(5521);

  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#536070';
  ctx.fillRect(0, 0, S, S);

  const b = document.createElement('canvas');
  b.width = S;
  b.height = S;
  const bCtx = b.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, S, S);

  // Precast concrete aggregate speckles + weathered formwork seams
  for (let i = 0; i < 3600; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const w = 1.5 + rand() * 3.5;
    const v = 58 + Math.floor(rand() * 64);
    ctx.fillStyle = `rgba(${v},${v + 6},${v + 12},0.42)`;
    ctx.fillRect(x, y, w, w);

    const bv = 95 + Math.floor(rand() * 65);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, w, w);
  }
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.lineWidth = 2;
  bCtx.strokeStyle = '#303030';
  bCtx.lineWidth = 3;
  for (let p = 128; p < S; p += 128) {
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, S); ctx.stroke();
    bCtx.beginPath(); bCtx.moveTo(p, 0); bCtx.lineTo(p, S); bCtx.stroke();
  }

  return {
    concreteMap: finalizeTexture(c, true, maxAnisotropy, 3, 1),
    concreteBump: finalizeTexture(b, false, maxAnisotropy, 3, 1),
  };
}

function buildSeatFabricMap(maxAnisotropy: number) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1b3870';
  ctx.fillRect(0, 0, S, S);

  ctx.fillStyle = 'rgba(147, 197, 253, 0.18)';
  for (let y = 4; y < S; y += 8) {
    for (let x = y % 16 === 0 ? 4 : 8; x < S; x += 12) {
      ctx.fillRect(x, y, 3, 2);
    }
  }
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, S - 20, S - 20);
  ctx.beginPath();
  ctx.moveTo(10, S * 0.5);
  ctx.lineTo(S - 10, S * 0.5);
  ctx.stroke();

  return finalizeTexture(c, true, maxAnisotropy, 1, 1);
}

function buildConsoleHudMap(maxAnisotropy: number) {
  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#03101f';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(0, 229, 255, 0.14)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 32) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(110, 132, 68, Math.PI * 0.78, Math.PI * 2.08);
  ctx.stroke();

  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(110, 132, 56, Math.PI * 0.78, Math.PI * 1.72);
  ctx.stroke();

  ctx.fillStyle = '#e6faff';
  ctx.font = '700 34px "Oxanium", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('320', 110, 138);
  ctx.font = '600 13px monospace';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('KM/H · ATC', 110, 162);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#00e5ff';
  ctx.font = '700 15px monospace';
  ctx.fillText('MAG-RAIL E8 · 25.0 kV', 214, 48);

  const barColors = ['#00e5ff', '#38bdf8', '#10b981', '#f59e0b'];
  const barWidths = [174, 162, 192, 128];
  const barLabels = ['TRACTION M1', 'TRACTION M2', 'BATTERY SOC', 'REGEN BRAKE'];
  for (let i = 0; i < 4; i++) {
    const by = 74 + i * 38;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 11px monospace';
    ctx.fillText(barLabels[i], 214, by);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(214, by + 6, 260, 14);
    ctx.fillStyle = barColors[i];
    ctx.fillRect(214, by + 6, barWidths[i], 14);
  }

  ctx.strokeStyle = 'rgba(0, 229, 255, 0.65)';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, W - 8, H - 8);

  return finalizeTexture(c, true, maxAnisotropy, 1, 1);
}

function buildDestinationLedMap(maxAnisotropy: number) {
  const W = 512;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#05080f';
  ctx.fillRect(0, 0, W, H);

  // Subtle LED dot-matrix grid background
  ctx.fillStyle = 'rgba(30, 41, 59, 0.45)';
  for (let y = 6; y < H; y += 8) {
    for (let x = 6; x < W; x += 8) {
      ctx.fillRect(x, y, 3, 3);
    }
  }

  // Green/Amber/Cyan Shinkansen LED Matrix Readout
  ctx.fillStyle = '#10b981';
  ctx.fillRect(14, 22, 108, 84);
  ctx.fillStyle = '#04120c';
  ctx.font = '700 42px "Oxanium", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('E8', 68, 78);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 32px "Oxanium", monospace';
  ctx.fillText('EXPRESS · 320', 140, 62);
  ctx.fillStyle = '#38f0ff';
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.fillText('TOKYO ▸ KYOTO ▸ OSAKA', 140, 98);

  return finalizeTexture(c, true, maxAnisotropy, 1, 1);
}

function buildBrakeRotorMap(maxAnisotropy: number) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const half = S * 0.5;

  ctx.fillStyle = '#64748b';
  ctx.fillRect(0, 0, S, S);

  // Concentric machined rotor turn marks
  for (let r = 38; r < 122; r += 4) {
    ctx.strokeStyle = r % 8 === 0 ? 'rgba(226,232,240,0.35)' : 'rgba(15,23,42,0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(half, half, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Cross-drilled thermal cooling perforations
  ctx.fillStyle = '#0f172a';
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    for (const rad of [62, 84, 104]) {
      const a = ang + rad * 0.008;
      ctx.beginPath();
      ctx.arc(half + Math.cos(a) * rad, half + Math.sin(a) * rad, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return finalizeTexture(c, true, maxAnisotropy, 1, 1);
}

/**
 * Returns cached 2K procedural PBR textures for the hyper-detailed Mag-Rail E8 Bullet Train.
 * Meshes using these textures MUST be tagged with `mesh.userData.sharedTemplateTextures = true`.
 */
export function getTrainTextures(maxAnisotropy = 4): TrainTextureSet {
  if (cachedTextures) return cachedTextures;
  const livery = buildLiveryMaps(maxAnisotropy);
  const metal = buildMachinedMetalMaps(maxAnisotropy);
  const carbon = buildCarbonFiberMaps(maxAnisotropy);
  const ballast = buildBallastMaps(maxAnisotropy);
  const concrete = buildConcreteMaps(maxAnisotropy);
  cachedTextures = {
    ...livery,
    ...metal,
    ...carbon,
    ...ballast,
    ...concrete,
    seatFabricMap: buildSeatFabricMap(maxAnisotropy),
    consoleHudMap: buildConsoleHudMap(maxAnisotropy),
    destinationMap: buildDestinationLedMap(maxAnisotropy),
    brakeRotorMap: buildBrakeRotorMap(maxAnisotropy),
  };
  return cachedTextures;
}
