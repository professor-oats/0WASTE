// =====================================================================
//  THE SPOOKY TAILS OF MR. WHISKERS — chapter one
//  Built on the Mozzarella Run engine idea: one file, no libraries, no
//  image assets. Everything is generated here and drawn by a software
//  rasterizer with ordered dithering into a 320x200 framebuffer.
//
//  New in this engine:
//   - depth buffer + deferred "pixel shader" pass (lamps, wet cobbles, fog)
//   - one posable cat skeleton, built from lofted chains
//   - fur: thousands of depth-tested strands, or low-poly tufts
//   - one gameplay body shared by all three cats (see BODY)
//   - moonlight rim + lamp light so a black cat reads on a black night
// =====================================================================
(() => {
  "use strict";

  // ---------- Screen ----------
  const W = 320, H = 200, VH = 200, BARY = 184, CX = W / 2, CY = VH / 2;
  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(W, H);
  const buf = new Uint32Array(W * H);                              // the picture as the game draws it, at full brightness
  const shown = new Uint32Array(img.data.buffer);                  // the picture as it is shown: buf after the brightness step (see present)
  const zb = new Float32Array(W * VH);      // 1/depth: bigger = nearer
  const ids = new Uint16Array(W * VH);      // which world face owns the pixel
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

  // ---------- Brightness of the finished picture ----------
  // To adjust: 1 = as drawn, 0.8 = 80 % (the default), 0 = black. Above 1 is brighter, and the lightest colours then run into white.
  // Every colour channel is multiplied by it, once, after everything else is drawn (menus and text too). The game itself never
  // sees the result: buf is read again while drawing, and must keep its full colours
  const BRIGHTNESS = 0.8;
  let brightness = 1; const BRT = new Uint8Array(256);              // colour value in, colour value out: worked out when the level changes, then looked up
  function setBrightness(v) { if (!Number.isFinite(v)) return; brightness = Math.max(0, v); for (let i = 0; i < 256; i++) BRT[i] = Math.min(255, Math.round(i * brightness)); }
  setBrightness(BRIGHTNESS);
  function present() {
    for (let i = 0, n = W * H; i < n; i++) { const p = buf[i]; shown[i] = (255 << 24) | (BRT[(p >>> 16) & 255] << 16) | (BRT[(p >>> 8) & 255] << 8) | BRT[p & 255]; }
    ctx.putImageData(img, 0, 0);
  }

  // ---------- Helpers ----------
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mixn = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
  const pack = (r, g, b) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const pk = (h) => { const c = hex(h); return pack(c[0], c[1], c[2]); };
  const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const norm = (v) => { const l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const QS = 17;                              // colour step: gives the limited-palette look
  const quant = (v, b) => { v = (Math.floor(v / QS + b)) * QS; return v < 0 ? 0 : v > 255 ? 255 : v; };
  const QT = new Uint8Array(4096); for (let v = 0; v < 256; v++) for (let b = 0; b < 16; b++) QT[(v << 4) | b] = quant(v, BAYER[b]);       // the same rounding, looked up instead of worked out
  const UI = { ink: pk("#05060b"), bone: pk("#e9e2cc"), gold: pk("#ffd23a"), grey: pk("#7f8598"), dim: pk("#454b60"), bar: pk("#0b0d17"), line: pk("#3b4363"), blood: pk("#c8323a"), moon: pk("#a9bfe0") };

  // ---------- Camera ----------
  const cam = { x: 0, y: 0, z: 0, f: [0, 0, 1], r: [-1, 0, 0], u: [0, 1, 0], foc: 190 };
  function setCam(x, y, z, a, pitch, foc) {
    const s = Math.sin(a), c = Math.cos(a), cp = Math.cos(pitch), sp = Math.sin(pitch);
    cam.x = x; cam.y = y; cam.z = z; cam.foc = foc;
    cam.r = [-c, 0, s]; cam.f = [s * cp, -sp, c * cp]; cam.u = [s * sp, cp, c * sp];
  }
  function lookAt(p, t, foc) { const d = [t[0] - p[0], t[1] - p[1], t[2] - p[2]]; setCam(p[0], p[1], p[2], Math.atan2(d[0], d[2]), -Math.atan2(d[1], Math.hypot(d[0], d[2])), foc); }
  function view(p) { const x = p[0] - cam.x, y = p[1] - cam.y, z = p[2] - cam.z, r = cam.r, u = cam.u, f = cam.f; return [x * r[0] + y * r[1] + z * r[2], x * u[0] + y * u[1] + z * u[2], x * f[0] + y * f[1] + z * f[2]]; }
  // world point -> [screen x, screen y, 1/depth]
  function scr(p) { const v = view(p), w = 1 / Math.max(0.02, v[2]); return [CX + v[0] * w * cam.foc, CY - v[1] * w * cam.foc, w]; }
  // The same sum, written into a buffer that is used again and again (no new array, so no garbage). Same order of operations: same numbers
  function scrTo(p, out) { const x = p[0] - cam.x, y = p[1] - cam.y, z = p[2] - cam.z, r = cam.r, u = cam.u, f = cam.f, v0 = x * r[0] + y * r[1] + z * r[2], v1 = x * u[0] + y * u[1] + z * u[2], v2 = x * f[0] + y * f[1] + z * f[2], w = 1 / Math.max(0.02, v2); out[0] = CX + v0 * w * cam.foc; out[1] = CY - v1 * w * cam.foc; out[2] = w; return out; }
  const V3 = () => new Float64Array(3);

  // ---------- World polygons into the G-buffer (depth + face id) ----------
  const NEAR = 0.1;
  let faces = [null];
  // Every wall passes through these two scratch lists: nothing is allocated while drawing, so there is no garbage to collect later
  const VA = new Float64Array(192), VB = new Float64Array(192); const faceMask = new Int32Array(8192), FP = new Float64Array(8192 * 15), FM = new Uint8Array(8192), FW = new Uint8Array(8192), FL = new Uint8Array(8192); let polyMask = -1, polyWorld = 0, polyLive = 0;      // FL: 0 it stands still   1 its surface flows   2 it moves (see carryOver)
  const FLOWS = new Uint8Array(64); for (const m of [12, 14, 16, 20, 25, 32, 33]) FLOWS[m] = 1;
  function poly(pts, face) {
    const r = cam.r, u = cam.u, f = cam.f, X0 = cam.x, Y0 = cam.y, Z0 = cam.z; let n = pts.length, clip = false, V = VA;
    for (let i = 0, o = 0; i < n; i++, o += 3) { const p = pts[i], x = p[0] - X0, y = p[1] - Y0, z = p[2] - Z0, d = x * f[0] + y * f[1] + z * f[2]; V[o] = x * r[0] + y * r[1] + z * r[2]; V[o + 1] = x * u[0] + y * u[1] + z * u[2]; V[o + 2] = d; if (d < NEAR) clip = true; }
    if (clip) {
      let m = 0; for (let i = 0; i < n; i++) { const a = i * 3, b = ((i + 1) % n) * 3, ai = V[a + 2] >= NEAR, bi = V[b + 2] >= NEAR; if (ai) { VB[m] = V[a]; VB[m + 1] = V[a + 1]; VB[m + 2] = V[a + 2]; m += 3; } if (ai !== bi) { const t = (NEAR - V[a + 2]) / (V[b + 2] - V[a + 2]); VB[m] = V[a] + (V[b] - V[a]) * t; VB[m + 1] = V[a + 1] + (V[b + 1] - V[a + 1]) * t; VB[m + 2] = NEAR; m += 3; } }
      V = VB; n = m / 3;
    }
    if (n < 3) return; const F = cam.foc; let L = 0, R = 0, T = 0, B = 0;
    for (let i = 0, o = 0; i < n; i++, o += 3) { const w = 1 / V[o + 2], x = CX + V[o] * w * F, y = CY - V[o + 1] * w * F; V[o] = x; V[o + 1] = y; V[o + 2] = w; if (x < 0) L++; if (x > W) R++; if (y < 0) T++; if (y > VH) B++; }
    if (L === n || R === n || T === n || B === n) return;
    const id = faces.length; if (id > 8190) return; faces.push(face); faceMask[id] = polyMask; FM[id] = face.mat; FW[id] = polyWorld; FL[id] = polyLive || FLOWS[face.mat]; const q = id * 15, fn = face.n; FP[q] = face.ox; FP[q + 1] = face.oz; FP[q + 2] = face.ax; FP[q + 3] = face.az; FP[q + 4] = fn[0]; FP[q + 5] = fn[1]; FP[q + 6] = fn[2]; FP[q + 7] = face.y0; FP[q + 8] = face.len; FP[q + 9] = face.h; FP[q + 10] = face.seed; FP[q + 11] = face.h1; FP[q + 12] = face.h2; FP[q + 13] = face.skew; FP[q + 14] = face.hoop ? 1 : 0;
    for (let i = 1; i < n - 1; i++) triG(V, i * 3, id);
  }
  // corners 0, o and o + 3 of the screen-space polygon in V (whole-number positions are passed, never boxed decimals)
  function triG(V, o, id) {
    const ax = V[0], ay = V[1], az = V[2], bx = V[o], by = V[o + 1], bz = V[o + 2], cx = V[o + 3], cy = V[o + 4], cz = V[o + 5];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (area < 1e-6 && area > -1e-6) return;
    const dwx = ((bz - az) * (cy - ay) - (cz - az) * (by - ay)) / area, dwy = ((cz - az) * (bx - ax) - (bz - az) * (cx - ax)) / area;
    let t = ay < by ? ay : by, m = ay > by ? ay : by; if (cy < t) t = cy; if (cy > m) m = cy; const y0 = Math.max(0, Math.ceil(t - 0.5)), y1 = Math.min(VH - 1, Math.floor(m - 0.5)), sab = (bx - ax) / (by - ay), sbc = (cx - bx) / (cy - by), sca = (ax - cx) / (ay - cy);
    for (let y = y0; y <= y1; y++) {
      const sy = y + 0.5; let xl = 1e9, xr = -1e9, x;
      if (ay <= sy !== by <= sy) { x = ax + (sy - ay) * sab; if (x < xl) xl = x; if (x > xr) xr = x; } if (by <= sy !== cy <= sy) { x = bx + (sy - by) * sbc; if (x < xl) xl = x; if (x > xr) xr = x; } if (cy <= sy !== ay <= sy) { x = cx + (sy - cy) * sca; if (x < xl) xl = x; if (x > xr) xr = x; }
      const x0 = Math.max(0, Math.ceil(xl - 0.5)), x1 = Math.min(W, Math.ceil(xr - 0.5)); let w = az + (x0 + 0.5 - ax) * dwx + (sy - ay) * dwy, i = y * W + x0;
      for (x = x0; x < x1; x++, i++, w += dwx) if (w > zb[i]) { zb[i] = w; ids[i] = id; }
    }
  }

  // ---------- Cat lighting: near-black fur, cold moon rim, warm lamp ----------
  const COOL = ["#040408", "#090a12", "#0f111d", "#171b2c", "#232a42", "#364063", "#566a98", "#8ea6d2"].map(pk);
  const WARM = ["#040408", "#0b090b", "#15100f", "#251812", "#402816", "#6b421c", "#a66a2a", "#e0a552"].map(pk);
  const GHOST = ["#0c2238", "#12304c", "#1a4468", "#256088", "#3a86ae", "#62b4d2", "#9adcec", "#e0fbff"].map(pk);
  const LT = { V: [0, 0, 1], moon: [0, 1, 0], lamp: [0, 1, 0], lampAmt: 0, key: [0, 1, 0], keyAmt: 0.2, rim: 1, amb: 0.1 };
  const LL = new Float64Array(2);                  // [moon light, lamp light] of the last light() call: kept in a typed array, so writing them makes no garbage
  function lightV(v) { light(v[0], v[1], v[2]); }                 // the same, with the normal handed over in a buffer (no boxed numbers in the hot fur loop)
  function light(nx, ny, nz) {
    const V = LT.V, M = LT.moon, Lp = LT.lamp, nv = nx * V[0] + ny * V[1] + nz * V[2];
    const f = 1 - (nv > 0 ? nv : 0), f2 = f * f * f;
    const ndm = nx * M[0] + ny * M[1] + nz * M[2], ndl = nx * Lp[0] + ny * Lp[1] + nz * Lp[2];
    const K = LT.key, ndk = nx * K[0] + ny * K[1] + nz * K[2];
    LL[0] = LT.amb + (ndk > 0 ? ndk * LT.keyAmt : 0) + (ny > 0 ? ny * 0.08 : 0) + (ndm > 0 ? ndm * 0.12 : 0) + LT.rim * f2 * clamp(ndm * 0.75 + 0.35, 0, 1) * 0.72;
    LL[1] = LT.lampAmt * ((ndl > 0 ? ndl * 0.3 : 0) + f2 * clamp(ndl * 0.8 + 0.2, 0, 1) * 0.62);
  }
  let RC = COOL, RW = WARM;
  const FOG = [44, 58, 88];
  const unpack = (p) => [p & 255, (p >>> 8) & 255, (p >>> 16) & 255];
  const ramp = (a) => a.map(pk);
  function setRamp(c, w, depth) {                            // fog the palette itself: cheap, and keeps the dithering clean
    const f = Math.floor(clamp(1 - Math.exp(-Math.pow(depth / 27, 1.6)), 0, 0.95) * 12) / 12;
    if (f < 0.05) { RC = c; RW = w; return; }
    const m = (p) => { const q = unpack(p); return pack(mixn(q[0], FOG[0], f), mixn(q[1], FOG[1], f), mixn(q[2], FOG[2], f)); };
    RC = c.map(m); RW = w.map(m);
  }
  function furCol(x, y, k) {
    const b = BAYER[(y & 3) * 4 + (x & 3)], l = (LL[0] > LL[1] ? LL[0] + LL[1] * 0.3 : LL[1] + LL[0] * 0.3) * k, i = clamp(Math.floor(l * 7 + b), 0, 7);
    return (LL[1] > LL[0] + (b - 0.5) * 0.12 ? RW : RC)[i];
  }
  // Triangle with per-vertex normals (soft cats) or one normal (faceted cat)
  function triCat(a, b, c, na, nb, nc, k = 1) {
    const ax = a[0], ay = a[1], bx = b[0], by = b[1], cx = c[0], cy = c[1], area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (area < 1e-6 && area > -1e-6) return;
    let t = ay < by ? ay : by, m = ay > by ? ay : by; if (cy < t) t = cy; if (cy > m) m = cy; if (m < 0 || t > VH || (ax < 0 && bx < 0 && cx < 0) || (ax > W && bx > W && cx > W)) return;
    const y0 = Math.max(0, Math.ceil(t - 0.5)), y1 = Math.min(VH - 1, Math.floor(m - 0.5)), flat = !nb, ia = 1 / area, sab = (bx - ax) / (by - ay), sbc = (cx - bx) / (cy - by), sca = (ax - cx) / (ay - cy), az = a[2], bz = b[2], cz = c[2], ux = (by - cy) * ia, vx = (cy - ay) * ia;
    if (flat) light(na[0], na[1], na[2]);
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5; let xl = 1e9, xr = -1e9, x;
      if (ay <= py !== by <= py) { x = ax + (py - ay) * sab; if (x < xl) xl = x; if (x > xr) xr = x; } if (by <= py !== cy <= py) { x = bx + (py - by) * sbc; if (x < xl) xl = x; if (x > xr) xr = x; } if (cy <= py !== ay <= py) { x = cx + (py - cy) * sca; if (x < xl) xl = x; if (x > xr) xr = x; }
      const x0 = Math.max(0, Math.ceil(xl - 0.5)), x1 = Math.min(W, Math.ceil(xr - 0.5)), px = x0 + 0.5; let u = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * ia, v = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * ia, i = y * W + x0;
      for (x = x0; x < x1; x++, i++, u += ux, v += vx) {
        const w = 1 - u - v, iz = az * u + bz * v + cz * w; if (iz <= zb[i]) continue; zb[i] = iz;
        if (!flat) { const nx = na[0] * u + nb[0] * v + nc[0] * w, ny = na[1] * u + nb[1] * v + nc[1] * w, nz = na[2] * u + nb[2] * v + nc[2] * w, l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1); light(nx * l, ny * l, nz * l); }
        buf[i] = furCol(x, y, k);
      }
    }
  }
  // One hair: depth-tested line, dark root -> lit tip (uses the current LL[0] / LL[1])
  const HK = new Float64Array(3);                                // a hair's root and tip brightness and depth bias, handed over without boxing
  function hair(a, b, k0, k1, bias = 1.003) { HK[0] = k0; HK[1] = k1; HK[2] = bias; hairK(a, b); }
  function hairK(a, b) {
    const k0 = HK[0], k1 = HK[1], bias = HK[2], dx = b[0] - a[0], dy = b[1] - a[1], n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    if (n > 200) return;
    for (let j = 0; j <= n; j++) {
      const t = j / n, x = Math.floor(a[0] + dx * t), y = Math.floor(a[1] + dy * t);
      if (x < 0 || y < 0 || x >= W || y >= VH) continue;
      const i = y * W + x, iz = (a[2] + (b[2] - a[2]) * t) * bias;
      if (iz <= zb[i]) continue;
      zb[i] = iz; buf[i] = furCol(x, y, k0 + (k1 - k0) * t);
    }
  }

  // ---------- The three designs (same skeleton, so all animations carry over) ----------
  const DESIGNS = [
    { id: "tufts", name: "ALLEY TUFTS", sub: "STURDY LOW-POLY TOM", style: "facet", sides: 7, seed: 5,
      len: 0.62, leg: 0.34, legR: 0.075, hip: 0.185, waist: 0.17, chest: 0.2, neck: 0.15, neckLen: 0.2, head: 0.235, cheek: 1.08,
      earH: 0.88, earW: 0.55, earOut: 0.3, nick: 1, eyeW: 0.3, eyeH: 0.23, eyeTilt: 0.3, eyeX: 0.4, iris: ["#ffd21f", "#ff9a12"], slit: 0.2, lid: 0.22,
      tail: 0.85, tailR: 0.06, tailFur: 1.1, fur: 0.085, hairs: 620, clump: 1, conv: 0, droop: 0.15, whisk: 0.95 },
    { id: "soot", name: "SOOTBALL", sub: "SOFT, ROUND, MOON-EYED", style: "soft", sides: 12, seed: 9,
      len: 0.46, leg: 0.27, legR: 0.07, hip: 0.2, waist: 0.195, chest: 0.2, neck: 0.18, neckLen: 0.17, head: 0.29, cheek: 1.12,
      earH: 0.72, earW: 0.46, earOut: 0.2, nick: 0, eyeW: 0.31, eyeH: 0.31, eyeTilt: 0.08, eyeX: 0.43, iris: ["#ffe24a", "#f0b41a"], slit: 0.42, lid: 0,
      tail: 0.78, tailR: 0.07, tailFur: 1.45, fur: 0.075, hairs: 5600, clump: 3, conv: 0.35, droop: 0.12, whisk: 0.95 },
    { id: "grim", name: "GRIMALKIN", sub: "RAGGED GOTHIC PROWLER", style: "soft", sides: 10, seed: 21,
      len: 0.66, leg: 0.43, legR: 0.056, hip: 0.15, waist: 0.12, chest: 0.165, neck: 0.115, neckLen: 0.25, head: 0.215, cheek: 1.0,
      earH: 1.06, earW: 0.56, earOut: 0.42, nick: 2, eyeW: 0.33, eyeH: 0.2, eyeTilt: 0.42, eyeX: 0.4, iris: ["#fff04a", "#c8a810"], slit: 0.13, lid: 0.12,
      tail: 1.1, tailR: 0.05, tailFur: 1.55, fur: 0.115, hairs: 5200, clump: 5, conv: 0.6, droop: 0.5, whisk: 1.25 },
  ];

  // ---------- Skeleton: pose -> chains of rings ----------
  // A node is [x, y, z, halfWidth, halfHeight, furLength]. Local axes: x right, y up, z forward.
  // st: t, phase, wind, sit, amp (stride), run, air, vy (-1..1), crouch, stretch, rope, paw, hy, hp, blink, ear
  function buildPose(D, st) {
    const k = st.sit === true ? 1 : +st.sit || 0;
    if (k <= 0.001) return rawPose(D, st, false);
    if (k >= 0.999) return rawPose(D, st, true);
    const A = rawPose(D, st, false), B = rawPose(D, st, true), L3 = (p, q) => p.map((v, i) => mixn(v, q[i], k));
    const P = { ch: A.ch.map((c, i) => ({ name: c.name, flow: c.flow, ref: norm(L3(c.ref, B.ch[i].ref)), nodes: c.nodes.map((n, j) => L3(n, B.ch[i].nodes[j])) })), o: L3(A.o, B.o), R: A.R, U: A.U, F: A.F, s: A.s };
    return headFn(P);
  }
  function headFn(P) { const { o, R, U, F, s } = P; P.hd = (x, y, z) => [o[0] + (R[0] * x + U[0] * y + F[0] * z) * s, o[1] + (R[1] * x + U[1] * y + F[1] * z) * s, o[2] + (R[2] * x + U[2] * y + F[2] * z) * s]; return P; }
  // Each foot's place in the stride, as [walk, trot, gallop]: fore right, fore left, hind right, hind left. A foot lands when its
  // cycle comes round to 0. The drawing (below) and the footfall sounds (p4) both read this, so what is heard is what is seen
  const GAIT = [[0.25, 0.5, 0.42], [0.75, 1, 0.54], [0, 0, 0], [0.5, 0.5, 0.1]];
  // How high the drawing holds paw f off the ground (metres), from the same numbers as the legs below: the footfall sounds (p4) listen to this
  function pawY(L, f, ph, run, amp, air, vy, tuck) {
    const R1 = clamp(run * 2, 0, 1), gk = clamp(run * 2 - 1, 0, 1), g = GAIT[f], o = mixn(mixn(g[0], g[1], R1), g[2], gk), u = (((ph / (Math.PI * 2) + o) % 1) + 1) % 1, st1 = 0.64 - run * 0.22;
    const y = u < st1 ? 0 : Math.sin(Math.pow((u - st1) / (1 - st1), 0.8) * Math.PI) * L * (f < 2 ? 0.3 : 0.24) * (0.75 + run * 0.6) * amp, up = clamp(vy * 0.5 + 0.5, 0, 1);
    return (f < 2 ? mixn(y, mixn(0.02, L * 0.5, up), air) : mixn(y, mixn(L * 0.3, -0.02, up), air)) + (tuck ? tuck * L * (f < 2 ? 0.45 : 0.5) : 0);
  }
  const PANT_RATE = 9.5;                                           // a winded cat's breaths, radians a second: the chest (below) and the panting (p3, p4)
  const ST0 = { sprint: 0, tired: 0, eat: 0, wig: 0, bend: 0, tl: 0, tv: 0, loaf: 0, tuck: 0, amp: 0, run: 0, air: 0, vy: 0, crouch: 0, stretch: 0, rope: 0, paw: 0 };
  function rawPose(D, st0, sit) {
    const st = Object.assign({}, ST0, st0);
    const ch = [], L = D.leg, t = st.t, ph = st.phase;
    const add = (name, nodes, flow, ref = [1, 0, 0]) => ch.push({ name, nodes, flow, ref });
    const gk = clamp(st.run * 2 - 1, 0, 1), breathe = 1 + Math.sin(t * (st.tired > 0.1 ? PANT_RATE : 1.9)) * (0.018 + st.tired * 0.055), h = D.hip, c = D.chest * breathe;
    let hip, sh, head;
    if (sit) {
      hip = [0, h * 0.95, -D.len * (0.36 + st.loaf * 0.16)]; sh = [0, mixn(L * 1.02 + c * 0.75, c * 1.05, st.loaf), D.len * (0.1 + st.loaf * 0.22)];
      const a = norm([0, sh[1] - hip[1], sh[2] - hip[2]]), q = (k, w, hh, f, dz = 0) => [0, mixn(hip[1], sh[1], k), mixn(hip[2], sh[2], k) + dz, w, hh, f];
      const back = [0, hip[1] - a[1] * h * 0.95, hip[2] - a[2] * h * 0.95];
      add("body", [[back[0], back[1], back[2], 0.02, 0.02, 0.8], [0, hip[1] - a[1] * h * 0.6, hip[2] - a[2] * h * 0.6, h * 0.95, h * 0.85, 1], q(0, h * 1.2, h * 1.1, 1), q(0.5, D.waist * 1.15, D.waist * 1.15, 1, 0.01),
        q(0.85, c, c * 1.05, 1.1, 0.02), q(1, c * 0.92, c * 1.0, 1.2, 0.02), q(1.18, c * 0.7, c * 0.75, 1.2, 0.015), q(1.4, 0.02, 0.02, 1)], -1);
      head = [0, sh[1] + D.neckLen * 0.95 + D.head * 0.35 - st.paw * 0.07, sh[2] + 0.07 + st.paw * 0.05];
    } else {
      const bob = Math.sin(ph * 2 + 0.6) * 0.011 * st.amp * (1 - gk), gal = gk * st.amp * (1 + st.sprint * 1.1), drop = (st.crouch + st.sprint * 0.22 * st.amp) * L * 0.52, tilt = st.air * st.vy, wg = Math.sin(t * 21) * 0.028 * st.wig, eat = st.eat, sway = Math.sin(t * 0.9) * 0.006 * (1 - st.amp);
      hip = [wg + sway, L + h * 0.62 + bob - drop * (1 - st.wig * 0.45) - eat * L * 0.12 + st.tuck * 0.05 + Math.sin(ph) * 0.045 * gal - tilt * 0.07 + st.stretch * 0.04, -D.len / 2 + Math.cos(ph) * 0.05 * gal];
      sh = [sway, L + c * 0.62 - bob - drop * (1 + st.wig * 0.2) - eat * L * 0.5 - Math.sin(ph + 0.6) * 0.04 * gal + tilt * 0.12 - st.stretch * L * 0.72, D.len / 2 - Math.cos(ph) * 0.04 * gal];
      const my = (hip[1] + sh[1]) / 2 + 0.012 + st.crouch * 0.03 - Math.cos(ph) * 0.045 * gal - st.stretch * 0.05, sw = Math.sin(ph) * 0.022 * st.amp * (1 - gk);
      add("body", [[0, hip[1], hip[2] - h * 0.95, 0.02, 0.02, 0.8], [hip[0] - sw, hip[1] + 0.01, hip[2] - h * 0.62, h * 0.72, h * 0.78, 1], [hip[0] - sw, hip[1], hip[2], h, h * 1.05, 1], [0, my, -D.len * 0.05, D.waist, D.waist * 1.08, 1],
        [sw, mixn(my, sh[1], 0.7), sh[2] * 0.55, c * 0.98, c * 1.12, 1.1], [sw, sh[1], sh[2], c, c * 1.1, 1.25], [0, sh[1] + 0.04, sh[2] + c * 0.6, c * 0.72, c * 0.82, 1.3], [0, sh[1] + 0.05, sh[2] + c * 0.95, 0.02, 0.02, 1]], -1);
      const low = clamp(st.run * st.amp * 0.5 + st.sprint * 0.5 + st.tired * 0.7 + st.crouch * 0.5 + st.stretch * 0.4, 0, 1);
      head = [sw * 0.4, sh[1] + D.neckLen * (1 - low * 0.75) + D.head * 0.3 + bob * 0.85 + Math.sin(ph * 2 - 0.5) * 0.006 * st.amp, sh[2] + D.neckLen * (0.55 + low * 0.5) + D.head * 0.45 + Math.sin(ph * 2) * 0.008 * st.amp];
      if (eat > 0) { const ch = st.chew || 0; head = [mixn(head[0], Math.sin(t * 2.3) * 0.02, eat), mixn(head[1], D.head * 0.62 + 0.02 + ch * 0.035, eat), mixn(head[2], sh[2] + D.head * 1.15 + 0.05 - ch * 0.03, eat)]; }
    }
    const s = D.head;
    add("neck", [[0, sh[1] - 0.02, sh[2] - 0.02, D.neck * 1.25, D.neck * 1.3, 1.3], [0, mixn(sh[1], head[1], 0.45), mixn(sh[2], head[2], 0.45), D.neck * 1.05, D.neck * 1.05, 1.35], [0, head[1] - 0.04, head[2] - s * 0.25, D.neck * 0.95, D.neck * 0.95, 1.1]], -1);
    // legs
    for (const sd of [-1, 1]) {
      const r = D.legR, nar = 1 - st.rope * 0.75, fx = sd * D.chest * 0.55 * nar, hx = sd * D.hip * 0.62 * nar;
      let ff, hf, foldF = 0, foldH = 0;
      if (sit) {
        const pw = sd > 0 ? st.paw : 0, rub = Math.sin(t * 7) * 0.05 * pw;
        ff = [sd * r * 1.15, pw * (sh[1] + 0.1) + rub, sh[2] + 0.1 + pw * 0.2]; hf = [sd * h * 1.15, 0, hip[2] + h * 1.5];
        add("foreleg", [[fx, sh[1] - 0.02, sh[2] + 0.01, r * 1.5, r * 1.8, 0.9], [mixn(fx, ff[0], 0.5), sh[1] * 0.55, sh[2] + 0.08 + pw * 0.12, r * 1.1, r * 1.15, 0.6], [ff[0], mixn(sh[1] * 0.25, ff[1] * 0.75, pw), ff[2] - 0.01 + pw * 0.02, r * 0.92, r * 0.95, 0.42], [ff[0], ff[1] + 0.05, ff[2], r * 0.9, r * 0.9, 0.35]], 1);
        add("hindleg", [[sd * h * 0.7, h * 1.75, hip[2] + 0.0, 0.03, 0.03, 0.8], [sd * h * 0.88, h * 1.25, hip[2] + h * 0.35, h * 0.5, h * 0.75, 1], [sd * h * 1.02, h * 0.72, hip[2] + h * 0.85, h * 0.5, h * 0.8, 0.9], [sd * h * 1.08, h * 0.3, hip[2] + h * 1.15, h * 0.35, h * 0.5, 0.6], [hf[0], 0.04, hf[2], r * 0.85, r * 0.85, 0.35]], 1);
      } else {
        // four-beat walk -> diagonal trot -> bounding gallop; feet land softly and the wrist folds as it lifts
        const R1 = clamp(st.run * 2, 0, 1), of3 = (w, tr, g) => mixn(mixn(w, tr, R1), g, gk);
        const gait = (o, lift) => { const u = (((ph / (Math.PI * 2) + o) % 1) + 1) % 1, S = L * (0.8 + st.run * 0.9 + st.sprint * 0.75) * st.amp, st1 = 0.64 - st.run * 0.22; if (u < st1) return [S * (0.5 - u / st1), 0, 0]; const q = (u - st1) / (1 - st1), e = q * q * (3 - 2 * q); return [S * (e - 0.5), Math.sin(Math.pow(q, 0.8) * Math.PI) * L * lift * (0.75 + st.run * 0.6) * st.amp, Math.sin(Math.min(1, q * 1.25) * Math.PI) * st.amp]; };
        const gf = GAIT[sd > 0 ? 0 : 1], gh = GAIT[sd > 0 ? 2 : 3], g1 = gait(of3(gf[0], gf[1], gf[2]), 0.3), g2 = gait(of3(gh[0], gh[1], gh[2]), 0.24);
        foldF = g1[2] * (1 - st.air); foldH = g2[2] * (1 - st.air);
        const up = clamp(st.vy * 0.5 + 0.5, 0, 1), A = st.air;
        ff = [fx * 0.85, mixn(g1[1], mixn(0.02, L * 0.5, up), A), sh[2] + mixn(g1[0], L * mixn(0.5, 0.95, up), A) + st.stretch * L * 0.95 + (sd > 0 ? 0.03 : -0.02) * A];
        hf = [hx, mixn(g2[1], mixn(L * 0.3, -0.02, up), A), hip[2] - 0.02 + mixn(g2[0], L * mixn(0.1, -0.95, up), A)];
        if (st.tuck) { ff[1] += st.tuck * L * 0.45; ff[2] -= st.tuck * L * 0.5; hf[1] += st.tuck * L * 0.5; hf[2] += st.tuck * L * 0.7; }
        ff[0] += sd * 0.02 * st.eat;
        const blade = (Math.abs(ff[2] - sh[2]) < L * 0.35 && ff[1] < 0.02 ? 1 : 0.2) * 0.05 * (0.35 + clamp(st.crouch * 1.4 + st.eat * 0.8, 0, 1)) * (0.4 + st.amp * 0.6) * (1 - st.air);       // shoulder blade rises over the planted leg
        const T = [fx, sh[1] - 0.02 + blade, sh[2]], Q = [hx + hip[0], hip[1] + 0.03, hip[2] + 0.01], cr = st.crouch, M = (a, b, k, dz) => [mixn(a[0], b[0], k), mixn(a[1], b[1] + 0.05, k), mixn(a[2], b[2], k) + dz];
        add("foreleg", [[...T, r * 1.5, r * 2, 0.9], [...M(T, ff, 0.42, -0.035 - cr * 0.1), r * 1.15, r * 1.3, 0.7], [...M(T, ff, 0.76, -0.012 + foldF * 0.07), r * 0.88, r * 0.9, 0.3], [ff[0], 0.05 + ff[1], ff[2], r * 0.82, r * 0.82, 0.35]], 1);
        add("hindleg", [[...Q, r * 1.4, r * 2.2, 0.9], [...M(Q, hf, 0.16, 0.03 + cr * 0.05), r * 1.5, r * 2.3, 1], [...M(Q, hf, 0.42, 0.06 + cr * 0.12), r * 1.15, r * 1.4, 0.8], [...M(Q, hf, 0.72, -0.07 - cr * 0.06 - foldH * 0.03), r * 0.75, r * 0.8, 0.3], [hf[0], 0.05 + hf[1], hf[2] - 0.02, r * 0.8, r * 0.8, 0.35]], 1);
      }
      for (const [f, fo] of [[ff, foldF], [hf, foldH]]) { const dn = fo * r * 0.9, sh2 = fo * r * 0.35; add("paw", [[f[0], f[1] + 0.05 + dn * 0.3, f[2] - r * 0.9, 0.015, 0.015, 0.2], [f[0], f[1] + 0.047, f[2] - r * 0.3, r * 1.02, r * 0.74, 0.25], [f[0], f[1] + 0.042 - dn * 0.5, f[2] + r * 0.8 - sh2, r * 1.1, r * 0.68, 0.25], [f[0], f[1] + 0.036 - dn * 0.9, f[2] + r * 1.5 - sh2 * 2, 0.015, 0.015, 0.2]], -1); }
    }
    // tail: integrate a direction along its length
    const tn = [], TN = 10, sl = D.tail / TN;
    let p = sit ? [0.03, 0.06, hip[2] - h * 0.55] : [0, hip[1] + h * 0.4, hip[2] - h * 0.75];
    for (let i = 0; i <= TN; i++) {
      const u = i / TN, r = D.tailR * (1 - u * 0.25) * (i === TN ? 0.2 : 1);
      tn.push([p[0], p[1], p[2], r, r, D.tailFur * (0.45 + 0.75 * Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.1)))]);
      let d;
      if (sit) { const a = 2.3 - u * (2.6 + D.tail * 0.5) + Math.sin(t * 1.3) * 0.12 * u; d = [Math.sin(a), u > 0.75 ? 0.35 * (1 + Math.sin(t * 2.1)) * (u - 0.6) : 0, Math.cos(a)]; }
      else { const fl = clamp(st.run * st.amp * 0.8 + st.sprint * 0.3 + st.air * 0.5, 0, 1), a = mixn(-0.35 + smooth(0, 0.8, u) * (2.0 + st.crouch * 0.4) - smooth(0.7, 1, u) * 1.5, 0.15 + Math.sin(t * 6 - u * 3) * 0.3 * u - st.tv * 0.8 * u, fl), s1 = st.rope * Math.sin(t * 2.6 - u * 2) * 0.9 * u + (1 - fl * 0.7) * (-st.tl * 1.5 * u + Math.sin(t * 1.25 - u * 2.4) * 0.5 * u + st.wind * 0.3 * u + 0.75 * smooth(0, 0.5, u)); d = [s1, Math.sin(a), -Math.cos(a)]; }
      d = norm(d); p = [p[0] + d[0] * sl, p[1] + d[1] * sl, p[2] + d[2] * sl];
    }
    add("tail", tn, 1, sit ? [0, 1, 0] : [1, 0, 0]);
    // head frame
    const hy = st.hy, hp = st.hp, cy = Math.cos(hy), sy = Math.sin(hy), cp = Math.cos(hp), sp = Math.sin(hp);
    const R = [cy, 0, -sy], F = [sy * cp, sp, cy * cp], U = [-sy * sp, cp, -cy * sp];
    const hd = (x, y, z) => [head[0] + (R[0] * x + U[0] * y + F[0] * z) * s, head[1] + (R[1] * x + U[1] * y + F[1] * z) * s, head[2] + (R[2] * x + U[2] * y + F[2] * z) * s];
    const hn = (x, y, z, w, hh, f) => [...hd(x, y, z), w * s, hh * s, f], k = D.cheek;
    add("head", [hn(0, 0, -0.95, 0.05, 0.05, 0.8), hn(0, 0.02, -0.72, 0.62, 0.6, 0.9), hn(0, 0.03, -0.3, 0.95 * k, 0.88, 0.85), hn(0, 0, 0.12, k, 0.88, 0.7), hn(0, -0.05, 0.45, 0.86 * k, 0.74, 0.4), hn(0, -0.12, 0.68, 0.6, 0.5, 0.2), hn(0, -0.16, 0.8, 0.34, 0.3, 0.1), hn(0, -0.17, 0.85, 0.02, 0.02, 0)], -1, R);
    for (const sd of [-1, 1]) add("muzzle", [hn(sd * 0.13, -0.32, 0.5, 0.15, 0.15, 0.1), hn(sd * 0.15, -0.33, 0.76, 0.22, 0.18, 0.12), hn(sd * 0.13, -0.32, 0.92, 0.15, 0.13, 0.1), hn(sd * 0.12, -0.32, 0.99, 0.02, 0.02, 0)], -1, R);
    const bend = st.bend;
    if (Math.abs(bend) > 0.004) { const W1 = (p) => { p[0] += bend * p[2] * p[2] * 0.8 * clamp(p[1] * 4, 0.15, 1); }; for (const c of ch) if (c.name !== "head" && c.name !== "muzzle") c.nodes.forEach(W1); const x0 = head[0]; W1(head); for (const c of ch) if (c.name === "head" || c.name === "muzzle") for (const n of c.nodes) n[0] += head[0] - x0; }
    return headFn({ ch, o: head, R, U, F, s });
  }
  // Orthonormal frames along each chain
  function frames(c) {
    const N = c.nodes, n = N.length;
    c.fr = N.map((p, i) => {
      const a = N[Math.max(0, i - 1)], b = N[Math.min(n - 1, i + 1)], t = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), d = dot(t, c.ref);
      const x = norm([c.ref[0] - t[0] * d, c.ref[1] - t[1] * d, c.ref[2] - t[2] * d]);
      return { t, x, y: cross(t, x) };
    });
  }

  // ---------- Fur: hairs are bound to a chain position once, then follow the pose ----------
  function bindFur(D) {
    const r = rng(D.seed), P = buildPose(D, { sit: false, t: 0, phase: 0, wind: 0, hy: 0, hp: 0 });
    const segs = []; let tot = 0;
    P.ch.forEach((c, ci) => { for (let i = 0; i < c.nodes.length - 1; i++) { const a = c.nodes[i], b = c.nodes[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), ar = len * (a[3] + b[3] + 0.04) * (c.name === "tail" ? 2.2 : c.name === "head" ? 1.5 : c.name === "muzzle" ? 0.5 : 1); tot += ar; segs.push({ ci, i, acc: tot }); } });
    const out = [], K = D.clump;
    for (let n = 0; n < D.hairs / K; n++) {
      const q = r() * tot, sg = segs.find((v) => v.acc >= q), t = r(), th = r() * Math.PI * 2, len = 0.65 + r() * 0.7;
      const g = [];
      for (let j = 0; j < K; j++) g.push({ t: clamp(t + (j ? (r() - 0.5) * 0.34 : 0), 0, 1), th: th + (j ? (r() - 0.5) * 0.55 : 0), len: len * (0.8 + r() * 0.35), k: 0.75 + r() * 0.6, jx: (r() - 0.5) * 0.5, jy: (r() - 0.5) * 0.5 });
      out.push({ ci: sg.ci, i: sg.i, g });
    }
    // cheek ruff: extra long hairs that frame the face
    const hi = P.ch.findIndex((c) => c.name === "head"), nR = Math.round(D.hairs * 0.07 / K);
    for (let n = 0; n < nR; n++) {
      const sd = n & 1 ? 1 : -1, t = r(), th = sd > 0 ? -0.75 + r() * 0.8 : Math.PI + 0.75 - r() * 0.8, g = [];
      for (let j = 0; j < K; j++) g.push({ t: clamp(t + (j ? (r() - 0.5) * 0.3 : 0), 0, 1), th: th + (j ? (r() - 0.5) * 0.3 : 0), len: 1.5 + r() * 0.8, k: 0.8 + r() * 0.6, jx: (r() - 0.5) * 0.3, jy: -0.25 + (r() - 0.5) * 0.3 });
      out.push({ ci: hi, i: 2, g });
    }
    return out;
  }
  for (const D of DESIGNS) D.furs = bindFur(D);

  // ---------- Draw a cat ----------
  let FURQ = 1;
  const FB = { r: V3(), n: V3(), d: V3(), tip: V3(), lead: V3(), R: V3(), N: V3(), TT: V3(), s1: V3(), s2: V3(), s3: V3(), q1: V3(), q2: V3(), q3: V3() };      // scratch for the fur, filled again for every hair                              // fur detail: eases down by itself on slow machines
  const eyesSeen = [];
  // Ring vertices of the cat's skin, kept from frame to frame and filled again (the old way made thousands of small objects a frame)
  const RINGV = [], RINGS = [], LW3 = V3(), LN3 = V3(), FN4 = V3();
  function loft(chains, wp, wd, flat, sides, gain, wpTo, wdTo) {
    for (const c of chains) {
      frames(c);
      const K = sides(c), N = c.nodes; let used = 0;
      for (let i = 0; i < N.length; i++) {
        const n = N[i], f = c.fr[i], a = N[Math.max(0, i - 1)], b = N[Math.min(N.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        const sl = clamp((a[3] + a[4] - b[3] - b[4]) / (2 * (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1)), -3, 3) * 0.1 / ((n[3] + n[4]) / 2 + 0.01), kx = 0.1 / (n[3] + 0.01), ky = 0.1 / (n[4] + 0.01);
        if (RINGS.length <= i) RINGS.push([]); const ring = RINGS[i];
        for (let k = 0; k < K; k++) {
          const th = ((k + 0.5) / K) * Math.PI * 2, co = Math.cos(th), si = Math.sin(th), A = co * n[3], B = si * n[4];
          LW3[0] = n[0] + f.x[0] * A + f.y[0] * B; LW3[1] = n[1] + f.x[1] * A + f.y[1] * B; LW3[2] = n[2] + f.x[2] * A + f.y[2] * B; if (wpTo) wpTo(LW3, LW3); else { const q = wp(LW3); LW3[0] = q[0]; LW3[1] = q[1]; LW3[2] = q[2]; }
          const m0 = f.x[0] * co * kx + f.y[0] * si * ky + f.t[0] * sl, m1 = f.x[1] * co * kx + f.y[1] * si * ky + f.t[1] * sl, m2 = f.x[2] * co * kx + f.y[2] * si * ky + f.t[2] * sl, l = Math.sqrt(m0 * m0 + m1 * m1 + m2 * m2) || 1;
          LN3[0] = m0 / l; LN3[1] = m1 / l; LN3[2] = m2 / l;
          if (RINGV.length <= used) RINGV.push({ s: V3(), n: V3() }); const v = RINGV[used++]; scrTo(LW3, v.s); if (wdTo) wdTo(LN3, v.n); else { const q = wd(LN3); v.n[0] = q[0]; v.n[1] = q[1]; v.n[2] = q[2]; } ring[k] = v;
        }
      }
      for (let i = 0; i < N.length - 1; i++) for (let k = 0; k < K; k++) {
        const a = RINGS[i][k], b = RINGS[i][(k + 1) % K], d = RINGS[i + 1][k], e = RINGS[i + 1][(k + 1) % K];
        if (flat) { const n0 = a.n[0] + b.n[0] + d.n[0] + e.n[0], n1 = a.n[1] + b.n[1] + d.n[1] + e.n[1], n2 = a.n[2] + b.n[2] + d.n[2] + e.n[2], l = Math.sqrt(n0 * n0 + n1 * n1 + n2 * n2) || 1, n = FN4; n[0] = n0 / l; n[1] = n1 / l; n[2] = n2 / l; triCat(a.s, b.s, e.s, n, null, null, gain); triCat(a.s, e.s, d.s, n, null, null, gain); }
        else { triCat(a.s, b.s, e.s, a.n, b.n, e.n, gain); triCat(a.s, e.s, d.s, a.n, e.n, d.n, gain); }
      }
    }
  }
  function drawCat(D, st, pos, yaw) {
    const P = buildPose(D, st), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cr = Math.cos(st.roll || 0), sr = Math.sin(st.roll || 0);
    const wd = (d) => { const x = d[0] * cr - d[1] * sr, y = d[0] * sr + d[1] * cr; return [-cy * x + sy * d[2], y, sy * x + cy * d[2]]; };
    const wp = (p) => { const q = wd(p); return [pos[0] + q[0], pos[1] + q[1], pos[2] + q[2]]; };
    // the same two turns, into a given buffer (it may be the one read from)
    const wdTo = (d, o) => { const x = d[0] * cr - d[1] * sr, y = d[0] * sr + d[1] * cr, z = d[2]; o[0] = -cy * x + sy * z; o[1] = y; o[2] = sy * x + cy * z; return o; };
    const wpTo = (p, o) => { wdTo(p, o); o[0] = pos[0] + o[0]; o[1] = pos[1] + o[1]; o[2] = pos[2] + o[2]; return o; };
    RC = st.ghost ? GHOST : COOL; RW = st.ghost ? GHOST : WARM;
    LT.V = norm([cam.x - pos[0], cam.y - pos[1] - 0.5, cam.z - pos[2]]);
    const facet = D.style === "facet", s = P.s;
    LT.key = norm([LT.V[0] * 0.6 - cam.r[0] * 0.6, 0.65, LT.V[2] * 0.6 - cam.r[2] * 0.6]); LT.keyAmt = facet ? 0.27 : 0.15;

    // 1. skin: loft every chain
    loft(P.ch, wp, wd, facet, (c) => (c.name === "paw" || c.name === "muzzle" ? Math.min(7, D.sides) : c.name === "foreleg" || c.name === "hindleg" || c.name === "tail" ? (facet ? 5 : 8) : D.sides), facet ? 1 : 0.8, wpTo, wdTo);

    // where the eyes sit on the curved face
    const ey = 0.1, hc = P.ch.find((c) => c.name === "head"), prof = [[0.12, 1 * D.cheek, 0.88, 0], [0.45, 0.86 * D.cheek, 0.74, -0.05], [0.68, 0.6, 0.5, -0.12], [0.8, 0.34, 0.3, -0.16]];
    let ez = 0.2;
    for (let i = 0; i < 3; i++) for (let q = 0; q < 1; q += 0.05) { const a = prof[i], b = prof[i + 1], w = mixn(a[1], b[1], q), h = mixn(a[2], b[2], q), yc = mixn(a[3], b[3], q); if ((D.eyeX / w) ** 2 + ((ey - yc) / h) ** 2 < 1) ez = mixn(a[0], b[0], q); }
    const eyeL = [-1, 1].map((sd) => P.hd(sd * D.eyeX, ey, ez + 0.06));

    // 2. fur
    const gust = st.wind, t = st.t, camP = [cam.x, cam.y, cam.z];
    const windL = [gust * 0.32, 0, -0.25 * gust];
    const hd0 = P.hd(0, 0, 0)[0], FR = FB.r, FNn = FB.n, FD = FB.d, TIP = FB.tip, LEAD = FB.lead, WR = FB.R, WN = FB.N, WT = FB.TT, S1 = FB.s1, S2 = FB.s2, S3 = FB.s3, Q1 = FB.q1, Q2 = FB.q2, Q3 = FB.q3;
    for (let fi = 0, fn = D.furs.length * FURQ; fi < fn; fi++) {
      const lock = D.furs[fi];
      const c = P.ch[lock.ci], a = c.nodes[lock.i], b = c.nodes[lock.i + 1], fa = c.fr[lock.i], fb = c.fr[lock.i + 1];
      let lead = false;
      for (const g of lock.g) {
        const u = g.t, co = Math.cos(g.th), si = Math.sin(g.th), w = mixn(a[3], b[3], u), h = mixn(a[4], b[4], u), len = D.fur * mixn(a[5], b[5], u) * g.len;
        for (let q = 0; q < 3; q++) {
          const x = mixn(fa.x[q], fb.x[q], u), y = mixn(fa.y[q], fb.y[q], u);
          FR[q] = mixn(a[q], b[q], u) + x * co * w + y * si * h;
          FNn[q] = x * co + y * si;
          FD[q] = FNn[q] * 0.62 + mixn(fa.t[q], fb.t[q], u) * c.flow * 0.75 + x * g.jx + y * g.jy;
        }
        if (c.name === "head" && lock.i >= 3) { const e = eyeL[FR[0] < hd0 ? 0 : 1]; if (Math.hypot(FR[0] - e[0], FR[1] - e[1], FR[2] - e[2]) < D.eyeW * s * 1.12) continue; }
        const ripple = Math.sin(t * 5 + FR[2] * 9 + FR[1] * 6) * 0.5 + 0.8;
        FD[0] += windL[0] * ripple; FD[2] += windL[2] * ripple; FD[1] -= D.droop;
        const dl = Math.sqrt(FD[0] * FD[0] + FD[1] * FD[1] + FD[2] * FD[2]) || 1, dn0 = FD[0] / dl, dn1 = FD[1] / dl, dn2 = FD[2] / dl;
        TIP[0] = FR[0] + dn0 * len; TIP[1] = FR[1] + dn1 * len; TIP[2] = FR[2] + dn2 * len;
        const first = !lead; if (first) lead = true; else for (let q = 0; q < 3; q++) TIP[q] = mixn(TIP[q], LEAD[q], D.conv);
        if (!st.air && TIP[1] < 0.004) TIP[1] = 0.004;
        if (first) { LEAD[0] = TIP[0]; LEAD[1] = TIP[1]; LEAD[2] = TIP[2]; }
        wpTo(FR, WR); wdTo(FNn, WN);
        const c0 = camP[0] - WR[0], c1 = camP[1] - WR[1], c2 = camP[2] - WR[2], cl = Math.sqrt(c0 * c0 + c1 * c1 + c2 * c2) || 1;
        if (WN[0] * (c0 / cl) + WN[1] * (c1 / cl) + WN[2] * (c2 / cl) < -0.45) continue;
        wpTo(TIP, WT);
        if (facet) {                                        // a tuft is one flat shard of fur
          const x0 = dn1 * FNn[2] - dn2 * FNn[1], x1 = dn2 * FNn[0] - dn0 * FNn[2], x2 = dn0 * FNn[1] - dn1 * FNn[0], xl = Math.sqrt(x0 * x0 + x1 * x1 + x2 * x2) || 1, wv0 = x0 / xl, wv1 = x1 / xl, wv2 = x2 / xl, k = len * 0.3;
          const m0 = FNn[0] + dn0 * 0.5 + g.jx, m1 = FNn[1] + dn1 * 0.5 + g.jy, m2 = FNn[2] + dn2 * 0.5, ml = Math.sqrt(m0 * m0 + m1 * m1 + m2 * m2) || 1;
          Q1[0] = FR[0] + wv0 * k; Q1[1] = FR[1] + wv1 * k; Q1[2] = FR[2] + wv2 * k; wpTo(Q1, Q1); scrTo(Q1, S1);
          Q2[0] = FR[0] - wv0 * k; Q2[1] = FR[1] - wv1 * k; Q2[2] = FR[2] - wv2 * k; wpTo(Q2, Q2); scrTo(Q2, S2);
          scrTo(WT, S3); Q3[0] = m0 / ml; Q3[1] = m1 / ml; Q3[2] = m2 / ml; wdTo(Q3, Q3);
          triCat(S1, S2, S3, Q3, null, null, g.k * 0.85);
        } else { lightV(WN); const q = c.name === "tail" ? 0.62 : 1; LL[0] = Math.min(LL[0] * q, 0.85); LL[1] *= q; HK[0] = 0.4 * g.k; HK[1] = 1.2 * g.k; HK[2] = 1.003; hairK(scrTo(WR, S1), scrTo(WT, S2)); }
      }
    }

    // 3. ears
    const cS = (x, y, z) => scr(wp(P.hd(x, y, z)));
    for (const sd of [-1, 1]) {
      const tw = st.ear * (sd > 0 ? 1 : 0.3), ew = D.earW, eh = D.earH;
      let out = [[-1, 0], [-0.82, 0.42], [-0.35, 0.82], [0.05, 1], [0.4, 0.72], [0.8, 0.34], [1, -0.12]];
      if (D.nick === 1 && sd > 0) out = [[-1, 0], [-0.82, 0.42], [-0.35, 0.82], [0.05, 1], [0.33, 0.78], [0.22, 0.6], [0.62, 0.52], [0.8, 0.34], [1, -0.12]];
      if (D.nick === 2) out = sd > 0 ? [[-1, 0], [-0.8, 0.45], [-0.42, 0.78], [-0.3, 0.64], [-0.08, 0.9], [0.22, 0.74], [0.8, 0.34], [1, -0.12]] : [[-1, 0], [-0.82, 0.42], [-0.35, 0.82], [0.05, 1], [0.4, 0.72], [0.34, 0.5], [0.72, 0.42], [1, -0.12]];
      const e = (a, v, z) => [sd * (0.5 + a * ew * 0.82 + v * D.earOut + tw * v * 0.25), 0.62 + v * eh - Math.abs(a) * 0.05 - (a > 0 ? a * 0.16 : 0), -0.08 + z - v * 0.08 - tw * v * 0.3 + (a > 0 ? -a * 0.12 : 0)];
      const hb = cS(...e(0.05, 0.25, -0.34)), hf = cS(...e(0.02, 0.2, -0.1));
      for (let i = 0; i < out.length - 1; i++) {
        const [a0, v0] = out[i], [a1, v1] = out[i + 1], p0 = cS(...e(a0, v0, 0)), p1 = cS(...e(a1, v1, 0)), am = (a0 + a1) / 2;
        const nb = norm(wd([0, 1, 2].map((q) => P.R[q] * sd * am * 0.9 + P.U[q] * 0.35 - P.F[q] * 0.75))), nf = norm(wd([0, 1, 2].map((q) => P.F[q] * 0.8 - P.R[q] * sd * am * 0.5 + P.U[q] * 0.2)));
        triCat(p0, p1, hb, nb); triCat(p0, p1, hf, nf, null, null, 0.8);
        const q0 = cS(...e(a0 * 0.62, v0 * 0.74 + 0.04, 0.012)), q1 = cS(...e(a1 * 0.62, v1 * 0.74 + 0.04, 0.012));
        light(nf[0], nf[1], nf[2]);
        triSkin(q0, q1, cS(...e(0.02, 0.2, -0.06)), LL[0] + LL[1] * 1.1);
        light(nb[0], nb[1], nb[2]);
        const hairsN = facet ? 2 : 7;                       // fuzz on the rim
        for (let j = 0; j < hairsN; j++) { const u = (j + 0.5) / hairsN, a = mixn(a0, a1, u), v = mixn(v0, v1, u), l = (0.1 + hash(i, j) * 0.12) * (D.id === "grim" ? 1.5 : 1); hair(cS(...e(a, v, -0.01)), cS(...e(a * 1.1 + (a < 0 ? -l : l) * 0.5, v + l * 0.6, -0.08)), 0.7, 1.3); }
      }
      light(...wd(P.F));
      for (let j = 0; j < (facet ? 4 : 11); j++) { const a = -0.75 + hash(j, 3) * 0.7, l = 0.3 + hash(j, 8) * 0.35; hair(cS(...e(a, 0.05, 0.03)), cS(...e(a + 0.45 + hash(j) * 0.3, l, 0.1)), 0.6, 1.9); }
    }

    // 4. nose, mouth
    const nl = LL[0] + LL[1];
    light(...wd(P.F));
    triSkin(cS(-0.1, -0.16, 0.93), cS(0.1, -0.16, 0.93), cS(0, -0.27, 1.01), nl + LL[1] + 0.35, 1.02);
    LL[0] *= 0.4; LL[1] *= 0.4;

    // 5. eyes: almond mask, vertical slit, glow
    [-1, 1].forEach((sd, q) => {
      const c = eyeL[q], ca = Math.cos(0.42), sa = Math.sin(0.42);
      const eR = [0, 1, 2].map((i) => P.R[i] * ca - P.F[i] * sa * sd), eN = [0, 1, 2].map((i) => P.F[i] * ca + P.R[i] * sa * sd);
      const W0 = wp(c), face = dot(wd(eN), norm([cam.x - W0[0], cam.y - W0[1], cam.z - W0[2]]));
      if (face < 0.06) return;
      const C = scr(W0), ew = D.eyeW * s, A = scr(wp([0, 1, 2].map((i) => c[i] + eR[i] * ew))), B = scr(wp([0, 1, 2].map((i) => c[i] + P.U[i] * ew)));
      const ax = A[0] - C[0], ay = A[1] - C[1], bx = B[0] - C[0], by = B[1] - C[1], det = ax * by - ay * bx;
      if (Math.abs(det) < 0.2) return;
      const ext = Math.ceil(Math.hypot(ax, ay) + Math.hypot(bx, by)), px = Math.abs(1 / Math.sqrt(Math.abs(det))), asp = D.eyeH / D.eyeW;
      const i0 = hex(D.iris[0]), i1 = hex(D.iris[1]);
      let seen = 0;
      for (let y = Math.max(0, Math.floor(C[1] - ext)); y <= Math.min(VH - 1, C[1] + ext); y++) for (let x = Math.max(0, Math.floor(C[0] - ext)); x <= Math.min(W - 1, C[0] + ext); x++) {
        const dx = x + 0.5 - C[0], dy = y + 0.5 - C[1], u = (dx * by - dy * bx) / det, v0 = (ax * dy - ay * dx) / det;
        const uo = u * sd, v = (v0 - D.eyeTilt * uo * 0.42) / asp;
        if (Math.abs(u) > 1.2) continue;
        const open = 1 - st.blink, arc = Math.pow(Math.max(0, 1 - u * u), 0.62), top = Math.min(arc, 1 - D.lid * (1.5 - uo)) * open, bot = -arc * 0.88 * Math.min(1, open * 1.6);
        const rimW = 0.16 + px;
        if (v > top + rimW || v < bot - rimW || Math.abs(u) > 1 + rimW * 0.6) continue;
        const i = y * W + x;
        if (C[2] * 1.06 < zb[i]) continue;
        const bb = BAYER[(y & 3) * 4 + (x & 3)];
        if (v > top || v < bot || Math.abs(u) > 1) { buf[i] = COOL[0]; continue; }
        seen++;
        const pw = D.slit * Math.sqrt(Math.max(0, 1 - (v / 0.95) ** 2));
        if (Math.abs(u) < Math.max(pw, px * 0.45 * (Math.abs(v) < 0.8 ? 1 : 0))) { buf[i] = COOL[0]; continue; }
        const e = clamp(u * u * 0.8 + (v > 0 ? v * 0.7 : -v * 0.1), 0, 1), k = e + (bb - 0.5) * 0.5 > 0.5 ? i1 : i0, sh = v > top - 0.25 ? 0.72 : 1;
        buf[i] = pack(k[0] * sh, k[1] * sh, k[2] * sh);
        if (Math.hypot(u + 0.36, v - 0.36) < 0.12 + px * 0.5) buf[i] = UI.bone;
      }
      if (seen) eyesSeen.push([C[0], C[1], Math.sqrt(Math.abs(det)), seen]);
    });

    // 6. whiskers
    LL[0] = 0.82; LL[1] = LT.lampAmt * 0.9;
    for (const sd of [-1, 1]) for (let j = 0; j < 5; j++) {
      const a = (j - 1.6) * 0.17, l = D.whisk * (1 - Math.abs(j - 1.5) * 0.09), q = Math.sin(t * 2.3 + j) * 0.03 + gust * 0.05;
      const pts = [0, 0.35, 0.7, 1].map((u) => cS(sd * (0.28 + l * u), -0.3 + a * u * 1.1 - u * u * 0.16 + q * u, 0.82 - u * 0.5));
      for (let i = 0; i < 3; i++) hair(pts[i], pts[i + 1], 1 - i * 0.18, 0.82 - i * 0.18, 1.01);
      if (j < 2) hair(cS(sd * 0.36, 0.42, 0.58), cS(sd * (0.6 + j * 0.2), 1.0 - j * 0.1, 0.5), 0.8, 0.5, 1.01);
    }
  }
  const SKIN = ["#0c090d", "#1b141c", "#33242d", "#543a42", "#7d5754"].map(pk);
  function triSkin(a, b, c, l, bias = 1.004) {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-6) return;
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(VH - 1, Math.max(a[1], b[1], c[1])); y++) for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(W - 1, Math.max(a[0], b[0], c[0])); x++) {
      const px = x + 0.5, py = y + 0.5, u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area, v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area, w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) continue;
      const i = y * W + x, iz = (a[2] * u + b[2] * v + c[2] * w) * bias;
      if (iz <= zb[i]) continue;
      zb[i] = iz; buf[i] = SKIN[clamp(Math.floor(l * 4 + BAYER[(y & 3) * 4 + (x & 3)] * 1.2), 0, 4)];
    }
  }
  // Additive, dithered light bloom (eyes, lamps, moon haze)
  function glow(cx, cy, r, c, k, depth = 1e9) {
    const ya = Math.max(0, Math.floor(cy - r)), yb = Math.min(VH - 1, cy + r), xa = Math.max(0, Math.floor(cx - r)), xb = Math.min(W - 1, cx + r), ir = 1 / r, r2 = r * r, c0 = c[0] * k, c1 = c[1] * k, c2 = c[2] * k;
    for (let y = ya; y <= yb; y++) { const dy = y - cy, by = (y & 3) << 2; for (let x = xa; x <= xb; x++) {
      const dx = x - cx, d2 = dx * dx + dy * dy; if (d2 >= r2) continue; const i = y * W + x; if (zb[i] > depth) continue;
      const d = 1 - Math.sqrt(d2) * ir, f = d * d, b = by | (x & 3); let R = c0 * f, G2 = c1 * f, B = c2 * f; R = QT[((R > 255 ? 255 : R | 0) << 4) | b]; G2 = QT[((G2 > 255 ? 255 : G2 | 0) << 4) | b]; B = QT[((B > 255 ? 255 : B | 0) << 4) | b]; if (!(R | G2 | B)) continue;
      const p = buf[i]; R += p & 255; G2 += (p >>> 8) & 255; B += (p >>> 16) & 255; buf[i] = (255 << 24) | ((B > 255 ? 255 : B) << 16) | ((G2 > 255 ? 255 : G2) << 8) | (R > 255 ? 255 : R);
    } }
  }
  function eyeGlow(k = 1) { for (const [x, y, r] of eyesSeen) glow(x, y, r * 3.2, [150, 112, 16], 0.5 * k); }

  // ---------- Sky: moon, torn clouds, rooftops ----------
  function cloud(x, y) { return Math.sin(x * 0.021 + time * 0.16 + Math.sin(y * 0.06) * 1.4) * 0.5 + Math.sin(x * 0.047 - y * 0.11 + time * 0.23) * 0.3 + Math.sin(x * 0.011 + y * 0.19 + 2) * 0.35; }
  const CRATERS = [[-0.35, -0.1, 0.34], [-0.1, 0.22, 0.26], [0.38, -0.32, 0.2], [0.5, 0.3, 0.15], [-0.55, 0.42, 0.13], [0.12, -0.58, 0.14], [0.1, 0.62, 0.1], [-0.2, -0.45, 0.09]];
  function sky(mx, my, mr, horizon, halo, masked) {
    for (let y = 0; y < VH; y++) for (let x = 0; x < W; x++) {
      if (masked && ids[y * W + x]) continue;
      const b = BAYER[(y & 3) * 4 + (x & 3)], g = clamp(y / horizon, 0, 1), d = Math.sqrt((x - mx) * (x - mx) + (y - my) * (y - my)), h = Math.max(0, 1 - d / halo), cl = clamp(cloud(x, y * 1.6) * 0.9 + 0.1, 0, 1);
      let r = 8 + g * 30 + h * h * 70, gg = 10 + g * 40 + h * h * 84, bl = 24 + g * 56 + h * h * 92;
      r *= 1 - cl * 0.3; gg *= 1 - cl * 0.3; bl *= 1 - cl * 0.24;
      if (d < mr) {
        const U = (x - mx) / mr, V = (y - my) / mr; let cr = 1; for (const c of CRATERS) { const q = ((U - c[0]) ** 2 + ((V - c[1]) * 1.15) ** 2) / (c[2] * c[2]); if (q < 1) cr *= q > 0.7 ? 0.93 : 0.86; }
        const e = (d / mr) ** 4 * 0.14;
        const m = (cr - e) * (1 - cl * 0.42); r = 238 * m; gg = 230 * m; bl = 196 * m;
      }
      buf[y * W + x] = pack(quant(r, b), quant(gg, b), quant(bl, b));
    }
  }


  // =====================================================================
  //  GAME STATE — every cat uses this one body, so the whole city fits all three
  // =====================================================================
  const BODY = { sprint: 6.8, wind: 2.3, gasp: 2.2, r: 0.26, headR: 0.19, headZ: 0.33, h: 0.66, nose: 0.6, step: 0.3, jump: 5.9, jump2: 5.7, g: 15, walk: 2.1, run: 3.7, sneak: 1.15, accel: 15, air: 11, coyote: 0.12, buffer: 0.16,
    tap: 0.2, charge: 0.65, leapV: [5.4, 9.8], leapY: [4.5, 6.3] };          // hold space longer than `tap` to crouch; `charge` seconds later the long leap is at full strength
  let time = 0;
  const G = { mode: "select", t: 0, cat: 2, fish: 0, lives: 9, clock: 0, check: 0, msg: null, fade: 1, fadeTo: 0, glitch: 0, glitchText: "", dev: false, muted: false, menu: 0, eat: null, zone: "street", wz: 1, gloom: 1, livesT: 0, mealsT: 0, sniff: 0, place: "", placeT: 0, saved: null };
  const P = { x: 0, y: 0, z: 0, a: 0, vx: 0, vy: 0, vz: 0, air: false, coyote: 0, buf: 0, ph: 0, sp: 0, rope: null, lean: 0, inv: 0, land: 0, landV: 0, idle: 0, sit: 0, amp: 0, run: 0, airK: 0, stun: 0, dead: 0, sneaking: false, ropeCD: 0, paw: 0, hold: 0, press: false, charge: 0, leap: false, dj: false, warm: 0, bend: 0, tl: 0, tv: 0, la: 0, crouch: 0, wig: 0, tuck: 0, eat: 0, loaf: 0, noise: 0, stam: 1, sprint: false, spK: 0, tired: 0, tiredK: 0, place: -1, hid: false, hidK: 0, seen: 0, lit: 0, fell: 0 };
  const C = { a: 0, pitch: 0.2, dist: 3.2, d: 3.2, y: 0, free: 0, ov: 0 };
  const catchers = [], folk = [], crows = [], strays = [], ghosts = [], wisps = [];
  const gust = () => clamp(0.45 + 0.35 * Math.sin(time * 0.7) + 0.3 * Math.sin(time * 1.9 + 1), 0, 1.1);
  // A fresh night every time: the seed comes from the machine's own entropy, so tempers never repeat
  let R = Math.random; function reseed() { let s = (Math.random() * 4294967296) >>> 0; try { s = crypto.getRandomValues(new Uint32Array(1))[0]; } catch (e) { /* older browser */ } G.seed = s; R = rng(s); }
  const windAt = () => gust() * G.wz;

  // =====================================================================
  //  WORLD: solids (collision, bucketed by map cell) + static polygons
  // =====================================================================
  const M = { COBBLE: 1, BRICK: 2, TIMBER: 3, ROOF: 4, WOOD: 5, IRON: 6, LAMP: 7, SIDE: 8, CLOTH: 9, CRATE: 10, LEADS: 11, WATER: 12, AWNING: 13, HEMP: 14, CHURCH: 15, GRATE: 16, BONE: 17, SOUL: 18, STONE: 19, SEWER: 20, SWALL: 21, PLANK: 22, DIRT: 23, TWALL: 24, FIRE: 25, HULL: 26, PAPER: 27, CWALL: 28, CFLOOR: 29, MURAL: 30, DRIFT: 31, RAPID: 32, FALL: 33, VOID: 34, SIGIL: 35, RUNE: 36, GRAVE: 37 };
  const CS = 7, MAPN = 24;                                       // one map character = 7 x 7 metres
  // =====================================================================
  //  REGIONS. The world is a list of regions in one shared set of coordinates. Each owns its scenery (polygons, walls,
  //  lamps) and can be built in the background and dropped again; the records it registers (soul lamps, meals, hints,
  //  busts, rats ...) are kept for ever, so a dropped region comes back exactly as it was left. Only one region is the
  //  one he stands in (LV); its neighbours may be drawn too, near the places where they join.
  //    box: the ground it covers, for its collision buckets (7 m)   grid: drawing cells (size, count, origin)
  //    style: 0 the night sky and London fog, 1 underground darkness    deep: under the earth
  // =====================================================================
  const TEST_REGION = typeof location !== "undefined" && /[?&]test-region\b/.test(location.search);      // a hidden third region, for testing only
  const LON = 0, CAT = 1, TST = 2;
  const REGIONS = [
    { id: "london", name: "OLD LONDON", style: 0, deep: false, box: [-7, -7, 182, 182], grid: [CS, MAPN + 4, 0, 0] },
    { id: "cata", name: "THE CATACOMBS", style: 1, deep: true, box: [-7, -7, 182, 182], grid: [3.5, 52, 0, 0] },
  ];
  if (TEST_REGION) REGIONS.push({ id: "test", name: "THE TEST VAULT", style: 1, deep: true, box: [161, 98, 70, 42], grid: [3.5, 24, 161, 98] });
  const newWorld = (R) => { const bn = Math.ceil(R.box[2] / CS), bm = Math.ceil(R.box[3] / CS); return { solids: [], statics: [], lampsAll: [], bx: R.box[0], bz: R.box[1], bn, bm, buckets: Array.from({ length: bn * bm }, () => []), grid: null, built: false }; };
  const ropes = [], fish = [], checks = [], hints = [], grates = [], rats = [];
  const WORLDS = REGIONS.map(newWorld), NONE = []; let LV = 0, { solids, statics, lampsAll, buckets } = WORLDS[0], BX = WORLDS[0].bx, BZ = WORLDS[0].bz, BN = WORLDS[0].bn, BM = WORLDS[0].bm;
  function useWorld(n) { LV = n; const w = WORLDS[n]; ({ solids, statics, lampsAll, buckets } = w); BX = w.bx; BZ = w.bz; BN = w.bn; BM = w.bm; }
  const bIdx = (x, z) => { const i = Math.floor((x - BX) / CS), j = Math.floor((z - BZ) / CS); return i < 0 || j < 0 || i >= BN || j >= BM ? -1 : j * BN + i; };
  const solidsAt = (x, z) => { if (LV === CAT && x > RIVER.x0 - 1 && x < RIVER.x1 && z > RIVER.z0 && z < RIVER.z1 + 3) return riverSolids; const i = bIdx(x, z); return i < 0 ? NONE : buckets[i]; };
  // ---- Records. Everything that must outlive the scenery goes through rec(): the first build adds it to its list,
  // a rebuild hands back the place of the one that is already there and keeps it, state and all
  let BUILD = null;                                              // the region being built: { recs: Map(list -> places), again, at: Map(list -> cursor) }
  function rec(list, o) {
    if (BUILD && BUILD.again) { const at = BUILD.at.get(list) || 0, i = (BUILD.recs.get(list) || [])[at]; BUILD.at.set(list, at + 1); if (i !== undefined) return i; BUILD.odd = (BUILD.odd || 0) + 1; }
    list.push(o); const i = list.length - 1; if (BUILD && !BUILD.again) { if (!BUILD.recs.has(list)) BUILD.recs.set(list, []); BUILD.recs.get(list).push(i); } return i;
  }
  // ---- Building and dropping. A region is built a slice at a time (2 ms a frame) or, when he must stand in it at once, in one go
  const REG = REGIONS.map(() => ({ recs: new Map(), once: false, job: null, at: null, builds: 0, drops: 0 }));
  function* regionSteps(n) { if (n === LON) yield* buildLondon(); else if (n === CAT) yield* belowSteps(); else yield* buildVault(); }
  function stepBuild(n, now) {
    const Q = REG[n]; if (WORLDS[n].built && !Q.job) return true;
    if (!Q.job) { Q.job = regionSteps(n); Q.again = Q.once; Q.at = new Map(); }
    const back = LV, t0 = performance.now(); let done = false; useWorld(n); layer = n === CAT ? 2 : 0; BUILD = { recs: Q.recs, again: Q.again, at: Q.at };
    for (;;) { const q = Q.job.next(); if (q.done) { done = true; break; } if (!now && (q.value === "slow" || performance.now() - t0 > 2)) break; }
    BUILD = null; layer = 0;
    if (done) { Q.job = null; Q.once = true; Q.builds++; WORLDS[n].built = true; if (n === CAT) startRiver(); }
    useWorld(back); return done;
  }
  function dropRegion(n) {                                         // scenery goes; the records stay where they are
    if (n === LV || !WORLDS[n].built) return false; WORLDS[n] = newWorld(REGIONS[n]); REG[n].job = null; REG[n].drops++; if (n === CAT) { riverSolids.length = 0; wood.length = 0; } return true;
  }
  // The regions he may need soon: the one he is in and the ones it opens on. The catacombs only once the fifth meal is eaten
  const linksOf = (n) => (n === LON ? [CAT] : n === CAT ? (TEST_REGION ? [LON, TST] : [LON]) : [CAT]);
  const wanted = (n) => n !== CAT || G.fish >= MEALS;
  function streamRegions() {
    const near = [LV].concat(linksOf(LV)).filter(wanted);
    for (const n of near) if (!WORLDS[n].built || REG[n].job) { stepBuild(n, false); break; }     // one region at a time
    for (let n = 0; n < REGIONS.length; n++) if (!near.includes(n) && WORLDS[n].built && !REG[n].job) dropRegion(n);
  }
  const riverSolids = [];                                        // the river's own short list: its walls, and whatever happens to be floating past
  const centre = (p) => { const c = [0, 1, 2].map((i) => p.reduce((s, v) => s + v[i], 0) / p.length); return [c, Math.max(...p.map((v) => Math.sqrt((v[0] - c[0]) ** 2 + (v[1] - c[1]) ** 2 + (v[2] - c[2]) ** 2)))]; };
  let layer = 0;                                                 // 0 = above ground, 1 = sewers, 2 = catacombs
  function quad(p, f) { const [c, rad] = centre(p); statics.push({ p, f, c, rad, layer }); }
  // A solid is a box whose top may slope: top(x,z) = y1 + gx*(x-x0) + gz*(z-z0)
  function solid(x0, x1, y0, y1, z0, z1, gx = 0, gz = 0) {
    const s = { x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1), gx, gz }; solids.push(s);
    for (let j = Math.max(0, Math.floor((s.z0 - 0.7 - BZ) / CS)); j <= Math.min(BM - 1, Math.floor((s.z1 + 0.7 - BZ) / CS)); j++) for (let i = Math.max(0, Math.floor((s.x0 - 0.7 - BX) / CS)); i <= Math.min(BN - 1, Math.floor((s.x1 + 0.7 - BX) / CS)); i++) buckets[j * BN + i].push(s);
    return s;
  }
  const topAt = (s, x, z) => s.cyl && (x - s.cyl[0]) ** 2 + (z - s.cyl[1]) ** 2 > s.cyl[2] * s.cyl[2] ? -99 : s.y1 + s.gx * (x - s.x0) + s.gz * (z - s.z0);
  // every face has exactly the same fields in the same order, so the shader never meets a surprise
  const face = (n, mat, o, ax, az, y0, len, h, seed, e) => ({ n, mat, ox: o[0], oz: o[1], ax, az, y0, len, h, seed, h1: e && e.h1 ? e.h1 : 0, h2: e && e.h2 ? e.h2 : 0, skew: e && e.skew ? e.skew : 0, hoop: !!(e && e.hoop), door: !!(e && e.door) });
  function box(x0, x1, y0, y1, z0, z1, mat, opt = {}) {
    const sd = opt.seed ?? hash(x0 * 3.1 + y0, z0 * 1.7 + x1), h = y1 - y0, two = false;
    quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], face([0, 0, -1], mat, [x0, z0], 1, 0, y0, x1 - x0, h, sd), two);
    quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], face([0, 0, 1], mat, [x0, z1], 1, 0, y0, x1 - x0, h, sd), two);
    quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], face([-1, 0, 0], mat, [x0, z0], 0, 1, y0, z1 - z0, h, sd), two);
    quad([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], face([1, 0, 0], mat, [x1, z0], 0, 1, y0, z1 - z0, h, sd), two);
    quad([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], face([0, 1, 0], opt.top || mat, [x0, z0], 1, 0, 0, x1 - x0, z1 - z0, sd), two);
    if (layer === 2 ? y0 > -19.8 : y0 > 0.5 || (layer && y0 > -5.9)) quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], face([0, -1, 0], mat, [x0, z0], 1, 0, 0, x1 - x0, z1 - z0, sd), two);
    if (!opt.ghost) solid(x0, x1, y0, y1, z0, z1);
  }
  const crate = (x, z, s, y = 0, h = s) => box(x - s / 2, x + s / 2, y, y + h, z - s / 2, z + s / 2, 10);
  function barrel(x, z, r, h, y = 0) {
    for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.2832, b = ((k + 1) / 8) * 6.2832, m = (a + b) / 2, A = [x + Math.cos(a) * r, z + Math.sin(a) * r], B = [x + Math.cos(b) * r, z + Math.sin(b) * r]; quad([[A[0], y, A[1]], [B[0], y, B[1]], [B[0], y + h, B[1]], [A[0], y + h, A[1]]], face([Math.cos(m), 0, Math.sin(m)], 5, A, 1, 0, y, 1, h, 0.4, { hoop: true })); }
    quad(Array.from({ length: 8 }, (_, k) => [x + Math.cos((k / 8) * 6.2832) * r, y + h, z + Math.sin((k / 8) * 6.2832) * r]), face([0, 1, 0], 10, [x - r, z - r], 1, 0, 0, r * 2, r * 2, 0.4));
    solid(x - r * 0.92, x + r * 0.92, y, y + h, z - r * 0.92, z + r * 0.92);
  }
  function lamp(x, z) {
    lampsAll.push({ x, y: 2.45, z, c: [1, 0.62, 0.26], p: 1, k: lampsAll.length });
    box(x - 0.05, x + 0.05, 0, 2.2, z - 0.05, z + 0.05, 6, { ghost: true }); box(x - 0.11, x + 0.11, 0, 0.3, z - 0.11, z + 0.11, 6, { ghost: true }); solid(x - 0.09, x + 0.09, 0, 2.2, z - 0.09, z + 0.09);
    box(x - 0.13, x + 0.13, 2.22, 2.62, z - 0.13, z + 0.13, 7, { ghost: true }); box(x - 0.19, x + 0.19, 2.62, 2.72, z - 0.19, z + 0.19, 6, { ghost: true }); box(x - 0.04, x + 0.04, 2.72, 2.9, z - 0.04, z + 0.04, 6, { ghost: true });
  }
  function check(name, x, y, z, a, lx = x, lz = z) {
    rec(checks, { x, y, z, a, name, lit: false, lx, ly: y, lz, region: LON, id: "lamp:" + slug(name) });
    box(lx - 0.16, lx + 0.16, y, y + 0.22, lz - 0.16, lz + 0.16, 19, { ghost: true }); box(lx - 0.09, lx + 0.09, y + 0.22, y + 0.46, lz - 0.09, lz + 0.09, 6, { ghost: true });
  }
  function rope(a, b, sag, slick = 0) { rec(ropes, { a, b, sag, slick, len: Math.hypot(b[0] - a[0], b[2] - a[2]) }); for (const p of [a, b]) { const q = p === a ? b : a, l = Math.hypot(q[0] - p[0], q[2] - p[2]), ox = p[0] - ((q[0] - p[0]) / l) * 0.35, oz = p[2] - ((q[2] - p[2]) / l) * 0.35; box(ox - 0.06, ox + 0.06, p[1] - 0.05, p[1] + 0.55, oz - 0.06, oz + 0.06, 6, { ghost: true }); } }
  const SIDES = [[1, 0, 0, 1], [-1, 0, 0, 1], [0, 1, 1, 0], [0, -1, 1, 0]];        // outward normal, along-axis
  // Houses you can walk into (which side the door is on), and cracks between houses that only a cat fits through
  const HOMES = { "16,4": 1, "13,6": 1, "18,6": 1, "4,9": 0, "7,12": 2, "5,15": 0 }, ALLEYS = { "14,4": "x", "7,8": "x", "13,7": "x", "9,10": "x", "6,14": "x", "19,7": "x", "17,16": "x", "10,3": "z", "16,14": "z" };
  const menWalls = [], places = [];
  const CLIMBS = [[4, 4, 1], [7, 2, 2], [4, 7, 1, 0.6], [7, 5, 0, 0.8], [9, 9, 3, 0.5], [13, 5, 1, 0.6], [12, 3, 2, 0.5], [14, 10, 1, 0.6], [17, 12, 2, 0.6], [4, 11, 0, 0.6], [6, 10, 1, 0.6], [8, 13, 2, 0.6], [10, 15, 1, 0.6], [17, 15, 1, 0.6], [19, 10, 1, 0.6], [12, 16, 2, 0.6], [21, 6, 1, 0.6]];
  const FLAT = new Set(["7,9", "17,10", "14,10", "14,11", "7,6", "9,9"]), GIB = [84.5, 41], clear = new Set(["2,2,0", "20,4,1"]); for (const [i, j, k] of CLIMBS) { const n = SIDES[k]; clear.add(`${i + n[0]},${j + n[1]},${k ^ 1}`); }
  for (const q in HOMES) { const [i, j] = q.split(",").map(Number), n = SIDES[HOMES[q]]; clear.add(`${i + n[0]},${j + n[1]},${HOMES[q] ^ 1}`); } for (const q in ALLEYS) { const [i, j] = q.split(",").map(Number); for (const k of ALLEYS[q] === "x" ? [0, 1] : [2, 3]) clear.add(`${i + SIDES[k][0]},${j + SIDES[k][1]},${k ^ 1}`); }
  const addFish = (x, y, z, o) => rec(fish, Object.assign({ x, y, z, got: false, k: 0, ph: x, id: "meal:" + (o.milk ? "milk-" + (fish.filter((f) => f.milk).length + 1) : slug(o.name)) }, o));
  const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  // =====================================================================
  //  CHAPTER ONE: OLD LONDON. The city is drawn here, one letter per 7x7 m.
  //  # tall crooked house   1 2 3 roofs you can walk (4.2 / 5.8 / 7.4 m)
  //  . street  , square  S start  g graveyard  C church  T tavern
  //  o shaft down to the sewers  y walled yard  = quay  p pier  w Thames
  // =====================================================================
  const CITY = [
    "########################", "###2#1##3221##122#3#2###", "#2S....1......1......2##", "##12.1..221.2.1.121.11##",
    "#gg.23.1......1.2..o.1##", "#gg.1..1.,,,.13...12..##", "#CC....2.,,,.2..1.21.2##", "#CC.12.1.,,,.1.22..1.1##",
    "#gg.1..1...o.1..1#...2##", "#gg.2.23.21...2332....##", "###...1..1..2.2yy2.3..##", "##2.1.o.2..1..2yy2..1.##",
    "##1.21.2..1.1.2.22.#..##", "##..1...21....2...o..2##", "##12..1....21.1.21.1.1##", "##...2.TT.1...2..1.TT.##",
    "##.1...TT...1....1.TT.##", "##====================##", "##====================##", "wwwppwwwwppwwwwwppwwwwww",
    "wwwppwwwwppwwwwwppwwwwww", "wwwppwwwwppwwwwwppwwwwww", "wwwwwwwwwwwwwwwwwwwwwwww", "wwwwwwwwwwwwwwwwwwwwwwww"];
  // The sewers lie exactly underneath.  s tunnel   c cistern
  const SEWER = { 4: "-------------------s----", 5: "-------------sssssss----", 6: "-------------s----------", 7: "-------------s--ssss----", 8: "-----------sss--sccs----", 9: "------ss---s----sccs----", 10: "------s----ssssssccs----", 11: "------ssssss----ssss----", 12: "------------------s-----", 13: "------------------s-----" };
  const at = (i, j) => (CITY[j] && CITY[j][i]) || "#", under = (i, j) => (SEWER[j] && SEWER[j][i] !== "-" && SEWER[j][i]) || "";
  const ROOFS = { 1: 4.2, 2: 5.8, 3: 7.4 }, BUILT = new Set("#123TC"), built = (i, j) => BUILT.has(at(i, j));
  const roofOf = (i, j) => { const c = at(i, j); return c === "#" ? 9.5 + hash(i, j) * 3.5 : c === "T" ? 4.2 : c === "C" ? 13 : ROOFS[c] || 0; };
  const SF = -6, SC = -2.4;                                       // sewer floor and ceiling
  function plainWall(x0, z0, x1, z1, y0, y1, n, mat, seed) { const ax = Math.abs(x1 - x0) > 1e-6 ? 1 : 0; quad([[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]], face(n, mat, [x0, z0], ax, ax ? 0 : 1, y0, CS, y1 - y0, seed)); }
  function building(i, j) {
    const H = (n) => hash(i * 7.3 + n, j * 3.9 + n * 1.7), h = roofOf(i, j), x0 = i * CS, z0 = j * CS, tall = at(i, j) === "#", h1 = 2.1 + H(1) * 0.3, recess = 0.32, yb = -1.7;
    const open = (a, b) => !built(i + a, j + b), off = (a, b) => (open(a, 0) && open(0, b) && open(a, b) ? [a * (H(a * 3 + b + 9) - 0.35) * 0.42, b * (H(a + b * 5 + 4) - 0.35) * 0.42] : [0, 0]);
    const cor = (a, b) => { const o = off(a, b); return [x0 + (a > 0 ? CS : 0) + o[0], z0 + (b > 0 ? CS : 0) + o[1]]; };
    const K = { "1,1": cor(1, 1), "1,-1": cor(1, -1), "-1,1": cor(-1, 1), "-1,-1": cor(-1, -1) }, R = (a, b) => (open(a, b) ? recess : 0);
    for (const [nx, nz, ax, az] of SIDES) {
      const nh = roofOf(i + nx, j + nz), n = [nx, 0, nz], lo = [nx || -1, nz || -1], hi = [nx || 1, nz || 1], A = K[lo.join()], B = K[hi.join()];
      const bx = x0 + (nx > 0 ? CS : 0), bz = z0 + (nz > 0 ? CS : 0);
      if (built(i + nx, j + nz)) { if (nh < h - 0.05) plainWall(bx, bz, bx + ax * CS, bz + az * CS, nh - 0.2, h, n, 8, H(2)); continue; }
      const r0 = ax ? R(-1, 0) : R(0, -1), r1 = ax ? R(1, 0) : R(0, 1), L = CS / 2, quay = at(i + nx, j + nz) === "w";
      for (let q = 0; q < 2; q++) {                               // two narrow crooked houses per side
        const a0 = q * L + (q ? 0 : r0), a1 = (q + 1) * L - (q ? r1 : 0), s = H(20 + q + nx * 3 + nz * 5), ox = bx + ax * q * L, oz = bz + az * q * L, rx = bx - nx * recess, rz = bz - nz * recess;
        quad([[rx + ax * a0, quay ? yb : 0, rz + az * a0], [rx + ax * a1, quay ? yb : 0, rz + az * a1], [rx + ax * a1, h1, rz + az * a1], [rx + ax * a0, h1, rz + az * a0]], face(n, 2, [ox, oz], ax, az, 0, L, h1, s));
        const m = [(A[0] + B[0]) / 2 + (H(30) - 0.5) * 0.2 * ax, (A[1] + B[1]) / 2 + (H(31) - 0.5) * 0.2 * az], T0 = q ? m : A, T1 = q ? B : m;
        quad([[ox, h1, oz], [ox + ax * L, h1, oz + az * L], [T1[0], h, T1[1]], [T0[0], h, T0[1]]], face(n, 3, [ox, oz], ax, az, 0, L, h, s, { h1, h2: h, skew: ax ? T0[0] - ox : T0[1] - oz }));
        quad([[rx + ax * a0, h1, rz + az * a0], [rx + ax * a1, h1, rz + az * a1], [ox + ax * L, h1, oz + az * L], [ox, h1, oz]], face([0, -1, 0], 5, [ox, oz], ax, az, 0, L, 1, s));
      }
    }
    if (SIDES.some(([a, b]) => open(a, b))) quad([[x0, 0, z0], [x0 + CS, 0, z0], [x0 + CS, 0, z0 + CS], [x0, 0, z0 + CS]], face([0, 1, 0], 1, [0, 0], 1, 0, 0, 1, 1, 0)); solid(x0, x0 + CS, yb, 0, z0, z0 + CS);
    solid(x0 + R(-1, 0), x0 + CS - R(1, 0), 0, h1, z0 + R(0, -1), z0 + CS - R(0, 1));
    const gable = tall || (H(5) > 0.5 && at(i, j) !== "T" && !FLAT.has(i + "," + j)), P4 = [K["-1,-1"], K["1,-1"], K["1,1"], K["-1,1"]];
    if (gable) {
      const rise = tall ? 2.2 + H(6) * 2.4 : 0.9 + H(6) * 0.5, kit = CLIMBS.find((c) => c[0] === i && c[1] === j), alongX = kit ? kit[2] > 1 : H(7) > 0.5, mid = CS / 2, e = 0.16, n1 = norm(alongX ? [0, mid, -rise] : [-rise, mid, 0]), n2 = norm(alongX ? [0, mid, rise] : [rise, mid, 0]), hy = h + rise, rx = x0 + mid, rz = z0 + mid;
      const a = alongX ? [x0 - e, hy, rz] : [rx, hy, z0 - e], b = alongX ? [x0 + CS + e, hy, rz] : [rx, hy, z0 + CS + e], V = (p, dx, dz) => [p[0] + dx * e, h - 0.03, p[1] + dz * e], f = (n) => face(n, 4, [x0, z0], 1, 0, h, CS, rise, H(8));
      if (alongX) { quad([V(P4[0], -1, -1), V(P4[1], 1, -1), b, a], f(n1)); quad([V(P4[3], -1, 1), V(P4[2], 1, 1), b, a], f(n2)); } else { quad([V(P4[0], -1, -1), V(P4[3], -1, 1), b, a], f(n1)); quad([V(P4[1], 1, -1), V(P4[2], 1, 1), b, a], f(n2)); }
      const g = (p, q, t, n) => quad([[p[0], h, p[1]], [q[0], h, q[1]], t], face(n, 8, [p[0], p[1]], alongX ? 0 : 1, alongX ? 1 : 0, h, CS, rise, H(2)));
      if (alongX) { g(P4[0], P4[3], [x0, hy, rz], [-1, 0, 0]); g(P4[1], P4[2], [x0 + CS, hy, rz], [1, 0, 0]); } else { g(P4[0], P4[1], [rx, hy, z0], [0, 0, -1]); g(P4[3], P4[2], [rx, hy, z0 + CS], [0, 0, 1]); }
      if (tall) solid(x0, x0 + CS, h1, h + rise * 0.6, z0, z0 + CS);
      else if (alongX) { solid(x0, x0 + CS, h1, h, z0, rz, 0, rise / mid); solid(x0, x0 + CS, h1, hy, rz, z0 + CS, 0, -rise / mid); } else { solid(x0, rx, h1, h, z0, z0 + CS, rise / mid, 0); solid(rx, x0 + CS, h1, hy, z0, z0 + CS, -rise / mid, 0); }
    } else { quad(P4.map((p) => [p[0], h, p[1]]), face([0, 1, 0], 11, [x0, z0], 1, 0, 0, CS, CS, H(8))); solid(x0, x0 + CS, h1, h, z0, z0 + CS); }
    if (H(9) > 0.35) { const cx = x0 + 1.1 + H(10) * 1.1, cz = z0 + 1.1 + H(11) * 1.1, t = h + (tall ? 5 : 1.5 + H(12) * 0.9); box(cx - 0.36, cx + 0.36, h - 0.2, t, cz - 0.36, cz + 0.36, 8, { seed: 0.2, ghost: tall }); box(cx - 0.14, cx + 0.14, t, t + 0.35, cz - 0.14, cz + 0.14, 2, { seed: 0.1, ghost: true }); if (!tall) rec(smokes, [cx, t + 0.4, cz]); }
  }
  const smokes = [];
  // Ways up: a crate, a shop awning, then balconies. Every step is one double jump (about 1.6 m).
  const kits = [];
  function climb(i, j, side, u = 0.4) {
    rec(kits, [i, j, side, u]);
    const [nx, nz, ax, az] = SIDES[side], bx = i * CS + (nx > 0 ? CS : 0), bz = j * CS + (nz > 0 ? CS : 0), h = roofOf(i, j);
    const B = (a0, a1, o0, o1, y0, y1, mat, opt) => { const X = [bx + ax * a0 + nx * o0, bx + ax * a1 + nx * o1], Z = [bz + az * a0 + nz * o0, bz + az * a1 + nz * o1]; box(Math.min(...X), Math.max(...X), y0, y1, Math.min(...Z), Math.max(...Z), mat, opt); };
    B(u, u + 1.1, 0, 1.1, 0, 0.95, 10); B(u + 1.3, u + 3.4, 0, 1.3, 2.46, 2.58, 13);
    if (h > 5) B(u + 3.8, u + 5.6, 0, 0.95, 4.08, 4.2, 5); if (h > 7) B(u + 1.6, u + 3.2, 0, 0.9, 5.68, 5.8, 5);
  }
  function tunnel(i, j) {
    const x0 = i * CS, z0 = j * CS, c = under(i, j), x1 = x0 + CS, z1 = z0 + CS, shaft = at(i, j) === "o", fl = c === "c" ? -8.2 : SF, wide = under(i + 1, j) || under(i - 1, j) ? 1 : 0;
    quad([[x0, fl, z0], [x1, fl, z0], [x1, fl, z1], [x0, fl, z1]], face([0, 1, 0], c === "c" ? 12 : 20, [x0, z0], wide ? 0 : 1, wide ? 1 : 0, 0, CS, CS, hash(i, j)));
    solid(x0, x1, -11, fl - (c === "c" ? 1.5 : 0), z0, z1);
    if (!shaft) { quad([[x0, SC, z0], [x1, SC, z0], [x1, SC, z1], [x0, SC, z1]], face([0, -1, 0], 21, [x0, z0], 1, 0, 0, CS, CS, 0.3)); if (built(i, j) || at(i, j) === "y") solid(x0, x1, SC, -1.7, z0, z1); }
    for (const [nx, nz, ax, az] of SIDES) {
      const bx = x0 + (nx > 0 ? CS : 0), bz = z0 + (nz > 0 ? CS : 0), o = under(i + nx, j + nz);
      if (!o) { plainWall(bx, bz, bx + ax * CS, bz + az * CS, fl, SC, [-nx, 0, -nz], 21, 0.3); solid(bx + (nx < 0 ? -0.6 : 0), bx + ax * CS + (nx > 0 ? 0.6 : 0), -9, SC, bz + (nz < 0 ? -0.6 : 0), bz + az * CS + (nz > 0 ? 0.6 : 0));
        const v = (a, y, d) => [bx + ax * a - nx * d, y, bz + az * a - nz * d]; quad([v(0, SC - 1.1, 0), v(CS, SC - 1.1, 0), v(CS, SC, 1.2), v(0, SC, 1.2)], face(norm([-nx, -1, -nz]), 21, [bx, bz], ax, az, 0, CS, 2, 0.3)); }
      else if (c !== "c" && o === "c") plainWall(bx, bz, bx + ax * CS, bz + az * CS, -8.4, SF, [nx, 0, nz], 21, 0.3);
    }
    if (c === "s" && hash(i, j + 40) > 0.4) lampsAll.push({ x: x0 + (hash(i, j) > 0.5 ? 0.5 : 6.5), y: -4.6 + hash(j, i), z: z0 + 2 + hash(i, j) * 3, c: [0.16, 0.7, 0.42], p: 0.6, k: lampsAll.length, moss: true });
  }
  // street cell with a hole: broken grating above, fallen masonry to climb back up
  const HOLE = [2, 5];
  function shaftTop(i, j) {
    const x0 = i * CS, z0 = j * CS, [a, b] = HOLE, f = (u0, u1, v0, v1) => { quad([[x0 + u0, 0, z0 + v0], [x0 + u1, 0, z0 + v0], [x0 + u1, 0, z0 + v1], [x0 + u0, 0, z0 + v1]], face([0, 1, 0], 1, [0, 0], 1, 0, 0, 1, 1, 0)); solid(x0 + u0, x0 + u1, SC, 0, z0 + v0, z0 + v1); layer = 1; quad([[x0 + u0, SC, z0 + v0], [x0 + u1, SC, z0 + v0], [x0 + u1, SC, z0 + v1], [x0 + u0, SC, z0 + v1]], face([0, -1, 0], 21, [x0, z0], 1, 0, 0, CS, CS, 0.3)); layer = 0; };
    f(0, a, 0, CS); f(b, CS, 0, CS); f(a, b, 0, a); f(a, b, b, CS);
    plainWall(x0 + a, z0 + a, x0 + a, z0 + b, SC, 0, [1, 0, 0], 21, 0.3); plainWall(x0 + b, z0 + a, x0 + b, z0 + b, SC, 0, [-1, 0, 0], 21, 0.3); plainWall(x0 + a, z0 + a, x0 + b, z0 + a, SC, 0, [0, 0, 1], 21, 0.3); plainWall(x0 + a, z0 + b, x0 + b, z0 + b, SC, 0, [0, 0, -1], 21, 0.3);
    for (const [u, v] of [[a, a], [b, a], [a, b], [b, b], [a, 3.5]]) box(x0 + u - 0.05, x0 + u + 0.05, 0, 0.75 + hash(u, v + i) * 0.3, z0 + v - 0.05, z0 + v + 0.05, 6, { ghost: true });
    for (const v of [a, b]) box(x0 + a, x0 + b, 0.6, 0.66, z0 + v - 0.03, z0 + v + 0.03, 6, { ghost: true });
    box(x0 + 1.2, x0 + 2.6, SF, -4.55, z0 + 1, z0 + 2.6, 19, { seed: 0.4 }); box(x0 + 2, x0 + 3.1, SF, -3.1, z0 + 3.6, z0 + 5, 19, { seed: 0.4 }); box(x0 + 4.1, x0 + 5.1, -1.75, -1.6, z0 + 3.2, z0 + 5, 5); box(x0 + 4.9, x0 + 5.1, SF, -1.75, z0 + 3.2, z0 + 3.4, 5, { ghost: true });
    lampsAll.push({ x: x0 + 3.5, y: -1.2, z: z0 + 3.2, c: [0.35, 0.5, 0.85], p: 0.5, k: lampsAll.length, moss: true, dim: true });
  }
  const sitters = [];
  function tavern(i, j, name) {                                    // two by two cells, open door to the quay, guests inside
    const x0 = i * CS, z0 = j * CS, W2 = 14, T = 0.3, w = (a, b, c, d, y0 = 0, y1 = 3.4) => box(x0 + a, x0 + b, y0, y1, z0 + c, z0 + d, 24, { seed: 0.4 });
    w(0, W2, 0, T); w(0, T, T, W2); w(W2 - T, W2, T, W2); w(T, 5.8, W2 - T, W2); w(8.2, W2 - T, W2 - T, W2); w(5.8, 8.2, W2 - T, W2, 2.3);
    quad([[x0, 0.02, z0], [x0 + W2, 0.02, z0], [x0 + W2, 0.02, z0 + W2], [x0, 0.02, z0 + W2]], face([0, 1, 0], 22, [x0, z0], 1, 0, 0, W2, W2, 0.3));
    quad([[x0, 3.4, z0], [x0 + W2, 3.4, z0], [x0 + W2, 3.4, z0 + W2], [x0, 3.4, z0 + W2]], face([0, -1, 0], 22, [x0, z0], 1, 0, 0, W2, W2, 0.3)); solid(x0, x0 + W2, 3.4, 4.2, z0, z0 + W2);
    for (const [a, b, c, d, n] of [[0, 0, W2, 0, [0, 0, -1]], [0, W2, W2, W2, [0, 0, 1]], [0, 0, 0, W2, [-1, 0, 0]], [W2, 0, W2, W2, [1, 0, 0]]]) plainWall(x0 + a, z0 + b, x0 + c, z0 + d, 3.4, 4.2, n, 5, 0.4);
    quad([[x0, 4.2, z0], [x0 + W2, 4.2, z0], [x0 + W2, 4.2, z0 + W2], [x0, 4.2, z0 + W2]], face([0, 1, 0], 11, [x0, z0], 1, 0, 0, W2, W2, 0.3));
    for (const k of [3, 7, 11]) box(x0 + k - 0.12, x0 + k + 0.12, 3.02, 3.4, z0 + T, z0 + W2 - T, 5, { ghost: true });
    box(x0 + 1.2, x0 + 8.6, 0, 1.0, z0 + 2.6, z0 + 3.4, 10, { seed: 0.4 }); for (const k of [1.6, 3, 4.4, 5.8, 7.2]) barrel(x0 + k, z0 + 0.9, 0.45, 0.9); box(x0 + 1.2, x0 + 8.4, 1.75, 1.85, z0 + T, z0 + 0.95, 5);
    box(x0 + W2 - 1.1, x0 + W2 - T, 0, 2.2, z0 + 5, z0 + 8, 19); quad([[x0 + W2 - 1.12, 0.1, z0 + 5.6], [x0 + W2 - 1.12, 0.1, z0 + 7.4], [x0 + W2 - 1.12, 1.4, z0 + 7.4], [x0 + W2 - 1.12, 1.4, z0 + 5.6]], face([-1, 0, 0], 25, [x0, z0 + 5.6], 0, 1, 0.1, 1.8, 1.3, 0)); lampsAll.push({ x: x0 + W2 - 1.8, y: 0.9, z: z0 + 6.5, c: [1, 0.5, 0.18], p: 1.15, k: lampsAll.length, fire: true, dim: true }, { x: x0 + 4, y: 2.55, z: z0 + 5.2, c: [1, 0.64, 0.28], p: 1.35, k: lampsAll.length + 1 }, { x: x0 + 9.6, y: 2.55, z: z0 + 9.6, c: [1, 0.62, 0.26], p: 1.1, k: lampsAll.length + 2 }, { x: x0 + 5.9, y: 1.4, z: z0 + 3, c: [1, 0.72, 0.36], p: 0.75, k: lampsAll.length + 3, dim: true });
    for (const [a, b] of [[4, 5.2], [9.6, 9.6]]) { box(x0 + a - 0.02, x0 + a + 0.02, 2.75, 3.4, z0 + b - 0.02, z0 + b + 0.02, 6, { ghost: true }); box(x0 + a - 0.13, x0 + a + 0.13, 2.4, 2.72, z0 + b - 0.13, z0 + b + 0.13, 7, { ghost: true }); } box(x0 + 5.86, x0 + 5.94, 1, 1.3, z0 + 2.96, z0 + 3.04, 7, { ghost: true });
    for (const [a, b] of [[4, 7.2], [8.8, 10.4], [3.4, 11]]) { barrel(x0 + a, z0 + b, 0.55, 0.78); for (const s of [-1, 1]) { box(x0 + a + s * 1.15 - 0.22, x0 + a + s * 1.15 + 0.22, 0, 0.45, z0 + b - 0.22, z0 + b + 0.22, 5); if (hash(a + s, b + i) > 0.25) rec(sitters, { x: x0 + a + s * 1.15, z: z0 + b, a: s > 0 ? -Math.PI / 2 : Math.PI / 2, kind: hash(a, s + i) > 0.5 ? "sailor" : "drunk", sit: true }); } }
    rec(sitters, { x: x0 + 5, z: z0 + 1.9, a: 0, kind: "keeper" }); rec(sitters, { x: x0 + 11.6, z: z0 + 2.2, a: -0.5, kind: "fiddler" });
    box(x0 + 9, x0 + 9.08, 2.9, 3, z0 + W2, z0 + W2 + 1.1, 6, { ghost: true }); box(x0 + 9, x0 + 9.08, 2.1, 2.85, z0 + W2 + 0.25, z0 + W2 + 1, 13, { ghost: true });
    rec(taverns, { x: x0 + 7, z: z0 + 7, name }); rec(places, { id: "place:" + places.length, x0: x0 + T, x1: x0 + W2 - T, z0: z0 + T, z1: z0 + W2 - T, din: [x0 + 7, z0 + 12.9], dout: [x0 + 7, z0 + 15], top: 3.4 }); for (const s of sitters) if (s.place === undefined) s.place = places.length - 1;
  }
  const taverns = [], yardsail = [];
  function ship(x0, zc, len, castle) {                             // stern at x0, bow at x0 + len
    const hw = 4, D = 2, bow = x0 + len, st = [[x0, 1], [x0 + 3, 1], [x0 + len * 0.7, 1], [x0 + len * 0.86, 0.72], [bow, 0.12]];
    for (let i = 0; i < st.length - 1; i++) for (const s of [-1, 1]) { const [xa, wa] = st[i], [xb, wb] = st[i + 1], n = norm([(wa - wb) * hw, 0, s * (xb - xa)]), top = D + 0.55 + (i > 2 ? castle - 0.4 : 0), za = zc + s * hw * wa, z2 = zc + s * hw * wb; for (const N of [1, -1]) quad([[xa, N > 0 ? -1.8 : D, za - (N < 0 ? s * 0.12 : 0)], [xb, N > 0 ? -1.8 : D, z2 - (N < 0 ? s * 0.12 : 0)], [xb, top, z2 - (N < 0 ? s * 0.12 : 0)], [xa, top, za - (N < 0 ? s * 0.12 : 0)]], face(n.map((v) => v * N), 26, [xa, za], 1, 0, -1.8, len, 4, 0.3)); }
    quad([[x0, -1.8, zc - hw], [x0, -1.8, zc + hw], [x0, D, zc + hw], [x0, D, zc - hw]], face([-1, 0, 0], 26, [x0, zc - hw], 0, 1, -1.8, 8, 4, 0.3));
    const x2 = x0 + len * 0.72, deck = (a, b, w0, w1, y) => quad([[a, y, zc - hw * w0], [b, y, zc - hw * w1], [b, y, zc + hw * w1], [a, y, zc + hw * w0]], face([0, 1, 0], 22, [a, zc - hw], 0, 1, 0, 8, 8, 0.6));
    deck(x0, x2, 1, 1, D); deck(x2, bow, 0.96, 0.12, D + castle); plainWall(x2, zc - hw, x2, zc + hw, D, D + castle, [-1, 0, 0], 26, 0.3);
    solid(x0, x2, -2.5, D, zc - hw, zc + hw); for (let k = 0; k < 4; k++) { const a = x2 + ((bow - x2) * k) / 4, b = x2 + ((bow - x2) * (k + 1)) / 4, w = 0.96 - k * 0.2; solid(a, b, -2.5, D + castle, zc - hw * w, zc + hw * w); }
    for (const s of [-1, 1]) solid(x0, x2, D, D + 0.55, zc + s * hw - 0.1, zc + s * hw + 0.1);
    box(x2 - 1.5, x2 - 0.4, D, D + 0.85, zc + 1.6, zc + 2.8, 10);
    for (const [k, mx] of [[0, x0 + len * 0.3], [1, x0 + len * 0.58]]) {
      box(mx - 0.22, mx + 0.22, D, D + 10, zc - 0.22, zc + 0.22, 5, { seed: 0.4 }); box(mx + 0.5, mx + 1.6, D, D + 0.95, zc - 2.6, zc - 1.5, 10);
      box(mx - 0.3, mx + 0.75, D + 2.35, D + 2.5, zc - 3.6, zc + 3.6, 5, { seed: 0.4 }); box(mx - 0.75, mx + 0.3, D + 4.05, D + 4.2, zc - 2.9, zc + 2.9, 5, { seed: 0.4 }); box(mx - 0.75, mx + 0.75, D + 5.75, D + 5.9, zc - 0.95, zc + 0.95, 10, { seed: 0.4 });
      rec(yardsail, { x: mx - 0.78, y: D + 9.2, z: zc, w: 3 }); if (k) lampsAll.push({ x: mx, y: D + 2.1, z: zc + 0.6, c: [1, 0.62, 0.26], p: 0.7, k: lampsAll.length });
    }
    const gx = x0 - 0.25, g0 = gx - 4.6; quad([[g0, 0.02, zc - 0.6], [gx, D + 0.02, zc - 0.6], [gx, D + 0.02, zc + 0.6], [g0, 0.02, zc + 0.6]], face(norm([-D, 4.6, 0]), 22, [g0, zc - 0.6], 1, 0, 0, 5, 5, 0.6)); solid(g0, gx, -0.4, 0, zc - 0.6, zc + 0.6, D / 4.6, 0); solid(gx, x0 + 0.1, 1.2, D, zc - 0.6, zc + 0.6); quad([[gx, D + 0.02, zc - 0.6], [x0 + 0.1, D + 0.02, zc - 0.6], [x0 + 0.1, D + 0.02, zc + 0.6], [gx, D + 0.02, zc + 0.6]], face([0, 1, 0], 22, [gx, zc], 1, 0, 0, 1, 1, 0.6));
  }

  // A block of house without any inside: used for the two halves of an alley
  function block(x0, x1, z0, z1, h, seed) {
    for (const [nx, nz, ax, az] of SIDES) { const bx = nx > 0 ? x1 : x0, bz = nz > 0 ? z1 : z0, L = ax ? x1 - x0 : z1 - z0, n = [nx, 0, nz], q = (y0, y1, mat) => quad([[bx, y0, bz], [bx + ax * L, y0, bz + az * L], [bx + ax * L, y1, bz + az * L], [bx, y1, bz]], face(n, mat, [bx, bz], ax, az, 0, L, h, seed, { h1: 2.2, h2: h, skew: 0 })); if (L < 3) { q(0, 2.2, 2); q(2.2, h, 3); } else q(0, h, 8); }
    quad([[x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1]], face([0, 1, 0], 11, [x0, z0], 1, 0, 0, 1, 1, seed)); solid(x0, x1, 0, h, z0, z1);
  }
  function alley(i, j, dir) {
    const x0 = i * CS, z0 = j * CS, h = roofOf(i, j), a = 2.75, b = 4.25, s = hash(i, j), B = (u0, u1, v0, v1, y0, y1, mat, o) => (dir === "x" ? box(x0 + u0, x0 + u1, y0, y1, z0 + v0, z0 + v1, mat, o) : box(x0 + v0, x0 + v1, y0, y1, z0 + u0, z0 + u1, mat, o));
    if (dir === "x") { block(x0, x0 + CS, z0, z0 + a, h, s); block(x0, x0 + CS, z0 + b, z0 + CS, h, 1 - s); } else { block(x0, x0 + a, z0, z0 + CS, h, s); block(x0 + b, x0 + CS, z0, z0 + CS, h, 1 - s); }
    quad([[x0, 0, z0], [x0 + CS, 0, z0], [x0 + CS, 0, z0 + CS], [x0, 0, z0 + CS]], face([0, 1, 0], 1, [0, 0], 1, 0, 0, 1, 1, 0)); solid(x0, x0 + CS, under(i, j) ? SC : -1.7, 0, z0, z0 + CS);
    B(1.5, 2.3, a, a + 0.6, 0, 0.8, 10); B(4.4, 5.3, b - 0.6, b, 0, 0.65, 10); B(3.1, 3.7, b - 0.5, b, 0, 1.15, 5, { seed: 0.4 });
    for (const u of [0.1, 6.7]) rec(menWalls, dir === "x" ? { x0: x0 + u, x1: x0 + u + 0.2, z0: z0 + a - 0.2, z1: z0 + b + 0.2 } : { x0: x0 + a - 0.2, x1: x0 + b + 0.2, z0: z0 + u, z1: z0 + u + 0.2 });
  }
  const sleepers = [];
  // A home: dining room below, bedroom above, stairs along the back wall, an open bedroom window onto a ledge
  function home(i, j, side) {
    const [nx, nz, ax, az] = SIDES[side], bx = i * CS + (nx > 0 ? CS : 0), bz = j * CS + (nz > 0 ? CS : 0), h = roofOf(i, j), T = 0.2, F2 = 2.75, s0 = hash(i, j), n = [nx, 0, nz], x0 = i * CS, z0 = j * CS;
    const pt = (a, d) => [bx + ax * a - nx * d, bz + az * a - nz * d], B = (a0, a1, d0, d1, y0, y1, mat, o) => { const p = pt(a0, d0), q = pt(a1, d1); box(Math.min(p[0], q[0]), Math.max(p[0], q[0]), y0, y1, Math.min(p[1], q[1]), Math.max(p[1], q[1]), mat, o); };
    const S = (a0, a1, d0, d1, y0, y1) => { const p = pt(a0, d0), q = pt(a1, d1); solid(p[0], q[0], y0, y1, p[1], q[1]); };
    const Q = (a0, a1, d, y0, y1, N, mat, ex) => { const p = pt(a0, d), q = pt(a1, d), o = pt(a0 >= 3.5 ? 3.5 : 0, d); quad([[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], face(N, mat, o, ax, az, 0, 3.5, h, a0 >= 3.5 ? 0.91 : 0.93 - s0 * 0.1, ex || { h1: 2.6, h2: h, skew: 0 })); };
    const D = [2.9, 4.1, 2.05], WN = [0.9, 2.0, 3.35, 4.5], I = n.map((v) => -v);
    // street side, with a real doorway and a real window
    for (const [a0, a1, y0, y1] of [[0, D[0], 0, 2.6], [D[1], 7, 0, 2.6], [D[0], D[1], D[2], 2.6]]) { if (a0 < 3.5 && a1 > 3.5) { Q(a0, 3.5, 0, y0, y1, n, 2); Q(3.5, a1, 0, y0, y1, n, 2); } else Q(a0, a1, 0, y0, y1, n, 2); Q(a0, a1, T, y0, y1, I, 27, { h1: 0 }); S(a0, a1, 0, T, y0, y1); }
    for (const [a0, a1, y0, y1] of [[0, WN[0], 2.6, h], [WN[1], 3.5, 2.6, h], [3.5, 7, 2.6, h], [WN[0], WN[1], 2.6, WN[2]], [WN[0], WN[1], WN[3], h]]) { Q(a0, a1, 0, y0, y1, n, 3); Q(a0, a1, T, Math.max(F2, y0), y1, I, 27, { h1: F2 }); S(a0, a1, 0, T, y0, y1); }
    for (const a of [D[0], D[1]]) B(a - 0.06, a + 0.06, -0.05, T + 0.04, 0, D[2] + 0.08, 5, { ghost: true }); B(D[0], D[1], -0.05, T + 0.04, D[2], D[2] + 0.08, 5, { ghost: true }); for (const a of [WN[0], WN[1]]) B(a - 0.05, a + 0.05, -0.04, T + 0.04, WN[2], WN[3], 5, { ghost: true });
    B(D[1], D[1] + 0.06, -1.05, -0.02, 0.03, D[2], 5, { seed: 0.4 }); B(0.5, 2.5, -0.95, 0, WN[2] - 0.2, WN[2] - 0.08, 5);
    // the other three sides
    for (const [mx, mz, cx, cz] of SIDES) { if (mx === nx && mz === nz) continue; const px = x0 + (mx > 0 ? CS : 0), pz = z0 + (mz > 0 ? CS : 0), N = [mx, 0, mz], nh = built(i + mx, j + mz) ? roofOf(i + mx, j + mz) : 0; if (!built(i + mx, j + mz)) for (const q of [0, 1]) { const ox = px + cx * q * 3.5, oz = pz + cz * q * 3.5; for (const [y0, y1, m] of [[0, 2.6, 2], [2.6, h, 3]]) quad([[ox, y0, oz], [ox + cx * 3.5, y0, oz + cz * 3.5], [ox + cx * 3.5, y1, oz + cz * 3.5], [ox, y1, oz]], face(N, m, [ox, oz], cx, cz, 0, 3.5, h, 0.9, { h1: 2.6, h2: h, skew: 0 })); } else if (nh < h) plainWall(px, pz, px + cx * CS, pz + cz * CS, nh - 0.2, h, N, 8, 0.4);
      for (const [y0, y1] of [[0, 2.6], [F2, h - 0.2]]) { const qx = px - mx * T, qz = pz - mz * T; quad([[qx, y0, qz], [qx + cx * CS, y0, qz + cz * CS], [qx + cx * CS, y1, qz + cz * CS], [qx, y1, qz]], face([-mx, 0, -mz], 27, [px, pz], cx, cz, 0, CS, 2.8, s0, { h1: y0 })); } solid(px - (mx > 0 ? T : 0), px + cx * CS + (mx < 0 ? T : 0), 0, h, pz - (mz > 0 ? T : 0), pz + cz * CS + (mz < 0 ? T : 0)); }
    // floors, roof
    quad([[x0, 0.02, z0], [x0 + CS, 0.02, z0], [x0 + CS, 0.02, z0 + CS], [x0, 0.02, z0 + CS]], face([0, 1, 0], 22, [x0, z0], 1, 0, 0, CS, CS, 0.3)); solid(x0, x0 + CS, under(i, j) ? SC : -1.7, 0, z0, z0 + CS);
    for (const [a0, a1, d0, d1] of [[T, 7 - T, T, 5.7], [T, 2.2, 5.7, 7 - T], [6, 7 - T, 5.7, 7 - T]]) B(a0, a1, d0, d1, 2.6, F2, 22, { seed: 0.3 });
    quad([[x0, h, z0], [x0 + CS, h, z0], [x0 + CS, h, z0 + CS], [x0, h, z0 + CS]], face([0, 1, 0], 11, [x0, z0], 1, 0, 0, CS, CS, 0.3)); quad([[x0, h - 0.2, z0], [x0 + CS, h - 0.2, z0], [x0 + CS, h - 0.2, z0 + CS], [x0, h - 0.2, z0 + CS]], face([0, -1, 0], 22, [x0, z0], 1, 0, 0, CS, CS, 0.3)); solid(x0, x0 + CS, h - 0.2, h, z0, z0 + CS);
    { const p = pt(1.2, 5.75), q = pt(6, 6.8), g = F2 / 4.8; solid(p[0], q[0], -0.2, 0, p[1], q[1], ax * g, az * g); for (let k = 0; k < 10; k++) B(1.2 + k * 0.48, 1.68 + k * 0.48, 5.75, 6.8, 0, (k + 0.6) * F2 / 10, 5, { ghost: true, seed: 0.4 }); for (let k = 0; k < 5; k++) B(2.3 + k * 0.85, 2.36 + k * 0.85, 5.68, 5.74, F2, F2 + 0.6, 5, { ghost: true }); }
    // supper
    B(2.5, 4.5, 2.95, 3.95, 0.62, 0.72, 9, { seed: 0.8 }); for (const [a, d] of [[2.6, 3.05], [4.4, 3.05], [2.6, 3.85], [4.4, 3.85]]) B(a - 0.04, a + 0.04, d - 0.04, d + 0.04, 0, 0.62, 5, { ghost: true });
    for (const [a, d, w, y, m] of [[3.5, 3.45, 0.22, 0.14, 2], [3.05, 3.2, 0.1, 0.03, 17], [3.95, 3.2, 0.1, 0.03, 17], [3.05, 3.7, 0.1, 0.03, 17], [3.95, 3.7, 0.1, 0.03, 17], [3.18, 3.45, 0.04, 0.22, 7]]) B(a - w, a + w, d - w * 0.7, d + w * 0.7, 0.72, 0.72 + y, m, { ghost: true });
    const pl = rec(places, { id: "place:" + places.length, x0: x0 + T, x1: x0 + CS - T, z0: z0 + T, z1: z0 + CS - T, din: pt(3.5, 0.9), dout: pt(3.5, -1.3), top: h, home: true, sb: pt(0.75, 6.25), su: pt(6.35, 6.2), F2 });
    const look = (a, d, ta, td) => { const p = pt(a, d), q = pt(ta, td); return Math.atan2(q[0] - p[0], q[1] - p[1]); }, guests = [["gent", 2.95, 2.5], ["widow", 4.05, 2.5], ["drunk", 2.95, 4.4], ["sailor", 4.05, 4.4]];
    guests.forEach(([kind, a, d], k) => { if (hash(i + k, j * 3) < 0.28) return; const p = pt(a, d); B(a - 0.2, a + 0.2, d - 0.2, d + 0.2, 0, 0.44, 5, { ghost: true }); rec(sitters, { x: p[0], z: p[1], a: look(a, d, a, 3.45), kind, sit: true, place: pl, dine: true }); });
    B(6.1, 6.8, 1.3, 3.1, 0, 1.9, 19); { const f = pt(6.08, 1.75), g = pt(6.08, 2.65); quad([[f[0], 0.08, f[1]], [g[0], 0.08, g[1]], [g[0], 1.2, g[1]], [f[0], 1.2, f[1]]], face([-ax, 0, -az], 25, [Math.min(f[0], g[0]) - 0.45 * Math.abs(nx), Math.min(f[1], g[1]) - 0.45 * Math.abs(nz)], Math.abs(nx), Math.abs(nz), 0.08, 1.8, 1.1, 0)); }
    const L = (a, d, y, c, p, o) => { const q = pt(a, d); lampsAll.push(Object.assign({ x: q[0], y, z: q[1], c, p, k: lampsAll.length, dim: true, room: pl }, o)); }; L(5.7, 2.2, 0.8, [1, 0.5, 0.18], 0.85, { fire: true }); L(3.4, 3.4, 1.35, [1, 0.66, 0.3], 0.5); L(3.3, 1, 4.9, [0.4, 0.52, 0.9], 0.45); L(5.9, 5.2, 3.6, [1, 0.6, 0.25], 0.3);
    // upstairs: beds and the people in them
    for (const [a, d, k] of [[0.35, 3, 0], [5.4, 1.2, 1]]) { B(a, a + 1.15, d, d + 2, F2, F2 + 0.42, 5, { seed: 0.4 }); B(a + 0.06, a + 1.09, d + 0.5, d + 1.97, F2 + 0.42, F2 + 0.5, 9, { seed: k ? 0.2 : 0.8, ghost: true }); const p = pt(a + 0.57, d + 0.35); rec(sleepers, { x: p[0], z: p[1], y: F2 + 0.5, a: look(a, d, a, d + 1), place: pl, seed: hash(i + k, j) }); }
    B(2.6, 3.6, 5.1, 5.6, F2, F2 + 1.9, 10, { seed: 0.4 }); { const p = pt(3.6, 1.5); rec(milkSpots, [p[0], F2, p[1]]); }
  }
  const milkSpots = [];

  const MEALS = 5;
  // The city, built in slices so it can be rebuilt in the background after being dropped. The first time, at load, in one go
  function* buildLondon() {
    const X = (i, u = 3.5) => i * CS + u;
    for (let j = 0; j < MAPN; j++) { if (j) yield; for (let i = 0; i < MAPN; i++) {
      const c = at(i, j), x0 = X(i, 0), z0 = X(j, 0), x1 = x0 + CS, z1 = z0 + CS, fl = (y, mat) => quad([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], face([0, 1, 0], mat, [mat === 22 ? x0 : 0, mat === 22 ? z0 : 0], mat === 22 ? 0 : 1, mat === 22 ? 1 : 0, 0, CS, CS, 0.5));
      if (under(i, j)) { layer = 1; tunnel(i, j); layer = 0; }
      if (c === "#" || ROOFS[c]) { const q = i + "," + j; if (q in HOMES) home(i, j, HOMES[q]); else if (q in ALLEYS) alley(i, j, ALLEYS[q]); else building(i, j); continue; }
      if (c === "T" || c === "C") { if (c === "T") solid(x0, x1, -1.7, 0, z0, z1); continue; }
      if (c === "o") { shaftTop(i, j); continue; }
      if (c === "w") { fl(-1.5, 12); continue; }
      fl(0, c === "g" ? 23 : c === "=" ? 11 : c === "p" ? 22 : 1); solid(x0, x1, under(i, j) ? SC : c === "p" ? -0.3 : -3, 0, z0, z1);
      for (const [nx, nz, ax, az] of SIDES) if (at(i + nx, j + nz) === "w" || (c === "=" && at(i + nx, j + nz) === "p")) { const bx = x0 + (nx > 0 ? CS : 0), bz = z0 + (nz > 0 ? CS : 0); if (c === "p") { plainWall(bx, bz, bx + ax * CS, bz + az * CS, -0.28, 0, [nx, 0, nz], 26, 0.3); for (const u of [0.4, 3.5, 6.6]) box(bx + ax * u - nx * 0.15 - 0.12, bx + ax * u - nx * 0.15 + 0.12, -2, 0.5, bz + az * u - nz * 0.15 - 0.12, bz + az * u - nz * 0.15 + 0.12, 5, { ghost: true }); } else plainWall(bx, bz, bx + ax * CS, bz + az * CS, -1.8, 0, [nx, 0, nz], 19, 0.3); }
      // clutter along the walls: cover for a careful cat
      if (".,=".includes(c)) for (const [k, [nx, nz, ax, az]] of SIDES.entries()) {
        if (!built(i + nx, j + nz) || at(i + nx, j + nz) === "T" || at(i + nx, j + nz) === "C") continue; const r = hash(i * 5 + k, j * 7 + 3); if (r > 0.42 || clear.has(i + "," + j + "," + k)) continue;
        const u = 0.9 + hash(i + k, j) * 5, o = 0.2, px = x0 + (nx > 0 ? CS : 0) + ax * u - nx * 0.45, pz = z0 + (nz > 0 ? CS : 0) + az * u - nz * 0.45, kind = r * 24 % 4 | 0;
        if (kind === 0) { barrel(px, pz, 0.38, 0.85); barrel(px + ax * 0.9, pz + az * 0.9, 0.36, 0.8); } else if (kind === 1) { box(px - 0.5, px + 0.5, 0, 0.9, pz - 0.5, pz + 0.5, 10); if (r > 0.2) { box(px + ax * 1.1 - 0.45, px + ax * 1.1 + 0.45, 0, 0.75, pz + az * 1.1 - 0.45, pz + az * 1.1 + 0.45, 10); } } else if (kind === 2) { const w = ax ? 1.1 : 0.45, d = ax ? 0.45 : 1.1; box(px - w, px + w, 0, 0.62, pz - d, pz + d, 10); barrel(px + ax * 1.6, pz + az * 1.6, 0.36, 0.8); } else { box(px - 0.35, px + 0.35, 0, 1.5, pz - 0.35, pz + 0.35, 5, { seed: 0.4 }); }
      }
    } }
    yield;
    // outer walls of the world
    solid(-2, 14, -3, 30, 0, 42); solid(-2, 14, -3, 30, 56, 170); solid(22 * CS, 170, -3, 30, 0, 133); solid(-7, 175, -8, 30, 161.5, 172); solid(-7, 1, -8, 30, 130, 170); solid(167, 175, -8, 30, 130, 170);

    // ----- the ways up
    for (const a of CLIMBS) if (ROOFS[at(a[0], a[1])] && !built(a[0] + SIDES[a[2]][0], a[1] + SIDES[a[2]][1])) climb(...a); else console.warn("bad climb", a);

    yield;
    // ----- church and graveyard
    quad([[21, 13, 42], [21, 13, 56], [21, 20, 49]], face([1, 0, 0], 15, [21, 49], 0, 1, 0, 14, 13, 0));
    for (const [z, s] of [[42, -1], [56, 1]]) { plainWall(7, z, 21, z, 0, 13, [0, 0, s], 19, 0.3); quad([[7, 13, z], [21, 13, z], [21, 20, 49], [7, 20, 49]], face(norm([0, 1, s]), 4, [7, 42], 1, 0, 13, 14, 7, 0.3)); for (const x of [8, 12, 16, 20]) box(x - 0.5, x + 0.5, 0, 9, z + s * 0.6 - 0.6, z + s * 0.6 + 0.6, 19); }
    box(17.5, 21, 13, 24, 47, 51, 19, { ghost: true }); for (const [n, a, b] of [[[0, 0, -1], [17.5, 47], [21, 47]], [[0, 0, 1], [17.5, 51], [21, 51]], [[1, 0, 0], [21, 47], [21, 51]], [[-1, 0, 0], [17.5, 47], [17.5, 51]]]) quad([[a[0], 24, a[1]], [b[0], 24, b[1]], [19.2, 33, 49]], face(norm([n[0], 0.3, n[2]]), 4, [0, 0], 1, 0, 0, 1, 1, 0.3));
    for (const [k, w] of [[0, 2.4], [1, 1.7], [2, 1]]) box(21, 21 + w, 0, 0.16 + k * 0.16, 49 - 2.2 + k * 0.3, 49 + 2.2 - k * 0.3, 19);
    for (let j = 4; j < 10; j++) for (let i = 1; i < 3; i++) if (at(i, j) === "g") for (let k = 0; k < 5; k++) { const x = X(i, 0.9 + (k % 3) * 2.1 + hash(k, i) * 0.6), z = X(j, 1.2 + (k > 2 ? 3.2 : 0) + hash(i, k + j) * 1.2), hh = 0.55 + hash(j, k) * 0.7; box(x - 0.1, x + 0.1, 0, hh, z - 0.34, z + 0.34, 19, { seed: 0.3 }); if (hash(k, j + i) > 0.7) box(x - 0.09, x + 0.09, hh, hh + 0.5, z - 0.09, z + 0.09, 19, { ghost: true }); }
    for (const j of [4, 8]) for (let k = 0; k <= 18; k++) { const z = j * CS + k * 0.78; if (Math.abs(z - (j + 1) * CS) > 1.1) box(20.96, 21.02, 0, 1.5 + (k & 1) * 0.15, z - 0.03, z + 0.03, 6, { ghost: true }); }
    for (const j of [4, 8]) { box(20.95, 21.05, 1.2, 1.26, j * CS, j * CS + 5.9, 6, { ghost: true }); box(20.95, 21.05, 1.2, 1.26, j * CS + 8.1, j * CS + 14, 6, { ghost: true }); solid(20.9, 21.1, 0, 1.5, j * CS, j * CS + 5.9); solid(20.9, 21.1, 0, 1.5, j * CS + 8.1, j * CS + 14); }

    yield;
    // ----- the market square: stalls, a dry fountain, the gibbet
    for (const [x, z] of [[65, 37], [81, 36.5], [64.6, 52], [81.5, 51]]) { box(x - 1.5, x + 1.5, 0, 0.85, z - 0.6, z + 0.6, 10); for (const s of [-1.4, 1.4]) box(x + s - 0.05, x + s + 0.05, 0, 2.3, z + 0.5, z + 0.6, 5, { ghost: true }); box(x - 1.7, x + 1.7, 2.3, 2.42, z - 0.9, z + 0.9, 13); }
    for (let k = 0; k < 8; k++) { const a = k * 0.7854, b = a + 0.7854, r = 1.7, c = [73.5, 45.5], A = [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r], B = [c[0] + Math.cos(b) * r, c[1] + Math.sin(b) * r], m = (a + b) / 2; quad([[A[0], 0, A[1]], [B[0], 0, B[1]], [B[0], 0.6, B[1]], [A[0], 0.6, A[1]]], face([Math.cos(m), 0, Math.sin(m)], 19, A, 1, 0, 0, 1.3, 0.6, 0.3)); }
    quad(Array.from({ length: 8 }, (_, k) => [73.5 + Math.cos(k * 0.7854) * 1.7, 0.6, 45.5 + Math.sin(k * 0.7854) * 1.7]), face([0, 1, 0], 11, [0, 0], 1, 0, 0, 1, 1, 0)); solid(72.1, 74.9, 0, 0.6, 44.1, 46.9); box(73.1, 73.9, 0.6, 1.9, 45.1, 45.9, 19); box(72.9, 74.1, 1.9, 2.05, 44.9, 46.1, 19);
    box(GIB[0] - 1.2, GIB[0] - 1.06, 0, 4.1, GIB[1] - 0.07, GIB[1] + 0.07, 5, { seed: 0.4 }); box(GIB[0] - 1.2, GIB[0] + 0.15, 4, 4.12, GIB[1] - 0.06, GIB[1] + 0.06, 5, { ghost: true });

    // ----- the tanner's yard: one way in for men, one rope for cats
    for (const [x, z] of [[107, 72], [117, 80], [108, 82]]) { barrel(x, z, 0.7, 0.9); } box(112.5, 115, 0, 0.9, 71, 72.4, 10); box(110, 111.2, 0, 1.4, 76, 77.6, 10); lamp(116.5, 71.6);
    rope([105, 5.82, 73.5], [119, 5.82, 73.5], 0.55, 1);
    // ----- dangling ropes over the streets
    rope([56, 5.82, 45.5], [63, 5.82, 64.5], 0.8); rope([77, 4.22, 87.5], [84, 4.22, 87.5], 0.4);
    // ----- cistern: pillars over black water, and something on the island
    layer = 1; const pil = (x, z, r, y) => box(x - r, x + r, -9.6, y, z - r, z + r, 19, { seed: 0.4 });
    pil(120.6, 62, 0.75, -6); pil(123.4, 63.6, 0.7, -5.7); pil(126, 66.4, 1.5, -5.5); pil(130, 70.4, 0.7, -5.8); pil(122, 73.5, 0.7, -5.4); layer = 0; lampsAll.push({ x: 126, y: -3, z: 66.4, c: [0.2, 0.75, 0.62], p: 0.95, k: lampsAll.length, moss: true });
    yield;
    // ----- taverns, ships, the Thames
    tavern(7, 15, "THE DROWNED RAT"); tavern(19, 15, "THE HANGED MAN"); ship(36.5, 145, 26, 1.5); ship(127.5, 145, 26, 1.6);
    for (const [x, z] of [[16, 122], [33, 120.5], [75, 124], [97, 121], [105, 129.5], [143, 122], [50, 130]]) { box(x - 0.6, x + 0.6, 0, 1.1, z - 0.6, z + 0.6, 10); box(x + 0.75, x + 1.75, 0, 0.8, z - 0.5, z + 0.5, 10); barrel(x - 1.1, z + 0.2, 0.4, 0.85); }
    for (const x of [24, 45, 70, 95, 120, 140]) { barrel(x, 132.2, 0.16, 0.5); }
    for (const [x, z] of [[111, 125], [28, 128]]) { barrel(x, z, 0.36, 0.75); lampsAll.push({ x, y: 1.05, z, c: [1, 0.45, 0.14], p: 0.9, k: lampsAll.length, fire: true }); }

    yield;
    // ----- lamps: few, with real darkness between them
    for (const [i, j, u, v] of [[4, 2, 1, 0.8], [8, 2, 1, 6.2], [13, 3, 0.8, 3], [18, 2, 3, 0.8], [6, 4, 6.2, 5], [3, 7, 6, 0.8], [8, 5, 0.9, 3], [12, 8, 6.2, 1], [9, 6, 0.6, 6.4], [11, 6, 6.4, 0.6], [17, 5, 1, 1], [21, 5, 6, 3], [5, 10, 1, 1], [3, 12, 6, 5], [8, 12, 1, 1], [13, 11, 1, 5], [18, 9, 6, 5], [20, 12, 6, 1], [6, 15, 1, 5], [10, 13, 4, 6], [15, 14, 1, 1], [18, 15, 1, 1], [2, 17, 5, 2], [9, 17, 1, 2], [15, 17, 3, 1], [21, 18, 2, 2], [4, 20, 1, 6], [17, 20, 6, 1]]) if (!built(i, j)) lamp(X(i, u), X(j, v)); else console.warn("lamp in wall", i, j);

    // ----- soul lamps
    check("THE CAT'S CORNER", X(2), 0, X(2, 4.6), Math.PI / 2, X(2, 1.2), X(2, 5.6)); check("MARKET SQUARE", X(8), 0, X(8, 1.5), 0, X(8, 1), X(8, 1)); check("ST. MEW'S", X(3), 0, X(8, 2), Math.PI, X(3, 1), X(8, 3)); check("BLACKWATER JUNCTION", X(13), SF, X(8, 2), 0, X(13, 5.6), X(8, 1.2));
    check("THE DROWNED RAT", X(9, 2), 0, X(17, 2), 0, X(9, 4.5), X(16, 6.3)); check("TANNER'S ROOF", X(14), 5.8, X(10, 5.6), 0.6, X(14, 1), X(10, 6)); check("EAST DOCK", X(16, 4), 0, X(18, 3), Math.PI / 2, X(16, 2), X(18, 5)); check("NEEDLE LANE", X(20), 0, X(4, 5), 0, X(20, 1), X(4, 6));

    yield;
    // ----- the five meals
    addFish(X(7), topAtWorld(X(7), X(9)), X(9), { where: "HIGH ON A ROOF, WEST OF THE SQUARE", name: "THE MARKET HERRING", memory: "HE REMEMBERS A WARM WINDOW, AND A HAND THAT SMELLED OF HERRING." });
    addFish(126, -5.5, 66.4, { where: "ON AN ISLAND UNDER THE STREETS", name: "THE BLACKWATER EEL", memory: "HE REMEMBERS RAIN, A SACK, AND THE RIVER CLOSING OVER." });
    addFish(X(17, 4.2), 5.8, X(10, 4.5), { where: "ACROSS THE WET ROPE, OVER THE YARD", name: "THE TANNER'S KIPPER", memory: "HE REMEMBERS NINE SMALL VOICES CALLING FROM THE DARK." });
    addFish(149, 3.6, 145, { where: "AT THE BOW OF THE SECOND SHIP", name: "THE CAPTAIN'S COD", memory: "HE REMEMBERS WHO CARRIED THE SACK. HE CARRIED A LAMP." });
    box(X(7, 4.45), X(7, 5.55), 1, 1.07, X(15, 2.72), X(15, 3.28), 5, { ghost: true, seed: 0.4 }); addFish(X(7, 5), 1.07, X(15, 3), { where: "ON THE COUNTER OF THE DROWNED RAT", name: "THE KEEPER'S TROUT", memory: "HE REMEMBERS HIS NAME. SOMEBODY LOVED IT ONCE." });
    for (const [x, z, y] of [[X(5), X(3), 0], [X(15), X(5), 0], [X(9), X(13, 1), 0], [X(12), X(17), 0], [X(13), X(6), SF], [X(6), X(10), SF], [X(17), X(7), SF], [45, 143, 2], [X(21), X(10), 0], [X(1), X(4), 0]]) rec(rats, { hx: x, hz: z, x, z, y, tx: x, tz: z, t: 0, hid: 0, v: 0, ang: 0, id: "rat:london-" + (rats.length + 1) });
    for (const [x, z, ph] of [[X(11), X(9, 5), 0], [X(14), X(10, 3), 1.6], [X(18), X(12, 2), 0.8]]) { rec(grates, { x, z, y: SF, ph, up: 0 }); layer = 1; quad([[x - 0.5, SF + 0.012, z - 0.5], [x + 0.5, SF + 0.012, z - 0.5], [x + 0.5, SF + 0.012, z + 0.5], [x - 0.5, SF + 0.012, z + 0.5]], face([0, 1, 0], 16, [x - 0.5, z - 0.5], 1, 0, 0, 1, 1, 0)); layer = 0; }
    const hint = (x, z, r, t, y = 0) => rec(hints, { x, z, r, y, t, id: "hint:london-" + (hints.length + 1) });
    for (const [x, y, z] of milkSpots) addFish(x, y, z, { milk: true, name: "A SAUCER OF MILK", memory: "WARM. SOMEBODY LEFT IT OUT ON PURPOSE." }); addFish(11, 0, 31.6, { milk: true, name: "THE GRAVEDIGGER'S SAUCER", memory: "HE FILLS IT EVERY NIGHT. HE NEVER SAYS WHO FOR." });
    hint(X(3), X(2), 3, "HE IS HUNGRY. PRESS F TO SNIFF THE AIR."); hint(X(4), X(3), 3.2, "SPACE, AND SPACE AGAIN IN THE AIR, TO CLIMB HIGHER."); hint(X(7), X(3), 3.4, "HOLD SPACE TO CROUCH. LET GO TO LEAP FAR. TAP FORWARD TWICE AND HOLD TO SPRINT.");
    hint(X(8), X(4), 4, "LAMPLIGHT. A CATCHER. HE IS FASTER THAN YOU. GO ROUND, OR GO OVER."); hint(X(3), X(6), 3.5, "FIVE STEPS. FIVE EMPTY PLACES. THE DOOR WILL NOT MOVE."); hint(X(14), X(10), 3, "A WET ROPE. A CATCHER BELOW. DO NOT HURRY.", 5.8);
    hint(X(13), X(6), 4, "THE CITY DRIPS. IT SOUNDS LIKE COUNTING.", SF); hint(X(20), X(16, 1), 4, "ONLY BONES ON THIS COUNTER. THE OTHER INN, WEST ALONG THE QUAY, STILL SMELLS OF TROUT."); hint(X(10), X(17), 4, "MUSIC BEHIND A DOOR. DRUNK MEN HAVE SHORT TEMPERS. DO NOT LINGER."); hint(X(16), X(19), 3.5, "A DIVER WITH A LAMP FOR A FACE WALKS THE SECOND SHIP."); hint(X(6), X(11, 1), 2.5, "THE STREET HAS FALLEN IN. COLD AIR BREATHES OUT.");
    hint(X(1), X(4), 4, "SOMEBODY IS STILL DIGGING. HE HAS A KIND FACE."); hint(X(21), X(8), 4, "NO LAMPS HERE. THE CRACKS BETWEEN THE HOUSES ARE TOO NARROW FOR MEN.");
    if (REG[LON].once) { yield; buildChurchDoor(); }             // at load the door is put up later, in its own place (p25); the order of things stays the same
  }
  stepBuild(LON, true);                                            // the city, at once, before anything else needs it
  function topAtWorld(x, z) { let g = 0; for (const s of solidsAt(x, z)) if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) g = Math.max(g, topAt(s, x, z)); return g; }
  function ropePoint(r, s) {
    const sway = Math.sin(time * 1.3) * 0.06 * Math.sin(Math.PI * s);
    let dip = 4 * r.sag * s * (1 - s);
    if (P.rope && P.rope.r === r) dip += 0.16 * Math.max(0, 1 - Math.abs(s - P.rope.s) * 5) * Math.sin(Math.PI * clamp(P.rope.s, 0, 1));
    return [mixn(r.a[0], r.b[0], s) + sway, mixn(r.a[1], r.b[1], s) - dip, mixn(r.a[2], r.b[2], s)];
  }


  // washing lines across narrow streets
  const LINES = []; for (let j = 2; j < 17; j++) for (let i = 2; i < 22; i++) if (at(i, j) === "." && hash(i * 3, j * 5) > 0.62) { if (built(i - 1, j) && built(i + 1, j)) LINES.push([i, j, 1]); else if (built(i, j - 1) && built(i, j + 1)) LINES.push([i, j, 0]); }
  // ---------- Street rendering ----------
  let lamps = [], halosL = [], flash = 0; const VIS = 50, HOLES = []; for (let j = 0; j < MAPN; j++) for (let i = 0; i < MAPN; i++) if (at(i, j) === "o") HOLES.push([i * CS + 3.5, j * CS + 3.5]);
  const flick = (l) => 0.86 + 0.1 * Math.sin(time * 11 + l.k * 5) * Math.sin(time * 4.3 + l.k) + (hash(l.k, Math.floor(time * 9)) > 0.95 ? -0.3 : 0);
  // ---- Sector grid. City: 7 m squares. Catacombs: the 3.5 m squares of their own map
  function makeGrid(n) {
    const [size, N, ox, oz] = REGIONS[n].grid, slack = size * 0.8, g = { size, n: N, ox, oz, slack, big: [], cells: Array.from({ length: N * N }, () => []) };
    for (const s of WORLDS[n].statics) { const i = Math.floor((s.c[0] - ox) / size) + 2, j = Math.floor((s.c[2] - oz) / size) + 2; if (s.rad > size * 1.3 || i < 0 || j < 0 || i >= N || j >= N) g.big.push(s); else g.cells[j * N + i].push(s); } return (WORLDS[n].grid = g);
  }
  // ---- Below ground, rays walk the letter map the way Wolfenstein's did: a square no ray reaches cannot be seen, and is not drawn
  const PVS = new Uint8Array(52 * 52), seeable = (i, j) => ca(i, j) || (i === 2 && j > 13 && j < 27) || (i > 0 && i < 8 && j > 25 && j < 48) || (j === 40 && i > 7 && i < 11);
  function seeCells() {
    const ci = Math.floor(cam.x / KS), cj = Math.floor(cam.z / KS); if (!seeable(ci, cj)) return null; PVS.fill(0); const N = KN + 4, mark = (i, j) => { const o = (j + 2) * N + i + 2; PVS[o - N - 1] = PVS[o - N] = PVS[o - N + 1] = PVS[o - 1] = PVS[o] = PVS[o + 1] = PVS[o + N - 1] = PVS[o + N] = PVS[o + N + 1] = 1; }, base = Math.atan2(cam.f[0], cam.f[2]), wide = Math.atan(CX / cam.foc) * 1.25 + 0.1; mark(ci, cj);
    for (let k = 0; k <= 110; k++) { const a = base + (k / 55 - 1) * wide, dx = Math.sin(a), dz = Math.cos(a), sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, tx = Math.abs(KS / (dx || 1e-9)), tz = Math.abs(KS / (dz || 1e-9)); let i = ci, j = cj, nx = ((dx > 0 ? ci + 1 : ci) * KS - cam.x) / (dx || 1e-9), nz = ((dz > 0 ? cj + 1 : cj) * KS - cam.z) / (dz || 1e-9); for (let n = 0; n < 40; n++) { let t; if (nx < nz) { t = nx; nx += tx; i += sx; } else { t = nz; nz += tz; j += sz; } if (t > VIS || !seeable(i, j)) break; mark(i, j); } }
    return PVS;
  }
  // Through the gate east of the round court (only with the test region): the region on the other side, if it is there
  const gateView = () => (!TEST_REGION ? -1 : LV === CAT && cam.x > 135 && Math.abs(cam.z - 117.25) < 22 && WORLDS[TST].built ? TST : LV === TST && cam.x < 186 && WORLDS[CAT].built ? CAT : -1);
  // The lights that matter this frame, the seven nearest of them for the shader
  function pickLamps(cx, cz) {
    const up = LV === CAT && cam.y > -5.5, deep = REGIONS[LV].deep && !up, below = WORLDS[1].lampsAll, peek = LV === 0 && doorOpen() && cam.x < 62 && cam.x > 15 && Math.abs(cam.z - 49) < 40, nb = gateView(), all = LV === 0 ? (peek ? lampsAll.concat(below.filter((l) => l.y > -7)) : lampsAll) : up ? lampsAll.concat(WORLDS[0].lampsAll) : nb >= 0 ? lampsAll.concat(WORLDS[nb].lampsAll) : lampsAll; for (const l of below) l.low = true;
    const uy = cam.y < -2.2 && LV === 0, ax = cx + cam.f[0] * 3, az = cz + cam.f[2] * 3, dd = (l) => (l.x - ax) ** 2 + (l.z - az) ** 2 + (deep ? (l.y - P.y - 1) ** 2 : 0);
    const pn = P.place; halosL = all.filter((l) => (l.room === undefined || l.room === pn || (pn === -1 && (l.x - cx) ** 2 + (l.z - cz) ** 2 < 220 && l.y < 2)) && (l.x - cam.x) ** 2 + (l.z - cam.z) ** 2 < 2300 && (l.low || (l.y < -2) === (uy && LV === 0))).map((l) => Object.assign({}, l, { f: (l.fire ? 0.85 + 0.2 * Math.sin(time * 13 + l.k) * Math.sin(time * 7.1) : l.moss ? 0.9 + 0.1 * Math.sin(time * 0.8 + l.k) : flick(l)) * l.p }));
    for (const c of checks) if (c.lit && (c.x - cx) ** 2 + (c.z - cz) ** 2 < 900 && (deep ? c.y < -12 : c.y > -12 && (c.y < -2) === uy)) halosL.push({ x: c.lx, y: c.ly + 0.7, z: c.lz, c: [0.2, 0.55, 1.1], f: 0.4 + 0.06 * Math.sin(time * 9), soul: true });
    for (const k of catchers) if ((k.x - cx) ** 2 + (k.z - cz) ** 2 < 1500 && !deep && (k.y < -2) === uy) halosL.push({ x: k.lx, y: k.ly, z: k.lz, c: k.mode === "chase" ? [1, 0.3, 0.16] : k.form.c, f: (0.9 + 0.1 * Math.sin(time * 13)) * k.form.p, green: true });
    if (deep && RID.glow > 0.02) halosL.push({ x: RID.x, y: CF + COURT.top + 0.75, z: RID.z, c: [1, 0.42, 0.1], f: 1.9 * RID.glow * (0.85 + 0.15 * Math.sin(time * 2.1) + 0.05 * Math.sin(time * 7.3)), soul: true, dim: true });
    for (const g of ghosts) if (!deep && (g.x - cx) ** 2 + (g.z - cz) ** 2 < 600) halosL.push({ x: g.x, y: g.y + 0.5, z: g.z, c: [0.16, 0.5, 0.7], f: 0.35, soul: true });
    if (LV === CAT && deep) { roomLamps(cx, cz, halosL); spiritLamps(halosL); }
    if (deep && cam.y < CF - 2) for (const m of wood) if (m.lantern && Math.abs(m.z - cz) < 40) halosL.push({ x: m.x + (m.t.w - 0.21), y: m.y + m.t.h + 0.66, z: m.z - m.t.l + 0.15, c: [1, 0.62, 0.26], f: 0.95 + 0.1 * Math.sin(time * 8 + m.ph), k: m.ph });
    lamps = halosL.slice().sort((a, b) => dd(a) - dd(b)).slice(0, 7);
  }
  function buildStreet(cx, cz) {
    faces.length = 1; zb.fill(0); ids.fill(0); polyLive = 0;
    const tx = CX / cam.foc, f = cam.f, r = cam.r, up = LV === CAT && cam.y > -5.5, deep = REGIONS[LV].deep && !up, opened = doorOpen(); setDoor(); const nearHole = LV === 0 && HOLES.some((h) => (h[0] - cam.x) ** 2 + (h[1] - cam.z) ** 2 < 190), W1 = WORLDS[1], peek = LV === 0 && opened && cam.x > 20.4 && cam.x < 62 && Math.abs(cam.z - 49) < (cam.x - 18) * 2.2; let L0 = true, L1 = true;
    pickLamps(cx, cz); const nL = lamps.length;
    // sectors: walk only the squares of the map in front of the camera, nearest rules first, then the polygons inside them
    const draw = (list) => { for (let q = 0; q < list.length; q++) {
      const s = list[q]; if (s.layer === 1 ? !L1 : !L0) continue; if (s.f.door && opened) continue; const c = s.c, rad = s.rad, x = c[0] - cam.x, z = c[2] - cam.z; if (x * x + z * z > (VIS + rad) * (VIS + rad)) continue;
      const y = c[1] - cam.y, d = x * f[0] + y * f[1] + z * f[2]; if (d < -rad || d > VIS + rad) continue; const sx = Math.abs(x * r[0] + y * r[1] + z * r[2]); if (sx > Math.max(0, d) * tx + rad * 1.5) continue;
      const n = s.f.n, p = s.p[0]; if (n[0] * (cam.x - p[0]) + n[1] * (cam.y - p[1]) + n[2] * (cam.z - p[2]) <= 0) continue;
      let m = 0; for (let k = 0; k < nL; k++) { const l = lamps[k], a = l.x - c[0], b = l.y - c[1], e = l.z - c[2], R2 = rad + 7.75; if (a * a + b * b + e * e < R2 * R2) m |= 1 << k; } polyMask = m;         // which lamps can reach this wall at all
      poly(s.p, s.f);
    } };
    const world = (wn, door) => {                                  // door: seen from the stair, so only the squares that can be framed by the arch
      polyWorld = REGIONS[wn].style; const G2 = WORLDS[wn].grid || makeGrid(wn), pvs = wn === CAT ? seeCells() : null, ox = G2.ox, oz = G2.oz; L0 = wn !== LON || LV !== LON || cam.y > -2.4 || nearHole; L1 = wn !== LON || (LV === LON && (cam.y < -2.4 || nearHole));
      let t0 = -9, t1 = 9; if (door) { const d = Math.max(0.4, 20.6 - cam.x); t0 = (47.6 - cam.z) / d; t1 = (50.4 - cam.z) / d; if (f[0] < -0.75) return; }
      draw(G2.big); const S = G2.size, N = G2.n, half = S * 0.75, reach = VIS + half + G2.slack, g0 = Math.max(0, Math.floor((cam.x - ox - reach) / S) + 2), g1 = Math.min(N - 1, Math.floor((cam.x - ox + reach) / S) + 2), h0 = Math.max(0, Math.floor((cam.z - oz - reach) / S) + 2), h1 = Math.min(N - 1, Math.floor((cam.z - oz + reach) / S) + 2), pad = half + G2.slack, cf = Math.hypot(f[0], f[2]) || 1, fx = f[0] / cf, fz = f[2] / cf, wide = tx * 1.35 + 0.1;
      for (let j = h0; j <= h1; j++) for (let i = g0; i <= g1; i++) { const list = G2.cells[j * N + i]; if (!list.length || (pvs && !pvs[j * N + i])) continue; const x = (i - 1.5) * S + ox - cam.x, z = (j - 1.5) * S + oz - cam.z, d = x * fx + z * fz; if (d < -pad || Math.abs(x * r[0] + z * r[2]) > Math.max(0, d) * wide + pad * 1.5) continue; if (door && (x < -pad || z < x * t0 - pad * 1.6 || z > x * t1 + pad * 1.6)) continue; draw(list); }
    };
    if (LV === 0) { world(0); if (peek) { polyWorld = 1; L0 = L1 = true; draw(W1.top); } } else if (LV === CAT) { world(1); if (up && WORLDS[0].built) world(0, cam.x < 20.4); } else world(LV);
    { const nb = gateView(); if (nb >= 0) world(nb); }             // a neighbouring region, seen through the place where the two join
    if (LV === 1) { polyWorld = 1; polyLive = 2; drawWood(); drawLids(); } polyWorld = 0; polyMask = -1; polyLive = 2; if (deep) return;      // ropes, washing, sails, the gibbet: all of it swings
    // ropes to walk on
    for (const q of ropes) { if (cam.y < -2 || (q.a[0] - cam.x) ** 2 + (q.a[2] - cam.z) ** 2 > 1600) continue; const A = face([0, 1, 0], 14, [0, 0], 1, 0, 0, 1, 1, q.slick), n = 16; let a = ropePoint(q, 0); for (let i = 1; i <= n; i++) { const b = ropePoint(q, i / n), w = 0.035, dx = (b[2] - a[2]) / (q.len / n) * w, dz = -(b[0] - a[0]) / (q.len / n) * w; poly([[a[0] - dx, a[1], a[2] - dz], [a[0] + dx, a[1], a[2] + dz], [b[0] + dx, b[1], b[2] + dz], [b[0] - dx, b[1], b[2] - dz]], A); poly([[a[0], a[1] - 0.06, a[2]], [b[0], b[1] - 0.06, b[2]], b, a], A); a = b; } }
    // washing lines high overhead
    if (cam.y > -2) for (const [i, j, al] of LINES) {
      const cx = i * CS + 3.5, cz = j * CS + 3.5; if ((cx - cam.x) ** 2 + (cz - cam.z) ** 2 > 1100) continue;
      const n = 8, L = [], g = windAt(); for (let k = 0; k <= n; k++) { const u = k / n, o = mixn(-3.5, 3.5, u), w = Math.sin(time * 1.6 + u * 3 + i) * 0.1 * Math.sin(Math.PI * u); L.push([cx + (al ? o : w), 3.7 + hash(i, j) * 0.4 - Math.sin(Math.PI * u) * 0.5, cz + (al ? w : o)]); }
      for (let k = 0; k < n; k++) { const a = L[k], b = L[k + 1]; poly([a, b, [b[0], b[1] + 0.04, b[2]], [a[0], a[1] + 0.04, a[2]]], face([0, 0, -1], 5, [0, 0], 1, 0, 0, 1, 1, 0)); if (k > 1 && k < 7 && hash(k + i, j) > 0.45) { const s1 = Math.sin(time * 3.1 + k) * 0.3 * (0.4 + g) + 0.25 * g, h = 0.55 + hash(k, i) * 0.5, dx = al ? 0 : s1, dz = al ? s1 : 0; poly([a, b, [b[0] + dx, b[1] - h, b[2] + dz], [a[0] + dx * 1.2, a[1] - h * 0.8, a[2] + dz * 1.2]], face(al ? [0, 0, -1] : [-1, 0, 0], 9, [0, 0], 1, 0, 0, 1, 1, hash(k, i + j))); } }
    }
    for (const q of yardsail) if ((q.x - cam.x) ** 2 + (q.z - cam.z) ** 2 < 2200 && cam.y > -2) { const n = 5; for (let k = 0; k < n; k++) { const u0 = k / n, u1 = (k + 1) / n, b = (u) => Math.sin(u * Math.PI) * (0.5 + windAt() * 0.5) + Math.sin(time * 2 + u * 5) * 0.08, tear = hash(k, q.x) * 1.3; poly([[q.x, q.y, q.z - q.w + u0 * q.w * 2], [q.x, q.y, q.z - q.w + u1 * q.w * 2], [q.x - b(u1), q.y - 3 + tear, q.z - q.w + u1 * q.w * 2], [q.x - b(u0), q.y - 3 + hash(k + 4, q.x), q.z - q.w + u0 * q.w * 2]], face([-1, 0, 0], 9, [0, 0], 1, 0, 0, 1, 1, 0.8)); } }
    // hanging cage of the gibbet, creaking in the wind
    if ((GIB[1] - cam.z) ** 2 + (GIB[0] - cam.x) ** 2 < 1600 && cam.y > -2) {
      const sw = Math.sin(time * 1.1) * 0.22, X = (y) => GIB[0] + (4 - y) * sw * 0.5, F = face([0, 0, -1], 6, [0, 0], 1, 0, 0, 1, 1, 0), F2 = face([1, 0, 0], 6, [0, 0], 1, 0, 0, 1, 1, 0);
      const bar = (x, y0, y1, z) => { poly([[X(y0) + x - 0.02, y0, z], [X(y0) + x + 0.02, y0, z], [X(y1) + x + 0.02, y1, z], [X(y1) + x - 0.02, y1, z]], F); poly([[X(y0) + x, y0, z - 0.02], [X(y0) + x, y0, z + 0.02], [X(y1) + x, y1, z + 0.02], [X(y1) + x, y1, z - 0.02]], F2); };
      bar(0, 3.4, 4, GIB[1]); for (const dx of [-0.28, 0, 0.28]) for (const dz of [-0.28, 0, 0.28]) if (dx || dz) bar(dx, 2, 3.4, GIB[1] + dz);
      for (const y of [2, 2.7, 3.4]) { const c = X(y), h = 0.3; poly([[c - h, y, GIB[1] - h], [c + h, y, GIB[1] - h], [c + h, y + 0.05, GIB[1] - h], [c - h, y + 0.05, GIB[1] - h]], F); poly([[c - h, y, GIB[1] + h], [c + h, y, GIB[1] + h], [c + h, y + 0.05, GIB[1] + h], [c - h, y + 0.05, GIB[1] + h]], F); poly([[c + h, y, GIB[1] - h], [c + h, y, GIB[1] + h], [c + h, y + 0.05, GIB[1] + h], [c + h, y + 0.05, GIB[1] - h]], F2); poly([[c - h, y, GIB[1] - h], [c - h, y, GIB[1] + h], [c - h, y + 0.05, GIB[1] + h], [c - h, y + 0.05, GIB[1] - h]], F2); }
    }
  }
  const doorOpen = () => G.fish >= MEALS && WORLDS[1].built;         // and not before there is something behind it

  // Sky by view direction: moon, torn clouds, and a London skyline all the way round
  const MOON = norm([0.07, 0.215, 1]), MR = norm(cross([0, 1, 0], MOON)), MU = cross(MOON, MR), MSIZE = 0.085;
  // Skyline hashes looked up, not worked out with a sine per pixel: the same function, the same whole-number inputs, the same numbers
  const SKYH6 = Float64Array.from({ length: 128 }, (_, k) => hash(k, 6)), SKYHD = Float64Array.from({ length: 128 * 128 }, (_, i) => hash(i >> 7, (i & 127) - 64));
  const skyH6 = (k) => (k >= 0 && k < 128 ? SKYH6[k] : hash(k, 6)), skyHD = (k, j) => (k >= 0 && k < 128 && j >= -64 && j < 64 ? SKYHD[(k << 7) | (j + 64)] : hash(k, j));
  function drawSky() {
    if (REGIONS[LV].deep && cam.y < -5.5) { const o = cam.y < CF - 3, R = o ? 13 : 8, G2 = o ? 21 : 10, B = o ? 31 : 16; for (let y = 0; y < VH; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (ids[i] || (KEEP && buf[i])) continue; const b = ((y & 3) << 2) | (x & 3); buf[i] = (255 << 24) | (QT[(B << 4) | b] << 16) | (QT[(G2 << 4) | b] << 8) | QT[(R << 4) | b]; } return; }
    if (cam.y < -2.4 && LV === 0) { for (let i = 0; i < W * VH; i++) if (!ids[i] && !(KEEP && buf[i])) buf[i] = pack(0, 4, 8); return; }
    for (let y = 0; y < VH; y += 8) skyBand(y, Math.min(VH, y + 8));   // in bands, so the browser optimises the whole of it (see shadeStreet)
  }
  function skyBand(yA, yB) {
    const F = cam.foc, f = cam.f, r = cam.r, u = cam.u;
    for (let y = yA; y < yB; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (ids[i] || (KEEP && buf[i])) continue;
      const a = (x + 0.5 - CX) / F, b = (CY - y - 0.5) / F;
      let dx = f[0] + r[0] * a + u[0] * b, dy = f[1] + r[1] * a + u[1] * b, dz = f[2] + r[2] * a + u[2] * b;
      const l = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= l; dy *= l; dz *= l;
      const bb = ((y & 3) << 2) | (x & 3);
      if (dy < 0.34) {
        const az = Math.atan2(dx, dz), q = az * 7 + 50, k = Math.floor(q), v = q - k, hh = skyH6(k);
        let top = 0.07 + hh * 0.06 + (0.5 - Math.abs(v - 0.5)) * 0.09 * (hh > 0.3 ? 1 : 0); if (v > 0.7 && v < 0.82) top = Math.max(top, 0.13 + hh * 0.07);
        const ct = Math.abs(az + 0.33); if (ct < 0.028) top = 0.27; if (ct < 0.02) top = Math.max(top, 0.335 - ct * 2.4);
        const dm = Math.abs(az - 0.72); if (dm < 0.12) top = Math.max(top, 0.13 + Math.sqrt(0.0144 - dm * dm) * 0.95); if (dm < 0.012) top = 0.32;
        if (dy < top) {
          const m = clamp((0.2 - dy) / 0.2, 0, 1); let R = 17 + m * 27, Gg = 22 + m * 36, B = 40 + m * 48;
          if (ct < 0.02 && Math.abs(dy - 0.235) < 0.02) { R = 190; Gg = 170; B = 104; if (ct < 0.003 || Math.abs(dy - 0.235) < 0.003) R = Gg = B = 40; }
          else if (skyHD(k, Math.floor(dy * 60)) > 0.86 && v > 0.3 && v < 0.5 && dy > 0.02) { R += 70; Gg += 36; }
          if (REUSE) keepSky(i, R, Gg, B); buf[i] = (255 << 24) | (QT[((B > 255 ? 255 : B < 0 ? 0 : B | 0) << 4) | bb] << 16) | (QT[((Gg > 255 ? 255 : Gg < 0 ? 0 : Gg | 0) << 4) | bb] << 8) | QT[((R > 255 ? 255 : R < 0 ? 0 : R | 0) << 4) | bb]; continue;
        }
      }
      const g = clamp(dy * 1.7, 0, 1), md = dx * MOON[0] + dy * MOON[1] + dz * MOON[2], cx = dx / (dy + 0.22), cz = dz / (dy + 0.22);
      const cl = clamp(0.1 + Math.sin(cx * 2.1 + time * 0.12 + Math.sin(cz * 1.3) * 1.3) * 0.45 + Math.sin(cx * 5.3 - cz * 3.1 + time * 0.2) * 0.25 + Math.sin(cz * 4.2 + cx * 0.7) * 0.25, 0, 1), h = Math.pow(Math.max(0, (md - 0.82) / 0.18), 2);
      let R = 40 - g * 32 + h * 66 + cl * 8, Gg = 52 - g * 42 + h * 78 + cl * 11, B = 82 - g * 58 + h * 84 + cl * 14;
      if (md > 0.99) {
        const U = (dx * MR[0] + dy * MR[1] + dz * MR[2]) / MSIZE, V = -(dx * MU[0] + dy * MU[1] + dz * MU[2]) / MSIZE, d2 = U * U + V * V;
        if (d2 < 1) { let c = 1; for (const q of CRATERS) { const e = ((U - q[0]) ** 2 + ((V - q[1]) * 1.15) ** 2) / (q[2] * q[2]); if (e < 1) c *= e > 0.7 ? 0.93 : 0.86; } c = (c - d2 * d2 * 0.14) * (1 - cl * 0.5); R = 238 * c; Gg = 230 * c; B = 196 * c; }
      }
      if (flash > 0) { const q = flash * (40 + cl * 90); R += q * 0.85; Gg += q * 0.9; B += q; }
      if (REUSE) keepSky(i, R, Gg, B); buf[i] = (255 << 24) | (QT[((B > 255 ? 255 : B < 0 ? 0 : B | 0) << 4) | bb] << 16) | (QT[((Gg > 255 ? 255 : Gg < 0 ? 0 : Gg | 0) << 4) | bb] << 8) | QT[((R > 255 ? 255 : R < 0 ? 0 : R | 0) << 4) | bb];
    }
  }
  const ih = (a, b = 0) => { let h = Math.imul((a * 64) | 0, 374761393) ^ Math.imul((b * 64) | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };   // quick integer noise for the shader
  const LA = new Float64Array(64), FOGC = new Int32Array(32), FTS = {}, LM2 = 127; let lowD = false, rowStep = 1, CHECK = 8;     // CHECK: metres from the camera where the checkerboard begins
  const fogTable = (D) => FTS[D] || (FTS[D] = Float32Array.from({ length: 1024 }, (_, i) => 1 - Math.exp(-Math.pow((i + 0.5) / 16 / D, 1.6))));
  // Hand-laid rubble. Courses of uneven height, stones of uneven length, joints that wander: nothing here ever comes round again.
  // Leaves in RK: height 0..1, slope along, slope up, two numbers belonging to this stone alone
  const RK = new Float64Array(5), ST = Float32Array.from({ length: 8192 }, (_, i) => Math.sin((i + 0.5) / 8192 * Math.PI * 2)), SN = 8192 / (Math.PI * 2), sn = (x) => ST[(x * SN) & 8191];
  // The pixel next door nearly always lies on the same stone, so the last stone is remembered: course, then stone
  const KC = Float64Array.of(NaN, NaN, 0, 0, NaN, NaN, 0, NaN, NaN, NaN, 0, 0, -1, 0, 0);      // the stone pattern remembers its last block here (a typed array: rewriting it makes no garbage)
  const RA = new Float64Array(3);                                // rock()'s three numbers, handed over here: passed as arguments the browser boxed each one, every pixel
  function rock() {
    const a = RA[0], b = RA[1], sd = RA[2];
    const y = b + 0.075 * sn(a * 1.3 + sd * 7 + 900) + 0.04 * sn(a * 3.7 + sd + 900), w = a + 0.07 * sn(b * 2.9 + sd * 9 + 900) + 0.03 * sn(b * 7.3 + a + 900), S = sd * 37.3, Bn = Math.floor(y / 1.1), f = y - Bn * 1.1;
    if (Bn !== KC[0] || S !== KC[1]) { KC[0] = Bn; KC[1] = S; KC[2] = 0.24 + ih(Bn, S) * 0.22; KC[3] = KC[2] + 0.22 + ih(Bn + 0.5, S + 9) * 0.22; }
    let y0 = 0, y1 = KC[2], n = 0; if (f > KC[3]) { y0 = KC[3]; y1 = 1.1; n = 2; } else if (f > KC[2]) { y0 = KC[2]; y1 = KC[3]; n = 1; }
    const Rn = Bn * 3 + n; if (Rn !== KC[4] || S !== KC[5]) { KC[4] = Rn; KC[5] = S; KC[6] = ih(Rn, S + 3) * 1.7; }
    const A = w + KC[6], C = Math.floor(A / 1.7), g = A - C * 1.7; if (C !== KC[7] || Rn !== KC[8] || S !== KC[9]) { KC[7] = C; KC[8] = Rn; KC[9] = S; KC[10] = 0.32 + ih(C, Rn + S) * 0.5; KC[11] = KC[10] + 0.3 + ih(Rn + S, C) * 0.42; KC[12] = -1; }
    let x0 = 0, x1 = KC[10], m = 0; if (g > KC[11]) { x0 = KC[11]; x1 = 1.7; m = 2; } else if (g > KC[10]) { x0 = KC[10]; x1 = KC[11]; m = 1; }
    if (m !== KC[12]) { KC[12] = m; KC[13] = ih(C * 3 + m, Rn + S * 0.5); KC[14] = ih(Rn - S, C * 3 + m); }
    const id = KC[13], i2 = KC[14], jt = 0.014 + i2 * 0.022, rd = 0.05 + id * 0.07, ea = g - x0, eb = x1 - g, ec = f - y0, ed = y1 - f, ex = ea < eb ? ea : eb, ey = ec < ed ? ec : ed; let e = ex < ey ? ex : ey, gx = 0, gy = 0;
    if (ex < rd && ey < rd) { const p = rd - ex, q = rd - ey, d = Math.sqrt(p * p + q * q) || 1e-6; e = rd - d; gx = p / d; gy = q / d; } else if (ex < ey) gx = 1; else gy = 1;
    const t = (e - jt) / (0.05 + i2 * 0.05), h = t < 0 ? 0 : t > 1 ? 1 : t, sl = h > 0 && h < 1 ? 0.95 * (1 - h * 0.6) : 0; RK[0] = h * (0.82 + id * 0.18); RK[1] = (ea < eb ? -gx : gx) * sl; RK[2] = (ec < ed ? -gy : gy) * sl; RK[3] = id; RK[4] = i2;
  }
  // The "pixel shader": once per visible pixel, from depth and face id
  // The shader runs in bands of rows. Called many times a frame it is optimised as a whole by the browser (called once, it was only ever
  // half-optimised and thrown away again at the end of every frame). The last shaded colour carries from band to band, as before
  const GRAVE_LIGHT = 1;                                           // to adjust: how far the graves stand out in the dark. 0 is not at all
  let lR = 0, lG = 0, lB = 0, li = -2, fine = 0;
  // =====================================================================
  //  PIXEL REUSE. Working out what a stone looks like is most of the work in a picture, and from one picture to the next hardly any stone changes.
  //    1  Mr. Whiskers (and near her, Cinder and her toys) is drawn first; what he covers is never worked out (KEEP)
  //    2  walls, floors and sky are carried over from the picture before (carryOver). While the camera moves, every other pixel, in turns: its place
  //       is looked up where it was on the screen then, and if it was hidden, or lay at another depth, it is worked out after all, and so is
  //       every hard edge (EDGE), or it would fray. Far away the checkerboard in shadeBand is cheaper, and does it.
  //       On slow machines (lowD) whole rows are carried over in turns (carryRows), and the checkerboard does the rows between: one pixel in four is worked out While the camera
  //       stands still, three in four; water, fire and all that flows, never more than every other one; what moves by itself, never
  //    3  Mr. Whiskers' own pixels are used twice (drawHim), and Cinder's shape (MESH)
  //  The dither is always this picture's own. The cat's shadow is always fresh: that is the player's guide. Lightning puts everything back to full work
  // =====================================================================
  const EDGE = 16;                                                 // to adjust: how sharp an edge (0-255) must be to be drawn afresh in motion. Lower is cleaner, higher is faster
  const PIXEL_REUSE = true;                                        // to adjust: false works out every pixel of every picture afresh
  let KEEP = false, REUSE = false, TURN5 = 0, NOWC = new Uint32Array(W * VH), NOWZ = new Float32Array(W * VH), OLDC = new Uint32Array(W * VH), OLDZ = new Float32Array(W * VH), oldOk = false, oldLV = -1; const OLDCAM = new Float64Array(13), FRESH = [0, 3, 1, 2];
  function keepSky(i, R, Gg, B) { NOWC[i] = (R > 255 ? 255 : R < 0 ? 0 : R | 0) | ((Gg > 255 ? 255 : Gg < 0 ? 0 : Gg | 0) << 8) | ((B > 255 ? 255 : B < 0 ? 0 : B | 0) << 16); NOWZ[i] = -1; }        // -1: it was sky
  function carryOver(cat) {
    const c0 = NOWC, z0 = NOWZ; NOWC = OLDC; NOWZ = OLDZ; OLDC = c0; OLDZ = z0; NOWZ.fill(0); TURN5 = (TURN5 + 1) & 3; const O = OLDCAM, r = cam.r, u = cam.u, f = cam.f;
    if (oldOk && oldLV === LV) {
      const X0 = cam.x, Y0 = cam.y, Z0 = cam.z, F = cam.foc, still = (Math.abs(X0 - O[0]) + Math.abs(Y0 - O[1]) + Math.abs(Z0 - O[2])) * F < 0.25 && (Math.abs(f[0] - O[9]) + Math.abs(f[1] - O[10]) + Math.abs(f[2] - O[11])) * F < 0.25 && Math.abs(F - O[12]) < 0.05;
      for (let y = 0; y < VH; y += 8) if (still) carryStill(y, Math.min(VH, y + 8), cat); else if (lowD) carryRows(y, Math.min(VH, y + 8), cat); else carryMoving(y, Math.min(VH, y + 8), cat);
    }
    O[0] = cam.x; O[1] = cam.y; O[2] = cam.z; for (let i = 0; i < 3; i++) { O[3 + i] = r[i]; O[6 + i] = u[i]; O[9 + i] = f[i]; } O[12] = cam.foc; oldOk = true; oldLV = LV;
  }
  function carryStill(yA, yB, cat) {
    const NC = NOWC, NZ = NOWZ, OC5 = OLDC, OZ5 = OLDZ, F = cam.foc, r = cam.r, u = cam.u, f = cam.f, cx0 = cat[0] - cam.x, cy0 = cat[1] + 0.2 - cam.y, cz0 = cat[2] - cam.z, now = FRESH[TURN5];
    for (let y = yA; y < yB; y++) {
      const b = (CY - y - 0.5) / F, e0 = f[0] + u[0] * b, e1 = f[1] + u[1] * b, e2 = f[2] + u[2] * b, by = (y & 3) << 2;
      for (let x = 0, i = y * W; x < W; x++, i++) {
        const g = OZ5[i]; if (((y & 1) << 1 | (x & 1)) === now || g === 0 || buf[i]) continue; const id = ids[i];
        if (!id) { if (g !== -1) continue; NZ[i] = -1; }
        else {
          if (g < 0 || (FL[id] && (FL[id] > 1 || (x ^ y ^ TURN5) & 1))) continue; const iz = zb[i], e = iz * 0.02, dz0 = g - iz; if (dz0 > e || dz0 < -e) continue;
          const dep = 1 / iz, a = (x + 0.5 - CX) / F, dy = (e1 + r[1] * a) * dep; if (dy < cy0) { const sx = (e0 + r[0] * a) * dep - cx0, sz = (e2 + r[2] * a) * dep - cz0; if (sx * sx + sz * sz < 0.4) continue; }
          NZ[i] = iz;
        }
        const c = OC5[i], bb = by | (x & 3); NC[i] = c; buf[i] = (255 << 24) | (QT[((c >> 12) & 4080) | bb] << 16) | (QT[((c >> 4) & 4080) | bb] << 8) | QT[((c & 255) << 4) | bb];
      }
    }
  }
  function carryMoving(yA, yB, cat) {
    const OC5 = OLDC, OZ5 = OLDZ, O = OLDCAM, near = 1 / CHECK, F = cam.foc, r = cam.r, u = cam.u, f = cam.f, X0 = cam.x, Y0 = cam.y, Z0 = cam.z, cx0 = cat[0] - X0, cy0 = cat[1] + 0.2 - Y0, cz0 = cat[2] - Z0, a3 = O[3], a4 = O[4], a5 = O[5], a6 = O[6], a7 = O[7], a8 = O[8], a9 = O[9], b0 = O[10], b1 = O[11], F0 = O[12], hx = X0 - O[0], hy = Y0 - O[1], hz = Z0 - O[2];
    for (let y = yA; y < yB; y++) {
      const b = (CY - y - 0.5) / F, e0 = f[0] + u[0] * b, e1 = f[1] + u[1] * b, e2 = f[2] + u[2] * b, by = (y & 3) << 2;
      for (let x = (y ^ TURN5) & 1 ? 1 : 0, i = y * W + x; x < W; x += 2, i += 2) {
        const id = ids[i]; if ((id && zb[i] < near) || buf[i]) continue; const a = (x + 0.5 - CX) / F; let wx = e0 + r[0] * a, wy = e1 + r[1] * a, wz = e2 + r[2] * a;
        if (id) { if (FL[id] > 1) continue; const dep = 1 / zb[i]; wx *= dep; wy *= dep; wz *= dep; if (wy < cy0) { const sx = wx - cx0, sz = wz - cz0; if (sx * sx + sz * sz < 0.4) continue; } wx += hx; wy += hy; wz += hz; }
        const d = wx * a9 + wy * b0 + wz * b1; if (d < 0.1) continue; const k = F0 / d, sx = CX + (wx * a3 + wy * a4 + wz * a5) * k, sy = CY - (wx * a6 + wy * a7 + wz * a8) * k; if (sx < 1 || sy < 0 || sx >= W - 1 || sy >= VH) continue;
        const px = sx | 0, w = id ? 1 / d : -1, e = id ? w * 0.02 : 0; let q = (sy | 0) * W + px, g = OZ5[q] - w; if (g > e || g < -e) { q += sx - px < 0.5 ? -1 : 1; g = OZ5[q] - w; if (g > e || g < -e) continue; }
        const c = OC5[q], g1 = (c >> 8) & 255, m = q - W, n = q + W; if (m > 0 && n < W * VH - 1) { let v = ((OC5[m - 1] >> 8) & 255) - g1; if (v > EDGE || v < -EDGE) continue; v = ((OC5[m + 1] >> 8) & 255) - g1; if (v > EDGE || v < -EDGE) continue; v = ((OC5[n - 1] >> 8) & 255) - g1; if (v > EDGE || v < -EDGE) continue; v = ((OC5[n + 1] >> 8) & 255) - g1; if (v > EDGE || v < -EDGE) continue; }
        const bb = by | (x & 3); buf[i] = (255 << 24) | (QT[((c >> 12) & 4080) | bb] << 16) | (QT[((c >> 4) & 4080) | bb] << 8) | QT[((c & 255) << 4) | bb];
      }
    }
  }
  function carryRows(yA, yB, cat) {
    const OC5 = OLDC, OZ5 = OLDZ, O = OLDCAM, F = cam.foc, r = cam.r, u = cam.u, f = cam.f, cx0 = cat[0] - cam.x, cy0 = cat[1] + 0.2 - cam.y, cz0 = cat[2] - cam.z, a3 = O[3], a4 = O[4], a5 = O[5], a6 = O[6], a7 = O[7], a8 = O[8], a9 = O[9], b0 = O[10], b1 = O[11], F0 = O[12], hx = cam.x - O[0], hy = cam.y - O[1], hz = cam.z - O[2], SHARP = EDGE * 2;
    for (let y = yA + ((yA ^ TURN5) & 1 ? 0 : 1); y < yB; y += 2) {
      const b = (CY - y - 0.5) / F, e0 = f[0] + u[0] * b, e1 = f[1] + u[1] * b, e2 = f[2] + u[2] * b, by = (y & 3) << 2;
      for (let x = 0, i = y * W; x < W; x++, i++) {
        if (buf[i]) continue; const id = ids[i], a = (x + 0.5 - CX) / F; let wx = e0 + r[0] * a, wy = e1 + r[1] * a, wz = e2 + r[2] * a;
        if (id) { if (FL[id] > 1) continue; const dep = 1 / zb[i]; wx *= dep; wy *= dep; wz *= dep; if (wy < cy0) { const sx = wx - cx0, sz = wz - cz0; if (sx * sx + sz * sz < 0.4) continue; } wx += hx; wy += hy; wz += hz; }
        const d = wx * a9 + wy * b0 + wz * b1; if (d < 0.1) continue; const k = F0 / d, sx = CX + (wx * a3 + wy * a4 + wz * a5) * k, sy = CY - (wx * a6 + wy * a7 + wz * a8) * k; if (sx < 2 || sy < 1 || sx >= W - 2 || sy >= VH - 1) continue;
        const py = sy | 0, w = id ? 1 / d : -1, e = id ? w * 0.03 : 0; let q = py * W + (sx | 0), g = OZ5[q] - w; if (g > e || g < -e) { q += sy - py < 0.5 ? -W : W; g = OZ5[q] - w; if (g > e || g < -e) continue; }
        const c = OC5[q], g1 = (c >> 8) & 255; let v = ((OC5[q - 2] >> 8) & 255) - g1; if (v > SHARP || v < -SHARP) continue; v = ((OC5[q + 2] >> 8) & 255) - g1; if (v > SHARP || v < -SHARP) continue;
        const bb = by | (x & 3); buf[i] = (255 << 24) | (QT[((c >> 12) & 4080) | bb] << 16) | (QT[((c >> 4) & 4080) | bb] << 8) | QT[((c & 255) << 4) | bb];
      }
    }
  }
  const BAND = 8;
  function shadeStreet(cat) { lR = 0; lG = 0; lB = 0; li = -2; fine = 0; for (let y = 0; y < VH; y += BAND) shadeBand(cat, y, Math.min(VH, y + BAND)); }
  function shadeBand(cat, yA, yB) {
    const F = cam.foc, f = cam.f, r = cam.r, u = cam.u, L = lamps, nL = L.length, T3 = Math.floor(time / 3.2), open = doorOpen();
    const M0 = norm([0.25, 0.75, 0.6]), U = cam.y < -2.4 && LV === 0 ? 1 : 0, FR0 = U ? 11 : 44, FG0 = U ? 24 : 58, FB0 = U ? 25 : 88, FD0 = U ? 15 : 21, wake = 0.22 + 0.78 * RID.glow, gl = G.gloom, cx0 = cat[0], cy0 = cat[1], cz0 = cat[2];
    const onRiver = LV === 1 && cam.y < CF - 3, FR1 = onRiver ? 13 : 8, FG1 = onRiver ? 21 : 10, FB1 = onRiver ? 31 : 16, FT0 = fogTable(FD0), FT1 = fogTable(onRiver ? 31 : 19), camX = cam.x, camY = cam.y, camZ = cam.z, tm = time, f0 = f[0], f1 = f[1], f2 = f[2], r0 = r[0], r1 = r[1], r2 = r[2];
    for (let q = 0; q < nL; q++) { const l = L[q], o = q * 7; LA[o] = l.x; LA[o + 1] = l.y; LA[o + 2] = l.z; LA[o + 3] = l.f; LA[o + 4] = l.c[0]; LA[o + 5] = l.c[1]; LA[o + 6] = l.c[2]; } for (let b = 0; b < 16; b++) { FOGC[b] = (255 << 24) | (QT[(FB0 << 4) | b] << 16) | (QT[(FG0 << 4) | b] << 8) | QT[(FR0 << 4) | b]; FOGC[16 + b] = (255 << 24) | (QT[(FB1 << 4) | b] << 16) | (QT[(FG1 << 4) | b] << 8) | QT[(FR1 << 4) | b]; }
    const full = lowD ? 0 : CHECK;
    for (let y = yA; y < yB; y += rowStep) { const b = (CY - y - 0.5) / F, e0 = f0 + u[0] * b, e1 = f1 + u[1] * b, e2 = f2 + u[2] * b, by = (y & 3) << 2; for (let x = 0; x < W; x++) {
      const i = y * W + x, id = ids[i];
      if (!id || (KEEP && buf[i])) continue;
      const deep = FW[id] === 1, dep = 1 / zb[i], fog0 = (deep ? FT1 : FT0)[dep > 63.9 ? 1023 : (dep * 16) | 0]; if (fog0 > 0.985) { buf[i] = FOGC[(deep ? 16 : 0) | by | (x & 3)]; continue; }       // lost in the fog: no need to ask what it was
      // Far away only every other pixel is worked out, in a checkerboard; the one beside it borrows the colour but keeps its own place in the
      // dither, and the dither hides the loan. Never in or beside anything that glows: a lit window keeps its bars. On slow machines the whole world is drawn so
      if (dep > full && (x ^ y) & 1 && li === i - 1 && !fine && ids[li] === id) { if (REUSE && lowD && FL[id] < 2) { NOWC[i] = lR | (lG << 8) | (lB << 16); NOWZ[i] = zb[i]; } const bb = by | (x & 3); buf[i] = (255 << 24) | (QT[(lB << 4) | bb] << 16) | (QT[(lG << 4) | bb] << 8) | QT[(lR << 4) | bb]; continue; }
      const a = (x + 0.5 - CX) / F, dx = e0 + r0 * a, dy = e1 + r1 * a, dz = e2 + r2 * a;
      const wx = camX + dx * dep, wy = camY + dy * dep, wz = camZ + dz * dep;
      const o7 = id * 15, al = (wx - FP[o7]) * FP[o7 + 2] + (wz - FP[o7 + 1]) * FP[o7 + 3], fny = FP[o7 + 5];
      let nx = FP[o7 + 4], ny = fny, nz = FP[o7 + 6], R = 60, Gg = 60, B = 66, er = 0, eg = 0, eb = 0, wet = 0, shin = 40;
      const far = dep > 17; fine = 0;
      switch (FM[id]) {
        case 1: {
          const row = Math.floor(wz / 0.27), v = wz / 0.27 - row - 0.5, uu = wx / 0.36 + (row & 1) * 0.5 + ih(row) * 0.3, cl = Math.floor(uu), s = uu - cl - 0.5, hh = ih(cl, row), as = s < 0 ? -s : s, av = v < 0 ? -v : v, e = as * 1.04 > av ? as * 1.04 : av;
          const q = far ? 0.2 : 1; nx = s * 1.1 * q + (hh - 0.5) * 0.35 * q; nz = v * 1.1 * q + (ih(row, cl) - 0.5) * 0.35 * q; ny = 1;
          const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= l; ny *= l; nz *= l;
          const gap = e > 0.43 && !far, k = gap ? 0.35 : 0.8 + hh * 0.4; R = 74 * k; Gg = 78 * k; B = 92 * k; wet = gap ? 0.2 : 1; break;
        }
        case 2: case 8: case 19: case 37: {
          const big = FM[id] === 19 || FM[id] === 37 ? 2 : 1, rh = 0.15 * big, row = Math.floor(wy / rh), uu = al / (0.38 * big) + (row & 1) * 0.5, cl = Math.floor(uu), hh = ih(cl, row + FP[o7 + 10] * 99);
          const k = (!far && (wy / rh - row < 0.16 || uu - cl < 0.07) ? 0.55 : 0.7 + hh * 0.5);
          if (big === 2) { R = 74 * k; Gg = 78 * k; B = 84 * k; } else if (FP[o7 + 10] > 0.5) { R = 78 * k; Gg = 72 * k; B = 78 * k; } else { R = 98 * k; Gg = 62 * k; B = 56 * k; }
          if (FM[id] === 2 && wy > 0) {
            const dr = FP[o7 + 10] * 3 % 1 > 0.5 ? FP[o7 + 8] * 0.25 : FP[o7 + 8] * 0.75, dd = Math.abs(al - dr), wd = Math.abs(al - (FP[o7 + 8] - dr)); if (FP[o7 + 10] > 0.78 && wd < 0.56 + dep * 0.007 && wy < 1.7) fine = 1;
            if (dd < 0.48 && wy < 1.72) { const c = dd > 0.38 || wy > 1.6 ? 0.9 : Math.abs((dd * 5) % 1) < 0.14 ? 0.3 : 0.62; R = 62 * c; Gg = 44 * c; B = 40 * c; }
            else if (wd < 0.56 && wy > 0.6 && wy < 1.6) { if (wd > 0.48 || wy < 0.68 || wy > 1.52 || Math.abs(((wd * 4) % 1) - 0.5) > 0.4 || Math.abs(wy - 1.1) < 0.03) { R = 48; Gg = 36; B = 34; } else if (FP[o7 + 10] > 0.78) { er = 150; eg = 84; eb = 26; } else { R = 22; Gg = 28; B = 40; } }
          }
          // A grave stands out from the dark by a cold breath of light along the edge of its lid, a little more of it near the cat
          if (FM[id] === 37) { let e; if (FP[o7 + 9] < 0.5) e = fny > 0.5 ? 1 : 0.5; else { const q = wy - CF; e = q > 0.6 ? 0.25 * smooth(0.6, 0.72, q) : 0.3 * smooth(0.4, 0, q); } if (fny > 0.5) { const c = Math.abs((wz - FP[o7 + 1]) * FP[o7 + 2] - (wx - FP[o7]) * FP[o7 + 3]), m = Math.min(al, FP[o7 + 8] - al, c, 1.06 - c); e = 0.2 + 0.5 * smooth(0.24, 0, m); } const dx1 = wx - cx0, dz1 = wz - cz0, s = GRAVE_LIGHT * e * (0.6 + 0.7 * smooth(36, 3, dx1 * dx1 + dz1 * dz1)); er += 20 * s; eg += 31 * s; eb += 40 * s; }
          break;
        }
        case 3: {
          const HT = FP[o7 + 12] - FP[o7 + 11], nF = Math.max(1, Math.round(HT / 2.1)), H2 = HT / nF, vv = wy - FP[o7 + 11], fl0 = clamp(Math.floor(vv / H2), 0, nF - 1), v = vv - fl0 * H2, A = al - FP[o7 + 13] * clamp(vv / HT, 0, 1.4), wob = Math.sin(wy * 2.2 + FP[o7 + 10] * 9) * 0.04, dg = A + v * ((FP[o7 + 10] * 10 + fl0) % 2 > 1 ? 1 : -1);
          const beam = Math.abs((((A + wob) / 0.9 + 4.5) % 1) - 0.5) < 0.075 || v < 0.14 || H2 - v < 0.05 || (v < H2 * 0.36 && Math.abs((((dg % 1.8) + 1.8) % 1.8) - 0.9) < 0.065);
          const st = 0.8 + ih(Math.floor(A * 3), Math.floor(wy * 4)) * 0.18 - 0.2 * smooth(0.6, 0, v);
          if (beam) { R = 44; Gg = 32; B = 30; } else if (FP[o7 + 10] > 0.55) { R = 104 * st; Gg = 98 * st; B = 92 * st; } else { R = 84 * st; Gg = 80 * st; B = 90 * st; }
          const w = A > FP[o7 + 8] / 2 ? 1 : 0, c = FP[o7 + 8] * (w ? 0.75 : 0.25), wy0 = H2 * 0.64, a1 = A - c + (v - wy0) * 0.06 * (FP[o7 + 10] - 0.5) * 3, a0 = a1 < 0 ? -a1 : a1, b0 = Math.abs(v - wy0), hh = Math.min(0.5, H2 * 0.24);
          if (a0 < 0.44 + dep * 0.007 && b0 < hh + 0.08 + dep * 0.007 && ih(w + FP[o7] * 1.3 + fl0 * 5.1, FP[o7 + 1] * 0.7 + FP[o7 + 10] * 31) > 0.72) fine = 1;
          if (a0 < 0.44 && b0 < hh + 0.08) {
            const sd = ih(w + FP[o7] * 1.3 + fl0 * 5.1, FP[o7 + 1] * 0.7 + FP[o7 + 10] * 31);
            if (a0 > 0.36 || b0 > hh || a0 < 0.025 || Math.abs(b0 - hh * 0.4) < 0.022) { R = 40; Gg = 30; B = 30; }
            else if (sd > 0.72) {
              const on = Math.sin(tm * 0.05 + sd * 90) > -0.5 ? 1 : 0.12, q = (0.86 + 0.14 * Math.sin(tm * 6 + FP[o7 + 1] * 3 + w)) * on; er = 196 * q; eg = 118 * q; eb = 36 * q;       // people go to bed
              if (sd > 0.87 && dep > 6.5) { const sx = a1 - Math.sin(tm * 0.4 + sd * 20) * 0.08, sy = v - wy0; if (sx * sx + (sy - 0.12) ** 2 < 0.015 || (Math.abs(sx) < 0.18 - Math.max(0, sy) && sy < 0.02)) { er = 20; eg = 12; eb = 10; } }
            } else { R = 20; Gg = 27; B = 42; if (ih(sd * 91, T3) > 0.93 && dep < 16 && b0 < 0.03 && a0 > 0.06 && a0 < 0.12 && (tm / 3.2) % 1 > 0.12) { er = 210; eg = 26; eb = 18; } }
          }
          break;
        }
        case 4: { const row = Math.floor(wy / 0.2), uu = (wx + wz) / 0.3 + (row & 1) * 0.5, k = (wy / 0.2 - row < 0.2 ? 0.55 : 0.8) + ih(Math.floor(uu), row) * 0.35; R = 48 * k; Gg = 54 * k; B = 72 * k; break; }
        case 11: { const row = Math.floor(wz / 0.45), uu = wx / 0.5 + (row & 1) * 0.5, cl = Math.floor(uu), gp = wz / 0.45 - row < 0.08 || uu - cl < 0.07, k = (gp ? 0.6 : 0.85) + ih(cl, row) * 0.3; R = 64 * k; Gg = 72 * k; B = 94 * k; wet = gp ? 0 : 0.7; nx = (ih(cl, row) - 0.5) * 0.16; nz = (ih(row, cl) - 0.5) * 0.16; break; }
        case 10: { const q = wy - FP[o7 + 7], p = fny > 0.5 ? (wz - FP[o7 + 1]) : q, e = Math.min(al, FP[o7 + 8] - al, p, FP[o7 + 9] - p), dgn = Math.abs(al / FP[o7 + 8] - p / FP[o7 + 9]) < 0.08, k = e < 0.09 || dgn ? 1.15 : (Math.floor(p / 0.17) % 2 ? 0.72 : 0.8) * (((p / 0.17) % 1) < 0.1 ? 0.5 : 1); R = 96 * k; Gg = 70 * k; B = 52 * k; break; }
        case 5: { const k = 0.8 + ih(Math.floor(al * 9), Math.floor(wy * 2)) * 0.4; R = 62 * k; Gg = 47 * k; B = 42 * k; if (FP[o7 + 14]) { const q = (wy - FP[o7 + 7]) / FP[o7 + 9]; if (Math.abs(q - 0.2) < 0.05 || Math.abs(q - 0.8) < 0.05) { R = 34; Gg = 36; B = 42; } } break; }
        case 13: { const s = Math.floor((wz + 40) / 0.4) & 1; if (s) { R = 120; Gg = 40; B = 40; } else { R = 122; Gg = 116; B = 106; } break; }
        case 6: R = 26; Gg = 28; B = 35; break;
        case 14: { const k = ((wx + wz) * 7 % 1 + 1) % 1 > 0.4 ? 1 : 0.7; if (FP[o7 + 10]) { R = 96 * k; Gg = 112 * k; B = 122 * k; const g = Math.pow(Math.max(0, Math.sin((wx + wz) * 2.4 - tm * 1.4)), 14); er = 20 + g * 130; eg = 26 + g * 150; eb = 32 + g * 170; break; } R = 190 * k; Gg = 166 * k; B = 124 * k; er = 34; eg = 32; eb = 30; break; }
        case 9: if (FP[o7 + 10] > 0.5) { R = 120; Gg = 116; B = 112; } else { R = 108; Gg = 40; B = 40; } break;
        case 7: er = 255; eg = 196; eb = 96; R = Gg = B = 0; break;
        case 16: { const q = (al * 7) % 1, e = Math.min(al, 1 - al, wz - FP[o7 + 1], 1 - wz + FP[o7 + 1]); if (q < 0.4 || e < 0.08) { R = 58; Gg = 60; B = 68; wet = 0.8; } else { R = Gg = B = 4; eg = 7 + 4 * Math.sin(tm * 2 + wx); eb = 4; } break; }
        case 23: { const k = 0.7 + ih(Math.floor(wx * 5), Math.floor(wz * 5)) * 0.35 + Math.sin(wx * 1.7) * Math.sin(wz * 1.3) * 0.2; R = 44 * k; Gg = 56 * k; B = 48 * k; wet = 0.15; break; }
        case 22: { const q = FP[o7 + 2] ? wz : wx, p = Math.floor(q / 0.32), e = q / 0.32 - p, o = FP[o7 + 2] ? wx : wz, k = (e < 0.09 ? 0.35 : 0.8) + ih(p, Math.floor(o / 2.3 + ih(p) * 3)) * 0.35; R = 84 * k; Gg = 66 * k; B = 54 * k; wet = e < 0.09 ? 0 : 0.35; break; }
        case 26: { const p = Math.floor(wy / 0.3), e = wy / 0.3 - p, k = (e < 0.12 ? 0.4 : 0.8) + ih(p, Math.floor(al / 2.1 + ih(p) * 4)) * 0.3; R = 58 * k; Gg = 45 * k; B = 42 * k; if (wy > 1.5 && wy < 1.8) { R = 88 * k; Gg = 70 * k; B = 40 * k; } wet = 0.25; break; }
        case 20: { const q = al - 3.5 + Math.sin((FP[o7 + 2] ? wz : wx) * 0.8) * 0.1, aq = Math.abs(q); if (aq < 0.85) { const w1 = Math.sin(wx * 3.3 + tm * 1.1) + Math.sin(wz * 3.9 - tm * 1.5); nx = w1 * 0.08; nz = Math.sin(wx * 2.1 - tm) * 0.08; R = 12; Gg = 24; B = 18; wet = 1.5; shin = 30; if (w1 > 1.55) { eg = 14; eb = 8; er = 5; } } else { const row = Math.floor(wz / 0.6), uu = wx / 0.8 + (row & 1) * 0.5, gp = wz / 0.6 - row < 0.08 || uu - Math.floor(uu) < 0.06, k = (gp ? 0.5 : 0.8) + ih(Math.floor(uu), row) * 0.3; R = 60 * k; Gg = 66 * k; B = 58 * k; wet = gp ? 0.2 : 0.8; if (aq < 1) { R *= 0.6; Gg *= 0.7; B *= 0.6; } } break; }
        case 21: { const y2 = fny < -0.9 ? wz : wy, row = Math.floor(y2 / 0.22), uu = (fny < -0.9 ? wx : al) / 0.5 + (row & 1) * 0.5, gp = !far && (y2 / 0.22 - row < 0.12 || uu - Math.floor(uu) < 0.06), k = (gp ? 0.5 : 0.72) + ih(Math.floor(uu), row) * 0.4, sl = clamp(Math.sin(al * 2.1 + wx) * 0.5 + 0.5 - (wy + 5.6) * 0.45, 0, 1); R = (66 - sl * 34) * k; Gg = (60 + sl * 8) * k; B = (54 - sl * 18) * k; wet = 0.5; break; }
        case 24: { const u = ((al % 3.5) + 3.5) % 3.5, q = wy - FP[o7 + 7], win = Math.abs(u - 1.75) < 0.62 && wy > 1 && wy < 1.95; if (win && FP[o7 + 8] > 2.5) { if (Math.abs(u - 1.75) > 0.55 || wy < 1.07 || wy > 1.88 || Math.abs(((u * 4) % 1) - 0.5) > 0.42 || Math.abs(((wy * 4) % 1) - 0.5) > 0.42) { R = 44; Gg = 32; B = 28; } else { const g = 0.85 + 0.15 * Math.sin(tm * 5 + al); er = 190 * g; eg = 108 * g; eb = 34 * g; } } else if (u < 0.16 || q < 0.16 || Math.abs(wy - 2.35) < 0.08 || wy > 3.25) { R = 52; Gg = 37; B = 32; } else { const k = 0.8 + ih(Math.floor(al * 3), Math.floor(wy * 4)) * 0.2; R = 106 * k; Gg = 88 * k; B = 70 * k; } break; }
        case 27: { const q = wy - FP[o7 + 11], u = ((al % 0.5) + 0.5) % 0.5; if (q < 0.1) { R = 46; Gg = 33; B = 28; } else if (q < 0.85) { const k = u < 0.03 || q > 0.8 ? 0.6 : 1; R = 78 * k; Gg = 56 * k; B = 44 * k; } else { const s = (al * 4 | 0) & 1, d = Math.abs(((al * 2) % 1) - 0.5) + Math.abs(((q * 2) % 1) - 0.5) < 0.16; const c = FP[o7 + 10] > 0.5 ? [96, 52, 48] : [56, 78, 66]; const k = (s ? 0.92 : 1.05) * (d ? 1.5 : 1); R = c[0] * k; Gg = c[1] * k; B = c[2] * k; const pa = ((al % 2.3) + 2.3) % 2.3; if (pa > 0.8 && pa < 1.4 && q > 1.2 && q < 1.85) { if (pa < 0.86 || pa > 1.34 || q < 1.26 || q > 1.79) { R = 130; Gg = 98; B = 44; } else { R = 26; Gg = 24; B = 28; if ((pa - 1.1) ** 2 + (q - 1.56) ** 2 < 0.016) { R = 112; Gg = 92; B = 80; } } } } break; }
        case 17: R = 170; Gg = 164; B = 148; break;
        case 25: { const q = wy - FP[o7 + 7], f1 = Math.sin(al * 9 + tm * 7) * 0.12 + Math.sin(al * 17 - tm * 11) * 0.08 + 0.75 - Math.abs(al - 0.9) * 0.7; if (q < f1) { const z = 1 - q / f1; er = 255; eg = 90 + z * 130; eb = 20 + z * 60; } else { R = 20; Gg = 14; B = 12; er = 26; eg = 8; } break; }
        case 12: { const w1 = Math.sin(wx * 2.3 + tm * 1.3) * 0.5 + Math.sin(wz * 3.1 - tm * 1.7 + wx) * 0.5, w2 = Math.sin(wz * 2.2 + tm * 1.1) * 0.5 + Math.sin(wx * 3.7 + tm * 1.9) * 0.5; nx = w1 * 0.16; nz = w2 * 0.16; const l = 1 / Math.sqrt(nx * nx + 1 + nz * nz); nx *= l; ny = l; nz *= l; R = 10; Gg = 18; B = 22; wet = 1.6; shin = 26; if (w1 + w2 > 1.35) { eg = 26; er = 14; eb = 32; } break; }
        case 28: {                                            // rubble, laid by hand. Looked up twice close by: once to learn how deep the joint is, once where the eye then really lands
          const flat = fny < -0.6 || fny > 0.7, A = flat ? wx : wx * FP[o7 + 2] + wz * FP[o7 + 3], Bq = flat ? wz : wy, sd = Math.round((wx * nx + wy * ny + wz * nz) * 2 + 0.21) * 0.61; let a1 = A, b1 = Bq, vn = -(dx * nx + dy * ny + dz * nz);
          RA[0] = A; RA[1] = Bq; RA[2] = sd; rock(); if (dep < 7.5 && vn > 0.1 && RK[0] < 0.75) { if (vn < 0.3) vn = 0.3; const q = (0.1 * (1 - RK[0])) / vn; a1 += (flat ? dx : dx * FP[o7 + 2] + dz * FP[o7 + 3]) * q; b1 += (flat ? dz : dy) * q; RA[0] = a1; RA[1] = b1; RA[2] = sd; rock(); }
          const h = RK[0], id1 = RK[3], g0 = RK[1], g1 = RK[2], blot = sn(900 + A * 0.37 + sd * 5 + sn(900 + Bq * 0.9 + A * 0.21) * 1.3) * sn(900 + Bq * 0.63 - A * 0.17 + sd), gr = far ? 0.5 : ih(Math.floor(a1 * 22), Math.floor(b1 * 22 + sd * 9)); let k = (0.2 + 0.8 * h) * (0.66 + id1 * 0.4 + (gr - 0.5) * 0.2) * (1 + blot * 0.24);
          if (!far && h > 0.9 && Math.abs(sn(900 + a1 * 3.1 + id1 * 40 + sn(900 + b1 * 7 + id1 * 20) * 0.9) - b1 * 0.2 % 1) < 0.035 && id1 > 0.55) k *= 0.55;                                     // cracked stones
          R = 80 * k; Gg = 78 * k; B = 80 * k; if (id1 < 0.22) { R *= 1.12; Gg *= 0.94; B *= 0.78; } else if (id1 < 0.34) { R *= 0.86; Gg *= 0.94; B *= 0.9; } const seep = blot > 0.42 ? (blot - 0.42) * 1.6 : 0; R *= 1 - seep * 0.5; Gg *= 1 - seep * 0.22; B *= 1 - seep * 0.4;
          if (flat) { nx += g0 + (id1 - 0.5) * 0.22; nz += g1; } else { nx += FP[o7 + 2] * (g0 + (id1 - 0.5) * 0.2); nz += FP[o7 + 3] * (g0 + (id1 - 0.5) * 0.2); ny += g1 + (RK[4] - 0.5) * 0.26; } { const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= l; ny *= l; nz *= l; } wet = h > 0.8 ? 0.12 + seep * 1.5 : 0; shin = 15; break;
        }
        case 30: {                                            // a procession painted on plaster, three hundred years of damp ago
          const u0 = al, q = wy - (FP[o7 + 7] + u0 * FP[o7 + 9]), k0 = 0.78 + ih(Math.floor(wx * 13), Math.floor(wy * 13)) * 0.2, wear = Math.sin(u0 * 1.9 + q * 2.3) * Math.sin(q * 3.1 - u0 * 0.8) + (ih(Math.floor(u0 * 5), Math.floor(q * 5)) - 0.5) * 0.7, sd = FP[o7 + 10];
          if (q < 0.32 || q > 2.72 || wear > 0.72) { RA[0] = u0; RA[1] = wy; RA[2] = sd; rock(); const k = 0.3 + RK[0] * 0.45 + RK[3] * 0.2; R = 76 * k; Gg = 72 * k; B = 72 * k; ny += RK[2]; if (q >= 0.32 && q <= 2.72 && wear < 0.8) { R = 120 * k0; Gg = 108 * k0; B = 84 * k0; } break; }
          R = 116 * k0; Gg = 96 * k0; B = 66 * k0; if (q < 0.46 || q > 2.58) { const z = Math.abs((((u0 * 3) % 1) + 1) % 1 - 0.5); if (z > (q < 0.46 ? (q - 0.32) * 3.5 : (2.72 - q) * 3.5)) { R = 94 * k0; Gg = 30 * k0; B = 24 * k0; } else { R = 40 * k0; Gg = 44 * k0; B = 58 * k0; } break; }
          const c = Math.floor(u0 / 0.95), x1 = u0 - (c + 0.5) * 0.95, t = ih(c, sd * 30), y1 = q - 0.5, cat2 = c % 4 === 2;
          if (cat2) { const by1 = y1 - 0.42, body = (x1 * x1) / 0.07 + (by1 * by1) / 0.075 < 1 && y1 > 0.06, head = (x1 - 0.2) ** 2 + (y1 - 0.8) ** 2 < 0.024, ear = y1 > 0.88 && y1 < 1.06 && Math.abs(Math.abs(x1 - 0.2) - 0.09) < (1.06 - y1) * 0.42, tail = Math.abs(x1 + 0.28 + Math.sin(y1 * 5) * 0.07) < 0.03 && y1 > 0.15 && y1 < 1.1; if (body || head || ear || tail) { R = 17; Gg = 16; B = 20; if (head && (Math.abs(x1 - 0.14) < 0.018 || Math.abs(x1 - 0.26) < 0.018) && Math.abs(y1 - 0.82) < 0.016) { er = 120; eg = 92; eb = 12; } } else { const hr = Math.hypot(x1 - 0.2, y1 - 0.8); if (hr < 0.3 && hr > 0.25) { R = 150 * k0; Gg = 110 * k0; B = 34 * k0; } } break; }
          const w1 = 0.13 + Math.max(0, 1.2 - y1) * 0.15, robe = y1 < 1.25 && Math.abs(x1 + Math.sin(y1 * 3 + t * 6) * 0.02) < w1, hd = (x1 / 0.105) ** 2 + ((y1 - 1.42) / 0.14) ** 2 < 1, hood = (x1 / 0.17) ** 2 + ((y1 - 1.42) / 0.23) ** 2 < 1, staff = Math.abs(x1 - 0.33) < 0.016 && y1 < 1.8, lant = t > 0.5 && (x1 - 0.33) ** 2 + (y1 - 1.8) ** 2 < 0.006;
          if (hd) { R = 148 * k0; Gg = 138 * k0; B = 112 * k0; if ((Math.abs(Math.abs(x1) - 0.042) < 0.022 && Math.abs(y1 - 1.44) < 0.026) || (Math.abs(x1) < 0.045 && Math.abs(y1 - 1.335) < 0.012)) { R = 22; Gg = 16; B = 16; } } else if (hood || robe) { const fold = Math.sin(x1 * 46 + y1 * 2) > 0.5 ? 0.7 : 1; if (t < 0.34) { R = 92 * fold; Gg = 30 * fold; B = 26 * fold; } else if (t < 0.67) { R = 34 * fold; Gg = 44 * fold; B = 62 * fold; } else { R = 48 * fold; Gg = 50 * fold; B = 34 * fold; } } else if (lant) { R = 190; Gg = 150; B = 60; } else if (staff) { R = 40; Gg = 28; B = 20; } break;
        }
        case 31: { const top = fny > 0.6, c0 = top ? (Math.abs(FP[o7 + 2]) > 0.7 ? (wz - FP[o7 + 1]) : (wx - FP[o7])) : wy - FP[o7 + 7], g = ih(Math.floor(c0 * 17 + sn(al * 2.1) * 0.6 + FP[o7 + 10] * 40), Math.floor(al * 0.9 + FP[o7 + 10] * 9)), pl = Math.abs((((c0 * 3.4) % 1) + 1) % 1 - 0.5) > 0.46, kn = ((al * 1.7 + FP[o7 + 10] * 5) % 1 - 0.5) ** 2 + (((c0 * 5) % 1 + 1) % 1 - 0.5) ** 2 < 0.012, k = (pl ? 0.4 : kn ? 0.55 : 0.68 + g * 0.45); R = 94 * k; Gg = 74 * k; B = 58 * k; wet = pl ? 0.1 : 0.8; shin = 20; if (!top && c0 < 0.12) { R *= 0.5; Gg *= 0.62; B *= 0.5; } break; }
        case 29: { const row = Math.floor(wz / 0.72), uu = wx / 0.86 + (row & 1) * 0.5 + ih(row) * 0.3, cl = Math.floor(uu), v = wz / 0.72 - row, u0 = uu - cl, hh = ih(cl, row), gp = !far && (v < 0.06 || u0 < 0.05), pud = sn(wx * 0.9 + 1.3) * sn(wz * 0.7) + sn(wx * 0.31 - wz * 0.43) * 0.6; let k = gp ? 0.4 : 0.66 + hh * 0.4; if (pud > 0.75 && fny > 0.5) { k *= 0.45; nx = sn(wx * 4 + tm * 1.2) * 0.04; nz = sn(wz * 5 - tm) * 0.04; wet = 1.7; shin = 44; } else { wet = gp ? 0 : 0.55; nx = (hh - 0.5) * 0.16; nz = (ih(row, cl) - 0.5) * 0.16; } R = 70 * k; Gg = 70 * k; B = 74 * k; if (FP[o7 + 11]) { const u = (((wx % 3.5) + 3.5) % 3.5) - 1.75, w = (((wz % 3.5) + 3.5) % 3.5) - 1.75, au = u < 0 ? -u : u, aw = w < 0 ? -w : w, lg = FP[o7 + 11] === 1, a = Math.max(0, au - (lg ? 1.05 : 0.45)), b = Math.max(0, aw - (lg ? 0.45 : 1.05)), d = Math.sqrt(a * a + b * b); if (d < 0.7) { const dx1 = wx - cx0, dz1 = wz - cz0, q = 1 - d / 0.7, s = GRAVE_LIGHT * q * q * (gp ? 0.5 : 1) * (0.6 + 0.7 * smooth(36, 3, dx1 * dx1 + dz1 * dz1)); er = 13 * s; eg = 21 * s; eb = 28 * s; } } break; }
        case 32: { const v = tm * 2.5, p = wz - v, e = Math.abs(wx - 15.75), s1 = sn(wx * 2.3 + sn(p * 0.55) * 1.9), s2 = sn(p * 1.15 + sn(wx * 1.1 + p * 0.2) * 2.1), s3 = ih(Math.floor(p * 2.6), Math.floor(wx * 7 + sn(p * 0.8) * 2)), big = sn(wz * 0.5 - tm * 1.1 + wx * 0.25), near = clamp(1 - (wz - 94) / 11, 0, 1), side = e > 11 ? (e - 11) * 0.5 : 0, m = s1 * 0.4 + s2 * 0.45 + big * 0.22; nx = s1 * 0.2 + s2 * 0.08; nz = s2 * 0.22 + big * 0.14; const l = 1 / Math.sqrt(nx * nx + 1 + nz * nz); nx *= l; ny = l; nz *= l; const sw = 0.5 + 0.5 * m; R = 12; Gg = 30; B = 36; er = 2 + sw * 5; eg = 8 + sw * 13; eb = 13 + sw * 18; wet = 2.2; shin = 18; const fo = m + s3 * 0.5 + near * 1.1 + side; if (fo > 0.8) { const k = Math.min(1, (fo - 0.8) * 1.5) * (0.5 + s3 * 0.5); R = 12 + 130 * k; Gg = 30 + 140 * k; B = 36 + 140 * k; er += 26 * k; eg += 34 * k; eb += 40 * k; } break; }
        case 33: { const a = wx * 5, v = wy * 1.3 + tm * 8, s = ih(Math.floor(a + sn(wy * 1.6 + wx) * 0.8), Math.floor(v)) * 0.55 + ih(Math.floor(a * 2.3), Math.floor(v * 0.7 + 3)) * 0.5, k = clamp(0.22 + s * 0.8 + sn(wx * 1.3 + tm * 0.8) * 0.12, 0, 1); R = 34 + 122 * k; Gg = 44 + 128 * k; B = 52 + 130 * k; er = 24 * k; eg = 34 * k; eb = 42 * k; wet = 0.8; shin = 14; break; }
        case 34: R = 5; Gg = 5; B = 7; if (FP[o7 + 10]) { er = 22; eg = 31; eb = 54; } break;
        case 36: { const q = wy - FP[o7 + 7], k = 0.7 + ih(Math.floor(wy * 9), Math.floor(al * 11) + FP[o7 + 10] * 50) * 0.35; R = 62 * k; Gg = 60 * k; B = 64 * k; if (q > 0.18 && q < 1.32) { const g = Math.floor((q - 0.18) / 0.228), gx = Math.floor((Math.abs(al) / 0.13) * 2.4), gy = Math.floor((((q - 0.18) / 0.228) % 1) * 5); if (gx < 2 && gy > 0 && ih(gx + g * 5, gy + FP[o7 + 10] * 60) > 0.42) { const s = wake * (0.75 + 0.25 * Math.sin(tm * 2.4 - q * 4 + FP[o7 + 10] * 9)); er = 235 * s; eg = 104 * s; eb = 24 * s; R *= 0.4; } } break; }
        case 35: {                                            // five lines of writing run from the stones to the mark in the middle
          const row = Math.floor(wz / 0.9), uu = wx / 1.1 + (row & 1) * 0.5, c0 = Math.floor(uu), gp = wz / 0.9 - row < 0.04 || uu - c0 < 0.035, k = (gp ? 0.5 : 0.72) + ih(c0, row) * 0.3; R = 60 * k; Gg = 58 * k; B = 62 * k; wet = gp ? 0 : 0.7; shin = 30;
          const px = wx - FP[o7], pz = wz - FP[o7 + 1], rr = Math.sqrt(px * px + pz * pz); if (rr > 6.9) break; const lw = 0.028 + dep * 0.0035; let on = 0, an = Math.atan2(pz, px) + 1.5708, sc = Math.round(an / 1.25664), fa = an - sc * 1.25664, u1 = rr * Math.cos(fa), v1 = rr * Math.sin(fa);
          if (Math.abs(rr - 6.62) < lw || Math.abs(rr - 2.75) < lw * 1.2 || Math.abs(rr - 3.2) < lw) on = 1; else if (rr > 2.79 && rr < 3.16) { const a = (an / 6.28319) * 60 + 60, g = Math.floor(a), gx = Math.floor((a - g) * 4), gy = Math.floor((rr - 2.8) / 0.075); if (gx < 3 && ih(gx === 2 ? 0 : gx, gy + g * 7) > 0.5) on = 0.85; }
          else if (rr > 3.25 && rr < 5.75 && Math.abs(v1) < 0.36) { if (Math.abs(Math.abs(v1) - 0.33) < lw * 0.8) on = 0.8; else if (Math.abs(v1) < 0.24) { const g = Math.floor(u1 / 0.42), gy = Math.floor((u1 / 0.42 - g) * 6), gx = Math.floor(Math.abs(v1) / 0.08); if (gy < 5 && ih(gx + (((sc % 5) + 5) % 5) * 11, gy + g * 13) > 0.5) on = 1; } }
          else if (rr < 2.72) { for (let m = 0; m < 5 && !on; m++) { const a = m * 1.25664 - 1.5708; if (Math.abs(px * Math.cos(a) + pz * Math.sin(a) - 0.84) < lw) on = 1; } const ex = px / 0.2, ez = pz / 0.72; if (!on) { const e = ex * ex + ez * ez; if (e < 1) on = 1; else if (Math.abs(rr - 0.8) < lw) on = 1; } }
          if (on) { const s = wake * on * (0.62 + 0.38 * Math.sin(rr * 2.2 + tm * 2.6)); er = 255 * s; eg = 112 * s; eb = 26 * s; R *= 0.4; Gg *= 0.4; B *= 0.4; } else { const s = wake * 0.1 * clamp(1.3 - rr / 5, 0, 1); er = 120 * s; eg = 46 * s; eb = 8 * s; } break;
        }
        case 15: {
          const q = al, aq = q < 0 ? -q : q, row = Math.floor(wy / 0.42), uu = q / 0.8 + (row & 1) * 0.5, k = (wy / 0.42 - row < 0.08 || uu - Math.floor(uu) < 0.04 ? 0.55 : 0.8) + ih(Math.floor(uu), row) * 0.25; R = 66 * k; Gg = 70 * k; B = 80 * k;
          const arch = (w, h0, hs) => wy < h0 ? w - aq : w - aq - (wy - h0) * (wy - h0) * hs;         // pointed gothic arch
          const d = arch(1.15, 1.9, 0.5);
          if (d > 0) { if (!open) { R = 40; Gg = 30; B = 28; if (aq < 0.03 || (wy * 2) % 1 < 0.08) { R = Gg = B = 12; } } } else if (d > -0.2) { R *= 1.35; Gg *= 1.35; B *= 1.35; }
          const ry = wy - 7.4, rr = Math.sqrt(q * q + ry * ry);
          if (rr < 1.7) { const an = Math.atan2(ry, q), pet = Math.abs(((an / 0.5236 + 12) % 1) - 0.5); if (rr > 1.55 || Math.abs(rr - 0.75) < 0.06 || pet > 0.44 || rr < 0.12) { R = Gg = B = 22; } else { const s = 0.55 + 0.2 * Math.sin(tm * 1.7 + rr * 4), c = (Math.floor(an / 0.5236 + 12) + (rr > 0.75 ? 1 : 0)) % 3; er = (c === 0 ? 210 : c === 1 ? 60 : 190) * s; eg = (c === 0 ? 40 : c === 1 ? 90 : 130) * s; eb = (c === 0 ? 50 : c === 1 ? 220 : 40) * s; } }
          for (const cx of [-3.4, 3.4]) { const o = Math.abs(q - cx), dd = wy < 4 ? 0.34 - o : 0.34 - o - (wy - 4) ** 2 * 0.8; if (dd > 0 && wy > 2.2) { R = 18; Gg = 22; B = 40; if (dd > 0.05) { er = 30; eg = 34; eb = 66; } } }
          break;
        }
      }
      // the cat's own shadow: your guide for every landing
      if (fny > 0.5 && FM[id] !== 12 && FM[id] !== 32) { const h = cy0 - wy; if (h > -0.15 && h < 6) { const sx = (wx - cx0) / 0.3, sz = (wz - cz0) / 0.3, d = sx * sx + sz * sz; if (d < 1.3) { const m = h > 0.3 ? (d < 1 ? 0.12 : 1) : 0.3 + Math.min(1, d) * 0.7; R *= m; Gg *= m; B *= m; wet *= m; } } }
      const mo = deep ? 0 : Math.max(0, nx * M0[0] + ny * M0[1] + nz * M0[2]);
      const dk = wy < -1.75 ? 0.95 : gl; let lr = (0.18 + (wy < -1.75 ? 0 : mo * 0.22)) * dk + flash * 0.5, lg = (0.22 + (wy < -1.75 ? 0.02 : mo * 0.3)) * dk + flash * 0.55, lb = (0.35 + (wy < -1.75 ? -0.06 : mo * 0.45)) * dk + flash * 0.65, s0 = 0, s1 = 0, s2 = 0;
      if (deep) { const a = 0.8 + ny * 0.2 + Math.max(0, -(nx * dx + ny * dy + nz * dz)) * 0.25; const cold = onRiver ? 1.45 : 1; lr = 0.235 * a * cold; lg = 0.275 * a * cold; lb = 0.37 * a * cold; }         // below, only a breath of blue: enough to guess at a wall
      for (let m = faceMask[id] & LM2; m; m &= m - 1) {
        const o = (31 - Math.clz32(m & -m)) * 7, lx = LA[o] - wx, ly = LA[o + 1] - wy, lz = LA[o + 2] - wz, d2 = lx * lx + ly * ly + lz * lz; if (d2 > 60) continue;
        const di = 1 / (Math.sqrt(d2) + 1e-4), nl = (nx * lx + ny * ly + nz * lz) * di, at = (LA[o + 3] * (1 - d2 * 0.0166667)) / (1 + 0.3 * d2), k = ((nl > 0 ? nl : nl < -0.2 ? 0 : 0.04) + 0.05) * at * 4.6, c0 = LA[o + 4], c1 = LA[o + 5], c2 = LA[o + 6];
        lr += k * c0; lg += k * c1; lb += k * c2;
        if (wet && nl > 0) { const hx = lx * di - dx, hy = ly * di - dy, hz = lz * di - dz, nh = (nx * hx + ny * hy + nz * hz) / Math.sqrt(hx * hx + hy * hy + hz * hz); if (nh > 0.9) { const s = Math.pow(nh, shin) * at * wet * 2.6; s0 += s * c0; s1 += s * c1; s2 += s * c2; } }
      }
      if (wet && !U && !deep) { const hx = MOON[0] - dx, hy = MOON[1] - dy, hz = MOON[2] - dz, nh = (nx * hx + ny * hy + nz * hz) / Math.sqrt(hx * hx + hy * hy + hz * hz); if (nh > 0.9) { const s = Math.pow(nh, shin * 1.5) * 0.36 * wet; s0 += s * 0.5; s1 += s * 0.64; s2 += s * 0.84; } }
      let cr = R * lr + er + s0 * 230, cg = Gg * lg + eg + s1 * 230, cb = B * lb + eb + s2 * 230;
      const FR = deep ? FR1 : FR0, FG = deep ? FG1 : FG0, FB = deep ? FB1 : FB0; let fog = fog0; const gy = deep ? (wy < -21 ? wy + 25.6 : wy < -12 ? wy + 20 : 9) : wy < -2.2 ? wy + 6 : wy; if (gy < 1.1 && dep > 2.5) { fog += smooth(1.1, -0.4, gy) * (0.5 + 0.5 * sn(wx * 0.9 + wz * 0.5 + tm * 0.7) * sn(wz * 0.8 - tm * 0.4)) * 0.36 * smooth(2.5, 8, dep); if (fog > 1) fog = 1; }
      cr += (FR - cr) * fog; cg += (FG - cg) * fog; cb += (FB - cb) * fog; const bb = by | (x & 3);
      li = i; if (er > 60) fine = 1; lR = cr > 255 ? 255 : cr < 0 ? 0 : cr | 0; lG = cg > 255 ? 255 : cg < 0 ? 0 : cg | 0; lB = cb > 255 ? 255 : cb < 0 ? 0 : cb | 0; if (REUSE && !fine && FL[id] < 2) { NOWC[i] = lR | (lG << 8) | (lB << 16); NOWZ[i] = zb[i]; }
      buf[i] = (255 << 24) | (QT[(lB << 4) | bb] << 16) | (QT[(lG << 4) | bb] << 8) | QT[(lR << 4) | bb];
    } }
  }
  function halos() {
    for (const l of halosL) { if (l.dim) continue; const p = [l.x, l.y - (l.soul ? 0.2 : 0.03), l.z], v = view(p); if (v[2] < 0.4) continue; const q = scr(p), k = clamp(1.25 - v[2] / 40, 0, 1) * Math.min(1, l.f); glow(q[0], q[1], clamp((l.soul || l.moss ? 120 : 260) / v[2], 5, 80), [190 * l.c[0], 180 * l.c[1], 160 * l.c[2]], 0.8 * k, q[2] * 1.12); }
    for (const g of fish) if (!g.got && !g.milk) { const p = [g.x, g.y + 0.1, g.z], v = view(p); if (v[2] > 0.5 && v[2] < 22) { const q = scr(p); glow(q[0], q[1], clamp(95 / v[2], 5, 44), [36, 130, 140], 0.6 + 0.2 * Math.sin(time * 3 + g.ph), q[2] * 1.1); } }
  }

  // =====================================================================
  //  THE CATACOMBS OF ST. MEW'S. Straight on from chapter one: the church
  //  door opens on a stair, and the stair goes down under the sewers.
  //  Same letter map as the city, but four times finer: 3.5 x 3.5 metres.
  //  . tunnel   b burial walk   x crypt   R round court
  //  West of the map, five metres deeper, runs the river. There is no way on but the wood it carries.
  // =====================================================================
  const CF = -20, KS = 3.5, KN = 48, CATA = [
    "                                                ", "                                                ",
    "                                                ", "                                                ",
    "                                                ", "                                                ",
    "                                                ", "                                                ",
    "                                                ", "                                                ",
    "                                                ", "                                                ",
    "                                                ", "                                                ",
    "                                                ", "                          xxxx                  ",
    "                          xxxx                  ", "              xxxx        xxxx                  ",
    "              xxxx        xxxx                  ", "              xxxx         .                    ",
    "              xxxx  ..............              ", "                .   .            .              ",
    "            .bbbbbbbb            .              ", "            .       .            .              ",
    "            .       .            .              ", "            .       .            .              ",
    "           xxx      .            .              ", "           xxx      .            .              ",
    "           xxx  .   .            .              ", "                .   .        RRRRRRRRR          ",
    "                .bbb.        RRRRRRRRR          ", "                .   .        RRRRRRRRR          ",
    "                .   .        RRRRRRRRR          ", "                .   .bbbbbbbbRRRRRRRRR          ",
    "                .   .        RRRRRRRRR          ", "                .   .        RRRRRRRRR          ",
    "           .bbbbb   .....    RRRRRRRRR          ", "           .    .   .   .    RRRRRRRRR          ",
    "           ..xx .   .   .        .              ", "           . xx .   .   . xxxx   .              ",
    "           .    ......... xxxx   .              ", "           .    .       . xxxx   .              ",
    "           .bbbbb       .  .     .              ", "                        .bbbbbbbbb              ",
    "                                                ", "                                                ",
    "                                                ", "                                                "];
  const ca = (i, j) => { const c = CATA[j] && CATA[j][i]; return c === " " || !c ? "" : c; }, CEIL = { ".": 3.1, b: 2.8, x: 3.7, g: 3.1 };
  // ---- The graves: every stone tomb in the crypts, hollow, with a lid that can be moved (p38). long: it lies along x. lx, lz, la: where a cat would lie
  // in it, and which way. BEDS: the big ones outside Cinder's room; Tom sleeps in one of those. k: how far the lid has gone, 0..1. side: which way.
  // slide: the one she likes to look behind; its lid only slides, so it never lies in her way. The tomb under her dolls' house is not among them: it stays as it is
  const tombAt = (i, j) => hash(i * 3 + 1, j * 5 + 2), hers = (i, j) => i > 13 && i < 18 && j > 16 && j < 21, GRAVES = [];
  for (let j = 0; j < KN; j++) for (let i = 0; i < KN; i++) if (ca(i, j) === "x" && tombAt(i, j) > 0.35 && !(i === 15 && j === 17)) { const x = (i + 0.5) * KS, z = (j + 0.5) * KS, long = tombAt(i, j) > 0.7, s = hash(j + 5, i) > 0.5 ? 1 : -1, at = i + "," + j; GRAVES.push({ id: "grave:" + i + "-" + j, i, j, x, z, long, bed: tombAt(i, j) > 0.5 && !hers(i, j), lx: x + (long ? s * 0.46 : 0), lz: z + (long ? 0 : s * 0.46), la: (long ? Math.PI / 2 : 0) + (s > 0 ? 0 : Math.PI), room: j < 20 ? "east" : j < 30 ? "south" : i < 20 ? "stair" : "deep", slide: at === "15,19", k: 0, open: false, side: 1, spirit: false, wait: -1, lid: null, ramp: [null, null] }); }
  const BEDS = GRAVES.filter((g) => g.bed);
  // What a lid is to paws and shoulders: a board on top; once it has tipped, a slope against one side
  function setLid(g) {
    if (!g.lid) return; const sl = g.slide ? 0.42 * g.k : 0.5 * Math.min(1, g.k / 0.55), v = g.side * sl, down = !g.slide && g.k > 0.55, put = (s, on, y0, y1) => { s.y0 = on ? y0 : -61; s.y1 = on ? y1 : -60; }; if (g.long) { g.lid.z0 = g.z + v - 0.53; g.lid.z1 = g.z + v + 0.53; } else { g.lid.x0 = g.x + v - 0.53; g.lid.x1 = g.x + v + 0.53; }
    put(g.lid, !down, CF + 0.72, CF + 0.86); [1, -1].forEach((s, q) => put(g.ramp[q], down && g.side === s, CF - 0.1, CF + (s > 0 ? 0.78 : 0.05)));
  }
  const TOM = { st: 0, told: 0, seed: 0, room: "east", grave: null, x: 0, y: CF, z: 0, a: 0, v: 0, ph: 0, vy: 0, amp: 0, run: 0, air: 0, sit: 0, loaf: 0, pawK: 0, crouch: 0, wig: 0, stretch: 0, t: 0, go: 0, hop: null, crumbs: [], said: 0, talkT: 0, ans: 0, hy: 0, b: { blink: 0, next: 2, ear: 0, earNext: 2 } };      // the cat himself: see p37
  const COURT = { x: 33.5 * KS, z: 33.5 * KS, r: 15.75, top: 1.4, r1: 7 };
  if (TEST_REGION) CATA[33] = CATA[33].slice(0, 38) + ".........g";      // test only: a tunnel east from the round court to a gate at the edge of the map
  const RF = 0.48 - 79 * 0.33, RIVER = { x0: 3.5, x1: 28, z0: 91.1, z1: 168, y: RF - 0.35, flow: 2.5, isle: [26, 28, 140.4, 143.1] }, busts = [], skullsIn = [];
  const TORCH = [[15, 36, 3], [16, 35, 0], [12, 24, 1], [15, 22, 2], [20, 24, 0], [17, 18, 0], [20, 32, 1], [18, 40, 2], [11, 38, 1], [13, 42, 2], [14, 38, 0], [12, 28, 2], [26, 33, 3], [22, 33, 2], [18, 30, 3], [24, 38, 0], [26, 20, 3], [28, 15, 3], [33, 24, 0], [28, 43, 2], [28, 41, 2], [33, 41, 1], [20, 37, 1], [16, 31, 1]], torchAt = new Set(TORCH.map((t) => t.join()));
  const torches = [];
  function torch(x, y, z, nx, nz, p = 1) {                         // an iron arm out of the wall, a rag and a flame
    const fx = x + nx * 0.34, fz = z + nz * 0.34; rec(torches, { x: fx, y: y + 0.14, z: fz, k: torches.length }); lampsAll.push({ x: fx + nx * 0.12, y: y + 0.3, z: fz + nz * 0.12, c: [1, 0.5, 0.17], p: 1.15 * p, k: lampsAll.length, fire: true });
    box(Math.min(x, fx) - 0.03, Math.max(x, fx) + 0.03, y - 0.2, y - 0.14, Math.min(z, fz) - 0.03, Math.max(z, fz) + 0.03, 6, { ghost: true }); box(fx - 0.06, fx + 0.06, y - 0.22, y + 0.08, fz - 0.06, fz + 0.06, 5, { ghost: true, seed: 0.4 });
  }
  let churchDoor = null; const setDoor = () => { const o = doorOpen(); churchDoor.y1 = o ? -60 : 3.4; churchDoor.y0 = o ? -61 : 0; };
  const ARCH = (a) => 1.9 + Math.sqrt(Math.max(0, 1.15 - a) * 2);
  const churchFront = (x, n, mat, yTop, zA, zB) => {
    const W0 = 49, f = () => face([n, 0, 0], mat, [x, W0], 0, 1, 0, 14, 13, 0.3), q = (z0, z1, y0, y1) => quad([[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]], f()); q(zA, 47.85, 0, 3.42); q(50.15, zB, 0, 3.42); q(zA, zB, 3.42, yTop);
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { const a = 1.15 - k * 0.2875, b = a - 0.2875; quad([[x, ARCH(a), W0 + s * a], [x, ARCH(b), W0 + s * b], [x, 3.42, W0 + s * b], [x, 3.42, W0 + s * a]], f()); }
  };
  const doorway = () => {                                          // sill, jambs and the underside of the arch
    const W0 = 49; quad([[20.4, 0.48, 47.85], [21, 0.48, 47.85], [21, 0.48, 50.15], [20.4, 0.48, 50.15]], face([0, 1, 0], 29, [0, 0], 1, 0, 0, 1, 1, 0.3));
    for (const s of [-1, 1]) { quad([[20.4, 0.48, W0 + s * 1.15], [21, 0.48, W0 + s * 1.15], [21, 1.9, W0 + s * 1.15], [20.4, 1.9, W0 + s * 1.15]], face([0, 0, -s], 19, [20, 49], 1, 0, 0, 1, 1, 0.3)); for (let k = 0; k < 4; k++) { const a = 1.15 - k * 0.2875, b = a - 0.2875; quad([[20.4, ARCH(a), W0 + s * a], [21, ARCH(a), W0 + s * a], [21, ARCH(b), W0 + s * b], [20.4, ARCH(b), W0 + s * b]], face(norm([0, -1, -s]), 19, [20, 49], 1, 0, 0, 1, 1, 0.3)); } }
  };
  // The city knows the church front, the slab in the arch, and the floor of the first few steps behind it
  function buildChurchDoor() {
    churchFront(21, 1, 15, 13, 42, 56); quad([[21, 0, 47.85], [21, 0, 50.15], [21, 3.42, 50.15], [21, 3.42, 47.85]], face([1, 0, 0], 15, [21, 49], 0, 1, 0, 14, 13, 0, { door: true }));
    churchDoor = solid(20.4, 21, 0, 3.4, 47.85, 50.15); churchDoor.id = "door:church"; solid(7, 15, -3, 18, 42, 56); solid(15, 20.4, -3, 18, 42, 47.25); solid(15, 20.4, -3, 18, 50.75, 56); solid(15, 20.4, 3.6, 18, 47, 51); solid(15, 20.4, -5, -2.22, 47.25, 50.75, 0.5, 0); solid(20.4, 21, -3, 18, 42, 47.85); solid(20.4, 21, -3, 18, 50.15, 56); solid(20.4, 21, 3.42, 18, 47, 51); solid(20.4, 21, -3, 0.48, 47.85, 50.15);
  }
  buildChurchDoor();
  // ----- Everything below is built in the background, a few rows per frame, once the fifth meal is eaten. The slab moves when it is ready
  function* buildCatacombs() {
    layer = 2; const W0 = 49; churchFront(20.4, -1, 28, 4.4, 47.25, 50.75); doorway();
    solid(20.4, 21, -6, 18, 42, 47.85); solid(20.4, 21, -6, 18, 50.15, 56); solid(20.4, 21, 3.42, 18, 47, 51); solid(20.4, 21, -6, 0.48, 47.85, 50.15); solid(21, 36, -3, 0, 36, 62); for (const [k, w] of [[0, 2.4], [1, 1.7], [2, 1]]) solid(21, 21 + w, 0, 0.16 + k * 0.16, 49 - 2.2 + k * 0.3, 49 + 2.2 - k * 0.3);            // a little of the street, so nobody notices the seam
   
    solid(7, 20.4, -9, 18, 42, 47.25); solid(10.5, 20.4, -9, 18, 50.75, 56); solid(-2, 7, -9, 30, 42, 56); solid(7, 20.4, 5, 18, 47, 51);

    // ----- the stair. He walks on a ramp; the eye sees every step
    const stair = (o, dx, dz, n, run, rise, y0) => {               // o: the two ends of the top edge
      for (let k = 0; k < n; k++) { const a = k * run, b = a + run, y = y0 - (k + 1) * rise, P2 = (e, d) => [o[e][0] + dx * d, o[e][1] + dz * d], q = (p, h) => [p[0], h, p[1]]; quad([q(P2(0, a), y), q(P2(1, a), y), q(P2(1, b), y), q(P2(0, b), y)], face([0, 1, 0], 29, [0, 0], 1, 0, 0, 1, 1, 0.3)); quad([q(P2(0, a), y), q(P2(1, a), y), q(P2(1, a), y + rise), q(P2(0, a), y + rise)], face([dx, 0, dz], 28, o[0], dz ? 1 : 0, dx ? 1 : 0, 0, 4, 4, 0.9)); }
    };
    const LY = 0.48 - 15 * 0.33, n2 = 64, r2 = (LY - RF) / n2, ZE = 50.75 + n2 * 0.63; stair([[20.4, 47.25], [20.4, 50.75]], -1, 0, 15, 0.66, 0.33, 0.48); stair([[7, 50.75], [10.5, 50.75]], 0, 1, n2, 0.63, r2, LY);
    solid(10.5, 20.4, -9, LY - 0.1, 47.25, 50.75, 0.5, 0); solid(7, 10.5, -9, LY, 47.25, 50.75); solid(7, 10.5, RF - 3, LY - 0.1, 50.75, ZE, 0, -r2 / 0.63); solid(7, 10.5, RF - 3, RF, ZE - 0.2, 91.2);
    quad([[7, LY, 47.25], [10.5, LY, 47.25], [10.5, LY, 50.75], [7, LY, 50.75]], face([0, 1, 0], 29, [0, 0], 1, 0, 0, 1, 1, 0.3)); quad([[7, RF, ZE], [10.5, RF, ZE], [10.5, RF, 91.1], [7, RF, 91.1]], face([0, 1, 0], 29, [0, 0], 1, 0, 0, 1, 1, 0.3));
    const slab = (a, b, ya, yb, hh, n, o, ax, az) => quad([[a[0], ya - 0.4, a[1]], [b[0], yb - 0.4, b[1]], [b[0], yb + hh, b[1]], [a[0], ya + hh, a[1]]], face(n, 28, o, ax, az, 0, 99, 9, 0.3)), H3 = 3.5;
    slab([10.5, 47.25], [20.4, 47.25], LY, 0.48, H3 + 0.6, [0, 0, 1], [7, 47], 1, 0); slab([10.5, 50.75], [20.4, 50.75], LY, 0.48, H3 + 0.6, [0, 0, -1], [7, 50], 1, 0); slab([7, 47.25], [10.5, 47.25], LY, LY, H3 + 0.6, [0, 0, 1], [7, 47], 1, 0); slab([7, 47.25], [7, 50.75], LY, LY, H3 + 0.6, [1, 0, 0], [7, 47], 0, 1);
    slab([7, 50.75], [7, ZE], LY, RF, H3, [1, 0, 0], [7, 47], 0, 1); slab([10.5, 50.75], [10.5, ZE], LY, RF, H3, [-1, 0, 0], [10, 47], 0, 1); slab([7, ZE], [7, 91.1], RF, RF, H3, [1, 0, 0], [7, 47], 0, 1); slab([10.5, ZE], [10.5, 91.1], RF, RF, H3, [-1, 0, 0], [10, 47], 0, 1);
    const roof3 = (p, n) => quad(p, face(norm(n), 28, [p[0][0], p[0][2]], 1, 0, 0, 9, 9, 0.6)); roof3([[10.5, LY + H3 + 0.4, 47.25], [20.4, 0.48 + H3 + 0.4, 47.25], [20.4, 0.48 + H3 + 0.4, 50.75], [10.5, LY + H3 + 0.4, 50.75]], [0.45, -0.9, 0]); roof3([[7, LY + H3 + 0.4, 47.25], [10.5, LY + H3 + 0.4, 47.25], [10.5, LY + H3 + 0.4, 50.75], [7, LY + H3 + 0.4, 50.75]], [0, -1, 0]);
    roof3([[7, LY + H3, 50.75], [10.5, LY + H3, 50.75], [10.5, RF + H3, ZE], [7, RF + H3, ZE]], [0, -0.9, -0.45]); roof3([[7, RF + H3, ZE], [10.5, RF + H3, ZE], [10.5, RF + H3, 91.1], [7, RF + H3, 91.1]], [0, -1, 0]); 
    quad([[7, LY + H3 - 0.05, 50.75], [10.5, LY + H3 - 0.05, 50.75], [10.5, LY + H3 + 0.6, 50.75], [7, LY + H3 + 0.6, 50.75]], face([0, 0, -1], 28, [7, 47], 1, 0, 0, 9, 9, 0.3));
    for (let k = 0; k < 5; k++) { const x = 10.5 + k * 1.98, y = LY + k * 0.99 + H3; solid(x, x + 1.98, y, 18, 47.25, 50.75); } solid(7, 10.5, LY + H3, 18, 47.25, 50.75);
    for (let k = 0; k < 17; k++) { const z = 50.75 + k * 2.47, y = LY - (k + 1) * 2.47 * r2 / 0.63 + H3 + 0.5; solid(7, 10.5, y, Math.max(y + 1.5, z < 56 ? 18 : -3), z, z + 2.47); }
    solid(5.8, 7, RF - 3, -3, 47, 91.1); solid(10.5, 11.7, RF - 3, -3.05, 50.75, 91.1);
    for (let z = 55.4; z < 90; z += 6.3) { const y = LY - ((z - 50.75) / 0.63) * r2; for (const [x, s] of [[7, 1], [10.5, -1]]) box(Math.min(x, x + s * 0.3), Math.max(x, x + s * 0.3), y - 0.6, y + H3, z - 0.25, z + 0.25, 19, { seed: 0.4 }); box(7, 10.5, y + H3 - 0.55, y + H3 + 0.3, z - 0.25, z + 0.25, 19, { seed: 0.4, ghost: true }); }
    torch(15.4, 0.4, 47.25, 0, 1, 0.95); torch(7, LY + 1.9, 49, 1, 0, 0.8); for (const [z, e, p] of [[60.6, 1, 1], [73.4, 0, 0.95], [85.4, 1, 1]]) torch(e ? 10.5 : 7, LY - ((z - 50.75) / 0.63) * r2 + 1.75, z, e ? -1 : 1, 0, p);

    yield;

    // ----- walls. One stretch at a time, and no two alike: bare rock, a hole with a coffin in it, a shelf with somebody's head, a bust on a bracket
    const panel = (bx, bz, ax, az, N, fl, top, L, kind, r, base = fl) => {
      const pt = (u, y, d) => [bx + ax * u - N[0] * d, y, bz + az * u - N[2] * d], F = (n, ox = 0, oz = 0) => face(n, 28, [ox, oz], ax, az, 0, 99, 9, 0.3), W1 = (u0, u1, y0, y1) => quad([pt(u0, y0, 0), pt(u1, y0, 0), pt(u1, y1, 0), pt(u0, y1, 0)], F(N));
      const B = (u0, u1, y0, y1, d0, d1, mat, o) => { const a = pt(u0, 0, d0), b = pt(u1, 0, d1); box(Math.min(a[0], b[0]), Math.max(a[0], b[0]), y0, y1, Math.min(a[2], b[2]), Math.max(a[2], b[2]), mat, Object.assign({ ghost: true }, o)); }, yaw = Math.atan2(N[0], N[2]);
      const hole = (u0, u1, y0, y1, d) => { W1(0, u0, fl, top); W1(u1, L, fl, top); W1(u0, u1, fl, y0); W1(u0, u1, y1, top); quad([pt(u0, y0, d), pt(u1, y0, d), pt(u1, y1, d), pt(u0, y1, d)], F(N)); quad([pt(u0, y0, 0), pt(u1, y0, 0), pt(u1, y0, d), pt(u0, y0, d)], face([0, 1, 0], 28, [0, 0], 1, 0, 0, 9, 9, 0.3)); quad([pt(u0, y1, 0), pt(u1, y1, 0), pt(u1, y1, d), pt(u0, y1, d)], face([0, -1, 0], 28, [0, 0], 1, 0, 0, 9, 9, 0.3)); for (const [u, s] of [[u0, 1], [u1, -1]]) quad([pt(u, y0, 0), pt(u, y0, d), pt(u, y1, d), pt(u, y1, 0)], face([ax * s, 0, az * s], 28, [0, 0], Math.abs(az), Math.abs(ax), 0, 9, 9, 0.3)); };
      const skull = (u, y, d, t, s = 0.15) => { const p = pt(u, y, d); rec(skullsIn, { x: p[0], y: p[1], z: p[2], yaw: yaw + t, s, w: null }); };
      if (kind === "coffin") { const a = 0.35 + r * 0.5, b = a + 2.15, y = base + 0.5 + r * 0.3; hole(a, b, y, y + 0.82, 0.8); B(a + 0.14, b - 0.16, y, y + 0.4, 0.12, 0.7, 31, { seed: 0.4 }); B(a + 0.08, b - 0.1, y + 0.4, y + 0.47, 0.05 + r * 0.1, 0.74, 31, { seed: 0.6 }); if (r > 0.5) skull(a + 0.45, y + 0.6, 0.3, 0.5 - r); }
      else if (kind === "shelf") { const n = 1 + Math.floor(r * 3), w = 0.3 + n * 0.17, c = L / 2 + (r - 0.5) * 0.9, y = base + 1.0 + r * 0.3; hole(c - w, c + w, y, y + 0.6, 0.42); for (let k = 0; k < n; k++) skull(c + (k - (n - 1) / 2) * 0.35, y + 0.145, 0.2 + 0.07 * (k & 1), (hash(k, bx + bz) - 0.5) * 1.1, 0.14 + hash(bz, k) * 0.02); }
      else if (kind === "slab") { const a = 0.7 + r * 0.8; W1(0, L, fl, top); B(a, a + 1.25, base, base + 2.05, -0.16, 0, 19, { seed: 0.4 }); B(a + 0.14, a + 1.11, base + 0.2, base + 1.85, -0.2, -0.16, 19, { seed: 0.6 }); const p = pt(a + 0.62, 0, -0.1); solid(p[0] - 0.62 * ax - 0.1 * az, p[0] + 0.62 * ax + 0.1 * az, base - 1, base + 2.05, p[2] - 0.62 * az - 0.1 * ax, p[2] + 0.62 * az + 0.1 * ax); }
      else if (kind === "stand") { const a = 0.9 + r * 0.9; W1(0, L, fl, top); B(a, a + 0.75, base, base + 1.95, -0.42, -0.04, 31, { seed: 0.5 }); B(a - 0.06, a + 0.81, base, base + 2, -0.48, -0.42, 31, { seed: 0.7 }); const p = pt(a + 0.37, 0, -0.24); solid(p[0] - 0.4 * ax - 0.24 * az, p[0] + 0.4 * ax + 0.24 * az, base - 1, base + 2, p[2] - 0.4 * az - 0.24 * ax, p[2] + 0.4 * az + 0.24 * ax); }
      else { W1(0, L, fl, top); if (kind === "bust") { const c = L / 2, y = base + 1.12 + r * 0.25; B(c - 0.3, c + 0.3, y - 0.14, y, -0.5, 0, 19, { seed: 0.4 }); B(c - 0.2, c + 0.2, y - 0.4, y - 0.14, -0.3, 0, 19, { seed: 0.6 }); const p = pt(c, y, -0.25); rec(busts, { x: p[0], y: p[1], z: p[2], base: yaw, a: 0, tilt: 0, n: busts.length, seen: false, t: 0, gl: 0, id: "bust:" + busts.length }); } }
    };

    // ----- the tunnels
    const rows = [];                                               // openings in the round wall
    for (let j = 0; j < KN; j++) { yield; for (let i = 0; i < KN; i++) {
      const c = ca(i, j); if (!c || c === "R") continue; const x0 = i * KS, z0 = j * KS, x1 = x0 + KS, z1 = z0 + KS, fl = CF, h = CEIL[c], top = CF + h, r = hash(i * 3 + 1, j * 5 + 2), wx = !!(ca(i + 1, j) && ca(i - 1, j) && !ca(i, j - 1) && !ca(i, j + 1)), wz = !!(ca(i, j + 1) && ca(i, j - 1) && !ca(i - 1, j) && !ca(i + 1, j));
      const grave0 = c === "x" && GRAVES.find((q) => q.i === i && q.j === j); quad([[x0, fl, z0], [x1, fl, z0], [x1, fl, z1], [x0, fl, z1]], face([0, 1, 0], 29, [0, 0], 1, 0, 0, 1, 1, r, { h1: grave0 ? (grave0.long ? 1 : 2) : 0 })); solid(x0, x1, CF - 3, fl, z0, z1);
      quad([[x0, top, z0], [x1, top, z0], [x1, top, z1], [x0, top, z1]], face([0, -1, 0], 28, [x0, z0], 1, 0, 0, KS, KS, 0.6)); solid(x0, x1, top, top + 1.4, z0, z1);
      for (const [nx, nz, ax, az] of SIDES) {
        const n = ca(i + nx, j + nz), bx = x0 + (nx > 0 ? KS : 0), bz = z0 + (nz > 0 ? KS : 0), N = [-nx, 0, -nz], stairs = i === 11 && j === 40 && nx < 0;
        if (n === "R") { rows.push([nx, nz]); continue; } if (stairs) continue; if (c === "g" && nx > 0) { solid(x1, x1 + KS, CF - 3, CF, z0, z1); solid(x1, x1 + KS, top, top + 1.4, z0, z1); solid(x1, x1 + KS, CF - 1, CF + 8, z0 - 0.6, z0); solid(x1, x1 + KS, CF - 1, CF + 8, z1, z1 + 0.6); continue; }      // the gate: open to the east, the floor runs on into the next region
        if (!n) {
          const u = hash(i * 2.3 + nx * 5 + 1, j * 3.1 + nz * 7), rib = (wx || wz) && c !== "x" && (i + j) % 2 === 0, k4 = SIDES.findIndex((q) => q[0] === nx && q[1] === nz), q = rib || torchAt.has([i, j, k4].join()) ? 1 : u * (c === "b" ? 0.62 : c === "x" ? 0.72 : 1);
          panel(bx, bz, ax, az, N, fl, top, KS, q < 0.17 ? "coffin" : q < 0.29 ? "shelf" : q < 0.36 ? "stand" : q < 0.43 ? "slab" : q < 0.53 ? "bust" : "", hash(j + nx, i + nz)); solid(bx + (nx < 0 ? -0.6 : 0), bx + ax * KS + (nx > 0 ? 0.6 : 0), CF - 2, top + 0.5, bz + (nz < 0 ? -0.6 : 0), bz + az * KS + (nz > 0 ? 0.6 : 0));
          const cv = 0.6, v = (a, y, d) => [bx + ax * a - nx * d, y, bz + az * a - nz * d]; quad([v(0, top - cv, 0), v(KS, top - cv, 0), v(KS, top, cv), v(0, top, cv)], face(norm([-nx, -1, -nz]), 28, [bx, bz], ax, az, 0, KS, 2, 0.6));
        } else { if (CEIL[n] < h - 0.05) { plainWall(bx, bz, bx + ax * KS, bz + az * KS, CF + CEIL[n], top, N, 28, 0.3); } }
      }
      // ribs of dressed stone where a tunnel runs straight
      if ((wx || wz) && c !== "x" && (i + j) % 2 === 0) { const m = wx ? x0 + KS / 2 : z0 + KS / 2, B = (a, b, y0, y1, ghost) => (wx ? box(m - 0.22, m + 0.22, y0, y1, z0 + a, z0 + b, 19, { seed: 0.4, ghost }) : box(x0 + a, x0 + b, y0, y1, m - 0.22, m + 0.22, 19, { seed: 0.4, ghost })); B(0, 0.3, CF, top); B(KS - 0.3, KS, CF, top); B(0, KS, top - 0.5, top, true); B(0.3, 0.62, top - 0.95, top - 0.5, true); B(KS - 0.62, KS - 0.3, top - 0.95, top - 0.5, true); }
      // what people leave behind
      const gr = grave0;
      if (c === "x" && r > 0.35 && !gr) { const X = x0 + KS / 2, Z = z0 + KS / 2; box(X - 1.05, X + 1.05, CF, CF + 0.72, Z - 0.45, Z + 0.45, 19, { seed: 0.4 }); box(X - 0.85, X + 1.41, CF + 0.72, CF + 0.86, Z - 0.53, Z + 0.53, 19, { seed: 0.6 }); }      // her dolls' house stands on this
      if (gr) {                                                    // four stone sides and a floor. The lid is drawn where it happens to be (drawLids)
        const X = gr.x, Z = gr.z, B = (u0, u1, v0, v1, y0, y1, sd) => (gr.long ? box(X + u0, X + u1, CF + y0, CF + y1, Z + v0, Z + v1, 37, { seed: sd }) : box(X + v0, X + v1, CF + y0, CF + y1, Z + u0, Z + u1, 37, { seed: sd })), S = (v0, v1, sl) => (gr.long ? solid(X - 1.13, X + 1.13, 0, 0, Z + v0, Z + v1, 0, sl) : solid(X + v0, X + v1, 0, 0, Z - 1.13, Z + 1.13, sl, 0)); B(-1.05, 1.05, -0.45, -0.35, 0, 0.72, 0.4); B(-1.05, 1.05, 0.35, 0.45, 0, 0.72, 0.4); B(-1.05, -0.95, -0.35, 0.35, 0, 0.72, 0.4); B(0.95, 1.05, -0.35, 0.35, 0, 0.72, 0.4); B(-0.95, 0.95, -0.35, 0.35, 0, 0.09, 0.7);
        gr.lid = S(-0.53, 0.53, 0); gr.ramp = [S(0.45, 1.2, -0.97), S(-1.2, -0.45, 0.97)]; setLid(gr);
      }
      if (c === "b" && r > 0.55 && (wx || wz)) { const g = r > 0.78 ? 1 : -1; for (let k = 0; k < 2; k++) { const u = 0.5 + k * 1.3 + hash(k, i) * 0.9, w = KS / 2 + g * (KS / 2 - 0.24 - hash(i, k) * 0.22), q = 0.14; rec(skullsIn, { x: x0 + (wx ? u : w), y: CF + q * 0.92, z: z0 + (wx ? w : u), yaw: hash(k + i, j) * 6.28, s: q, w: null }); } }
    } }
    yield;
    // ----- torches: a few, with real darkness between them
    for (const [i, j, k] of TORCH) {
      const [nx, nz, ax, az] = SIDES[k]; if (!ca(i, j) || ca(i + nx, j + nz)) { console.warn("torch in the air", i, j, k); continue; } const u = KS * 0.5 + ((i + j) % 2 ? 0 : 0.85); torch(i * KS + (nx > 0 ? KS : 0) + ax * u, CF + 1.75, j * KS + (nz > 0 ? KS : 0) + az * u, -nx, -nz, hash(i, j) > 0.5 ? 1 : 0.8);
    }

    yield;
    // ----- the river. It comes out of the north wall as if London were leaking, and it does not stop
    { const { x0, x1, z0, z1, y: RW } = RIVER, SP = RF + 5.5, VX = [3.5, 6.5, 11, 15.75, 20.5, 25, 28], VY = [5.5, 8, 9.4, 9.9, 9.4, 8, 5.5].map((v) => RF + v), Q = (p, n, mat, o = [0, 0], ax = 1, az = 0, sd = 0.3) => quad(p, face(norm(n), mat, o, ax, az, 0, 9, 9, sd)), low = RW - 1.1;
      solid(x0, x1, RF - 9, RW - 0.42, z0 - 1, z1 + 4); for (let z = z0; z < z1 - 4; z += 7) Q([[x0, RW, z], [x1, RW, z], [x1, RW, Math.min(z + 7, z1 - 3)], [x0, RW, Math.min(z + 7, z1 - 3)]], [0, 1, 0], 32);
      // the landing at the foot of the stair
      Q([[x0, RF, z0], [12.5, RF, z0], [12.5, RF, 96.4], [x0, RF, 96.4]], [0, 1, 0], 29); Q([[x0, low, 96.4], [12.5, low, 96.4], [12.5, RF, 96.4], [x0, RF, 96.4]], [0, 0, 1], 28); Q([[12.5, low, z0], [12.5, low, 96.4], [12.5, RF, 96.4], [12.5, RF, z0]], [1, 0, 0], 28, [0, 0], 0, 1); solid(x0, 12.5, RF - 5, RF, z0 - 1, 96.4);
      box(12, 12.5, RF, RF + 0.75, 95.9, 96.4, 19, { seed: 0.4 }); box(5, 6.1, RF, RF + 0.7, 92, 93, 10);
      // north wall: the stair's doorway, and the mouth
      const Wn = (a, b, y0, y1) => Q([[a, y0, z0], [b, y0, z0], [b, y1, z0], [a, y1, z0]], [0, 0, 1], 28); Wn(x0, 7, low, SP); Wn(7, 10.5, RF + 3.45, SP); Wn(10.5, 13.5, low, SP); Wn(27, x1, low, SP); Wn(13.5, 27, low, RF + 2.6); Q([[13.5, RF + 2.6, z0 - 1.2], [27, RF + 2.6, z0 - 1.2], [27, SP, z0 - 1.2], [13.5, SP, z0 - 1.2]], [0, 0, 1], 34); Q(VX.map((x, k) => [x, VY[k], z0]), [0, 0, 1], 28);
      solid(x0 - 1, 7, RF - 5, RF + 10, z0 - 0.6, z0); solid(10.5, x1 + 1, RF - 5, RF + 10, z0 - 0.6, z0); for (const x of [13.5, 17.9, 22.4, 26.8]) box(x - 0.35, x + 0.35, RF + 2.3, SP + 0.2, z0 - 0.5, z0 + 0.35, 19, { seed: 0.4, ghost: true });
      let p = [z0 - 0.9, RF + 4.6]; for (let k = 1; k <= 7; k++) { const t = k / 7, q = [z0 - 0.9 + t * 3.9, RF + 4.6 - t * t * 5.05]; Q([[13.8, p[1], p[0]], [26.7, p[1], p[0]], [26.9 + t * 0.2, q[1], q[0]], [13.6 - t * 0.2, q[1], q[0]]], [0, q[0] - p[0], p[1] - q[1]], 33, [20, z0]); p = q; }
      yield;
      // the long walls, the vault, and the great ribs that carry it
      for (let j = 26; j < 48; j++) { const z = j * KS, L = Math.min(KS, z1 - z); if (z < z0 - 1) continue; const h = hash(j, 91), dec = j < 28 || j % 4 === 2 ? "" : h < 0.3 ? "coffin" : h < 0.48 ? "shelf" : h < 0.62 ? "bust" : ""; panel(x0, z, 0, 1, [1, 0, 0], low, SP, KS, dec, hash(j, 7), RF + 0.35); if (j !== 40) { const g = hash(j, 37); panel(x1, z, 0, 1, [-1, 0, 0], low, SP, KS, j % 4 === 2 || j < 28 ? "" : g < 0.32 ? "coffin" : g < 0.5 ? "shelf" : j === 39 || j === 41 || g > 0.86 ? "bust" : "", hash(j, 17), RF + 0.35); } else Q([[x1, RF + 3.1, z], [x1, RF + 3.1, z + KS], [x1, SP, z + KS], [x1, SP, z]], [-1, 0, 0], 28, [0, 0], 0, 1); }
      Q([[x1, low, 140], [x1, low, 143.5], [x1, RF, 143.5], [x1, RF, 140]], [-1, 0, 0], 28, [0, 0], 0, 1); solid(x0 - 0.6, x0, RF - 5, RF + 10, z0 - 1, z1 + 2); solid(x1, x1 + 0.6, RF - 5, RF + 10, z0 - 1, 140); solid(x1, x1 + 0.6, RF - 5, RF + 10, 143.5, z1 + 2); solid(x1, x1 + 0.6, RF + 3.1, RF + 10, 139, 145); solid(x0, x1, RF + 9.2, RF + 12, z0 - 1, z1 + 2);
      for (let z = z0; z < z1; z += 7) for (let k = 0; k < 6; k++) { const b = Math.min(z + 7, z1); Q([[VX[k], VY[k], z], [VX[k + 1], VY[k + 1], z], [VX[k + 1], VY[k + 1], b], [VX[k], VY[k], b]], [VY[k + 1] - VY[k], -(VX[k + 1] - VX[k]), 0], 28); }
      for (const z of [99.5, 113.5, 127.5, 155.5]) { for (const x of [x0, x1 - 0.6]) box(x, x + 0.6, low, SP + 0.3, z - 0.55, z + 0.55, 19, { seed: 0.4, ghost: true }); for (let k = 0; k < 6; k++) { const A = [VX[k], VY[k] - 0.55], B = [VX[k + 1], VY[k + 1] - 0.55]; Q([[A[0], A[1], z - 0.5], [B[0], B[1], z - 0.5], [B[0], B[1], z + 0.5], [A[0], A[1], z + 0.5]], [B[1] - A[1], -(B[0] - A[0]), 0], 19, [0, 0], 1, 0, 0.4); for (const s of [-1, 1]) Q([[A[0], A[1], z + s * 0.5], [B[0], B[1], z + s * 0.5], [B[0], VY[k + 1] + 0.1, z + s * 0.5], [A[0], VY[k] + 0.1, z + s * 0.5]], [0, 0, s], 19, [0, 0], 1, 0, 0.4); } }
      // piers standing in the water between the lanes of driftwood
      for (const [x, z, h] of [[15.8, 106, 10], [19, 117, 10], [22.2, 127, 10], [15.8, 134, 10], [19, 147, 10]]) { box(x - 0.42, x + 0.42, low, RF + h, z - 0.42, z + 0.42, 19, { seed: 0.4 }); box(x - 0.62, x + 0.62, low, RW - 0.22, z - 0.62, z + 0.62, 19, { seed: 0.6 }); }
      Q([[x0, RW - 2, z1 - 2.5], [x1, RW - 2, z1 - 2.5], [x1, RF + 10, z1 - 2.5], [x0, RF + 10, z1 - 2.5]], [0, 0, -1], 34);
      yield;
      // the only dry stone for forty metres, and the painted stair behind it
      const [a, b, c, d] = RIVER.isle; box(a, b, low, RF, c, d, 19, { seed: 0.4 }); box(a, a + 0.28, RF, RF + 0.2, c + 0.4, c + 0.95, 19, { seed: 0.6, ghost: true });
      const n3 = 17, rise = (CF - RF) / n3, run = 10.5 / n3, S2 = rise / run, H = 3.1; stair([[38.5, 140], [38.5, 143.5]], -1, 0, n3, run, rise, CF); solid(28, 38.5, RF - 5, RF - 0.05, 140, 143.5, S2, 0); solid(28, 38.6, RF - 5, CF + 4, 139.4, 140); solid(28, 38.6, RF - 5, CF + 4, 143.5, 144.1);
      for (const [z, s] of [[140, 1], [143.5, -1]]) for (let k = 0; k < 3; k++) { const u = 28 + k * 3.5, v = u + 3.5, yu = RF + (u - 28) * S2, yv = RF + (v - 28) * S2; quad([[u, yu - 0.4, z], [v, yv - 0.4, z], [v, yv + H, z], [u, yu + H, z]], face([0, 0, s], 30, [28, z], 1, 0, RF, 10.5, S2, z > 141 ? 0.8 : 0.2)); }
      Q([[28, RF + H, 140], [38.5, CF + H, 140], [38.5, CF + H, 143.5], [28, RF + H, 143.5]], [S2, -1, 0], 28); for (let k = 0; k < 5; k++) solid(28 + k * 2.1, 30.1 + k * 2.1, RF + H + k * 2.1 * S2 + 0.2, RF + H + k * 2.1 * S2 + 2, 140, 143.5);
      torch(28, RF + 1.95, 139.5, -1, 0, 1.1); torch(28, RF + 1.95, 144, -1, 0, 1.1); torch(33.4, RF + (33.4 - 28) * S2 + 1.8, 143.5, 0, -1, 1); torch(3.5, RF + 1.8, 94.6, 1, 0, 1); torch(12.1, RF + 2, z0, 0, 1, 0.95); torch(28, RF + 2.2, 111.4, -1, 0, 1); torch(3.5, RF + 2.2, 121.4, 1, 0, 1); torch(28, RF + 2.2, 129.6, -1, 0, 0.9); torch(3.5, RF + 2.2, 141.6, 1, 0, 0.9); }

    yield;
    // ----- the round court
    { const { x: X, z: Z, r: A } = COURT, NF = 24, R0 = A / Math.cos(Math.PI / NF), V = (k, r, y) => { const a = ((k + 0.5) / NF) * Math.PI * 2; return [X + Math.cos(a) * r, y, Z + Math.sin(a) * r]; }, open = new Set(rows.map(([nx, nz]) => (nx > 0 ? NF / 2 : nx < 0 ? 0 : nz > 0 ? (NF * 3) / 4 : NF / 4))), L = 2 * R0 * Math.sin(Math.PI / NF);
      quad(Array.from({ length: NF }, (_, k) => V(k, R0, CF)), face([0, 1, 0], 29, [0, 0], 1, 0, 0, 1, 1, 0.2)); solid(X - A - 0.6, X + A + 0.6, CF - 3, CF, Z - A - 0.6, Z + A + 0.6);
      for (let k = 0; k < NF; k++) { const a = (k / NF) * Math.PI * 2, n = [-Math.cos(a), 0, -Math.sin(a)], P0 = V(k - 1, R0, 0), P1 = V(k, R0, 0), T = [(P1[0] - P0[0]) / L, (P1[2] - P0[2]) / L], mat = 28, W1 = (u0, u1, y0, y1, m) => quad([[P0[0] + T[0] * u0, y0, P0[2] + T[1] * u0], [P0[0] + T[0] * u1, y0, P0[2] + T[1] * u1], [P0[0] + T[0] * u1, y1, P0[2] + T[1] * u1], [P0[0] + T[0] * u0, y1, P0[2] + T[1] * u0]], face(n, m, [P0[0], P0[2]], T[0], T[1], CF, L, 6, hash(k, 3)));
        if (open.has(k)) { const e = (L - KS) / 2; W1(0, e, CF, CF + 3.1, 28); W1(L - e, L, CF, CF + 3.1, 28); W1(0, L, CF + 3.1, CF + 6, 28); } else { W1(0, L, CF, CF + 6, mat); if (k % 4 === 2) { const c = [X + Math.cos(a) * (A - 0.28), Z + Math.sin(a) * (A - 0.28)], y = CF + 1.5; box(c[0] - 0.42, c[0] + 0.42, CF, y, c[1] - 0.42, c[1] + 0.42, 19, { seed: 0.4 }); rec(busts, { x: c[0], y, z: c[1], base: Math.atan2(n[0], n[2]), a: 0, tilt: 0, n: busts.length, seen: false, t: 0, gl: 0, id: "bust:" + busts.length }); } }
        quad([V(k - 1, R0, CF + 6), V(k, R0, CF + 6), V(k, 9, CF + 8.3), V(k - 1, 9, CF + 8.3)], face(norm([n[0] * 0.35, -0.94, n[2] * 0.35]), 28, [X, Z], T[0], T[1], 0, 9, 9, 0.6)); }
      quad(Array.from({ length: NF }, (_, k) => V(k, 9, CF + 8.3)), face([0, -1, 0], 34, [X, Z], 1, 0, 0, 1, 1, 0)); yield;
      for (let d = -A; d < A; d += 0.7) { const q = Math.min(Math.abs(d), Math.abs(d + 0.7)), e = Math.max(1.75, Math.sqrt(Math.max(0, R0 * R0 - q * q)) - 0.05); for (const s of [-1, 1]) { if (s < 0 && open.has(NF / 2) && d + 0.35 > -1.75 && d + 0.35 < 1.75) continue; if (s > 0 && open.has(0) && Math.abs(d + 0.35) < 1.75) continue; const a = X + s * e, b = X + s * (A + 0.7); solid(Math.min(a, b), Math.max(a, b), CF - 1, CF + 8, Z + d, Z + d + 0.7); } }
      for (const s of [-1, 1]) if (!open.has(s < 0 ? (NF * 3) / 4 : NF / 4)) solid(X - 3, X + 3, CF - 1, CF + 8, Z + s * A + (s < 0 ? -0.6 : 0), Z + s * A + (s < 0 ? 0 : 0.6));
      // five broad rings of steps up to the floor with the writing on it
      for (let q = 0; q < 5; q++) { const r = 8.9 - q * 0.5, y = CF + (q + 1) * 0.28, N2 = 30, U = (k) => [X + Math.cos((k / N2) * Math.PI * 2) * r, Z + Math.sin((k / N2) * Math.PI * 2) * r]; for (let k = 0; k < N2; k++) { const a = U(k), b = U(k + 1), m = ((k + 0.5) / N2) * Math.PI * 2; quad([[a[0], y - 0.28, a[1]], [b[0], y - 0.28, b[1]], [b[0], y, b[1]], [a[0], y, a[1]]], face([Math.cos(m), 0, Math.sin(m)], 19, a, -Math.sin(m), Math.cos(m), 0, 2, 1, 0.4)); }
        quad(Array.from({ length: N2 }, (_, k) => { const u = U(k); return [u[0], y, u[1]]; }), face([0, 1, 0], q === 4 ? 35 : 29, [q === 4 ? X : 0, q === 4 ? Z : 0], 1, 0, 0, 1, 1, 0.4)); solid(X - r, X + r, CF - 1, y, Z - r, Z + r).cyl = [X, Z, r]; }
      // five standing stones: the anchors
      for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k * Math.PI * 2) / 5, c = [X + Math.cos(a) * 6.15, Z + Math.sin(a) * 6.15], y = CF + COURT.top, w = 0.3, t = 0.17, hh = 1.5, S = [[-1, -1], [1, -1], [1, 1], [-1, 1]], u = [Math.cos(a), Math.sin(a)], pt = (s, e, yy) => [c[0] + (u[0] * s[0] - u[1] * s[1]) * e, yy, c[1] + (u[1] * s[0] + u[0] * s[1]) * e];
        S.forEach((s, q) => { const s2 = S[(q + 1) % 4], m = [(s[0] + s2[0]) / 2, (s[1] + s2[1]) / 2]; const n = [u[0] * m[0] - u[1] * m[1], 0.09, u[1] * m[0] + u[0] * m[1]], e0 = pt(s, w, 0); quad([pt(s, w, y), pt(s2, w, y), pt(s2, t, y + hh), pt(s, t, y + hh)], face(norm(n), 36, [(pt(s, w, 0)[0] + pt(s2, w, 0)[0]) / 2, (pt(s, w, 0)[2] + pt(s2, w, 0)[2]) / 2], (pt(s2, w, 0)[0] - e0[0]) / (2 * w), (pt(s2, w, 0)[2] - e0[2]) / (2 * w), y, 1, hh, k / 5)); }); quad(S.map((s) => pt(s, t, y + hh)), face([0, 1, 0], 19, c, 1, 0, 0, 1, 1, 0.4)); solid(c[0] - 0.26, c[0] + 0.26, y, y + hh, c[1] - 0.26, c[1] + 0.26); rec(torches, { x: c[0], y: y + hh + 0.06, z: c[1], k: 50 + k, small: true });
        const g = [X + Math.cos(a + 0.63) * 12.2, Z + Math.sin(a + 0.63) * 12.2]; box(g[0] - 0.55, g[0] + 0.55, CF, CF + 7.6, g[1] - 0.55, g[1] + 0.55, 19, { seed: 0.4 }); box(g[0] - 0.75, g[0] + 0.75, CF, CF + 0.5, g[1] - 0.75, g[1] + 0.75, 19, { seed: 0.6 }); if (k !== 1 && k !== 3) { const b = a + 0.63, hx = Math.abs(Math.cos(b)) > Math.abs(Math.sin(b)), nx = hx ? -Math.sign(Math.cos(b)) : 0, nz = hx ? 0 : -Math.sign(Math.sin(b)); torch(g[0] + nx * 0.55, CF + 2, g[1] + nz * 0.55, nx, nz, 0.75); } } }
    for (const c of checks) if (c.y < -12) { box(c.lx - 0.16, c.lx + 0.16, c.y, c.y + 0.22, c.lz - 0.16, c.lz + 0.16, 19, { ghost: true }); box(c.lx - 0.09, c.lx + 0.09, c.y + 0.22, c.y + 0.46, c.lz - 0.09, c.lz + 0.09, 6, { ghost: true }); }
    roomSolids();
    layer = 0; makeGrid(CAT); WORLDS[1].top = WORLDS[1].statics.filter((s) => s.p.some((q) => q[1] > -9 && q[2] < 62 && q[0] < 21)); WORLDS[1].built = true;
  }
  // ---- THE TEST VAULT (only with ?test-region in the address). An empty room past the gate east of the round court, a region of its own:
  // its own walls and lamps, built when he nears the gate and dropped again when he has gone. Nothing to find in it
  function* buildVault() {
    const T = CF, W0 = 115.5, W1 = 119, H1 = 3.1, H2 = 4.2, RX0 = 175, RX1 = 196, RZ0 = 108.5, RZ1 = 126, tile = (x0, x1, z0, z1, y, up, r) => quad(up ? [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]] : [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], up ? face([0, 1, 0], 29, [0, 0], 1, 0, 0, 1, 1, r) : face([0, -1, 0], 28, [x0, z0], 1, 0, 0, KS, KS, 0.6));
    const wallX = (x0, x1, z, y1, n) => { for (let x = x0; x < x1 - 0.01; x += KS) plainWall(x, z, Math.min(x + KS, x1), z, T, T + y1, [0, 0, n], 28, 0.3); solid(x0, x1, T - 1, T + 8, n > 0 ? z - 0.6 : z, n > 0 ? z : z + 0.6); };
    const wallZ = (z0, z1, x, y1, n) => { for (let z = z0; z < z1 - 0.01; z += KS) plainWall(x, z, x, Math.min(z + KS, z1), T, T + y1, [n, 0, 0], 28, 0.3); solid(n > 0 ? x - 0.6 : x, n > 0 ? x : x + 0.6, T - 1, T + 8, z0, z1); };
    solid(164.5, 168, T - 3, T, W0, W1); solid(164.5, 168, T + H1, T + H1 + 1.4, W0, W1); solid(164.5, 168, T - 1, T + 8, W0 - 0.6, W0); solid(164.5, 168, T - 1, T + 8, W1, W1 + 0.6);      // the last step of the catacombs, to stand on while he crosses
    for (let x = 168; x < RX0; x += KS) { tile(x, x + KS, W0, W1, T, true, hash(x, 3)); tile(x, x + KS, W0, W1, T + H1, false); }
    solid(168, RX0, T - 3, T, W0, W1); solid(168, RX0, T + H1, T + H1 + 1.4, W0, W1); wallX(168, RX0, W0, H1, 1); wallX(168, RX0, W1, H1, -1); yield;
    for (let z = RZ0; z < RZ1 - 0.01; z += KS) for (let x = RX0; x < RX1 - 0.01; x += KS) { tile(x, x + KS, z, Math.min(z + KS, RZ1), T, true, hash(x, z)); tile(x, x + KS, z, Math.min(z + KS, RZ1), T + H2, false); }
    solid(RX0, RX1, T - 3, T, RZ0, RZ1); solid(RX0, RX1, T + H2, T + H2 + 1.4, RZ0, RZ1); yield;
    wallX(RX0, RX1, RZ0, H2, 1); wallX(RX0, RX1, RZ1, H2, -1); wallZ(RZ0, RZ1, RX1, H2, -1); wallZ(RZ0, W0, RX0, H2, 1); wallZ(W1, RZ1, RX0, H2, 1);
    plainWall(RX0, W0, RX0, W1, T + H1, T + H2, [1, 0, 0], 28, 0.3); yield;
    torch(RX1, T + 1.75, 113, -1, 0); torch(RX1, T + 1.75, 121.5, -1, 0); torch(182, T + 1.75, RZ0, 0, 1); torch(182, T + 1.75, RZ1, 0, -1);
    for (const l of lampsAll) l.low = true;
  }
  // Names and places only: the save file and the map of soul lamps need to know them from the start
  { const lampAt = (name, x, z, a, lx, lz, y = CF) => checks.push({ x, y, z, a, name, lit: false, lx, ly: y, lz, region: CAT, id: "lamp:" + slug(name) }); lampAt("THE LANDING", 8, 93.4, 0, 6.8, 92, RF); checks[checks.length - 1].r = 6; lampAt("THE PAINTED STAIR", 40.2, 141.7, 0, 39.3, 143, CF); lampAt("THE BURIAL WALK", 63, 106.8, Math.PI / 2, 62, 105.8); lampAt("THE ROUND COURT", 95.4, 117.25, Math.PI / 2, 96, 118.5);
  for (const [x, z] of [[40, 133], [44, 95], [57, 125], [44, 148], [66, 78], [88, 117], [100, 150], [54, 64]]) rats.push({ hx: x, hz: z, x, z, y: CF, tx: x, tz: z, t: 0, hid: 0, v: 0, ang: 0, id: "rat:cata-" + (rats.length + 1) });
  const hint = (x, z, r, t, y = CF) => hints.push({ x, z, r, y, t, id: "hint:cata-" + (hints.filter((h) => h.id.startsWith("hint:cata")).length + 1) }); hint(8.75, 60, 7, "FIVE SMALL SHADOWS STAY ON THE STEP. HE GOES DOWN ALONE.", -9.5); hint(9, 94.5, 3.5, "THE THAMES FOUND A WAY IN. WOOD FLOATS. CATS DO NOT.", RF); hint(34, 141.7, 4, "SOMEBODY PAINTED THE WAY UP, LONG AGO. THE CAT IN THE PICTURE HAS NO SHADOW.", RF + 3); hint(50, 106, 3, "STONE FACES. THEY WERE LOOKING THE OTHER WAY A MOMENT AGO."); }

  // =====================================================================
  //  THE DEEP MUSIC. The tunnels: contrabass, closed mouths, bowed metal, air. The Riddler's Chamber: layers of wind crossing
  //  the room, one crack that remembers a tune, and a ruined piano beneath it. Nothing is recorded. Both pieces are worked out once, in a second thread, while he is still in the streets.
  //  (The same recipes lie open on the sound bench, a separate program. The game does not use the bench.)
  // =====================================================================
  function soundKit() {
    const PI2 = Math.PI * 2, hz = (m) => 440 * Math.pow(2, (m - 69) / 12), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    // a two-pole filter: lp, hp, bp, pk
    function biquad(type, f, q, sr, db = 0) {
      f = clamp(f, 10, sr * 0.47); const w = (PI2 * f) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, db / 40); let b0, b1, b2, a0, a1, a2;
      if (type === "lp") { b1 = 1 - c; b0 = b2 = b1 / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; } else if (type === "hp") { b1 = -1 - c; b0 = b2 = -b1 / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
      else if (type === "bp") { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; } else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
      b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      return (x) => { const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
    }
    // slow aimless drift between -1 and 1: hands, lungs and weather never hold still
    function drift(rate, sr, rnd) { let a = rnd() * 2 - 1, b = rnd() * 2 - 1, p = rnd(); const k = rate / sr; return () => { p += k; if (p >= 1) { p -= 1; a = b; b = rnd() * 2 - 1; } const s = p * p * (3 - 2 * p); return a + (b - a) * s; }; }
    const swell = (i, n, at, rl) => (i < at ? 0.5 - 0.5 * Math.cos((Math.PI * i) / at) : 1) * (i > n ? Math.max(0, 0.5 + 0.5 * Math.cos((Math.PI * Math.min(i - n, rl)) / rl)) : 1);
    // struck things: a handful of partials, each dying at its own speed
    function modes(sr, f, list, dur, decay, rnd, soft, spread = 0) {
      const n = Math.floor(dur * sr), o = new Float32Array(n);
      for (const [r, a, d] of list) for (const s of spread ? [-1, 1] : [0]) {
        const fr = f * r * (1 + s * spread * (0.4 + rnd() * 0.6)); if (fr > sr * 0.45) continue; const w = (PI2 * fr) / sr, k = Math.exp(-6.9 / (decay * d * sr)), amp = (a * Math.exp(-soft * Math.max(0, r - 1) * 0.35)) / (spread ? 2 : 1), c = 2 * Math.cos(w); let y1 = 0, y2 = -Math.sin(w), e = amp; const ph = 0; y1 = Math.sin(ph);
        for (let i = 0; i < n && e > 1e-5; i++) { o[i] += y1 * e; const y = c * y1 - y2; y2 = y1; y1 = y; e *= k; }
      }
      return o;
    }
    const P = (name, min, max, def, step) => ({ name, min, max, def, step: step || (max - min) / 100 });

    const INST = {
      saws: { name: "Layered saws", hint: "The cheapest wave there is, played many times over and slightly out of tune. Strings, choirs and leads of the early nineties.", range: [24, 84], def: 50,
        p: { layers: P("Layers", 1, 9, 5, 1), apart: P("Out of tune (cents)", 0, 60, 14), sub: P("Square an octave below", 0, 1, 0.2), upper: P("Octave above", 0, 1, 0), open: P("Filter (Hz)", 80, 9000, 1400), sweep: P("Filter opens", -1, 1, 0.2), sweepTime: P("Over (s)", 0.02, 6, 0.8), peak: P("Filter whistle", 0, 1, 0.15), drive: P("Drive", 0, 1, 0.15), vib: P("Vibrato", 0, 1, 0.25), slide: P("Slides into the note", 0, 1, 0), attack: P("Attack (s)", 0.002, 4, 0.06), release: P("Release (s)", 0.02, 4, 0.3), card: P("Sound card crunch", 0, 1, 0.3) },
        sets: {
          "Mourning lead": { layers: 3, apart: 13, sub: 0.35, upper: 0.12, open: 1900, sweep: 0.35, sweepTime: 0.35, peak: 0.25, drive: 0.4, vib: 0.5, slide: 0.25, attack: 0.03, release: 0.25, card: 0.35 },
          "Cellar strings": { layers: 7, apart: 22, sub: 0.15, upper: 0, open: 850, sweep: 0.4, sweepTime: 2.5, peak: 0.1, drive: 0.1, vib: 0.3, slide: 0, attack: 0.9, release: 1.2, card: 0.3 },
          "Growling bass": { layers: 2, apart: 9, sub: 0.7, upper: 0, open: 420, sweep: 0.6, sweepTime: 0.18, peak: 0.45, drive: 0.5, vib: 0, slide: 0, attack: 0.004, release: 0.1, card: 0.35 },
          "Saw guitar": { layers: 5, apart: 18, sub: 0.5, upper: 0.2, open: 2300, sweep: -0.2, sweepTime: 0.5, peak: 0.2, drive: 1, vib: 0.1, slide: 0, attack: 0.004, release: 0.12, card: 0.4 },
          "Wall behind stone": { layers: 8, apart: 27, sub: 0.2, upper: 0.1, open: 620, sweep: 0.35, sweepTime: 3.5, peak: 0, drive: 0.35, vib: 0.1, slide: 0, attack: 2.4, release: 3, card: 0.25 },
          "Alarm far below": { layers: 4, apart: 45, sub: 0, upper: 0.4, open: 700, sweep: 0.8, sweepTime: 4, peak: 0.6, drive: 0.2, vib: 0.8, slide: 0.6, attack: 2, release: 2, card: 0.5 },
        },
        play(sr, f, dur, vel, p, rnd) {
          const n = Math.floor(dur * sr), rl = Math.floor(p.release * sr), at = Math.max(1, Math.floor(p.attack * sr)), N = n + rl, o = new Float32Array(N), L = Math.round(p.layers), Q = []; for (let k = 0; k < L; k++) Q.push({ r: Math.pow(2, ((L > 1 ? (k / (L - 1)) * 2 - 1 : 0) * p.apart * 0.5 + (rnd() - 0.5) * p.apart * 0.15) / 1200), ph: rnd(), a: 1 }); if (p.upper) Q.push({ r: 2.003, ph: rnd(), a: p.upper * Math.sqrt(L) });
          const K = 1 / Math.sqrt(L), hold = 1 + p.card * 2.6, lev = Math.pow(2, 13 - p.card * 6), dk = 1 + p.drive * 12, R = 1 / (0.75 + p.peak * 7); let sb = rnd(), s1 = 0, s2 = 0, F = 0, hc = 0, hv = 0; const dc = biquad("hp", 24, 0.7, sr);
          for (let i = 0; i < N; i++) { const t = i / sr, b = (1 + p.vib * 0.0085 * Math.sin(PI2 * 5.2 * t) * clamp((t - 0.25) / 0.5, 0, 1)) * (1 - p.slide * 0.09 * Math.exp(-t / 0.06)); let y = 0; for (const q of Q) { const dt = (f * q.r * b) / sr; q.ph += dt; if (q.ph >= 1) q.ph -= 1; let z = 2 * q.ph - 1; if (q.ph < dt) { const u = q.ph / dt; z -= (u + u - u * u - 1) * 0.7; } else if (q.ph > 1 - dt) { const u = (q.ph - 1) / dt; z -= (u * u + u + u + 1) * 0.7; } y += z * q.a; } y *= K; sb += (f * 0.5 * b) / sr; if (sb >= 1) sb -= 1; y += (sb < 0.5 ? 0.8 : -0.8) * p.sub;
            if (!(i & 15)) { const k = p.sweep < 0 ? Math.exp(-t / p.sweepTime) : 1 - Math.exp(-t / p.sweepTime), c = p.sweep < 0 ? p.open * (1 + -p.sweep * 2.5 * k) : p.open * (1 - p.sweep * 0.85 * (1 - k)); F = 2 * Math.sin((Math.PI * Math.min(sr * 0.15, c * (0.6 + vel * 0.5))) / sr); } for (let k = 0; k < 2; k++) { s1 += F * s2 * 0.5; s2 += F * (y - s1 - R * s2) * 0.5; } let z = s1; if (p.drive) z = Math.tanh(z * dk) / Math.tanh(dk * 0.7); hc += 1; if (hc >= hold) { hc -= hold; hv = Math.round(z * lev) / lev; } o[i] = dc(hv) * swell(i, n, at, rl); }
          return level(o, 0.27 * (0.3 + vel * 0.7));
        } },
      thump: { name: "Sampled drum", hint: "An eight-bit drum as a sound card remembers it. Low notes are kicks and toms, more noise makes a snare.", range: [19, 72], def: 31,
        p: { drop: P("Pitch falls", 0, 1, 0.6), tone: P("Body", 0, 1, 1), hiss: P("Noise", 0, 1, 0.15), colour: P("Noise pitch (Hz)", 150, 7000, 1800), hissRing: P("Noise ring (s)", 0.01, 2.5, 0.12), ring: P("Body ring (s)", 0.03, 3, 0.4), gate: P("Cut off short", 0, 1, 0), card: P("Sound card crunch", 0, 1, 0.5) },
        sets: { "Kick": { drop: 0.75, tone: 1, hiss: 0.12, colour: 1500, hissRing: 0.03, ring: 0.38, gate: 0, card: 0.5 }, "Crypt snare": { drop: 0.3, tone: 0.45, hiss: 0.9, colour: 1300, hissRing: 0.34, ring: 0.16, gate: 0.2, card: 0.6 }, "Low tom": { drop: 0.4, tone: 1, hiss: 0.2, colour: 700, hissRing: 0.08, ring: 0.8, gate: 0, card: 0.5 }, "Rusty cymbal": { drop: 0, tone: 0, hiss: 1, colour: 4600, hissRing: 1.6, ring: 0.1, gate: 0, card: 0.7 }, "Door": { drop: 0.6, tone: 1, hiss: 0.6, colour: 320, hissRing: 0.5, ring: 0.5, gate: 0.3, card: 0.6 } },
        play(sr, f, dur, vel, p, rnd) {
          const len = Math.max(p.tone ? p.ring : 0, p.hiss ? p.hissRing : 0) * 1.3 + 0.05, N = Math.floor(len * (1 - p.gate * 0.6) * sr), o = new Float32Array(N), b1 = biquad("bp", p.colour, 0.6, sr), b2 = biquad("lp", p.colour * 3, 0.7, sr), hold = 1 + p.card * 3.5, lev = Math.pow(2, 11 - p.card * 5); let ph = 0, hc = 9, hv = 0;
          for (let i = 0; i < N; i++) { const t = i / sr; ph += (PI2 * f * (1 + p.drop * 4.5 * Math.exp(-t / 0.028) + p.drop * 0.4 * Math.exp(-t / 0.15))) / sr; const x = b2(b1(rnd() * 2 - 1)) * 2.4, y = Math.tanh(Math.sin(ph) * 1.6) * p.tone * Math.exp((-5 * t) / p.ring) + x * p.hiss * Math.exp((-5 * t) / p.hissRing); hc += 1; if (hc >= hold) { hc -= hold; hv = Math.round(y * lev) / lev; } o[i] = hv * Math.min(1, (N - i) / (0.004 * sr)); }
          return level(o, 0.7 * (0.2 + vel * 0.8), true);
        } },
      piano: { name: "Ruined piano", hint: "Felt worn through, strings that have not been tuned since somebody died, and a hammer you can hear.", range: [26, 84], def: 50,
        p: { felt: P("Thickness of the felt", 0, 1, 0.75), ring: P("Ring (s)", 0.5, 12, 5), sour: P("Out of tune (cents)", 0, 50, 12), stiff: P("Stiff strings", 0, 1, 0.4), knock: P("Hammer and key", 0, 1, 0.35), box: P("Wooden case", 0, 1, 0.5), dead: P("Dead strings", 0, 1, 0.15) },
        play(sr, f, dur, vel, p, rnd) {
          const off = rnd() < p.dead ? 0.35 + rnd() * 0.3 : 1, T = Math.max(0.4, p.ring * off * Math.pow(110 / f, 0.35)), N = Math.floor(Math.min(dur + 0.5, T * 1.1) * sr) + 1, o = new Float32Array(N), B = 0.00012 + p.stiff * 0.0011, base = f * Math.pow(2, ((rnd() * 2 - 1) * p.sour * 0.4) / 1200), L = [];
          for (let n = 1; n <= 18; n++) { const r = n * Math.sqrt(1 + B * n * n); if (base * r > sr * 0.42) break; const a = Math.pow(n, -0.75) * Math.abs(Math.sin(n * 0.4)) * 2.2 * Math.exp((-n * (0.13 + p.felt * 0.75 * (1.25 - vel * 0.5)) * f) / 180), d = 1 / (1 + n * 0.42); for (const [c, g] of [[0, 1], [p.sour * 0.5, 0.75], [-p.sour * 0.37, 0.6]]) L.push([base * r * Math.pow(2, c / 1200), a * g * 0.5, d]); }
          for (const [fr, a, d] of L) { if (a < 0.0004) continue; const w = (PI2 * fr) / sr, c = 2 * Math.cos(w), k1 = Math.exp(-6.9 / (T * d * 0.28 * sr)), k2 = Math.exp(-6.9 / (T * d * sr)), ph = rnd() * 0.4; let y1 = Math.sin(ph), y2 = Math.sin(ph - w), e1 = a * 0.7, e2 = a * 0.3; for (let i = 0; i < N; i++) { const e = e1 + e2; if (e < 1e-5) break; o[i] += y1 * e; const y = c * y1 - y2; y2 = y1; y1 = y; e1 *= k1; e2 *= k2; } }
          const q = Math.floor(0.014 * sr), k = biquad("bp", 190, 1.2, sr), k2 = biquad("bp", 900, 1, sr), b1 = biquad("bp", 130, 2, sr), b2 = biquad("bp", 340, 2.4, sr), rl = Math.floor(0.35 * sr), at = 0.001 * sr + p.felt * 0.006 * sr, n = Math.floor(dur * sr);
          for (let i = 0; i < N; i++) { const z = i < q * 8 ? (rnd() * 2 - 1) * Math.exp(-i / q) : 0; let x = o[i] * Math.min(1, i / at); x += (k(z) * 1.6 + k2(z) * 0.35 * (1 - p.felt * 0.7)) * p.knock; x += (b1(x) * 0.9 + b2(x) * 0.7) * p.box; o[i] = x * (i > n ? Math.max(0, 1 - (i - n) / rl) : 1); }
          return level(o, 0.42 * (0.2 + vel * 0.8), true);
        } },
      cello: { name: "Bowed string", hint: "Cello, viola, contrabass. The bow grips the string and lets go, hundreds of times a second.", range: [24, 69], def: 45,
        p: { press: P("Bow pressure", 0, 1, 0.5), speed: P("Bow speed", 0, 1, 0.5), place: P("Bow position", 0.05, 0.3, 0.13), vib: P("Vibrato", 0, 1, 0.35), vibRate: P("Vibrato speed", 2, 8, 4.8), rasp: P("Rosin noise", 0, 1, 0.3), body: P("Wooden body", 0, 1, 0.7), size: P("Body size", 0.5, 2, 1), attack: P("Attack (s)", 0.03, 3, 0.25), release: P("Release (s)", 0.05, 3, 0.5) },
        play(sr, f, dur, vel, p, rnd) {
          const n = Math.floor(dur * sr), rl = Math.floor(p.release * sr), at = Math.max(1, Math.floor(p.attack * sr)), N = n + rl + Math.floor(0.4 * sr), o = new Float32Array(N), pole = clamp(0.75 - (0.2 * 22050) / sr, 0.3, 0.72), base = sr / f - pole / (1 - pole) + 0.4;
          const M = Math.ceil(sr / f) + 64, A = new Float32Array(M), B = new Float32Array(M); let wa = 0, wb = 0, lp = 0, ao = 0, bo = 0; const slope = 5 - 4 * p.press, vmax = 0.04 + 0.26 * p.speed * (0.5 + vel * 0.5), dr = drift(3.1, sr / 32, rnd), dp = drift(0.9, sr / 32, rnd), nl = biquad("bp", 1600, 0.7, sr);
          const s = p.size, bodies = [[98 / s, 8, 1], [196 / s, 10, 0.9], [225 / s, 12, 0.7], [390 / s, 8, 0.5], [760 / s, 6, 0.35], [1500 / s, 3, 0.25], [2600 / s, 3, 0.12]].map(([a, q, g]) => [biquad("bp", a, q / 3, sr), g]), soft = biquad("lp", 4200, 0.6, sr), hp = biquad("hp", Math.max(24, f * 0.6), 0.7, sr); let e = 0, L = base, la = 0, lb = 0, d1 = 0, d2 = 0, L1 = base, e1 = 0;
          for (let i = 0; i < N; i++) {
            if (!(i & 31)) { d1 = dr(); d2 = dp(); L = L1; e = e1; e1 = swell(i + 32, n, at, rl); L1 = base / (1 + clamp((i / sr - 0.35) / 0.9, 0, 1) * p.vib * 0.011 * Math.sin((PI2 * p.vibRate * (i + 32)) / sr + d2 * 0.8) + d2 * 0.0016); } else { L += (L1 - L) / (32 - (i & 31)); e += (e1 - e) / (32 - (i & 31)); } la = L * (1 - p.place); lb = L * p.place;
            let r = wa - la; while (r < 0) r += M; let k = r | 0, g = r - k; ao = A[k % M] * (1 - g) + A[(k + 1) % M] * g; r = wb - lb; while (r < 0) r += M; k = r | 0; g = r - k; bo = B[k % M] * (1 - g) + B[(k + 1) % M] * g;
            lp = 0.95 * (1 - pole) * bo + pole * lp; const br = -lp, nr = -ao, rough = (rnd() * 2 - 1) * p.rasp, v = vmax * e * (1 + d1 * 0.1 + rough * 0.16), dv = v - (br + nr); let t = Math.abs(dv * slope) + 0.75; t *= t; t = 1 / (t * t); if (t < 0.01) t = 0.01; else if (t > 0.98) t = 0.98; const nv = e > 0.004 ? dv * t : 0;
            A[wa] = br + nv; B[wb] = nr + nv; wa = (wa + 1) % M; wb = (wb + 1) % M; const x = bo + nl(rough) * 0.06 * e * vmax; let y = 0; for (const q of bodies) y += q[0](x) * q[1]; o[i] = hp(soft(x * (1 - p.body * 0.75) * 0.6 + y * p.body * 1.7));
          }
          return level(o, 0.3 * (0.35 + vel * 0.65));
        } },
      skin: { name: "Drum", hint: "Timpani, frame drum, a coffin lid. A skin struck with felt, sinking in pitch as it calms.", range: [19, 62], def: 33,
        p: { decay: P("Ring (s)", 0.1, 6, 1.8), drop: P("Pitch drop", 0, 1, 0.35), soft: P("Soft mallet", 0, 1, 0.7), slack: P("Slack skin", 0, 1, 0.2), room: P("Hollow shell", 0, 1, 0.4), double: P("Second hit (s, 0 = none)", 0, 1, 0) },
        play(sr, f, dur, vel, p, rnd) {
          const one = (v) => { const N = Math.floor((p.decay * 1.1 + 0.15) * sr), o = new Float32Array(N), L = [[1, 1, 1], [1.504, 0.6, 0.8], [1.742, 0.3, 0.55], [2, 0.42, 0.5], [2.295, 0.2, 0.36], [2.653, 0.2, 0.3], [2.917, 0.14, 0.22]], ph = L.map(() => 0), ks = L.map((q) => Math.exp(-6.9 / (p.decay * q[2] * sr))), am = L.map((q, i) => q[1] * Math.exp(-i * p.soft * 0.42)), lp = biquad("lp", 160 + 2600 * (1 - p.soft) * (0.5 + v * 0.5), 0.7, sr), sh = biquad("bp", f * 2.6, 3, sr), td = 0.07 * sr, sl = drift(17, sr, rnd);
            for (let i = 0; i < N; i++) { const b = 1 + p.drop * 0.55 * Math.exp(-i / td) + sl() * p.slack * 0.02; let y = 0; for (let j = 0; j < 7; j++) { ph[j] += (PI2 * f * L[j][0] * b) / sr; y += Math.sin(ph[j]) * am[j]; am[j] *= ks[j]; } const nz = lp((rnd() * 2 - 1) * Math.exp(-i / (0.035 * sr))); y = y * Math.min(1, i / (0.0015 * sr + 1)) + nz * 1.3; o[i] = (y + sh(y) * p.room * 2.4) * v; } return o; };
          const a = one(1); let o = a; if (p.double > 0.04) { const b = one(0.62), s = Math.floor(p.double * sr); o = new Float32Array(Math.max(a.length, s + b.length)); o.set(a); for (let i = 0; i < b.length; i++) o[i + s] += b[i]; } return level(o, 0.75 * (0.2 + vel * 0.8), true);
        } },
      choir: { name: "Choir", hint: "Several throats a little apart from one another. Close the mouths and only a hum is left.", range: [33, 76], def: 50,
        p: { vowel: P("Vowel: mm, oo, oh, ah", 0, 1, 0.4), voices: P("Voices", 1, 8, 4, 1), apart: P("Disagreement (cents)", 0, 60, 16), breath: P("Breath", 0, 1, 0.2), size: P("Throat size", 0.7, 1.5, 1.05), vib: P("Vibrato", 0, 1, 0.35), attack: P("Attack (s)", 0.1, 4, 1.4), release: P("Release (s)", 0.1, 5, 1.8) },
        play(sr, f, dur, vel, p, rnd) {
          const n = Math.floor(dur * sr), rl = Math.floor(p.release * sr), at = Math.floor(p.attack * sr), N = n + rl, o = new Float32Array(N), V = [[250, 800, 2100, 2900, 0.5, 0.03, 0.008], [330, 820, 2350, 3000, 1, 0.16, 0.03], [480, 840, 2450, 3050, 1, 0.5, 0.07], [720, 1150, 2500, 3200, 1, 0.65, 0.16]], x = clamp(p.vowel, 0, 1) * 3, j = Math.min(2, Math.floor(x)), fr = x - j, v = V[j].map((a, i) => a + (V[j + 1][i] - a) * fr);
          const F = [biquad("bp", v[0] / p.size, 5, sr), biquad("bp", v[1] / p.size, 8, sr), biquad("bp", v[2] / p.size, 11, sr), biquad("bp", v[3] / p.size, 12, sr)], gl = biquad("lp", 900 + f * 2, 0.6, sr), tn = [];
          for (let k = 0; k < Math.round(p.voices); k++) tn.push({ ph: rnd(), c: Math.pow(2, ((rnd() * 2 - 1) * p.apart) / 1200), v: 4.4 + rnd() * 1.4, vp: rnd() * 6, d: drift(1.4 + rnd(), sr / 32, rnd), l: drift(0.6, sr / 32, rnd), late: rnd() * 0.3 * sr, dt: 0, g: 0 }); const K = 1 / Math.sqrt(tn.length), br = drift(0.8, sr, rnd);
          for (let i = 0; i < N; i++) { let s = 0; for (const t of tn) { if (!(i & 31)) { t.dt = (f * t.c * (1 + t.d() * 0.004 + Math.sin((PI2 * t.v * i) / sr + t.vp) * 0.0075 * p.vib)) / sr; t.g = (0.8 + 0.3 * t.l()) * Math.min(1, Math.max(0, i - t.late) / at + (i > at * 2 ? 1 : 0)); } const dt = t.dt; t.ph += dt; if (t.ph >= 1) t.ph -= 1; let y = 2 * t.ph - 1; if (t.ph < dt) { const q = t.ph / dt; y -= q + q - q * q - 1; } else if (t.ph > 1 - dt) { const q = (t.ph - 1) / dt; y -= q * q + q + q + 1; } s += y * t.g; }
            const z = gl(s * K * (1 - p.breath * 0.75)) + (rnd() * 2 - 1) * p.breath * (0.35 + 0.15 * br()); o[i] = swell(i, n, at, rl) * (F[0](z) * v[4] + F[1](z) * v[5] * 1.2 + F[2](z) * v[6] * 1.5 + F[3](z) * v[6] + z * 0.02); }
          return level(o, 0.26 * (0.3 + vel * 0.7));
        } },
      metal: { name: "Bowed metal", hint: "Waterphone, cymbal edge, a gate that should have stayed shut. Many wrong notes, each swelling on its own.", range: [36, 88], def: 57,
        p: { parts: P("Partials", 4, 24, 12, 1), wide: P("Spread", 0, 1, 0.5), bend: P("Water bends it", 0, 1, 0.5), rough: P("Scrape", 0, 1, 0.3), restless: P("Restlessness", 0.05, 3, 0.4), attack: P("Attack (s)", 0.05, 6, 2.5), release: P("Release (s)", 0.2, 8, 4) },
        play(sr, f, dur, vel, p, rnd) {
          const n = Math.floor(dur * sr), rl = Math.floor(p.release * sr), at = Math.floor(p.attack * sr), N = n + rl, o = new Float32Array(N), w = drift(0.5, sr, rnd), Q = []; for (let k = 0; k < p.parts; k++) { const r = Math.pow(1 + k, 1 + p.wide * 0.35) * (1 + (rnd() - 0.5) * 0.22 * (k ? 1 : 0)); if (f * r < Math.min(6500, sr * 0.42)) Q.push({ r, a: 1 / Math.pow(1 + k, 0.75), ph: rnd() * 6, e: drift(p.restless * (0.6 + rnd()), sr, rnd), s: rnd() * 2 - 1 }); } const sc = biquad("bp", f * 4, 1.5, sr), gr = drift(38, sr, rnd);
          for (let i = 0; i < N; i++) { const b = w() * p.bend * 0.05; let y = 0; for (const q of Q) { q.ph += (PI2 * f * q.r * (1 + b * (1 + q.s * 0.4))) / sr; const e = Math.max(0, q.e() * 0.8 + 0.25); y += Math.sin(q.ph) * q.a * e; } y *= 1 + gr() * p.rough * 0.6; o[i] = swell(i, n, at, rl) * (y + sc(rnd() * 2 - 1) * p.rough * 0.5 * Math.max(0, gr())); }
          return level(o, 0.2 * (0.3 + vel * 0.7));
        } },
      grains: { name: "Debris", hint: "Bones, chains, gravel, a stone door. Many small collisions.", range: [24, 96], def: 60,
        p: { rate: P("Hits per second", 1, 120, 18), matter: P("Bone, wood, stone, iron", 0, 1, 0.5), ring: P("Ring (s)", 0.005, 1.5, 0.08), size: P("Uneven sizes", 0, 1, 0.5), scrape: P("Scrape", 0, 1, 0.3), fade: P("Thins out", 0, 1, 0.4), attack: P("Attack (s)", 0.001, 2, 0.01) },
        play(sr, f, dur, vel, p, rnd) {
          const n = Math.floor(dur * sr), N = n + Math.floor((p.ring * 1.2 + 0.05) * sr), o = new Float32Array(N), iron = clamp(p.matter * 3 - 2, 0, 1), R = [[[1, 1], [2.3, 0.5]], [[1, 1], [1.7, 0.4], [2.9, 0.2]], [[1, 1], [1.31, 0.7], [1.83, 0.5], [2.6, 0.3]], [[1, 1], [1.47, 0.8], [2.09, 0.8], [2.56, 0.6], [3.41, 0.5], [4.6, 0.3]]][Math.min(3, Math.round(p.matter * 3))]; let t = 0;
          while (t < n) { const u = t / n, a = (0.2 + rnd() * 0.8) * Math.pow(1 - u * p.fade, 1.5), fr = f * Math.pow(2, (rnd() * 2 - 1) * p.size * 1.3), len = Math.floor(Math.min(p.ring * 1.2, 2) * sr);
            for (const [r, g] of R) { const w = (PI2 * fr * r * (1 + (rnd() - 0.5) * 0.03)) / sr; if (w > 2.8) continue; const c = 2 * Math.cos(w), k = Math.exp(-6.9 / (p.ring * (1 - (r - 1) * 0.15 * (1 - iron)) * sr)); let y1 = 0, y2 = -Math.sin(w), e = a * g; for (let i = 0; i < len && t + i < N; i++) { o[t + i] += y1 * e; const y = c * y1 - y2; y2 = y1; y1 = y; e *= k; } }
            const m = Math.floor(0.003 * sr); for (let i = 0; i < m && t + i < N; i++) o[t + i] += (rnd() * 2 - 1) * a * 0.5 * (1 - i / m); t += Math.max(1, Math.floor((-Math.log(1 - rnd() * 0.98) / (p.rate * (1 - u * p.fade * 0.7))) * sr)); }
          const b = biquad("bp", f, 0.8, sr), d = drift(23, sr, rnd), at = Math.max(1, p.attack * sr); for (let i = 0; i < N; i++) { if (i < n) o[i] += b(rnd() * 2 - 1) * p.scrape * 1.6 * Math.max(0, 0.4 + d()) * (1 - (i / n) * p.fade); if (i < at) o[i] *= i / at; } return level(o, 0.4 * (0.25 + vel * 0.75), true);
        } },
      wind: { name: "Wind", hint: "Real wind is one thing heard in three ways: a weight in the dark, a rush past the ears, and cracks that only speak when it blows hard enough. Gusts cross the room from one side to the other.", range: [28, 84], def: 55,
        p: { force: P("Strength", 0, 1, 0.45), gusts: P("Gusts a minute", 0.5, 24, 6), swing: P("Calm to gust", 0, 1, 0.7), body: P("Weight", 0, 1, 0.6), rush: P("Rush", 0, 1, 0.6), cracks: P("Cracks that sing", 0, 1, 0.25), narrow: P("How narrow the cracks are", 4, 90, 30), flutter: P("Turbulence", 0, 1, 0.4), cross: P("Crosses the room in (s)", 0, 6, 1.8), far: P("Far away", 0, 1, 0.3), attack: P("Attack (s)", 0.05, 12, 3), release: P("Release (s)", 0.05, 12, 4) },
        sets: { "Filling the chamber": { force: 0.52, gusts: 6, swing: 0.66, body: 0.22, rush: 1, cracks: 0.08, narrow: 24, flutter: 0.45, cross: 2.2, far: 0.35, attack: 5, release: 6 }, "Weight in the dark": { force: 0.5, gusts: 3, swing: 0.6, body: 1, rush: 0.12, cracks: 0, narrow: 20, flutter: 0.3, cross: 3.5, far: 0.8, attack: 6, release: 7 }, "Through the cracks": { force: 0.4, gusts: 5, swing: 0.85, body: 0.05, rush: 0.2, cracks: 0.95, narrow: 42, flutter: 0.3, cross: 1.4, far: 0.3, attack: 3, release: 5 }, "A crack that sings": { force: 0.72, gusts: 14, swing: 0.3, body: 0, rush: 0.16, cracks: 1, narrow: 38, flutter: 0.35, cross: 0.5, far: 0.3, attack: 0.5, release: 1.5 } },
        play(sr, f, dur, vel, p, rnd) {
          const n = Math.floor(dur * sr), rl = Math.floor(p.release * sr), at = Math.max(1, Math.floor(p.attack * sr)), N = n + rl, HZ = 60, CN = Math.ceil(((N / sr) + 14) * HZ), G = new Float32Array(CN); let t = -4 + rnd() * 3; const T = CN / HZ - 7;
          while (t < T) { const up = 0.7 + rnd() * 1.9, hold = rnd() * 1.2, dn = 1.8 + rnd() * 4.5, a = Math.pow(0.3 + rnd() * 0.7, 1.3), s = Math.floor((t + 7) * HZ); for (let i = 0; i < (up + hold + dn) * HZ; i++) { const j = s + i; if (j < 0 || j >= CN) continue; const q = i / HZ, e = q < up ? 0.5 - 0.5 * Math.cos((Math.PI * q) / up) : q < up + hold ? 1 : Math.pow(0.5 + 0.5 * Math.cos((Math.PI * (q - up - hold)) / dn), 1.4); G[j] = Math.max(G[j], G[j] * 0.35 + a * e); } t += (60 / p.gusts) * (0.35 + rnd() * 1.3); }
          const strength = p.force * (0.75 + vel * 0.45), out = [0, 1].map((ch) => { const o = new Float32Array(N), off = ((ch ? 1 : -1) * p.cross) / 2, tb = drift(2.3, HZ, rnd), tb2 = drift(6.5, HZ, rnd), C = [[1, 0.2, 1], [1.498, 0.5, 0.45], [0.749, 0.36, 0.4]].map(([m, th, g]) => ({ m, th, g, l: 0, b: 0, F: 0, a: 0, a1: 0 })), QI = 1 / p.narrow, st = Math.floor(sr / HZ); let w = 0, dw = 0, br = 0, r1 = 0, r2 = 0, l1 = 0, l2 = 0, fb = 0.02, F = 0.1, k1 = 0.1, hp = 0, hx = 0;
            for (let i = 0; i < N; i++) { if (i % st === 0) { const c = (i / sr + 7 - off) * HZ, j = clamp(Math.floor(c), 0, CN - 2), u = clamp(c - j, 0, 1), gu = G[j] * (1 - u) + G[j + 1] * u, v = clamp(strength * (1 - p.swing * 0.8 + p.swing * 1.5 * gu) * (1 + (tb() * 0.22 + tb2() * 0.12) * p.flutter * (0.4 + gu)), 0.01, 1.3); dw = (v - w) / st; if (!i) { w = v; dw = 0; } fb = 1 - Math.exp((-PI2 * (45 + 210 * v)) / sr); F = 2 * Math.sin((Math.PI * Math.min(sr * 0.15, f * (0.9 + 3.6 * Math.pow(v, 1.15)))) / sr); k1 = 1 - Math.exp((-PI2 * (700 + 6500 * v * (1 - p.far * 0.85))) / sr); for (const q of C) { q.F = 2 * Math.sin((Math.PI * Math.min(sr * 0.15, f * q.m * (0.985 + 0.03 * Math.min(1, v) + tb2() * 0.0025))) / sr); const s = clamp((v - q.th) / 0.3, 0, 1); q.a1 = s * s * (3 - 2 * s) * q.g * (0.5 + v * 0.6); } }
              w += dw; const x = rnd() * 2 - 1; br += fb * (x - br); l1 += fb * (br - l1); r1 += F * r2; r2 += F * (x - r1 - 1.25 * r2); let y = l1 * p.body * 9 * w * (0.4 + w) + r2 * p.rush * 0.75 * Math.pow(w, 1.7) * 2; hx += 0.35 * (x - hx); y += (x - hx) * p.rush * 0.1 * Math.pow(w, 3) * (1 - p.far); if (p.cracks) for (const q of C) { q.a += (q.a1 - q.a) * 0.002; q.l += q.F * q.b; q.b += q.F * (x - q.l - QI * q.b); y += q.b * Math.sqrt(QI) * q.a * p.cracks * 1.5; } l2 += k1 * (y - l2); o[i] = l2 * swell(i, n, at, rl); } return o; });
          out[0].right = out[1]; return level(out[0], 0.24 * (0.3 + vel * 0.7));
        } },
      air: { name: "Wind and breath", hint: "Air moving through a gap: a crypt, a chimney, a mouth held close.", range: [28, 96], def: 52,
        p: { narrow: P("How narrow the gap is", 0.3, 30, 5), wander: P("Wander", 0, 1, 0.5), rate: P("How fast it wanders", 0.02, 6, 0.2), second: P("Second whistle", 0, 1, 0.3), gust: P("Gusts", 0, 1, 0.5), dark: P("Darkness", 0, 1, 0.4), attack: P("Attack (s)", 0.02, 8, 2), release: P("Release (s)", 0.05, 8, 3) },
        play(sr, f, dur, vel, p, rnd) {
          const n = Math.floor(dur * sr), rl = Math.floor(p.release * sr), at = Math.max(1, Math.floor(p.attack * sr)), N = n + rl, o = new Float32Array(N), d1 = drift(p.rate, sr, rnd), d2 = drift(p.rate * 1.7, sr, rnd), g = drift(p.rate * 1.3, sr, rnd), S = [[0, 0, 1, 1, d1], [0, 0, 1.52, p.second, d2]], lp = biquad("lp", 9000 * Math.pow(0.05, p.dark), 0.6, sr);
          for (let i = 0; i < N; i++) { const x = rnd() * 2 - 1; let y = 0; for (const s of S) { if (!s[3]) continue; if (!(i & 15)) s[5] = 2 * Math.sin((Math.PI * Math.min(sr * 0.16, f * s[2] * Math.pow(2, s[4]() * p.wander * 1.1))) / sr); else s[4](); const q = 1 / p.narrow; s[0] += s[5] * s[1]; s[1] += s[5] * (x - s[0] - q * s[1]); y += s[1] * s[3] * Math.sqrt(q); } o[i] = lp(y) * swell(i, n, at, rl) * (1 - p.gust * (0.5 + 0.5 * g())); }
          return level(o, 0.22 * (0.2 + vel * 0.8));
        } },
      // ---- Old London's own voices, the same sums as its live music (p3): one plain wave with the city's envelope, and its bells
      chip: { name: "Old London voice", hint: "The city's sound: one plain wave (sine, triangle, square, a thin pulse or a saw), swelling in and dying away the way the streets' music does. Layers play it slightly out of tune.", range: [12, 100], def: 62,
        p: { wave: P("Wave: sine, triangle, square, pulse, saw", 0, 4, 1, 1), attack: P("Swell in (s)", 0.003, 4, 0.006), pluck: P("Struck, no hold", 0, 1, 0, 1), vib: P("Vibrato", 0, 0.03, 0), vibRate: P("Vibrato speed (Hz)", 1, 8, 5.4), layers: P("Layers", 1, 3, 1, 1), det: P("Out of tune (cents)", 0, 30, 9), slide: P("Falls to (part of the pitch)", 0.2, 1, 1) },
        play(sr, f, dur, vel, p, rnd) {
          const N = Math.floor((dur + 0.03) * sr), o = new Float32Array(N), a = Math.max(0.003, p.attack), hold = p.pluck ? a : Math.max(a, dur * 0.65), L = Math.round(p.layers), w = Math.round(p.wave), rel = Math.max(0.01, dur - hold);
          for (let l = 0; l < L; l++) {
            const c = L === 1 ? 0 : l === 0 ? -p.det : l === 1 ? p.det * 0.9 : p.det * 0.3, f0 = f * Math.pow(2, c / 1200); let ph = rnd();
            for (let i = 0; i < N; i++) {
              const t = i / sr, fi = f0 * (p.slide < 1 ? Math.pow(p.slide, Math.min(1, t / dur)) : 1) * (1 + (t > 0.08 ? p.vib * Math.sin(PI2 * p.vibRate * t) : 0)); ph += fi / sr; ph -= Math.floor(ph);
              const x = w === 0 ? Math.sin(PI2 * ph) : w === 1 ? 1 - 4 * Math.abs(ph - 0.5) : w === 2 ? (ph < 0.5 ? 1 : -1) : w === 3 ? (ph < 0.25 ? 1 : -0.3333) : 2 * ph - 1;
              const g = t < a ? 0.0001 * Math.pow(10000, t / a) : t < hold ? 1 : t < dur ? Math.pow(0.0001, (t - hold) / rel) : 0;
              o[i] += (x * g) / L;
            }
          }
          return level(o, 0.7 * (0.2 + vel * 0.8), true);
        } },
      bell: { name: "Old London bells", hint: "The broken music box on the street corners (three sine partials, struck), or the church bell of St Mew's (six partials, the lowest a hum an octave down).", range: [36, 100], def: 74,
        p: { kind: P("Music box (0) or church bell (1)", 0, 1, 0, 1), ring: P("Ring (times)", 0.2, 3, 1), sour: P("Out of tune (cents)", 0, 40, 0) },
        play(sr, f, dur, vel, p, rnd) {
          const toll = Math.round(p.kind) === 1, parts = toll ? [[0.5, 1, 4.5], [1, 0.7, 3.4], [1.19, 0.5, 2.6], [1.5, 0.35, 2], [2.02, 0.3, 1.5], [2.74, 0.15, 1]] : [[1, 1, 2.2], [2.76, 0.3, 1.1], [5.4, 0.14, 0.44]], N = Math.floor((4.6 * p.ring + 0.05) * sr), o = new Float32Array(N);
          for (const [q, amp, d] of parts) {
            const fr = f * q * Math.pow(2, ((rnd() * 2 - 1) * p.sour) / 1200), D = d * p.ring; if (fr > sr * 0.45) continue; let ph = rnd();
            for (let i = 0; i < N; i++) { const t = i / sr; if (t > D) break; ph += fr / sr; const e = t < 0.006 ? t / 0.006 : Math.pow(0.0001, (t - 0.006) / (D - 0.006)); o[i] += Math.sin(PI2 * ph) * amp * e; }
          }
          return level(o, 0.7 * (0.2 + vel * 0.8), true);
        } },
    };
    // every note leaves at a known loudness, whatever the model did: average level for held sounds, peak for struck ones
    function level(o, to, peak) { let m = 0, e = 0; const N = o.length; for (let i = 0; i < N; i++) { const a = o[i]; if (a > m) m = a; else if (-a > m) m = -a; else if (a !== a) o[i] = 0; } if (m < 1e-9) return o; let g = to / m; if (!peak) { let c = 0; const q = m * m * 0.0025; for (let i = 0; i < N; i++) { const a = o[i] * o[i]; if (a > q) { e += a; c++; } } g = Math.min((to * 0.5) / Math.sqrt(e / c), (to * 2.4) / m); } for (let i = 0; i < N; i++) o[i] *= g; if (o.right) for (let i = 0; i < N; i++) o.right[i] *= g; return o; }
    function warp(o, rate, sr) { const c = o.slice(); let p = 0; for (let i = 0; i < o.length; i++) { const k = p | 0, f = p - k; o[i] = k + 1 < c.length ? c[k] * (1 - f) + c[k + 1] * f : 0; p += rate(i / sr); } }
    const patch = (inst, p) => { const q = {}; for (const k in INST[inst].p) q[k] = p && p[k] !== undefined ? p[k] : INST[inst].p[k].def; return q; };

    // ---------- The rack. Everything the finished sound passes through, in this order
    const RACK = {
      lowcut: P("Low cut (Hz)", 10, 600, 24, 1), highcut: P("High cut (Hz)", 300, 16000, 9000, 10), tilt: P("Dark to bright (dB)", -12, 12, 0, 0.5), drive: P("Drive", 0, 1, 0),
      skull: P("Inside a skull", 0, 1, 0), tremble: P("Tremble", 0, 1, 0), trembleRate: P("Tremble speed (Hz)", 0.05, 12, 4), wow: P("Tape wow", 0, 1, 0),
      echo: P("Echo", 0, 1, 0), echoTime: P("Echo time (s)", 0.03, 1.5, 0.43), echoBack: P("Echo repeats", 0, 0.92, 0.4), echoDark: P("Echo darkness", 0, 1, 0.6), echoBlur: P("Echo dissolves into air", 0, 1, 0),
      reverb: P("Reverb", 0, 1, 0.4), room: P("Room size", 0.2, 3, 1.4), tail: P("Reverb tail (s)", 0.2, 20, 5), pre: P("Distance to the walls (s)", 0, 0.25, 0.04), damp: P("Reverb darkness", 0, 1, 0.6), harsh: P("Harsh walls", 0, 1, 0.2),
      age: P("Old sound card", 0, 1, 0), width: P("Stereo width", 0, 2, 1), gain: P("Gain (dB)", -36, 18, 0, 0.5),
    };
    const rack = (r) => { const q = {}; for (const k in RACK) q[k] = r && r[k] !== undefined ? r[k] : RACK[k].def; return q; };
    // L, R: the dry mix. SL, SR: what the tracks send to the room. start: run this many samples first, so a loop begins inside its own echo
    function* process(L, R, SL, SR, sr, r, start) {
      const n = L.length, oL = new Float32Array(n), oR = new Float32Array(n), two = (t, f, q, db) => [biquad(t, f, q, sr, db), biquad(t, f, q, sr, db)], lc = two("hp", r.lowcut, 0.7), hc = two("lp", r.highcut, 0.7), hc2 = two("lp", r.highcut, 0.7), t1 = two("pk", 130, 0.5, -r.tilt * 0.7), t2 = two("pk", 4200, 0.5, r.tilt), wk1 = (PI2 * Math.max(1, Math.round((0.31 * n) / sr))) / n, wk2 = (PI2 * Math.max(1, Math.round((0.83 * n) / sr))) / n, tk = (PI2 * Math.max(1, Math.round((r.trembleRate * n) / sr))) / n;      // whole turns only, so a loop ends where it began
      const E = Math.ceil(r.echoTime * sr) + 2, el = new Float32Array(E), er = new Float32Array(E); let ew = 0, fl = 0, fr = 0; const BL = [0.0231, 0.0417, 0.0671, 0.0263, 0.0379, 0.0713].map((t) => [new Float32Array(Math.max(4, Math.floor(t * sr))), 0]), bg = r.echoBlur * 0.68, blur = (x, a) => { for (let k = a; k < a + 3; k++) { const z = BL[k], u = z[0][z[1]], w = x - u * bg; z[0][z[1]] = w; x = u + w * bg; z[1] = z[1] + 1 === z[0].length ? 0 : z[1] + 1; } return x; }; const ed = 1 - r.echoDark * 0.88, W = 4096, wl = new Float32Array(W), wr = new Float32Array(W), dk = 1 + r.drive * 14, dn = 1 / Math.tanh(dk * 0.6) * 0.6;
      // the room: eight long delays feeding one another, each losing its highs on every pass
      const LEN = [1117, 1361, 1613, 1871, 2089, 2383, 2677, 3001].map((a) => Math.max(40, Math.floor((a * r.room * sr) / 44100))), D = LEN.map((a) => new Float32Array(a)), at = LEN.map(() => 0), lo = LEN.map(() => 0), g = LEN.map((a) => Math.pow(10, (-3 * a) / (r.tail * sr))), dp = 0.02 + (1 - r.damp) * (1 - r.damp) * 0.9 + 0.04, PN = Math.max(1, Math.floor(r.pre * sr)), pl = new Float32Array(PN), pr = new Float32Array(PN); let pw = 0;
      const AP = [225, 341, 441, 556].map((a) => { const m = Math.max(8, Math.floor((a * Math.min(1.5, r.room) * sr) / 44100)); return [new Float32Array(m), new Float32Array(m + 7), 0, 0]; }), v = new Float64Array(8), ar = [0.011, 0.019, 0.031, 0.047].map((t) => Math.floor(t * r.room * sr)), EN = ar[3] + 2, en = new Float32Array(EN); let ep = 0; const hold = 1 + r.age * 3.4, bits = Math.pow(2, 15 - r.age * 9); let hp = 0, hl = 0, hr = 0, rp = 0; const BN = [0.00293, 0.00427, 0.00311, 0.00449].map((t) => new Float32Array(Math.max(2, Math.round(t * sr)))), bi = [0, 0, 0, 0], bl = [0, 0, 0, 0], bone = [biquad("pk", 560, 2.5, sr, 9), biquad("pk", 560, 2.5, sr, 9)];
      for (let i = -start; i < n; i++) {
        if (!(i & 32767)) yield; const s = i < 0 ? n + i : i; let x = L[s], y = R[s], sx = SL[s], sy = SR[s];
        if (r.echo) { const a = el[ew], b = er[ew]; fl += ed * (a - fl); fr += ed * (b - fr); const q = r.echo; let u = fr * r.echoBack, w = fl * Math.max(0.35, r.echoBack); if (bg) { u = blur(u, 0); w = blur(w, 3); } el[ew] = (x + y) * 0.5 + u; er[ew] = w; ew = ew + 1 === E - 1 ? 0 : ew + 1; x += fl * q; y += fr * q; sx += fl * q * 0.6; sy += fr * q * 0.6; }
        if (r.reverb) {
          const a = pl[pw], b = pr[pw]; pl[pw] = sx; pr[pw] = sy; pw = (pw + 1) % PN; let p = a, q = b; for (const z of AP) { const u = z[0][z[2]], w = p - u * 0.62; z[0][z[2]] = w; p = u + w * 0.62; z[2] = (z[2] + 1) % z[0].length; const u2 = z[1][z[3]], w2 = q - u2 * 0.62; z[1][z[3]] = w2; q = u2 + w2 * 0.62; z[3] = (z[3] + 1) % z[1].length; }
          en[ep] = (a + b) * 0.5; let e1 = 0, e2 = 0; for (let k = 0; k < 4; k++) { const h = en[(ep - ar[k] + EN) % EN]; if (k & 1) e2 += h * (0.8 - k * 0.13); else e1 += h * (0.8 - k * 0.13); } ep = (ep + 1) % EN;
          let sum = 0; for (let k = 0; k < 8; k++) { const d = D[k][at[k]]; lo[k] += dp * (d - lo[k]); v[k] = lo[k] * g[k]; sum += v[k]; } sum *= 0.25; for (let k = 0; k < 8; k++) { D[k][at[k]] = v[k] - sum + (k & 1 ? q : p) * 0.35; at[k] = at[k] + 1 === LEN[k] ? 0 : at[k] + 1; }
          let wL = (v[0] - v[2] + v[4] - v[6]) * 0.9, wR = (v[1] - v[3] + v[5] - v[7]) * 0.9; if (r.harsh) { wL += e1 * r.harsh * 0.9; wR += e2 * r.harsh * 0.9; wL += (Math.tanh(wL * 5) * 0.3 - wL * 0.4) * r.harsh; wR += (Math.tanh(wR * 5) * 0.3 - wR * 0.4) * r.harsh; } x += wL * r.reverb * 1.6; y += wR * r.reverb * 1.6;
        }
        if (r.skull) { let a = 0, b = 0; for (let k = 0; k < 4; k++) { const d = BN[k], v = d[bi[k]]; bl[k] += 0.45 * (v - bl[k]); d[bi[k]] = (k < 2 ? x : y) * 0.5 - bl[k] * 0.78; bi[k] = bi[k] + 1 === d.length ? 0 : bi[k] + 1; if (k < 2) a += v; else b += v; } x = x * (1 - r.skull * 0.45) + bone[0](a) * r.skull * 0.55; y = y * (1 - r.skull * 0.45) + bone[1](b) * r.skull * 0.55; }
        if (r.wow) { wl[rp & 4095] = x; wr[rp & 4095] = y; const d = 600 + (Math.sin(wk1 * s) * 0.6 + Math.sin(wk2 * s + 1) * 0.4) * 560 * r.wow, k = rp - d, j = Math.floor(k), f = k - j; x = wl[j & 4095] * (1 - f) + wl[(j + 1) & 4095] * f; y = wr[j & 4095] * (1 - f) + wr[(j + 1) & 4095] * f; } rp++;
        if (r.tremble) { const m = 1 - r.tremble * (0.5 - 0.5 * Math.cos(tk * s)); x *= m; y *= m; }
        x = lc[0](x); y = lc[1](y); if (r.drive) { x = Math.tanh(x * dk) * dn; y = Math.tanh(y * dk) * dn; } if (r.tilt) { x = t2[0](t1[0](x)); y = t2[1](t1[1](y)); } x = hc2[0](hc[0](x)); y = hc2[1](hc[1](y));
        const m = (x + y) * 0.5, d = (x - y) * 0.5 * r.width; x = m + d; y = m - d; if (r.age) { hp += 1; if (hp >= hold) { hp -= hold; hl = Math.round(x * bits) / bits; hr = Math.round(y * bits) / bits; } x = hl; y = hr; } if (i >= 0) { oL[i] = x; oR[i] = y; }
      }
      return [oL, oR];
    }
    // A piece: { name, bpm, beats (in a bar), bars, loop, tail, rack, tracks: [{ name, inst, p, gain (dB), pan, send, human, off, notes: [[beat, midi, beats, velocity, loudness (may be left out)], ...] }] }
    function* render(piece, sr, say, kept) {
      const spb = 60 / piece.bpm, len = Math.max(0.1, piece.bars * piece.beats * spb), n = Math.round(len * sr), r = rack(piece.rack), tail = piece.loop ? 0 : Math.round((piece.tail === undefined ? 3 : piece.tail) * sr), N = n + tail, L = new Float32Array(N), R = new Float32Array(N), SL = new Float32Array(N), SR = new Float32Array(N), solo = piece.tracks.some((t) => t.solo), T = piece.tracks.filter((t) => INST[t.inst] && (solo ? t.solo : !t.off)); let done = 0; const all = T.reduce((a, t) => a + t.notes.length, 0) || 1;
      for (const t of T) {
        const I = INST[t.inst], p = patch(t.inst, t.p), g = Math.pow(10, (t.gain || 0) / 20), pan = clamp(t.pan || 0, -1, 1), gl = g * Math.cos(((pan + 1) * Math.PI) / 4) * 1.414, gr = g * Math.sin(((pan + 1) * Math.PI) / 4) * 1.414, sd = t.send === undefined ? 0.5 : t.send, hum = t.human === undefined ? 0.2 : t.human, ix = piece.tracks.indexOf(t), key = kept && JSON.stringify([t.inst, p, t.notes, hum, ix, piece.seed, spb, N, sr]); let k = 0, M = kept && kept.get(key); if (M) { kept.delete(key); kept.set(key, M); done += t.notes.length; } else { M = new Float32Array(N); M.right = null;
        for (const [b, m, d, v = 0.7, w = 1] of t.notes) {
          const rnd = rng((piece.seed || 1) * 7919 + ix * 104729 + k++ * 131 + m), o = I.play(sr, hz(m), Math.max(0.02, d * spb), clamp(v * (1 + (rnd() - 0.5) * hum * 0.5), 0.02, 1), p, rnd), s = Math.max(0, Math.round((b * spb + (rnd() - 0.5) * hum * 0.07) * sr));
          for (let i = 0; i < o.length; i++) { let q = s + i; if (q >= N) { if (!piece.loop) break; q %= n; } M[q] += o[i] * w; if (o.right) { if (!M.right) M.right = M.slice(), M.right[q] -= o[i] * w; M.right[q] += o.right[i] * w; } else if (M.right) M.right[q] += o[i] * w; } done++; if (say) say((done / all) * 0.8); yield;
        } if (kept) { kept.set(key, M); while (kept.size > 14) kept.delete(kept.keys().next().value); } }
        const Y = M.right || M; for (let i = 0; i < N; i++) { const x = M[i] * gl, y = Y[i] * gr; L[i] += x; R[i] += y; SL[i] += x * sd; SR[i] += y * sd; }
      }
      const out = yield* process(L, R, SL, SR, sr, r, piece.loop ? Math.min(n, Math.round(Math.max(2, r.reverb ? r.tail : 0, r.echo && r.echoBack > 0.05 ? (r.echoTime * Math.log(0.002 / Math.max(0.01, r.echo))) / Math.log(r.echoBack) : 0) * sr)) : 0); const dry = r.gain; let pk = 0; const G = Math.pow(10, dry / 20); for (const c of out) for (let i = 0; i < N; i++) { c[i] *= G; const a = Math.abs(c[i]); if (a > pk) pk = a; }
      const was = pk; if (pk > 0.97) { const q = 0.97 / pk; for (const c of out) for (let i = 0; i < N; i++) c[i] *= q; } if (!piece.loop) { const f = Math.min(N, Math.round(0.4 * sr)); for (const c of out) for (let i = 0; i < f; i++) c[N - 1 - i] *= i / f; } if (say) say(1); return { l: out[0], r: out[1], sr, peak: was };
    }
    const run = (it) => { for (;;) { const q = it.next(); if (q.done) return q.value; } };
    return { INST, RACK, patch, rack, render, run, hz, rng, renderNow: (p, sr, say) => run(render(p, sr, say)) };
  }
  function deepMusic() {
    const SETS = soundKit().INST, SET = (inst, name) => Object.assign({}, SETS[inst].sets[name]);
    // ---------- The Riddler's Chamber: "The Chamber Breathes". Built on the composer's own recipe: his piano, his pauses, his tune given to the wind.
    //  The wind is the room: a weight, a rush that crosses from wall to wall, cracks that answer it, and one crack that remembers the melody
    const PIANO = [[0,38,4,0.51],[0.5,57,2.4,0.306],[1,64,2.4,0.357],[1.5,65,2.4,0.425],[2,69,2.4,0.391],[2.5,65,2.4,0.323],[4,34,4,0.51],[4.5,53,2.4,0.306],[5,62,2.4,0.357],[5.5,69,2.4,0.425],[6,65,2.4,0.391],[6.5,69,2.4,0.323],[8,43,4,0.51],[8.5,62,2.4,0.306],[9,69,2.4,0.357],[9.5,70,2.4,0.425],[10,74,2.4,0.391],[10.5,70,2.4,0.323],[11,69,2.4,0.289],[11.5,62,2.4,0.238],[12,33,4,0.51],[12.5,57,2.4,0.306],[13,64,2.4,0.357],[13.5,67,2.4,0.425],[14,72,2.4,0.391],[14.5,67,2.4,0.323],[15,62,2.4,0.289],[15.5,57,2.4,0.238],[16,38,4,0.48],[16.5,57,2.4,0.288],[17,64,2.4,0.336],[17.5,65,2.4,0.4],[18,69,2.4,0.368],[18.5,65,2.4,0.304],[19,64,2.4,0.272],[19.5,57,2.4,0.224],[20,34,4,0.48],[20.5,53,2.4,0.288],[21,62,2.4,0.336],[21.5,69,2.4,0.4],[22,65,2.4,0.368],[22.5,69,2.4,0.304],[23,62,2.4,0.272],[23.5,53,2.4,0.224],[24,43,4,0.48],[24.5,62,2.4,0.288],[25,69,2.4,0.336],[25.5,70,2.4,0.4],[26,74,2.4,0.368],[26.5,70,2.4,0.304],[27,69,2.4,0.272],[27.5,62,2.4,0.224],[28,33,4,0.48],[28.5,57,2.4,0.288],[29,64,2.4,0.336],[29.5,67,2.4,0.4],[30,72,2.4,0.368],[30.5,67,2.4,0.304],[31,62,2.4,0.272],[31.5,57,2.4,0.224],[32,38,4,0.48],[32.5,57,2.4,0.288],[33,64,2.4,0.336],[33.5,65,2.4,0.4],[34,69,2.4,0.368],[34.5,65,2.4,0.304],[35,64,2.4,0.272],[35.5,57,2.4,0.224],[36,34,4,0.48],[36.5,53,2.4,0.288],[37,62,2.4,0.336],[37.5,69,2.4,0.4],[38,65,2.4,0.368],[38.5,69,2.4,0.304],[39,62,2.4,0.272],[39.5,53,2.4,0.224],[40,43,4,0.48],[40.5,62,2.4,0.288],[41,69,2.4,0.336],[41.5,70,2.4,0.4],[42,74,2.4,0.368],[42.5,70,2.4,0.304],[43,69,2.4,0.272],[43.5,62,2.4,0.224],[44,33,4,0.48],[44.5,57,2.4,0.288],[45,64,2.4,0.336],[45.5,67,2.4,0.4],[46,72,2.4,0.368],[46.5,67,2.4,0.304],[47,62,2.4,0.272],[47.5,57,2.4,0.224],[48,38,4,0.63],[48.5,57,2.4,0.378],[49,64,2.4,0.441],[49.5,65,2.4,0.525],[50,69,2.4,0.483],[50.5,65,2.4,0.399],[51,64,2.4,0.357],[51.5,57,2.4,0.294],[52,34,4,0.63],[52.5,53,2.4,0.378],[53,62,2.4,0.441],[53.5,69,2.4,0.525],[54,65,2.4,0.483],[54.5,69,2.4,0.399],[55,62,2.4,0.357],[55.5,53,2.4,0.294],[56,43,4,0.63],[56.5,62,2.4,0.378],[57,69,2.4,0.441],[57.5,70,2.4,0.525],[58,74,2.4,0.483],[58.5,70,2.4,0.399],[59,69,2.4,0.357],[59.5,62,2.4,0.294],[60,33,4,0.63],[60.5,57,2.4,0.378],[61,64,2.4,0.441],[61.5,67,2.4,0.525],[62,72,2.4,0.483],[62.5,67,2.4,0.399],[63,62,2.4,0.357],[63.5,57,2.4,0.294],[64,41,4,0.63],[64.5,60,2.4,0.378],[65,67,2.4,0.441],[65.5,69,2.4,0.525],[66,72,2.4,0.483],[66.5,69,2.4,0.399],[67,67,2.4,0.357],[67.5,60,2.4,0.294],[68,36,4,0.63],[68.5,55,2.4,0.378],[69,64,2.4,0.441],[69.5,67,2.4,0.525],[70,74,2.4,0.483],[70.5,67,2.4,0.399],[71,64,2.4,0.357],[71.5,55,2.4,0.294],[72,43,4,0.63],[72.5,62,2.4,0.378],[73,69,2.4,0.441],[73.5,70,2.4,0.525],[74,74,2.4,0.483],[74.5,70,2.4,0.399],[75,69,2.4,0.357],[75.5,62,2.4,0.294],[76,33,4,0.63],[76.5,57,2.4,0.378],[77,64,2.4,0.441],[77.5,67,2.4,0.525],[78,72,2.4,0.483],[78.5,67,2.4,0.399],[79,62,2.4,0.357],[79.5,57,2.4,0.294],[80,38,4,0.45],[80.5,57,2.4,0.27],[81,64,2.4,0.315],[81.5,65,2.4,0.375],[82,69,2.4,0.345],[82.5,65,2.4,0.285],[83,64,2.4,0.255],[83.5,57,2.4,0.21],[84,34,4,0.45],[84.5,53,2.4,0.27],[85,62,2.4,0.315],[85.5,69,2.4,0.375],[86,65,2.4,0.345],[86.5,69,2.4,0.285],[88,43,4,0.45],[88.5,62,2.4,0.27],[89,69,2.4,0.315],[89.5,70,2.4,0.375],[90,74,2.4,0.345],[92,38,4,0.45],[92.5,57,2.4,0.27],[93,64,2.4,0.315],[93.5,65,2.4,0.375],[1.5,60,1,0.42],[8,76,0.5,0.42],[9.5,80,0.5,0.42]];
    const TUNE = [[16,57,2.5,0.52],[18.5,55,0.5,0.42],[19,53,1,0.52],[20,52,2.2,0.52],[27,55,1,0.52],[28,52,4,0.52],[32,57,2,0.62],[34,60,2,0.62],[36,62,2.5,0.62],[38.5,60,1.7,0.52],[44,57,1,0.62],[45,55,1,0.62],[46,52,2,0.62],[48,62,2.5,0.8],[50.5,60,0.5,0.7],[51,57,1,0.8],[52,65,2,0.8],[54,64,1,0.8],[55,62,1,0.8],[56,62,1.5,0.8],[57.5,60,0.5,0.7],[58,58,2,0.8],[60,57,4,0.8],[64,57,1,0.8],[65,60,1,0.8],[66,65,2,0.8],[68,64,3,0.8],[71,62,1,0.8],[72,62,2,0.8],[74,58,2,0.8],[76,57,2,0.8],[78,52,2.9,0.8],[81,57,3,0.46],[84,53,4,0.46],[88,55,2,0.46],[90,53,2,0.46],[92,52,3.8,0.46]];
    const breathes = { id: "riddler6", name: "The Riddler's Chamber", group: "Music", bpm: 44, beats: 4, bars: 24, loop: true, seed: 1349, about: "In the game: The Chamber Breathes. Layers of wind fill the room, one crack sings the tune, and a ruined piano goes on beneath it.",
      rack: { lowcut: 28, highcut: 3600, tilt: -3, drive: 0, tremble: 0.1, trembleRate: 4.4, wow: 0.42, echo: 0.2, echoTime: 1.364, echoBack: 0.7, echoDark: 0.82, echoBlur: 0.85, reverb: 0.62, room: 1.75, tail: 4.6, pre: 0.028, damp: 0.74, harsh: 0.2, skull: 0, age: 0.3, width: 1.05, gain: -4.5 },
      tracks: [
        { name: "Ruined piano", inst: "piano", gain: 7.5, pan: -0.15, send: 0.55, human: 0.55, p: {"felt":0.62,"ring":6.5,"sour":13,"stiff":0.45,"knock":0.4,"box":0.6,"dead":0.14}, notes: PIANO },
        { name: "The wind remembers", inst: "wind", gain: 0.5, pan: 0.08, send: 0.7, human: 0.4, p: SET("wind", "A crack that sings"), notes: TUNE },
        { name: "Wind filling the chamber", inst: "wind", gain: 7, pan: 0, send: 0.35, human: 0, p: SET("wind", "Filling the chamber"), notes: [[0, 53, 50, 0.7], [48, 50, 50, 0.7]] },
        { name: "Weight in the dark", inst: "wind", gain: 3, pan: 0, send: 0.3, human: 0, p: SET("wind", "Weight in the dark"), notes: [[20, 36, 48, 0.7], [66, 36, 52, 0.7]] },
        { name: "Wind in the cracks", inst: "wind", gain: -1.5, pan: -0.2, send: 0.8, human: 0, p: SET("wind", "Through the cracks"), notes: [[5,61,14,0.6], [24, 57, 15, 0.55], [42, 62, 16, 0.6], [62, 64, 15, 0.6], [80, 57, 18, 0.6]] },
        { name: "Contrabass", inst: "cello", gain: -5, pan: 0.2, send: 0.4, human: 0.2, p: {"press":0.5,"speed":0.4,"place":0.18,"vib":0.12,"vibRate":3.4,"rasp":0.45,"body":0.8,"size":1.7,"attack":1,"release":1.4}, notes: [[32,38,3.95,0.5],[36,34,3.95,0.5],[40,31,3.95,0.5],[44,33,3.95,0.5],[48,38,3.95,0.72],[52,34,3.95,0.72],[56,31,3.95,0.72],[60,33,3.95,0.72],[64,29,3.95,0.72],[68,36,3.95,0.72],[72,31,3.95,0.72],[76,33,3.95,0.72],[80,38,3.95,0.42],[84,34,3.95,0.42]] },
        { name: "Wall behind stone", inst: "saws", gain: -12, pan: 0, send: 1.1, human: 0.2, p: {"layers":8,"apart":27,"sub":0.2,"upper":0.1,"open":620,"sweep":0.35,"sweepTime":3.5,"peak":0,"drive":0.35,"vib":0.1,"slide":0,"attack":2.4,"release":3,"card":0.25}, notes: [[40,43,4.1,0.4],[40,50,4.1,0.4],[40,57,4.1,0.4],[44,45,4.1,0.4],[44,52,4.1,0.4],[44,62,4.1,0.4],[48,50,4.1,0.75],[48,57,4.1,0.75],[48,64,4.1,0.75],[52,46,4.1,0.75],[52,53,4.1,0.75],[52,60,4.1,0.75],[56,43,4.1,0.75],[56,50,4.1,0.75],[56,57,4.1,0.75],[60,45,4.1,0.75],[60,52,4.1,0.75],[60,62,4.1,0.75],[64,41,4.1,0.75],[64,48,4.1,0.75],[64,55,4.1,0.75],[68,48,4.1,0.75],[68,55,4.1,0.75],[68,62,4.1,0.75],[72,43,4.1,0.75],[72,50,4.1,0.75],[72,57,4.1,0.75],[76,45,4.1,0.75],[76,52,4.1,0.75],[76,62,4.1,0.75],[80,50,4.1,0.4],[80,57,4.1,0.4],[80,64,4.1,0.4]] },
        { name: "Knuckles on the lid", inst: "thump", gain: -1, pan: -0.3, send: 0.9, human: 0.5, p: {"drop":0.25,"tone":0.9,"hiss":0.35,"colour":260,"hissRing":0.09,"ring":0.22,"gate":0,"card":0.4}, notes: [[0,35,1,0.5],[0.9,34,1,0.36],[16,35,1,0.5],[32,35,1,0.5],[33,34,1,0.32],[48,31,1,0.8],[56,31,1,0.7],[64,31,1,0.8],[72,31,1,0.7],[80,35,1,0.5],[80.9,34,1,0.36],[92.5,35,1,0.4]] },
        { name: "Bones settling", inst: "grains", gain: 9, pan: 0.45, send: 1, human: 0.5, p: {"rate":5,"matter":0.1,"ring":0.045,"size":0.35,"scrape":0.1,"fade":0.9,"attack":0.001}, notes: [[14.6,64,1,0.4],[46.8,67,0.8,0.35],[94,62,1.1,0.4]] },
      ] };
    const catacombs = { id: "catacombs", name: "The Catacombs", group: "Music", bpm: 44, beats: 4, bars: 16, loop: true, seed: 79, about: "No melody. Two contrabasses that hardly move, closed mouths, metal, and air from somewhere below.",
      rack: { reverb: 0.62, room: 2.4, tail: 9, pre: 0.07, damp: 0.76, harsh: 0.15, lowcut: 27, highcut: 5200, tilt: -3, width: 1.3, gain: -2 },
      tracks: [
        { name: "Contrabass", inst: "cello", gain: -3.5, pan: -0.2, send: 0.45, human: 0.1, p: { press: 0.7, speed: 0.4, place: 0.19, vib: 0.04, vibRate: 3, rasp: 0.6, body: 0.85, size: 1.9, attack: 3, release: 3 }, notes: [[0, 26, 13, 0.7], [15, 26, 15, 0.6], [33, 27, 10, 0.72], [45, 26, 16, 0.65]] },
        { name: "Second bass", inst: "cello", gain: -5, pan: 0.3, send: 0.5, human: 0.1, p: { press: 0.5, speed: 0.35, place: 0.22, vib: 0.03, vibRate: 3, rasp: 0.7, body: 0.8, size: 1.8, attack: 3, release: 3 }, notes: [[6, 33, 12, 0.5], [24, 32, 12, 0.5], [42, 33, 12, 0.5]] },
        { name: "Closed mouths", inst: "choir", gain: -3, pan: 0, send: 1, human: 0.3, p: { vowel: 0.06, voices: 5, apart: 30, breath: 0.3, size: 1.25, vib: 0.25, attack: 3, release: 4 }, notes: [[18, 38, 9, 0.5], [22, 39, 7, 0.4], [50, 38, 8, 0.5], [52, 44, 7, 0.35]] },
        { name: "Bowed metal", inst: "metal", gain: -5, pan: -0.5, send: 1, human: 0.3, p: { parts: 13, wide: 0.6, bend: 0.65, rough: 0.35, restless: 0.3, attack: 4, release: 6 }, notes: [[9, 50, 5, 0.6], [36, 45, 5, 0.7], [57, 56, 3, 0.45]] },
        { name: "Air from below", inst: "air", gain: -3, pan: 0.25, send: 0.5, human: 0, p: { narrow: 7, wander: 0.6, rate: 0.12, second: 0.35, gust: 0.65, dark: 0.5, attack: 6, release: 7 }, notes: [[0, 50, 22, 0.7], [20, 43, 24, 0.7], [42, 57, 18, 0.55]] },
        { name: "Something heavy", inst: "skin", gain: 3, pan: 0.1, send: 1, human: 0.4, p: { decay: 1.6, drop: 0.4, soft: 0.95, slack: 0.4, room: 0.6, double: 0 }, notes: [[16, 23, 1, 0.6], [47, 21, 1, 0.7]] },
        { name: "Loose stones", inst: "grains", gain: -3, pan: 0.6, send: 1, human: 0.5, p: { rate: 7, matter: 0.62, ring: 0.04, size: 0.6, scrape: 0.1, fade: 0.9, attack: 0.001 }, notes: [[29, 66, 1.6, 0.5], [60, 62, 1, 0.4]] },
      ] };
    // ---------- Two new themes for the tunnels, both made of Old London: its chords (Dm Bb Gm A | Dm C Bb A), its drone and saw choir,
    //  its music box, its church bell, its hero's theme and the little fear tune. Slowed down, heard through the earth, and echoing
    const CH = [[50, 57, 62, 65], [46, 53, 62, 65], [43, 50, 58, 62], [45, 52, 61, 64], [50, 57, 62, 65], [48, 55, 60, 64], [46, 53, 58, 62], [45, 52, 57, 61]];
    const CAPRESE = [[0, 81, 2], [2, 81, 1], [3, 79, 1], [4, 77, 2], [6, 74, 2], [8, 77, 2], [10, 79, 2], [12, 81, 4], [16, 82, 2], [18, 81, 2], [20, 79, 2], [22, 77, 2], [24, 79, 4], [28, 74, 4], [32, 82, 2], [34, 79, 1], [35, 77, 1], [36, 74, 2], [40, 79, 2], [44, 82, 4], [48, 81, 2], [50, 79, 2], [52, 77, 2], [54, 76, 2], [56, 73, 4], [60, 76, 2], [62, 69, 2]], THEME = [[0, 74, 4], [4, 77, 2], [6, 81, 6], [12, 80, 2], [14, 79, 2], [16, 77, 4], [20, 74, 2], [22, 82, 6], [28, 81, 2], [30, 79, 2], [32, 79, 4], [36, 82, 2], [38, 86, 4], [42, 85, 2], [44, 82, 2], [46, 79, 2], [48, 81, 8], [56, 76, 2], [58, 79, 2], [60, 81, 2], [62, 85, 2], [64, 86, 6], [70, 85, 2], [72, 86, 2], [74, 88, 2], [76, 89, 4], [80, 88, 6], [86, 84, 2], [88, 79, 4], [92, 84, 4], [96, 82, 4], [100, 81, 2], [102, 79, 2], [104, 77, 4], [108, 74, 4], [112, 76, 4], [116, 79, 2], [118, 81, 2], [120, 85, 8]], PUMPKIN = [38, 45, 38, 45, 41, 45, 38, 44];
    const V = (wave, o) => Object.assign({ wave, attack: 0.006, pluck: 0, vib: 0, vibRate: 5.4, layers: 1, det: 9, slide: 1 }, o);
    // A. "The city above, remembered": one chord every two bars, the music box losing notes, the church bell through the earth
    const keepA = (i, k) => ((i * 7 + k * 3) % 5) !== 0 && ((i * 3 + k) % 7) !== 2;           // which notes the broken box still plays
    const boxA = []; for (const [k, start, down] of [[0, 8, 12], [1, 40, 24]]) for (const [i, m, l] of CAPRESE) if (i < 48 && keepA(i, k)) boxA.push([start + i * 0.5, m - down, l * 0.5 + 0.6, 0.5 + ((i * 13) % 5) * 0.06]);
    const themeA = { id: "cataA", name: "The city above, remembered", group: "Music", bpm: 52, beats: 4, bars: 16, loop: true, seed: 311, about: "Old London's drone and saw choir, one chord every two bars; the broken music box plays what it still remembers of the Caprese tune; St Mew's bell through the earth; the fear tune creeps in at the end.",
      rack: { lowcut: 26, highcut: 3000, tilt: -3, wow: 0.25, echo: 0.36, echoTime: 0.865, echoBack: 0.55, echoDark: 0.75, echoBlur: 0.6, reverb: 0.6, room: 2.2, tail: 7, pre: 0.05, damp: 0.72, harsh: 0.12, age: 0.25, width: 1.3, gain: -6 },
      tracks: [
        { name: "Drone", inst: "chip", gain: -2, pan: 0, send: 0.4, human: 0, p: V(1, { attack: 1.6 }), notes: CH.map((c, k) => [k * 8, c[0] - 12, 8.6, 0.7]) },
        { name: "Below the drone", inst: "chip", gain: -6, pan: 0, send: 0.3, human: 0, p: V(0, { attack: 2 }), notes: CH.map((c, k) => [k * 8, c[0] - 24, 8.8, 0.7]) },
        { name: "Saw choir", inst: "chip", gain: -19, pan: 0.15, send: 0.9, human: 0.1, p: V(4, { attack: 2.6, layers: 2, det: 9 }), notes: CH.flatMap((c, k) => c.slice(1).map((n) => [k * 8 + 0.2, n - 12, 8.2, 0.5])) },
        { name: "Broken music box", inst: "bell", gain: -7, pan: -0.3, send: 0.9, human: 0.35, p: { kind: 0, ring: 1.6, sour: 18 }, notes: boxA },
        { name: "St Mew's, through the earth", inst: "bell", gain: -5, pan: 0.25, send: 1, human: 0, p: { kind: 1, ring: 1.4, sour: 6 }, notes: [[0, 50, 4, 0.6], [32, 50, 4, 0.45]] },
        { name: "The fear tune", inst: "chip", gain: -12, pan: -0.1, send: 0.7, human: 0.2, p: V(1, { attack: 0.04 }), notes: Array.from({ length: 14 }, (_, k) => [50 + k, PUMPKIN[k % 8] - 12, 0.75, 0.3 + k * 0.03]) },
      ] };
    // B. "The hero's theme, hollowed out": the Whiskers theme from the rooftops, one note a beat, two octaves of ghost under it
    const themeB = { id: "cataB", name: "The hero's theme, hollowed out", group: "Music", bpm: 46, beats: 4, bars: 16, loop: true, seed: 523, about: "The Whiskers theme from the rooftops, slow, an octave down, with a triangle ghost under it; a thin pulse chord; a heart beating far off; bells answering from somewhere above.",
      rack: { lowcut: 24, highcut: 3600, tilt: -2, wow: 0.2, skull: 0.15, echo: 0.4, echoTime: 1.304, echoBack: 0.6, echoDark: 0.7, echoBlur: 0.7, reverb: 0.65, room: 2.6, tail: 9, pre: 0.06, damp: 0.7, harsh: 0.15, age: 0.2, width: 1.5, gain: -6 },
      tracks: [
        { name: "Hollow chord", inst: "chip", gain: -18, pan: 0, send: 0.8, human: 0, p: V(3, { attack: 3, layers: 2, det: 14 }), notes: CH.flatMap((c, k) => [c[1], c[2]].map((n) => [k * 8, n - 12, 8.2, 0.5])) },
        { name: "Below", inst: "chip", gain: -11, pan: 0, send: 0.3, human: 0, p: V(0, { attack: 2 }), notes: CH.map((c, k) => [k * 8, c[0] - 24, 8.6, 0.7]) },
        { name: "The hero's theme", inst: "chip", gain: -7, pan: -0.15, send: 0.8, human: 0.15, p: V(0, { attack: 0.12, vib: 0.012 }), notes: THEME.filter(([i]) => i < 64).map(([i, m, l]) => [i, m - 12, l * 0.95, 0.6]) },
        { name: "Its ghost", inst: "chip", gain: -14, pan: 0.2, send: 0.9, human: 0.15, p: V(1, { attack: 0.2 }), notes: THEME.filter(([i]) => i < 64).map(([i, m, l]) => [i + 0.12, m - 24, l * 0.9, 0.5]) },
        { name: "A heart, far off", inst: "chip", gain: -10, pan: 0, send: 0.6, human: 0.05, p: V(0, { pluck: 1, slide: 0.27 }), notes: CH.flatMap((c, k) => [[k * 8, 50, 0.35, 0.7], [k * 8 + 0.55, 50, 0.3, 0.5]]) },
        { name: "Bells from above", inst: "bell", gain: -2, pan: 0.35, send: 1, human: 0.3, p: { kind: 0, ring: 2, sour: 10 }, notes: [[14, CH[1][3] + 12, 2, 0.5], [30, CH[3][3] + 12, 2, 0.45], [46, CH[5][3] + 12, 2, 0.5], [61, CH[7][3] + 12, 2, 0.4]] },
      ] };
    // The tunnels play both themes, blended by where he is (p3, MIXMAP). The old tunnels piece and the chamber piece are kept for later
    return { cataA: themeA, cataB: themeB, court: breathes, cataOld: catacombs };
  }

  // =====================================================================
  //  SOUND: the Mozzarella Run chiptune + glitch engine, taken into the dark.
  //  One slow adaptive piece in D harmonic minor. G.zone colours it:
  //    street: music box ("Caprese Groove", half asleep)   roof: organ and a lonely voice
  //    sewer: the same, sunk five tones lower              harbour: a wheezing squeezebox
  //  `fear` (0..1) is a catcher nearby: heartbeat, "Pumpkin Creep", tritones.
  //  `fury` (0..1) is the fast heroic Whiskers theme. Written, tested, and saved
  //  for later chapters: call Snd.fury(1) to unleash it.
  //  Under the church the band stops. What is left is the deep music (p31): a drone for the tunnels, and in the Riddler's
  //  chamber the theme of "Below the Styx" at 54 beats a minute. playBelow adds the rare event: iron, a chain, one drop of water.
  //  Around it lives a soundscape: wind, drips, bells, howls, creaks, whispers.
  // =====================================================================
  const Snd = (() => {
    const LEN = 256; let ac = null, master, music, dry, wet, filt, sfx, noiseBuf, pulse, windG, windF, playing = false, timer = null, nextT = 0, step = 0, on = true;
    let voxOut, whisperIn, voxN = 0, fury = 0, furyTo = 0, fear = 0, fearTo = 0, STEP = 60 / 88 / 4, whG, whF, tavG, tavF, waterG, ambT = 2, glitch = null, xpose = 0, rid = 0, styx = null, below = false, waterF, styxT = 14, styxV = 0;
    const mtof = (m) => 440 * Math.pow(2, (m + xpose - 69) / 12);
    function init() {
      if (ac) { if (ac.state === "suspended") ac.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        ac = new AC();
        master = ac.createGain(); master.gain.value = on ? 0.85 : 0; const comp = ac.createDynamicsCompressor(); master.connect(comp); comp.connect(ac.destination);
        noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const ir = ac.createBuffer(2, ac.sampleRate * 2.6, ac.sampleRate);          // a stone alley, made of decaying noise
        for (let c = 0; c < 2; c++) { const q = ir.getChannelData(c); let lp = 0; for (let i = 0; i < q.length; i++) { const t = i / q.length; lp += ((Math.random() * 2 - 1) - lp) * (0.5 - t * 0.4); q[i] = lp * Math.pow(1 - t, 2.6); } }
        const rev = ac.createConvolver(); rev.buffer = ir; const rg = ac.createGain(); rg.gain.value = 0.9; rev.connect(rg); rg.connect(master);
        filt = ac.createBiquadFilter(); filt.type = "lowpass"; filt.frequency.value = 14000; music = ac.createGain(); music.gain.value = 0.62; music.connect(filt); filt.connect(master);
        wet = ac.createGain(); wet.gain.value = 0.5; filt.connect(wet); wet.connect(rev);
        sfx = ac.createGain(); sfx.gain.value = 0.75; sfx.connect(master); const sw = ac.createGain(); sw.gain.value = 0.28; sfx.connect(sw); sw.connect(rev);
        const n = 32, re = new Float32Array(n), im = new Float32Array(n); for (let k = 1; k < n; k++) { re[k] = Math.sin(Math.PI * k * 0.5) / (Math.PI * k); im[k] = (1 - Math.cos(Math.PI * k * 0.5)) / (Math.PI * k); } pulse = ac.createPeriodicWave(re, im);
        const ws = ac.createBufferSource(); ws.buffer = noiseBuf; ws.loop = true; windF = ac.createBiquadFilter(); windF.type = "bandpass"; windF.Q.value = 2.2; windF.frequency.value = 400; windG = ac.createGain(); windG.gain.value = 0.1; ws.connect(windF); windF.connect(windG); windG.connect(master); ws.start();
        // a second, thinner wind that whistles through chimneys; water; and everything heard through a tavern wall
        const w2 = ac.createBufferSource(); w2.buffer = noiseBuf; w2.loop = true; w2.playbackRate.value = 0.83; whF = ac.createBiquadFilter(); whF.type = "bandpass"; whF.Q.value = 26; whF.frequency.value = 900; whG = ac.createGain(); whG.gain.value = 0; w2.connect(whF); whF.connect(whG); whG.connect(master); whG.connect(rev); w2.start();
        const w3 = ac.createBufferSource(); w3.buffer = noiseBuf; w3.loop = true; w3.playbackRate.value = 0.5; const wf = waterF = ac.createBiquadFilter(); wf.type = "lowpass"; wf.frequency.value = 520; waterG = ac.createGain(); waterG.gain.value = 0; w3.connect(wf); wf.connect(waterG); waterG.connect(master); w3.start();
        // everybody's throat ends here; a little of the street comes back with it
        voxOut = ac.createGain(); voxOut.gain.value = 0.9; voxOut.connect(master); const vw = ac.createGain(); vw.gain.value = 0.34; voxOut.connect(vw); vw.connect(rev);
        // the catchers' whisper: a long cold hall plus two echoes that wander from ear to ear
        const ir2 = ac.createBuffer(2, ac.sampleRate * 5.5, ac.sampleRate); for (let c = 0; c < 2; c++) { const q = ir2.getChannelData(c); let lo = 0; for (let i = 0; i < q.length; i++) { const t = i / q.length, n = Math.random() * 2 - 1; lo += (n - lo) * (0.85 - t * 0.55); q[i] = lo * Math.pow(1 - t, 3.2) * (i < ac.sampleRate * 0.03 ? i / (ac.sampleRate * 0.03) : 1); } }
        const hall = ac.createConvolver(); hall.buffer = ir2; whisperIn = ac.createGain(); const wd = ac.createGain(), hg = ac.createGain(); wd.gain.value = 1; hg.gain.value = 0.75; whisperIn.connect(wd); wd.connect(master); whisperIn.connect(hall); hall.connect(hg); hg.connect(master);
        for (const [dt, fb, side] of [[0.43, 0.46, -1], [0.71, 0.4, 1]]) { const dl = ac.createDelay(2), g = ac.createGain(), lp = ac.createBiquadFilter(), p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(), l = ac.createOscillator(), lg = ac.createGain(); dl.delayTime.value = dt; g.gain.value = fb; lp.type = "lowpass"; lp.frequency.value = 2600; whisperIn.connect(dl); dl.connect(lp); lp.connect(g); g.connect(dl); lp.connect(p); p.connect(master); p.connect(hall); if (p.pan) { l.frequency.value = 0.09 + dt * 0.1; lg.gain.value = 0.85 * side; l.connect(lg); lg.connect(p.pan); l.start(); } }
        tavF = ac.createBiquadFilter(); tavF.type = "lowpass"; tavF.frequency.value = 500; tavG = ac.createGain(); tavG.gain.value = 0; tavF.connect(tavG); tavG.connect(master);
      } catch (e) { ac = null; }
    }
    function tone(bus, wave, f, t, dur, vol, o = {}) {
      if (vol < 0.0006) return;
      const s = ac.createOscillator(), g = ac.createGain(), a = o.a || 0.006;
      if (wave === "pulse") s.setPeriodicWave(pulse); else s.type = wave;
      s.frequency.setValueAtTime(f, t); if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, t + dur); if (o.det) s.detune.value = o.det;
      if (o.vib) { const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 5.4; lg.gain.value = f * o.vib; l.connect(lg); lg.connect(s.frequency); l.start(t + 0.08); l.stop(t + dur + 0.05); }
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + a); if (!o.pluck) g.gain.setValueAtTime(vol, t + Math.max(a, dur * 0.65)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(g); g.connect(bus); s.start(t); s.stop(t + dur + 0.03);
    }
    function noise(bus, t, dur, vol, type, f, to, q) {
      if (vol < 0.0006) return;
      const s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noiseBuf; fl.type = type; if (q) fl.Q.value = q; fl.frequency.setValueAtTime(f, t); if (to) fl.frequency.exponentialRampToValueAtTime(to, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(fl); fl.connect(g); g.connect(bus); s.start(t, Math.random()); s.stop(t + dur + 0.02);
    }
    const bell = (t, m, dur, v) => { const f = mtof(m); tone(music, "sine", f, t, dur, v, { pluck: true }); tone(music, "sine", f * 2.76, t, dur * 0.5, v * 0.3, { pluck: true }); tone(music, "sine", f * 5.4, t, dur * 0.2, v * 0.14, { pluck: true }); };
    const kick = (t, v) => { tone(music, "sine", 150, t, 0.17, v, { to: 40, pluck: true }); noise(music, t, 0.012, v * 0.3, "highpass", 3000); };
    const snare = (t, v) => { noise(music, t, 0.13, v, "bandpass", 1700); tone(music, "triangle", 210, t, 0.07, v * 0.5, { to: 130 }); };
    // Dm Bb Gm A | Dm C Bb A
    const CH = [[50, 57, 62, 65], [46, 53, 62, 65], [43, 50, 58, 62], [45, 52, 61, 64], [50, 57, 62, 65], [48, 55, 60, 64], [46, 53, 58, 62], [45, 52, 57, 61]];
    const map = (a) => new Map(a.map(([s, n, l]) => [s, [n, l]]));
    // The Whiskers theme (new, 8 bars)
    const THEME = map([[0, 74, 4], [4, 77, 2], [6, 81, 6], [12, 80, 2], [14, 79, 2], [16, 77, 4], [20, 74, 2], [22, 82, 6], [28, 81, 2], [30, 79, 2], [32, 79, 4], [36, 82, 2], [38, 86, 4], [42, 85, 2], [44, 82, 2], [46, 79, 2], [48, 81, 8], [56, 76, 2], [58, 79, 2], [60, 81, 2], [62, 85, 2],
      [64, 86, 6], [70, 85, 2], [72, 86, 2], [74, 88, 2], [76, 89, 4], [80, 88, 6], [86, 84, 2], [88, 79, 4], [92, 84, 4], [96, 82, 4], [100, 81, 2], [102, 79, 2], [104, 77, 4], [108, 74, 4], [112, 76, 4], [116, 79, 2], [118, 81, 2], [120, 85, 8]]);
    // "Caprese Groove" opening from Mozzarella Run, played at half speed by a broken music box
    const CAPRESE = map([[0, 81, 2], [2, 81, 1], [3, 79, 1], [4, 77, 2], [6, 74, 2], [8, 77, 2], [10, 79, 2], [12, 81, 4], [16, 82, 2], [18, 81, 2], [20, 79, 2], [22, 77, 2], [24, 79, 4], [28, 74, 4], [32, 82, 2], [34, 79, 1], [35, 77, 1], [36, 74, 2], [40, 79, 2], [44, 82, 4], [48, 81, 2], [50, 79, 2], [52, 77, 2], [54, 76, 2], [56, 73, 4], [60, 76, 2], [62, 69, 2]]);
    const PUMPKIN = [38, 45, 38, 45, 41, 45, 38, 44];
    // the fast heroic arrangement, for the fights and chases of later chapters
    function heroStep(s, t, k) {
      const bar = (s >> 4) & 15, s16 = s & 15, c = CH[bar & 7], arp = [0, 2, 3, 1, 2, 3, 2, 1][s16 & 7];
      tone(music, "pulse", mtof(c[arp] + 24), t, STEP * 1.6, 0.02 * k, { pluck: true }); tone(music, "sawtooth", mtof(c[arp] + 24), t, STEP * 0.7, 0.008 * k, { pluck: true });
      if ((s16 & 3) !== 1) { const n = c[0] - 12 + ((s16 & 3) === 3 ? 12 : 0); tone(music, "triangle", mtof(n), t, STEP * 0.95, 0.2 * k); tone(music, "sawtooth", mtof(n), t, STEP * 0.8, 0.03 * k); }
      if (s16 === 0 || s16 === 8 || (s16 === 10 && bar & 1)) kick(t, 0.34 * k); if (s16 === 4 || s16 === 12 || ((bar & 3) === 3 && s16 >= 13)) snare(t, 0.16 * k); noise(music, t, 0.03, 0.03 * k, "highpass", 8000);
      const l = THEME.get(s & 127); if (l) { tone(music, "square", mtof(l[0]), t, STEP * l[1] * 0.95, 0.05 * k, { vib: l[1] >= 4 ? 0.008 : 0 }); tone(music, "pulse", mtof(l[0] + (bar >= 8 ? 12 : -12)), t, STEP * l[1] * 0.9, 0.022 * k); }
    }
    function fearLayer(s, t) {
      const s16 = s & 15;
      if (fear > 0.05) {
        if (s16 === 0 || s16 === 3) tone(music, "sine", 60, t, 0.2, 0.5 * fear, { to: 34, pluck: true });
        if (!(s & 3)) { const n = PUMPKIN[(s >> 2) & 7]; tone(music, "triangle", mtof(n), t, STEP * 3, 0.15 * fear, { a: 0.03 }); }
        if ((s & 31) === 16) for (const n of [62, 68, 73]) tone(music, "sawtooth", mtof(n), t, STEP * 14, 0.011 * fear, { a: 0.5, vib: 0.012 });
      }
    }
    function playStep(s, t) {
      if (below) { playBelow(s, t); return; }
      const bar = (s >> 4) & 15, s16 = s & 15, c = CH[(bar >> 1) & 7], z = G.mode === "select" ? "street" : G.zone, hush = fear > 0.5 ? 0.35 : 1, dn = z === "sewer" ? -5 : 0;
      if (fury > 0.05) heroStep(s, t, fury);
      if ((s & 31) === 0) {                                      // two-bar breaths: a drone and a choir of detuned saws
        tone(music, "triangle", mtof(c[0] - 12 + dn), t, STEP * 34, 0.19, { a: 1.2 }); tone(music, "sine", mtof(c[0] - 24 + dn), t, STEP * 34, 0.1, { a: 1.5 });
        for (const n of c.slice(1)) for (const d of [-9, 8]) tone(music, "sawtooth", mtof(n + dn), t, STEP * 33, 0.009, { a: 1.6, det: d });
        if (z === "roof" || z === "church") for (const n of c) { tone(music, "square", mtof(n + 12), t, STEP * 30, 0.011, { a: 0.5 }); tone(music, "sine", mtof(n + 24), t, STEP * 30, 0.016, { a: 0.6 }); }
        if (z === "harbour") for (const n of c.slice(1, 3)) for (const d of [-14, 14]) tone(music, "pulse", mtof(n), t, STEP * 22, 0.015, { a: 0.6, det: d, vib: 0.006 });
      }
      if ((z === "street" || z === "dark" || z === "alley" || z === "home" || z === "harbour" || z === "tavern") && bar < 10 && s16 % 2 === 0) { const m = CAPRESE.get((s >> 1) & 63); if (m && hash(s, Math.floor(time / 60)) > 0.3) bell(t + Math.random() * 0.02, m[0] - (z === "dark" ? 12 : 0), 2.2, 0.036 * hush); }
      if ((z === "roof" || z === "church") && s16 % 4 === 0) { const l = THEME.get((s >> 2) & 63); if (l) { tone(music, "sine", mtof(l[0]), t, STEP * l[1] * 3.8, 0.06 * hush, { a: 0.12, vib: 0.012 }); tone(music, "triangle", mtof(l[0] - 12), t, STEP * l[1] * 3.6, 0.022 * hush, { a: 0.2 }); } }       // the hero's theme, four times slower, half remembered
      if (z === "harbour" && s16 % 4 === 0 && bar >= 8) { const l = THEME.get(((s >> 2) & 31) + 32); if (l) for (const d of [-12, 12]) tone(music, "pulse", mtof(l[0] - 12), t, STEP * l[1] * 3.4, 0.022 * hush, { a: 0.09, det: d, vib: 0.008 }); }
      if (z === "sewer" && s16 % 4 === 2 && Math.random() < 0.3) { const sc = [57, 58, 62, 64, 65, 68]; bell(t, sc[Math.floor(Math.random() * 6)] + 12, 3, 0.03); }
      if (s === 128 && z !== "sewer" && z !== "tavern") toll(t, 0.06);
      fearLayer(s, t);
    }
    // One-off sounds from somewhere in the city, chosen by where he is
    function ambience() {
      const z = G.mode === "select" ? "roof" : G.zone, p = Math.random() * 1.6 - 0.8, far = 0.25 + Math.random() * 0.5;
      const list = { street: ["howl", "chain", "shutter", "door", "bells", "shutter"], dark: ["shutter", "owl", "howl", "shutter", "chain", "laugh"], roof: ["howl", "bells", "shutter", "chain", "owl"], church: ["owl", "owl", "bells", "howl"], harbour: ["creak", "creak", "shipbell", "horn", "gull"], sewer: ["drip", "drip", "drip", "drip", "rumble", "chain"], cata: ["rumble", "chain", "rumble", "bones", "bones"], tavern: ["clink", "clink", "laugh", "mutter"], home: ["clink", "mutter", "snore", "clock", "clock"], alley: ["shutter", "drip", "chain", "howl"] }[z];
      fx(list[Math.floor(Math.random() * list.length)], far, p); ambT = z === "cata" ? 14 + Math.random() * 26 : z === "sewer" ? 0.5 + Math.random() * 1.8 : z === "tavern" ? 1 + Math.random() * 3 : 4 + Math.random() * 8;
    }
    const JIG = [62, 65, 69, 65, 74, 69, 65, 69, 60, 64, 67, 64, 72, 67, 64, 67, 62, 65, 69, 74, 77, 74, 69, 65, 64, 61, 57, 61, 62, 0, 62, 0];
    let jigT = 0, jigN = 0;
    function toll(t, v) { for (const [r, a, d] of [[0.5, 1, 4.5], [1, 0.7, 3.4], [1.19, 0.5, 2.6], [1.5, 0.35, 2], [2.02, 0.3, 1.5], [2.74, 0.15, 1]]) tone(music, "sine", 146.8 * r, t, d, v * a, { pluck: true }); }
    function tick() {
      if (!ac || !playing) return;
      fury += (furyTo - fury) * 0.02; fear += (fearTo - fear) * 0.03; STEP = 60 / mixn(88, 132, clamp(fury * 1.4, 0, 1)) / 4;
      const down = G.mode !== "select" && G.mode !== "leap" && G.zone === "cata"; if (down !== below) goBelow(down);
      if (!deep.asked && (below || (G.mode === "play" && G.fish >= 2))) askDeep();
      if (below) { const n0 = ac.currentTime; styxT -= 0.025; rid += ((COURT_MUSIC ? clamp((27 - Math.hypot(P.x - COURT.x, P.z - COURT.z)) / 11, 0, 1) * (P.y > CF - 2 ? 1 : 0) : 0) - rid) * 0.012; deepStep(n0); if (styxT < 0) { if (G.mode !== "pause") { const v = (0.07 + Math.random() * 0.12) * (1 - rid * 0.6); drop(n0 + 0.03, v); if (Math.random() < 0.18) drop(n0 + 1.4 + Math.random() * 2.6, v * 0.5); } styxT = 16 + 62 * Math.pow(Math.random(), 1.4); } styxV = (styxV + (Math.random() - 0.5) * 0.06) * 0.994; styx.howl.frequency.setTargetAtTime(420 + 260 * Math.tanh(styxV * 2), n0, 0.3); }
      const now = ac.currentTime, g = windAt(), play = G.mode !== "select", w = clamp((G.wz - 0.1) / 1.5, 0, 1);
      windG.gain.setTargetAtTime(0.02 + g * 0.17, now, 0.4); windF.frequency.setTargetAtTime(210 + g * 480, now, 0.5); whG.gain.setTargetAtTime(Math.max(0, g - 0.55) * 0.5 * w, now, 0.5); whF.frequency.setTargetAtTime(620 + Math.sin(time * 0.5) * 160 + g * 420, now, 0.6);
      waterG.gain.setTargetAtTime(!play ? 0 : G.zone === "harbour" ? 0.1 + 0.05 * Math.sin(time * 0.9) : G.zone === "sewer" ? 0.085 : below ? 0.5 * Math.pow(clamp(1 - Math.hypot(Math.max(0, P.x - RIVER.x1), Math.max(0, RIVER.z0 - P.z) * 0.8, Math.max(0, P.y - RF) * 1.3) / 40, 0, 1), 1.6) * (0.62 + 0.38 * clamp(1 - Math.hypot(P.x - 20, P.z - 94) / 34, 0, 1)) : 0, now, below ? 0.35 : 0.8); waterF.frequency.setTargetAtTime(below ? (P.y < CF - 3 ? 480 + 1500 * Math.pow(clamp(1 - Math.hypot(P.x - 20, P.z - 94) / 38, 0, 1), 1.3) : 210) : 520, now, 0.4);
      let td = 99; if (play && P.y > -2) for (const t of taverns) td = Math.min(td, Math.hypot(P.x - t.x, P.z - t.z)); const inn = G.zone === "tavern"; tavG.gain.setTargetAtTime(inn ? 0.8 : clamp(1 - (td - 7) / 24, 0, 1) * 0.5, now, 0.4); tavF.frequency.setTargetAtTime(inn ? 5200 : 420 + clamp(1 - (td - 7) / 9, 0, 1) * 700, now, 0.3);
      if (td < 32) { if (jigT < now) jigT = now + 0.05; while (jigT < now + 0.2) { const n = JIG[jigN & 31], d = 0.19; if (n) { tone(tavF, "sawtooth", 440 * 2 ** ((n + 12 - 69) / 12), jigT, d * 0.95, 0.045, { vib: 0.01 }); if (!(jigN & 3)) tone(tavF, "triangle", 440 * 2 ** ((n - 12 - 69) / 12), jigT, d * 2, 0.07, { pluck: true }); } if (!(jigN & 3)) noise(tavF, jigT, 0.06, 0.07, "lowpass", 200); if (Math.random() < 0.16) noise(tavF, jigT, 0.25, 0.05, "bandpass", 300 + Math.random() * 500, 260, 5); jigT += d; jigN++; } }
      ambT -= 0.025; if (ambT < 0 && G.mode !== "pause") ambience();
      if (nextT < ac.currentTime - 0.3) nextT = ac.currentTime + 0.05;
      while (nextT < ac.currentTime + 0.15) {
        const q = glitch; let s = step, len = STEP; xpose = 0;
        if (q) { if (q.type === "stutter") s = q.hold + (q.n & 1); else if (q.type === "reverse") s = (q.hold - q.n + LEN) % LEN; else if (q.type === "tape") len = STEP * (1 + q.n * 0.09); else if (q.type === "xpose") xpose = q.xp; else if (q.type === "switch") s = (s + 128) % LEN; }
        playStep(s, nextT);
        if (q) {
          if (q.type === "stutter") playStep(s, nextT + STEP / 2);
          if (q.type === "layer") playStep((s * 2 + 64) % LEN, nextT + STEP / 2);
          if (++q.n >= q.len) { const tape = q.type === "tape"; glitch = null; filt.frequency.cancelScheduledValues(nextT); filt.frequency.setValueAtTime(tape ? 320 : 14000, nextT); filt.frequency.exponentialRampToValueAtTime(14000, nextT + 0.5); }
        }
        nextT += len; step = (step + 1) % LEN;
      }
    }
    // ---------- Below. The deep music arrives from its own thread; until then a plain drone holds the place
    // The Riddler's own piece ("The Chamber Breathes", in p31) is put aside for later. While this is false his room is heard as catacombs, and the piece is not even worked out
    const COURT_MUSIC = false;
    const deep = { cata: null, court: null, asked: false, src: {}, vol: {}, lp: {}, t0: {} };
    function askDeep() {
      deep.asked = true; try {
        const w = new Worker(URL.createObjectURL(new Blob([`${soundKit}; const K = soundKit(); onmessage = (e) => { for (const [k, p] of e.data) { const r = K.renderNow(p, 22050); postMessage([k, r.l, r.r], [r.l.buffer, r.r.buffer]); } close(); };`], { type: "text/javascript" })));
        w.onmessage = (e) => { const [k, l, r] = e.data, b = ac.createBuffer(2, l.length, 22050); b.getChannelData(0).set(l); b.getChannelData(1).set(r); deep[k] = b; if (k !== "court") deep.cata = deep.cata || b; };       // deep.cata: the tunnels have music (either theme)
        w.postMessage(Object.entries(deepMusic()).filter(([k]) => k === "cataA" || k === "cataB" || (COURT_MUSIC && k === "court")));
      } catch (e) { }
    }
    // Both tunnel themes, one map. Each place leans to one of them: the city remembered near the church stair and the north walks,
    // the hero's theme hollowed out by the river and in the deep south. Between them, and now and then on their own, the two are
    // heard together, the fainter one darkened as if it came down the next passage. [x, z, lean to B, reach] in metres
    const MIXMAP = [[28, 48, 0, 16], [60, 78, 0.05, 14], [95, 71, 0.1, 14], [56, 67, 0.5, 6], [98, 60, 0.4, 7], [44, 96, 0.5, 6], [118, 88, 0.3, 10], [64, 110, 0.4, 13], [85, 116, 0.5, 10], [117, 117, 0.6, 15],
      [64, 140, 0.7, 12], [49, 137, 0.5, 5], [36, 140, 0.85, 8], [98, 142, 0.75, 11], [100, 150, 0.75, 10], [9, 72, 0.55, 10], [9, 92, 0.9, 8], [15, 130, 1, 28]];
    let mixB = -1, mixTo = 0;
    function mixAt(x, z) { let s = 0, w = 0; for (const [ax, az, m, r] of MIXMAP) { const q = Math.exp(-((x - ax) ** 2 + (z - az) ** 2) / (r * r)); s += q * m; w += q; } return w > 1e-9 ? s / w : 0.5; }
    function drift(t) { return clamp(Math.sin(t * 0.0647 + 1.3) * 0.6 + Math.sin(t * 0.0416 + 4.1) * 0.6 - 0.35, 0, 1); }   // about a quarter of the time, the other theme comes in on its own
    function beatsOf(k, now) { const b = deep[k]; return ((((now - deep.t0[k]) % b.duration) + b.duration) % b.duration) / b.duration; }   // where in its 64 beats (as 0..1)
    function startDeep(k, now, at) {
      const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 900; f.Q.value = 0.5; s.buffer = deep[k]; s.loop = true; g.gain.value = 0;
      s.connect(f); f.connect(g); g.connect(styx.vol); const off = at * deep[k].duration; s.start(now + 0.05, off); deep.src[k] = s; deep.vol[k] = g; deep.lp[k] = f; deep.t0[k] = now + 0.05 - off;
    }
    function stopDeep(k, now, fade) { const s = deep.src[k], g = deep.vol[k]; g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, fade); s.stop(now + fade * 6); setTimeout(() => g.disconnect(), fade * 6000 + 200); deep.src[k] = null; }
    function deepStep(now) {                                       // who is heard, and how much. The chamber's piece begins at its beginning each time he comes
      mixTo = clamp((mixAt(P.x, P.z) - 0.5) * 1.6 + 0.5, 0, 1); mixTo += (0.5 - mixTo) * drift(time) * 0.75; if (mixB < 0) mixB = mixTo; mixB += (mixTo - mixB) * (1 - Math.exp(-clamp(now - (deep.last || now), 0, 0.5) / 3)); deep.last = now;       // about three seconds behind him; the map leans firmly, only the crypts and the drift bring both
      const gA = Math.cos(mixB * Math.PI / 2), gB = Math.sin(mixB * Math.PI / 2);
      for (const [k, v] of [["cataA", gA * (1 - rid)], ["cataB", gB * (1 - rid)], ["court", rid]]) {
        const o = k === "cataA" ? "cataB" : k === "cataB" ? "cataA" : null, lead = o && deep.src[o] ? o : null;
        if (deep[k] && !deep.src[k] && below && v > 0.015) startDeep(k, now, lead ? beatsOf(lead, now) : 0);       // a theme that comes in comes in on the same chord as the one playing
        if (!deep.src[k]) continue;
        if (lead && v < 0.3 && v <= (k === "cataA" ? gB : gA) * (1 - rid) && below) { const d = Math.abs(beatsOf(k, now) - beatsOf(lead, now)); if (Math.min(d, 1 - d) * 64 > 3) { stopDeep(k, now, 0.8); startDeep(k, now, beatsOf(lead, now)); } }   // the slower one drifts off the chord; while it is faint and far it is put back on it
        deep.vol[k].gain.setTargetAtTime(v * 0.95, now, 1.1); deep.lp[k].frequency.setTargetAtTime(k === "court" ? 20000 : 600 * Math.pow(30, Math.pow(Math.min(1, v / Math.max(0.05, 1 - rid)), 1.6)), now, 1.1);
        if (!below || v < 0.004) { deep.gone = deep.gone || {}; deep.gone[k] = (deep.gone[k] || 0) + 1; if (deep.gone[k] > 300) { stopDeep(k, now, 0.3); deep.gone[k] = 0; } } else if (deep.gone) deep.gone[k] = 0;
      }
      const q = deep.cata ? 0.2 * (1 - rid) : 1 - rid * 0.7; styx.dv.gain.setTargetAtTime(0.1 * q, now, 1.5); styx.sg.gain.setTargetAtTime(0.15 * q, now, 1.5);
    }
    function makeStyx() { const it = styxSteps(); for (;;) { const q = it.next(); if (q.done) return q.value; } }
    function* prepare() { if (!ac || styx) return; const q = yield* styxSteps(); if (!styx) styx = q; }
    function* styxSteps() {
      const q = {}, gain = (v) => { const g = ac.createGain(); g.gain.value = v; return g; }, osc = (type, f, det) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; if (det) o.detune.value = det; return o; };
      // the cave: early knocks and a tail that loses its highs. Made at 22 kHz like the original, then stretched to this card's rate
      const SR = 22050, len = Math.floor(4.2 * SR), n2 = Math.floor(4.2 * ac.sampleRate), ir = ac.createBuffer(2, n2, ac.sampleRate), rand = rng(666);
      for (let c = 0; c < 2; c++) { const d = new Float32Array(len + 2), out = ir.getChannelData(c), pre = Math.floor(0.035 * SR); let y = 0; for (let i = pre; i < len; i++) { const t = (i - pre) / SR, k = 0.55 * Math.exp(-t * 1.6) + 0.05; y += k * ((rand() * 2 - 1) - y); d[i] = y * Math.exp((-t * 6.9) / 4.2) * 2.2; } for (const [tt, a] of [[0.051, 0.5], [0.083, 0.35], [0.127, 0.3], [0.171, 0.22]]) d[Math.floor((tt + c * 0.007) * SR)] += a; yield; for (let i = 0; i < n2; i++) { if (i === n2 >> 1) yield; const p = (i * SR) / ac.sampleRate, k = p | 0; out[i] = d[k] + (d[k + 1] - d[k]) * (p - k); } yield; }
      q.cave = ac.createConvolver(); q.cave.buffer = ir; q.in = gain(1); q.in.connect(q.cave); const wg = gain(0.9); q.cave.connect(wg); q.dry = gain(0.8); q.rug = gain(1); const r1 = gain(0.72), r2 = gain(0.42); q.rug.connect(r1); q.rug.connect(r2); r1.connect(q.dry); r2.connect(q.in);
      q.drop = gain(1); const d1 = gain(0.45); q.drop.connect(d1); d1.connect(q.dry); q.drop.connect(q.in); for (const [tm, fb, side] of [[0.62, 0.16, -0.8], [0.97, 0.1, 0.8]]) { const dl = ac.createDelay(1), g = gain(fb), lp = ac.createBiquadFilter(), p = ac.createStereoPanner ? ac.createStereoPanner() : gain(1); dl.delayTime.value = tm; lp.type = "lowpass"; lp.frequency.value = 2100; if (p.pan) p.pan.value = side; q.drop.connect(dl); dl.connect(lp); lp.connect(g); g.connect(dl); lp.connect(p); const o = gain(0.2); p.connect(o); o.connect(q.dry); o.connect(q.in); }
      yield; q.card = ac.createBiquadFilter(); q.card.type = "lowpass"; q.card.frequency.value = 9800; q.vol = gain(0.0001); wg.connect(q.card); q.dry.connect(q.card); q.card.connect(q.vol); q.vol.connect(music);
      q.echo = gain(0); sfx.connect(q.echo); voxOut.connect(q.echo); const e2 = ac.createConvolver(); e2.buffer = ir; const eg = gain(0.8); q.echo.connect(e2); e2.connect(eg); eg.connect(master); q.voice = e2;     // paws, stones and voices ring in the same cave
      yield; q.vib = osc("sine", 4.5); q.vibA = gain(5); q.vib.connect(q.vibA); q.vib.start();
      const lp = ac.createBiquadFilter(), lfo = osc("sine", 1 / 16), la = gain(90); lp.type = "lowpass"; lp.frequency.value = 230; lp.Q.value = 2.5; lfo.connect(la); la.connect(lp.frequency); lfo.start(); q.swell = gain(0.75); lp.connect(q.swell); const dg = bus(q, 0, 0.7, 0.5), dv = gain(0.1); q.swell.connect(dv); dv.connect(dg); q.dv = dv;
      for (const [m, d] of [[38, -6], [38, 6], [45, -3], [45, 4]]) { const o = osc("sawtooth", 440 * 2 ** ((m - 69) / 12), d); o.connect(lp); o.start(); } const sub = osc("sine", 440 * 2 ** ((26 - 69) / 12)), sg = gain(0.15); sub.connect(sg); sg.connect(bus(q, 0, 0.9, 0.1)); q.sg = sg; sub.start();
      const ws = ac.createBufferSource(); ws.buffer = noiseBuf; ws.loop = true; ws.playbackRate.value = 0.46; q.howl = ac.createBiquadFilter(); q.howl.type = "bandpass"; q.howl.Q.value = 6; q.howl.frequency.value = 420; const hg = gain(0.11); ws.connect(q.howl); q.howl.connect(hg); hg.connect(bus(q, 0, 0.4, 0.8)); ws.start(); return q;
    }
    function bus(q, pan, d, w) { q.b = q.b || new Map(); pan = Math.round(pan * 5) / 5; const k = pan + "|" + d + "|" + w; let b = q.b.get(k); if (!b) { b = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(); if (b.pan) b.pan.value = pan; const x = ac.createGain(), y = ac.createGain(); x.gain.value = d; y.gain.value = w; b.connect(x); b.connect(y); x.connect(q.dry); y.connect(q.in); q.b.set(k, b); } return b; }
    const env = (pan, d, w) => { const g = ac.createGain(); g.gain.value = 0; g.connect(bus(styx, pan, d, w)); return g; };
    // One drop. It falls in some chamber you are not in. The next may be a minute away
    function drop(t, v) { const k = 0.6 + Math.random() * 0.9, o = ac.createOscillator(), g = ac.createGain(), o2 = ac.createOscillator(), g2 = ac.createGain(); o.frequency.setValueAtTime(760 * k, t); o.frequency.exponentialRampToValueAtTime(1750 * k, t + 0.05); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.16); o2.frequency.value = 205 * k; g2.gain.setValueAtTime(v * 0.7, t); g2.gain.exponentialRampToValueAtTime(0.0005, t + 0.09); for (const [x, y] of [[o, g], [o2, g2]]) { x.connect(y); y.connect(styx.drop); x.start(t); x.stop(t + 0.2); } }
    const IRON = [1, 1.47, 2.09, 2.56, 3.41, 4.17];
    function playBelow(s, t) {                                     // 43 seconds a round, and most of it silence. In the chamber nothing is added
      const bar = (s >> 4) & 15, q = s & 15, R = styx.rug, quiet = 1 - rid, luck = Math.random();
      if (!deep.cata && (s & 31) === 0) { tone(R, "triangle", mtof(38), t, STEP * 35, 0.18 * quiet, { a: 1.1 }); tone(R, "sine", mtof(26), t, STEP * 36, 0.16 * quiet, { a: 1.5 }); }
      if (s === 104) noise(R, t, 4.5, 0.2 * quiet, "bandpass", 240, 80, 1.6);                                          // the tunnels breathe out
      if (s === 12 && luck < 0.7) { tone(R, "sine", 66, t, 0.5, 0.3 * quiet, { to: 33, pluck: true }); noise(R, t, 0.28, 0.17 * quiet, "lowpass", 170); }        // something heavy, set down
      if (q === 6 && bar === 11 && luck < 0.55) for (let i = 0; i < 6; i++) tone(R, i & 1 ? "triangle" : "sine", 97 * IRON[i], t + i * 0.004, 3.4 / (1 + i * 0.4), (0.05 * quiet) / (1 + i * 0.35), { pluck: true });      // an iron door, two galleries away
      if (q % 4 === 2 && luck < 0.012) noise(R, t, 0.3 + Math.random() * 0.4, 0.035 * quiet, "bandpass", 1300 + Math.random() * 1500, 700, 9);             // a chain, dragged
      fearLayer(s, t);
    }
    function goBelow(on2) {                                        // same tempo, same key, same bar: only the walls change
      below = on2; if (on2 && !styx) styx = makeStyx(); const t = ac.currentTime; glitch = null; styx.vol.gain.cancelScheduledValues(t); styx.vol.gain.setTargetAtTime(on2 ? STYX_VOL : 0, t, on2 ? 1.3 : 0.9); wet.gain.setTargetAtTime(on2 ? 0.04 : 0.5, t, 1.2); styx.echo.gain.setTargetAtTime(on2 ? 0.3 : 0, t, 0.8);
    }
    const STYX_VOL = 1;
    // The thing in the round court. A throat with no neck under it
    function riddle(kind, n = 8) {
      if (!ac) return 1; const d = styx ? styx.voice : null, o = { pitch: 61, tract: 0.78, rough: 0.75, breath: 0.45, rate: 0.95, rise: 0.15, vol: 0.5, muffle: 4200, pan: 0 }, go = (syl, x) => { const q = Object.assign({}, o, x), l = throat(syl, q); if (d) throat(syl, Object.assign({}, q, { dest: d, vol: q.vol * 0.5, pitch: q.pitch * 0.5, wait: 0.03 })); return l; };
      if (kind === "laugh") return go(["h.@.", "h.a.", "h.a.", "h.a.", "h.@.", "h.@."], { pitch: 84, rate: 1.1, breath: 0.8, rise: 0.35 });
      if (kind === "snarl") return go(["g.r.a", "r.a."], { pitch: 48, rough: 1, hold: 0.35, vol: 0.7 });
      const c = ["b", "d", "g", "m", "n", "r", "l", "s", "th", "k", "w", "t"], s = []; for (let i = 0; i < n; i++) s.push(`${pick(c)}.${pick(["o", "u", "a", "@", "E", "i", "O"])}.${Math.random() < 0.3 ? pick(["m", "n", "s", "d"]) : ""}`); return go(s, { pitch: 58 + Math.random() * 10, gap: 0.03, hold: 0.15 });
    }
    // Stone has no lungs. What comes out of it is mostly the room
    const MARBLE = [["t.@.n", "r.a.", ".a."], ["d.o.", "n.o.t", "l.u.k"], ["h.i.", "s.i.z", ".@.s"], ["k.o.l", "k.o.l", "p.o.z"], ["l.i.", "t.l", "k.A.t"], ["s.t.e", "s.t.e"], ["w.i.", "w.@.", "k.A.ts"], ["b.e.", "h.i.", "n.d.y"], ["h.u.", "k.A.", "r.i.d"], ["b.l.i", "n.k"]];
    function stone(kind, vol, pn, n) {
      if (!ac) return; const tr = 0.8 + (n % 5) * 0.07;
      if (kind === "whisper") throat(pick(MARBLE), { pitch: 80, tract: tr, rough: 0.85, breath: 1.7, rate: 0.58, rise: 0, hold: 0.35, gap: 0.07, vol: vol * 0.36, pan: pn, muffle: 5200, whisper: true, dest: whisperIn });
      else { const c = ["", "m", "n", "b", "g", "r", "l", "w"], q = []; for (let i = 0; i < 6 + Math.random() * 6; i++) q.push(`${pick(c)}.${pick(["@", "u", "o", "O", "E"])}.${Math.random() < 0.25 ? pick(["m", "n"]) : ""}`); throat(q, { pitch: 52 + (n % 4) * 7, tract: tr, rough: 0.6, breath: 0.4, rate: 0.95, rise: 0, vol: vol * 0.42, pan: pn, muffle: 1100, gap: 0.04, dest: whisperIn }); }
    }
    const GL = ["layer", "switch", "stutter", "xpose", "reverse", "tape"];
    function doGlitch(kind) {
      if (!ac || !playing || glitch) return null;
      const k = kind || GL[Math.floor(Math.random() * GL.length)];
      glitch = { type: k, n: 0, len: { stutter: 8, tape: 12, reverse: 16 }[k] || 24, hold: step & ~1, xp: [6, -12, -5, 1][Math.floor(Math.random() * 4)] };
      if (k === "tape") { const t = ac.currentTime; filt.frequency.cancelScheduledValues(t); filt.frequency.setValueAtTime(14000, t); filt.frequency.exponentialRampToValueAtTime(260, t + glitch.len * STEP * 1.5); }
      return k;
    }
    function play() { if (!ac || playing) return; playing = true; step = 0; nextT = ac.currentTime + 0.08; timer = setInterval(tick, 25); }
    // ---------- Throats. A buzzing glottis (or only breath) pushed through four moving mouth resonances.
    const VOW = { a: [760, 1180, 2500], A: [690, 1680, 2450], e: [540, 1820, 2500], i: [290, 2250, 3000], o: [560, 900, 2420], O: [430, 760, 2350], u: [320, 900, 2250], "@": [520, 1400, 2450], E: [470, 1350, 1700] };
    const LINES = {
      warn: { gent: ["g.e.t", "@.w", ".e.", "f.i.l", "th.i.", "k.A.t"], widow: ["sh.u.", "sh.u.", "k.A.t"], drunk: [".O.i", "k.i.", "r.o.f"], sailor: ["g.e.t", ".a.t", ".o.v", ".i.t"], keeper: [".a.t", ".a.t", "g.e.t", ".a.t"], fiddler: ["h.e.", "h.e.", "k.A.t"], sleeper: ["h.u.", "z.@.", "d.e."] },
      rage: { gent: ["s.o.p", "d.A.t", "k.A.t"], widow: ["k.A.ch", ".i.t", "k.A.ch", ".i.t"], drunk: ["k.@.m", "h.i.", "y.u."], sailor: ["g.e.t", "h.i.m", "l.A.dz"], keeper: ["th.i.f", "th.i.f"], fiddler: ["d.@.", "k.A.t", "d.@.", "k.A.t"], sleeper: ["h.u.z", "d.e.", "th.i.vz"] },
      yell: [["h.e.", ".a."], [".O.i"], ["g.e.t", ".i.t"], ["r.a."], ["k.@.m", "b.A.k"], ["d.e.", "g.o.z"], ["k.i.l", ".i.t"], ["y.u.", "d.e.m"]], scream: [[".A."], ["h.a."], [".i."], ["n.o."]],
      hunt: [["k.@.m", "h.i."], ["l.i.", "t.l", "s.r.e."], [".a.", "s.i.", "y.u."], ["h.@.sh", "n.a."], [".i.n", "t.u.", "d.@.", "s.A.k"], ["s.o.f", "th.i.ng"], ["r.@.n", "r.@.n", "r.@.n"], ["n.a.n", "l.a.vz"], ["w.i.s", "k.@.z"]],
    };
    const CON = { s: [6200, 0.9, 0.11, "highpass"], z: [5200, 0.5, 0.08, "highpass"], sh: [2900, 1, 0.13, "bandpass"], ch: [3100, 1.1, 0.09, "bandpass"], f: [4200, 0.4, 0.09, "highpass"], v: [2400, 0.2, 0.05, "highpass"], th: [4800, 0.35, 0.08, "highpass"], t: [3800, 1, 0.025, "highpass"], k: [1900, 1.1, 0.035, "bandpass"], g: [1400, 0.6, 0.03, "bandpass"], d: [2900, 0.6, 0.02, "highpass"], b: [500, 0.6, 0.025, "lowpass"], p: [900, 0.8, 0.03, "bandpass"], dz: [5000, 0.7, 0.08, "highpass"], vz: [5000, 0.6, 0.09, "highpass"] };
    let shape = null;
    // o: pitch, tract (length of the throat), rough, breath, rate, rise, vol, pan, muffle, whisper, dest
    function throat(syl, o) {
      if (!ac || voxN > 9 || o.vol < 0.004) return 0; voxN++; const t0 = ac.currentTime + 0.02 + (o.wait || 0), out = ac.createGain(), pn = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(), lp = ac.createBiquadFilter(), env = ac.createGain(), src = ac.createGain(), br = ac.createGain();
      if (!shape) { shape = new Float32Array(512); for (let i = 0; i < 512; i++) shape[i] = Math.tanh((i / 255.5 - 1) * 3.2); }
      out.gain.value = o.vol; if (pn.pan) pn.pan.value = clamp(o.pan || 0, -1, 1); lp.type = "lowpass"; lp.frequency.value = o.muffle || 7800; env.gain.value = 0.0001;
      const forms = [0, 1, 2, 3].map((i) => { const f = ac.createBiquadFilter(), g = ac.createGain(); f.type = "bandpass"; f.Q.value = o.whisper ? [5, 8, 9, 8][i] : [6, 9, 10, 9][i]; g.gain.value = [1, 0.8, 0.5, 0.22][i] * (o.whisper ? [0.7, 1.3, 1.6, 1.8][i] : 1); src.connect(f); br.connect(f); f.connect(g); g.connect(env); return f; }); forms[3].frequency.value = 3600 * o.tract;
      const ws = ac.createWaveShaper(); ws.curve = shape; const ring = ac.createGain(); ring.gain.value = 1 - o.rough * 0.3; env.connect(ring); ring.connect(ws); ws.connect(lp); lp.connect(out); out.connect(pn); pn.connect(o.dest || voxOut);
      const oscs = []; if (!o.whisper) for (const [d, g0] of [[0, 0.5], [o.rough * 55 + 6, 0.35]]) { const s = ac.createOscillator(), g = ac.createGain(); s.type = "sawtooth"; s.detune.value = d; g.gain.value = g0; s.connect(g); g.connect(src); oscs.push(s); }
      const am = ac.createOscillator(), ag = ac.createGain(); am.type = "sawtooth"; am.frequency.value = o.whisper ? 23 + Math.random() * 9 : 48 + Math.random() * 34; ag.gain.value = o.rough * (o.whisper ? 0.45 : 0.6); am.connect(ag); ag.connect(ring.gain); const js = ac.createOscillator(), jg = ac.createGain(); js.frequency.value = 5.5 + Math.random() * 3; jg.gain.value = o.pitch * 0.02 * (1 + o.rough * 2); js.connect(jg); for (const s of oscs) jg.connect(s.frequency);
      const nz = ac.createBufferSource(); nz.buffer = noiseBuf; nz.loop = true; nz.connect(br); br.gain.value = o.breath; let t = t0; const n = syl.length;
      syl.forEach((q, i) => {
        const [c0, vw, c1] = q.split("."), V = VOW[vw] || VOW["@"], last = i === n - 1, stress = last ? 1.2 : 0.85 + Math.random() * 0.3, d = (0.12 + Math.random() * 0.05 + (last ? 0.1 + (o.hold || 0) : 0)) / o.rate;
        const burst = (c, at) => { const k = CON[c]; if (!k) return 0; const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), L = k[2] * (o.whisper ? 1.7 : 1); s.buffer = noiseBuf; f.type = k[3]; f.frequency.value = k[0] * (0.7 + o.tract * 0.3); f.Q.value = k[3] === "bandpass" ? 2 : 0.7; g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(k[1] * (o.whisper ? 0.5 : 0.2), at + L * 0.35); g.gain.exponentialRampToValueAtTime(0.0001, at + L); s.connect(f); f.connect(g); g.connect(lp); s.start(at, Math.random()); s.stop(at + L + 0.01); return L; };
        t += burst(c0, t) * 0.75; const slow = c0 === "r" || c0 === "l" || c0 === "w" || c0 === "y" || c0 === "m" || c0 === "n";
        if (slow) { const g0 = c0 === "w" ? [300, 650, 2200] : c0 === "r" ? [350, 1100, 1500] : c0 === "y" ? [280, 2200, 3000] : [300, 1100, 2400]; forms.slice(0, 3).forEach((f, j) => f.frequency.setTargetAtTime(g0[j] * o.tract, t, 0.012)); t += 0.035; }
        forms.slice(0, 3).forEach((f, j) => { f.frequency.setTargetAtTime(V[j] * o.tract * (o.rise > 0.4 && j === 0 ? 1.18 : 1), t, 0.022); if (last && vw === "O") f.frequency.setTargetAtTime(VOW.i[j] * o.tract, t + d * 0.5, 0.04); });
        const p = o.pitch * stress * (1 - (i / n) * 0.1 * (1 - o.rise)); for (const s of oscs) { s.frequency.setTargetAtTime(p * (1 + o.rise * 0.28), t, 0.03); s.frequency.setTargetAtTime(p * (last ? 0.72 + o.rise * 0.12 : 0.94), t + d * 0.55, d * 0.3); }
        env.gain.setTargetAtTime(0.75 * stress, t, c0 === "h" ? 0.04 : 0.014); env.gain.setTargetAtTime(0.0001, t + d * 0.82, last ? 0.07 : 0.025); t += d; if (c1) t += burst(c1, t) * 0.7; t += (o.gap || 0.02) + (o.whisper ? 0.05 : 0);
      });
      const end = t + 0.5; for (const x of [...oscs, am, js]) { x.start(t0); x.stop(end); } nz.start(t0, Math.random()); nz.stop(end); am.onended = () => { voxN--; out.disconnect(); pn.disconnect(); }; return t - t0;
    }
    function sample(b, vol, pn, cut) {                              // a finished buffer in the room: louder, duller and further round as it moves
      const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter(), p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(), t = ac.currentTime + 0.01; s.buffer = b; f.type = "lowpass"; f.frequency.value = cut; g.gain.value = vol; if (p.pan) p.pan.value = pn; s.connect(f); f.connect(p); p.connect(g); g.connect(voxOut); s.start(t); s.onended = () => g.disconnect();
      return { end: t + b.duration, set(v, q, c) { const n = ac.currentTime; g.gain.setTargetAtTime(v, n, 0.12); f.frequency.setTargetAtTime(c, n, 0.15); if (p.pan) p.pan.setTargetAtTime(q, n, 0.1); }, stop(k) { const n = ac.currentTime; g.gain.setTargetAtTime(0, n, k); try { s.stop(n + k * 6); } catch (e) { /* already over */ } this.end = 0; } };
    }
    const pick = (a) => a[Math.floor(Math.random() * a.length)], BASE = { gent: [122, 0.98], widow: [225, 1.16], drunk: [98, 0.94], sailor: [108, 0.95], keeper: [112, 0.92], fiddler: [138, 1.02], digger: [88, 0.92], sleeper: [130, 1] };
    // What a person says, how they say it. Returns how long the mouth is moving.
    function voice(f, kind, vol = 1, pn = 0) {
      if (!ac) return 0; const [b, tr] = BASE[f.kind] || BASE.gent, sd = f.seed || 0.5, pitch = b * (0.88 + sd * 0.28), tract = tr * (0.95 + sd * 0.1), L = (k) => (LINES[k][f.kind] || pick(LINES.yell));
      const O = (x) => Object.assign({ pitch, tract, rough: 0.3, breath: 0.12, rate: 1, rise: 0.2, vol: 0.3 * vol, pan: pn }, x);
      if (kind === "mutter") { const n = 5 + Math.floor(Math.random() * 6), c = ["", "m", "n", "b", "d", "g", "w", "r", "f", "s", "t", "k"], s = []; for (let i = 0; i < n; i++) s.push(`${pick(c)}.${pick(["@", "@", "u", "o", "e", "i", "a"])}.${Math.random() < 0.3 ? pick(["m", "n", "t", "k"]) : ""}`); return throat(s, O({ pitch: pitch * 0.86, rough: 0.28, breath: 0.2, rate: 1.35, rise: 0, vol: 0.17 * vol, muffle: 1900, gap: 0.015 })); }
      if (kind === "warn") return throat(L("warn"), O({ pitch: pitch * 1.45, rough: 0.6, breath: 0.2, rate: 1.05, rise: 0.6, hold: 0.06, vol: 0.62 * vol }));
      if (kind === "rage") return throat(L("rage"), O({ pitch: pitch * 2.05, rough: 0.95, breath: 0.3, rate: 0.95, rise: 0.9, hold: 0.22, vol: 0.85 * vol, gap: 0.03 }));
      if (kind === "yell") return throat(pick(LINES.yell), O({ pitch: pitch * (1.75 + Math.random() * 0.5), rough: 0.9, breath: 0.3, rate: 1, rise: 0.8, hold: 0.14, vol: 0.8 * vol }));
      if (kind === "scream") return throat(pick(LINES.scream), O({ pitch: pitch * 2.9, rough: 1, breath: 0.45, rate: 0.6, rise: 1, hold: 0.55, vol: 0.42 * vol }));
      if (kind === "grumble") return throat(["h.@.m", "m.@.", "k.A.t"], O({ pitch: pitch * 0.8, rough: 0.6, rate: 0.9, rise: 0, vol: 0.2 * vol, muffle: 2400 }));
      if (kind === "laugh") return throat(["h.a.", "h.a.", "h.@.", "h.@.", "h.@."], O({ pitch: pitch * 1.3, rough: 0.4, breath: 0.35, rate: 1.5, rise: 0.1, vol: 0.18 * vol, muffle: 2600 }));
      if (kind === "hum") return throat(["m.u.", "m.u.", "m.o.", "m.u.m"], O({ pitch, rough: 0.12, breath: 0.1, rate: 0.5, rise: 0.1, vol: 0.13 * vol, muffle: 900 }));
      return 0;
    }
    // The catchers never raise their voices. They do not have to.
    const FORMW = { lamp: [1.02, 0.55], diver: [0.74, 0.95], doctor: [1.2, 0.4] };
    function whisper(id, vol, pn, muffle, near) {
      if (!ac) return; const [tract, rough] = FORMW[id] || FORMW.lamp, l = pick(LINES.hunt).slice(); if (near) l.unshift(pick(["h.@.", "sh.@.", "s.i."]));
      throat(l, { pitch: 80, tract: tract * (0.96 + Math.random() * 0.08), rough, breath: 1.5, rate: near ? 0.8 : 0.62, rise: 0, hold: 0.25, gap: 0.05, vol: vol * 0.55, pan: pn, muffle: muffle || 6500, whisper: true, dest: whisperIn });
    }
    // The dead have the same long cold hall to whisper in as the catchers. burst: all of them at once, out of nowhere; otherwise one voice, somewhere
    const DEAD = [["l.e.t", "m.i.", ".@.p"], ["s.o.", "k.o.ld"], ["h.u.", "w.o.k", "m.i."], ["n.o.t", "y.e.t"], [".@.p", ".@.p", ".@.p"], ["l.i.", "s.t.i.l"], ["g.o.", "b.A.k"]];
    function dead(burst, vol, pn) {
      if (!ac) return; const say1 = (v, p, rate, wait) => throat(pick(DEAD), { pitch: 80, tract: 0.72 + Math.random() * 0.5, rough: 0.95, breath: 1.7, rate, rise: 0, hold: 0.45, gap: 0.05, vol: v * 0.6, pan: p, muffle: burst ? 8500 : 4200, whisper: true, dest: whisperIn, wait });
      if (!burst) { say1(vol, pn, 0.55, 0); return; } const t = ac.currentTime + 0.01; for (const [p, k, w] of [[-0.9, 1, 0], [0.9, 1, 0.03], [pn, 0.9, 0.12], [-pn, 0.7, 0.4]]) say1(vol * 1.5 * k, p, 0.8, w); noise(whisperIn, t, 0.9, 0.5 * vol, "bandpass", 2900, 420, 1.1); noise(whisperIn, t, 0.25, 0.4 * vol, "highpass", 2400); tone(sfx, "sine", 74, t, 0.8, 0.5 * vol, { to: 31, pluck: true });
    }
    // Pots, doors, dogs, whistles: what a street sounds like when it has had enough of cats
    function ruckus(vol, pn) {
      if (!ac) return; const t = ac.currentTime + 0.01, g = ac.createGain(), p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(); g.gain.value = vol; if (p.pan) p.pan.value = clamp(pn, -1, 1); g.connect(p); p.connect(voxOut); const k = Math.random();
      if (k < 0.34) { for (let i = 0; i < 5; i++) { const a = t + i * (0.05 + Math.random() * 0.07), m = 380 + Math.random() * 900; for (const r of [1, 2.32, 3.87, 5.1]) tone(g, "sine", m * r, a, 0.28 / r, 0.1 / r, { pluck: true }); noise(g, a, 0.03, 0.22, "bandpass", 2600, 1500, 1); } }     // pans
      else if (k < 0.6) { for (const d of [0, 0.19, 0.36]) { noise(g, t + d, 0.13, 0.7, "lowpass", 300, 90); tone(g, "sine", 92, t + d, 0.14, 0.45, { to: 50, pluck: true }); } }                                           // a fist on a door
      else if (k < 0.85) { const n = 2 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) throat([Math.random() < 0.5 ? "r.a.f" : "w.o.f"], { pitch: 230 + Math.random() * 40, tract: 0.86, rough: 1, breath: 0.7, rate: 1.9, rise: 0.3, vol: vol * 0.4, pan: pn, wait: i * 0.3, muffle: 2600 }); }                        // dog
      else { tone(g, "triangle", 2150, t, 0.5, 0.06, { vib: 0.025 }); noise(g, t, 0.5, 0.05, "bandpass", 2200, 2200, 8); }                                                                                                  // watchman's whistle
    }
    const seq = (ns, w, d, v) => { const t0 = ac.currentTime + 0.01; ns.forEach((n, i) => n && tone(sfx, w, 440 * 2 ** ((n - 69) / 12), t0 + i * d, d * 1.5, v, { pluck: true })); };
    function meow(t, k = 1, v = 0.12) { const s = ac.createOscillator(), f1 = ac.createBiquadFilter(), g = ac.createGain(), d = 0.42 + 0.15 / k; s.type = "sawtooth"; s.frequency.setValueAtTime(430 * k, t); s.frequency.linearRampToValueAtTime(690 * k, t + d * 0.35); s.frequency.linearRampToValueAtTime(400 * k, t + d); f1.type = "bandpass"; f1.Q.value = 3; f1.frequency.setValueAtTime(700, t); f1.frequency.linearRampToValueAtTime(1900, t + d * 0.4); f1.frequency.linearRampToValueAtTime(800, t + d); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v * 2.2, t + 0.07); g.gain.linearRampToValueAtTime(v * 1.8, t + d * 0.6); g.gain.linearRampToValueAtTime(0.0001, t + d); s.connect(f1); f1.connect(g); g.connect(sfx); s.start(t); s.stop(t + d + 0.02); }
    // A steady clock for effects: the card's own clock moves in jumps (in Firefox, ten milliseconds or more), so a run of footfalls
    // scheduled on it comes out uneven. This one follows the page's clock, held to the card's. Sounds are placed a little ahead
    // (LOOK), so that with the card's own delay they reach the ear about when the frame that shows them reaches the eye
    let clk = null, LOOK = 0.025;
    function clock() { const p = performance.now() / 1000, raw = ac.currentTime - p; if (clk === null || Math.abs(raw - clk) > 0.08) { clk = raw; LOOK = clamp(0.034 - (ac.baseLatency || 0) - (ac.outputLatency || 0), 0.012, 0.025); } else clk += (raw - clk) * 0.02; return p + clk; }
    function fxAt(n, o, ago) { if (ac) fx(n, o, 0, clock() - ago + LOOK); }       // for a sound that belongs to a moment earlier in this frame
    function fx(n, o = 1, pn = 0, at = 0) {
      if (!ac) return; const t = Math.max(ac.currentTime + 0.002, at || clock() + LOOK), main = sfx; let bus = sfx; if (pn || ["howl", "whisper", "bells"].includes(n)) { bus = ac.createGain(); const p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(); if (p.pan) p.pan.value = pn; bus.connect(p); p.connect(main); } sfx = bus; try { fx1(n, o, t); } finally { sfx = main; }
    }
    function fx1(n, o, t) {
      switch (n) {
        case "meow": meow(t, o); break;
        case "shout": for (const [d, f] of [[0, 170], [0.2, 215]]) { tone(sfx, "sawtooth", f, t + d, 0.2, 0.11 * o, { to: f * 0.72, vib: 0.05 }); noise(sfx, t + d, 0.16, 0.12 * o, "bandpass", 900, 600, 2); } break;
        case "growl": tone(sfx, "sawtooth", 96, t, 0.5, 0.06 * o, { to: 80, vib: 0.08, a: 0.05 }); break;
        case "thud": noise(sfx, t, 0.16, 0.34, "lowpass", 520); tone(sfx, "sine", 110, t, 0.2, 0.3, { to: 45, pluck: true }); meow(t + 0.04, 1.7, 0.1); break;
        case "pant": noise(sfx, t, 0.2, 0.09 * o, "bandpass", 1500, 2200, 1.2); noise(sfx, t + Math.PI / PANT_RATE, 0.18, 0.06 * o, "bandpass", 1300, 800, 1.2); break;       // out as the chest falls, in as it fills
        case "dash": noise(sfx, t, 0.5, 0.12, "bandpass", 500, 2600); break;
        case "lap": noise(sfx, t, 0.05, 0.07, "bandpass", 1900, 900, 2); tone(sfx, "sine", 620, t + 0.03, 0.05, 0.04, { to: 380 }); break;
        case "snore": noise(sfx, t, 1, 0.08 * o, "bandpass", 180, 260, 3); noise(sfx, t + 1.3, 1, 0.05 * o, "bandpass", 420, 240, 3); break;
        case "clock": for (const d of [0, 1, 2, 3]) noise(sfx, t + d, 0.02, 0.12 * o, "bandpass", d & 1 ? 2100 : 2600, 0, 6); break;
        case "scream": throat(["h.@.", "r.A."], { pitch: 96, tract: 0.9, rough: 1, breath: 1.2, rate: 0.5, rise: 1, hold: 0.5, vol: 0.5 * o, dest: whisperIn }); noise(sfx, t, 0.9, 0.16 * o, "bandpass", 500, 2300, 1.5); break;
        case "jump2": noise(sfx, t, 0.14, 0.07, "bandpass", 900, 2400); tone(sfx, "triangle", 340, t, 0.12, 0.04, { to: 720 }); break;
        case "leap": noise(sfx, t, 0.42, 0.14, "bandpass", 380, 1900); tone(sfx, "triangle", 170, t, 0.24, 0.07, { to: 520 }); break;
        case "crouch": noise(sfx, t, 0.22, 0.05, "lowpass", 600); break;
        case "scrabble": for (let i = 0; i < 4; i++) noise(sfx, t + i * 0.045, 0.03, 0.06, "highpass", 2600); break;
        case "bite": noise(sfx, t, 0.07, 0.13, "bandpass", 1300, 600, 2); noise(sfx, t + 0.26, 0.05, 0.06, "lowpass", 700); noise(sfx, t + 0.5, 0.05, 0.06, "lowpass", 620); break;
        case "sniff": for (const d of [0, 0.17, 0.3, 0.62, 0.76]) noise(sfx, t + d, 0.1, 0.05, "bandpass", 1700, 2300, 1.5); break;
        case "ghost": seq([62, 69, 74, 81, 86], "sine", 0.22, 0.09); tone(sfx, "sine", 520, t + 0.3, 1.8, 0.05, { to: 900, vib: 0.03, a: 0.5 }); meow(t + 1, 1.7, 0.03); break;
        case "huh": tone(sfx, "sawtooth", 92, t, 0.4, 0.07 * o, { to: 128, vib: 0.03, a: 0.06 }); break;
        case "caught": toll(t, 0.22); noise(sfx, t, 0.7, 0.22, "lowpass", 900, 120); meow(t + 0.05, 1.8, 0.1); break;
        case "clank": tone(sfx, "sine", 70, t, 0.2, 0.28 * o, { to: 36, pluck: true }); tone(sfx, "triangle", 410, t, 0.5, 0.03 * o, { pluck: true }); tone(sfx, "triangle", 663, t, 0.35, 0.02 * o, { pluck: true }); break;
        case "breathe": noise(sfx, t, 0.9, 0.12 * o, "bandpass", 500, 900, 3); noise(sfx, t + 1.2, 1.1, 0.1 * o, "bandpass", 800, 350, 3); break;
        case "crow": for (let i = 0; i < 1 + Math.random() * 3; i++) { tone(sfx, "sawtooth", 620 + Math.random() * 80, t + i * 0.24, 0.17, 0.07 * o, { to: 430, vib: 0.09 }); noise(sfx, t + i * 0.24, 0.16, 0.06 * o, "bandpass", 1500, 1100, 2); } break;
        case "shovel": noise(sfx, t, 0.16, 0.14 * o, "bandpass", 2200, 900); noise(sfx, t + 0.8, 0.22, 0.12 * o, "lowpass", 500); break;
        case "cough": for (const d of [0, 0.24]) noise(sfx, t + d, 0.13, 0.12 * o, "bandpass", 520, 300, 2); break;
        case "hum": [57, 60, 62, 60, 57].forEach((m, i) => tone(sfx, "triangle", 440 * 2 ** ((m - 81) / 12), t + i * 0.34, 0.32, 0.07 * o, { vib: 0.02, a: 0.05 })); break;
        case "mutter": voice({ kind: pick(["drunk", "sailor", "gent"]), seed: Math.random() }, "mutter", o); break;
        case "howl": tone(sfx, "sine", 290, t, 1, 0.05 * o, { to: 520, a: 0.3 }); tone(sfx, "sine", 520, t + 0.95, 2.1, 0.05 * o, { to: 300, vib: 0.012, a: 0.1 }); break;
        case "owl": for (const d of [0, 0.55, 0.78]) tone(sfx, "sine", 370, t + d, 0.28, 0.06 * o, { to: 330, a: 0.06 }); break;
        case "whisper": for (let i = 0; i < 9; i++) noise(sfx, t + i * 0.13 + Math.random() * 0.05, 0.1, 0.05 * o, "bandpass", 1800 + Math.random() * 2600, 0, 3); break;
        case "laugh": voice({ kind: pick(["drunk", "sailor", "widow"]), seed: Math.random() }, "laugh", o * 1.3); break;
        case "chain": for (let i = 0; i < 7; i++) tone(sfx, "triangle", 1500 + Math.random() * 1500, t + i * 0.08 + Math.random() * 0.04, 0.07, 0.016 * o, { pluck: true }); break;
        case "door": tone(sfx, "sawtooth", 88, t, 1.3, 0.025 * o, { to: 170, vib: 0.14, a: 0.2 }); noise(sfx, t + 1.4, 0.16, 0.2 * o, "lowpass", 320); break;
        case "shutter": for (const d of [0, 0.35, 0.44]) noise(sfx, t + d, 0.06, 0.13 * o, "bandpass", 420, 260, 2); break;
        case "bells": toll(t, 0.09 * o); toll(t + 1.9, 0.07 * o); break;
        case "creak": tone(sfx, "sawtooth", 62 + Math.random() * 30, t, 1.7, 0.035 * o, { to: 105, vib: 0.1, a: 0.4 }); break;
        case "shipbell": for (const d of [0, 0.4]) { tone(sfx, "sine", 1240, t + d, 1.8, 0.035 * o, { pluck: true }); tone(sfx, "sine", 2730, t + d, 0.9, 0.014 * o, { pluck: true }); } break;
        case "horn": tone(sfx, "sawtooth", 82, t, 2.8, 0.04 * o, { a: 0.5 }); tone(sfx, "sawtooth", 98, t, 2.8, 0.03 * o, { a: 0.6 }); break;
        case "gull": for (let i = 0; i < 3; i++) tone(sfx, "triangle", 1150, t + i * 0.34, 0.26, 0.022 * o, { to: 780, a: 0.04 }); break;
        case "drip": tone(sfx, "sine", 900 + Math.random() * 900, t, 0.09, 0.09 * o, { to: 1900, pluck: true }); break;
        case "wood": noise(sfx, t, 0.09, 0.42 * o, "lowpass", 420, 160); tone(sfx, "triangle", 168, t, 0.13, 0.22 * o, { to: 84, pluck: true }); tone(sfx, "sine", 390, t, 0.05, 0.07 * o, { pluck: true }); break;
        case "grind": for (let i = 0; i < 7; i++) noise(sfx, t + i * 0.07 + Math.random() * 0.03, 0.1, (0.2 + Math.random() * 0.16) * o, "bandpass", 260 + Math.random() * 240, 190, 2.2); break;
        case "bones": for (let i = 0, a = t; i < 3 + Math.random() * 4; i++) { a += 0.05 + Math.random() * 0.16; tone(sfx, "triangle", 520 + Math.random() * 700, a, 0.05, 0.05 * o, { pluck: true }); noise(sfx, a, 0.02, 0.06 * o, "bandpass", 1900, 1400, 3); } break;
        case "clack": noise(sfx, t, 0.035, 0.6 * o, "bandpass", 1500, 900, 2); tone(sfx, "triangle", 340, t, 0.09, 0.22 * o, { to: 190, pluck: true }); tone(sfx, "sine", 120, t, 0.12, 0.25 * o, { to: 70, pluck: true }); break;
        case "rise": noise(sfx, t, 2.2, 0.3 * o, "lowpass", 90, 420); tone(sfx, "sawtooth", 36, t, 2.2, 0.06 * o, { to: 73, a: 0.6 }); break;
        case "rumble": noise(sfx, t, 2.6, 0.3 * o, "lowpass", 110); break;
        case "clink": tone(sfx, "sine", 2300 + Math.random() * 700, t, 0.22, 0.03 * o, { pluck: true }); break;
        case "purr": for (let i = 0; i < 16; i++) noise(sfx, t + i * 0.045, 0.035, 0.1, "lowpass", 170); break;
        case "step": noise(sfx, t, 0.035, 0.05 * o, "bandpass", 420 + Math.random() * 200); break;
        case "jump": noise(sfx, t, 0.16, 0.08, "bandpass", 500, 1500); tone(sfx, "triangle", 260, t, 0.13, 0.05, { to: 520 }); break;
        case "land": noise(sfx, t, 0.09, 0.16 * o, "lowpass", 420); break;
        case "rope": tone(sfx, "sawtooth", 88 + Math.random() * 30, t, 0.22, 0.03, { to: 70, vib: 0.06 }); break;
        case "fish": seq([81, 86, 89, 93], "sine", 0.055, 0.14); seq([69, 74, 77, 81], "pulse", 0.055, 0.03); break;
        case "gold": seq([74, 77, 81, 86, 89, 93, 98], "pulse", 0.07, 0.06); toll(t, 0.12); break;
        case "soul": seq([62, 69, 74, 77], "sine", 0.14, 0.12); noise(sfx, t, 0.7, 0.06, "bandpass", 600, 2600); break;
        case "squeak": tone(sfx, "square", 1900, t, 0.09, 0.05, { to: 2700 }); tone(sfx, "square", 2500, t + 0.1, 0.12, 0.05, { to: 1300 }); break;
        case "hurt": noise(sfx, t, 0.45, 0.2, "highpass", 2600, 1400); meow(t + 0.02, 1.7, 0.12); break;
        case "splash": noise(sfx, t, 0.9, 0.35, "lowpass", 1400, 160); tone(sfx, "sine", 120, t, 0.5, 0.25, { to: 40 }); break;
        case "hand": noise(sfx, t, 0.3, 0.13 * o, "bandpass", 240, 900, 4); tone(sfx, "sawtooth", 70, t, 0.35, 0.05 * o, { to: 110 }); break;
        case "spot": for (const m of [50, 56, 61, 68]) tone(sfx, "sawtooth", 440 * 2 ** ((m - 69) / 12), t, 0.9, 0.06, { vib: 0.02 }); break;
        case "groan": tone(sfx, "sawtooth", 74, t, 1.1, 0.07 * o, { to: 48, vib: 0.05, a: 0.2 }); noise(sfx, t, 1, 0.05 * o, "bandpass", 380, 200, 5); break;
        case "stomp": tone(sfx, "sine", 78, t, 0.16, 0.3 * o, { to: 36, pluck: true }); break;
        case "open": toll(t, 0.2); seq([62, 65, 69, 74, 77, 81], "pulse", 0.1, 0.05); break;
        case "win": seq([74, 77, 81, 80, 81, 86, 0, 85, 86], "pulse", 0.14, 0.07); seq([50, 53, 57, 56, 57, 62, 0, 61, 62], "triangle", 0.14, 0.2); toll(t + 1.2, 0.2); break;
        case "dead": seq([69, 68, 65, 62, 57, 50], "sawtooth", 0.17, 0.05); toll(t, 0.22); break;
        case "thunder": noise(sfx, t + 0.5, 2.8, 0.3, "lowpass", 260, 60); break;
        case "move": tone(sfx, "triangle", 620, t, 0.05, 0.08); break;
        case "pick": seq([74, 81], "pulse", 0.07, 0.07); break;
        case "deny": tone(sfx, "square", 110, t, 0.16, 0.06); break;
      }
    }
    return { init, play, prepare, stone, sample, fx, fxAt, voice, riddle, whisper, dead, ruckus, glitch: doGlitch, fear(f) { fearTo = f; }, fury(f) { furyTo = f; }, mute() { on = !on; if (master) master.gain.setTargetAtTime(on ? 0.85 : 0, ac.currentTime, 0.05); return on; }, pause(p) { if (ac) p ? ac.suspend() : ac.resume(); }, get state() { return { on: !!ac, playing, step, below, rid, deep: [!!deep.cata, !!deep.court, !!(deep.src.cataA || deep.src.cataB), !!deep.src.court], themes: [!!deep.cataA, !!deep.cataB, !!deep.src.cataA, !!deep.src.cataB], mix: Math.round(Math.max(0, mixB) * 100) / 100, mixTo: Math.round(mixTo * 100) / 100, gains: deep.vol.cataA || deep.vol.cataB ? [deep.src.cataA ? deep.vol.cataA.gain.value : 0, deep.src.cataB ? deep.vol.cataB.gain.value : 0] : [0, 0], cut: [deep.src.cataA ? deep.lp.cataA.frequency.value : 0, deep.src.cataB ? deep.lp.cataB.frequency.value : 0], drip: styxT, fury, fear, zone: G.zone }; }, get ac() { return ac; } };
  })();

  // =====================================================================
  //  PLAYER: movement, double jump, long leap, ropes
  // =====================================================================
  const wrapPi = (a) => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };
  const say = (t, d = 4.5) => { G.msg = { t, d }; };
  function groundAt(x, z, y, step = BODY.step) { let g = -99; for (const s of solidsAt(x, z)) if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) { const t = topAt(s, x, z); if (t <= y + step && t > g) g = t; } return g; }
  function groundUnder() { const fx = Math.sin(P.a) * 0.2, fz = Math.cos(P.a) * 0.2; return Math.max(groundAt(P.x, P.z, P.y), groundAt(P.x + fx, P.z + fz, P.y), groundAt(P.x - fx, P.z - fz, P.y)); }
  // Push a set of circles out of every solid that is too high to step on. Used by the cat, catchers and townsfolk alike.
  function pushOut(o, circles, step, h) {
    for (let k = 0; k < 2; k++) for (const [f, r] of circles) { const x = o.x + Math.sin(o.a) * f, z = o.z + Math.cos(o.a) * f; for (const s of solidsAt(x, z)) {
      const px = o.x + Math.sin(o.a) * f, pz = o.z + Math.cos(o.a) * f;
      if (px < s.x0 - r || px > s.x1 + r || pz < s.z0 - r || pz > s.z1 + r) continue;
      if (s.cyl) { const ex = px - s.cyl[0], ez = pz - s.cyl[1], e = Math.hypot(ex, ez) || 1, q = s.cyl[2] + r * 0.5; if (e < q && s.y1 > o.y + step + 0.04 && s.y0 < o.y + h) { o.x += (ex / e) * (q - e); o.z += (ez / e) * (q - e); } continue; }
      const cx = clamp(px, s.x0, s.x1), cz = clamp(pz, s.z0, s.z1);
      if (topAt(s, cx, cz) <= o.y + step || s.y0 >= o.y + h) continue;
      const dx = px - cx, dz = pz - cz, d = Math.sqrt(dx * dx + dz * dz);
      if (d > 1e-5) { if (d < r) { o.x += (dx / d) * (r - d); o.z += (dz / d) * (r - d); } }
      else { const q = [px - s.x0, s.x1 - px, pz - s.z0, s.z1 - pz], m = Math.min(...q), j = q.indexOf(m); if (j === 0) o.x -= m + r; else if (j === 1) o.x += m + r; else if (j === 2) o.z -= m + r; else o.z += m + r; }
    } }
  }
  const CATC = [[0, BODY.r], [BODY.headZ, BODY.headR]], MANC = [[0, 0.3]];
  const inp = { x: 0, z: 0, jump: false, sneak: false, world: null };
  function ropeNear() {
    for (const r of ropes) {
      const dx = r.b[0] - r.a[0], dz = r.b[2] - r.a[2], s = ((P.x - r.a[0]) * dx + (P.z - r.a[2]) * dz) / (dx * dx + dz * dz); if (s < 0.008 || s > 0.992) continue;
      const p = ropePoint(r, s); if (Math.hypot(P.x - p[0], P.z - p[2]) < 0.5 && P.y - p[1] < 0.35 && P.y - p[1] > -0.4) return { r, s };
    }
    return null;
  }
  const PAWH = new Float64Array(4), PAWUP = new Float64Array(4);       // each paw's drawn height last frame, and how high it has been since it was last down
  function hop() { P.vy = BODY.jump; P.air = true; P.coyote = 0; P.buf = 0; P.hold = 0; P.press = false; P.land = 0; P.dj = true; P.leap = false; P.fell = P.y; Snd.fx("jump"); }
  function leapVel(c) { return [mixn(BODY.leapV[0], BODY.leapV[1], c), mixn(BODY.leapY[0], BODY.leapY[1], c)]; }
  function leapOff() { const [v, y] = leapVel(P.charge); P.vx = Math.sin(P.a) * v; P.vz = Math.cos(P.a) * v; P.vy = y; P.air = true; P.leap = true; P.dj = false; P.hold = 0; P.press = false; P.charge = 0; P.coyote = 0; P.land = 0; P.fell = P.y; puff(P.x, P.y, P.z, 5); Snd.fx("leap"); P.noise = Math.max(P.noise, 4); }
  function stepPlayer(dt) {
    P.inv = Math.max(0, P.inv - dt); P.ropeCD -= dt; P.buf -= dt; P.coyote -= dt; P.stun -= dt;
    let wx, wz;
    if (inp.world) [wx, wz] = inp.world; else { const s = Math.sin(C.a), c = Math.cos(C.a); wx = s * inp.z - c * inp.x; wz = c * inp.z + s * inp.x; }
    let m = Math.hypot(wx, wz); if (m > 1) { wx /= m; wz /= m; m = 1; } if (P.stun > 0 || G.eat) wx = wz = m = 0;
    P.sneaking = inp.sneak;
    const jp = inp.jump && !P.jl, jr = !inp.jump && P.jl; P.jl = inp.jump;
    if (P.rope) { if (jp) P.buf = 0.1; stepRope(dt, wx, wz, m); return; }
    // --- the jump button: tap = hop, again in the air = second jump, hold = crouch and leap
    if (P.stun <= 0 && !G.eat) {
      if (jp) { if (!P.air) { P.press = true; P.hold = 0; } else if (P.coyote > 0) hop(); else if (P.dj && !P.leap) { P.vy = BODY.jump2; P.dj = false; P.tuckT = 0.42; P.press = false; Snd.fx("jump2"); for (let i = 0; i < 4; i++) parts.push({ x: P.x, y: P.y, z: P.z, vx: rnd(-1, 1), vy: rnd(-1, 0), vz: rnd(-1, 1), life: 0.3, c: UI.dim, g: 0 }); } else P.buf = BODY.buffer; }
      if (!P.air && P.press) { if (inp.jump) { P.hold += dt; P.charge = clamp((P.hold - BODY.tap) / BODY.charge, 0, 1); if (P.charge > 0 && P.charge - dt / BODY.charge <= 0) Snd.fx("crouch"); } else if (P.hold >= BODY.tap) leapOff(); else hop(); }
      if (!P.air && !P.press && P.buf > 0) { if (inp.jump) { P.press = true; P.hold = 0.05; P.buf = 0; } else hop(); }
    } else { P.press = false; P.charge = 0; }
    if (P.air) { P.charge = 0; if (P.press) P.press = false; }
    const aiming = P.press && P.hold >= BODY.tap;
    // sprint: double tap forward and hold. Short, loud, and it has to be paid for
    const was = P.sprint; P.sprint = !!inp.sprint && m > 0.6 && P.tired <= 0 && P.stam > (was ? 0 : 0.18) && !aiming && !inp.sneak && !(P.leap && P.air);
    if (P.sprint) { if (!was) Snd.fx("dash"); P.stam -= dt / BODY.wind; if (P.stam <= 0) { P.stam = 0; P.tired = BODY.gasp; P.sprint = false; P.warm = 0; } } else P.stam = Math.min(1, P.stam + dt / (P.tired > 0 ? BODY.gasp * 1.6 : 4.5)); P.tired = Math.max(0, P.tired - dt);
    P.warm = m > 0.75 && !inp.sneak && !aiming && P.tired <= 0 ? Math.min(1, P.warm + dt / (P.seen >= 1 ? 0.45 : 1.5)) : Math.max(0, P.warm - dt * 2.5);      // a walk becomes a trot becomes a run
    const top = aiming ? 0.55 : P.sprint ? BODY.sprint : P.tired > 0 ? mixn(BODY.walk, 1.35, clamp(P.tired / 0.8, 0, 1)) : inp.sneak ? BODY.sneak : mixn(BODY.walk, BODY.run, smooth(0, 1, P.warm)), sp = top * m, ux = m ? wx / m : 0, uz = m ? wz / m : 0, ac = (P.air ? (P.leap ? 1.6 : BODY.air) : aiming ? 9 : P.sprint ? 24 : BODY.accel) * dt;
    if (P.stun <= 0 && !(P.leap && P.air && m < 0.1)) { const dx = ux * (P.leap && P.air ? Math.hypot(P.vx, P.vz) : P.air ? Math.max(sp, m * Math.min(BODY.sprint, Math.hypot(P.vx, P.vz))) : sp) - P.vx, dz = uz * (P.leap && P.air ? Math.hypot(P.vx, P.vz) : P.air ? Math.max(sp, m * Math.min(BODY.sprint, Math.hypot(P.vx, P.vz))) : sp) - P.vz, d = Math.hypot(dx, dz), k = d > ac ? ac / d : 1; P.vx += dx * k; P.vz += dz * k; }
    const oa = P.a; if (!(P.leap && P.air)) { if (m > 0.1) P.a += wrapPi(Math.atan2(wx, wz) - P.a) * (1 - Math.exp(-dt * (P.air ? 5 : aiming ? 4 : 8.5))); else if (aiming) P.a += wrapPi(C.a - P.a) * (1 - Math.exp(-dt * 4)); } P.turn = wrapPi(P.a - oa) / dt;
    P.x += P.vx * dt; P.z += P.vz * dt;
    const ox = P.x, oz = P.z; pushOut(P, CATC, P.air ? 0.42 : BODY.step, BODY.h);
    if (P.x !== ox || P.z !== oz) { const nx = P.x - ox, nz = P.z - oz, l = Math.hypot(nx, nz), n = (P.vx * nx + P.vz * nz) / (l || 1); if (n < 0) { P.vx -= (n * nx) / l; P.vz -= (n * nz) / l; } }
    if (P.air) {
      P.vy -= BODY.g * dt; const oy = P.y; P.y += P.vy * dt; if (P.vy > 0) P.fell = P.y;
      if (P.vy > 0) for (const s of solidsAt(P.x, P.z)) if (P.x > s.x0 - 0.1 && P.x < s.x1 + 0.1 && P.z > s.z0 - 0.1 && P.z < s.z1 + 0.1 && oy + BODY.h <= s.y0 + 0.08 && P.y + BODY.h > s.y0) { P.y = s.y0 - BODY.h; P.vy = 0; }
      if (P.ropeCD <= 0 && P.vy < 1) { const q = ropeNear(); if (q) { catchRope(q); return; } }
      const g2 = Math.max(groundAt(P.x, P.z, Math.max(oy, P.y), 0.02), groundUnder());
      if (P.vy <= 0.5 && P.y <= g2) { const v = Math.max(0, -P.vy); if (g2 - P.y > 0.12) Snd.fx("scrabble"); P.y = g2; P.vy = 0; P.air = false; P.leap = false; P.dj = false; P.landV -= clamp(v * 0.55, 1.2, 5.5); Snd.fx("land", clamp(v / 8, 0.25, 1.3)); if (v > 5) puff(P.x, P.y, P.z, 5); P.noise = Math.max(P.noise, v > 9 ? 7 : v > 5.5 ? 4 : inp.sneak ? 1 : 2); }
    } else {
      const g = groundUnder();
      if (g < P.y - 0.32) { const q = ropeNear(); if (q && P.ropeCD <= 0) { catchRope(q); return; } P.air = true; P.vy = 0; P.dj = true; P.leap = false; P.coyote = BODY.coyote; P.press = false; P.fell = P.y; } else P.y += (g - P.y) * Math.min(1, dt * 18);
    }
    const ci = Math.floor(P.x / CS), cj = Math.floor(P.z / CS); if (!P.dead && ((P.y < -1.35 && P.y > -5 && "wp=".includes(at(ci, cj))) || (P.y < -7.9 && under(ci, cj) === "c") || P.y < -12) && LV === 0) die("water"); if (P.y < RF - 5) die("water");
  }
  function catchRope(q) { P.rope = q; P.air = false; P.vy = 0; P.lean = 0; P.landV = -2; P.buf = 0; P.leap = false; P.press = false; Snd.fx("rope"); }
  function stepRope(dt, wx, wz, m) {
    const R = P.rope, r = R.r, dx = (r.b[0] - r.a[0]) / r.len, dz = (r.b[2] - r.a[2]) / r.len, al = wx * dx + wz * dz, side = wx * -dz + wz * dx, k = r.slick;
    const go = Math.abs(al) > 0.3 ? Math.sign(al) : 0; if (go) R.dir = go; const dir = R.dir || (R.s < 0.5 ? 1 : -1), v = go * (inp.sneak ? 0.75 : 1.45);
    R.s += (v * dt) / r.len; P.sp = Math.abs(v);
    // balance: gusts push, hurrying makes it worse, standing still or steering against it saves him. A wet rope forgives less.
    const push = Math.sin(time * 0.9 + 0.6) * gust() * (k ? 1.25 : 0.85); P.lean += (push + P.lean * (go ? (inp.sneak ? (k ? -0.35 : -0.9) : k ? 0.75 : 0.15) : k ? -1.2 : -1.9) + side * dir * 2.5) * dt;
    const p = ropePoint(r, clamp(R.s, 0, 1)); P.x = p[0]; P.y = p[1]; P.z = p[2]; P.a += wrapPi(Math.atan2(dx * dir, dz * dir) - P.a) * Math.min(1, dt * 9); P.vx = dx * v; P.vz = dz * v; P.turn = 0; P.fell = P.y;
    if (Math.random() < dt * 1.2 * P.sp) Snd.fx("rope");
    const off = (sgn) => { P.rope = null; P.ropeCD = 0.5; P.x += dx * sgn * 0.3; P.z += dz * sgn * 0.3; P.y = (sgn > 0 ? r.b[1] : r.a[1]) + 0.02; P.air = false; };
    if (R.s > 0.992) return off(1); if (R.s < 0.008) return off(-1);
    if (P.buf > 0) { P.rope = null; P.ropeCD = 0.35; hop(); P.vx = dx * v * 1.6; P.vz = dz * v * 1.6; return; }
    if (Math.abs(P.lean) > 1) { P.rope = null; P.ropeCD = 1; P.air = true; P.dj = true; P.vy = 1; P.vx = -dz * Math.sign(P.lean) * dir * 1.4; P.vz = dx * Math.sign(P.lean) * dir * 1.4; Snd.fx("hurt"); say("HIS PAWS SLIP."); }
  }

  // ---------- Nine lives ----------
  function die(why) {
    if (P.dead) return; P.dead = 1.7; G.lives--; G.livesT = 5; G.shake = 0.3; G.fadeTo = 1; P.rope = null;
    if (why === "water") { Snd.fx("splash"); for (let i = 0; i < 18; i++) parts.push({ x: P.x + rnd(-0.3, 0.3), y: P.y, z: P.z + rnd(-0.3, 0.3), vx: rnd(-1.4, 1.4), vy: rnd(2, 5), vz: rnd(-1.4, 1.4), life: 0.9, c: UI.moon, g: 9 }); say("COLD HANDS PULL HIM UNDER."); } else if (why === "hand") { Snd.fx("hurt"); say("THE DRAIN CLOSES ITS FINGERS."); } else { Snd.fx("caught"); G.haunt = 34; G.hw = 1.2; say("A SACK. A KNOT. THE LAMP GOES OUT."); }
    glitchNow("tape");
  }
  function respawn() {
    const c = checks[G.check], lv = c.y < -12 ? 1 : 0; stepBuild(lv, true); useWorld(lv); Object.assign(P, { x: c.x, y: c.y, z: c.z, a: c.a, vx: 0, vy: 0, vz: 0, air: false, rope: null, lean: 0, inv: 1.5, dead: 0, stun: 0, sit: 0, idle: 0, press: false, hold: 0, charge: 0, leap: false, warm: 0, stam: 1, tired: 0, sprint: false, la: c.a, eat: 0, loaf: 0, crouch: 0, noise: 0 }); C.a = c.a; C.free = 0; C.y = c.y; C.ov = 0; G.fadeTo = 0; G.eat = null;
    for (const f of folk) if (f.mad > 0 || f.join) calm(f, true); if (LV === 0) for (const k of catchers) { k.mode = "walk"; k.see = 0; k.wait = 0; k.lost = 0; k.hot = null; k.beat = null; k.cv = 0; k.tries = k.still = k.back = k.calm = 0; trail.length = 0; if (k.box ? Math.hypot(k.x - P.x, k.z - P.z) < 14 : Math.hypot(k.x - P.x, k.z - P.z) < 38) { let q = k.pts[Math.floor(k.pts.length / 2)]; if (!k.box) { let bs = -1; for (const p of k.land ? reach(k.y < -3 ? pass.down : passK, k.pts[0][0], k.pts[0][1], 16).filter(([i, j]) => i >= k.land[0] && j >= k.land[1] && i <= k.land[2] && j <= k.land[3]).map(([i, j]) => freeSpot(i * CS + 3.5, j * CS + 3.5, k.y)) : k.pts) { const c = Math.min(60, Math.hypot(p[0] - P.x, p[1] - P.z)) + Math.random() * 8; if (c > bs) { bs = c; q = p; } } } k.x = q[0]; k.z = q[1]; k.navT = 0; } }
  }
  function over() { G.mode = "over"; G.t = 0; Snd.fx("dead"); }
  // ---- The save. Version 2 keeps only what changed, by name: soul lamps lit (the first one always is), meals eaten, hints read, graves opened, and how things stand with the cat in one of them.
  // The scenery is never saved; it is rebuilt from the map, the same every time
  const store = () => save({ night: { v: 2, check: checks[G.check].id, lit: checks.filter((c, i) => i > 0 && c.lit).map((c) => c.id), meals: fish.filter((f) => f.got).map((f) => f.id), hints: hints.filter((h) => h.done).map((h) => h.id), lives: G.lives, clock: Math.round(G.clock), graves: GRAVES.filter((g) => g.open && g.by).map((g) => g.id), tom: { seed: TOM.seed, told: TOM.told, st: TOM.st > 1 ? 3 : TOM.st } } });
  // Saves written before names existed list everything by position, in this order. Frozen: never change these lists
  const LEGACY = {
    lamps: ["lamp:the-cat-s-corner", "lamp:market-square", "lamp:st-mew-s", "lamp:blackwater-junction", "lamp:the-drowned-rat", "lamp:tanner-s-roof", "lamp:east-dock", "lamp:needle-lane", "lamp:the-landing", "lamp:the-painted-stair", "lamp:the-burial-walk", "lamp:the-round-court"],
    meals: ["meal:the-market-herring", "meal:the-blackwater-eel", "meal:the-tanner-s-kipper", "meal:the-captain-s-cod", "meal:the-keeper-s-trout", "meal:milk-1", "meal:milk-2", "meal:milk-3", "meal:milk-4", "meal:milk-5", "meal:milk-6", "meal:milk-7"],
    hints: Array.from({ length: 13 }, (_, i) => "hint:london-" + (i + 1)).concat(Array.from({ length: 4 }, (_, i) => "hint:cata-" + (i + 1))),
  };
  function readSave(n) {                                           // any save, old or new, as names
    if (!n || typeof n !== "object") return null; if (n.v === 2) return n;
    const pick = (a, ids) => (Array.isArray(a) ? ids.filter((_, i) => a[i]) : []);
    return { v: 2, check: LEGACY.lamps[n.check | 0] || LEGACY.lamps[0], lit: pick(n.lit, LEGACY.lamps).slice(0), meals: pick(n.meals, LEGACY.meals), hints: pick(n.hints, LEGACY.hints), lives: n.lives, clock: n.clock };
  }
  function startLevel(n) {
    G.lastArea = "OLD LONDON";
    useWorld(0);
    Object.assign(G, { mode: "play", t: 0, fish: 0, lives: 9, clock: 0, check: 0, fade: 1, fadeTo: 0, msg: null, eat: null, livesT: 0, mealsT: 0, sniff: 0, place: "" }); ghosts.length = parts.length = wisps.length = 0;
    n = readSave(n); const has = (a, id) => !!(n && Array.isArray(a) && a.includes(id));
    fish.forEach((f, i) => { f.got = has(n && n.meals, f.id); f.k = f.got ? 1 : 0; if (f.got && !f.milk) { G.fish++; seatGhost(i); } }); checks.forEach((c, i) => { c.lit = i === 0 || has(n && n.lit, c.id); }); hints.forEach((h) => { h.done = has(n && n.hints, h.id); });
    if (n) { G.check = Math.max(0, checks.findIndex((c) => c.id === n.check)); G.lives = clamp(n.lives | 0, 1, 9); G.clock = +n.clock || 0; }
    if (G.clock < 8) G.title = { a: "CHAPTER ONE", b: "OLD LONDON", t: 0 }; reseed(); const cat = n && n.tom, fixed = typeof location !== "undefined" && /[?&]seed=(\d+)/.exec(location.search); hideTom(cat && Number.isFinite(cat.seed) ? cat.seed : fixed ? +fixed[1] : G.seed, cat && cat.told, cat ? (cat.out ? 3 : cat.st | 0) : 0); layGraves(TOM.seed, n && n.graves); cinderReset(); populate(); respawn(); P.inv = 0; if (!n) store();
  }
  const parts = [], rnd = (a, b) => a + Math.random() * (b - a);
  function puff(x, y, z, n) { for (let i = 0; i < n; i++) parts.push({ x, y: y + 0.05, z, vx: rnd(-1, 1), vy: rnd(0.2, 0.8), vz: rnd(-1, 1), life: rnd(0.2, 0.45), c: UI.dim, g: 1 }); }
  function sparkle(x, y, z, c, n = 12) { for (let i = 0; i < n; i++) parts.push({ x, y, z, vx: rnd(-1, 1), vy: rnd(0, 1.8), vz: rnd(-1, 1), life: rnd(0.4, 1.1), c, g: 0.6 }); }
  const glitchNow = (k) => Snd.glitch(k);                          // the glitch lives in the music only: nothing on screen gives it away

  // =====================================================================
  //  THE CITY'S INHABITANTS
  // =====================================================================
  const WALKABLE = new Set(".,S=gp"), pass = { up: (i, j) => WALKABLE.has(at(i, j)) && !(i === 10 && j === 6), down: (i, j) => under(i, j) === "s" };
  const passK = (i, j) => pass.up(i, j) && at(i, j) !== "g";       // catchers do not cross the gravedigger
  // Breadth-first search on the city map: returns the centre of the next cell on the way
  function nbs(ok, i, j) { const o = []; for (const [a, b] of SIDES) if (ok(i + a, j + b)) o.push([i + a, j + b]); return o; }
  function route(ok, x, z, tx, tz) {
    const i0 = Math.floor(x / CS), j0 = Math.floor(z / CS), i1 = Math.floor(tx / CS), j1 = Math.floor(tz / CS); if (i0 === i1 && j0 === j1) return [tx, tz]; if (!ok(i1, j1)) return null;
    const seen = new Set([j1 * 64 + i1]), q = [[i1, j1]], here = new Set(nbs(ok, i0, j0).map(([a, b]) => b * 64 + a)); if (!ok(i0, j0)) for (const [a, b] of SIDES) here.add((j0 + b) * 64 + i0 + a);
    for (let h = 0; h < q.length; h++) { const [i, j] = q[h]; if (here.has(j * 64 + i)) { return [i * CS + 3.5, j * CS + 3.5]; } for (const [a, b] of nbs(ok, i, j)) { const k = b * 64 + a; if (!seen.has(k)) { seen.add(k); q.push([a, b]); } } }
    return null;
  }
  function seeThrough(ax, ay, az, bx, by, bz) { const d = Math.hypot(bx - ax, by - ay, bz - az), n = Math.ceil(d / 0.3); for (let i = 1; i < n; i++) { const t = i / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t; for (const s of solidsAt(x, z)) if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1 && y > s.y0 && y < topAt(s, x, z)) return false; } return true; }
  function lightLevel(x, y, z, own) { let l = 0.1; for (const q of halosL) { if (q.green && own) continue; const d2 = (q.x - x) ** 2 + (q.y - y) ** 2 + (q.z - z) ** 2; if (d2 < 60) l += (q.f * (1 - d2 / 60)) / (1 + 0.3 * d2) * 2.2; } return clamp(l, 0, 1); }

  // ---------- The catchers: three shapes, one trade ----------
  const FORMS = { lamp: { id: "lamp", name: "THE LAMPLIGHTER", c: [0.42, 1, 0.34], p: 1.05, walk: 1.0, pace: 1.75, run: 4.7, eye: 2.4, range: 19 }, diver: { id: "diver", name: "THE DIVER", c: [0.95, 0.85, 0.5], p: 1.2, walk: 0.75, pace: 1.3, run: 4.4, eye: 1.7, range: 20 }, doctor: { id: "doctor", name: "THE DOCTOR", c: [0.86, 0.36, 1], p: 1, walk: 0.9, pace: 1.6, run: 4.6, eye: 2.1, range: 17 } };
  const cells = (a) => a.map(([i, j]) => [i * CS + 3.5, j * CS + 3.5]);
  const temper = () => 0.3 + 1.9 * R() * R() + 0.35 * R();              // most people are tired; a few are dangerous, and tonight's few are not yesterday's
  // A seat on a real roof near a place: level enough for a cat, under every paw, and never thin air
  function roofSeat(x, z) {
    let best = null, bs = 1e9; for (let a = -8; a <= 8; a += 0.5) for (let b = -8; b <= 8; b += 0.5) { const u = x + a, v = z + b, c = at(Math.floor(u / CS), Math.floor(v / CS)); if (!(c === "1" || c === "2" || c === "3" || c === "T")) continue; const y = topAtWorld(u, v); if (y < 3.5) continue;
      let lo = y, hi = y; for (const [p, q] of [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) { const t = topAtWorld(u + p, v + q); if (t < lo) lo = t; if (t > hi) hi = t; } if (hi - lo > 0.17) continue; const w = Math.hypot(a, b) + (hi - lo) * 12; if (w < bs) { bs = w; best = [u, y, v]; } } return best;
  }
  let seated = false;
  function populate() {
    if (!seated) { seated = true; for (const p of PERCH) { if (p[1] > 20) { p[0] = 13; p[1] = 20.02; p[2] = 49; } else if (p[1] === 1.3) { let b = null, bd = 9; for (const q of solids) if (q.y0 === 0 && q.x1 - q.x0 < 0.25 && q.z1 - q.z0 > 0.6 && q.z1 - q.z0 < 0.75) { const d = Math.hypot(q.x0 - p[0], q.z0 - p[2]); if (d < bd) { bd = d; b = q; } } if (b) { p[0] = (b.x0 + b.x1) / 2; p[1] = b.y1 + 0.01; p[2] = (b.z0 + b.z1) / 2; } } } for (const p of PERCH) if (p[1] > 3 && p[1] < 6.5 && Math.abs(topAtWorld(p[0], p[2]) - p[1]) > 0.08 && Math.abs(p[0] - GIB[0]) > 2) { const q = roofSeat(p[0], p[2]); if (q) { p[0] = q[0]; p[1] = q[1] + 0.01; p[2] = q[2]; } } for (const p of PERCH) if (p[1] > 7 && p[1] < 7.6) { const q = roofSeat(p[0], p[2]); if (q) { p[0] = q[0]; p[1] = q[1] + 0.01; p[2] = q[2]; } } }
    const K = (form, y, pts, box, land) => catchers.push({ land, vis: new Map(), cv: 0, form: FORMS[form], y, pts, box, x: pts[0][0], z: pts[0][1], a: 0, ph: 0, i: 1, mode: "walk", see: 0, wait: 0, scan: 0, lx: 0, ly: 1, lz: 0, gx: 0, gz: 0, t: 0, nav: null, navT: 0 });
    catchers.length = 0; K("lamp", 0, cells([[8, 5], [11, 5], [11, 7], [10, 8], [8, 8]]), null, [2, 2, 14, 13]); K("lamp", 0, [[108, 74.5], [116.5, 74.5], [116, 78.5], [108.5, 79]], [105.5, 118.5, 70.5, 83.5]); K("doctor", SF, cells([[16, 7], [19, 7], [19, 11], [16, 11]]), null, [13, 4, 20, 13]); K("diver", 2, [[130, 145.8], [138, 147], [144, 145], [137, 143]], [128.3, 145.4, 141.6, 148.4]); K("lamp", 0, cells([[15, 3], [15, 7], [13, 9], [13, 12], [15, 15], [13, 13]]), null, [11, 2, 21, 16]); K("diver", 0, cells([[6, 17], [12, 18], [17, 17], [12, 17]]), null, [2, 12, 21, 18]);
    const F = (kind, i, j, r, o) => { if (r) { let b = [i, j], d = 99; for (let a = 1; a < 23; a++) for (let c = 1; c < 19; c++) if (pass.up(a, c) && Math.hypot(a - i, c - j) < d) { d = Math.hypot(a - i, c - j); b = [a, c]; } [i, j] = b; } folk.push(Object.assign({ kind, hi: i, hj: j, r, x: i * CS + 3.5 + rnd(-1, 1), z: j * CS + 3.5 + rnd(-1, 1), y: 0, a: rnd(0, 6), ph: rnd(0, 6), v: 0, wait: rnd(0, 5), seed: Math.random(), tx: 0, tz: 0, talk: 0, nav: null, act: 0, temper: temper(), stay: 0, mad: 0, heed: R() < 0.5, ht: 2 + R() * 5 }, o)); };
    folk.length = 0; F("gent", 4, 4, 5); F("widow", 3, 7, 4); F("gent", 14, 4, 5); F("widow", 11, 10, 5); F("drunk", 12, 16, 5); F("gent", 18, 8, 5); F("drunk", 6, 13, 4); F("sailor", 5, 18, 5); F("sailor", 14, 18, 5); F("digger", 1, 4, 0, { dig: true, x: 12.2, z: 32.6, a: 2.2 });
    F("sailor", 15, 17, 0, { still: true, x: 110.1, z: 125.9, a: 2.2 }); F("sailor", 15, 17, 0, { still: true, x: 112, z: 124.2, a: -0.9 }); F("drunk", 4, 18, 0, { still: true, x: 28.9, z: 128.8, a: -2.4 });
    for (const s of sitters) folk.push(Object.assign({ hi: 0, hj: 0, r: 0, y: 0, ph: 0, v: 0, wait: 0, seed: hash(s.x, s.z), still: true, inside: true, act: 0 }, s, { hx: s.x, hz: s.z, ha: s.a, temper: temper(), stay: 0, mad: 0, heed: R() < 0.5, ht: 2 + R() * 5 }));
    for (const s of sleepers) folk.push(Object.assign({ kind: "sleeper", hi: 0, hj: 0, r: 0, ph: 0, v: 0, still: true, inside: true, awake: 0, act: 0, talk: 0, temper: temper(), stay: 0, mad: 0 }, s));
    crows.length = 0; for (const [x, y, z] of PERCH) if (hash(x, z) > 0.35) crows.push({ x, y, z, a: hash(z, x) * 6, t: rnd(0, 3), fly: 0, from: null, to: null, ph: rnd(0, 6) });
    strays.length = 0; for (const [x, y, z, a, who] of [[X3(6), 5.8, X3(4), 1, 0], [X3(12), 0, X3(3, 1.2), 2, 1], [68, 0.02, 133, 0.2, 1], [X3(20), 7.4, X3(7, 5), -1, 0], [58.5, 0.02, 112, -2, 1], [44.6, 2, 142.4, 1.4, 0], [9.2, 0, 33.2, 0.8, 1], [16.6, 0, 37.6, -0.6, 0]]) { const q = y > 3 ? roofSeat(x, z) : [x, y, z]; if (q) strays.push({ x: q[0], y: q[1], z: q[2], a, who, sit: 1, t: rnd(2, 6), act: "sit", paw: 0, ph: 0, b: { blink: 0, next: rnd(1, 4), ear: 0, earNext: rnd(1, 5) }, ans: 0 }); }
    // every soul gets a fixed name, the same each night: kind and order of appearance
    catchers.forEach((k, i) => { k.id = "catcher:" + k.form.id + "-" + (i + 1); }); folk.forEach((f, i) => { f.id = "folk:" + f.kind + "-" + (i + 1); }); crows.forEach((c, i) => { c.id = "crow:" + (i + 1); }); strays.forEach((s, i) => { s.id = "stray:" + (i + 1); });
  }
  const X3 = (i, u = 3.5) => i * CS + u;
  const PERCH = [[GIB[0] - 0.6, 4.14, GIB[1]], [73.5, 2.07, 45.5], [19.2, 24, 46.8], [X3(6), 5.9, X3(4, 0.5)], [X3(12), 5.9, X3(3, 6.4)], [X3(9, 6.5), 5.85, X3(9)], [X3(2, 2), 1.3, X3(5, 2)], [X3(14, 6.4), 5.9, X3(12)], [X3(10, 0.6), 4.3, X3(12)], [44.3, 7.95, 144.4], [142.6, 7.95, 145.5], [X3(8, 6), 4.25, X3(16, 6.7)], [X3(19), 7.5, X3(10, 0.5)], [X3(4), 5.9, X3(9, 0.6)]];
  const solidHere = (x, z, y, r) => { for (const s of solidsAt(x, z)) if (x > s.x0 - r && x < s.x1 + r && z > s.z0 - r && z < s.z1 + r && s.y0 < y + 1.7 && topAt(s, clamp(x, s.x0, s.x1), clamp(z, s.z0, s.z1)) > y + 0.35) return true; for (const s of menWalls) if (y > -1 && x > s.x0 - r && x < s.x1 + r && z > s.z0 - r && z < s.z1 + r) return true; return false; };
  function freeSpot(x, z, y) { if (!solidHere(x, z, y, 0.6)) return [x, z]; for (const q of [1.2, 2, 2.8]) for (let a = 0; a < 8; a++) { const u = x + Math.sin(a * 0.785) * q, v = z + Math.cos(a * 0.785) * q; if (!solidHere(u, v, y, 0.6)) return [u, v]; } return [x, z]; }
  function openAhead(o, a, far) { const s = Math.sin(a), c = Math.cos(a); let q = 0.5; for (; q < far; q += 0.4) if (solidHere(o.x + s * q, o.z + c * q, o.y, 0.42)) return q; return far; }
  function dodge(o, tx, tz, dt) {                                      // look a few steps ahead; if something stands there, take the nearest way round and stay with that side
    const d = Math.hypot(tx - o.x, tz - o.z), a = Math.atan2(tx - o.x, tz - o.z), far = Math.min(d, 3.2); o.dgT = (o.dgT || 0) - dt; if (o.dgT > 0) return o.dgA === null ? null : o.dgA; o.dgT = 0.12; if (far < 0.8 || openAhead(o, a, far) >= far) { o.dgA = null; if (!(o.dgK > 0)) o.side = 0; else o.dgK -= 0.12; return null; }
    let best = null, bs = -1e9; for (const t of [0.3, 0.6, 0.9, 1.25, 1.6, 2.0, 2.5]) for (const q of [1, -1]) { const f = openAhead(o, a + t * q, 2.6), c = f * 1.1 - t * 1.0 + (o.side === q ? 1.5 : 0); if (f > 0.9 && c > bs) { bs = c; best = [a + t * q, q]; } } if (!best) return o.dgA = null; o.side = best[1]; o.dgK = 1; return o.dgA = best[0];
  }
  function moveTo(o, tx, tz, v, dt, turn = 2.6, step = 0.3) {
    if (o.form && !o.box) { const a = dodge(o, tx, tz, dt); if (a !== null) { const D = Math.hypot(tx - o.x, tz - o.z); tx = o.x + Math.sin(a) * 2; tz = o.z + Math.cos(a) * 2; turn = Math.max(turn, 4.5); stride(o, tx, tz, v, dt, turn, step); return D; } }
    return stride(o, tx, tz, v, dt, turn, step);
  }
  function stride(o, tx, tz, v, dt, turn, step) {
    const dx = tx - o.x, dz = tz - o.z, d = Math.hypot(dx, dz); o.a += clamp(wrapPi(Math.atan2(dx, dz) - o.a), -dt * turn, dt * turn); const k = Math.max(0, Math.cos(wrapPi(Math.atan2(dx, dz) - o.a))); o.v = d > 0.15 ? v * k : 0;
    o.x += Math.sin(o.a) * o.v * dt; o.z += Math.cos(o.a) * o.v * dt; pushOut(o, MANC, step, 1.7);
    if (o.y > -2) for (const s of menWalls) if (o.x > s.x0 - 0.3 && o.x < s.x1 + 0.3 && o.z > s.z0 - 0.3 && o.z < s.z1 + 0.3) { const q = [o.x - s.x0 + 0.3, s.x1 + 0.3 - o.x, o.z - s.z0 + 0.3, s.z1 + 0.3 - o.z], m = q.indexOf(Math.min(...q)); if (m === 0) o.x -= q[0]; else if (m === 1) o.x += q[1]; else if (m === 2) o.z -= q[2]; else o.z += q[3]; }
    return d;
  }
  const placeOf = (x, z, y) => { for (let i = 0; i < places.length; i++) { const p = places[i]; if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1 && y < p.top - 0.3 && y > -0.5) return i; } return -1; };
  const alleyAt = (x, z, y) => { const k = Math.floor(x / CS) + "," + Math.floor(z / CS); return y < 2.4 && y > -1 && k in ALLEYS ? ALLEYS[k] : ""; };
  // Go anywhere: through doors, up and down stairs, across the city
  function steer(o, tx, tz, ty, v, dt, turn = 5) {
    const a = placeOf(o.x, o.z, o.y), b = placeOf(tx, tz, ty), near = (p, q = 0.5) => Math.hypot(p[0] - o.x, p[1] - o.z) < q; let s = a >= 0 ? 0.85 : 0.3;
    if (a >= 0 && places[a].home) { const p = places[a], up = a === b && ty > 1.8, high = o.y > p.F2 - 0.3; if (up && !high) { if (o.y > 0.15 || near(p.sb)) o.climb = 1; [tx, tz] = o.climb ? p.su : p.sb; if (o.climb) s = 0.4; moveTo(o, tx, tz, v * 0.8, dt, turn, s); return 9; } if (!up && o.y > 0.25) { if (high && !near(p.su) && !o.climb) [tx, tz] = p.su; else { o.climb = 1; [tx, tz] = p.sb; } moveTo(o, tx, tz, v * 0.8, dt, turn, 0.4); return 9; } o.climb = 0; }
    if (a === b) { if (a >= 0) return moveTo(o, tx, tz, v, dt, turn, s); const d = Math.hypot(tx - o.x, tz - o.z); if (d < 12 && seeThrough(o.x, o.y + 0.5, o.z, tx, o.y + 0.5, tz)) return moveTo(o, tx, tz, v, dt, turn); const q = navTo(o, pass.up, tx, tz, v, dt, turn); if (q < 0) { o.v = 0; return 99; } return q; }
    if (a >= 0) { const p = places[a]; if (near(p.din, 0.7)) o.dr = 1; const t = o.dr ? p.dout : p.din; moveTo(o, t[0], t[1], v, dt, turn, s); return 9; }
    const p = places[b]; if (near(p.dout, 0.8)) o.dr = 2; else if (Math.hypot(p.dout[0] - o.x, p.dout[1] - o.z) > 3) o.dr = 0; if (o.dr === 2) { moveTo(o, p.din[0], p.din[1], v, dt, turn); return 9; }
    if (Math.hypot(p.dout[0] - o.x, p.dout[1] - o.z) < 8 && seeThrough(o.x, o.y + 0.5, o.z, p.dout[0], o.y + 0.5, p.dout[1])) moveTo(o, p.dout[0], p.dout[1], v, dt, turn); else navTo(o, pass.up, p.dout[0], p.dout[1], v, dt, turn); return 9;
  }
  const near2 = (o, p) => Math.hypot(p[0] - o.x, p[1] - o.z);
  function navTo(o, ok, tx, tz, v, dt, turn) {                     // walk the city: refresh the path now and then
    o.navT -= dt; if (!o.nav || o.navT <= 0 || Math.hypot(o.nav[0] - o.x, o.nav[1] - o.z) < 0.9) { o.nav = route(ok, o.x, o.z, tx, tz); o.navT = 1.2; if (!o.nav) return -1; if (o.form) o.nav = freeSpot(o.nav[0], o.nav[1], o.y); }
    moveTo(o, o.nav[0], o.nav[1], v, dt, turn); return Math.hypot(tx - o.x, tz - o.z);
  }
  // ---- The trail: where the cat has been in the last minute, and where it stops making sense to a man
  const trail = []; let trailT = 0;
  function stepTrail(dt) {
    trailT -= dt; if (trailT > 0 || P.dead) return; trailT = 0.3; const i = Math.floor(P.x / CS), j = Math.floor(P.z / CS), low = P.y < -3, ok = !P.rope && (low ? P.y < SF + 1.2 && under(i, j) === "s" : P.y > -0.5 && P.y < 1.3 && passK(i, j));
    const v = Math.hypot(P.vx, P.vz), l = trail[trail.length - 1]; trail.push({ x: P.x, z: P.z, t: time, ok, low, h: v > 0.5 ? Math.atan2(P.vx, P.vz) : l ? l.h : P.a }); while (trail.length && time - trail[0].t > 60) trail.shift();
  }
  // A straight line a man can actually walk: no walls, no water, no holes
  function clearWay(k, ok, tx, tz, max) { const d = Math.hypot(tx - k.x, tz - k.z); if (d > max) return false; for (let n = Math.ceil(d / 1.2), q = 1; q <= n; q++) if (!ok(Math.floor((k.x + ((tx - k.x) * q) / n) / CS), Math.floor((k.z + ((tz - k.z) * q) / n) / CS))) return false; const ux = ((tz - k.z) / (d || 1)) * 0.5, uz = (-(tx - k.x) / (d || 1)) * 0.5; return seeThrough(k.x + ux, k.y + 0.5, k.z + uz, tx + ux, k.y + 0.5, tz + uz) && seeThrough(k.x - ux, k.y + 0.5, k.z - uz, tx - ux, k.y + 0.5, tz - uz); }
  // All cells he can reach, with walking distance
  function reach(ok, x, z, max) { const i0 = Math.floor(x / CS), j0 = Math.floor(z / CS), seen = new Map([[j0 * 64 + i0, 0]]), q = [[i0, j0, 0]], out = []; for (let h = 0; h < q.length; h++) { const [i, j, d] = q[h]; if (d && ok(i, j)) out.push([i, j, d]); if (d >= max) continue; for (const [u, v] of nbs(ok, i, j)) { const key = v * 64 + u; if (!seen.has(key)) { seen.set(key, 1); q.push([u, v, d + 1]); } } } return out; }
  // The next place worth walking to: far, not seen lately, inside his land, and if he is still brooding over a cat, near where it went
  function nextBeat(k, ok) {
    const L = k.land, hot = k.hot && k.hot.until > time ? k.hot : null; let best = null, bs = -1e9;
    for (const [i, j, d] of reach(ok, k.x, k.z, hot ? 9 : 16)) { if (d < (hot ? 1 : 4) || (Math.abs(i - 2) < 2 && Math.abs(j - 2) < 2)) continue; if (!hot && L && (i < L[0] || j < L[1] || i > L[2] || j > L[3])) continue; const age = Math.min(150, time - (k.vis.get(j * 64 + i) ?? -150)), x = i * CS + 3.5, z = j * CS + 3.5; let c = age * 0.09 + Math.min(d, 9) * 0.9 + R() * 4; if (hot) { const dx = x - hot.x, dz = z - hot.z; c = age * 0.07 + (dx * Math.sin(hot.h) + dz * Math.cos(hot.h)) * 0.16 - Math.hypot(dx, dz) * 0.12 + R() * 3; } if (c > bs) { bs = c; best = [x, z]; } }
    if (!best) { const all = reach(ok, k.x, k.z, 12); if (all.length) { const q = all[Math.floor(all.length * (0.5 + R() * 0.49))]; best = [q[0] * CS + 3.5, q[1] * CS + 3.5]; } }
    return best ? freeSpot(best[0], best[1], k.y) : k.pts[k.i = (k.i + 1) % k.pts.length];
  }
  // Where would a cat go from here? First the spot itself, then whatever lies in the direction it was running
  function planSearch(k, x, z, h, first) { k.mode = "search"; k.t = 0; k.spent = 0; k.sx = x; k.sz = z; k.sh = h; k.goal = first && first.length ? first.shift() : [x, z]; k.todo = first || []; k.wait = 0; k.done = new Set(); k.see = Math.min(k.see, 0.2); k.leg = 0; k.hot = { x, z, h, until: time + 170 }; }
  function nextGuess(k, ok) {
    if (k.todo.length) return k.todo.shift(); const reachN = Math.min(8, 2 + k.leg * 0.8); k.leg++; let best = null, bs = -1e9; for (const [i, j, d] of reach(ok, k.x, k.z, 5)) { const key = j * 64 + i; if (k.done.has(key)) continue; const x = i * CS + 3.5, z = j * CS + 3.5, dx = x - k.sx, dz = z - k.sz, far = Math.hypot(dx, dz); if (far > reachN * CS + 4) continue; const c = (dx * Math.sin(k.sh) + dz * Math.cos(k.sh)) * 0.34 - d * 0.7 + R() * 2.6; if (c > bs) { bs = c; best = [x, z, key]; } }
    if (!best) { k.done.clear(); k.spent = (k.spent || 0) + 1; return [k.x, k.z]; } k.done.add(best[2]); return freeSpot(best[0], best[1], k.y);
  }
  // Nothing to be had here: forget the cat and take up the round again, somewhere else
  function giveUp(k, ok) { k.mode = "walk"; k.t = 0; k.see = 0; k.lost = 0; k.tries = 0; k.spent = 0; k.todo = []; k.hot = null; k.wait = 0; k.bt = 0; k.calm = time + 4; k.beat = nextBeat(k, ok); Snd.fx("groan", clamp(0.9 - Math.hypot(k.x - P.x, k.z - P.z) / 20, 0.05, 0.7), pan(k)); }
  const mouths = (x, z, dir) => { const i = Math.floor(x / CS), j = Math.floor(z / CS); return dir === "x" ? [[i * CS - 0.8, j * CS + 3.5], [(i + 1) * CS + 0.8, j * CS + 3.5]] : [[i * CS + 3.5, j * CS - 0.8], [i * CS + 3.5, (j + 1) * CS + 0.8]]; };

  function stepCatcher(k, dt) {
    const F = k.box ? (k.old ||= { ...k.form, range: { lamp: 12, diver: 13, doctor: 10.5 }[k.form.id] }) : k.form, dx = P.x - k.x, dz = P.z - k.z, d = Math.hypot(dx, dz), dy = P.y - k.y, ok = k.y < -3 ? pass.down : passK, same = Math.abs(dy) < 2.6 && !P.dead && G.mode === "play";
    const hunt = k.mode === "chase" || k.mode === "wind", alert = hunt || k.mode === "search" || k.mode === "track";
    const grave = k.y > -1 && at(Math.floor(P.x / CS), Math.floor(P.z / CS)) === "g", ally = k.y > -1 && k.y < 1 ? alleyAt(P.x, P.z, P.y) : "", safe = P.place >= 0 || !!ally || grave || dy > 2.2;
    k.scan += dt; const sweep = k.wait > 0 ? Math.sin(k.scan * 2.1) * 1.25 : k.mode === "search" ? Math.sin(k.scan * 1.7) * 0.95 : Math.sin(k.scan * 1.15) * 0.5, look = k.a + (hunt ? 0 : sweep), ang = Math.abs(wrapPi(Math.atan2(dx, dz) - look)); k.look = look - k.a;
    // ---- senses. Light, posture and cover decide whether he is noticed; once noticed, only cover helps
    const rng = hunt ? 30 : F.range * (k.box ? mixn(0.42, 1.15, P.lit) : mixn(0.68, 1.15, P.lit)) * (P.sneaking ? 0.6 : 1) * (P.hid ? (k.box ? 0.4 : 0.55) : 1) * (alert ? 1.25 : 1); let sees = false;
    if (same && P.inv <= 0 && d < (ally ? Math.min(rng, 2.6) : rng) && (hunt || ang < (alert ? 1.05 : 0.85) || d < (P.sneaking ? 1.5 : 3.4))) sees = seeThrough(k.x, k.y + F.eye, k.z, P.x, P.y + 0.4, P.z) || (d < 3 && seeThrough(k.x, k.y + 0.6, k.z, P.x, P.y + 0.4, P.z));
    if (sees && !hunt && k.calm > time && d > 3) sees = false;
    k.see = hunt ? 1 : clamp(k.see + (sees ? dt * mixn(2.8, 0.85, clamp(d / rng, 0, 1)) * (alert ? 2.4 : 1) : -dt * 0.3), 0, 1); if (sees) { k.gx = P.x; k.gz = P.z; k.seenT = time; k.gh = Math.hypot(P.vx, P.vz) > 0.5 ? Math.atan2(P.vx, P.vz) : P.a; }
    if (same && !sees && !hunt && P.noise > 0.5 && d < P.noise * (Math.abs(dy) > 1.5 ? 0.75 : 1.55) * (alert ? 1.3 : 1)) {
      if (!alert) { Snd.fx("huh", clamp(1.1 - d / 18, 0.1, 1), pan(k)); k.mode = "look"; k.t = 0; } else if (k.mode === "search" && !ally && (!k.heard || time - k.heard > 1.5)) { k.goal = [P.x, P.z]; k.wait = 0; k.t = Math.min(k.t, 18); } k.heard = time; k.gx = P.x; k.gz = P.z; k.gh = Math.atan2(dx, dz); if (k.mode === "look") k.wait = 0;
    }
    if (!hunt && k.see >= (alert ? 0.45 : 1)) { k.mode = "wind"; k.t = 0; k.lost = 0; k.sp = k.cv || 0; G.huntId = (G.huntId || 0) + 1; Snd.fx("scream", clamp(1.2 - d / 30, 0.3, 1), pan(k)); Snd.fx("spot"); glitchNow("stutter"); }
    else if (k.mode === "walk" && k.see > 0.35) { k.mode = "look"; k.t = 0; k.wait = 0; Snd.fx("huh", 0.8, pan(k)); }
    k.t += dt; let tx = k.x, tz = k.z, v = 0, turn = 3.6;
    if (k.mode === "wind") { k.a += clamp(wrapPi(Math.atan2(dx, dz) - k.a), -dt * 7, dt * 7); if (k.t > 0.42) { k.mode = "chase"; k.t = 0; } }
    else if (k.mode === "chase") {
      turn = 6.5; if (sees) k.lost = 0; else k.lost = (k.lost || 0) + dt; if (!sees && k.lost < 2.6 && !safe) { k.gx = P.x; k.gz = P.z; k.seenT = time; }
      if (P.place >= 0) [k.gx, k.gz] = places[P.place].dout; else if (ally) { const m = mouths(P.x, P.z, ally); [k.gx, k.gz] = Math.hypot(m[0][0] - k.x, m[0][1] - k.z) < Math.hypot(m[1][0] - k.x, m[1][1] - k.z) ? m[0] : m[1]; }
      tx = k.gx; tz = k.gz; k.sp = Math.min(k.t % 7.2 > 5.4 ? F.run * 0.78 : F.run, (k.sp || 0) + dt * 9); v = k.sp; if (Math.random() < dt * 0.35) Snd.fx("groan", clamp(1.1 - d / 18, 0.1, 1), pan(k));
      if (grave && k.lost > 2.5) planSearch(k, k.x, k.z, k.gh ?? k.a); else if (k.lost > (safe ? 4.5 : 2.6)) { k.mode = "track"; k.t = 0; k.see = 0.2; k.ti = 0; }
      if (d < 1 && Math.abs(dy) < 1.15 && P.inv <= 0 && !P.dead) { die("lamp"); k.mode = "walk"; k.see = 0; k.wait = 2; k.beat = null; k.hot = null; }
    }
    else if (k.mode === "track") {                                  // nose down, following the very way the cat went
      turn = 5; v = F.run * 0.9; const low = k.y < -3; let c = trail.find((q) => q.t > Math.max(k.ti, k.seenT ?? 0) + 0.01), far = 0; while (c && c.ok && c.low === low && Math.hypot(c.x - k.x, c.z - k.z) < 1.5 && far++ < 60) { k.ti = c.t; k.gx = c.x; k.gz = c.z; k.gh = c.h; c = trail.find((q) => q.t > k.ti + 0.01); }
      if (c && c.ok && c.low === low && time - c.t < 45) { tx = c.x; tz = c.z; }
      else if (!c && k.t < 1.2 && !safe) { tx = k.gx; tz = k.gz; }            // hard on his heels: the next print is still wet
      else {                                                        // the trail breaks off: up a wall, into a crack, through a door, or cold
        const first = [], h = k.gh ?? k.a; let h2 = h; if (c) { const a = !low && alleyAt(c.x, c.z, 0); let last = c; for (const q of trail) if (q.t > c.t && q.t < c.t + 4 && !q.ok) last = q; if (Math.hypot(last.x - k.gx, last.z - k.gz) > 1) h2 = Math.atan2(last.x - k.gx, last.z - k.gz); if (a) { const m = mouths(c.x, c.z, a); if (Math.hypot(m[0][0] - k.x, m[0][1] - k.z) > Math.hypot(m[1][0] - k.x, m[1][1] - k.z)) m.reverse(); first.push(m[0], m[1]); h2 = Math.atan2(m[1][0] - m[0][0], m[1][1] - m[0][1]); } else { const p = placeOf(c.x, c.z, 0); if (p >= 0) first.push(places[p].dout); } }
        planSearch(k, k.gx ?? k.x, k.gz ?? k.z, h2, first); Snd.fx("groan", clamp(1.1 - d / 20, 0.1, 0.9), pan(k));
      }
      if (k.t > 40) planSearch(k, k.gx, k.gz, k.gh ?? k.a);
    }
    else if (k.mode === "look") { tx = k.gx; tz = k.gz; v = F.pace * 1.5; if (Math.hypot(tx - k.x, tz - k.z) < 1.3 || k.t > 12) planSearch(k, k.gx, k.gz, k.gh ?? k.a); }
    else if (k.mode === "search") {                                 // checks the obvious places, then keeps going the way the cat was going
      const G0 = k.goal; tx = G0[0]; tz = G0[1]; v = F.pace * 1.55; if (k.wait > 0) { k.wait -= dt; v = 0; if (k.wait <= 0) k.goal = k.box ? [k.sx + rnd(-6, 6), k.sz + rnd(-6, 6)] : nextGuess(k, ok); } else if (Math.hypot(tx - k.x, tz - k.z) < 1.2 || (k.gt = (k.gt || 0) + dt) > 14) { k.gt = 0; k.wait = k.todo.length || k.leg === 0 ? 2.4 : 0.7 + R() * 0.7; }
      if (k.spent >= 2) giveUp(k, ok); else if (k.t > 62) { k.mode = "walk"; k.beat = null; }
    }
    else if (k.box) { const p = k.pts[k.i]; tx = p[0]; tz = p[1]; v = F.walk; if (k.wait > 0) { k.wait -= dt; v = 0; } else if (Math.hypot(tx - k.x, tz - k.z) < 0.7) { k.i = (k.i + 1) % k.pts.length; k.wait = 1 + hash(k.i, k.x) * 1.4; } }
    else { if (!k.beat) k.beat = nextBeat(k, ok); tx = k.beat[0]; tz = k.beat[1]; v = F.walk; if (k.wait > 0) { k.wait -= dt; v = 0; } else if (Math.hypot(tx - k.x, tz - k.z) < 1 || (k.bt = (k.bt || 0) + dt) > 70) { k.bt = 0; k.beat = null; k.wait = 0.5 + R() * 0.9; } }        // a long purposeful round, a quick hard look, and on
    if (k.box) { tx = clamp(tx, k.box[0] + 0.5, k.box[1] - 0.5); tz = clamp(tz, k.box[2] + 0.5, k.box[3] - 0.5); }
    k.vis.set(Math.floor(k.z / CS) * 64 + Math.floor(k.x / CS), time); k.cv += clamp(v - k.cv, -dt * 5, dt * (hunt ? 12 : 3.2)); v = k.cv < 0.05 ? 0 : k.cv;
    const ox = k.ph; if (k.back > 0 && !(hunt && sees)) { k.back -= dt; if (v > 0 || k.mode !== "search") stride(k, k.bk[0], k.bk[1], Math.max(F.walk, Math.min(v, F.pace)), dt, 6, 0.3); else k.v = 0; } else if (v > 0) { const q = Math.hypot(tx - k.x, tz - k.z); if (q < 0.25) k.v = 0; else if (k.box || clearWay(k, ok, tx, tz, hunt ? 24 : 16)) k.navT = 0, moveTo(k, tx, tz, v, dt, turn); else if (navTo(k, ok, tx, tz, v, dt, turn) < 0) { const c = at(Math.floor(tx / CS), Math.floor(tz / CS)); if (k.mode === "track") { const h = Math.atan2(tx - k.x, tz - k.z); planSearch(k, k.x, k.z, h); k.t = 27; k.goal = nextGuess(k, ok); k.v = 0; } else if (hunt && q < 6 && c !== "w" && c !== "o") moveTo(k, tx, tz, v, dt, turn); else { k.v = 0; if (k.mode === "walk") k.beat = null; else if (k.mode === "search" && k.wait <= 0) k.wait = 0.6; } } } else k.v = 0;
    if (k.box) { k.x = clamp(k.x, k.box[0], k.box[1]); k.z = clamp(k.z, k.box[2], k.box[3]); }
    if (sees || (k.tries && Math.hypot(k.x - k.tx0, k.z - k.tz0) > 6)) k.tries = 0;
    if (k.back > 0) { k.still = 0; k.ox = k.x; k.oz = k.z; if (Math.hypot(k.bk[0] - k.x, k.bk[1] - k.z) < 0.4) k.back = 0; }
    else if (!k.box && v > 0.4 && Math.hypot(tx - k.x, tz - k.z) > 0.6 && Math.hypot(k.x - (k.ox ?? 1e9), k.z - (k.oz ?? 0)) < 0.35) {
      k.still = (k.still || 0) + dt; if (k.still > (sees ? 8 : k.mode === "walk" ? 2.6 : 1.4)) {
        k.still = 0; if (!k.tries) { k.tries = 0; k.tx0 = k.x; k.tz0 = k.z; } k.tries++; k.side = -(k.side || 1); k.dgK = 2; k.navT = 0;
        const i = Math.floor(k.x / CS), j = Math.floor(k.z / CS); let c = ok(i, j) ? [i, j] : SIDES.map(([a, b]) => [i + a, j + b]).find(([a, b]) => ok(a, b)) || [i, j]; k.bk = freeSpot(c[0] * CS + 3.5, c[1] * CS + 3.5, k.y); k.back = 1.3;
        if (sees || k.tries >= 3) giveUp(k, ok); else if (k.mode === "walk") k.beat = null; else if (k.mode === "search") { k.wait = 0; k.goal = nextGuess(k, ok); }
      }
    } else if (v > 0.4) { k.ox = k.x; k.oz = k.z; k.still = 0; }
    k.ph += k.v * dt * (F.id === "diver" ? 3 : 2.3) * (hunt ? 0.75 : 1); if (Math.floor(ox / Math.PI) !== Math.floor(k.ph / Math.PI) && d < 22 && Math.abs(dy) < 8) Snd.fx(F.id === "diver" ? "clank" : "stomp", clamp((hunt ? 1.3 : 1) - d / 22, 0.03, 1), pan(k));
    const sw = Math.sin(k.ph) * 0.14, s = Math.sin(k.a), c = Math.cos(k.a), L3 = F.id === "diver" ? [0, 1.62, 0.42] : F.id === "doctor" ? [0.5, 1.75 + sw * 0.4, 0.75] : [-0.46 + sw * 0.5, 1.02, 1.0 + sw]; k.lx = k.x - c * L3[0] + s * L3[2]; k.lz = k.z + s * L3[0] + c * L3[2]; k.ly = k.y + L3[1];
    if (d < 13 && Math.random() < dt * 0.1) Snd.fx(F.id === "diver" ? "breathe" : "groan", clamp(1 - d / 13, 0.1, 0.7), pan(k));
  }

  // ---------- The voice that follows ----------
  // Near a catcher it comes from where he stands, dulled by walls. Afterwards it stays with the cat for a while, from nowhere.
  function stepWhispers(dt) {
    let near = null, nd = 1e9; for (const k of catchers) { const d = Math.hypot(k.x - P.x, k.z - P.z); if (Math.abs(k.y - P.y) < 7 && d < nd) { nd = d; near = k; } }
    const hunt = near && near.mode !== "walk" && near.mode !== "look"; G.hw = (G.hw ?? 4) - dt;
    if (near && nd < (hunt ? 34 : 24)) {
      G.haunt = Math.max(G.haunt || 0, hunt ? 40 : 26 * clamp(1.6 - nd / 24, 0.5, 1)); G.hform = near.form.id;
      if (G.hw < 0) { const open = seeThrough(near.x, near.y + 1.6, near.z, P.x, P.y + 0.5, P.z), chase = near.mode === "chase" || near.mode === "wind"; Snd.whisper(near.form.id, clamp(1.25 - nd / (hunt ? 36 : 26), 0.12, 1) * (chase ? 1.15 : 0.85) * (P.dead > 0 ? 1.2 : 1), pan(near), open ? 7000 : 2300, nd < 9); G.hw = chase ? 1.5 + Math.random() * 1.3 : mixn(1.9, 4.6, clamp(nd / 24, 0, 1)) + Math.random() * 1.8; }
    } else if (G.haunt > 0) { G.haunt -= dt; if (G.hw < 0) { Snd.whisper(G.hform, clamp(G.haunt / 22, 0.3, 1) * 0.62, Math.sin(time * 0.37) * 0.95, 3200, false); G.hw = 2.6 + Math.random() * 3; } }
  }

  // ---------- Ordinary people, who have somewhere to be ----------
  const MUTTER = { gent: ["A BLACK CAT. TONIGHT OF ALL NIGHTS.", "I DID NOT SEE YOU. YOU DID NOT SEE ME."], widow: ["SHOO, LITTLE GHOST.", "MY HUSBAND HAD EYES LIKE THOSE."], drunk: ["TWO CATS. NO. ONE CAT.", "THEY TOOK MY DOG. THEY WILL TAKE YOU."], sailor: ["GOOD LUCK ABOARD, BAD LUCK ASHORE.", "DO NOT GO NEAR THE SECOND SHIP."], digger: ["THERE YOU ARE, OLD FRIEND. NOBODY BOTHERS YOU HERE.", "PEOPLE OR CATS, I KEEP THEM ALL WARM AND WELL BURIED."], keeper: ["OI! THAT IS MY SUPPER!"], fiddler: [] };
  const speak = (f, kind, v = 1) => { const d = Math.hypot(f.x - P.x, f.z - P.z), far = (f.place ?? -1) !== P.place && (f.mad > 0 ? placeOf(f.x, f.z, f.y) !== P.place : true); f.mouth = Snd.voice(f, kind, clamp(1.15 - d / 22, 0.04, 1) * v * (far && (f.place >= 0 || P.place >= 0) ? 0.45 : 1), pan(f)) || 0.5; };
  const stand = (f) => { if (f.sit0 === undefined) f.sit0 = !!f.sit; f.sit = false; };
  const WARN = { gent: "GET AWAY, YOU FILTHY CAT!", widow: "SHOO! SHOO, CAT!", drunk: "OI! CLEAR OFF!", sailor: "GET OUT OF IT, STRAY!", keeper: "OUT! OUT! GET OUT!", fiddler: "HEY! HEY! CAT!" }, RAGE = { gent: "STOP THAT CAT!", widow: "CATCH IT! CATCH IT!", drunk: "COME HERE, YOU!", sailor: "GET HIM, LADS!", keeper: "THIEF! THIEF!", fiddler: "THE CAT! THE CAT!", sleeper: "WHO IS THERE? THIEVES!" };
  // Losing one's temper is contagious
  function enrage(f, gen = 0) {
    if (f.mad > 0 || f.kind === "digger" || f.cool > 0) return; if (f.kind === "sleeper") f.awake = 9; else { f.mad = 17 + R() * 13; f.fuse = 0.4 + R() * 0.45; f.lost = 0; f.warn = 0; stand(f); f.dr = 0; f.climb = 0; } f.join = 0;
    speak(f, f.kind === "widow" && R() < 0.5 ? "scream" : "rage"); if (!gen) Snd.ruckus(0.5, pan(f)); if (!gen && RAGE[f.kind]) say(RAGE[f.kind], 2.6); P.noise = Math.max(P.noise, 12);
    for (const g of folk) if (g !== f && !(g.mad > 0) && !g.join && g.kind !== "digger" && g.kind !== "sleeper" && Math.hypot(g.x - f.x, g.z - f.z) < 10 && (g.place ?? -1) === (f.place ?? -1) && R() < 0.6 * (0.45 + g.temper * 0.75) * (g.kind === "drunk" ? 1.35 : 1) / (1 + gen)) { g.join = 0.4 + R() * 1.6; g.gen = gen + 1; }
  }
  function calm(f, now) { f.mad = 0; f.warn = 0; f.join = 0; f.stay = 0; f.cool = 14; f.lost = 0; if (f.hx !== undefined) { f.back = true; if (now) { f.x = f.hx; f.z = f.hz; f.a = f.ha; f.y = 0; f.back = false; f.sit = f.sit0 ?? f.sit; f.sit0 = undefined; } } else { f.tx = 0; f.y = 0; } }
  function toss(f) {
    if (P.inv > 0 || P.dead || G.mode !== "play") return; G.lives--; G.livesT = 5; G.eat = null; P.inv = 2.4; P.stun = 0.5; G.shake = 0.3; const d = Math.hypot(P.x - f.x, P.z - f.z) || 1; P.vx = ((P.x - f.x) / d) * 5.5; P.vz = ((P.z - f.z) / d) * 5.5; P.vy = 3.8; P.air = true; P.dj = false; P.leap = false; P.press = false; P.rope = null; Snd.fx("thud"); puff(P.x, P.y + 0.3, P.z, 8); speak(f, "yell"); say("A BOOT. THEN THE COBBLES.", 2.5);
    for (const g of folk) if (g.mad > 0) g.mad = Math.min(g.mad, 4.5); if (G.lives <= 0) over();
  }
  // ---- The bubble. Close to him everybody lives at full speed. Beyond 48 m nobody is drawn or heard, so they take turns:
  // each one moves every tenth frame, with the time that has piled up since, and is still where he ought to be when the cat arrives
  function farFolk(f, dt, n) {
    if ((f.x - P.x) ** 2 + (f.z - P.z) ** 2 < 2304 || f.mad > 0 || f.warn > 0 || f.join > 0 || f.back) { f.acc = 0; return false; } if (f.still || f.inside || f.kind === "keeper" || f.kind === "digger") return true;
    f.acc = (f.acc || 0) + dt; if ((tickN + n) % 10) return true; const q = Math.min(0.25, f.acc); f.acc = 0; f.stay = Math.max(0, (f.stay || 0) - q * 0.45); f.cool = Math.max(0, (f.cool || 0) - q); if (f.wait > 0) { f.wait -= q; f.v = 0; return true; }
    if (!f.tx) { const i = f.hi + Math.round(rnd(-f.r, f.r)), j = f.hj + Math.round(rnd(-f.r, f.r)); if (pass.up(i, j) && at(i, j) !== "p") { f.tx = i * CS + rnd(2.4, 4.6); f.tz = j * CS + rnd(2.4, 4.6); f.nav = null; } return true; }
    f.navT = f.navT || 0; const d = navTo(f, pass.up, f.tx, f.tz, f.kind === "drunk" ? 0.6 : f.kind === "widow" ? 0.65 : 0.95, q, 2); f.ph += f.v * q * 4.2; if (d < 0.8 || d === -1) { f.tx = 0; f.wait = rnd(3, 10); } return true;
  }
  // Catchers never stop walking their rounds. Far off and calm they think every fourth frame; hunting, always
  function farCatcher(k, dt, n) { if (k.mode !== "walk" || (k.x - P.x) ** 2 + (k.z - P.z) ** 2 < 3000) { k.acc = 0; return false; } k.acc = (k.acc || 0) + dt; if ((tickN + n) % 4 === 0) { const q = Math.min(0.1, k.acc); k.acc = 0; stepCatcher(k, q); } return true; }
  function stepFolk(f, dt) {
    const d = Math.hypot(P.x - f.x, P.z - f.z), dy = P.y - f.y; if (d > 48 && !(f.mad > 0)) return; f.talk = Math.max(0, f.talk - dt); f.act += dt; f.cool = Math.max(0, (f.cool || 0) - dt); f.mouth = Math.max(0, (f.mouth || 0) - dt); f.fist = (f.fist || 0) + ((f.warn > 0 || f.mad > 0 ? 1 : 0) - (f.fist || 0)) * Math.min(1, dt * 6);
    if (f.join > 0) { f.join -= dt; if (f.join <= 0) enrage(f, f.gen || 1); }
    if (f.kind === "sleeper") {
      if (f.awake > 0) { f.awake -= dt; if (d < 1.1 && f.awake > 1 && Math.abs(dy) < 1.4) toss(f); return; } if (d < 8 && Math.abs(dy) < 1.6) { if (Math.random() < dt * 0.22) Snd.fx("snore", clamp(1 - d / 8, 0.1, 0.8), pan(f)); if (P.noise > 3.4 && d < P.noise + 1 && R() < dt * f.temper * 1.7) enrage(f); } return;
    }
    if (f.mad > 0) { stepMad(f, d, dy, dt); return; }
    if (f.warn > 0) {                                                // on his feet, fists up, shouting. This is the moment to leave
      f.warn -= dt; f.v = 0; f.see = 1; f.bow = 0; f.toCat = 0; f.a += clamp(wrapPi(Math.atan2(P.x - f.x, P.z - f.z) - f.a), -dt * 6, dt * 6); f.vt = (f.vt || 0) - dt; if (f.vt < 0) { f.vt = 1.1 + R() * 0.7; speak(f, f.said ? "yell" : "warn"); f.said = 1; if (R() < 0.5) Snd.ruckus(0.28, pan(f)); P.noise = Math.max(P.noise, 5); }
      const gone = d > 5.2 || G.zone === "alley" || (f.place ?? -1) !== P.place; if (gone) f.left = (f.left || 0) + dt;
      if ((f.left || 0) > 0.7) { f.warn = 0; f.left = 0; f.said = 0; speak(f, "grumble"); f.stay = 1; f.cool = 5; if (f.hx !== undefined) { f.back = true; } } else if (f.warn <= 0) { f.said = 0; f.left = 0; enrage(f); } return;
    }
    if (f.back) { if (d > 34) { calm(f, true); return; } steer(f, f.hx, f.hz, 0, 1.1, dt, 4); f.ph += f.v * dt * 4.2; f.y += (Math.max(0, groundAt(f.x, f.z, f.y + 0.05, 0.35)) - f.y) * Math.min(1, dt * 10); if (Math.hypot(f.hx - f.x, f.hz - f.z) < 0.55 && f.y < 0.2) calm(f, true); return; }
    let fear = false; if (!f.inside) for (const k of catchers) if (Math.abs(k.y - f.y) < 2 && Math.hypot(k.x - f.x, k.z - f.z) < 7.5) fear = true;
    f.bow = (f.bow || 0) + ((fear ? 1 : 0) - (f.bow || 0)) * Math.min(1, dt * 3);
    // attention comes and goes: that rhythm is the player's window
    f.ht -= dt; if (f.ht < 0) { f.heed = !f.heed; f.ht = f.heed ? 3.5 + R() * 4 : 4 + R() * 6; if (f.kind === "keeper") f.ht = f.heed ? 6 + R() * 5 : 17 + R() * 7; }
    const close = d < (f.heed ? 3.6 : 1.5) && Math.abs(dy) < 1.4 && !P.dead, notice = close && G.zone !== "alley" && (!P.hid || d < 1.9) && (f.place ?? -1) === P.place && seeThrough(f.x, f.y + 1.1, f.z, P.x, P.y + 0.4, P.z);
    f.see = (f.see || 0) + ((notice && !fear ? 1 : 0) - (f.see || 0)) * Math.min(1, dt * 3); f.toCat = clamp(wrapPi(Math.atan2(P.x - f.x, P.z - f.z) - f.a), -1.2, 1.2);
    if (f.kind === "digger") {                                        // keeper of graves, friend of cats
      if (d < 3 && Math.abs(dy) < 1) { f.pet = (f.pet || 0) + dt; if (f.talk <= 0 && !G.msg) { f.talk = 30; say(MUTTER.digger[f.n = ((f.n || 0) + 1) % 2], 5); speak(f, "mutter"); } if (f.pet > 5 && G.lives < 9) { f.pet = 0; G.lives++; G.livesT = 4; Snd.fx("purr"); say("HE SCRATCHES HIM BEHIND THE EAR.", 3); } } else { f.pet = 0; if (Math.floor(f.act / 2.4) !== Math.floor((f.act - dt) / 2.4) && d < 18) Snd.fx("shovel", clamp(1 - d / 18, 0.05, 0.8), pan(f)); } f.v = 0; return;
    }
    // The longer he is watched from close by, the likelier it goes wrong
    f.stay = clamp((f.stay || 0) + (notice ? dt * (P.sneaking ? 0.5 : 1) * clamp(1.7 - d / 3.4, 0.5, 1.6) : -dt * 0.45), 0, 14);
    if (notice && !fear && f.cool <= 0 && G.mode === "play") {
      if (R() < dt * (0.25 + f.temper) * (0.006 + 0.03 * Math.pow(f.stay, 1.35)) * (f.inside ? 0.65 : 1) * (G.eat && f.kind === "keeper" ? 2.2 : 1)) { f.warn = 2.2 + R() * 1.7; f.vt = 0.15; f.said = 0; f.left = 0; stand(f); say(WARN[f.kind] || "GET OUT!", 2.6); return; }
      if (f.talk <= 0 && !G.msg) { const hot = f.stay > 2.6, l = MUTTER[f.kind] && f.kind !== "keeper" && MUTTER[f.kind][Math.floor(f.seed * 9) % MUTTER[f.kind].length]; if (l) { f.talk = hot ? 9 : 12; say(l, 3); speak(f, "mutter", hot ? 1.6 : 1); } }
    }
    if (f.kind === "keeper") {                                        // serves the far table, then comes back to his counter
      const x0 = f.hx - 5, z0 = f.hz - 1.9, A = [[f.hx, f.hz], [x0 + 9.3, z0 + 1.9], [x0 + 9.7, z0 + 4.6], [x0 + 10.6, z0 + 8.4]]; f.wp = clamp(f.wp ?? 0, 0, 3); const want = f.heed ? 0 : 3, q = A[f.wp]; if (Math.hypot(q[0] - f.x, q[1] - f.z) < 0.35) { if (f.wp !== want) f.wp += Math.sign(want - f.wp); else { f.v = 0; f.a += wrapPi((f.heed ? 0 : 0.6) - f.a) * Math.min(1, dt * 4); return; } } const n = A[f.wp]; moveTo(f, n[0], n[1], 1.15, dt, 5, 0.3); f.ph += f.v * dt * 4.2; return;
    }
    if (f.still) { f.v = 0; return; }
    if (fear || (notice && f.stay < 3)) { f.v = 0; return; }           // when a lamp passes, everyone studies the cobbles
    if (f.wait > 0) { f.wait -= dt; f.v = 0; if (Math.random() < dt * 0.06 && d < 12) if (f.kind === "drunk") speak(f, "hum"); else if (Math.random() < 0.5) speak(f, "mutter", 0.6); else Snd.fx("cough", clamp(1 - d / 12, 0.1, 0.6), pan(f)); return; }
    if (!f.tx) { for (let n = 0; n < 20; n++) { const i = f.hi + Math.round(rnd(-f.r, f.r)), j = f.hj + Math.round(rnd(-f.r, f.r)); if (pass.up(i, j) && at(i, j) !== "p") { f.tx = i * CS + rnd(2.4, 4.6); f.tz = j * CS + rnd(2.4, 4.6); break; } } f.nav = null; return; }
    f.navT = f.navT || 0; const q = navTo(f, pass.up, f.tx, f.tz, f.kind === "drunk" ? 0.6 : f.kind === "widow" ? 0.65 : 0.95, dt, 2); if (f.kind === "drunk") f.a += Math.sin(time * 1.7 + f.seed * 9) * dt * 0.8; f.ph += f.v * dt * 4.2;
    if (q < 0.8) { f.tx = 0; f.wait = rnd(3, 10); }
  }
  function stepMad(f, d, dy, dt) {
    f.mad -= dt; f.see = 1; f.bow = 0; f.toCat = 0; if (f.fuse > 0) { f.fuse -= dt; f.v = 0; f.a += clamp(wrapPi(Math.atan2(P.x - f.x, P.z - f.z) - f.a), -dt * 6, dt * 6); return; }
    const ally = alleyAt(P.x, P.z, P.y), grave = at(Math.floor(P.x / CS), Math.floor(P.z / CS)) === "g" && P.y < 2, sees = !ally && !grave && !P.dead && d < 14 && Math.abs(dy) < 3.2 && seeThrough(f.x, f.y + 1.2, f.z, P.x, P.y + 0.4, P.z);
    if (sees) { f.lost = 0; f.gx = P.x; f.gz = P.z; f.gy = P.y; } else { f.lost += dt; if (f.lost < 1.6 && !ally && !grave) { f.gx = P.x; f.gz = P.z; f.gy = P.y; } } if (f.gx === undefined) { f.gx = P.x; f.gz = P.z; f.gy = P.y; }
    if (f.mad <= 0 || f.lost > 4.5 || grave) { calm(f); speak(f, "grumble"); return; }
    steer(f, f.gx, f.gz, f.gy > 2.2 && placeOf(f.gx, f.gz, f.gy) < 0 ? 0 : f.gy, 3.4 + Math.min(0.6, f.temper * 0.3), dt, 6); f.ph += f.v * dt * 3.1; const g = groundAt(f.x, f.z, f.y + 0.05, 0.4); if (g > -2) f.y += (g - f.y) * Math.min(1, dt * 12);
    f.vt = (f.vt || 1) - dt; if (f.vt < 0) { f.vt = 0.9 + Math.random() * 1.6; speak(f, Math.random() < 0.16 ? "scream" : Math.random() < 0.4 ? "rage" : "yell"); if (Math.random() < 0.4) Snd.ruckus(clamp(0.7 - d / 24, 0.06, 0.5), pan(f)); } if (d < (dy > 0.6 ? 1.25 : 0.8) && dy < 1.5 && dy > -0.9) toss(f);
  }
  function stepCrow(c, dt) {
    const d = Math.hypot(P.x - c.x, P.z - c.z, P.y - c.y); if (d > 60 && !c.fly) return; c.t -= dt;
    if (c.fly > 0) { c.fly += dt / 2.6; const u = Math.min(1, c.fly), e = u * u * (3 - 2 * u); c.x = mixn(c.from[0], c.to[0], e); c.z = mixn(c.from[2], c.to[2], e); c.y = mixn(c.from[1], c.to[1], e) + Math.sin(u * Math.PI) * 4; c.a = Math.atan2(c.to[0] - c.from[0], c.to[2] - c.from[2]); if (u >= 1) { c.fly = 0; c.t = rnd(2, 6); } return; }
    if (d < (P.sneaking ? 1.3 : 3.2) || Math.random() < dt * 0.006) { const free = PERCH.filter((p) => !crows.some((q) => q !== c && Math.hypot((q.to || [q.x])[0] - p[0], ((q.to || [0, 0, q.z])[2]) - p[2]) < 0.6) && Math.hypot(p[0] - c.x, p[2] - c.z) > 4).sort((a, b) => Math.hypot(a[0] - c.x, a[2] - c.z) - Math.hypot(b[0] - c.x, b[2] - c.z)); const p = free[Math.floor(Math.random() * Math.min(4, free.length))]; if (p) { c.from = [c.x, c.y, c.z]; c.to = p; c.fly = 0.001; Snd.fx("crow", clamp(1 - d / 26, 0.05, 0.9), pan(c)); if (d < 4) P.noise = Math.max(P.noise, 6); } }
    else if (c.t < 0) { c.t = rnd(1.5, 5); c.a += rnd(-1, 1); if (Math.random() < 0.2 && d < 26) Snd.fx("crow", clamp(1 - d / 26, 0.05, 0.4), pan(c)); }
  }
  function stepRat(r, dt) {
    const d = Math.hypot(P.x - r.x, P.z - r.z); if (d > 40 || Math.abs(P.y - r.y) > 5) return; if (r.hid > 0) { r.hid -= dt; if (r.hid <= 0 && d < 6) r.hid = 2; return; }
    r.t -= dt; const scare = d < (P.sneaking ? 1.2 : 3) && Math.abs(P.y - r.y) < 1;
    if (scare && !r.flee) { r.flee = 1; Snd.fx("squeak", clamp(1 - d / 8, 0.1, 0.7), pan(r)); const a = Math.atan2(r.x - P.x, r.z - P.z) + rnd(-0.5, 0.5); r.tx = r.x + Math.sin(a) * 5; r.tz = r.z + Math.cos(a) * 5; r.t = 1.5; }
    if (r.t < 0) { if (r.flee) { r.flee = 0; r.hid = 9; r.x = r.hx; r.z = r.hz; return; } r.tx = r.hx + rnd(-2.4, 2.4); r.tz = r.hz + rnd(-2.4, 2.4); r.t = rnd(0.6, 3); }
    const dx = r.tx - r.x, dz = r.tz - r.z, q = Math.hypot(dx, dz), v = r.flee ? 4.6 : q > 0.2 ? 1.5 : 0; r.ang = v ? Math.atan2(dx, dz) : r.ang; r.v = v / 2; r.x += Math.sin(r.ang) * v * dt; r.z += Math.cos(r.ang) * v * dt; r.a = r.ang; pushOut(r, [[0, 0.16]], 0.1, 0.3);
  }
  function stepStray(s, dt) {
    const d = Math.hypot(P.x - s.x, P.z - s.z); if (d > 40) return; think(s.b, dt); s.t -= dt; if (s.t < 0) { s.act = s.act === "sit" ? (Math.random() < 0.6 ? "groom" : "loaf") : "sit"; s.t = rnd(3, 8); }
    s.paw += ((s.act === "groom" ? 1 : 0) - s.paw) * Math.min(1, dt * 4); s.loaf = (s.loaf || 0) + ((s.act === "loaf" ? 1 : 0) - (s.loaf || 0)) * Math.min(1, dt * 2); s.hy = clamp(-wrapPi(Math.atan2(P.x - s.x, P.z - s.z) - s.a), -1, 1) * (d < 9 ? 1 : 0);
    if (s.ans > 0) { s.ans -= dt; if (s.ans <= 0) { Snd.fx("meow", s.who === 1 ? 1.5 : 1.1, pan(s)); s.act = "sit"; s.t = 3; } }
  }
  const SEAT = (i) => [22.2 + (i % 2) * 0.7, 0, 49 + [-3.4, -2.6, 2.6, 3.4, -4.2][i]];
  function seatGhost(i) { const p = SEAT(i); ghosts.push({ x: p[0], z: p[2], y: topAtWorld(p[0], p[2]), a: Math.PI / 2, sit: 1, t: 99, i, ph: 0 }); }
  function stepGhost(g, dt) {
    g.t += dt; if (g.sit) return; if (g.t < 1.6) { g.y += dt * 0.35; return; }
    const a = Math.atan2(23 - g.x, 49 - g.z); g.a += wrapPi(a - g.a) * Math.min(1, dt * 4); g.x += Math.sin(g.a) * 4.4 * dt; g.z += Math.cos(g.a) * 4.4 * dt; g.y += (P.y > 2 ? 0.5 : 0.2) * dt; g.ph += dt * 13; if (Math.random() < dt * 16) parts.push({ x: g.x, y: g.y + 0.4, z: g.z, vx: 0, vy: 0.3, vz: 0, life: 0.8, c: pk("#62b4d2"), g: 0 });
    if (g.t > 6.5) { const p = SEAT(g.i); Object.assign(g, { x: p[0], z: p[2], y: topAtWorld(p[0], p[2]), a: Math.PI / 2, sit: 1 }); }
  }

  // ---------- Eating: sniff, tear, chew, lick, wash ----------
  function stepEat(dt) {
    const E = G.eat, f = E.f; E.t += dt; const t = E.t;
    const w = Math.atan2(f.x - P.x, f.z - P.z); P.a += wrapPi(w - P.a) * Math.min(1, dt * 6); const d = Math.hypot(f.x - P.x, f.z - P.z), want = DESIGNS[G.cat].len / 2 + DESIGNS[G.cat].head * 1.5 + 0.12; P.x += Math.sin(w) * (d - want) * Math.min(1, dt * 4); P.z += Math.cos(w) * (d - want) * Math.min(1, dt * 4); P.y = Math.max(P.y - dt * 2, groundUnder());
    const b = t > 1.1 && t < 6 ? (t - 1.1) % 0.95 : 0; E.chew = t < 1.1 ? Math.max(0, Math.sin(t * 9)) * 0.35 : t < 6 ? (b < 0.25 ? 0 : Math.sin((b - 0.25) * 18) * 0.5 + 0.6) : 0; E.tug = t > 1.1 && t < 6 ? Math.sin((t - 1.1) * 6.6) * 0.16 * (b < 0.4 ? 1 : 0.3) : 0;
    if (f.milk) { E.tug = 0; E.chew = t > 0.7 && t < 4.4 ? Math.max(0, Math.sin(t * 20)) * 0.3 + 0.35 : 0; if (t > 0.7 && t < 4.4) { f.k = (t - 0.7) / 3.7; if (Math.floor(t * 3.2) !== E.n) { E.n = Math.floor(t * 3.2); Snd.fx("lap"); } } if (t > 4.4) { f.got = true; f.k = 1; G.lives = Math.min(9, G.lives + 2); G.livesT = 4; P.stam = 1; P.tired = 0; G.eat = null; Snd.fx("purr"); say(f.memory, 5); store(); } return; }
    if (t > 1.1 && t < 6) { const n = Math.floor((t - 1.1) / 0.95); if (n !== E.n) { E.n = n; Snd.fx("bite"); for (let i = 0; i < 3; i++) parts.push({ x: f.x, y: f.y + 0.06, z: f.z, vx: rnd(-0.6, 0.6), vy: rnd(0.4, 1), vz: rnd(-0.6, 0.6), life: 0.35, c: pk("#8fd6d2"), g: 4 }); } f.k = clamp((t - 1.1) / 4.7, 0, 1); }
    if (t > 6.2 && !E.g) { E.g = true; f.got = true; G.fish++; G.lives = 9; G.mealsT = 9; G.livesT = 4; ghosts.push({ x: f.x, z: f.z, y: f.y, a: P.a + Math.PI, sit: 0, t: 0, i: fish.indexOf(f), ph: 0 }); Snd.fx("ghost"); say(f.memory, 8); sparkle(f.x, f.y + 0.3, f.z, pk("#62b4d2"), 16); store(); }
    if (t > 8.6) { G.eat = null; if (G.fish === MEALS) { say("FIVE SHADOWS SIT ON THE CHURCH STEPS. THE DOOR REMEMBERS.", 9); Snd.fx("open"); } else if (G.fish === 1) { setTimeout(() => G.mode === "play" && say("A SMALL GHOST, RUNNING WEST. TO THE CHURCH.", 6), 4500); } }
  }

  // ---------- Everything that happens around him ----------
  const pan = (o) => { const dx = o.x - cam.x, dz = o.z - cam.z, d = Math.hypot(dx, dz) || 1; return clamp((dx * cam.r[0] + dz * cam.r[2]) / d, -0.9, 0.9); };
  const DARKS = [[18, 6, 22, 10], [10, 9, 12, 12], [2, 11, 5, 15], [14, 13, 18, 17]];
  function zoneNow() {
    if (REGIONS[LV].deep) return "cata"; if (P.y < -2.2) return "sewer"; if (P.place >= 0 && places[P.place].home) return "home"; if (alleyAt(P.x, P.z, P.y)) return "alley"; for (const t of taverns) if (Math.abs(P.x - t.x) < 6.9 && Math.abs(P.z - t.z) < 6.9 && P.y < 3.2) return "tavern"; if (P.y > 3.4) return P.z > 133 ? "harbour" : "roof"; if (P.z > 119) return "harbour"; if (P.x < 28 && P.z > 28 && P.z < 70) return "church"; const i = P.x / CS, j = P.z / CS; for (const q of DARKS) if (i >= q[0] && i < q[2] && j >= q[1] && j < q[3]) return "dark"; return "street";
  }
  function area(name) { if (G.lastArea === name) return; G.lastArea = name; G.title = null; G.place = name; G.placeT = 4; }        // the small yellow line. A chapter is announced once
  let tickN = 0;
  function stepWorld(dt) {
    tickN++; setDoor();
    const near = (x, z, r) => (P.x - x) ** 2 + (P.z - z) ** 2 < r * r; P.place = LV ? -1 : placeOf(P.x, P.z, P.y); G.zone = zoneNow(); const W1 = { cata: 0.12, home: 0.06, alley: 1.2, roof: 1.5, harbour: 1.35, dark: 1.7, sewer: 0.15, tavern: 0.05, church: 1.15, street: 0.9 }[G.zone]; G.wz += (W1 - G.wz) * Math.min(1, dt); G.gloom += (({ home: 0.5, alley: 0.3, dark: 0.42, church: 0.85, roof: 1.1, street: 0.82, harbour: 0.95, tavern: 0.7 }[G.zone] || 0.8) - G.gloom) * Math.min(1, dt * 0.8);
    P.noise = Math.max(0, P.noise - dt * 12); const v = Math.hypot(P.vx, P.vz); if (!P.air && !P.rope) P.noise = Math.max(P.noise, P.sneaking || P.tired > 0 ? 0.4 : P.sprint ? 8 : v > 3 ? 5 : v > 1 ? 2.2 : 0); P.lit += (lightLevel(P.x, P.y + 0.3, P.z) * (G.zone === "alley" ? 0.2 : 1) - P.lit) * Math.min(1, dt * 4); P.hid = G.zone === "alley" || (P.lit < 0.24 && (P.sneaking || v < 0.3)); P.hidK += ((P.hid ? 1 : 0) - P.hidK) * Math.min(1, dt * 2.5);
    if (G.eat) stepEat(dt); else if (!P.air && !P.rope && !P.dead && P.stun <= 0 && !P.sprint && !folk.some((k) => k.mad > 0 && Math.hypot(k.x - P.x, k.z - P.z) < 3.5)) for (const f of fish) if (!f.got && near(f.x, f.z, 0.95) && Math.abs(P.y - f.y) < 0.4) { G.eat = { f, t: f.k > 0.02 && !f.milk ? 1.1 + f.k * 4.7 : 0, n: -1 }; G.place = f.name; G.placeT = 4; P.vx = P.vz = 0; P.press = false; Snd.fx("sniff"); if (P.place >= 0) for (const k of folk) if (k.place === P.place && k.kind !== "sleeper" && !f.milk) { const q = Math.hypot(k.x - P.x, k.z - P.z); if (k.heed && q < 5.5) { k.stay += 2; if (R() < (k.kind === "keeper" ? 0.7 : 0.16) * k.temper) { k.warn = 1.6 + R() * 1.4; k.vt = 0.3; k.said = 0; stand(k); } } } }
    checks.forEach((c, i) => { if (near(c.x, c.z, c.r || 1.9) && Math.abs(P.y - c.y) < 0.8) { if (G.check !== i || !c.lit) { if (!c.lit) { Snd.fx("soul"); sparkle(c.lx, c.ly + 0.6, c.lz, pk("#5ab8ff"), 16); G.lives = Math.min(9, G.lives + 1); } c.lit = true; G.check = i; store(); } } });
    if (G.t > 6 && !G.msg && !G.eat) for (const h of hints) if (!h.done && near(h.x, h.z, h.r) && Math.abs(P.y - h.y) < 1.6) { h.done = true; say(h.t, 6); break; }
    for (const r of rats) stepRat(r, dt); const here0 = LV; if ((here0 === 0 || P.y > -6) && WORLDS[0].built) { if (here0) useWorld(0); let fi = 0; for (const f of folk) { fi++; if (!farFolk(f, dt, fi)) stepFolk(f, dt); } for (const c of crows) stepCrow(c, dt); for (const s of strays) stepStray(s, dt); for (const g of ghosts) stepGhost(g, dt); stepTrail(dt); P.seen = 0; let ki = 0; for (const k of catchers) { ki++; if (!farCatcher(k, dt, ki)) stepCatcher(k, dt); if (Math.hypot(k.x - P.x, k.z - P.z) < 18) P.seen = Math.max(P.seen, k.mode === "chase" || k.mode === "wind" ? 1 : Math.max(k.see * 0.8, k.mode === "track" || k.mode === "search" ? 0.3 : 0)); } for (const f of folk) if (f.mad > 0) P.seen = Math.max(P.seen, 0.85);
    if (P.y < -3 && P.y > -12) for (const g of grates) { const u = ((time + g.ph) % 4.4) / 4.4, was = g.up; g.up = u < 0.6 ? (u > 0.45 ? 0.16 + Math.sin(time * 30) * 0.03 : 0) : u < 0.66 ? mixn(0.16, 1, (u - 0.6) / 0.06) : u < 0.84 ? 1 : 1 - (u - 0.84) / 0.16; const d = Math.hypot(P.x - g.x, P.z - g.z); if (was < 0.3 && g.up >= 0.3 && d < 10) Snd.fx("hand", clamp(1.1 - d / 10, 0.1, 1), pan(g)); if (g.up > 0.5 && d < 0.55 && P.y < SF + 0.8 && P.inv <= 0) die("hand"); }
    stepWhispers(dt); if (here0) useWorld(here0); } else P.seen = 0;
    // every meal gives itself away a little: a thread of smell rising from it
    if (LV === 0) for (const f of fish) if (!f.got && !f.milk && (f.x - P.x) ** 2 + (f.z - P.z) ** 2 < 400 && Math.abs(f.y - P.y) < 9 && Math.random() < dt * 7) parts.push({ x: f.x + rnd(-0.12, 0.12), y: f.y + 0.12, z: f.z + rnd(-0.12, 0.12), vx: rnd(-0.1, 0.1), vy: rnd(0.25, 0.5), vz: rnd(-0.1, 0.1), life: rnd(0.9, 1.9), c: pk("#6fb9b4"), g: -0.05 });
    // sniffing the air: a pale ribbon drifts toward the nearest meal
    if (G.sniff > 0) { G.sniff -= dt; if (Math.random() < dt * 34) { let b = null, bd = 1e9; for (const f of fish) if (!f.got && !f.milk) { const d = Math.hypot(f.x - P.x, f.z - P.z); if (d < bd) { bd = d; b = f; } } const T = b ? [b.x, b.y, b.z] : G.zone === "cata" ? (P.y < CF - 3 ? [27, RF + 1, 141.7] : [COURT.x, CF + 2, COURT.z]) : [22, 1, 49], a = Math.atan2(T[0] - P.x, T[2] - P.z), up = clamp((T[1] - P.y) * 0.16, -0.5, 0.9); wisps.push({ x: P.x + Math.sin(a) * 0.6, y: P.y + 0.5, z: P.z + Math.cos(a) * 0.6, a, up, t: 0, s: rnd(0, 6) }); } }
    for (let i = wisps.length - 1; i >= 0; i--) { const w = wisps[i]; w.t += dt; w.x += Math.sin(w.a + Math.sin(w.t * 3 + w.s) * 0.7) * 3 * dt; w.z += Math.cos(w.a + Math.sin(w.t * 3 + w.s) * 0.7) * 3 * dt; w.y += (w.up + Math.sin(w.t * 4 + w.s) * 0.3) * dt; if (w.t > 2.6) wisps.splice(i, 1); }
    if (LV === 0) for (const s of smokes) if ((s[0] - P.x) ** 2 + (s[2] - P.z) ** 2 < 500 && Math.random() < dt * 2.2) parts.push({ x: s[0], y: s[1], z: s[2], vx: rnd(0.2, 0.5) + windAt(), vy: rnd(0.5, 0.9), vz: rnd(-0.2, 0.2), life: 2, c: UI.dim, g: -0.1 });
    // No gate, no curtain: he walks down, and somewhere on the second step the one map hands him to the other. Both know the floor he stands on
    if (LV === 0) { if (doorOpen() && P.x < 19.1 && P.x > 14 && Math.abs(P.z - 49) < 2 && P.y < 1.5 && !P.dead) { useWorld(1); P.place = -1; G.zone = "cata"; area("THE CATACOMBS"); } }
    else if (LV === CAT) { stepRiddler(dt); stepBusts(dt); stepCinder(dt); stepGraves(dt); const cd = Math.hypot(P.x - COURT.x, P.z - COURT.z); if (P.x > 19.8 && P.x < 34 && P.y > -1 && !P.dead) { stepBuild(LON, true); useWorld(0); area("OLD LONDON"); } else if (P.y < CF + 2 && hers(Math.floor(P.x / KS), Math.floor(P.z / KS))) area("CINDER'S ROOM"); else if (TEST_REGION && P.x > 168.2 && !P.dead) { stepBuild(TST, true); useWorld(TST); } else if (cd < 14.8) area("THE RIDDLER'S CHAMBER"); else if (G.lastArea === "OLD LONDON" || (G.lastArea === "CINDER'S ROOM" && Math.hypot(P.x - 56, P.z - 66.5) > 12) || (G.lastArea === "THE RIDDLER'S CHAMBER" && cd > 30)) G.lastArea = "THE CATACOMBS"; }
    else if (P.x < 167.8 && !P.dead) { stepBuild(CAT, true); useWorld(CAT); }       // the test vault: back through the gate
    if (LV === CAT) stepTom(dt); streamRegions();
  }
  function sniffKey() { if (G.grave && !G.eat) { openGrave(G.grave); return; } if (G.sniff <= 0 && !G.eat) { G.sniff = 1.7; Snd.fx("sniff"); } }
  function meowKey() { const toTom = LV === CAT && TOM.st > 0 && Math.hypot(TOM.x - P.x, TOM.z - P.z) < (TOM.st === 1 ? 10 : 3.5); if (G.zone === "cata" && !(toTom && TOM.st > 1)) askRiddler(); for (const f of folk) if (f.kind !== "digger" && f.kind !== "sleeper" && !(f.mad > 0) && f.place >= 0 && Math.hypot(f.x - P.x, f.z - P.z) < 13 && R() < 0.16 * f.temper) { f.cool = 0; f.join = 0.3 + R(); f.gen = 0; }      // shouting at the door of a tavern is a fine way to empty it
    Snd.fx("meow", [1, 1.45, 0.8][G.cat]); P.noise = 15; if (LV === CAT) { if (toTom) TOM.ans = 0.8; if (Math.hypot(cinder.x - P.x, cinder.z - P.z) < 6) cinder.heard += 8; } for (const s of strays) if (Math.hypot(s.x - P.x, s.z - P.z) < 16) s.ans = rnd(0.7, 1.5); }

  // ---------- Camera ----------
  const blocked = (x, y, z) => { for (const s of solidsAt(x, z)) if (x > s.x0 - 0.13 && x < s.x1 + 0.13 && z > s.z0 - 0.13 && z < s.z1 + 0.13 && y > s.y0 - 0.13 && y < topAt(s, clamp(x, s.x0, s.x1), clamp(z, s.z0, s.z1)) + 0.13) return true; return false; };
  function stepCam(dt) {
    C.free -= dt; const v = Math.hypot(P.vx, P.vz), aim = P.charge > 0 ? 1 : 0;
    if (C.free <= 0 && v > 0.4 && !G.eat && !aim) { const e = wrapPi(P.a - C.a), k = P.rope ? 2.4 : Math.abs(e) > 2.5 ? 0 : 1.15; C.a += e * Math.min(1, dt * k); }
    C.a += (inp.orbit || 0) * dt * 2.2; if (inp.orbit) C.free = 0.8;
    C.ov += ((G.eat ? 1 : 0) - C.ov) * Math.min(1, dt * 1.8); C.y += (P.y - C.y) * Math.min(1, dt * (P.air ? 3.5 : 7)); if (P.y < C.y - 1.4) C.y = P.y + 1.4; C.lk = (C.lk || 0) + (aim - (C.lk || 0)) * Math.min(1, dt * 3);
    const ov = C.ov * C.ov * (3 - 2 * C.ov), yaw = C.a + wrapPi(P.a + 2.35 - C.a) * ov, pit = mixn(C.pitch, 0.2, ov) + C.lk * 0.06, ty = C.y + mixn(0.78, 0.36, ov) + C.lk * 0.18, far = mixn(C.dist, 2.0, ov) + C.lk * 0.5 + clamp(v - 3, 0, 4) * 0.12;
    const cp = Math.cos(pit), sp = Math.sin(pit), bx = -Math.sin(yaw) * cp, bz = -Math.cos(yaw) * cp, px = P.x + Math.sin(P.a) * 0.45 * ov, pz = P.z + Math.cos(P.a) * 0.45 * ov; let d = 0.3;
    for (; d < far; d += 0.12) if (blocked(px + bx * d, ty + sp * d, pz + bz * d)) { d -= 0.14; break; }
    d = clamp(d, 0.45, far); C.d = d < C.d ? C.d + (d - C.d) * Math.min(1, dt * 14) : C.d + (d - C.d) * Math.min(1, dt * 2.2); if (d < C.d - 0.5) C.d = d + 0.2;
    const sh = G.shake > 0 ? G.shake * 0.1 : 0; C.foc = (C.foc || 205) + (205 - P.spK * 36 - (C.foc || 205)) * Math.min(1, dt * 5); setCam(px + bx * C.d + rnd(-sh, sh), ty + sp * C.d + rnd(-sh, sh), pz + bz * C.d, yaw, pit * 0.82, C.foc);
  }

  // ---------- Cat animation from movement: everything eases, nothing snaps ----------
  const LOOK = DESIGNS.map((D) => { const p = buildPose(D, { t: 0, phase: 0, wind: 0, hy: 0, hp: 0 }); return { nose: p.o[2] + p.s * 1.0 }; });
  const brain = DESIGNS.map((_, i) => ({ blink: 0, next: 1.5 + i * 1.3, ear: 0, earNext: 2 + i, hy: 0, hp: 0, act: "sit", t: 1 + i * 2, sit: 1, paw: 0, stretch: 0, hop: 0, yaw: 0 }));
  function think(b, dt) { b.next -= dt; b.earNext -= dt; if (b.next < 0) { b.next = 2 + Math.random() * 3.5; b.slow = Math.random() < 0.35 ? 0.5 : 0.16; } const w = b.slow || 0.16; b.blink = b.next < w ? 1 - Math.abs(b.next - w / 2) / (w / 2) : 0; if (b.earNext < 0) b.earNext = 2.5 + Math.random() * 4; b.ear = b.earNext < 0.35 ? Math.abs(Math.sin(b.earNext * 18)) * 0.8 : 0; }
  function animate(dt) {
    const v = P.rope ? P.sp : Math.hypot(P.vx, P.vz), D = DESIGNS[G.cat], ease = (k, to, r) => { P[k] += (to - P[k]) * (1 - Math.exp(-dt * r)); }, aim = P.press && P.hold > 0.07 && !P.air;
    ease("amp", P.air ? 0 : clamp(v / 1.1, 0, 1), P.air ? 9 : 7); ease("run", clamp((v - 1.35) / 2.5, 0, 1), 4.5); ease("spK", P.sprint && v > 4.2 ? 1 : 0, 7); ease("tiredK", P.tired > 0.3 ? 1 : 0, 5); ease("airK", P.air ? 1 : 0, P.air ? 11 : 13);
    P.landV += (-P.land * 190 - P.landV * 19) * dt; P.land += P.landV * dt; P.land = clamp(P.land, -0.9, 0.35);       // landing is a damped spring, like soft knees
    ease("crouch", clamp((aim ? 0.75 + P.charge * 0.25 : 0) + (P.sneaking && !P.air ? 0.62 : 0) + P.tiredK * 0.4 + (P.rope ? 0.25 : 0), 0, 1), aim ? 11 : 6); ease("wig", P.charge > 0.12 ? 1 : 0, 8); P.tuckT = Math.max(0, (P.tuckT || 0) - dt); ease("tuck", P.tuckT > 0.08 ? 1 : 0, 12);
    ease("bend", clamp(-(P.turn || 0) * 0.14, -0.5, 0.5) * (P.air ? 0.5 : 1), 6); P.la += wrapPi(P.a - P.la) * (1 - Math.exp(-dt * 3)); P.tl = clamp(wrapPi(P.a - P.la) * 0.9, -1, 1); ease("tv", clamp((P.air ? P.vy : 0) / 5, -1, 1), 5); ease("eat", G.eat && G.eat.t > 0.35 && G.eat.t < 6.1 ? 1 : 0, 4);
    const st = D.leg * (0.8 + P.run * 0.9 + P.spK * 0.75) / (0.64 - P.run * 0.22), o = P.ph; P.ph += (v / st) * Math.PI * 2 * dt * (1 - P.run * 0.34 * (1 - P.spK * 0.75));
    { const vy = clamp(P.vy / 4.5, -1, 1);                       // a sound for each paw as the drawing puts it down (pawY, p1), at its moment within the frame
      for (let f = 0; f < 4; f++) { const h = pawY(D.leg, f, P.ph, P.run, P.amp, P.airK, vy, P.tuck), h0 = PAWH[f]; PAWUP[f] = Math.max(PAWUP[f], h);
        if (h0 > 0.001 && h <= 0.001) { if (PAWUP[f] > 0.015 && !P.air && P.amp > 0.15) Snd.fxAt("step", (P.sneaking ? 0.3 : 0.62 + P.run * 0.25 + P.spK * 0.35) * (f < 2 ? 1 : 0.8) * Math.min(1, P.amp * 1.3), (0.001 - h) / (h0 - h) * dt); PAWUP[f] = 0; }
        PAWH[f] = h; } }
    if (P.tiredK > 0.1) { const r = PANT_RATE / (Math.PI * 2), a = (time - dt) * r - 0.25, b = time * r - 0.25; if (Math.floor(b) > Math.floor(a) || (!P.panting && Math.sin(time * PANT_RATE) > 0.7 && Math.cos(time * PANT_RATE) < 0)) Snd.fxAt("pant", Math.min(1, P.tiredK * 1.1), Math.floor(b) > Math.floor(a) ? (b - Math.floor(b)) / r : 0); } P.panting = P.tiredK > 0.1;   // (the first breath can begin already full)       // one breath out each time the chest is fullest
    const wash = G.eat && G.eat.t > 6.1; P.idle = v < 0.15 && !P.air && !P.rope && !G.eat && !P.press ? P.idle + dt : 0; ease("sit", P.idle > 5 || wash ? 1 : 0, P.idle > 5 || wash ? 2.6 : 6); ease("paw", wash || (P.idle > 9 && P.idle < 24 && P.idle % 9 < 3.4) ? 1 : 0, 4); ease("loaf", P.idle > 26 ? 1 : 0, 1.6); if (P.idle > 14 && Math.random() < dt * 0.12) Snd.fx("purr");
    if (!P.air && Math.random() < dt * (P.tired > 0 ? 4 : 0.5) && G.zone !== "tavern" && G.zone !== "home" && (P.amp < 0.6 || P.tired > 0)) { const n = [P.x + Math.sin(P.a) * 0.7, P.y + 0.6, P.z + Math.cos(P.a) * 0.7]; for (let i = 0; i < 3; i++) parts.push({ x: n[0], y: n[1], z: n[2], vx: Math.sin(P.a) * 0.3 + rnd(-0.1, 0.1), vy: rnd(0.1, 0.25), vz: Math.cos(P.a) * 0.3 + rnd(-0.1, 0.1), life: rnd(0.4, 0.8), c: UI.dim, g: 0 }); }
  }
  function catState() {
    const b = brain[G.cat], E = G.eat; let e = clamp(wrapPi(C.a + Math.sin(time * 0.5) * 0.7 - P.a), -0.8, 0.8) * clamp(P.idle, 0, 1); let hk = null; for (const k of catchers) { const d = Math.hypot(k.x - P.x, k.z - P.z); if (d < 13 && Math.abs(k.y - P.y) < 4) hk = k; } if (hk && !E) e = clamp(wrapPi(Math.atan2(hk.x - P.x, hk.z - P.z) - P.a), -1, 1) * 0.8;       // he never stops watching a catcher
    P.hy = (P.hy || 0) + (-e + clamp(-(P.turn || 0) * 0.1, -0.4, 0.4) - (P.hy || 0)) * 0.12;
    return { sit: smooth(0, 1, P.sit), t: time, phase: P.ph, wind: windAt(), hy: E ? (E.tug || 0) : P.hy, hp: mixn(P.air ? clamp(P.vy * 0.04, -0.3, 0.25) : -0.04 - P.paw * 0.25 + P.crouch * 0.08, -0.72, P.eat) - (E && E.t > 6.1 ? 0.1 : 0), blink: Math.max(b.blink, P.eat * 0.55, P.loaf * 0.7, P.paw * 0.7), ear: Math.max(b.ear, hk && hk.mode === "chase" ? 0.9 : 0, P.spK * 0.95, P.tiredK * 0.5, P.eat * 0.35), amp: P.amp, run: P.run, air: P.airK, vy: clamp(P.vy / 4.5, -1, 1), crouch: clamp(P.crouch - P.land, 0, 1), rope: P.rope ? 1 : 0, roll: P.rope ? -P.lean * 0.5 : P.tuck * Math.sin(time * 14) * 0.12, paw: P.paw, wig: P.wig, bend: P.bend, tl: P.tl, tv: P.tv, tuck: P.tuck, eat: smooth(0, 1, P.eat), chew: E ? E.chew : 0, loaf: P.loaf, sprint: P.spK, tired: P.tiredK };
  }

  // =====================================================================
  //  THE RIDDLER. A skull that has been waiting on the mark in the round court.
  //  Head: "PSX Bone Skull" by Luke Stark (starkcrafts.itch.io), all credit to
  //  him. Repacked by tools/obj2dos.py: 69 points as signed bytes, 118 triangles,
  //  a 128 x 128 skin in seven tones, two pixels to the letter.
  // =====================================================================
  const SKULL = { jaw: 55, p: "Jb4uOk1DNN6+O1q5AOOmAHCzALZ0AF5YRTCkACFyAD6KPQGqAP52AAGRN8zoQ2P+AH8LANb6TR8LTe8KGLJqK1lSKXUGLNpEIA1WKyFpPBBUR+RRHdphAO1vAOcSFu0UKO0OAAxr274uxk1DzN6+xVq5uzCkwwGqyczovWP+sx8Ls+8K6LJq1VlS13UG1NpE4A1W1SFpxBBUueRR49ph6u0U2O0ONqUQAIFoNuk4FYJjJcYxFbhqALZxPekAyqUQyuk464Jj28Yx67hqw+kA",
    t: "BkoOOwU7KxMaCBcZPTg2LTUxPEpOQDxBERUGAwYWEBsuIBsjTSxNOA5KGTs7KC0rRCFHFihKPwFGCSU7PDsQKwY4DzgGHEs7NjgcKwYhBiYlMyQ4LywhNBtKEX4GZAV+MmI+dk5XLAFBKhMFEWQzUE9K",
    f: "BAALAQICEgMBBBoFEQYgBx8IEAkVChYLGQwHDQkOGA8ZDAkOExAaBRsRAhIRBgQTDRQIFQsBDhYTECAXAhgTEA4WCxkSAxMQBRoQCRYLAxsSAwgcAx0WCw8eHB8GIBQhCQ4hIhgPAQQZDBoFFgsBIw8eEQYfCB4kHB8XJRsRGxEXJRMQGxEYDxwfGA8aBRkMGA8MJhwfHSccHwwmHiQUKAYpHwgAKhQoIBcXJQArCiwDHQgVFyUUIQArOi09LjgvOzA6LTcxPjI7MDcxBAAnAQ0UKgMjBCkzEQY2Byg0LQoQCS4LMQwHDS01MA8JDjEMKxAyBSoDEQYkEgQTDRQmFQosKBY2FysQJBgrECcZJxkqAyYcBRouCxAJKgMlGyYcJR0uCwUaBiA0HywhCQ4wDyEiMQwjBDIFIyMuCykeEQYeJDUINB8zES8lMxErEC8lMxEwDzIFMA8xDDIFMA8MJiEiHScMJjQfHiQsKDUINQgiKjYHNhcvJSsQCiwlHQUaLCEvJSIrQS09LkM2QS1CMD8xRDJCMEA3BAANFAsBEgMPMwEEEQYONCAHEAkHOBUKGQwVNQcNExASAxoFAhIONBEGDRQKLAgVAhgLGRMQCxkIHBIDAxsPMxIDAx0FGhYLHB8dJwYgAQQVNRkMFgsVCgEjGxEaBRgPGA8hIgwmHiQfCBQoHwggBwAqIBcTEBclCiwFGgMdFyUcHxQhOi08Nj0uOzA8NjotPjI5NzswBAAkAicBKgMyBSMEEQY1CDYHLQoHOBAJMQwJDgcNKxAzETIFEQYoNCQSDRQnASYVJBgoFisQJxkrECoDKgMpMyUbJR0pHi4LBiAdJzQfMQwtNSMEIyMtCi4LMxE0HzAPMA80HwwmHiQGKSwoNQgsKCIqNhciKy8lCiwmFSUdLCE0Hy8lQS04Lz0uQS1DNkIwRDI/MUIw",
    tex: "/9ttttttttttttttttttttttttttttklttttttttttttskktttttttttbu3+tttt/9tttttttttttttttttttttttttttkkkttttttttttttkaTbkklttttsTm221ttl/9tttttttttttttttttlttttttttkkkkltttttttkltsjaSSSSbklttsaTu31tsc/9tttttttttttttttttlttttttttkkkkktttttttkkjcjSSSSSSTbktskjl/1saS/9ttttttttttttttttttttsktttskkkkklttttttjbSTbSSSSSSSbbltskl2tjbS/9tttttttttttttttsttttkkkltskkkkkkttttttbaSTbSSSSSSSbbdt2tttkjbS/9kttttttsltttttttttkkkkkkkkkkkkkkltttttjbSSaSSSSSSSSTct22ttkjbT/9kltttttskkkttttttlkkkkkkkkkkkkkkktttttjbaSbSSSSSSSSSbt22tskbbS/9kktttttkkkkltttskkkkkkkkkkkkkkkkklttttjbaSaSSSSSSSSSTl21tskjbS/9kkttttskkklttskkjckkkjbkkkkkkkkkkkttttbbbSaSbbbbSSSSSd22ttkkbb/9kkkklkkkkklskkkkbbbbbcbbbkkkkkkkkkttttkjSSaSTbbkjaSSSd221ttkbb/9kkkkkkkkkktskkkkbbbbkbbbbckkkkkkkkttttkkjTjSSSSbbaSSSd2221tkkb/9kkkkkkkkkktkjcjkbbbbbbkbbckkkkkkkkttttkkkjaSSSSSSSSSSc2221tkkb/9kkkkkkkkkkkkcjkkbbbbbbckjckkkkkkklttttkkbSaSSSSSSaSSTc2221tskb/9kkkkkkkkkkkkkkkbbbbbbbbckkkkkkkskkttttkkbaSSSSSSSTbSSTl21tttkb/9kkkktttskkkkkkjbbbcjbbbbkkkkkkkkkkttttkkjaSSSaSSSSSbaTk22tttkb/9ttttttttkkkkkkkjbbkkkbbbkkkkkkkkkkttttkkjaaSTSbbbbbSTc22221tkb/9tt2221ttskkkkbckkkkkkjbbckkkkkkkkkltttkkjbaSSSabbbbbbd22221tkb/92222222ttkkkjbkkkkltskbbbbkkkkkkkkltttkkjbaSTSSTbbbTbdtu22ttkc/922222221tkkkjbkkkklskkkbbjkkkkkkkkltttkkjbaSTaSSbbbSScltttttkk/91ttttu22tskcbbjckkkkkkkcTbckkkkkkkltttkkkbbSbbaSbbbaaTktttttkk/9ttkkklu221skjbbkkbbkkkkjkbkkkkkkkkltttskkbbSbbbbTbbbbTltttttkk/9ttkjiKSm21skjTbbbbckkkkjckckkkkkkklttttkkbbTbbbbTbbbbTltttttkk/9ktkbSSSSm1tkbbbbbbbkkkkjbkrkktkkkslttttkkbbbbbbbTbbbbcttu1ttkk/9kkkiSSSRMutkjbbbbbbckkkjbktkkkklkkltttttkbbbbbbbbbbbbctt22ttkk/9kklaSSSRKmtkjbbckcbbckkkkktskkkttttttttskbbbbbbjbbbbbctt221tkk/9tt1SaSSRJlttkbbbcjbbbckkksktlttttttttttkaaSSbbSckbbbbcttt21tsk/9t2sabSSSRdu1sjcbbjbbckcltkktklttttttttkjTaaSUkkkjbbbbcsltuttsk/9ttrbbaRKRVt1tkbbbkbbckkttkkt1tttttttttkltskbkkbckkkbSdttttttsk/9t20aTbSJRM22ttjbbcjbktt2skltttkttttttttttsktkkbkkkkbbctttu1tkc/9221jTbaRJN222skjbbkcku21kklttslttttttttttkkkkkkkkkkbadttttttkk/9222kkbbbSm2222222221tu2jcltttttttttttttttkkkkkkkkkkbactttttskk/92220kkkjb222222222tt21SSTttt21ttltttttttskkkkkklskkjaUtttttttk/9RM22kkkkmu222222tjbclzSSSltt21ttttttttkkjbkkkktttkkjaTkkkktttk/9aRu20kklsl22222tbTcidrciSctu21ttttttttkkkjbckklttkkbSSTblttttk/9jaW1u1usbkt222tjbabRSbk0bklt21ttttttttstttbckkkttttsjckkkttutk/9jbV0kckbcklu1tcjbSSSTck32sktu0ltttttttkkskttttt21tttsktltt21tk/9bjbtkjaSbbbksutsSSSTckbd1jtttkltttttttkksjktu2tu1tskkltttu21tk/9jkZtkjaSbSSU22tsaSSTkbaUtaltscttttttttu0kjckt2ttttskbkkkkl2ttk/9jkZukjcaTST221tsbaSTkbaV1Sltkttttttttttutjbkl22sltskbcjbkttttk/9jkaeskkbSSe2221tjbSbkjbW7SUklttttttttttt1jbklu11klkkbcjacltttk/9jkiW1kkbSbm2222tkjackkjebSTktjkjctttttkktjbkkttttkkbbbbSTcl2tk/9jkiO1tkkbTm22221skkctkjaSTlsSSbbScltttkkl1bcjkltttkbbcttu2222t/9rkjN1tkkkcm2/222tskktskkttkaSSbSSblttttkkttbaSbkltsbctttu3+21t/9rkkW2utskkt///221tlkt391stkaSTbSckltttttsklsaSbctttsltttsl22tk/9rkku2221ttt2//+22ttku311ssiSbkkaTkttttkltrclsablttskkkklkku1sk/9usm2u222tt223//+2tttu3k+sjTbltkjScklttkkktsklskktttkkkktkklskk/92222222212223//+2ttlluk+tjbckt1ttckktttsjkskkkkklttlkkkkbSctkk/92//22+2223/////921kkttu221tkl23u1kkkttklujcjckkkkttkkjkkkklltk/923//2/223+u////0+rkstl3/21sktttltskkkljbkurcckkklttkjctkkkt1sk/922/+92221vc23//01rkskbrdttu1tttSV1jckl2skkuTkbbbkkkjSckktu21kb/9tlu39/n9/37/2//9bzjciLbdtt2slsiSStkkklu2kktrct2sbcjcljbktu2ttk/9sn+/////////93/9jSSScakltt2sTTbaSWskklkt1kttcku/2ttkrbclsl1tsk/92//////////3/3/saaSckjlttu20bcbjaVskklklt1ttqbku1ttjakaTbcttkb/92////3/2122+/2ttrbbckjt211ttskkkbVtkklkklu0lsjSckkkkkbSSaTkttt/9m////3+t1221tttsrbcktku32tttlttkjctsklkkkt2ktkaSbbkjbabbTcl21t/9l/+k129l1ltttttiVskkkkm21kktttttsktkttbbkl21lskcttbbbkbbcu22tk/9t22ktt1ttttttttsVtsklku21kktttttskttttsbbcu21tkkktsbUcbTlu22sk/9ttttttktttttttttttttttttklttttttttttttkltju2221kkkkscbkkklttsk/9tttuktkkttttttttttttttkkkkkkkltkkkkkttkkltu21222220jctsjclltjb/9ttttstkkttttttttttttttskkkktktttslklttu2t1t21ttu1u222tsjTkkctt/9ttttttsltttttttttttttttskskltttttttttttttt1ttttt1tt2utsjSScttb/9slttsltttttttttttttttttttttkktttttttttkkktujbbkkttttttjbkkklst/9ttttt1tttttttttttttttttttttskkttttttstttstt220aSTblrbk2tkbkktk/9tlttttlttttttttttttttttttttsktttttttttu20ltttkkl2222tttskkkt1k/9tlslttstttttttttttttttttttttttttttttstttucttrbl22222tkkkkkklst/9lstlttsltttttttkkltttttttttttttttttsklttt0lkd21tkkl2221kkkkktt/9kslstttcttttttkkkltttttttttttttttsklstkklusbttskbcku1su1klkutt/9kkkkkttskksskkkkkkttttttttttttttttttttbTct2u1kkjcjkttsltttu2tk/9kkkkkltskkkkskkkkktttttttttttkltttttttaSTlu1tsbbjaTkckckkctsjc/9kjckkkttkkktskkkkktttttttttttskkttttttbSScu1tsbbaSSSSSSbbTkjbc/9kjckkkttskkltkkkkklttttttttttskkttttttkaSTttlsaSaSSSSSSSSSSjbk/9kkkklkttsktttskkkkltttttttttttkkttttttsiSSTTkkSSSSScaSSSSSSbct/9kkkkltltskkklklkkkktttttttttstkkklttttsrSSSTkkaTTSStqSSSSSTckt/9tsksksltsbckkkkkkkskkkkkltttttskkkkltttttttttttttttttttttttttt/9tskkkslttkcklttklkstjkksltttttskkkkkttu22222222222222222222222////////////////////////////////////////////////////////////////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAuAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAttu4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtttoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtttoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtttvAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtttuAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtttmAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAttttAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtttt4AAAAA4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAttttwAAAAGl3AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlttt3AAAA8km4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAltttuAAAAkkloAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGltttt3AAFkklvAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGkklskt22skkltAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkkkkklttkkkluAAAAAAAAAAAH///4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkkkklttskkkcoAAAAAAAAAAA/////4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGkkkttttskkjcAAAAAAAAAAA///////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEkkkktttskkbfAAAAAAAAAAA///////4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADkkkktttskjb4AAAAAAAAAAH//AAA//4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEkkkkttttsbeAAAAAAAAAAAH/4AAAH//AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEkkklttttkboAAAAAAAAAAA//AAAAA//AAAAAAAAAAAAAAAAAAAAAAAAAAAAHA//kkkklttttsbAAAAAAAAAAAA//AAAAA//AAAAAAAAAH///3/H/AAAAAAAAA4A///+kkkklttttsnAAAAAAAAAAAA//AAAAAH/4AAAAAAAAF2233/////4HH/A///+3/20kkkkktttts4AAAAAAAAAAAA//AAAAAH/4AAAAAAAAFu222223+2///////22222kkkkkklttttAAAAAAAAAAAAA//AAAAA//AAAAAAAAAEu12u2u222+///+3+21220kkkkkkkkklkAAAAAAAAAAAAA//4AAAA//AAAAAAAAAEl1ut2u2t223/+1222221skkkkkkkkklmAAAAAAAAAAAAAH/4AAAH//AAAAAAAAA211ut2t21212220u22221skkkkkkkkklnAAAAAAAAAAAAAH//AAA//4AAAAAAAAAkkktktsu1u1u22222222tkkkkkkkckkloAAAAAAAAAAAAAA///////4AAAAAAAAAjkjkktt2tut21tu2222tskkkkkkkbcktoAAAAAAAAAAAAAAH//////AAAAAAAAAAtkkkktslsttttt22222tskkkkkkjbckt4AAAAAAAAAAAAAAA/////AAAAAAAAAAAttskklkksttttt22221tskkkkkkkkkktAAAAAAAAAAAAAAAAA///4AAAAAAAAAAA21ttstsktttttt1u22tttkkkkkkkkkkvAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAu1ttsttttttttttt22tttkkkkkkkkkkgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA22tttttttttttttt2tttttkkkkkkkkk4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA221tttttttltttt2ttttttttkkkkkkkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAt22tttttttlttttttttttttttkkkkkfAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtu2ttttttu1ttttttttttttttskkkjYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAttuttutttttttttttttttttttttska4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtttttu1ttttttttttttu21tttttkaWAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtttttu2tttttttttttttt221ttjST4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAltkttu1ttttttttskklttt1tsjad4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAttkltu2tttttttskkkkkkkkklvAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAltkktt2t22tttskkkkbckl3AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAktkkktttttttkbbaSbbuAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAklskjkkskkjbSSSTuAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASTbaSSbbbSSSSmAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASSSSSSSSSSl4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGaSSSSSSd4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" };
  const RID = { x: COURT.x, z: COURT.z, y: 0, a: -Math.PI / 2, glow: 0, up: 0, state: "sleep", t: 0, yaw: 0, pitch: 0.3, roll: 0, vy: 0, vp: 0, vr: 0, jaw: 0, jt: 0, talk: 0, lunge: 0, spin: 0, bored: 9, gone: 0, n: 0, met: false, beat: 0, smoke: [] };
  const SK = (() => {
    const raw = (s) => { const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }, p = new Int8Array(raw(SKULL.p).buffer), t = raw(SKULL.t), f = raw(SKULL.f), A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", tex = new Uint8Array(128 * 128);
    for (let i = 0; i < SKULL.tex.length; i++) { const v = A.indexOf(SKULL.tex[i]); tex[i * 2] = v >> 3; tex[i * 2 + 1] = v & 7; }
    const n = p.length / 3, tris = []; for (let i = 0; i < f.length; i += 6) tris.push([0, 2, 4].map((k) => [f[i + k], t[f[i + k + 1] * 2], t[f[i + k + 1] * 2 + 1]]));
    let hy = -999, hz = 999; for (let i = SKULL.jaw; i < n; i++) { hy = Math.max(hy, p[i * 3 + 1]); hz = Math.min(hz, p[i * 3 + 2]); }          // the hinge: top and back of the jaw
    return { p, n, tris, tex, hy: hy / 127, hz: hz / 127, w: new Float32Array(n * 3), s: Array.from({ length: n }, () => [0, 0, 0]) };
  })();
  const RIDDLES = ["I HAVE A BED AND NEVER SLEEP, A MOUTH AND NEVER EAT. YOU JUMPED ME ON YOUR WAY HERE.", "THE MORE OF ME THERE IS, THE LESS YOU SEE. YOU HAVE WORN ME ALL NIGHT, LITTLE COAT.", "FEED ME AND I LIVE. GIVE ME DRINK AND I DIE. A FEW OF ME HANG ON THE WALLS.", "I AM YOURS, YET EVERYONE ELSE USES ME MORE. ONCE IT WAS CALLED FROM A WARM WINDOW."],
    TEASE = ["I COUNTED YOUR WHISKERS. ONE IS MISSING. NO, I SHALL NOT SAY WHICH.", "ASK ME SOMETHING HARD. OR ASK ME SOMETHING SOFT. YOU ARE BOTH.", "I KNOW THE WAY OUT. I KNOW IT BY HEART. I HAVE NO HEART. WHAT A PITY.", "MEOW, HE SAYS. MEOW. A THOUSAND YEARS OF SILENCE FOR THAT."];
  const compass = (dx, dz) => { const a = Math.round(Math.atan2(dx, -dz) / 0.7854); return ["NORTH", "NORTH EAST", "EAST", "SOUTH EAST", "SOUTH", "SOUTH WEST", "WEST", "NORTH WEST"][((a % 8) + 8) % 8]; };
  function ridSay(t, d) { say(t, d || 6.5); const n = clamp(Math.round(t.length / 5.5), 5, 14); RID.talk = Math.max(1.2, Snd.riddle("talk", n)); RID.state = "talk"; RID.t = 0; RID.asked = RIDDLES.includes(t); }
  function ridLaugh() { RID.state = "laugh"; RID.t = 0; RID.talk = Math.max(1.4, Snd.riddle("laugh")); }
  // He answers a meow. Sometimes usefully, never politely
  function askRiddler() {
    const R0 = RID; if (R0.state === "sleep" || R0.state === "wake" || R0.lunge > 0 || Math.hypot(P.x - R0.x, P.z - R0.z) > 15) return; R0.bored = 12; R0.ask = 0.7;
  }
  function ridAnswer() {
    const k = RID.n++ % 3; if (k === 1) { ridSay(TEASE[(RID.n >> 1) % TEASE.length]); return; }
    let b = null, bd = 1e9; for (const c of checks) if (c.y < -12 && !c.lit) { const d = Math.hypot(c.x - P.x, c.z - P.z); if (d < bd) { bd = d; b = c; } }
    if (k === 0 && b) { ridSay(`THERE IS A COLD BLUE LAMP TO THE ${compass(b.x - RID.x, b.z - RID.z)}. YOU MAY THANK ME LATER. YOU WILL NOT.`, 7); RID.point = { x: b.x, z: b.z, t: 3.4 }; } else ridSay(RIDDLES[(RID.n / 3 | 0) % RIDDLES.length], 8);
  }
  function ridSpring(v, vel, to, dt, k, c) { vel += (k * (to - v) - c * vel) * dt; return [v + vel * dt, vel]; }
  function stepRiddler(dt) {
    const R0 = RID, dx = P.x - R0.x, dz = P.z - R0.z, d = Math.hypot(dx, dz); if (d > 60) return; R0.t += dt; R0.beat += dt; R0.talk = Math.max(0, R0.talk - dt); R0.lunge = Math.max(0, R0.lunge - dt); if (R0.point && (R0.point.t -= dt) < 0) R0.point = null; if (R0.ask > 0 && (R0.ask -= dt) <= 0) ridAnswer();
    const near = d < 12.5 && !P.dead; R0.gone = near || d < 19 ? 0 : R0.gone + dt;
    if (R0.state === "sleep") { if (near) { R0.state = "wake"; R0.t = 0; Snd.fx("rise"); } }
    else if (R0.state === "wake") { if (R0.t > 2.5) ridLaugh(); }
    else if (R0.gone > 7) { R0.state = "sleep"; R0.t = 0; }
    else if (R0.state === "laugh") { if (R0.t > R0.talk + 0.4 && R0.talk <= 0) { R0.state = "idle"; R0.t = 0; if (!R0.met) { R0.met = true; ridSay("NINE LIVES, AND YOU SPEND ONE COMING TO SEE ME? SIT. I ADORE A CAPTIVE AUDIENCE.", 8); } } }
    else if (R0.state === "talk") { if (R0.talk <= 0) { R0.state = "idle"; R0.t = 0; R0.bored = rnd(10, 18); } }
    else if (R0.state === "snap") { if (R0.t > 0.16 && !R0.bit) { R0.bit = true; Snd.fx("clack"); if (d < 2.9 && P.y < R0.y + 1.2) { const l = d || 1; P.vx = (dx / l) * 5.2; P.vz = (dz / l) * 5.2; P.vy = 3.1; P.air = true; P.leap = false; P.dj = false; P.stun = 0.35; P.press = false; G.shake = 0.16; } } if (R0.t > 1) { R0.state = "idle"; R0.t = 0; if (R0.n++ & 1) ridLaugh(); else ridSay("PERSONAL SPACE. IT IS ALL I HAVE LEFT.", 4); } }          // he nips. It costs dignity, not a life
    else { if (d < 2.2 && P.y > CF + 1 && P.y < R0.y + 0.9) { R0.state = "snap"; R0.t = 0; R0.bit = false; R0.lunge = 0.42; Snd.riddle("snarl"); } else if ((R0.bored -= dt) < 0) { R0.bored = rnd(13, 22); const q = Math.random(); if (q < 0.45) { R0.spin = 1.5; Snd.fx("bones"); } else if (q < 0.7) R0.yawn = 2.2; else if (!G.msg) ridSay(RIDDLES[R0.n++ % RIDDLES.length], 8); } }
    const awake = R0.state !== "sleep"; R0.glow += ((awake ? (R0.state === "wake" ? smooth(0.6, 2.3, R0.t) : 1) : 0) - R0.glow) * Math.min(1, dt * (awake ? 3 : 0.9)); R0.up += ((awake ? (R0.state === "wake" ? smooth(0.2, 2.2, R0.t) : 1) : 0) - R0.up) * Math.min(1, dt * 2.6);
    // the same damped springs he had over the river: the gaze overshoots, the head tilts into the turn
    const T = R0.point || P, want = awake ? Math.atan2(T.x - R0.x, T.z - R0.z) : R0.a, dy = (R0.point ? R0.y - 0.3 : P.y + 0.3) - R0.y, body = wrapPi(want - R0.a); R0.a += clamp(body, -1.15 * dt, 1.15 * dt) * (Math.abs(body) > 0.25 ? 1 : 0);
    let ty = awake ? clamp(wrapPi(want - R0.a), -0.7, 0.7) : 0, tp = awake ? clamp(Math.atan2(-dy, Math.max(1.2, R0.point ? 9 : d)), -0.15, 0.5) : 0.42; if (R0.spin > 0) { R0.spin -= dt; } if (R0.yawn > 0) { R0.yawn -= dt; tp = -0.32; ty += 0.2; } if (R0.state === "laugh") tp = -0.22 + Math.sin(R0.t * 19) * 0.07; if (R0.state === "snap" && R0.t < 0.2) tp = -0.3;
    [R0.yaw, R0.vy] = ridSpring(R0.yaw, R0.vy, ty, dt, 46, 9); [R0.pitch, R0.vp] = ridSpring(R0.pitch, R0.vp, tp, dt, 46, 9); [R0.roll, R0.vr] = ridSpring(R0.roll, R0.vr, awake ? -R0.yaw * 0.2 * (0.5 + R0.pitch) + Math.sin(time * 0.9) * 0.05 + (R0.state === "talk" ? Math.sin(R0.t * 2.3) * 0.08 : 0) : 0.2, dt, 28, 7);
    const sp = Math.abs(R0.vy) + Math.abs(R0.vp); let tj = awake ? 0.02 + 0.03 * (0.5 + 0.5 * Math.sin(time * 1.7)) + Math.min(sp * 0.08, 0.16) : 0.03; if (R0.state === "laugh") tj = 0.2 + 0.3 * (Math.sin(R0.t * 19) * 0.5 + 0.5); else if (R0.state === "talk" && R0.talk > 0.12) tj = 0.05 + 0.36 * Math.pow(Math.abs(Math.sin(R0.t * 8.3 + Math.sin(R0.t * 3.1) * 1.6)), 1.4) * (0.65 + 0.35 * Math.sin(R0.t * 2.7)); else if (R0.state === "snap") tj = R0.t < 0.16 ? 0.72 : 0; if (R0.yawn > 0) tj = 0.75 * Math.sin(clamp(R0.yawn / 2.2, 0, 1) * Math.PI);
    R0.jaw += (tj - R0.jaw) * Math.min(1, dt * (R0.state === "snap" ? 38 : 17)); R0.y = CF + COURT.top + mixn(0.85, 2.15, smooth(0, 1, R0.up)) + Math.sin(time * 1.3) * 0.07 * R0.up;
    // ember smoke, drawn up around the skull through a curling wind
    const S = R0.smoke; if (R0.glow > 0.15 && S.length < 30 && Math.random() < dt * 11) S.push({ x: rnd(-1.4, 1.4), y: 0.1, z: rnd(-1.4, 1.4), t: 0, l: rnd(3, 5), s: rnd(0.2, 0.42) }); if (R0.glow > 0.3 && Math.random() < dt * 7) parts.push({ x: R0.x + rnd(-1.2, 1.2), y: CF + COURT.top + 0.1, z: R0.z + rnd(-1.2, 1.2), vx: rnd(-0.3, 0.3), vy: rnd(0.7, 1.6), vz: rnd(-0.3, 0.3), life: rnd(0.7, 1.7), c: pk(Math.random() < 0.5 ? "#ffb04a" : "#e0641c"), g: -0.2 });
    for (let i = S.length - 1; i >= 0; i--) { const q = S[i]; q.t += dt; if (q.t > q.l) { S.splice(i, 1); continue; } const r = Math.hypot(q.x, q.z) || 1, hug = q.y > 0.6 && q.y < 3.4 ? clamp(1.45 - r, 0, 1) * 1.6 : 0; q.x += (Math.sin(q.y * 2.1 + time * 0.8) * 0.4 + Math.cos(q.z * 2.4 - time) * 0.25 + (q.x / r) * hug) * dt; q.z += (Math.cos(q.y * 1.9 - time * 0.7) * 0.4 + Math.sin(q.x * 2.2 + time) * 0.25 + (q.z / r) * hug) * dt; q.y += (0.72 + 0.2 * Math.sin(q.t * 3 + q.s * 40)) * dt; }
  }
  // Skin on bone: straight-line texture steps per triangle, so it swims a little, as it did on the old machines
  function triTex(a, b, c, u, kr, kg, kb) {
    const ar = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(ar) < 1e-6) return; const T = SK.tex, y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)), y1 = Math.min(VH - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5)), g = (p, q, r) => [((q - p) * (c[1] - a[1]) - (r - p) * (b[1] - a[1])) / ar, ((r - p) * (b[0] - a[0]) - (q - p) * (c[0] - a[0])) / ar];
    const [zx, zy] = g(a[2], b[2], c[2]), [ux, uy] = g(u[0][1], u[1][1], u[2][1]), [vx, vy] = g(u[0][2], u[1][2], u[2][2]), P3 = [a, b, c];
    for (let y = y0; y <= y1; y++) { const sy = y + 0.5; let xl = 1e9, xr = -1e9; for (let i = 0; i < 3; i++) { const p = P3[i], q = P3[(i + 1) % 3]; if ((p[1] <= sy && q[1] > sy) || (q[1] <= sy && p[1] > sy)) { const x = p[0] + ((sy - p[1]) * (q[0] - p[0])) / (q[1] - p[1]); if (x < xl) xl = x; if (x > xr) xr = x; } }
      const x0 = Math.max(0, Math.ceil(xl - 0.5)), x1 = Math.min(W, Math.ceil(xr - 0.5)), dy = sy - a[1]; let dx = x0 + 0.5 - a[0], z = a[2] + dx * zx + dy * zy, U = u[0][1] + dx * ux + dy * uy, V = u[0][2] + dx * vx + dy * vy, i = y * W + x0;
      for (let x = x0; x < x1; x++, i++, z += zx, U += ux, V += vx) { if (z <= zb[i]) continue; const t = T[((V < 0 ? 0 : V > 127 ? 127 : V) | 0) * 128 + ((U < 0 ? 0 : U > 127 ? 127 : U) | 0)]; if (!t) continue; const l = 20 + t * t * 4.3, bb = BAYER[(y & 3) * 4 + (x & 3)]; zb[i] = z; buf[i] = pack(quant(l * kr, bb), quant(l * 0.95 * kg, bb), quant(l * 0.78 * kb, bb)); } }
  }
  const ridFrame = () => {
    const R0 = RID, k = 1.12, sp = R0.spin > 0 ? smooth(0, 1, 1 - R0.spin / 1.5) * Math.PI * 2 : 0, yaw = R0.a + R0.yaw + sp, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(R0.pitch), s1 = Math.sin(R0.pitch), cr = Math.cos(R0.roll), sr = Math.sin(R0.roll), lg = R0.lunge > 0 ? Math.sin((1 - R0.lunge / 0.42) * Math.PI) * 0.75 : 0, o = [R0.x + sy * lg, R0.y - lg * 0.35, R0.z + cy * lg];
    const dir = (x, y, z) => { const x1 = x * cr - y * sr, y1 = x * sr + y * cr, y2 = y1 * cp - z * s1, z2 = y1 * s1 + z * cp; return [-cy * x1 + sy * z2, y2, sy * x1 + cy * z2]; };
    return { dir, at: (x, y, z) => { const d = dir(x, y + 0.14, z); return [o[0] + d[0] * k, o[1] + (d[1] - 0.14) * k, o[2] + d[2] * k]; }, yaw };
  };
  // The small ones on the wall shelves: the same bone, set once, never moving. Their corners are worked out the first time and kept
  function drawShelfSkulls() {
    for (const q of skullsIn) {
      const dx = q.x - cam.x, dz = q.z - cam.z; if (dx * dx + dz * dz > 170 || Math.abs(q.y - cam.y) > 6) continue; const dep = visible([q.x, q.y, q.z], 0.3); if (dep < 0.25) continue;
      if (!q.w) { q.w = new Float32Array(SK.n * 3); const c = Math.cos(q.yaw), s = Math.sin(q.yaw); for (let i = 0; i < SK.n; i++) { const x = (SK.p[i * 3] / 127) * q.s, y = (SK.p[i * 3 + 1] / 127) * q.s, z = (SK.p[i * 3 + 2] / 127) * q.s; q.w[i * 3] = q.x - c * x + s * z; q.w[i * 3 + 1] = q.y + y; q.w[i * 3 + 2] = q.z + s * x + c * z; } }
      lightFor([q.x, q.y - 0.4, q.z]); const K = norm([-cam.f[0] * 0.7 - cam.r[0] * 0.3, 0.55, -cam.f[2] * 0.7 - cam.r[2] * 0.3]), U = LT.lamp, w = q.w, la = LT.lampAmt, vis = 1 - clamp(1 - Math.exp(-Math.pow(dep / 19, 1.6)), 0, 0.95); let near = false;
      for (let i = 0; i < SK.n; i++) { const p = scr([w[i * 3], w[i * 3 + 1], w[i * 3 + 2]]); SK.s[i] = p; if (p[2] > 8) near = true; } if (near) continue;
      for (const t of SK.tris) {
        const a = t[0][0] * 3, b = t[1][0] * 3, c = t[2][0] * 3; let nx = (w[b + 1] - w[a + 1]) * (w[c + 2] - w[a + 2]) - (w[b + 2] - w[a + 2]) * (w[c + 1] - w[a + 1]), ny = (w[b + 2] - w[a + 2]) * (w[c] - w[a]) - (w[b] - w[a]) * (w[c + 2] - w[a + 2]), nz = (w[b] - w[a]) * (w[c + 1] - w[a + 1]) - (w[b + 1] - w[a + 1]) * (w[c] - w[a]); const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
        if (nx * (w[a] - cam.x) + ny * (w[a + 1] - cam.y) + nz * (w[a + 2] - cam.z) > 0) { nx = -nx; ny = -ny; nz = -nz; } const lv = Math.round((0.1 + Math.max(0, nx * K[0] + ny * K[1] + nz * K[2]) * 0.26) * 10) / 10, lu = Math.round(Math.max(0, nx * U[0] + ny * U[1] + nz * U[2]) * la * 12) / 10;
        triTex(SK.s[t[0][0]], SK.s[t[1][0]], SK.s[t[2][0]], t, (lv * 0.84 + lu * 1.1) * vis, (lv * 0.92 + lu * 0.72) * vis, (lv * 1.14 + lu * 0.42) * vis);
      }
    }
  }
  function drawRiddler() {
    const R0 = RID, dep = visible([R0.x, R0.y || CF + 2, R0.z], 1.4); if (dep < 0 || dep > 30) return; if (!R0.y) R0.y = CF + COURT.top + 0.85;
    const F = ridFrame(), cj = Math.cos(R0.jaw), sj = Math.sin(R0.jaw), p = SK.p, w = SK.w, pulse = 0.85 + 0.15 * Math.sin(time * 2.1) + 0.05 * Math.sin(time * 7.3); R0.F = F;
    for (let i = 0; i < SK.n; i++) { let x = p[i * 3] / 127, y = p[i * 3 + 1] / 127, z = p[i * 3 + 2] / 127; if (i >= SKULL.jaw) { const a = y - SK.hy, b = z - SK.hz; y = SK.hy + a * cj - b * sj; z = SK.hz + a * sj + b * cj; } const q = F.at(x, y, z); w[i * 3] = q[0]; w[i * 3 + 1] = q[1]; w[i * 3 + 2] = q[2]; SK.s[i] = scr(q); if (view(q)[2] < 0.12) return; }
    lightFor([R0.x, R0.y, R0.z]); const K = norm([-cam.r[0] * 0.5 - cam.f[0] * 0.62, 0.6, -cam.r[2] * 0.5 - cam.f[2] * 0.62]), U = [0.04, -0.88, 0.3], fog = clamp(1 - Math.exp(-Math.pow(dep / 17, 1.6)), 0, 0.96), vis = 1 - fog * 0.85;
    for (const t of SK.tris) {
      const a = t[0][0] * 3, b = t[1][0] * 3, c = t[2][0] * 3; let nx = (w[b + 1] - w[a + 1]) * (w[c + 2] - w[a + 2]) - (w[b + 2] - w[a + 2]) * (w[c + 1] - w[a + 1]), ny = (w[b + 2] - w[a + 2]) * (w[c] - w[a]) - (w[b] - w[a]) * (w[c + 2] - w[a + 2]), nz = (w[b] - w[a]) * (w[c + 1] - w[a + 1]) - (w[b + 1] - w[a + 1]) * (w[c] - w[a]); const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
      if (nx * (w[a] - cam.x) + ny * (w[a + 1] - cam.y) + nz * (w[a + 2] - cam.z) > 0) { nx = -nx; ny = -ny; nz = -nz; }
      const d1 = Math.max(0, nx * K[0] + ny * K[1] + nz * K[2]), q = Math.max(0, -ny * 0.75 + 0.3) * pulse * R0.glow, lv = Math.round((0.16 + d1 * (0.5 + 0.6 * R0.glow)) * 8) / 8, lu = Math.round(q * 5) / 5;          // lit in a few hard levels, face by face
      triTex(SK.s[t[0][0]], SK.s[t[1][0]], SK.s[t[2][0]], t, (lv * mixn(0.8, 1.12, R0.glow) + lu * 1.35) * vis, (lv * mixn(0.88, 1.03, R0.glow) + lu * 0.6) * vis, (lv * mixn(1.15, 0.98, R0.glow) + lu * 0.14) * vis);
    }
  }
  function riddlerGlow() {
    const R0 = RID; if (R0.glow < 0.03 || !R0.F) return; const v0 = view([R0.x, R0.y, R0.z]); if (v0[2] < 0.8 || v0[2] > 30) return; const pulse = 0.85 + 0.15 * Math.sin(time * 2.1), fd = clamp(1.3 - v0[2] / 26, 0, 1) * R0.glow;
    for (const q of R0.smoke) { const p = [R0.x + q.x, CF + COURT.top + q.y, R0.z + q.z], v = view(p); if (v[2] < 0.7) continue; const s = scr(p), k = q.t / q.l, a = Math.sin(Math.min(k * 4, 1) * 1.5708) * Math.pow(1 - k, 0.8) * fd; glow(s[0], s[1], clamp(((q.s + k * 0.55) * cam.foc) / v[2], 3, 46), [mixn(255, 130, k), mixn(118, 30, k), mixn(28, 6, k)], 0.8 * a, s[2] * 1.02); }
    // the sockets are painted on, so the fire sits on the bone and fades as each eye turns away
    for (const s of [-1, 1]) { const p = R0.F.at(s * 0.235, 0.08, 0.76), n = R0.F.dir(s * 0.42, 0, 0.9), v = view(p); if (v[2] < 0.5) continue; const f = clamp((n[0] * (cam.x - p[0]) + n[1] * (cam.y - p[1]) + n[2] * (cam.z - p[2])) / Math.hypot(cam.x - p[0], cam.y - p[1], cam.z - p[2]) * 2.2, 0, 1); if (f <= 0) continue; const fl = 0.85 + 0.15 * Math.sin(time * 11 + s * 9) * Math.sin(time * 5.3), q = scr(p), r = (0.19 * cam.foc) / v[2], hot = (R0.state === "snap" ? 1.5 : R0.state === "laugh" ? 1.25 : 1) * fl * pulse * R0.glow * f; glow(q[0], q[1], Math.max(3, r * 2.1), [255, 92, 16], 0.6 * hot, q[2] * 1.12); glow(q[0], q[1], Math.max(2, r * 0.8), [255, 220, 120], 1.5 * hot, q[2] * 1.12); }
  }
  function drawFlames() {
    for (const q of torches) { const dx = q.x - cam.x, dz = q.z - cam.z; if (dx * dx + dz * dz > 700 || (q.small && RID.glow < 0.05)) continue; const v = view([q.x, q.y, q.z]); if (v[2] < 0.3) continue; const s = scr([q.x, q.y, q.z]), h = ((q.small ? 0.2 : 0.42) * cam.foc) / v[2] * (0.85 + 0.2 * Math.sin(time * 9 + q.k) * Math.sin(time * 5.1 + q.k * 2)) * (q.small ? RID.glow : 1), w = h * 0.34, fd = v[2] > 17 ? 0.6 : 1;
      for (let y = 0; y <= h; y++) { const t = y / h, sw = Math.sin(t * 5 - time * 11 + q.k) * t * w * 0.6, hw = w * Math.sin(Math.min(1, t * 1.35 + 0.22) * Math.PI) * (1 - t * 0.35); for (let x = -Math.ceil(hw); x <= hw; x++) { const X = Math.round(s[0] + x + sw), Y = Math.round(s[1] - y), i = Y * W + X; if (X < 0 || Y < 0 || X >= W || Y >= VH || s[2] * 1.04 < zb[i]) continue; const c = Math.abs(x) / (hw + 0.01) + t * 0.75 + (BAYER[(Y & 3) * 4 + (X & 3)] - 0.5) * 0.3; buf[i] = c < 0.55 ? pack(255 * fd, 238 * fd, 170 * fd) : c < 1 ? pack(255 * fd, 170 * fd, 51 * fd) : pack(221 * fd, 85 * fd, 17 * fd); } } }
    // spray where the river comes down
    const Q = RIVER, d = Math.hypot(cam.x - 20, cam.z - 94); if (d < 34 && cam.y < CF - 2) for (let i = 0; i < 90; i++) { const t = (time * (0.8 + hash(i) * 0.6) + hash(i, 4)) % 1, a = hash(i, 2) * 6.28, r = t * (0.6 + hash(i, 3) * 1.6); put([13.8 + hash(i, 6) * 13 + Math.cos(a) * r, Q.y + t * (3 + hash(i, 5) * 2.4) - t * t * 5, 94.2 + Math.sin(a) * r], t < 0.5 ? pk("#aebfcc") : pk("#5f7486"), i % 5 ? 1 : 2); }
  }

  // =====================================================================
  //  NO LOADING. The catacombs are laid in the background, a couple of
  //  milliseconds a frame, from the moment the fifth meal is eaten. The church
  //  slab stands until they are ready, which is long before he can get there.
  // =====================================================================
  // (The work itself is the region manager's, in p2: stepBuild / dropRegion / streamRegions.)
  function* belowSteps() { yield* buildCatacombs(); for (const q of Snd.prepare()) yield "slow"; }      // prepare() does nothing once it has been done (or before sound is on)
  const buildBelow = (now) => stepBuild(CAT, now);
  function warmView(v) { const k = [P.x, P.y, P.z, P.a, C.a, C.y]; Object.assign(P, { x: v[0], y: v[1], z: v[2], a: v[3] }); C.a = v[3]; C.y = v[1]; C.d = 3; setCam(v[0] - Math.sin(v[3]) * 2.6, v[1] + 1.2, v[2] - Math.cos(v[3]) * 2.6, v[3], 0.15, 205); renderPlay(); [P.x, P.y, P.z, P.a, C.a, C.y] = k; }
  // Every material once, side by side, so the shader has met them all before the player does
  function swatches() {
    setCam(0, 0, 0, 0, 0, 205); faces.length = 1; zb.fill(0); ids.fill(0); polyMask = -1; lamps = halosL = [{ x: 0, y: 1, z: 2, c: [1, 0.5, 0.2], f: 1, k: 1 }, { x: 1, y: 0, z: 3, c: [0.2, 0.5, 1], f: 1, k: 2 }];
    for (let m = 1; m < 38; m++) { polyWorld = m > 27 ? 1 : 0; const x = ((m - 1) % 6) - 3, y = Math.floor((m - 1) / 6) - 3; for (const [o, n] of [[0, [0, 0, -1]], [0.5, [0, 1, 0]]]) poly([[x + o, y * 0.6, 4], [x + o + 0.5, y * 0.6, 4], [x + o + 0.5, y * 0.6 + 0.6, 4.2], [x + o, y * 0.6 + 0.6, 4.2]], face(n, m, [0, 0], 1, 0, -2, 4, 4, 0.6, { h1: 0, h2: 3 })); }
    polyWorld = 1; poly([[-7.5, -1.2, 1.6], [7.5, -1.2, 1.6], [7.5, -1.2, 16.5], [-7.5, -1.2, 16.5]], face([0, 1, 0], 35, [0, 9], 1, 0, -1.2, 4, 4, 0.6));     // the court's sigil, whole, near and far: every ring and line of it is met here
    polyWorld = 0; shadeStreet([0, 9, 0]);
  }
  // Then the catacombs, the same way: built for a moment behind the select screen, drawn from a few places, and dropped again (they come back
  // for real after the fifth meal). The shader has then met the court, the river and the torchlit stone before the player does, so the first
  // walk down there is as smooth as the tenth. Every future region can be warmed like this
  const WARM_BELOW = [[17, -1, 49, -1.57], [8.7, -25.6, 92.2, 1.57], [20, -25, 120, 3.1], [40.2, -20, 141.7, 0], [60, -20, 64, 0], [63, -20, 106.8, 1.57], [95.4, -20, 117.25, 1.57], [117, -20, 117, 0.5], [124, -20, 117.25, 1.57], [130, -20, 117.25, -1.57], [126.4, -20, 117.25, -1.57], [122, -20, 117.25, -1.57], [112, -20, 117.25, 1.57], [117.25, -20, 124, 3.14], [117.25, -20, 110, 0], [117.25, -20, 104, 0]].concat(Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4; return [117.25 + Math.sin(a) * 9, -20, 117.25 + Math.cos(a) * 9, a + Math.PI]; }));        // and a ring of views inside the court, facing the sigil
  let warmBuilt = false;
  function warmBelow(k) {
    if (k === 0) { if (!WORLDS[CAT].built) { stepBuild(CAT, true); warmBuilt = true; } return; }
    if (k <= WARM_BELOW.length) {                               // in the court, drawn with The Riddler awake: his sigil glows on the floor only then
      const lv = LV, z = G.zone, v = WARM_BELOW[k - 1], court = Math.hypot(v[0] - COURT.x, v[2] - COURT.z) < 20, keep = court ? Object.assign({}, RID) : null;
      if (court) Object.assign(RID, { state: "idle", up: 1, glow: 1, met: true });
      useWorld(CAT); LT.lampAmt = 0; warmView(v); useWorld(lv); G.zone = z; if (keep) Object.assign(RID, keep); return;
    }
    if (k === WARM_BELOW.length + 1) {                          // The Riddler awake and talking, with a riddle on screen: his first words come without a hitch too
      const lv = LV, z = G.zone, keep = Object.assign({}, RID); Object.assign(RID, { state: "talk", up: 1, glow: 1, talk: 1, jaw: 0.5, met: true });
      useWorld(CAT); LT.lampAmt = 0; warmView([124, -20, 117.25, -1.57]); centred(RIDDLES[1], 162, UI.bone); useWorld(lv); G.zone = z; Object.assign(RID, keep); return;
    }
    if (warmBuilt && !(G.fish >= MEALS)) dropRegion(CAT); warmBuilt = false;
  }
  // While the player picks a cat, the city is drawn a few times behind his back, so the first street is as smooth as the last
  let warmN = 0;
  function warmCity() {
    if (!auto || warmN > 27 + WARM_BELOW.length || G.t < 0.8 || Math.floor(G.t * 5) <= warmN) return; const k = warmN++; if (k === 0) populate(); if (k > 24) { warmBelow(k - 25); return; } if (k > 14) { swatches(); return; } const V = [[21, 0, 20, 0.6], [45, 0, 30, 0], [60, 0, 48, 1.2], [73, 0, 58, 3], [94, 0, 60, 0.4], [94, 0, 121, 1.5], [125, 0, 121, 2.2], [45.5, topAtWorld(45.5, 66.5), 66.5, 1], [115, -6, 50, 0], [56, 0, 110, 0.3], [140, 2, 145, -1.2]], C6 = catchers[k % catchers.length], f = folk[(k * 5) % folk.length], z = G.zone; let v = V[k % V.length]; if (k > 10) v = k & 1 ? [C6.x, C6.y, C6.z + 4, Math.PI] : [f.x, f.y, f.z + 3, Math.PI]; LT.lampAmt = 0; warmView(v); G.zone = z;
  }

  // =====================================================================
  //  DRIFTWOOD. The river brings it, the river takes it. Four lanes, each a
  //  little faster or slower than the next, and every piece with its own temper.
  // =====================================================================
  const WOODS = {                                                  // half width, height above the water, half length; how it takes a cat's weight
    log: { w: 0.36, h: 0.3, l: 1.9, dip: 0.07, sink: 0, roll: 0.05 }, beam: { w: 1.5, h: 0.22, l: 0.34, dip: 0.08, sink: 0, roll: 0.03 }, raft: { w: 0.95, h: 0.2, l: 1.25, dip: 0.05, sink: 0, roll: 0.02 },
    coffin: { w: 0.46, h: 0.38, l: 1.15, dip: 0.09, sink: 0, roll: 0.05 }, barrel: { w: 0.46, h: 0.5, l: 0.46, dip: 0.12, sink: 0.22, roll: 0.09 }, crate: { w: 0.6, h: 0.42, l: 0.6, dip: 0.1, sink: 0.12, roll: 0.06 },
  }, LANES = [[14.1, 2.1], [17.45, 2.85], [20.65, 2.15], [23.9, 2.75]], wood = [], DECK = ["raft", "log", "coffin", "raft", "barrel", "beam", "crate", "log", "coffin", "raft"];
  let deal = 0;
  // Which piece comes next: each lane deals from its own shuffled deck, and shuffles it again when it runs out. The order changes every
  // round, so the river never repeats itself, but the sinking pieces stay as rare as in the deck and never come in heaps
  const BAGS = [[], [], [], []], BAGR = [rng(7), rng(19), rng(31), rng(43)];
  function refit(m) { const B = BAGS[m.lane]; if (!B.length) { B.push(...DECK); for (let k = B.length - 1; k > 0; k--) { const j = Math.floor(BAGR[m.lane]() * (k + 1)); [B[k], B[j]] = [B[j], B[k]]; } } const k = B.pop(); deal++; m.kind = k; m.t = WOODS[k]; m.seed = (deal * 0.37) % 1; m.down = 0; m.on = 0; m.lantern = k === "raft"; }
  function startRiver() {
    wood.length = 0; riverSolids.length = 0; deal = 0; for (let l = 0; l < 4; l++) { BAGS[l].length = 0; BAGR[l] = rng(7 + l * 12); } for (const s of WORLDS[1].solids) if (s.x1 > RIVER.x0 - 1.5 && s.x0 < RIVER.x1 + 0.5 && s.z1 > RIVER.z0 - 0.5 && s.z0 < RIVER.z1 + 4 && s.y0 < CF) riverSolids.push(s);
    // nine pieces a lane (there were eleven), and uneven gaps: some come in twos and threes, then a long empty stretch
    const GAPS = [4.4, 5, 5.6, 6.5, 7.5, 8.6, 10, 12, 15.2], zs = [];
    for (let lane = 0; lane < 4; lane++) { const g = GAPS.slice(), rr = rng(41 + lane * 13); for (let k = g.length - 1; k > 0; k--) { const j = Math.floor(rr() * (k + 1)); [g[k], g[j]] = [g[j], g[k]]; } let z = 93 + lane * 5.3; for (const q of g) { zs.push([lane, z]); z += q; } }
    for (let i = 0; i < zs.length; i++) { const [lane, z0] = zs[i], m = { lane, ph: i * 1.7, z: 93 + ((z0 - 93) % 74.8), x: LANES[lane][0], y: RIVER.y, vx: 0, vz: LANES[lane][1], load: 0, s: { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0, gx: 0, gz: 0, wood: true } }; refit(m); wood.push(m); riverSolids.push(m.s); } moveWood(0);
  }
  const overRiver = () => LV === 1 && P.x > RIVER.x0 && P.x < RIVER.x1 && P.z > RIVER.z0 && P.z < RIVER.z1;
  function moveWood(dt) {
    for (const m of wood) {
      const ox = m.x, t = m.t; m.z += m.vz * dt; if (m.z > RIVER.z1 - 3.5) { m.z -= 74.8; refit(m); } m.x = LANES[m.lane][0] + Math.sin(m.z * 0.11 + m.ph) * 0.3; m.vx = dt ? (m.x - ox) / dt : 0; if (Math.abs(m.vx) > 3) m.vx = 0;
      const on = P.ride === m; m.load += ((on ? 1 : 0) - m.load) * Math.min(1, dt * 5); m.on = on ? m.on + dt : 0; m.down = on ? m.down + (m.on > 1 ? t.sink * 1.7 * dt : 0) : Math.max(0, m.down - dt * 0.4);      // rotten wood holds for a second. Nothing warns him
      const out = smooth(RIVER.z1 - 8, RIVER.z1 - 3.5, m.z) * 1.4, inn = (1 - smooth(92, 95, m.z)) * 0.9;
      m.y = RIVER.y + Math.sin(time * 1.5 + m.ph * 3) * 0.045 + Math.sin(time * 0.9 + m.z * 0.4) * 0.04 - m.load * t.dip - m.down - out - inn; m.roll = Math.sin(time * 1.2 + m.ph * 2) * t.roll + (on ? clamp((P.x - m.x) / t.w, -1, 1) * t.roll * 1.6 : 0); m.yaw = Math.sin(m.z * 0.16 + m.ph * 2) * 0.1;
      const s = m.s; s.x0 = m.x - t.w; s.x1 = m.x + t.w; s.z0 = m.z - t.l; s.z1 = m.z + t.l; s.y0 = m.y - 0.6; s.y1 = m.y + t.h;
    }
  }
  // Runs just before his own step: whatever he stands on takes him along, and goes on carrying him through a jump
  function stepRiver(dt) {
    if (P.y > CF - 2 || P.x > 40) { P.ride = null; P.cx = P.cz = 0; return; } moveWood(dt); const was = P.ride; P.ride = null;
    if (!P.air && !P.dead && overRiver()) for (const m of wood) { const s = m.s; if (P.x > s.x0 - 0.2 && P.x < s.x1 + 0.2 && P.z > s.z0 - 0.2 && P.z < s.z1 + 0.2 && Math.abs(P.y - s.y1) < 0.2) { P.ride = m; break; } }
    if (!P.air) P.rose = false; else if (P.vy > 0.5) P.rose = true;                    // did he jump? (walking off an edge is not a jump)
    if (P.air && P.rose && !P.dead && P.vy < 0 && overRiver() && P.y > RIVER.y - 0.06) for (const m of wood) {      // a jump that misses an edge by a paw's width: the claws find it. Walking off the edge is his own choice
      const s = m.s, x = clamp(P.x, s.x0, s.x1), z = clamp(P.z, s.z0, s.z1); if (P.y > s.y1 + 0.05 || P.y < s.y1 - 0.45 || Math.hypot(P.x - x, P.z - z) > 0.45) continue;
      P.x = x; P.z = z; P.y = s.y1; P.vy = 0; P.air = false; P.leap = false; P.dj = false; P.ride = m; Snd.fx("scrabble"); break; }
    const m = P.ride;
    if (m) { if (was !== m) { P.vx *= 0.12; P.vz *= 0.12;                // claws in
        Snd.fx("wood", clamp(0.5 + m.t.l * 0.2, 0.4, 1)); for (let i = 0; i < 5; i++) splash(m.x + rnd(-m.t.w, m.t.w), m.z + rnd(-m.t.l, m.t.l)); } P.cx = m.vx; P.cz = m.vz; P.x += m.vx * dt; P.z += m.vz * dt; P.y = m.s.y1; }
    else if (P.air) { P.x += (P.cx || 0) * dt; P.z += (P.cz || 0) * dt; }
    else { P.cx = P.cz = 0; }
    if (!P.dead && overRiver() && P.y < RIVER.y - 0.06) { for (let i = 0; i < 14; i++) splash(P.x + rnd(-0.4, 0.4), P.z + rnd(-0.4, 0.4)); P.ride = null; die("water"); }       // the water does not give second chances
    if (P.dead && overRiver()) { P.cx = 0; P.cz = RIVER.flow; P.z = Math.min(RIVER.z1 - 2, P.z + RIVER.flow * dt); P.vx *= 1 - dt * 4; P.vz *= 1 - dt * 4; }
  }
  const splash = (x, z) => parts.push({ x, y: RIVER.y + 0.02, z, vx: rnd(-0.7, 0.7), vy: rnd(0.8, 2.3), vz: RIVER.flow + rnd(-0.6, 0.6), life: rnd(0.25, 0.5), c: Math.random() < 0.5 ? UI.moon : pk("#6d8296"), g: 8 });
  function drawWood() {
    if (cam.y > CF - 1 || cam.x > 42) return;
    for (const m of wood) {
      const dx = m.x - cam.x, dz = m.z - cam.z; if (dx * dx + dz * dz > 1100 || dx * cam.f[0] + dz * cam.f[2] < -3) continue; const t = m.t, cy = Math.cos(m.yaw), sy = Math.sin(m.yaw), cr = Math.cos(m.roll), sr = Math.sin(m.roll), dir = (x, y, z) => { const x1 = x * cr - y * sr, y1 = x * sr + y * cr; return [x1 * cy + z * sy, y1, -x1 * sy + z * cy]; }, pt = (x, y, z) => { const d = dir(x, y, z); return [m.x + d[0], m.y + d[1], m.z + d[2]]; };
      const Q = (P4, n, along, mat = 31, sd = m.seed) => { const p = P4.map((q) => pt(q[0], q[1], q[2])), N = dir(n[0], n[1], n[2]); if (N[0] * (cam.x - p[0][0]) + N[1] * (cam.y - p[0][1]) + N[2] * (cam.z - p[0][2]) <= 0) return; const A = dir(along[0], along[1], along[2]); poly(p, face(N, mat, [p[0][0], p[0][2]], A[0], A[2], m.y - 0.3, 9, 9, sd)); };
      const bx = (x0, x1, y0, y1, z0, z1, sd, mat) => { const al = z1 - z0 > x1 - x0 ? [0, 0, 1] : [1, 0, 0]; Q([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], al, mat, sd); Q([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [0, 0, 1], mat, sd); Q([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], [0, 0, 1], mat, sd); Q([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], [1, 0, 0], mat, sd); Q([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [1, 0, 0], mat, sd); };
      const w = t.w, h = t.h, l = t.l, k = m.kind;
      if (k === "log" || k === "beam") {
        const along = k === "log", R = along ? w : l, L2 = along ? l : w, c = h - R * 0.92, ring = Array.from({ length: 7 }, (_, i) => { const a = 0.45 + (i / 7) * 6.2832; return [Math.cos(a) * R, c + Math.sin(a) * R * 0.92]; });
        for (let i = 0; i < 7; i++) { const a = ring[i], b = ring[(i + 1) % 7], nx = (a[0] + b[0]) / 2, ny = (a[1] + b[1]) / 2 - c, e = Math.hypot(nx, ny) || 1; if (ny < -R * 0.5) continue; if (along) Q([[a[0], a[1], -L2], [b[0], b[1], -L2], [b[0], b[1], L2], [a[0], a[1], L2]], [nx / e, ny / e, 0], [0, 0, 1], 31, m.seed + i * 0.13); else Q([[-L2, a[1], a[0]], [-L2, b[1], b[0]], [L2, b[1], b[0]], [L2, a[1], a[0]]], [0, ny / e, nx / e], [1, 0, 0], 31, m.seed + i * 0.13); }
        for (const s of [-1, 1]) Q(ring.map((q) => (along ? [q[0], q[1], s * L2] : [s * L2, q[1], q[0]])), along ? [0, 0, s] : [s, 0, 0], along ? [1, 0, 0] : [0, 0, 1], 31, 0.9); if (along) bx(-0.05, 0.05, c, h + 0.32, l * 0.6, l * 0.6 + 0.1, 0.2); else bx(w * 0.6, w * 0.6 + 0.1, c, h + 0.32, -0.05, 0.05, 0.2);
      } else if (k === "raft") {
        for (let i = 0; i < 4; i++) { const a = -w + i * (w / 2) + 0.02, e = (hash(i, m.ph) - 0.5) * 0.4; bx(a, a + w / 2 - 0.05, h - 0.18, h - (i & 1) * 0.02, -l + Math.max(0, e), l + Math.min(0, e), m.seed + i * 0.21); } bx(-w + 0.05, w - 0.05, h - 0.02, h + 0.05, -l * 0.62, -l * 0.62 + 0.16, 0.33); bx(-w + 0.05, w - 0.05, h - 0.02, h + 0.05, l * 0.5, l * 0.5 + 0.16, 0.71); if (m.lantern) { bx(w - 0.24, w - 0.18, h, h + 0.8, -l + 0.12, -l + 0.18, 0.3, 5); bx(w - 0.31, w - 0.11, h + 0.5, h + 0.74, -l + 0.05, -l + 0.25, 0.3, 7); }
      } else if (k === "coffin") {
        const o = [[-0.26, -l], [0.26, -l], [w, -l * 0.35], [0.28, l], [-0.28, l], [-w, -l * 0.35]]; Q(o.map((q) => [q[0], h, q[1]]), [0, 1, 0], [0, 0, 1]); o.forEach((a, i) => { const b = o[(i + 1) % 6], e = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / e, uz = (b[1] - a[1]) / e; Q([[a[0], -0.25, a[1]], [b[0], -0.25, b[1]], [b[0], h, b[1]], [a[0], h, a[1]]], [uz, 0, -ux], [ux, 0, uz], 31, 0.4); }); bx(-0.04, 0.04, h, h + 0.03, -l * 0.7, l * 0.6, 0.9, 6); bx(-0.2, 0.2, h, h + 0.03, -l * 0.4, -l * 0.4 + 0.08, 0.9, 6);
      } else if (k === "barrel") { const V = Array.from({ length: 8 }, (_, i) => [Math.cos(i * 0.7854) * w, Math.sin(i * 0.7854) * w]); V.forEach((a, i) => { const b = V[(i + 1) % 8], n = norm([a[0] + b[0], 0, a[1] + b[1]]); Q([[a[0], -0.25, a[1]], [b[0], -0.25, b[1]], [b[0] * 0.92, h, b[1] * 0.92], [a[0] * 0.92, h, a[1] * 0.92]], n, [-n[2], 0, n[0]], 31, m.seed + i * 0.1); }); Q(V.map((a) => [a[0] * 0.92, h, a[1] * 0.92]), [0, 1, 0], [1, 0, 0], 31, 0.5); }
      else bx(-w, w, -0.2, h, -l, l, m.seed, 31);
    }
  }

  // =====================================================================
  //  THE BUSTS. While nobody is looking they turn to follow him. Look at one
  //  and it is stone again, wherever it had got to. Some of them talk.
  // =====================================================================
  let bustT = 9;
  function stepBusts(dt) {
    bustT -= dt; let near = null, nd = 13;
    for (const b of busts) {
      const dx = P.x - b.x, dz = P.z - b.z, d = Math.hypot(dx, dz); if (d > 24 || Math.abs(P.y - b.y) > 5) { b.seen = false; continue; }
      const v = view([b.x, b.y + 0.35, b.z]); b.seen = v[2] > 0.1 && v[2] < 21 && Math.abs(v[0]) < v[2] * (CX / cam.foc) * 1.12 + 0.35 && Math.abs(v[1]) < v[2] * (CY / cam.foc) * 1.15 + 0.4 && seeThrough(cam.x, cam.y, cam.z, b.x + Math.sin(b.base) * 0.3, b.y + 0.4, b.z + Math.cos(b.base) * 0.3); b.gl = Math.max(0, b.gl - dt);
      if (!b.seen && !P.dead) { const want = clamp(wrapPi(Math.atan2(dx, dz) - b.base), -1.45, 1.45), o = b.a, up = clamp(Math.atan2(P.y - b.y, Math.max(0.8, d)), -0.7, 0.4); b.a += clamp(want - b.a, -dt * 1.7, dt * 1.7); b.tilt += clamp(up - b.tilt, -dt, dt); b.lean = (b.lean || 0) + (clamp((6 - d) / 6, 0, 1) - (b.lean || 0)) * Math.min(1, dt * 1.5); b.moved = (b.moved || 0) + Math.abs(b.a - o); if (b.moved > 0.9 && d < 9) { b.moved = 0; Snd.fx("grind", clamp(0.9 - d / 10, 0.1, 0.6), pan(b)); } }
      if (d < nd) { nd = d; near = b; }
    }
    if (bustT < 0) { if (near && !G.msg && RID.state !== "talk") { bustT = rnd(13, 30); near.gl = 2.6; Snd.stone(Math.random() < 0.62 ? "whisper" : "mumble", clamp(1.15 - nd / 14, 0.25, 1), pan(near), near.n); } else bustT = 4; }
  }
  const STONE = { a: ramp(["#08090b", "#111316", "#1c1f23", "#2a2d31", "#3c3f43", "#54575a", "#737574", "#9c9c96"]), b: ramp(["#0a0705", "#17100b", "#281c12", "#402c1a", "#624224", "#8e6132", "#bd8a4c", "#e6bf80"]) };
  function drawBust(b) {
    const dep = visible([b.x, b.y + 0.3, b.z], 0.5); if (dep < 0 || dep > 22) return; const k = b.n % 3, yH = b.base + b.a, ln = (b.lean || 0) * 0.1, X = [b.x + Math.sin(yH) * ln, b.y, b.z + Math.cos(yH) * ln], B = xform(X, b.base + b.a * 0.3), H = xform([X[0], b.y + 0.3, X[2]], yH), ct = Math.cos(b.tilt), st = Math.sin(b.tilt), tip = (p) => [p[0], p[1] * ct + p[2] * st, p[2] * ct - p[1] * st], hw = (p) => H.wp(tip(p)), hd = (p) => H.wd(tip(p));
    lightFor([b.x, b.y, b.z], 2.2); LT.keyAmt = 0.42; LT.rim = 0.5; LT.amb = 0.1; setRamp(STONE.a, STONE.b, dep);
    loft([c1([[0, 0, 0, 0.12, 0.11], [0, 0.05, 0, 0.13, 0.12], [0, 0.07, 0, 0.07, 0.07], [0, 0.11, 0, 0.08, 0.07], [0, 0.15, 0.01, 0.24, 0.13], [0, 0.23, 0, 0.25, 0.12], [0, 0.29, -0.01, 0.15, 0.1], [0, 0.31, -0.01, 0.075, 0.075], [0, 0.36, 0, 0.07, 0.07]])], B.wp, B.wd, true, () => 8, 1);
    const head = [c1([[0, 0.02, 0, 0.065, 0.07], [0, 0.055, 0.035, 0.075, 0.085], [0, 0.12, 0.02, 0.1, 0.115], [0, 0.2, 0, 0.112, 0.128], [0, 0.27, -0.01, 0.1, 0.118], [0, 0.325, -0.015, 0.055, 0.065], [0, 0.335, -0.015, 0.01, 0.01]]), c1([[0, 0.205, 0.115, 0.02, 0.02], [0, 0.16, 0.14, 0.022, 0.03], [0, 0.135, 0.145, 0.03, 0.022], [0, 0.125, 0.125, 0.01, 0.01]]), c1([[-0.085, 0.215, 0.1, 0.012, 0.014], [0, 0.222, 0.128, 0.02, 0.018], [0.085, 0.215, 0.1, 0.012, 0.014]], [0, 1, 0]), c1([[-0.03, 0.092, 0.125, 0.008, 0.008], [0, 0.09, 0.133, 0.014, 0.01], [0.03, 0.092, 0.125, 0.008, 0.008]], [0, 1, 0])];
    if (k === 0) head.push(c1([[0, 0.075, 0.085, 0.07, 0.05], [0, 0, 0.1, 0.075, 0.05], [0, -0.09, 0.1, 0.04, 0.03], [0, -0.13, 0.095, 0.008, 0.008]])); else if (k === 1) head.push(c1([[0, -0.06, -0.05, 0.17, 0.1], [0, 0.08, -0.055, 0.145, 0.115], [0, 0.24, -0.05, 0.14, 0.13], [0, 0.37, -0.04, 0.09, 0.1], [0, 0.43, -0.07, 0.01, 0.01]])); else for (let i = 0; i < 5; i++) { const a = (i / 4 - 0.5) * 2.6; head.push(c1([[Math.sin(a) * 0.1, 0.275, Math.cos(a) * 0.1 - 0.01, 0.028, 0.02], [Math.sin(a) * 0.12, 0.33, Math.cos(a) * 0.11 - 0.015, 0.004, 0.004]])); }
    loft(head, hw, hd, true, () => 7, 1); for (const s of [-1, 1]) { const p = hw([s * 0.043, 0.19, 0.119]), n = hd([s * 0.2, 0, 1]); if (n[0] * (cam.x - p[0]) + n[2] * (cam.z - p[2]) > 0.05) { dot2(p, UI.ink, 0.036, 1.03); if (b.gl > 0) dot2(p, b.gl > 0.4 ? pk("#8fa6b4") : pk("#33414c"), 0.012, 1.04); } }
  }
  // The vignette's shape never changes, only its strength: the distance part is worked out once per pixel and kept
  let VGR = null, VGB = null;
  function vignette(k = 1) {
    if (!VGR) { VGR = new Float64Array(W * VH); VGB = new Float64Array(W * VH); for (let y = 0; y < VH; y++) for (let x = 0; x < W; x++) { const dx = (x - CX) / CX, dy = (y - CY) / CY, i = y * W + x; VGR[i] = (dx * dx + dy * dy - 0.75) * 0.62; VGB[i] = BAYER[(y & 3) * 4 + (x & 3)]; } }
    for (let i = 0, n = W * VH; i < n; i++) {
      const d = VGR[i] * k;
      if (d <= 0) continue;
      const p = buf[i], m = 1 - Math.min(0.8, Math.floor(d * 8 + VGB[i]) / 8);
      buf[i] = pack((p & 255) * m, ((p >>> 8) & 255) * m, ((p >>> 16) & 255) * m);
    }
  }

  // ---------- Bitmap font (5x7, from Mozzarella Run) ----------
  const FONT = {
    A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
    D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
    G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14],
    J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
    M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
    P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
    S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
    V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
    Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
    0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31],
    3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14],
    6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14],
    9: [14, 17, 17, 15, 1, 2, 12],
    " ": [0, 0, 0, 0, 0, 0, 0], "!": [4, 4, 4, 4, 4, 0, 4], ":": [0, 12, 12, 0, 12, 12, 0],
    ".": [0, 0, 0, 0, 0, 12, 12], ",": [0, 0, 0, 0, 12, 4, 8], "-": [0, 0, 0, 31, 0, 0, 0],
    "+": [0, 4, 4, 31, 4, 4, 0], "/": [1, 1, 2, 4, 8, 16, 16], "?": [14, 17, 1, 2, 4, 0, 4],
    "'": [4, 4, 8, 0, 0, 0, 0], "*": [0, 17, 10, 4, 10, 17, 0], "=": [0, 0, 31, 0, 31, 0, 0],
    "&": [12, 18, 20, 8, 21, 18, 13], "(": [2, 4, 8, 8, 8, 4, 2], ")": [8, 4, 2, 2, 2, 4, 8], ">": [8, 4, 2, 1, 2, 4, 8], "<": [2, 4, 8, 16, 8, 4, 2],
  };
  function rect(x, y, w, h, c) { x = Math.round(x); y = Math.round(y); for (let yy = Math.max(0, y); yy < Math.min(H, y + h); yy++) { const a = Math.max(0, x), b = Math.min(W, x + w); if (b > a) buf.fill(c, yy * W + a, yy * W + b); } }
  function text(str, x, y, s = 1, col = UI.bone, align = "left") {
    const w = str.length * 6 * s - s;
    if (align === "center") x -= w / 2; else if (align === "right") x -= w;
    x = Math.round(x); y = Math.round(y);
    for (const [o, c] of [[s, UI.ink], [0, col]]) for (let i = 0; i < str.length; i++) { const g = FONT[str[i]] || FONT["?"]; for (let r = 0; r < 7; r++) for (let b = 0; b < 5; b++) if (g[r] & (16 >> b)) rect(x + (i * 6 + b) * s + o, y + r * s + o, s, s, c); }
  }

  function skyline() {                                          // rooftops behind the wall
    for (let x = 0; x < W; x++) {
      const k = Math.floor(x / 34), u = x / 34 - k, hh = hash(k, 4), roof = 100 - hh * 26 + Math.abs(u - 0.5 - (hash(k, 5) - 0.5) * 0.3) * 44;
      const ch = u > 0.68 && u < 0.84 ? 74 - hh * 20 : 999, top = Math.floor(Math.min(roof, ch));
      for (let y = Math.max(0, top); y < VH; y++) {
        const b = BAYER[(y & 3) * 4 + (x & 3)], f = clamp((y - 80) / 70, 0, 1), wy = y - (118 - hh * 26), wu = x - k * 34, win = wu > 12 && wu < 20 && wu !== 16 && wy > 0 && wy < 10 && wy !== 4 && hash(k, 8) > 0.5;
        buf[y * W + x] = win ? pack(153, 94, 34) : pack(quant(16 + f * 34, b), quant(20 + f * 42, b), quant(38 + f * 54, b));
      }
    }
  }
  const WALL_Y = 146;
  function wallTop(sel) {
    for (let y = WALL_Y - 3; y < VH; y++) for (let x = 0; x < W; x++) {
      const b = BAYER[(y & 3) * 4 + (x & 3)], d = Math.hypot((x - 54 - sel * 106) / 62, (y - WALL_Y) / 34), w = Math.max(0, 1 - d), cap = y < WALL_Y + 5, i = y * W + x;
      const row = cap ? 0 : 1 + ((y - WALL_Y - 5) >> 3), bw = cap ? 34 : 18, u = x + (row & 1) * (bw >> 1), hh = hash(Math.floor(u / bw), row + 3), m = (!cap && (y - WALL_Y - 5) % 8 === 0) || u % bw === 0 || y === WALL_Y + 4;
      const k = m ? 0.45 : cap ? 1.25 + hh * 0.3 - (y - WALL_Y) * 0.05 : 0.65 + hh * 0.4;
      buf[i] = pack(quant((34 + w * 92) * k, b), quant((36 + w * 54) * k, b), quant((54 + w * 8) * k, b)); zb[i] = 0.1;
    }
  }

  // =====================================================================
  //  GRUESOME COMPANY — same lofting technique as the cats, other palettes
  // =====================================================================
  const RP = {
    coat: ramp(["#050605", "#0b0e0d", "#141a18", "#202825", "#2f3a35", "#46544c", "#66786a", "#93a68f"]), coatW: ramp(["#050605", "#0e0d0a", "#1b1811", "#2e2716", "#4a3d1d", "#74602c", "#a08a45", "#cfc07a"]),
    sack: ramp(["#120f0c", "#211c16", "#362f25", "#4f4536", "#6d604b", "#8c7d63", "#a99a7c", "#c9bb9a"]), dead: ramp(["#0a0f0d", "#16201c", "#26352e", "#3b5044", "#54705c", "#738f76", "#97ad8f", "#c0cfae"]),
    rat: ramp(["#070506", "#100c0d", "#1c1516", "#2a2021", "#3d2f2f", "#564342", "#76605c", "#9d8880"]), ratW: ramp(["#070506", "#120b09", "#22140e", "#392113", "#5a351b", "#835028", "#ad7238", "#d39a56"]),
    robe: ramp(["#060507", "#0c0a0f", "#15121a", "#201c28", "#2f2a3a", "#474056", "#675f78", "#938aa4"]), robeW: ramp(["#060507", "#0f0a0a", "#1c1312", "#2f1f1a", "#4d3322", "#7a5230", "#a87a44", "#d8ac68"]), brass: ramp(["#120d06", "#241a0c", "#3a2a12", "#57401c", "#7a5c2a", "#a08040", "#c8a860", "#f0d898"]), suit: ramp(["#0a0c0c", "#141a1a", "#202a2a", "#2e3c3a", "#42544f", "#5c716a", "#7d9389", "#aabdb0"]),
    brown: ramp(["#080605", "#130e0b", "#1f1711", "#2e221a", "#433226", "#5f4936", "#83684e", "#b09372"]), navy: ramp(["#05060a", "#0a0d16", "#111726", "#1b2439", "#293551", "#3d4d70", "#5b6f96", "#8ea2c4"]), skin: ramp(["#1a1310", "#2e221c", "#463429", "#63493a", "#85644f", "#a98268", "#cca488", "#ecc9ae"]), crow: ramp(["#030305", "#07070c", "#0d0e16", "#161823", "#232737", "#394058", "#5a6686", "#8c9cc0"]),
    fish: ramp(["#12303a", "#1b4652", "#2a6672", "#3f8c95", "#63b4b6", "#8fd6d2", "#bff0e8", "#f0fffa"]), gold: ramp(["#3a2408", "#5c3a0c", "#855612", "#b27a1a", "#d89f28", "#f0c548", "#ffe27a", "#fff6c8"]), bone: ramp(["#14130f", "#2a2820", "#454235", "#65614e", "#87826a", "#a8a287", "#c8c2a6", "#e9e2cc"]),
  };
  function xform(pos, yaw, k = 1) { const c = Math.cos(yaw), s = Math.sin(yaw); return { wd: (d) => [-c * d[0] + s * d[2], d[1], s * d[0] + c * d[2]], wp: (p) => [pos[0] + (-c * p[0] + s * p[2]) * k, pos[1] + p[1] * k, pos[2] + (s * p[0] + c * p[2]) * k] }; }
  function lightFor(p, amt = 2) {                                // strongest lamp near p, plus a moon cheated behind the subject
    let best = null, ba = 0; for (const l of lamps) { const d2 = (l.x - p[0]) ** 2 + (l.y - p[1] - 0.5) ** 2 + (l.z - p[2]) ** 2 + 2.5, q = l.f / (1 + 0.16 * d2); if (q > ba) { ba = q; best = l; } }
    if (best) { LT.lamp = norm([best.x - p[0], best.y - p[1] - 0.4, best.z - p[2]]); LT.lampAmt = clamp(ba * amt, 0, 0.8); } else LT.lampAmt = 0;
    LT.V = norm([cam.x - p[0], cam.y - p[1] - 0.5, cam.z - p[2]]); LT.moon = norm([cam.f[0] * 0.7 - cam.r[0] * 0.35, 0.75, cam.f[2] * 0.7 - cam.r[2] * 0.35]); LT.key = norm([LT.V[0] * 0.6 - cam.r[0] * 0.6, 0.65, LT.V[2] * 0.6 - cam.r[2] * 0.6]);
  }
  const visible = (p, r) => { const v = view(p); return v[2] > -r && v[2] < 45 && Math.abs(v[0]) < Math.max(0, v[2]) * (CX / cam.foc) + r * 1.6 ? v[2] : -1; };
  const K7 = () => 7, K5 = () => 5, c1 = (nodes, ref = [1, 0, 0]) => ({ nodes, ref });
  function dot2(p, col, r = 1, bias = 1.03) { const q = scr(p); if (q[2] > 6) return q; const n = Math.max(1, Math.round(r * cam.foc * q[2])), X0 = Math.round(q[0] - n / 2), Y0 = Math.round(q[1] - n / 2), xa = Math.max(0, X0), xb = Math.min(W, X0 + n), yb = Math.min(VH, Y0 + n), z = q[2] * bias; for (let Y = Math.max(0, Y0); Y < yb; Y++) for (let X = xa, i = Y * W + xa; X < xb; X++, i++) if (z >= zb[i]) buf[i] = col; return q; }

  // ---------- The catchers ----------
  function drawCatcher(k) {
    const p = [k.x, k.y, k.z], dep = visible([k.x, k.y + 1.5, k.z], 1.6); if (dep < 0) return;
    const id = k.form.id, { wd, wp } = xform(p, k.a), ph = k.ph, ch = k.mode === "chase" ? 1 : 0, sw = Math.sin(ph) * 0.14, bob = Math.abs(Math.sin(ph)) * 0.05, hunch = ch * 0.22 + (k.mode === "look" ? 0.08 : 0), tw = Math.sin(time * 17) * 0.012 + (hash(Math.floor(time * 7), k.x | 0) > 0.93 ? 0.05 : 0), lk = k.look || 0;
    lightFor([k.x, k.y + 1.4, k.z], 2.2); LT.keyAmt = 0.3; LT.rim = 1.25; LT.amb = 0.12; const C1 = id === "diver" ? RP.suit : id === "doctor" ? RP.robe : RP.coat, C2 = id === "diver" ? RP.brass : id === "doctor" ? RP.robeW : RP.coatW; setRamp(C1, C2, dep);
    const body = [], legH = id === "diver" ? 0.95 : 1.55, wide = id === "diver" ? 1.75 : 1;
    if (id !== "doctor") for (const s of [-1, 1]) { const g = Math.sin(ph + (s > 0 ? 0 : Math.PI)), l = Math.max(0, Math.cos(ph + (s > 0 ? 0 : Math.PI))) * (id === "diver" ? 0.1 : 0.16), st = id === "diver" ? 0.22 : 0.36, w = id === "diver" ? 2.1 : 1; body.push(c1([[s * 0.15 * wide, legH + bob, 0, 0.1 * wide, 0.1 * wide], [s * 0.17 * wide, legH * 0.55, 0.12 + g * st * 0.4, 0.055 * w, 0.06 * w], [s * 0.17 * wide, 0.1 + l, g * st, 0.045 * w, 0.05 * w]]), c1([[s * 0.17 * wide, 0.05 + l, g * st - 0.1, 0.03, 0.02], [s * 0.17 * wide, 0.06 + l, g * st, 0.08 * Math.sqrt(w), 0.06 * w], [s * 0.18 * wide, 0.05 + l, g * st + 0.24, 0.06 * Math.sqrt(w), 0.03 * w], [s * 0.18 * wide, 0.07 + l, g * st + 0.32, 0.01, 0.01]])); }
    const flap = Math.sin(time * 5 + k.x) * 0.04 * (0.5 + windAt()), hand = [-0.46 + sw * 0.5, 1.5 + bob, 1.0 + sw], claw = ch ? [0.3 + Math.sin(time * 9) * 0.05, 1.05, 1.15] : [0.48, 1.0 + bob, 0.25 - sw];
    let H = [tw, 2.5 + bob - ch * 0.12, 0.66 + hunch * 1.3];
    if (id === "diver") {
      H = [tw * 0.5, 1.62 + bob, 0.12 + hunch * 0.4]; hand[0] = -0.62; hand[1] = 0.8 + bob; hand[2] = 0.3 + sw + ch * 0.6; claw[0] = 0.62; claw[1] = ch ? 1.0 : 0.75; claw[2] = ch ? 0.85 : 0.2 - sw;
      body.push(c1([[0, 0.82, 0, 0.34, 0.27], [0, 1.0 + bob, 0, 0.38, 0.3], [0, 1.2 + bob, 0.02, 0.4, 0.3], [0, 1.38 + bob, 0.04, 0.36, 0.26], [0, 1.46 + bob, 0.05, 0.12, 0.12]]), c1([[-0.36, 1.32 + bob, 0.03, 0.14, 0.14], [-0.56, 1.02 + bob, 0.1, 0.12, 0.12], [...hand, 0.1, 0.1]]), c1([[0.36, 1.32 + bob, 0.03, 0.14, 0.14], [0.56, 1.02 + bob, 0.1, 0.12, 0.12], [...claw, 0.1, 0.1]]));
      loft(body, wp, wd, true, K7, 1); setRamp(RP.brass, RP.brass, dep);
      loft([c1([[0, 1.36 + bob, 0.05, 0.4, 0.32], [0, 1.44 + bob, 0.05, 0.36, 0.29], [0, 1.47 + bob, 0.05, 0.2, 0.2]]), c1([[H[0], H[1] - 0.24, H[2], 0.18, 0.18], [H[0], H[1] - 0.1, H[2], 0.28, 0.28], [H[0], H[1] + 0.08, H[2], 0.28, 0.28], [H[0], H[1] + 0.22, H[2], 0.17, 0.17], [H[0], H[1] + 0.28, H[2], 0.02, 0.02]])], wp, wd, false, () => 9, 1);
      loft([c1([[0, 1.5 + bob, -0.14, 0.045, 0.045], [0.1, 1.9 + bob, -0.5, 0.04, 0.04], [0.2 + sw, 1.1, -0.85, 0.04, 0.04], [0.1, 0.05, -1.5, 0.04, 0.04]])], wp, wd, true, K5, 0.7);
      LL[0] = 0.9; LL[1] = 0.7; hair(scr(wp(hand)), scr(wp([hand[0], hand[1] - 0.45, hand[2] + 0.05])), 1, 1, 1.01); hair(scr(wp([hand[0], hand[1] - 0.45, hand[2] + 0.05])), scr(wp([hand[0] + 0.14, hand[1] - 0.5, hand[2] + 0.16])), 1, 1, 1.01);
    } else if (id === "doctor") {
      body.push(c1([[0, 0.03, -0.05 - flap, 0.5, 0.42], [0, 0.5, -0.02, 0.36, 0.3], [0, 1.2 + bob, 0, 0.25, 0.2], [0, 1.75 + bob, 0.1 + hunch * 0.6, 0.31, 0.22], [0, 2.02 + bob, 0.22 + hunch, 0.22, 0.17], [0, 2.1 + bob, 0.28 + hunch, 0.05, 0.05]])); H = [tw, 2.12 + bob, 0.36 + hunch];
      const hL = [0.5, 1.6 + bob + sw * 0.4, 0.62]; claw[0] = -0.4; claw[1] = ch ? 1.1 : 0.85; claw[2] = ch ? 1.05 : 0.3;
      body.push(c1([[0.26, 1.85 + bob, 0.16 + hunch, 0.11, 0.11], [0.5, 1.5 + bob, 0.3, 0.1, 0.1], [...hL, 0.07, 0.07]]), c1([[-0.26, 1.85 + bob, 0.16 + hunch, 0.11, 0.11], [-0.48, 1.35 + bob, 0.25 + ch * 0.3, 0.1, 0.1], [...claw, 0.06, 0.06]]), c1([[H[0], H[1] - 0.2, H[2] - 0.04, 0.12, 0.12], [H[0], H[1], H[2] - 0.05, 0.22, 0.22], [H[0], H[1] + 0.16, H[2] - 0.08, 0.2, 0.2], [H[0], H[1] + 0.25, H[2] - 0.12, 0.02, 0.02]]));
      loft(body, wp, wd, true, K7, 1); loft([c1([[H[0], H[1] + 0.13, H[2] - 0.05, 0.05, 0.05], [H[0], H[1] + 0.14, H[2] - 0.05, 0.42, 0.4], [H[0], H[1] + 0.18, H[2] - 0.05, 0.4, 0.38], [H[0], H[1] + 0.19, H[2] - 0.05, 0.2, 0.2], [H[0], H[1] + 0.36, H[2] - 0.07, 0.18, 0.18], [H[0], H[1] + 0.37, H[2] - 0.07, 0.02, 0.02]])], wp, wd, true, K7, 1);
      setRamp(RP.sack, RP.sack, dep); loft([c1([[H[0], H[1], H[2] + 0.06, 0.15, 0.16], [H[0], H[1] - 0.03, H[2] + 0.2, 0.11, 0.1], [H[0], H[1] - 0.11, H[2] + 0.42, 0.055, 0.05], [H[0], H[1] - 0.24, H[2] + 0.62, 0.008, 0.008]])], wp, wd, true, K7, 1);
      LL[0] = 0.4; LL[1] = 0.5; hair(scr(wp([hL[0], 0.05, hL[2] + 0.05])), scr(wp([hL[0], 2.15, hL[2] + 0.1])), 1, 1, 1.01); hair(scr(wp([hL[0], 2.15, hL[2] + 0.1])), scr([k.lx, k.ly + 0.15, k.lz]), 1, 1, 1.01);
    } else {
      body.push(c1([[0, 0.72, -0.08 - flap, 0.4, 0.3], [0, 1.1, -0.03, 0.31, 0.25], [0, 1.6 + bob, 0, 0.22, 0.18], [0, 2.05 + bob, 0.08 + hunch * 0.4, 0.27, 0.21], [0, 2.4 + bob, 0.22 + hunch, 0.34, 0.2], [0, 2.52 + bob, 0.34 + hunch, 0.17, 0.12], [0, 2.54 + bob, 0.4 + hunch, 0.03, 0.03]]));
      body.push(c1([[-0.3, 2.36 + bob, 0.26 + hunch, 0.1, 0.1], [-0.52, 1.9 + bob, 0.5 + hunch, 0.075, 0.075], [...hand, 0.05, 0.05]]), c1([[0.3, 2.36 + bob, 0.26 + hunch, 0.1, 0.1], [0.56, 1.75 + bob, 0.3 + ch * 0.45, 0.07, 0.07], [...claw, 0.045, 0.045]]));
      loft(body, wp, wd, true, K7, 1); setRamp(RP.sack, RP.sack, dep);
      loft([c1([[0, 2.46 + bob, 0.36 + hunch, 0.07, 0.07], [H[0] * 0.5, H[1] - 0.08, H[2] - 0.1, 0.06, 0.07]]), c1([[H[0], H[1] - 0.24, H[2] + 0.03, 0.03, 0.03], [H[0], H[1] - 0.17, H[2] + 0.03, 0.12, 0.12], [H[0], H[1], H[2], 0.18, 0.19], [H[0], H[1] + 0.15, H[2] - 0.02, 0.15, 0.16], [H[0], H[1] + 0.2, H[2] - 0.02, 0.03, 0.03]])], wp, wd, false, K7, 1);
      setRamp(RP.coat, RP.coatW, dep); const hy = H[1] + 0.13; loft([c1([[H[0], hy, H[2], 0.05, 0.05], [H[0], hy + 0.01, H[2], 0.33, 0.31], [H[0], hy + 0.04, H[2], 0.31, 0.29], [H[0], hy + 0.05, H[2], 0.17, 0.17]]), c1([[H[0], hy, H[2], 0.17, 0.17], [H[0] + 0.03, hy + 0.34, H[2] - 0.04, 0.16, 0.16], [H[0] + 0.12, hy + 0.66, H[2] - 0.16, 0.19, 0.18], [H[0] + 0.12, hy + 0.67, H[2] - 0.16, 0.02, 0.02]])], wp, wd, true, K7, 1);
      LL[0] = 0; LL[1] = 0; const FZ = (x, y) => wp([H[0] + x, H[1] + y, H[2] + 0.195 - Math.abs(x) * 0.35 - Math.abs(y) * 0.15]); for (let j = -4; j < 4; j++) { hair(scr(FZ(j * 0.03, -0.075 + Math.abs(j) * 0.011)), scr(FZ((j + 1) * 0.03, -0.075 + Math.abs(j + 1) * 0.011)), 0, 0, 1.02); hair(scr(FZ(j * 0.03 + 0.015, -0.11 + Math.abs(j) * 0.011)), scr(FZ(j * 0.03 + 0.015, -0.04 + Math.abs(j) * 0.011)), 0, 0, 1.02); }
      LL[0] = 0.5; LL[1] = 0.2; hair(scr(wp(hand)), scr([k.lx, k.ly + 0.2, k.lz]), 1, 1, 1.01);
    }
    setRamp(RP.sack, RP.sack, dep); const fing = []; if (id !== "diver") for (let j = 0; j < 4; j++) { const s = (j - 1.5) * 0.05, cu = Math.sin(time * 4 + j) * 0.04; fing.push(c1([[claw[0] + s, claw[1], claw[2] + 0.02, 0.02, 0.02], [claw[0] + s * 2.2, claw[1] - 0.15, claw[2] + 0.12 + cu, 0.016, 0.016], [claw[0] + s * 2.4, claw[1] - 0.34, claw[2] + 0.08 + cu * 2, 0.004, 0.004]])); } loft(fing, wp, wd, true, K5, 1);
    // eyes follow where he is looking
    const fw = dot(wd([0, 0, 1]), norm([cam.x - k.x, 0, cam.z - k.z])); if (id !== "diver" && fw > 0.05) for (const s of [-1, 1]) { const e = id === "doctor" ? [H[0] + s * 0.085, H[1] + 0.05, H[2] + 0.2] : [H[0] + s * 0.07, H[1] + 0.035, H[2] + 0.17]; dot2(wp(e), UI.ink, 0.085, 1.02); const q = dot2(wp([e[0] + Math.sin(lk) * 0.02, e[1], e[2]]), ch ? pk("#ff4a2a") : id === "doctor" ? pk("#f0b0ff") : pk("#b8ff8a"), 0.035, 1.03), g = ch ? [190, 40, 20] : k.form.c.map((v) => v * 150); glow(q[0], q[1], clamp(66 / dep, 4, 26), g, 0.7, q[2] * 1.06); }
    // the lamp itself
    const lp = [k.lx, k.ly, k.lz], hot = ch ? pk("#ffd0a0") : id === "doctor" ? pk("#fbe4ff") : id === "diver" ? pk("#fff6d8") : pk("#e8ffd0");
    if (id === "diver") { if (fw > 0.1) { const q = dot2(wp([H[0], H[1], H[2] + 0.28]), UI.ink, 0.34, 1.02); dot2(wp([H[0], H[1], H[2] + 0.3]), hot, 0.26, 1.04); glow(q[0], q[1], clamp(220 / dep, 8, 70), ch ? [220, 60, 30] : [210, 180, 110], 0.8, q[2] * 1.1); LL[0] = 0.2; LL[1] = 0; for (const o of [-0.05, 0.05]) hair(scr(wp([H[0] + o, H[1] - 0.13, H[2] + 0.31])), scr(wp([H[0] + o, H[1] + 0.13, H[2] + 0.31])), 1, 1, 1.05); } }
    else { setRamp(C1, C2, dep); loft([c1([[0, 0.2, 0, 0.02, 0.02], [0, 0.13, 0, 0.12, 0.12], [0, 0.11, 0, 0.03, 0.03]]), c1([[0, -0.16, 0, 0.02, 0.02], [0, -0.15, 0, 0.11, 0.11], [0, -0.11, 0, 0.09, 0.09]])], (q) => [lp[0] + q[0], lp[1] + q[1], lp[2] + q[2]], (d) => d, true, K5, 1); dot2(lp, hot, 0.17, 1.02); }
  }
  // ---------- Townsfolk ----------
  function drawFolk(f) {
    const dep = visible([f.x, f.y + 0.9, f.z], 1); if (dep < 0 || dep > 34) return; if (f.kind === "sleeper") { drawSleeper(f, dep); return; } const mad = f.mad > 0 ? 1 : 0, fist = f.fist || 0, warn = f.warn > 0 ? 1 : 0; const sit = f.sit ? 0.42 : 0, ph = f.ph, mv = clamp(f.v, 0, 1), k = f.kind, tall = 0.94 + f.seed * 0.12, { wd, wp } = xform([f.x, f.y - sit, f.z], f.a, tall);
    const g = Math.sin(ph) * (0.2 + mad * 0.2) * mv, stomp = warn ? Math.max(0, Math.sin(time * 9 + f.seed * 5)) * 0.07 : 0, bow = mad * 0.16 + warn * (0.1 + Math.sin(time * 13) * 0.02) + (f.bow || 0) * 0.28 + (k === "widow" ? 0.06 : 0) + (f.sit ? 0.1 + Math.sin(time * 0.7 + f.seed * 9) * 0.04 : 0), dig = f.dig ? Math.sin(f.act * 2.618) * (1 - clamp((f.pet || 0) * 2, 0, 1)) : 0, sway = k === "drunk" ? Math.sin(time * 1.4 + f.seed * 9) * 0.07 : 0, play = k === "fiddler" ? Math.sin(time * 16) * 0.1 : 0, br = Math.sin(time * 1.6 + f.seed * 20) * 0.008;
    lightFor([f.x, f.y + 1, f.z], 2); LT.keyAmt = 0.3; LT.rim = 1.15; LT.amb = 0.12; const R1 = k === "widow" ? RP.robe : k === "sailor" ? RP.navy : k === "gent" ? RP.coat : RP.brown, R2 = k === "widow" ? RP.robeW : RP.ratW; setRamp(R1, R2, dep);
    const b = [], lean = 0.1 * bow + dig * 0.12 + (f.dig ? 0.2 : 0), H = [sway + 0, 1.56 - bow * 0.5 - Math.abs(dig) * 0.12 * (f.dig ? 1 : 0), 0.04 + bow * 0.75 + lean * 1.2];
    if (k === "widow") b.push(c1([[0, 0.02, 0, 0.36, 0.33], [0, 0.5, 0, 0.26, 0.23], [0, 0.95, 0, 0.16, 0.14], [sway, 1.2, lean * 0.8, 0.21, 0.15], [sway, 1.38 - bow * 0.3, lean + bow * 0.4, 0.14, 0.12], [sway, 1.42 - bow * 0.3, lean + bow * 0.5, 0.04, 0.04]]));
    else { for (const s of [-1, 1]) b.push(f.sit ? c1([[s * 0.1, 0.88, 0, 0.09, 0.09], [s * 0.12, 0.86, 0.36, 0.07, 0.07], [s * 0.12, 0.46, 0.4, 0.06, 0.06], [s * 0.12, 0.43, 0.5, 0.05, 0.03]]) : c1([[s * 0.1, 0.8, 0, 0.09, 0.09], [s * 0.1, 0.4, s * g * 0.6 + 0.03, 0.065, 0.065], [s * 0.1, 0.06 + (s > 0 ? stomp : 0), s * g, 0.05, 0.06], [s * 0.1, 0.03, s * g + 0.13, 0.04, 0.02]])); b.push(c1([[0, f.sit ? 0.8 : 0.55, -0.02, 0.2, 0.17], [0, 0.95, 0, 0.17, 0.14], [sway, 1.2 + br, lean * 0.7, 0.22, 0.15], [sway, 1.38 - bow * 0.3, lean + bow * 0.35, 0.17, 0.12], [sway, 1.43 - bow * 0.3, lean + bow * 0.45, 0.05, 0.05]])); }
    const rch = Math.sin(time * 13 + f.seed * 9), alt = Math.sin(time * 1.9 + f.seed * 20) > 0, FA = mad ? [-0.22, 1.42 + rch * 0.12, 0.42] : alt ? [-0.3, 1.74 + rch * 0.11, 0.2 + rch * 0.05] : [-0.3, 1.0, 0.2], FB = mad ? [0.22, 1.5 - rch * 0.12, 0.36] : alt ? [0.12, 1.3, 0.52 + rch * 0.02] : [0.3, 1.74 + rch * 0.11, 0.2 + rch * 0.05], bl = (u, v) => (fist > 0.02 ? u.map((n, i) => mixn(n, v[i], fist)) : u), hA = bl(f.dig ? [-0.1, 0.8 + dig * 0.2, 0.45 + dig * 0.12] : f.kind === "fiddler" ? [-0.12 + play, 1.28, 0.34] : f.sit ? [-0.12, 1.02 + Math.max(0, Math.sin(time * 0.5 + f.seed * 30) - 0.8) * 1.6, 0.34] : k === "widow" ? [-0.08, 1.05, 0.28] : [-0.27, 0.78, -g * 0.9], FA), hB = bl(f.dig ? [0.12, 0.95 + dig * 0.2, 0.3 + dig * 0.1] : f.kind === "fiddler" ? [0.22, 1.32, 0.36] : f.sit ? [0.2, 1.0, 0.32] : k === "widow" ? [0.08, 1.05, 0.28] : [0.27, 0.78, g * 0.9], FB), sy = 1.33 - bow * 0.3, sz = lean + bow * 0.3;
    for (const [s, h] of [[-1, hA], [1, hB]]) b.push(c1([[sway + s * 0.19, sy, sz, 0.065, 0.065], [(sway + s * 0.25 + h[0]) / 2 + s * 0.05, (sy + h[1]) / 2 - 0.04, (sz + h[2]) / 2 - 0.04, 0.055, 0.055], [...h, 0.04, 0.04]]));
    loft(b, wp, wd, true, K5, 1);
    if (k === "gent") loft([c1([[H[0], H[1] + 0.09, H[2], 0.17, 0.17], [H[0], H[1] + 0.11, H[2], 0.17, 0.17], [H[0], H[1] + 0.115, H[2], 0.1, 0.1], [H[0] + 0.01, H[1] + 0.32, H[2] - 0.02, 0.105, 0.105], [H[0] + 0.01, H[1] + 0.325, H[2] - 0.02, 0.01, 0.01]])], wp, wd, true, K7, 1);
    else if (k === "widow") loft([c1([[H[0], H[1] - 0.16, H[2] - 0.06, 0.13, 0.12], [H[0], H[1], H[2] - 0.05, 0.15, 0.15], [H[0], H[1] + 0.13, H[2] - 0.05, 0.11, 0.12], [H[0], H[1] + 0.17, H[2] - 0.06, 0.01, 0.01]])], wp, wd, true, K7, 1);
    else loft([c1([[H[0], H[1] + 0.06, H[2] + 0.03, 0.135, 0.15], [H[0], H[1] + 0.1, H[2], 0.14, 0.14], [H[0], H[1] + 0.17, H[2] - 0.03, 0.1, 0.1], [H[0], H[1] + 0.18, H[2] - 0.03, 0.01, 0.01]])], wp, wd, true, K7, 1);
    setRamp(RP.skin, RP.skin, dep); const tc = (f.see || 0) * f.toCat, hx = H[0] + Math.sin(-tc) * 0.02, fz = k === "widow" ? 0.03 : 0;
    loft([c1([[hx, H[1] - 0.13, H[2] + 0.02 + fz, 0.05, 0.05], [hx, H[1] - 0.06, H[2] + 0.015 + fz, 0.085, 0.095], [hx, H[1] + 0.03, H[2] + fz, 0.1, 0.11], [hx, H[1] + 0.12, H[2] - 0.01 + fz, 0.07, 0.07], [hx, H[1] + 0.13, H[2] + fz, 0.01, 0.01]]), c1([[...hA, 0.03, 0.03], [hA[0], hA[1] - 0.05, hA[2] + 0.04, 0.025, 0.025]]), c1([[...hB, 0.03, 0.03], [hB[0], hB[1] - 0.05, hB[2] + 0.04, 0.025, 0.025]])], wp, wd, false, K7, 0.85);
    if (fist > 0.3) loft([hA, hB].map((h) => c1([[h[0], h[1] - 0.055, h[2], 0.02, 0.02], [h[0], h[1], h[2] + 0.01, 0.062, 0.062], [h[0], h[1] + 0.055, h[2] + 0.01, 0.025, 0.025]])), wp, wd, true, K5, 1);
    if (f.mouth > 0 || mad || warn) dot2(wp([hx, H[1] - 0.062, H[2] + 0.1 + fz]), UI.ink, f.mouth > 0 ? 0.035 + 0.035 * Math.abs(Math.sin(time * 15)) * (1 + fist * 0.6) : 0.028, 1.03);
    for (const s of [-1, 1]) dot2(wp([hx + s * 0.04 - Math.sin(tc) * 0.03, H[1] + 0.02 - (f.see || 0) * 0.015, H[2] + 0.105 + fz]), UI.ink, 0.034, 1.02); if (mad) { for (const s of [-1, 1]) { const q = dot2(wp([hx + s * 0.04, H[1] + 0.02, H[2] + 0.12 + fz]), pk("#ff6a3a"), 0.018, 1.03); glow(q[0], q[1], clamp(26 / dep, 2, 12), [150, 40, 20], 0.5, q[2] * 1.06); } }
    LL[0] = 0.5; LL[1] = 0.5 * LT.lampAmt + 0.1;
    if (f.dig && !(f.pet > 0.5)) { hair(scr(wp([hB[0], hB[1] + 0.3, hB[2] - 0.2])), scr(wp([hA[0], hA[1] - 0.45, hA[2] + 0.35])), 1, 1, 1.01); hair(scr(wp([hA[0] - 0.07, hA[1] - 0.45, hA[2] + 0.35])), scr(wp([hA[0] + 0.07, hA[1] - 0.6, hA[2] + 0.45])), 1.3, 1.3, 1.01); }
    if (k === "widow" && !f.inside) { const q = dot2(wp([0, 1.17, 0.33]), pk("#ffe0a0"), 0.05); glow(q[0], q[1], clamp(70 / dep, 4, 30), [180, 110, 40], 0.6, q[2] * 1.08); }
    if (k === "gent" && f.wait > 0) { const q = dot2(wp([hx + 0.03, H[1] - 0.06, H[2] + 0.2]), Math.sin(time * 1.3 + f.seed * 9) > 0.4 ? pk("#ff8a3a") : pk("#8a3a1a"), 0.025); if (Math.random() < 0.06) { const w = wp([hx, H[1], H[2] + 0.22]); parts.push({ x: w[0], y: w[1], z: w[2], vx: windAt() * 0.4, vy: 0.3, vz: 0, life: 1.2, c: UI.dim, g: 0 }); } glow(q[0], q[1], 4, [160, 60, 20], 0.4, q[2] * 1.05); }
    if (f.sit && f.kind !== "fiddler") { setRamp(RP.brass, RP.brass, dep); loft([c1([[hA[0], hA[1] - 0.06, hA[2] + 0.07, 0.04, 0.04], [hA[0], hA[1] + 0.07, hA[2] + 0.07, 0.045, 0.045]])], wp, wd, true, K5, 1); }
    if (k === "fiddler" && !mad) { setRamp(RP.brown, RP.ratW, dep); loft([c1([[0.06, 1.36, 0.2, 0.07, 0.03], [0.12, 1.35, 0.3, 0.05, 0.03], [0.2, 1.33, 0.36, 0.02, 0.015]])], wp, wd, true, K5, 1); LL[0] = 0.8; hair(scr(wp([hA[0], hA[1], hA[2]])), scr(wp([hA[0] + 0.45, hA[1] + 0.12, hA[2] - 0.02])), 1, 1, 1.02); }
  }
  function drawSleeper(f, dep) {
    const up = clamp((f.awake || 0) * 2, 0, 1), { wd, wp } = xform([f.x, f.y, f.z], f.a), br = Math.sin(time * 1.1 + f.seed * 9) * 0.025; lightFor([f.x, f.y, f.z]); LT.keyAmt = 0.32; LT.rim = 1; LT.amb = 0.16;
    setRamp(RP.sack, RP.sack, dep); loft([c1([[0, -0.02, -0.22, 0.02, 0.02], [0, 0.03, -0.2, 0.3, 0.07], [0, 0.03, 0.12, 0.3, 0.07], [0, -0.02, 0.15, 0.02, 0.02]])], wp, wd, true, K7, 1.1);
    setRamp(f.seed > 0.5 ? RP.navy : RP.brown, RP.ratW, dep); loft([c1([[0, 0, 0.12, 0.2, 0.04], [0, 0.06 + br, 0.35, 0.3, 0.17], [0, 0.04 + br * 0.5, 0.8, 0.28, 0.14], [0, 0.03, 1.2, 0.22, 0.12], [0, 0, 1.42, 0.16, 0.03]])], wp, wd, false, K7, 1);
    const H = [0, 0.14 + up * 0.5, 0.02 + up * 0.2]; if (up > 0.1) { setRamp(RP.sack, RP.sack, dep); loft([c1([[0, 0.05, 0.3, 0.2, 0.16], [0, 0.3 * up + 0.05, 0.25, 0.2, 0.14], [0, H[1] - 0.12, 0.2, 0.06, 0.06]])], wp, wd, true, K7, 1); }
    setRamp(RP.skin, RP.skin, dep); loft([c1([[0, H[1] - 0.11, H[2] + 0.04, 0.05, 0.05], [0, H[1] - 0.03, H[2], 0.1, 0.105], [0, H[1] + 0.06, H[2], 0.1, 0.1], [0, H[1] + 0.12, H[2], 0.02, 0.02]])], wp, wd, false, K7, 0.95);
    setRamp(RP.bone, RP.bone, dep); loft([c1([[0, H[1] + 0.05, H[2] - 0.02, 0.115, 0.115], [0, H[1] + 0.12, H[2] - 0.05, 0.1, 0.1], [0.05, H[1] + 0.2, H[2] - 0.15, 0.05, 0.05], [0.12, H[1] + 0.12, H[2] - 0.26, 0.015, 0.015]])], wp, wd, true, K5, 1);
    if (up > 0.2) for (const s of [-1, 1]) dot2(wp([s * 0.04, H[1] + 0.02, H[2] + 0.11]), UI.ink, 0.04, 1.03); else if (dep < 9) { const u = (time * 0.35 + f.seed) % 1, q = scr(wp([0.1 + u * 0.15, 0.3 + u * 0.45, 0])); if (q[2] > zb[clamp(q[1] | 0, 0, VH - 1) * W + clamp(q[0] | 0, 0, W - 1)] && u < 0.85) text("Z", q[0], q[1], 1, UI.grey); }
  }
  function drawCrow(c) {
    const dep = visible([c.x, c.y, c.z], 0.6); if (dep < 0 || dep > 36) return; const { wd, wp } = xform([c.x, c.y, c.z], c.a, 1.15), fly = c.fly > 0 ? 1 : 0, flap = Math.sin(time * 19 + c.ph) * 0.9, peck = !fly && c.t < 0.5 ? 0.06 : 0, hop = fly ? 0 : Math.max(0, Math.sin(time * 0.8 + c.ph) - 0.9) * 0.3;
    lightFor([c.x, c.y, c.z]); LT.keyAmt = 0.3; LT.rim = 1.3; LT.amb = 0.08; setRamp(RP.crow, RP.robeW, dep);
    const b = [c1([[0, 0.1 + hop, -0.28, 0.035, 0.008], [0, 0.13 + hop, -0.14, 0.05, 0.035], [0, 0.17 + hop, 0, 0.07, 0.075], [0, 0.2 + hop, 0.09, 0.045, 0.05], [0, 0.27 + hop - peck, 0.14, 0.043, 0.045], [0, 0.27 + hop - peck, 0.18, 0.02, 0.02], [0, 0.25 + hop - peck * 1.6, 0.27, 0.004, 0.004]])];
    if (fly) for (const s of [-1, 1]) b.push(c1([[s * 0.05, 0.2, 0.02, 0.09, 0.012], [s * 0.26, 0.2 + flap * 0.14, 0, 0.1, 0.012], [s * 0.5, 0.2 + flap * 0.32, -0.08, 0.03, 0.006]], [0, 0, 1])); else for (const s of [-1, 1]) b.push(c1([[s * 0.06, 0.21 + hop, 0.05, 0.015, 0.04], [s * 0.07, 0.17 + hop, -0.06, 0.018, 0.05], [s * 0.04, 0.12 + hop, -0.22, 0.006, 0.02]]), c1([[s * 0.03, 0.1 + hop, 0, 0.009, 0.009], [s * 0.03, 0, 0.02, 0.009, 0.02]]));
    loft(b, wp, wd, true, K5, 1); if (dep < 12) for (const s of [-1, 1]) dot2(wp([s * 0.04, 0.28 + hop - peck, 0.15]), pk("#c83a2a"), 0.014);
  }
  function drawFriend(s) {                                        // strays and ghosts use the very same cats
    const dep = visible([s.x, s.y + 0.4, s.z], 0.9); if (dep < 0 || dep > 26) return; const D = DESIGNS[s.who], q = FURQ; FURQ = q * clamp(5 / dep, 0.12, 0.6); lightFor([s.x, s.y, s.z]); LT.rim = 1.1; LT.amb = 0.08;
    drawCat(D, { sit: 1, loaf: s.loaf || 0, t: time + s.x, phase: 0, wind: windAt(), hy: s.hy * (1 - s.paw), hp: -s.paw * 0.3, blink: Math.max(s.b.blink, s.paw * 0.7, (s.loaf || 0) * 0.6), ear: s.b.ear, paw: s.paw }, [s.x, s.y, s.z], s.a); FURQ = q;
  }
  function drawGhost(g) {
    const dep = visible([g.x, g.y + 0.4, g.z], 0.9); if (dep < 0 || dep > 32) return; const q = FURQ; FURQ = q * 0.3; LT.lampAmt = 0; LT.V = norm([cam.x - g.x, cam.y - g.y, cam.z - g.z]); LT.moon = norm([0, 1, 0.3]); LT.rim = 1.5; LT.amb = 0.28 + Math.sin(time * 2 + g.i) * 0.05; LT.key = LT.V;
    const rise = g.sit ? 1 : clamp(g.t / 1.4, 0, 1); drawCat(DESIGNS[[1, 0, 2, 1, 0][g.i]], g.sit ? { ghost: 1, sit: 1, t: time + g.i * 3, phase: 0, wind: 0.4, hy: clamp(-wrapPi(Math.atan2(P.x - g.x, P.z - g.z) - g.a), -0.9, 0.9) * (Math.hypot(P.x - g.x, P.z - g.z) < 10 ? 1 : 0), hp: 0, blink: 0, ear: 0 } : { ghost: 1, t: time, phase: g.ph, amp: g.t > 1.6 ? 1 : 0, run: g.t > 1.6 ? 1 : 0, air: g.t < 1.6 ? 0.5 : 0, vy: 0.5, wind: 1, hy: 0, hp: 0, blink: 0, ear: 0, crouch: 1 - rise }, [g.x, g.y, g.z], g.a); FURQ = q;
  }
  function drawRat(r) {
    if (r.hid > 0) return; const y = r.y || 0, p = [r.x, y, r.z], dep = visible(p, 0.5); if (dep < 0 || dep > 26) return; const sq = 1, { wd, wp } = xform(p, r.ang, 1.15), g = time * 22 * r.v, hop = Math.abs(Math.sin(g * 0.5)) * 0.02;
    lightFor(p); LT.keyAmt = 0.34; LT.rim = 1.1; LT.amb = 0.12; setRamp(RP.rat, RP.ratW, dep);
    const tail = []; for (let i = 0; i <= 5; i++) tail.push([Math.sin(time * 9 - i) * 0.03 * i * 0.6, 0.07 * sq + (i / 5) * 0.03, -0.2 - i * 0.075, 0.02 - i * 0.0032, 0.02 - i * 0.0032]);
    const b = [c1([[0, 0.11 * sq, -0.24, 0.01, 0.01], [0, (0.13 + hop) * sq, -0.14, 0.095, 0.1 * sq], [0, (0.15 + hop) * sq, 0, 0.1, 0.115 * sq], [0, (0.13 + hop) * sq, 0.13, 0.07, 0.075 * sq], [0, 0.12 * sq, 0.22, 0.05, 0.048 * sq], [0, 0.1 * sq, 0.32, 0.012, 0.012]]), c1(tail)];
    for (const s of [-1, 1]) { b.push(c1([[s * 0.045, 0.16 * sq, 0.14, 0.01, 0.01], [s * 0.06, 0.205 * sq, 0.135, 0.032, 0.014], [s * 0.065, 0.235 * sq, 0.13, 0.006, 0.006]])); for (const z of [-0.12, 0.12]) b.push(c1([[s * 0.06, 0.08, z, 0.02, 0.02], [s * 0.065, 0.01, z + Math.sin(g + z * 20 + s) * 0.05, 0.012, 0.02]])); }
    loft(b, wp, wd, true, K5, 1);
    for (const s of [-1, 1]) { const q = dot2(wp([s * 0.032, 0.145 * sq, 0.245]), pk("#ff3a24"), 0.022, 1.02); if (dep < 14) glow(q[0], q[1], clamp(16 / dep, 2, 9), [170, 26, 14], 0.6, q[2] * 1.05); }
  }
  function drawHand(g) {
    if (g.up <= 0.02) return; const dep = visible([g.x, g.y + 0.4, g.z], 0.7); if (dep < 0) return;
    const { wd, wp } = xform([g.x, g.y + (g.up - 1) * 1.02, g.z], Math.atan2(P.x - g.x, P.z - g.z)), cl = Math.sin(time * 6 + g.ph) * 0.06, full = g.up > 0.9 ? 1 : 0, b = [];
    lightFor([g.x, g.y + 0.5, g.z]); LT.keyAmt = 0.34; LT.rim = 1.2; LT.amb = 0.14; setRamp(RP.dead, RP.dead, dep);
    const sway = Math.sin(time * 3 + g.ph) * 0.08;
    b.push(c1([[0, -0.1, 0, 0.075, 0.075], [sway * 0.4, 0.3, 0.02, 0.062, 0.055], [sway, 0.62, 0.0, 0.05, 0.042], [sway, 0.72, 0.02, 0.085, 0.042], [sway, 0.83, 0.05, 0.1, 0.04], [sway, 0.87, 0.06, 0.05, 0.02]]));
    for (let j = 0; j < 4; j++) { const x = (j - 1.5) * 0.052; b.push(c1([[sway + x, 0.84, 0.05, 0.023, 0.023], [sway + x * 1.5, 0.96, 0.08 + cl, 0.02, 0.02], [sway + x * 1.6, 1.03 - full * 0.05, 0.18 + cl, 0.016, 0.016], [sway + x * 1.5, 0.98 - full * 0.06, 0.25 + cl * 1.4, 0.005, 0.005]])); }
    b.push(c1([[sway + 0.08, 0.74, 0.04, 0.024, 0.024], [sway + 0.16, 0.82, 0.1, 0.02, 0.02], [sway + 0.15, 0.88, 0.18 + cl, 0.005, 0.005]]));
    loft(b, wp, wd, true, K5, 1);
  }
  // A fish on yesterday's paper; as he eats, the flesh goes and the bones stay
  function drawFish(f) {
    if (f.milk) { const dep = visible([f.x, f.y, f.z], 0.4); if (dep < 0 || dep > 18) return; const { wd, wp } = xform([f.x, f.y, f.z], 0.4); lightFor([f.x, f.y, f.z]); LT.keyAmt = 0.5; LT.rim = 1; LT.amb = 0.2; setRamp(RP.bone, RP.bone, dep); loft([c1([[0, 0, 0, 0.1, 0.1], [0, 0.02, 0, 0.14, 0.14], [0, 0.065, 0, 0.2, 0.2], [0, 0.055, 0, 0.17, 0.17], [0, 0.04, 0, 0.02, 0.02]])], wp, wd, true, () => 9, 0.8); if (f.k < 0.95) { LT.amb = 0.75; loft([c1([[0, 0.074, 0, 0.175 * (1 - f.k * 0.5), 0.175 * (1 - f.k * 0.5)], [0, 0.08, 0, 0.01, 0.01]])], wp, wd, true, () => 9, 1.3); } return; }
    const dep = visible([f.x, f.y, f.z], 0.5); if (dep < 0 || dep > 26) return; const { wd, wp } = xform([f.x, f.y + 0.07, f.z], f.name === "THE KEEPER'S TROUT" ? 1.3 : f.ph, 2.1), k = f.k, e = 1 - k;
    lightFor([f.x, f.y, f.z]); LT.keyAmt = 0.5; LT.rim = 1.2; LT.amb = 0.36 + (f.got ? 0 : 0.1 * Math.sin(time * 2)); setRamp(RP.sack, RP.sack, dep);
    const pa = [[-0.2, -0.045, -0.26], [0.19, -0.045, -0.3], [0.22, -0.045, 0.24], [-0.17, -0.045, 0.28]].map((p) => scr(wp(p))); triCat(pa[0], pa[1], pa[2], [0, 1, 0], null, null, 0.9); triCat(pa[0], pa[2], pa[3], [0, 1, 0], null, null, 0.8);
    if (k > 0.12) { setRamp(RP.bone, RP.bone, dep); const b = [c1([[0, 0, 0.12, 0.008, 0.008], [0, 0, -0.16, 0.006, 0.006]])]; for (let i = 0; i < 6; i++) { const z = 0.08 - i * 0.038, w = 0.06 * Math.sin(((i + 1.6) / 8) * Math.PI); b.push(c1([[-w, 0, z - 0.015, 0.003, 0.003], [0, 0.008, z, 0.006, 0.005], [w, 0, z - 0.015, 0.003, 0.003]], [0, 0, 1])); } loft(b, wp, wd, true, K5, 1.1); }
    setRamp(RP.fish, RP.fish, dep); const gasp = f.got || k > 0 ? 0 : Math.max(0, Math.sin(time * 0.8 + f.ph) - 0.93) * 0.5, b = [c1([[0, 0, 0.2, 0.01, 0.01], [0, 0, 0.14, 0.05, 0.028], [0, 0, 0.1, 0.06, 0.032], [0, 0, 0.085, 0.03, 0.02]]), c1([[0, 0, -0.15, 0.02, 0.008], [0, 0.02 + gasp, -0.25, 0.085, 0.007], [0, 0.02 + gasp, -0.26, 0.04, 0.002]])];
    if (e > 0.02) { const z1 = mixn(-0.15, 0.09, k * 0.9); b.push(c1([[0, 0.004, 0.1, 0.06, 0.032], [0, 0.006, mixn(0.02, 0.09, k), 0.078 * (1 - k * 0.5), 0.04], [0, 0.004, mixn(-0.08, 0.09, k), 0.05 * e, 0.03 * e], [0, 0.002, z1, 0.02 * e, 0.012]])); }
    loft(b, wp, wd, true, K5, 1.1); dot2(wp([0.02, 0.034, 0.145]), UI.ink, 0.018);
  }
  function drawSkull() {                                         // resident of the gibbet
    const sw = Math.sin(time * 1.1) * 0.22, x = GIB[0] + 1.75 * sw * 0.5, p = [x, 2.1, GIB[1]], dep = visible(p, 0.6); if (dep < 0) return;
    const { wd, wp } = xform(p, Math.PI + Math.sin(time * 0.7) * 0.4); lightFor(p); LT.keyAmt = 0.4; LT.rim = 1; LT.amb = 0.12; setRamp(RP.bone, RP.bone, dep);
    const b = [c1([[0, 0.52, 0.02, 0.05, 0.05], [0, 0.6, 0.02, 0.1, 0.11], [0, 0.72, 0, 0.12, 0.14], [0, 0.81, -0.01, 0.07, 0.08], [0, 0.83, -0.01, 0.01, 0.01]]), c1([[0, 0, 0, 0.02, 0.02], [0, 0.5, -0.03, 0.02, 0.02]])];
    for (let j = 0; j < 4; j++) b.push(c1([[-0.15 + j * 0.01, 0.2 + j * 0.075, 0.03, 0.005, 0.005], [-0.08, 0.2 + j * 0.075, 0.1, 0.014, 0.014], [0.08, 0.2 + j * 0.075, 0.1, 0.014, 0.014], [0.15 - j * 0.01, 0.2 + j * 0.075, 0.03, 0.005, 0.005]], [0, 1, 0]));
    loft(b, wp, wd, true, K5, 1); for (const s of [-1, 1]) dot2(wp([s * 0.05, 0.7, 0.13]), UI.ink, 0.05, 1.03);
  }
  function drawSoul(c) {
    const p = [c.lx, c.ly + 0.5, c.lz], v = view(p); if (v[2] < 0.4 || v[2] > 25) return;
    if (c.lit) { const q = dot2([p[0], p[1] + 0.04 + Math.sin(time * 11) * 0.012, p[2]], pk("#dff4ff"), 0.07); dot2([p[0], p[1] + 0.14 + Math.sin(time * 9) * 0.02, p[2]], pk("#5ab8ff"), 0.05); glow(q[0], q[1], clamp(80 / v[2], 5, 50), [30, 90, 190], 0.6, q[2] * 1.1); } else dot2(p, pk("#27406a"), 0.05);
  }
  function drawParts() { for (const p of parts) { const q = scr([p.x, p.y, p.z]), x = q[0] | 0, y = q[1] | 0, n = q[2] > 0.35 ? 2 : 1; if (view([p.x, p.y, p.z])[2] < 0.2) continue; for (let j = 0; j < n * n; j++) { const X = x + (j % n), Y = y + ((j / n) | 0); if (X >= 0 && X < W && Y >= 0 && Y < VH && q[2] > zb[Y * W + X]) buf[Y * W + X] = p.c; } } }
  const leaves = Array.from({ length: 30 }, (_, i) => ({ a: hash(i) * 6, b: hash(i, 2), c: hash(i, 3), s: 0.6 + hash(i, 4) }));
  function drawWind() {
    if (cam.y < -2.4 || REGIONS[LV].deep || G.zone === "tavern") return;
    for (const l of leaves) {
      const R = 14, wrap = (v, c) => c + ((((v - c) % R) + R * 1.5) % R) - R / 2, p = [wrap(l.b * R + time * l.s * (1.2 + windAt() * 2.6), cam.x), Math.max(G.y0 || 0, cam.y - 1.2) + Math.sin(time * l.s * 1.7 + l.a) * 1.1 + l.c, wrap(l.c * R * 3 - time * l.s * 1.4, cam.z)], v = view(p); if (v[2] < 0.6) continue;
      const q = scr(p), x = q[0] | 0, y = q[1] | 0, n = q[2] > 0.22 ? 3 : 2; for (let j = 0; j < n; j++) { const X = x + j, Y = y + (j && Math.sin(time * 9 + l.a) > 0 ? 1 : 0); if (X >= 0 && X < W && Y >= 0 && Y < VH && q[2] > zb[Y * W + X]) buf[Y * W + X] = l.b > 0.5 ? UI.dim : pk("#6a4630"); }
    }
  }

  function put(p, c, n = 1) { const v = view(p); if (v[2] < 0.25) return; const q = scr(p); for (let j = 0; j < n * n; j++) { const X = (q[0] | 0) + (j % n), Y = (q[1] | 0) + ((j / n) | 0); if (X >= 0 && X < W && Y >= 0 && Y < VH && q[2] > zb[Y * W + X]) buf[Y * W + X] = c; } }
  function drawGuides() {
    for (const w of wisps) { const f = 1 - w.t / 2.6; if (f > 0.25 || (w.s * 10 | 0) & 1) put([w.x, w.y, w.z], f > 0.6 ? pk("#c8f4ee") : f > 0.3 ? pk("#6fb9b4") : pk("#3c6a72"), f > 0.6 ? 2 : 1); }
    if (P.charge > 0 && !P.air) {                                  // the arc of the leap he is about to make
      const [v, y0] = leapVel(P.charge), s = Math.sin(P.a), c = Math.cos(P.a); let hit = null; for (let i = 1; i < 60; i++) { const t = i * 0.033, p = [P.x + s * v * t, P.y + 0.15 + y0 * t - 0.5 * BODY.g * t * t, P.z + c * v * t]; if (p[1] < P.y - 9) break; if (t > 0.1) { const g = groundAt(p[0], p[2], p[1], 0.2); if (y0 - BODY.g * t < 0 && g > p[1] - 0.12) { hit = [p[0], g + 0.03, p[2]]; break; } } if ((i + Math.floor(time * 12)) % 3 === 0) put(p, P.charge >= 1 ? UI.gold : UI.moon, 1); }
      if (hit) for (let k = 0; k < 14; k++) { const a = (k / 14) * 6.2832 + time * 2; put([hit[0] + Math.cos(a) * 0.3, hit[1], hit[2] + Math.sin(a) * 0.3], P.charge >= 1 ? UI.gold : UI.moon, 1); }
    }
  }

  // =====================================================================
  //  CINDER'S THROAT. Nothing is recorded: a glottis, five moving resonances of a mouth, breath, and damage. Worked out
  //  in a second thread, like the deep music, and kept as short buffers. Self-contained (it is sent to a worker as text)
  //    a score is a list of [phone, seconds, pitch in Hz, loudness, breath 0..1, damage 0..1]; ["#"] marks where a line of words begins
  // =====================================================================
  function cinderKit() {
    const V = { a: [830, 1260, 2820], A: [860, 1950, 2850], e: [600, 2150, 2900], i: [330, 2650, 3250], o: [560, 940, 2700], O: [640, 1050, 2750], u: [370, 900, 2600], "@": [600, 1400, 2750], r: [450, 1300, 1720], l: [380, 1150, 2850], w: [330, 700, 2400], y: [300, 2500, 3200], m: [270, 1000, 2250], n: [290, 1600, 2600] };
    const F = { s: [7200, 0.5, 0.11], z: [6400, 0.3, 0.08, 1], sh: [3300, 0.7, 0.13], ch: [3500, 0.9, 0.1, 0, 1], f: [6000, 0.2, 0.09], v: [4200, 0.12, 0.06, 1], dh: [4800, 0.14, 0.05, 1], th: [5600, 0.22, 0.1], t: [4600, 0.8, 0.03, 0, 1], k: [2300, 0.9, 0.04, 0, 1], g: [1900, 0.5, 0.025, 1, 1], d: [3800, 0.45, 0.02, 1, 1], b: [700, 0.5, 0.02, 1, 1], p: [1100, 0.7, 0.03, 0, 1] };
    const rnd = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const HOP = 32;
    // One throat singing one score. o: pm pitch x, fm mouth size x, breath, voice, rough, drive, vib, creak (pulses a second), seed
    function sing(score, sr, o) {
      const R = rnd(o.seed || 1); let tot = 0.12; for (const q of score) tot += q[1]; const n = Math.ceil((tot + 0.25) * sr), nc = Math.ceil(n / HOP) + 2, tr = Array.from({ length: 10 }, () => new Float32Array(nc)); let c = 0, last = V["@"], lp = 220;
      const put = (k, f, p0, p1, a, br, ro, fa, ff) => { const e = Math.min(nc, c + Math.max(1, Math.round((k * sr) / HOP))), s = c; for (; c < e; c++) { const u = (c - s) / Math.max(1, e - s); tr[0][c] = p0 + (p1 - p0) * u; tr[1][c] = a; tr[2][c] = br; tr[3][c] = ro; tr[4][c] = f[0]; tr[5][c] = f[1]; tr[6][c] = f[2]; tr[7][c] = fa; tr[8][c] = ff; } };
      put(0.04, last, lp, lp, 0, 0, 0, 0, 3000);
      score.forEach((q, i) => { const [ph, d, p, a = 1, br = 0, ro = 0] = q, nx = score[i + 1], next = nx && V[nx[0]] ? V[nx[0]] : last;
        if (ph === "_") { put(d, last, lp, p || lp, 0, 0, 0, 0, 3000); if (p) lp = p; }
        else if (ph === "h") put(d, next, lp, p, 0, a * 0.8, 0, 0, 3000);
        else if (ph === "in") { const e = d / 5; for (let k = 0; k < 5; k++) put(e, [500 + k * 90, 1500 + k * 170, 2700], p, p, 0.02 * a, a * (0.25 + k * 0.17), 0.8, a * 0.05 * k, 2600 + k * 500); }      // a breath drawn in, sharper toward its end
        else if (F[ph]) { const x = F[ph]; if (x[4]) put(0.035, last, lp, lp, x[3] ? 0.12 : 0, 0, 0, 0, x[0]); put(Math.max(d, x[2]), next, lp, p, x[3] ? 0.3 * a : 0, 0.05, ro, x[1] * a, x[0]); }
        else { put(d, V[ph], lp, p, a * (ph === "m" || ph === "n" ? 0.55 : ph === "l" || ph === "r" || ph === "w" ? 0.75 : 1), br, ro, 0, 3000); last = V[ph]; }
        if (p) lp = p; });
      while (c < nc) { put((HOP * 1.01) / sr, last, lp, lp, 0, 0, 0, 0, 3000); }
      // muscles are slow: every curve is eased
      const ease = (T, ms) => { const k = 1 - Math.exp(-HOP / ((ms / 1000) * sr)); let y = T[0]; for (let i = 0; i < nc; i++) { y += (T[i] - y) * k; T[i] = y; } y = T[nc - 1]; }; ease(tr[0], 26); ease(tr[1], 14); ease(tr[2], 22); ease(tr[3], 40); for (const k of [4, 5, 6]) ease(tr[k], 24); ease(tr[7], 6);
      const out = new Float32Array(n), B = [90, 120, 170, 260, 380], y1 = new Float64Array(6), y2 = new Float64Array(6), A = new Float64Array(6), C1 = new Float64Array(6), C2 = new Float64Array(6); let phs = 0, jit = 0, shim = 1, cyc = 0, g0 = 0, lpN = 0, cr = 0, wob = 0, wobT = 0, slow = 0; const TAU = Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const j = (i / HOP) | 0, t = i / sr;
        if (i % HOP === 0) { wobT += (R() * 2 - 1 - wobT) * 0.05; wob += (wobT - wob) * 0.1; slow = tr[0][j] * o.pm * (1 + wob * 0.05 + (o.vib || 0) * Math.sin(TAU * 5.3 * t + Math.sin(t * 2.1)) * Math.min(1, tr[1][j] * 1.4)); const f = [Math.max(tr[4][j] * o.fm, Math.min(slow * 1.04, 1500)), tr[5][j] * o.fm, tr[6][j] * o.fm, 3900 * o.fm, 4900 * o.fm, tr[8][j]]; if (f[1] < f[0] * 1.15) f[1] = f[0] * 1.15; for (let k = 0; k < 6; k++) { const bw = k === 5 ? f[5] * 0.28 : B[k] * (1 + tr[2][j] * 0.5), r = Math.exp((-Math.PI * bw) / sr); C2[k] = -r * r; C1[k] = 2 * r * Math.cos((TAU * Math.min(f[k], sr * 0.46)) / sr); A[k] = 1 - C1[k] - C2[k]; } }
        const am = tr[1][j], ro = Math.min(1, tr[3][j] + (o.rough || 0)), br = tr[2][j] + (o.breath || 0) * (am + tr[2][j] * 0.3);
        phs += (slow * (1 + jit)) / sr; if (phs >= 1) { phs -= 1; cyc++; jit = (R() * 2 - 1) * (0.006 + ro * 0.05); shim = 1 - ro * (cyc & 1 ? 0.5 : 0) - R() * (0.04 + ro * 0.4) - (cyc % 3 === 0 ? ro * 0.25 : 0); }
        const oq = 0.46 - ro * 0.12, cq = 0.14, g = phs < oq ? 0.5 * (1 - Math.cos((Math.PI * phs) / oq)) : phs < oq + cq ? Math.cos(((phs - oq) / cq) * Math.PI * 0.5) : 0; const dg = (g - g0) * (sr / (slow + 80)) * 0.33; g0 = g;
        const w = R() * 2 - 1; lpN += (w - lpN) * 0.55; let x = dg * am * Math.max(0.05, shim) * (o.voice === undefined ? 1 : o.voice) + lpN * br * (0.35 + g * 0.5) * 0.55;
        if (o.creak) { cr += (o.creak * (1 + wob)) / sr; if (cr >= 1) { cr -= 1; cr -= R() * 0.35; x += (am * 0.9 + tr[2][j] * 0.5) * 1.6; } }
        for (let k = 0; k < 5; k++) { const y = A[k] * x + C1[k] * y1[k] + C2[k] * y2[k]; y2[k] = y1[k]; y1[k] = y; x = y; }
        const fr = A[5] * w * tr[7][j] + C1[5] * y1[5] + C2[5] * y2[5]; y2[5] = y1[5]; y1[5] = fr; x = x * 1.0 + fr * 3.2 * (A[5] > 0 ? 1 : 0) * 0.16;
        const dr = 1 + (o.drive || 0) * (0.4 + ro); out[i] = Math.tanh(x * 1.7 * dr) / Math.pow(dr, 0.55);
      }
      return out;
    }
    // The hall she carries with her: eight crossing delays that lose their highs
    function hall(l, r, sr, wet, size, dark) {
      const D = [1423, 1871, 2311, 2789, 3307, 3851, 4421, 5003].map((d) => Math.round((d * size * sr) / 32000)), L = D.map((d) => new Float32Array(d)), P = D.map(() => 0), z = new Float64Array(8), n = l.length, fb = 0.83;
      for (let i = 0; i < n; i++) { let s = 0; const q = []; for (let k = 0; k < 8; k++) { z[k] += (L[k][P[k]] - z[k]) * dark; q[k] = z[k]; s += z[k]; } s *= 0.25; for (let k = 0; k < 8; k++) { L[k][P[k]] = (q[k] - s) * fb + (k & 1 ? r[i] : l[i]) * 0.35; if (++P[k] >= D[k]) P[k] = 0; } l[i] = l[i] * (1 - wet * 0.35) + (q[0] - q[2] + q[4] - q[6]) * wet; r[i] = r[i] * (1 - wet * 0.35) + (q[1] - q[3] + q[5] - q[7]) * wet; }
    }
    // Each layer is its own take: its own breath and its own timing. The last entry says how loud it is when she [weeps or sings, speaks].
    // In front a real woman, close and dry; breath at both ears; herself again, late; and under it the fire
    //   layers: [pm, fm, breath, voice, rough, drive, creak, delay in s, gain, pan, backwards, looseness, [sings, speaks]]
    const Q = { base: 0.86, vib: 0.019, wet: 0.42, size: 1.25, dark: 0.42, fire: [0.05, 0.05, 0.09], layers: [[1, 1.03, 0.16, 1, 0.07, 0.25, 0, 0, 1, 0, 0, 0, [1, 1, 0.9]], [1.004, 1.05, 1.0, 0, 0, 0, 0, 0.012, 0.42, -0.85, 0, 0.012, [0.8, 1, 0.5]], [0.997, 1.0, 1.0, 0, 0, 0, 0, 0.034, 0.36, 0.85, 0, 0.02, [0.8, 1, 0.5]], [1.009, 0.98, 0.3, 0.9, 0.12, 0.1, 0, 0.07, 0.42, 0.45, 0, 0.035, [1, 0.6, 0.8]], [0.7492, 0.95, 0.35, 0.9, 0.05, 0, 0, 0.12, 0.3, -0.5, 0, 0.04, [1, 0.12, 0.35]], [0.5, 0.86, 0.3, 1, 0.5, 1.0, 0, 0.045, 0.34, 0.1, 0, 0.02, [0.25, 0.75, 0.8]], [1.4983, 1.12, 0.5, 0.6, 0, 0, 0, 0.16, 0.16, -0.3, 0, 0.05, [0.8, 0, 0.7]], [1, 1.06, 1.1, 0.2, 0, 0, 0, 0, 0.3, 0.3, 1, 0, [0.5, 0.6, 0.6]]] };
    // ---- Scores
    const say = (w, p, k = 1, a = 0.9, br = 0.1, ro = 0.15) => { const s = [], ph = w.split(" "), m = ph.length; ph.forEach((q, i) => { if (q === "_") { s.push(["_", 0.09 * k]); return; } const long = q.endsWith(":"), x = long ? q.slice(0, -1) : q, u = i / m, f = p * (1 + 0.16 * Math.sin(u * 5.2 + 0.4) - u * 0.16); s.push([x, F[x] ? F[x][2] : x === "h" ? 0.08 : (long ? 0.34 : 0.095) * k, f, a, br, ro]); }); return s; };
    const sob = (p, n, a = 0.7) => { const s = []; for (let i = 0; i < n; i++) s.push(["h", 0.05, p * 1.2, a * 0.7], ["@", 0.1 + i * 0.01, p * (1.18 - i * 0.05), a * (1 - i * 0.12), 0.4, 0.35], ["_", 0.06 + i * 0.012, p]); return s; };
    const LUL = [[293.7, 0.62], [349.2, 0.3], [329.6, 0.34], [293.7, 0.66], [440, 0.72], [392, 0.32], [349.2, 0.34], [329.6, 0.9], [277.2, 0.6], [329.6, 0.32], [293.7, 1.3]];       // eleven notes of a cradle song in D minor, the key of the whole game
    // Grown voices weep lower, longer, and stop to swallow
    const weep1 = (p, a = 0.7) => [["in", 0.42, p * 0.85, 0.45], ["@", 0.3, p * 1.06, a, 0.22, 0.12], ["O", 0.5, p * 1.12, a, 0.18, 0.06], ["@", 0.32, p * 0.92, a * 0.6, 0.4, 0.25], ["_", 0.14, p]];
    const hum = (cr) => { const s = [["in", 0.3, 240, 0.25]]; LUL.forEach(([p, d], i) => { const e = i >= 8 ? cr : 0.02; s.push(["n", 0.05, p * 0.97, 0.45, 0.15], [i % 4 === 1 ? "u" : "m", d * 0.95, p, 0.9, 0.14, e], [i % 4 === 1 ? "u" : "m", d * 0.25, p * (i === 10 ? 0.84 : 0.995), 0.5, 0.35, e]); if (i === 3 || i === 7) s.push(["_", 0.12, p], ["in", 0.34, 240, 0.3]); }); return s.concat([["_", 0.2, 280]], sob(270, 3, 0.45)); };
    const gig = (p, n, a = 0.7) => { const s = [["in", 0.16, 380, 0.3]]; for (let i = 0; i < n; i++) s.push(["h", 0.05, p, a * 0.5], ["@", 0.085, p * (1.12 - Math.abs(i - n * 0.35) * 0.045), a * (1 - (i / n) * 0.45), 0.25, 0.06], ["_", 0.035, p * 0.96]); return s; };
    const rest = (d, p = 300) => ["_", d, p], M = ["#"];
    // Talk that is half a song: every piece of a sentence sits on its own step
    const talk = (parts, k = 1.12) => parts.flatMap(([w, p, j = 1, gap = 0.1]) => [...say(w, p, k * j, 0.95, 0.16, 0.05), rest(gap, p)]);
    // Words on notes. One entry a syllable: [pitch, beats, phones]. Consonants take what they need, the vowel keeps the rest of the beat
    const D = 293.7, E = 329.6, Fn = 349.2, Gn = 392, A = 440, Bb = 466.2, C = 523.3, D5 = 587.3, Cs = 277.2;
    const words = (beat, list, br = 0.12) => list.flatMap(([p, b, w]) => { const q = w.split(" "), open = (x) => V[x] && !"rlwymn".includes(x), need = q.reduce((s, x) => s + (open(x) ? 0 : F[x] ? Math.max(0.02, F[x][2]) + (F[x][4] ? 0.035 : 0) : 0.055), 0), n = q.filter(open).length || 1, room = Math.max(0.1, beat * b - need); let v = 0; return q.map((x) => { if (!open(x)) return [x, F[x] ? F[x][2] : 0.055, p, 0.75, br]; const s = n === 1 ? 1 : v++ ? 0.32 : 0.68; return [x, room * s, p, 0.92, br, 0.03]; }); });
    const SCORES = {
      // the three she came with. n: the number their small accidents grow from. Do not touch it, or she will never sing them quite this way again
      weep: { n: 6, kind: 0, s: () => [...weep1(300), ...say("sh: _ sh: _ sh:", 290, 1.5, 0.6, 0.7, 0), ["_", 0.2, 280], ...say("s l i: p _ n a: u", 276, 1.9, 0.7, 0.3, 0.06), ...sob(262, 3, 0.45)] },
      hum: { n: 6, kind: 0, sung: true, s: () => hum(0.2) },
      croon: { n: 6, kind: 0, s: () => [["in", 0.5, 240, 0.4], ["u", 0.6, 262, 0.5, 0.25], ["o", 0.9, 392, 0.85, 0.16, 0.03], ["a", 1.1, 466, 0.95, 0.13, 0.08], ["o", 0.8, 440, 0.8, 0.16, 0.12], ["o", 0.9, 330, 0.65, 0.25, 0.1], ["u", 1.0, 247, 0.4, 0.4, 0.15], ...sob(260, 2, 0.4)] },
      // ---- songs with words
      lull: { n: 9, kind: 0, sung: true, s: () => { const L = [["s l i: p", "l i", "t l", "e m", "b @ r", "dh @", "n a i t", "i z", "w O: m", "i", "n @ f"], ["h @ sh", "l i", "t l", "e m", "b @ r", "dh @", "d a k", "i z", "d i: p", "@ n d", "s O f t"]]; return L.flatMap((l) => [M, ...words(1.15, l.map((w, i) => [LUL[i][0], LUL[i][1], w.replace(/:/g, "")]), 0.2), ["in", 0.4, 240, 0.25]]); } },
      stones: { n: 11, kind: 0, sung: true, s: () => [...gig(420, 3, 0.5), M, ...words(0.215, [[D, 1, "w @ n"], [D, 1, "f o"], [E, 1, "dh @"], [Fn, 2, "k A n"], [Fn, 1, "d l"], [A, 1, "t u"], [Gn, 1, "f o"], [Fn, 1, "dh @"], [E, 3, "s t o u n"]]), M, ...words(0.215, [[D, 1, "th r i"], [D, 1, "f o"], [E, 1, "dh @"], [Fn, 1, "l i"], [Fn, 1, "t l"], [Gn, 1, "w @ n"], [A, 1, "s l i"], [Gn, 1, "p i n"], [Fn, 1, "@"], [D, 3, "l o u n"]]), ["in", 0.22, 260, 0.3],
        M, ...words(0.215, [[A, 1, "f o"], [A, 1, "f o"], [Bb, 1, "dh @"], [A, 2, "e m"], [Gn, 1, "b @"], [Fn, 1, "f a i v"], [Gn, 1, "f o"], [A, 1, "dh @"], [E, 3, "k o u l"]]), M, ...words(0.215, [[Fn, 1, "s i k s"], [E, 1, "f o"], [D, 1, "dh @"], [Fn, 1, "b l A k"], [E, 1, "k A t"], [D, 1, "h u"], [Cs, 1, "k r O l d"], [D, 1, "d a u n"], [E, 1, "@"], [D, 3.4, "h o u l"]]), rest(0.12), ...gig(440, 5, 0.6)] },
      ashes: { n: 12, kind: 0, sung: true, s: () => [["in", 0.3, 250, 0.3], M, ...words(0.31, [[A, 2, "r a u n d"], [Gn, 1, "A n"], [A, 2, "r a u n d"], [Gn, 1, "dh i"], [Fn, 2, "e m"], [E, 1, "b @ z"], [D, 3, "g o u"]]), M, ...words(0.31, [[Fn, 2, "s O f t"], [E, 1, "A z"], [Fn, 2, "f e"], [Gn, 1, "dh @ z"], [A, 2, "g r e i"], [Gn, 1, "A z"], [A, 3, "s n o u"]]), ["in", 0.3, 250, 0.3],
        M, ...words(0.31, [[D5, 2, "r a u n d"], [C, 1, "A n"], [Bb, 2, "r a u n d"], [A, 1, "A n"], [Gn, 2, "d a u n"], [Fn, 1, "dh e i"], [E, 3, "f O l"]]), M, ...words(0.31, [[Fn, 3, "h @ sh"], [E, 1, "m a i"], [Fn, 1, "l i"], [Gn, 1, "t l"], [A, 3, "w @ n"], [E, 1.5, "dh A t"], [Cs, 1.5, "i z"], [D, 4, "O l"]], 0.2)] },
      puss: { n: 13, kind: 0, sung: true, s: () => [["in", 0.25, 260, 0.3], M, ...words(0.27, [[D, 2, "b l A k"], [A, 1, "k A t"], [D, 2, "b l A k"], [A, 1, "k A t"], [Bb, 1, "w e"], [A, 1, "d u"], [Gn, 1, "y u"], [A, 3, "l a i"]]), M, ...words(0.27, [[A, 1, "@ n"], [Gn, 1, "d @"], [Fn, 1, "dh @"], [Gn, 1, "l i d"], [Fn, 1, "w e"], [E, 1, "dh @"], [Fn, 2, "d e d"], [E, 1, "g o u"], [D, 3, "b a i"]]), ["in", 0.28, 260, 0.3],
        M, ...words(0.27, [[D, 2, "b l A k"], [A, 1, "k A t"], [D, 2, "b l A k"], [A, 1, "k A t"], [Bb, 1, "w O t"], [A, 1, "d u"], [Gn, 1, "y u"], [C, 3, "d r i m"]]), M, ...words(0.27, [[Bb, 1, "m i l k"], [A, 1, "A n"], [Gn, 1, "@"], [A, 1, "m u n"], [Gn, 1, "A n"], [Fn, 1, "@"], [E, 2, "s i l"], [Cs, 1, "v @"], [D, 4, "s t r i m"]], 0.18)] },
      // ---- talk, mostly to herself
      greet: { n: 14, kind: 1, s: () => [["in", 0.3, 280, 0.6], M, ...talk([["o: u", 470, 1.2, 0.25], ["@ _ l i: t l _ w @ n", 392], ["w i th _ f o: _ f i: t", 440, 1, 0.2]]), ...gig(430, 4), rest(0.2), M, ...talk([["s i: t", 440, 1, 0.12], ["s i: t", 392, 1, 0.2], ["y u _ a _ dh @ s t _ i n _ t a: i m", 350], ["f o _ e v r i: th i n", 392]])] },
      caps: { n: 15, kind: 1, s: () => [["in", 0.25, 260, 0.4], M, ...talk([["dh @ _ t o: u d s t u: l z", 350], ["t O: k _ @ b a: u t _ m i:", 415], ["w e n _ a i _ s l i: p", 350, 1, 0.45]]), M, ...talk([["s o: u _ a i _ d u _ n O t _ s l i: p", 330, 1.1, 0.25], ["dh A t _ t i: ch @ z _ dh e m", 392]]), ...gig(400, 4)] },
      queen: { n: 16, kind: 1, s: () => [["in", 0.25, 280, 0.4], M, ...talk([["a i _ A m _ dh @ _ k w i: n", 440], ["@ v _ dh i s _ r u: m", 370, 1.1, 0.4]]), M, ...talk([["dh A t _ i z _ w a: i", 370], ["n o: u b O d i: _ e l s", 415], ["i z _ i: n _ i t", 311, 1.1]])] },
      skulls: { n: 17, kind: 1, s: () => [["in", 0.25, 260, 0.4], M, ...talk([["dh @ _ s k @ l z", 370], ["a _ s @ ch _ g u: d _ l i: s n @ z", 415, 1, 0.4]]), M, ...talk([["dh e i _ n e v @ _ i n t @ r @: p t", 370, 1, 0.35], ["n O t _ w @: n s", 311, 1.2]])] },
      clock: { n: 18, kind: 1, s: () => [["in", 0.25, 270, 0.4], M, ...talk([["dh @ _ k l O k _ s e: z", 392], ["i t _ i z _ s @ p @ _ t a: i m", 440, 1, 0.4]]), M, ...talk([["i t _ h A z _ s e d _ s o:", 350], ["f o _ @ _ h @ n d r i d _ y i: r z", 392, 1, 0.4], ["a i _ A m _ s o: _ f u: l", 311, 1.15]])] },
      count: { n: 19, kind: 1, s: () => [["in", 0.3, 260, 0.5], M, ...talk([["w @: n", 350, 1.2, 0.55], ["t u:", 370, 1.2, 0.55], ["th r i:", 392, 1.2, 0.55], ["f o:", 415, 1.2, 0.6]]), M, ...talk([["r e d i: _ o _ n O: t", 440, 1, 0.12], ["h i: r _ a i _ k @: m", 494, 1.15]])] },
      nobody: { n: 20, kind: 1, s: () => [M, ...talk([["n o: u b O d i:", 330, 1.1, 0.35], ["a i _ w i: n _ @ g e: n", 415]]), ...gig(430, 6)] },
      // ---- what she knows about the cat
      stray: { n: 21, kind: 1, s: () => [["in", 0.4, 260, 0.6], M, ...talk([["dh e _ w O z _ @ _ b l A k _ s t r e: i", 370, 1.1, 0.35], ["w i _ p l e: i d _ i n _ dh @ _ g r e: i v z", 392], ["h i: _ A n _ a: i", 330, 1.1, 0.5]]), M, ...talk([["h i: _ h i: d", 392, 1.1, 0.35], ["a i _ k a u n t i d _ t u _ @ _ h @: n d r i d", 415, 1, 0.45], ["h i _ n e v @ _ k e: i m _ a: u t", 294, 1.3]])] },
      peer: { n: 22, kind: 1, s: () => [M, ...talk([["p u: s", 440, 1.2, 0.4], ["p u: s _ p u: s", 494, 1.1, 0.9]]), M, ...talk([["n o: u", 311, 1.2, 0.3], ["o: u n l i: _ b o: u n z _ i n _ dh i s _ w @ n", 330]])] },
      lid: { n: 23, kind: 1, s: () => [["in", 0.3, 260, 0.5], M, ...talk([["h i: _ p u: l z _ dh @ _ l i: d _ sh @ t", 392, 1, 0.3], ["h i: _ s e z _ dh @ _ d r A: f t _ t i: k l z", 350, 1.05, 0.45]]), M, ...talk([["t r a: i _ dh @ _ b e: d z", 392, 1, 0.2], ["w @ n _ b a i _ w @ n", 350, 1.1, 0.35], ["h i: _ k a u n t s _ dh A t _ @ z _ p l e: i i n", 415, 1]]), ...gig(420, 3)] },
      east: { n: 24, kind: 1, s: () => [["in", 0.35, 260, 0.6], M, ...talk([["a i _ h @ d _ h i m _ p @: r _ l A s t _ n a: i t", 370, 1.05, 0.4]]), M, ...talk([["i: s t", 415, 1.4, 0.3], ["dh @ _ b i: g _ k o: l d _ r u: m", 350], ["w i th _ dh @ _ m e n i: _ b e: d z", 330]])] },
      south: { n: 25, kind: 1, s: () => [["in", 0.35, 260, 0.6], M, ...talk([["h i: _ i z _ n O t _ f a:", 392, 1.1, 0.4]]), M, ...talk([["s a: u th", 415, 1.3, 0.3], ["w e _ dh @ _ r u: m _ i z _ s m O: l", 350], ["A n _ dh @ _ b e: d z _ s t A n d _ k l o: s", 330]])] },
      deep: { n: 26, kind: 1, s: () => [["in", 0.35, 260, 0.6], M, ...talk([["h i: _ w e n t _ @ _ l O n _ w e: i _ O: f", 350, 1.1, 0.4]]), M, ...talk([["s a: u th _ A n _ i: s t", 415, 1.15, 0.3], ["p A s t _ dh @ _ s t o: n _ f e: i s i z", 340]])] },
      stair: { n: 27, kind: 1, s: () => [["in", 0.35, 260, 0.6], M, ...talk([["h i: _ l a: i k s _ dh @ _ p e: i n t i d _ s t e: r", 370, 1.05, 0.4]]), M, ...talk([["f a: _ s a: u th", 392, 1.2, 0.3], ["o: u n l i: _ t u: _ b e: d z _ dh e", 330]])] },
      found: { n: 28, kind: 1, s: () => [["in", 0.25, 320, 0.8], M, ...talk([["dh e: _ y u: _ a:", 494, 1.1, 0.25], ["y u: _ h i: d _ t u: _ w e: l", 415, 1, 0.2]]), ...gig(440, 5), rest(0.3), M, ...talk([["t e: i k _ h i m _ t u _ dh @ _ s k @: l", 370, 1, 0.15], ["dh A t _ t O: k s", 415, 1.1, 0.35], ["h i: _ l @ v z _ @ _ r i: d l", 392]])] },
      bye: { n: 29, kind: 1, s: () => [["in", 0.4, 250, 0.6], M, ...talk([["h i: _ i z _ w i th _ dh @ _ s k @: l", 415, 1.1, 0.35], ["g u: d", 330, 1.2, 0.3], ["h i: _ O: l w e z _ g e s i z _ f i: sh", 370, 1, 0.5]]), M, ...talk([["dh e i _ w i l _ b o: u th _ w i: n", 350, 1.1, 0.35], ["a: i _ l e t _ dh e m", 311, 1.2]])] },
    };
    // how long a score takes, and when each of its lines begins
    const span = (q) => (F[q[0]] ? Math.max(q[1], F[q[0]][2]) + (F[q[0]][4] ? 0.035 : 0) : q[1] || 0);
    // One finished sound, in stereo; with it the moments its lines begin, and how wide the mouth is, thirty times a second
    function make(name, sr) {
      const I = SCORES[name], raw = I.s(), sung = !!I.sung, kind = I.kind, low = sung ? 1 : Q.base, tail = 0.9 + Q.wet, cues = []; let at = 0.04; for (const q of raw) if (q[0] === "#") cues.push(at); else at += span(q); const sc = raw.filter((q) => q[0] !== "#"), W5 = 5; let len = 0.5; for (const q of sc) len += Math.max(q[1], 0.02) + 0.06; let n = Math.ceil((len + tail) * sr); if (I.n > 6) n = Math.min(n, Math.ceil((at + tail + 0.6) * sr)); const l = new Float32Array(n), r = new Float32Array(n);
      Q.layers.forEach((y, k) => { const lk = y[12][kind]; if (lk <= 0) return; let sc1 = sc; if (y[11]) { const R9 = rnd(91 + k * 13 + W5); let dr = 1; sc1 = sc.map((q) => { dr = 1 + (R9() * 2 - 1) * y[11] * 3; const z = q.slice(); z[1] = q[1] * dr; if (z[2]) z[2] *= 1 + (R9() * 2 - 1) * y[11] * 0.18; return z; }); } let v = sing(sc1, sr, { pm: y[0] * low, fm: y[1], breath: y[2], voice: y[3], rough: y[4] * (sung ? 0.35 : 1), drive: y[5], creak: y[6], vib: Q.vib * (sung ? 0.7 : 1), seed: 11 + k * 7 + W5 * 101 + I.n * 13 }), off = Math.round(y[7] * sr); if (y[10]) { v = v.slice(); const e = Math.round(0.35 * sr), o2 = new Float32Array(v.length); for (let i = e; i < v.length; i++) o2[i - e] = v[i] * 0.8; for (let i = 0; i < v.length; i++) v[i] = v[i] * 0.6 + o2[i] * 0.6; }
        const gl = lk * y[8] * Math.sqrt((1 - y[9]) / 2) * 1.41, gr = lk * y[8] * Math.sqrt((1 + y[9]) / 2) * 1.41; for (let i = 0; i < v.length && i + off < n; i++) { l[i + off] += v[i] * gl; r[i + off] += v[i] * gr; } });
      const hop = Math.floor(sr / 30), mouth = new Float32Array(Math.ceil(n / hop)); let mk = 1e-6; for (let i = 0; i < mouth.length; i++) { let e = 0; for (let j = i * hop; j < Math.min(n, (i + 1) * hop); j += 3) e += l[j] * l[j]; mouth[i] = Math.sqrt((e * 3) / hop); if (mouth[i] > mk) mk = mouth[i]; } for (let i = 0; i < mouth.length; i++) mouth[i] /= mk;
      { const R9 = rnd(5 + W5 * 7 + I.n), g = Q.fire[kind]; let lo = 0, en = 0; const pops = []; for (let i = 0; i < n; i++) { en += (Math.abs(l[i]) - en) * 0.0009; lo += ((R9() * 2 - 1) - lo) * 0.035; const f = lo * g * (0.5 + Math.min(1.6, en * 7)) * 1.6; l[i] += f; r[i] += f * 0.92; if (R9() < 13 / sr) pops.push([i, 900 + R9() * 3800, 0.2 + R9() * 0.8, R9() * 2 - 1]); } for (const [s, fq, a, pn] of pops) for (let i = 0; i < 0.03 * sr && s + i < n; i++) { const q = Math.sin((6.28318 * fq * i) / sr) * Math.exp(-i / (0.0035 * sr)) * a * g * 1.8; l[s + i] += q * (1 - pn * 0.7); r[s + i] += q * (1 + pn * 0.7); } }      // the fire breathes and cracks along with her
      hall(l, r, sr, Q.wet, Q.size, Q.dark); let pk = 0, e = 0, m = 0; let hl = 0, hr = 0, pl = 0, pr = 0; for (let i = 0; i < n; i++) { hl = 0.985 * (hl + l[i] - pl); pl = l[i]; l[i] = hl; hr = 0.985 * (hr + r[i] - pr); pr = r[i]; r[i] = hr; const a = Math.max(Math.abs(hl), Math.abs(hr)); if (a > pk) pk = a; if (a > 0.02) { e += hl * hl + hr * hr; m += 2; } }
      const g = Math.min(0.92 / pk, 0.2 / Math.sqrt(e / Math.max(1, m))), f = Math.round(0.25 * sr); for (let i = 0; i < n; i++) { const k = i > n - f ? (n - i) / f : 1; l[i] *= g * k; r[i] *= g * k; } return { l, r, cues, mouth, words: at };
    }
    return { make, names: Object.keys(SCORES) };
  }
  // =====================================================================
  //  CINDER. Half of her went into the fire after it. She carries what she brought out, and has never once put it down.
  //  That was long ago. These days she hurts nobody: she plays, by herself, in a room from a picture book that has been left in
  //  the wet, and sings whatever comes to her. Round forms, light carried across them, and hardly any light of her own: what is
  //  orange is hair, eyes, and what still burns. The look (ember eyes, red hair) is after "Twisted Innocence" by bioinfolucas
  //  (meshy.ai, CC0). Mesh, skins, movement and voice are our own.
  // =====================================================================
  // ---- Poses: where hands, feet, hips and head want to be. Everything between them is worked out. Any two can be mixed
  const WP0 = { pel: [0, 0.93, 0], pr: [0, 0, 0], sp: [0, 0, 0], ch: [0, 0, 0], nk: [0, 0, 0], hd: [0, 0, 0], hR: [0.3, 0.78, 0.1], hL: [-0.3, 0.78, 0.1], eR: [0.5, -0.2, -1], eL: [-0.5, -0.2, -1], fR: [0.1, 0.07, 0], fL: [-0.1, 0.07, 0], kR: [0.15, 0, 1], kL: [-0.15, 0, 1], jaw: [0], eye: [0], grip: [0.35, 0.35], flow: [0, 0, 0], lift: [0] };
  const wpose = (o) => Object.assign({}, WP0, o);
  function wmix(a, b, k) { if (k <= 0) return a; if (k >= 1) return b; const o = {}; for (const q in a) o[q] = a[q].map((v, i) => v + (b[q][i] - v) * k); return o; }
  const S1 = Math.sin;
  // ---- Bones from a pose. A bone is a place and three directions; its own "down" runs along the limb
  const vadd = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const bpt = (b, x, y, z) => [b.o[0] + b.X[0] * x + b.Y[0] * y + b.Z[0] * z, b.o[1] + b.X[1] * x + b.Y[1] * y + b.Z[1] * z, b.o[2] + b.X[2] * x + b.Y[2] * y + b.Z[2] * z];
  function turnB(b, o, r) {                                        // a child bone at o in its parent, turned by r: nod, turn, tilt
    const [rx, ry, rz] = r, cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz), m = (x, y, z) => { const x1 = x * cz - y * sz, y1 = x * sz + y * cz, y2 = y1 * cx - z * sx, z2 = y1 * sx + z * cx, q = [x1 * cy + z2 * sy, y2, -x1 * sy + z2 * cy]; return [0, 1, 2].map((i) => b.X[i] * q[0] + b.Y[i] * q[1] + b.Z[i] * q[2]); };
    return { o: bpt(b, o[0], o[1], o[2]), X: m(1, 0, 0), Y: m(0, 1, 0), Z: m(0, 0, 1) };
  }
  function limbB(S, T, l1, l2, pole) {                             // shoulder, wanted hand, two lengths, which way the elbow goes
    const e = vsub(T, S), d0 = Math.hypot(...e) || 1e-6, u = e.map((v) => v / d0), d = clamp(d0, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.998), k = dot(pole, u), p = norm(vadd(pole, u, -k)), ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), sa = Math.sqrt(1 - ca * ca), E = vadd(vadd(S, u, ca * l1), p, sa * l1), H = vadd(S, u, d);
    const mk = (o, a, b, f) => { const Y = norm(vsub(a, b)), q = dot(f, Y), Z = norm(vadd(f, Y, -q)); return { o, X: cross(Y, Z), Y, Z }; }; return [E, H, (f1, f2) => [mk(S, S, E, f1), mk(E, E, H, f2)]];
  }
  function bodyBones(p, sw = SHE.sw, hw = SHE.hw) {
    const B = {}, R0 = { o: [0, 0, 0], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }; B.pel = turnB(R0, p.pel, p.pr); B.spi = turnB(B.pel, [0, 0.09, 0], p.sp); B.che = turnB(B.spi, [0, 0.19, 0], p.ch); B.nec = turnB(B.che, [0, 0.215, -0.012], p.nk); B.hea = turnB(B.nec, [0, 0.15, 0.012], p.hd); B.jaw = turnB(B.hea, [0, -0.075 - p.jaw[0] * 0.034, 0.012 - p.jaw[0] * 0.01], [0.12 * p.jaw[0], 0, 0]);
    for (const s of [1, -1]) {
      const n = s > 0 ? "R" : "L", S = bpt(B.che, s * sw, 0.145, -0.005), [E, H, mk] = limbB(S, p["h" + n], 0.27, 0.25, norm(p["e" + n])), a = mk(B.che.Z, norm(vadd(B.che.Z, vsub(H, E), 0.4))); B["ua" + n] = a[0]; B["fa" + n] = a[1]; B["ha" + n] = { o: H, X: a[1].X, Y: a[1].Y, Z: a[1].Z };
      const h = bpt(B.pel, s * hw, -0.05, 0), kp = norm(p["k" + n]), [K, F, mk2] = limbB(h, p["f" + n], 0.43, 0.41, kp), l = mk2(kp, kp); B["th" + n] = l[0]; B["sh" + n] = l[1]; const flat = clamp((0.2 - p.lift[0]) * 6, 0, 1), sd = l[1].Z, ff = norm([sd[0] * 0.4 + s * 0.12, (1 - flat) * -0.9, Math.max(0.3, sd[2])]); const up = norm(vadd(flat > 0.5 ? [0, 1, 0] : l[1].Y, ff, -dot(flat > 0.5 ? [0, 1, 0] : l[1].Y, ff))); B["fo" + n] = { o: F, X: cross(up, ff), Y: up, Z: ff }; B["k" + n] = K;
    }
    return B;
  }
  const RINGC = new Map();                                         // each part's rings are written into the same small arrays every frame
  function bodyPart(q, B, s) {
    const key = q.id * 2 + (s < 0 ? 1 : 0); let c = RINGC.get(key); if (!c) { c = { nodes: q.n.map(() => [0, 0, 0, 0, 0]), ref: [1, 0, 0] }; RINGC.set(key, c); }
    q.n.forEach((n, i) => { const b = B[n[0]] || B[n[0] + (s > 0 ? "R" : "L")], p = bpt(b, n[1] * (q[2] ? s : 1), n[2], n[3]), o = c.nodes[i]; o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; o[3] = n[4]; o[4] = n[5]; if (i === 1) c.ref = q.ref ? (q.ref[2] ? b.Z : b.Y) : b.X; }); return c;
  }
  // ---- Skins and shapes
  let KF = null;                                                   // whoever is being drawn or painted now: herself (SHE), or a toy (TOY: flat light, hard edges)
  const vnoise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return mixn(mixn(hash(i, j), hash(i + 1, j), a), mixn(hash(i, j + 1), hash(i + 1, j + 1), a), b); };
  const mix3 = (a, b, k) => [mixn(a[0], b[0], k), mixn(a[1], b[1], k), mixn(a[2], b[2], k)], gau = (x, y, sx, sy) => Math.exp(-(x * x) / (sx * sx) - (y * y) / (sy * sy));
  // A skin: colour, a hole or not, and how much of it shines by itself. Fifteen-bit colour with a fine dither, like the console's
  function skinOf(w, h, fn) { const c = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = fn(x, y), i = (y * w + x) * 4, b = BAYER[(y & 3) * 4 + (x & 3)]; if (!q) continue; for (let k = 0; k < 3; k++) c[i + k] = clamp(Math.floor(q[k] / 8 + b) * 8, 0, 248); c[i + 3] = 1 + Math.round(clamp(q[3] || 0, 0, 1) * 254); } return { w, h, c }; }
  // ---- The head as a shape: rows of [height, half width, front, back], then bumps for nose, cheeks, brow and the hollows of the eyes
  const hrow = (y) => { const Hr = KF.rows; let i = 0; while (i < Hr.length - 2 && Hr[i + 1][0] < y) i++; const a = Hr[i], b = Hr[i + 1], k = clamp((y - a[0]) / (b[0] - a[0]), 0, 1); if (KF.round) { const p = Hr[Math.max(0, i - 1)], q = Hr[Math.min(Hr.length - 1, i + 2)], h = b[0] - a[0], cr = (j) => { const m0 = ((b[j] - p[j]) / (b[0] - p[0] || 1)) * h, m1 = ((q[j] - a[j]) / (q[0] - a[0] || 1)) * h, k2 = k * k, k3 = k2 * k; return a[j] * (2 * k3 - 3 * k2 + 1) + m0 * (k3 - 2 * k2 + k) + b[j] * (3 * k2 - 2 * k3) + m1 * (k3 - k2); }; return [Math.max(0.003, cr(1)), cr(2), cr(3)]; } return [mixn(a[1], b[1], k), mixn(a[2], b[2], k), mixn(a[3], b[3], k)]; };
  const bumps = (x, y) => KF.bumps(x, y);
  function hpos(deg, y, puff = 1) { const a = (deg * Math.PI) / 180, [rx, zf, zb1] = hrow(y), s = Math.sin(a), c = Math.cos(a), zc = (zf + zb1) * 0.5, x = rx * s; let z = c > 0 ? zc + (zf - zc) * Math.pow(c, 0.72) + bumps(x, y) * clamp(c * 3, 0, 1) : zc + (zc - zb1) * c; return puff === 1 ? [x, y, z] : [x * puff, y + (puff - 1) * 0.09, (z - zc) * puff + zc]; }
  const hsurf = (x, y) => { const [rx] = hrow(y); return hpos((Math.asin(clamp(x / rx, -1, 1)) * 180) / Math.PI, y)[2]; };
  const hU = (d) => { const m = Math.abs(d); return 64 + Math.sign(d) * (m <= 80 ? (m / 80) * 52 : 52 + ((m - 80) / 100) * 11); }, hV = (y) => ((KF.y0 - y) / KF.ys) * 127, hUi = (u) => { const q = u - 64, m = Math.abs(q); return Math.sign(q) * (m <= 52 ? (m / 52) * 80 : 80 + ((m - 52) / 11) * 100); };
  const segD = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy), 0, 1); return [Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t), t]; };
  const HEAD_ROWS = [[-0.152, 0.012, 0.09, 0.05], [-0.143, 0.036, 0.101, 0.02], [-0.12, 0.063, 0.108, -0.025], [-0.092, 0.083, 0.112, -0.055], [-0.06, 0.098, 0.114, -0.078], [-0.028, 0.107, 0.114, -0.096], [0.004, 0.11, 0.112, -0.109], [0.036, 0.111, 0.112, -0.117], [0.068, 0.109, 0.109, -0.119], [0.1, 0.101, 0.099, -0.113], [0.13, 0.082, 0.079, -0.094], [0.153, 0.054, 0.05, -0.064], [0.168, 0.022, 0.014, -0.032], [0.172, 0.004, -0.004, -0.014]];
  const COLS_ROUND = [-180, -160, -140, -120, -102, -86, -72, -60, -49, -39, -30, -21, -13, -6, 0, 6, 13, 21, 30, 39, 49, 60, 72, 86, 102, 120, 140, 160, 180], ry = (a, b, n) => Array.from({ length: n }, (_, i) => mixn(a, b, i / (n - 1)));
  const lipsB = (x, y, my) => gau(x, y - my - 0.0065, 0.026, 0.0055) * 0.0055 + gau(x, y - my + 0.0075, 0.022, 0.0065) * 0.007 - gau(x, y - my + 0.021, 0.024, 0.006) * 0.004;
  const headBumps = (x, y) => { const m = Math.abs(x); return gau(x, y + 0.03, 0.0135, 0.0125) * 0.024 + gau(m - 0.013, y + 0.034, 0.0075, 0.008) * 0.009 + gau(x, y - 0.004, 0.0105, 0.03) * 0.0135 - gau(m - 0.043, y - 0.014, 0.027, 0.02) * 0.0145 + gau(m - 0.06, y + 0.036, 0.027, 0.023) * 0.0105 + gau(m - 0.04, y - 0.046, 0.034, 0.012) * 0.0065 + gau(x, y + 0.13, 0.024, 0.016) * 0.0085 + lipsB(x, y, -0.084) - gau(m - 0.041 - (y + 0.055) * -0.25, y + 0.062, 0.006, 0.02) * 0.0035; };
  const hairLine = (d) => { const m = Math.abs(d); return m < 26 ? 0.121 : m < 92 ? mixn(0.121, -0.012, (m - 26) / 66) : mixn(-0.012, -0.135, (m - 92) / 88); };
  // Cells: how near a point lies to the crack between two of them. Coal, scorched skin and dry clay all break this way
  function crackle(x, y) { const i = Math.floor(x), j = Math.floor(y); let a = 9, b = 9, id = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const h = hash(i + u, j + v), d = Math.hypot(i + u + 0.15 + h * 0.7 - x, j + v + 0.15 + hash(j + v + 7, i + u) * 0.7 - y); if (d < a) { b = a; a = d; id = h; } else if (d < b) b = d; } return [b - a, id]; }
  const coal = (x, y, k = 1) => { const [e, id] = crackle(x, y), n = vnoise(x * 5, y * 5); const hot = smooth(0.42, 0.75, vnoise(x * 0.9 + 4, y * 0.9)); if (e < 0.06 * k && hot > 0.1) return [mixn(170, 246, hot), mixn(44, 122, hot), mixn(12, 34, hot), 0.35 + 0.6 * hot]; if (e < 0.13 * k) return [mixn(40, 132, hot), 30, 14, 0.4 * hot]; const c = mix3([24, 17, 18], [74, 58, 54], clamp(id * 0.6 + n * 0.4 - 0.1, 0, 1)); return [c[0], c[1], c[2], 0]; };
  function headSkin() {
    const A = [222, 176, 150], B = [132, 80, 74], PL = [82, 36, 50], EXX = KF.ex, EYY9 = KF.ey, my = KF.m.y;
    return skinOf(128, 128, (px, py) => {
      const deg = hUi(px + 0.5), y = KF.y0 - ((py + 0.5) / 127) * KF.ys, [rx] = hrow(y), x = rx * Math.sin((deg * Math.PI) / 180), m = Math.abs(x), n = vnoise(px * 0.14, py * 0.14), n2 = vnoise(px * 0.7 + 9, py * 0.7); let c = mix3(A, B, clamp(0.04 + n * 0.2 + n2 * 0.07 + smooth(0, -0.15, y) * 0.3 + smooth(55, 110, Math.abs(deg)) * 0.4, 0, 1)), e = 0; if (Math.abs(deg) > 118) return [...mix3(c, [60, 22, 18], 0.6), 0];
      const ln = (a, b, w1, k, col = B) => { const [d, t] = segD(m, y, a, b); if (d < w1) c = mix3(c, col, k * (1 - d / w1) * Math.sin(Math.min(1, t * 1.2 + 0.15) * 2.6)); };
      c = mix3(c, PL, clamp(gau(m - EXX, y - EYY9 + 0.002, 0.034, 0.027) * 0.95, 0, 0.8)); c = mix3(c, [58, 18, 30], clamp(gau(m - EXX, y - EYY9 + 0.026, 0.023, 0.005) * 0.75, 0, 1)); c = mix3(c, A, gau(m - EXX, y - EYY9 + 0.036, 0.022, 0.005) * 0.4);
      c = mix3(c, [214, 92, 66], clamp(gau(m - 0.066, y + 0.04, 0.024, 0.022) * (0.5), 0, 1)); c = mix3(c, [206, 92, 74], gau(x, y + 0.036, 0.015, 0.012) * 0.55); c = mix3(c, [48, 16, 18], clamp(gau(m - 0.009, y + 0.046, 0.0045, 0.0028) * 1.2, 0, 1)); c = mix3(c, [255, 236, 214], gau(x, y + 0.02, 0.0045, 0.016) * 0.4);
      ln([0.021, -0.036], [0.047, my + 0.004], 0.006, 0.6); ln([0.016, 0.05], [0.012, 0.066], 0.004, 0.7); ln([0.03, 0.0 - 0.012], [0.062, -0.012], 0.004, 0.5); 
      for (const s of [-1, 1]) { const [d, t] = segD(x * s, y, [0.015, KF.brow[0]], [0.079, KF.brow[1]]), ar = Math.sin(t * Math.PI) * 0.005, d2 = Math.abs(d - ar * 0.35), th = mixn(0.0062, 0.0018, t); if (d2 < th + n2 * 0.0016) c = mix3([176, 62, 20], [70, 22, 12], n2 * 0.7); }
      const L9 = (gau(x, y - my - 0.0055, 0.03, 0.0055) + gau(x, y - my + 0.0075, 0.026, 0.0075)) * 0.8; c = mix3(c, [146, 58, 52], clamp(L9, 0, 0.85)); if (n2 > 0.72 && L9 > 0.3) c = mix3(c, [60, 20, 22], 0.6);
      // tears that were too hot. They cut channels, and the channels have not gone out
      for (const s of [-1, 1]) for (let j = 0; j < 2; j++) { const x0 = EXX - 0.006 + j * 0.016, l = [0.1, 0.055][j] * (s > 0 ? 1 : 0.8), dy = EYY9 - 0.027 - y; if (dy > 0 && dy < l) { const d = Math.abs(x * s - x0 - dy * 0.12 - Math.sin(y * 70 + j * 2) * 0.002), w1 = 0.0024 * (1.25 - dy / l); if (d < w1 * 0.5 && j === 0) { c = [246, 128, 40]; e = 0.55 * (1 - dy / l); } else if (d < w1 * 1.6) c = mix3(c, [58, 20, 20], 0.75); } }
      const f = hash(Math.floor(px / 2), Math.floor(py / 2) + 50); if (f > 0.9 && gau(m - 0.045, y + 0.03, 0.06, 0.03) > 0.3) c = mix3(c, [150, 70, 48], 0.45);
      {                                                             // the burnt side: brow to throat, with an edge like paper
        const edge = 0.03 + Math.sin(y * 46) * 0.012 + (vnoise(px * 0.22, py * 0.22) - 0.5) * 0.05 + smooth(0.02, 0.12, y) * 0.03 - smooth(-0.05, -0.14, y) * 0.03, q = -x - edge - gau(x + EXX, y - EYY9, 0.034, 0.026) * 0.05; if (q > 0) { const k = coal(px * 0.13 + 3, py * 0.13); if (q < 0.006) { c = [226, 96, 34]; e = 0.4; } else { c = mix3([k[0], k[1], k[2]], [120, 44, 34], smooth(0.02, 0.006, q) * 0.6 * (k[3] ? 0 : 1)); e = k[3] * 0.75; } } else if (q > -0.016) c = mix3(c, [96, 26, 22], (1 + q / 0.016) * 0.8); }
      return [...c, e]; });
  }
  const wrapSkin = () => skinOf(32, 64, (x, y) => { const q = (y + x * 0.32) / 6, f = q - Math.floor(q), n = vnoise(x * 0.4, y * 0.4); return f < 0.16 ? [28, 22, 22] : mix3([150, 132, 100], [70, 50, 36], clamp(n * 0.8 + f * 0.3, 0, 1)); });
  const teethSkin = () => skinOf(64, 32, (x, y) => { const up = y < 16, q = (x + (up ? 0 : 4)) / 7.1, i = Math.floor(q), f = q - i, v = (up ? y : 31 - y) / 15, L = 0.72 + hash(i, up ? 1 : 2) * 0.28 - Math.pow(Math.abs(f - 0.5) * 2, 4) * 0.22; if (v > L) return null; let c = mix3([236, 218, 160], [150, 108, 60], clamp(v < 0.2 ? 0.75 : hash(i, 5) * 0.4 + Math.abs(f - 0.5) * 0.5, 0, 1)); if (f < 0.1) c = [52, 24, 20]; if (v < 0.14) c = [150, 54, 54]; return c; });
  function makeSkins() {
    const R4 = [[62, 12, 8], [148, 34, 12], [218, 84, 22], [255, 164, 66]];
    const hair = skinOf(64, 128, (x, y) => { const s = vnoise(x * 0.5 + Math.sin(y * 0.045) * 1.6, y * 0.03), t = vnoise(x * 1.3 + 40, y * 0.06), v = y / 128, kk = clamp(s * 0.72 + t * 0.42 - 0.12, 0, 1), q = kk * 2.999, i = Math.floor(q); let c = mix3(R4[i], R4[i + 1], q - i); if (t > 0.86) c = mix3(c, [26, 6, 4], 0.6); let e = kk > 0.5 ? 0.13 : 0.04; if (v > 0.8 + 0.1 * hash(x >> 1, 3)) { c = mix3(c, [255, 116, 30], 0.7); e = 0.45; } return [...c, e]; });
    const cloth = skinOf(128, 128, (x, y) => { const v = y / 128, fold = Math.sin(x * 0.393 + Math.sin(y * 0.03) * 0.9) * 0.5 + Math.sin(x * 0.88 + 2) * 0.24, n = vnoise(x * 0.12, y * 0.09), wv = ((x + y) & 1) * 0.05, h = (0.9) + 0.06 * Math.sin(x * 0.49 + 2) * Math.sin(x * 0.17 + 1) - (0.1) * hash(Math.floor(x / 3), 7 + 2); if (v > h || (v > 0.66 && vnoise(x * 0.17 + 30, y * 0.13 + 2 * 9) > 0.85)) return null; const lit = clamp(0.46 + fold * 0.42 + n * 0.3 - wv - 0.12, 0, 1); let c = mix3([20, 14, 18], [84, 62, 62], lit), e = 0;
      if (n > 0.7) c = mix3(c, [96, 86, 82], 0.4); const s = h - v; { if (s < 0.018 + n * 0.012) { c = [232, 98, 28]; e = 0.6; } else c = mix3(c, [14, 9, 10], smooth(0.2, 0.03, s) * 0.8); const [d] = crackle(x * 0.16, y * 0.16); if (v > 0.55 && d < 0.045 && vnoise(x * 0.09, y * 0.09 + 5) > 0.6) { c = [214, 78, 22]; e = 0.45; } } if ((x & 15) === 0 && v < 0.44) c = mix3(c, [120, 92, 88], 0.35); return [...c, e]; });
    const limb = skinOf(64, 64, (x, y) => { const n = vnoise(x * 0.2, y * 0.2), t = vnoise(x * 0.5 + 5, y * 0.2); let c = mix3([218, 170, 146], [140, 88, 80], clamp(n * 0.5 + (y / 64) * 0.35, 0, 1)), e = 0; if (t > 0.76) c = mix3(c, [94, 62, 54], 0.5); return [...c, e]; });
    const char = skinOf(64, 64, (x, y) => { const q = coal(x * 0.12, y * 0.12, 0.85); return [q[0], q[1], q[2], q[3] * 0.85]; });
    const swad = skinOf(32, 64, (x, y) => { const q = (y + x * 0.45) / 7, f = q - Math.floor(q), n = vnoise(x * 0.35, y * 0.3), [d] = crackle(x * 0.2, y * 0.2); let c = f < 0.12 ? [44, 30, 26] : mix3([176, 156, 128], [84, 62, 50], clamp(n * 0.8 + f * 0.3, 0, 1)), e = 0; if (n > 0.6) { c = mix3(c, [22, 14, 14], clamp((n - 0.6) * 5, 0, 0.9)); if (d < 0.05) { c = [236, 104, 32]; e = 0.6; } } return [...c, e]; });
    const eye = skinOf(64, 64, (x, y) => { const u = (x - 31.5) / 31.5, v = (y - 31.5) / 31.5, r = Math.hypot(u, v), a = Math.atan2(v, u); let c = mix3([238, 214, 186], [140, 62, 54], smooth(0.42, 1, r)), e = 0; if (Math.abs(Math.sin(a * 6.5 + Math.sin(r * 8) * 0.8)) < 0.14 && r > 0.55) c = mix3(c, [150, 26, 22], 0.7); const I = 0.52; if (r < I) { const q = r / I, ray = 0.5 + 0.5 * Math.sin(a * 19 + Math.sin(a * 5) * 2); c = mix3([255, 196, 70], [186, 40, 16], clamp(q * 0.75 + ray * 0.22 - v * 0.7, 0, 1)); e = 0.8; if (q > 0.84) { c = [84, 16, 12]; e = 0.15; } if (r < 0.2) { c = [18, 6, 8]; e = 0; } } if (Math.hypot(u + 0.2, v + 0.24) < 0.09) { c = [255, 246, 230]; e = 0.8; } return [...c, e]; });
    return { head: headSkin(), hair, cloth, limb, char, swad, wrap: wrapSkin(), eye, teeth: teethSkin() };
  }
  let SKINS = null; const skins = () => SKINS || (SKINS = makeSkins());

  // ---- One painted triangle. Same edges and same swimming as triTex; colour comes from the skin, and shining texels ignore the light
  const GL3 = { r: 1, g: 1, b: 1, ar: 0, ag: 0, ab: 0, e: 1, vis: 1 }, GU = new Float64Array(6);
  function triSkinned(a, b, c, T, off = 0) {
    const ax = a[0], ay = a[1], bx = b[0], by = b[1], cx = c[0], cy = c[1], ar = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (ar < 1e-5 && ar > -1e-5) return; const mn = Math.min(ay, by, cy), mx = Math.max(ay, by, cy); if (mx < 0 || mn > VH) return;
    const y0 = Math.max(0, Math.ceil(mn - 0.5)), y1 = Math.min(VH - 1, Math.floor(mx - 0.5)), I = 1 / ar, G1 = (p, q, r) => ((q - p) * (cy - ay) - (r - p) * (by - ay)) * I, G2 = (p, q, r) => ((r - p) * (bx - ax) - (q - p) * (cx - ax)) * I, az = a[2], zx = G1(az, b[2], c[2]), zy = G2(az, b[2], c[2]), ux = G1(GU[0], GU[2], GU[4]), uy = G2(GU[0], GU[2], GU[4]), vx = G1(GU[1], GU[3], GU[5]), vy = G2(GU[1], GU[3], GU[5]), C3 = T.c, tw = T.w, th = T.h, sab = (bx - ax) / (by - ay), sbc = (cx - bx) / (cy - by), sca = (ax - cx) / (ay - cy), r0 = GL3.r, g0 = GL3.g, b0 = GL3.b, A0 = GL3.ar, A1 = GL3.ag, A2 = GL3.ab, E0 = GL3.e, vis = GL3.vis;
    for (let y = y0; y <= y1; y++) { const sy = y + 0.5; let xl = 1e9, xr = -1e9, x; if (ay <= sy !== by <= sy) { x = ax + (sy - ay) * sab; if (x < xl) xl = x; if (x > xr) xr = x; } if (by <= sy !== cy <= sy) { x = bx + (sy - by) * sbc; if (x < xl) xl = x; if (x > xr) xr = x; } if (cy <= sy !== ay <= sy) { x = cx + (sy - cy) * sca; if (x < xl) xl = x; if (x > xr) xr = x; }
      const x0 = Math.max(0, Math.ceil(xl - 0.5)), x1 = Math.min(W, Math.ceil(xr - 0.5)), dy = sy - ay, dx = x0 + 0.5 - ax; let z = az + dx * zx + dy * zy, U = GU[0] + dx * ux + dy * uy, V = GU[1] + dx * vx + dy * vy, i = y * W + x0;
      for (x = x0; x < x1; x++, i++, z += zx, U += ux, V += vx) { const zz = off ? z / Math.max(0.3, 1 - off * z) : z; if (zz <= zb[i]) continue; const o = ((V < 0 ? 0 : V >= th ? th - 1 : V | 0) * tw + (U < 0 ? 0 : U >= tw ? tw - 1 : U | 0)) << 2, al = C3[o + 3]; if (!al) continue; const e = ((al - 1) / 254) * E0 * vis, bb = ((y & 3) << 2) | (x & 3); let R = C3[o] * (r0 + e) + A0, Gg = C3[o + 1] * (g0 + e) + A1, B = C3[o + 2] * (b0 + e) + A2; zb[i] = zz; buf[i] = (255 << 24) | (QT[((B > 255 ? 255 : B | 0) << 4) | bb] << 16) | (QT[((Gg > 255 ? 255 : Gg | 0) << 4) | bb] << 8) | QT[((R > 255 ? 255 : R | 0) << 4) | bb]; } }
  }
  // Light for one face, in steps. rad: her own radiance, seen where the skin turns away
  const GA = { rad: 0, col: [1, 0.5, 0.2], soft: 0, base: 0.34, K: [0, 1, 0] };
  function faceLight(p, q, r) {
    let nx = (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]), ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]), nz = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l; const vx = cam.x - p[0], vy = cam.y - p[1], vz = cam.z - p[2], vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1; let nv = (nx * vx + ny * vy + nz * vz) / vl; if (nv < 0) { nx = -nx; ny = -ny; nz = -nz; nv = -nv; }
    const K = GA.K, L = LT.lamp, S = GA.soft, d = Math.max(0, nx * K[0] + ny * K[1] + nz * K[2]), la = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]) * LT.lampAmt, up = Math.max(0, -ny * 0.7 + 0.25) * GA.rad, lv = Math.round((GA.base + mixn(d, 0.55, S) * 0.5) * 8) / 8, lu = Math.round(mixn(la, LT.lampAmt * 0.45, S) * 7) / 7, rm = Math.round(Math.pow(1 - nv, 2.2) * 4) / 4 * GA.rad, uq = Math.round(up * 5) / 5, C5 = GA.col, v = GL3.vis;
    GL3.r = v * (lv * 0.96 + lu * 1.05 + uq * C5[0] * 0.55); GL3.g = v * (lv * 0.96 + lu * 0.72 + uq * C5[1] * 0.55); GL3.b = v * (lv * 1.12 + lu * 0.46 + uq * C5[2] * 0.55); const q2 = rm * 88 * v; GL3.ar = q2 * C5[0]; GL3.ag = q2 * C5[1]; GL3.ab = q2 * C5[2];
  }
  // a, b, c, d: { p: place in the world, s: on the screen }, with their spots on the skin
  // ---- Her shape, kept. Pose, cloth, hair and light are worked out for one picture and used again in the next (HER_PICTURES), carried along as she
  // walks and turns and seen from wherever the camera is by then. Every triangle of her goes through triG3, so that is where it is written down
  const HER_PICTURES = 2;                                          // to adjust: pictures per pose. 1 works her out afresh every time
  const MESH = { on: false, n: 0, V: [], T: [], N: new Float64Array(12 * 8192), pts: [], lines: [], eyes: [], throat: null, at: -9, used: 0, x: 0, y: 0, z: 0, a: 0, stamp: 0 }; let pictureN = 0;
  function meshStart(w) { const M = MESH; M.on = true; M.n = 0; M.V.length = M.T.length = M.lines.length = M.eyes.length = 0; M.throat = null; M.x = w.x; M.y = w.y; M.z = w.z; M.a = w.a; M.used = 1; M.at = pictureN; }
  function meshKeep(a, b, c, T, off) { const M = MESH, o = M.n * 12, N = M.N; if (o + 12 > N.length) { M.at = -9; return; } M.V.push(a, b, c); M.T.push(T); for (let i = 0; i < 6; i++) N[o + i] = GU[i]; if (!(a.L && b.L && c.L)) { N[o + 6] = GL3.r; N[o + 7] = GL3.g; N[o + 8] = GL3.b; N[o + 9] = GL3.ar; N[o + 10] = GL3.ag; N[o + 11] = GL3.ab; } M.offs[M.n++] = off || 0; }
  MESH.offs = new Float64Array(8192);
  function meshAgain(w) {
    const M = MESH, N = M.N, V = M.V, da = wrapPi(w.a - M.a), cs = Math.cos(da), sn2 = Math.sin(da), R = cam.r, U = cam.u, F = cam.f, k = ++M.stamp; M.used++; M.at = pictureN;
    const put = (v) => { if (v.k === k) return v; v.k = k; const p = v.p, X = p[0] - M.x, Z = p[2] - M.z, x = w.x + X * cs + Z * sn2 - cam.x, y = p[1] + w.y - M.y - cam.y, z = w.z - X * sn2 + Z * cs - cam.z, d = 1 / Math.max(0.02, x * F[0] + y * F[1] + z * F[2]), s = v.s; s[0] = CX + (x * R[0] + y * R[1] + z * R[2]) * d * cam.foc; s[1] = CY - (x * U[0] + y * U[1] + z * U[2]) * d * cam.foc; s[2] = d; return v; };
    for (let n = 0; n < M.n; n++) { const a = put(V[n * 3]), b = put(V[n * 3 + 1]), c = put(V[n * 3 + 2]); if (a.s[2] > 9 || b.s[2] > 9 || c.s[2] > 9) continue; const o = n * 12; for (let i = 0; i < 6; i++) GU[i] = N[o + i]; if (a.L && b.L && c.L) triRound(a, b, c, M.T[n], M.offs[n]); else { GL3.r = N[o + 6]; GL3.g = N[o + 7]; GL3.b = N[o + 8]; GL3.ar = N[o + 9]; GL3.ag = N[o + 10]; GL3.ab = N[o + 11]; triSkinned(a.s, b.s, c.s, M.T[n], M.offs[n]); } }
    LL[0] = LL[1] = 0; for (let i = 0; i < M.lines.length; i += 2) hair(put(M.lines[i]).s, put(M.lines[i + 1]).s, 0, 0, 1.012);
    for (const [g, sz, f] of M.eyes) { const s = put(g).s; w.eyes.push([s[0], s[1], sz, s[2], f]); } if (M.throat) { const [q, sz, J] = M.throat, s = put(q).s; w.throat = [s[0], s[1], sz, s[2], J]; }
  }
  function triG3(a, b, c, T, u0, v0, u1, v1, u2, v2, off) { const close = a.s[2] > 9 || b.s[2] > 9 || c.s[2] > 9; if (close && !MESH.on) return; const rd = a.L && b.L && c.L; if (!rd) faceLight(a.p, b.p, c.p); GU[0] = u0; GU[1] = v0; GU[2] = u1; GU[3] = v1; GU[4] = u2; GU[5] = v2; if (MESH.on) { meshKeep(a, b, c, T, off); if (close) return; } if (rd) triRound(a, b, c, T, off); else triSkinned(a.s, b.s, c.s, T, off); }
  function quadG3(a, b, c, d, T, u0, v0, u1, v1, off) { triG3(a, b, c, T, u0, v0, u1, v0, u1, v1, off); triG3(a, c, d, T, u0, v0, u1, v1, u0, v1, off); }
  // ---- Round things. Light worked out at each corner and carried across the face, the way the console drew skin rather than stone
  function cornerLight(v, nx, ny, nz) {
    const p = v.p, vx = cam.x - p[0], vy = cam.y - p[1], vz = cam.z - p[2], vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1, nv = Math.max(0, (nx * vx + ny * vy + nz * vz) / vl), K = GA.K, L = LT.lamp, S = GA.soft, d = Math.max(0, nx * K[0] + ny * K[1] + nz * K[2]), la = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) * 0.86 + 0.14) * LT.lampAmt, lv = GA.base + mixn(d, 0.55, S) * 0.5, lu = mixn(la, LT.lampAmt * 0.45, S), up = Math.max(0, -ny * 0.7 + 0.2) * GA.rad, rm = Math.pow(1 - nv, 2.8) * GA.rad * 88, C5 = GA.col, q = GL3.vis;
    v.L = [q * (lv * 0.96 + lu * 1.05 + up * C5[0] * 0.55), q * (lv * 0.96 + lu * 0.72 + up * C5[1] * 0.55), q * (lv * 1.12 + lu * 0.46 + up * C5[2] * 0.55), rm * q]; return v;
  }
  function gridLight(R, c) {                                        // corners of a net: each takes the slope between its neighbours, turned away from c
    for (let r = 0; r < R.length; r++) { const n = R[r].length; for (let i = 0; i < n; i++) { const a = R[Math.max(0, r - 1)][i].p, b = R[Math.min(R.length - 1, r + 1)][i].p, wr = Math.hypot(...vsub(R[r][0].p, R[r][n - 1].p)) < 1e-4, e = R[r][i > 0 ? i - 1 : wr ? n - 2 : 0].p, f = R[r][i < n - 1 ? i + 1 : wr ? 1 : n - 1].p; let m = norm(cross(vsub(b, a), vsub(f, e))); const v = R[r][i], o = vsub(v.p, c); if (dot(m, o) < 0) m = [-m[0], -m[1], -m[2]]; if (Math.abs(m[0]) + Math.abs(m[1]) + Math.abs(m[2]) < 0.1) m = norm(o); cornerLight(v, m[0], m[1], m[2]); } }
  }
  function triRound(a, b, c, T, off) {
    const A = a.s, B = b.s, C = c.s, ax = A[0], ay = A[1], bx = B[0], by = B[1], cx = C[0], cy = C[1], ar = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (ar < 1e-5 && ar > -1e-5) return; const mn = Math.min(ay, by, cy), mx = Math.max(ay, by, cy); if (mx < 0 || mn > VH) return; const y0 = Math.max(0, Math.ceil(mn - 0.5)), y1 = Math.min(VH - 1, Math.floor(mx - 0.5)); if (y1 < y0) return;
    const I = 1 / ar, C3 = T.c, tw = T.w, th = T.h, sab = (bx - ax) / (by - ay), sbc = (cx - bx) / (cy - by), sca = (ax - cx) / (ay - cy), P0 = a.L, P1 = b.L, P2 = c.L, E0 = GL3.e, vis = GL3.vis, D5 = GA.col, az = A[2], bz = B[2], cz = C[2], ux = (by - cy) * I, vx = (cy - ay) * I;
    for (let y = y0; y <= y1; y++) { const sy = y + 0.5; let xl = 1e9, xr = -1e9, x; if (ay <= sy !== by <= sy) { x = ax + (sy - ay) * sab; if (x < xl) xl = x; if (x > xr) xr = x; } if (by <= sy !== cy <= sy) { x = bx + (sy - by) * sbc; if (x < xl) xl = x; if (x > xr) xr = x; } if (cy <= sy !== ay <= sy) { x = cx + (sy - cy) * sca; if (x < xl) xl = x; if (x > xr) xr = x; }
      const x0 = Math.max(0, Math.ceil(xl - 0.5)), x1 = Math.min(W, Math.ceil(xr - 0.5)), px = x0 + 0.5; let u = ((bx - px) * (cy - sy) - (by - sy) * (cx - px)) * I, v = ((cx - px) * (ay - sy) - (cy - sy) * (ax - px)) * I, i = y * W + x0;
      for (x = x0; x < x1; x++, i++, u += ux, v += vx) { const w = 1 - u - v, z0 = az * u + bz * v + cz * w, z = off ? z0 / Math.max(0.3, 1 - off * z0) : z0; if (z <= zb[i]) continue; const U = GU[0] * u + GU[2] * v + GU[4] * w, V = GU[1] * u + GU[3] * v + GU[5] * w, o = ((V < 0 ? 0 : V >= th ? th - 1 : V | 0) * tw + (U < 0 ? 0 : U >= tw ? tw - 1 : U | 0)) << 2, al = C3[o + 3]; if (!al) continue; const e = ((al - 1) / 254) * E0 * vis, rm = P0[3] * u + P1[3] * v + P2[3] * w, bb = ((y & 3) << 2) | (x & 3), R = C3[o] * (P0[0] * u + P1[0] * v + P2[0] * w + e) + rm * D5[0], Gg = C3[o + 1] * (P0[1] * u + P1[1] * v + P2[1] * w + e) + rm * D5[1], Bb = C3[o + 2] * (P0[2] * u + P1[2] * v + P2[2] * w + e) + rm * D5[2]; zb[i] = z; buf[i] = (255 << 24) | (QT[((Bb > 255 ? 255 : Bb < 0 ? 0 : Bb | 0) << 4) | bb] << 16) | (QT[((Gg > 255 ? 255 : Gg < 0 ? 0 : Gg | 0) << 4) | bb] << 8) | QT[((R > 255 ? 255 : R < 0 ? 0 : R | 0) << 4) | bb]; } }
  }
  const gv = (p) => ({ p, s: scr(p) });
  // A chain of rings with a skin wrapped round it: u about, v along
  function loftSkin(nodes, ref, k, T, R4, wp, off) {
    const c = { nodes, ref }; frames(c); let P0 = null; const N = nodes.length;
    for (let i = 0; i < N; i++) { const n = nodes[i], f = c.fr[i], ring = []; for (let j = 0; j < k; j++) { const a = ((j + 0.5) / k) * Math.PI * 2, A = Math.cos(a) * n[3], B = Math.sin(a) * n[4]; const q3 = [n[0] + f.x[0] * A + f.y[0] * B, n[1] + f.x[1] * A + f.y[1] * B, n[2] + f.x[2] * A + f.y[2] * B], vv = gv(wp(q3)); if (KF && KF.round) { const m0 = nodes[Math.max(0, i - 1)], m1 = nodes[Math.min(N - 1, i + 1)], sl = clamp((m0[3] + m0[4] - m1[3] - m1[4]) / (2 * (Math.hypot(m1[0] - m0[0], m1[1] - m0[1], m1[2] - m0[2]) || 1)), -2, 2), ca = Math.cos(a) / (n[3] + 1e-3), sa = Math.sin(a) / (n[4] + 1e-3), lk = 1 / Math.hypot(ca, sa), e = wp([0, 1, 2].map((h) => q3[h] + (f.x[h] * ca * lk + f.y[h] * sa * lk + f.t[h] * sl) * 0.05)), m = norm(vsub(e, vv.p)); cornerLight(vv, m[0], m[1], m[2]); } ring.push(vv); }
      if (P0) { const v0 = mixn(R4[1], R4[3], (i - 1) / (N - 1)), v1 = mixn(R4[1], R4[3], i / (N - 1)); for (let j = 0; j < k; j++) { const e = (j + 1) % k; quadG3(P0[j], P0[e], ring[e], ring[j], T, mixn(R4[0], R4[2], j / k), v0, mixn(R4[0], R4[2], (j + 1) / k), v1, off); } } P0 = ring; }
  }
  // ---- Her body: rings hung on bones. [skin, corners, patch of the skin, rings]. "2": made twice, once for each side; only: one side of the two
  const BODY_MODEL = [
    { 2: 1, t: "cloth", k: 9, r: [30, 50, 64, 112], n: [["th", 0, 0.02, 0, 0.05, 0.05], ["th", 0, -0.04, 0, 0.094, 0.098], ["th", 0, -0.24, 0.004, 0.081, 0.085], ["th", 0, -0.4, 0.006, 0.068, 0.071], ["sh", 0, -0.02, 0.01, 0.066, 0.070], ["sh", 0, -0.12, 0, 0.068, 0.071], ["sh", 0, -0.24, 0, 0.073, 0.077]] },
    { t: "limb", k: 9, r: [0, 0, 63, 24], n: [["che", 0, 0.17, 0, 0.062, 0.054], ["nec", 0, 0.02, 0, 0.044, 0.045], ["nec", 0, 0.09, 0.006, 0.04, 0.043], ["hea", 0, 0.0, 0.004, 0.044, 0.05], ["hea", 0, 0.04, 0.01, 0.046, 0.054]] },
    { t: "cloth", k: 14, r: [0, 2, 127, 56], n: [["nec", 0, 0.045, -0.002, 0.052, 0.054], ["che", 0, 0.205, -0.004, 0.062, 0.057], ["che", 0, 0.185, -0.004, 0.105, 0.068], ["che", 0, 0.15, 0, 0.156, 0.092], ["che", 0, 0.09, 0.012, 0.165, 0.123], ["che", 0, 0.03, 0.016, 0.158, 0.133], ["che", 0, -0.04, 0.006, 0.142, 0.118], ["spi", 0, 0.08, 0, 0.13, 0.107], ["spi", 0, 0, 0, 0.14, 0.112], ["pel", 0, 0, -0.004, 0.166, 0.135], ["pel", 0, -0.06, -0.008, 0.18, 0.152]] },
    { 2: 1, t: "cloth", k: 9, r: [4, 4, 60, 50], n: [["ua", 0, 0.062, 0, 0.02, 0.02], ["ua", 0, 0.045, 0, 0.056, 0.056], ["ua", 0, 0, 0, 0.066, 0.067], ["ua", 0, -0.1, 0, 0.059, 0.061], ["ua", 0, -0.21, 0, 0.055, 0.057], ["ua", 0, -0.235, 0, 0.036, 0.036]] },
    { 2: 1, only: -1, t: "cloth", k: 9, r: [4, 10, 60, 50], n: [["ua", 0, -0.2, 0, 0.054, 0.056], ["fa", 0, 0, 0, 0.051, 0.054], ["fa", 0, -0.09, 0, 0.055, 0.056], ["fa", 0, -0.19, 0, 0.07, 0.066], ["fa", 0, -0.185, 0, 0.03, 0.03]] },
    { 2: 1, t: "limb", tr: "char", k: 9, r: [0, 0, 63, 50], n: [["ua", 0, -0.19, 0, 0.044, 0.046], ["ua", 0, -0.265, 0, 0.038, 0.041], ["fa", 0, -0.03, 0, 0.042, 0.042], ["fa", 0, -0.09, 0, 0.041, 0.04], ["fa", 0, -0.17, 0, 0.031, 0.029], ["fa", 0, -0.24, 0, 0.025, 0.022]] },
    { 2: 1, t: "limb", tr: "char", k: 8, r: [0, 30, 40, 63], n: [["ha", 0, 0.012, 0, 0.022, 0.019], ["ha", 0, -0.03, 0, 0.034, 0.019], ["ha", 0, -0.065, 0.003, 0.036, 0.018], ["ha", 0, -0.09, 0.004, 0.029, 0.013]] },
    { 2: 1, t: "limb", k: 8, r: [0, 0, 63, 40], n: [["sh", 0, 0, 0, 0.05, 0.054], ["sh", 0, -0.12, -0.008, 0.05, 0.054], ["sh", 0, -0.36, 0, 0.03, 0.034]] },
    { 2: 1, t: "wrap", k: 7, r: [0, 0, 31, 63], n: [["sh", 0, -0.28, 0, 0.042, 0.045], ["sh", 0, -0.4, 0, 0.037, 0.042], ["fo", 0, -0.025, -0.01, 0.04, 0.046], ["fo", 0, -0.04, 0.07, 0.042, 0.03], ["fo", 0, -0.048, 0.14, 0.03, 0.017], ["fo", 0, -0.05, 0.165, 0.008, 0.006]] }];
  BODY_MODEL.forEach((q, i) => (q.id = i));
  const SHE = { gk: 0.97, hs: 1.04, hx: 1.04 * 1.03, hy: () => 0.98, y0: 0.174, ys: 0.33, rows: HEAD_ROWS, ry: ry(0.172, -0.152, 25), cols: COLS_ROUND, bumps: headBumps, round: true, burnt: true, ex: 0.0435, ey: 0.012, er: 0.0275, ear: 0.103, brow: [0.05, 0.041], puff: 0.6, line: hairLine, jag: 0, part: -3, m: { w: 0.034, wide: 0.06, skew: 0.002, y: -0.084, curve: -0.0065, lift: -0.006, h: 0.0052, drop: 0.088, nar: 0.16, teeth: 0.0125, lip: 0.0062 },
      fringe: [[24, 0.1, 0.034], [48, 0.062, 0.04], [70, 0.014, 0.042], [88, -0.05, 0.04], [-22, 0.104, 0.034], [-44, 0.07, 0.04], [-66, 0.026, 0.042], [-86, -0.03, 0.04]], sw: 0.158, hw: 0.088, model: BODY_MODEL, skirt: [0.176, 0.148, 0.88, 18, 0.34], leg: 0.095, fing: 0.0115, rad: [0.06, 0.12], lamp: [0.1, 0.16], halo: 0.2, room: 0.45, throat: 0.8, lid: 0.42, lidJ: 0.5, slant: -0.12, glowE: 0.95 };
  const TOY = { round: false }, GLOWC = [1, 0.42, 0.12];
  // ---- The head: a skull and face, eyes that turn in it, a mouth that comes away with the jaw, a shell of hair and the fringe
  const headJ = (q, J) => { const w = smooth(KF.m.y + 0.009, KF.m.y - 0.015, q[1]) * clamp((q[2] + 0.02) * 12, 0, 1); return [q[0] * (1 - J * w * KF.m.nar), q[1] - J * w * KF.m.drop * 0.94, q[2] - J * w * 0.014]; };
  function drawHead(w, p, B, T, wp, dep) {
    const H = B.hea, J = p.jaw[0], to = (q) => wp(bpt(H, q[0] * KF.hx, (q[1] * KF.hy(q[1]) + 0.074) * KF.hs, q[2] * KF.hs + 0.006)), V = (q) => gv(to(q)), wdH = xform([0, 0, 0], w.a).wd, D = (x, y, z) => wdH([0, 1, 2].map((i) => H.X[i] * x + H.Y[i] * y + H.Z[i] * z)); GA.soft = 0.45; GA.base = 0.42;
    // skull and face
    const HCOL = KF.cols, HR = KF.ry; if (KF.round) { const Rw = HR.map((y) => HCOL.map((d) => V(headJ(hpos(d, y), J)))); gridLight(Rw, to([0, 0.01, -0.02])); for (let r = 0; r < Rw.length - 1; r++) { const v0 = hV(HR[r]), v1 = hV(HR[r + 1]); for (let i = 0; i < HCOL.length - 1; i++) { if (Math.abs(HCOL[i]) > 125 && Math.abs(HCOL[i + 1]) > 125) continue; quadG3(Rw[r][i], Rw[r][i + 1], Rw[r + 1][i + 1], Rw[r + 1][i], T.head, hU(HCOL[i]), v0, hU(HCOL[i + 1]), v1); } } }
    for (const s of [-1, 1]) { const E = [V([s * KF.ear, 0.012, 0.0]), V([s * (KF.ear + 0.031), 0.03, -0.018]), V([s * (KF.ear + 0.024), -0.014, -0.012]), V([s * KF.ear, -0.03, 0.004])]; if (dep < 6) quadG3(E[0], E[1], E[2], E[3], T.limb, 4, 4, 30, 34); }          // ears
    // eyes: real ones, turning in the head, with lids that shut over them
    const gz = w.gaze || [0, 0], bl = Math.max(w.blinkK || 0, 1 - clamp(p.eye[0] * 1.6, 0, 1));
    for (const s of [-1, 1]) { const cz = hsurf(s * KF.ex, KF.ey) + 0.001, ct = [s * KF.ex, KF.ey, cz - 0.004];
      const cy = Math.cos(gz[0]), sy = Math.sin(gz[0]), cp = Math.cos(gz[1]), sp = Math.sin(gz[1]), rot = (x, y, z) => { const y1 = y * cp - z * sp, z1 = y * sp + z * cp; return [x * cy + z1 * sy, y1, -x * sy + z1 * cy]; };
      let P0 = null; GA.soft = 0.8; for (let i = 0; i <= 4; i++) { const a = (i / 4) * 1.5, R = []; for (let j = 0; j < 9; j++) { const b = (j / 9) * Math.PI * 2, q = rot(Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a)); R.push({ v: V([ct[0] + q[0] * KF.er, ct[1] + q[1] * KF.er * 0.94, ct[2] + q[2] * KF.er * 0.74]), u: 32 + Math.cos(b) * (a / 1.5) * 31, w: 32 - Math.sin(b) * (a / 1.5) * 31 }); } if (P0) for (let j = 0; j < 9; j++) { const e = (j + 1) % 9, a0 = P0[j], a1 = P0[e], b0 = R[j], b1 = R[e]; triG3(a0.v, a1.v, b1.v, T.eye, a0.u, a0.w, a1.u, a1.w, b1.u, b1.w); triG3(a0.v, b1.v, b0.v, T.eye, a0.u, a0.w, b1.u, b1.w, b0.u, b0.w); } P0 = R; }
      // upper lid comes down at a slant, which is where the temper is; the lower one lifts a little
      GA.soft = 0.6; const lid = (from, edge, tilt, uvY) => { let Q0 = null; for (let i = 0; i <= 2; i++) { const R = []; for (let j = 0; j <= 6; j++) { const x = (j / 6) * 2 - 1, e = mixn(from, edge + tilt * x * s, i / 2), c = Math.sqrt(Math.max(0, 1 - x * x * 0.97)); R.push(V([ct[0] + x * KF.er * 1.05, ct[1] + Math.sin(e) * c * KF.er * 1.03, ct[2] + Math.cos(e) * c * KF.er * 0.86])); } if (Q0) for (let j = 0; j < 6; j++) quadG3(Q0[j], Q0[j + 1], R[j + 1], R[j], T.head, 34 + j, uvY + i, 35 + j, uvY + 1 + i); Q0 = R; } return Q0; };
      const e1 = lid(1.6, mixn(KF.lid + p.jaw[0] * KF.lidJ, -0.72, bl), KF.slant * (1 - bl), 58), e2 = lid(-1.6, mixn(-0.86, -0.74, bl), 0, 66); LL[0] = LL[1] = 0; if (dep < 7) for (let j = 0; j < 6; j++) { hair(e1[j].s, e1[j + 1].s, 0, 0, 1.012); MESH.lines.push(e1[j], e1[j + 1]); if (dep < 2.5) { hair(e2[j].s, e2[j + 1].s, 0, 0, 1.012); MESH.lines.push(e2[j], e2[j + 1]); } }
      const g = V([ct[0] + Math.sin(gz[0]) * 0.02, ct[1] - Math.sin(gz[1]) * 0.02, cz + 0.03]), f = clamp(dot(D(0, 0, 1), LT.V) * 1.7, 0, 1) * (1 - bl); w.eyes.push([g.s[0], g.s[1], clamp(10 / dep, 1.6, 9), g.s[2], f * (0.35 + 0.65 * p.eye[0])]); MESH.eyes.push([g, clamp(10 / dep, 1.6, 9), f * (0.35 + 0.65 * p.eye[0])]); }
    // the grin: crooked, too wide, and the lower half of it comes away with the jaw
    GA.soft = 0.7; const M = 9, G = (k) => { const s = (k / (M - 1)) * 2 - 1, m = KF.m, x = s * (m.w * (1 + J * m.wide) + m.skew * s) + m.skew, y0 = m.y + s * s * (m.curve + J * m.lift) + s * m.skew * 1.5, h = m.h * (1 - Math.pow(Math.abs(s), 3.2)), o = J * m.drop * (1 - s * s); return { x, up: y0 + h * 0.55 + J * 0.006 * (1 - s * s), lo: y0 - h * 0.75 - o, s, h }; }, MP = (x, y, o) => { const q = headJ([x, 0, 0], 0), ys = Math.max(KF.m.y - 0.061, y); return V([q[0], y, hsurf(x, Math.max(ys, KF.m.y - 0.025)) - J * 0.012 * clamp((KF.m.y - 0.003 - y) * 20, 0, 1) + o]); }, S9 = Array.from({ length: M }, (_, k) => G(k)), blk = NOIR;
    for (let k = 0; k < M - 1; k++) { const a = S9[k], b = S9[k + 1], th = 0.0155 * (0.75 + J * 0.45), t1 = (q) => q.up - q.h * 0.7 - J * KF.m.teeth * (1 - q.s * q.s), t2 = (q) => q.lo + q.h * 0.62 + J * KF.m.teeth * 0.7 * (1 - q.s * q.s), lp = KF.m.lip; const u0 = (k / (M - 1)) * 63, u1 = ((k + 1) / (M - 1)) * 63;
      quadG3(MP(a.x, a.up + lp, 0.001), MP(b.x, b.up + lp, 0.001), MP(b.x, b.lo - lp, 0.001), MP(a.x, a.lo - lp, 0.001), LIPS, 0, 0, 2, 2, 0.006); quadG3(MP(a.x, a.up, 0.001), MP(b.x, b.up, 0.001), MP(b.x, b.lo, 0.001), MP(a.x, a.lo, 0.001), blk, 0, 0, 1, 1, 0.01);
      quadG3(MP(a.x, a.up, 0.002), MP(b.x, b.up, 0.002), MP(b.x, t1(b), 0.002), MP(a.x, t1(a), 0.002), T.teeth, u0, 0, u1, 15.9, 0.014); quadG3(MP(a.x, t2(a), 0.002), MP(b.x, t2(b), 0.002), MP(b.x, b.lo, 0.002), MP(a.x, a.lo, 0.002), T.teeth, u0, 16, u1, 31.9, 0.014); }
    if (J > 0.2) { const q = MP(0, S9[4].lo * 0.5 + S9[4].up * 0.5, 0.01); w.throat = [q.s[0], q.s[1], clamp((14 * J * KF.throat) / dep, 1.5, 16), q.s[2], J]; MESH.throat = [q, clamp((14 * J * KF.throat) / dep, 1.5, 16), J]; }                      // there is a fire down there
    // hair: a shell over the skull, then the slabs of the fringe
    GA.soft = 0.12; GA.base = 0.36; const RW2 = 6; let C0 = null; const capG = []; for (let r = 0; r <= RW2; r++) { const L = HCOL.map((d, i) => { const h = KF.line(d) - (i & 1 ? KF.jag : 0), y = mixn(KF.y0 - 0.002, h, Math.pow(r / RW2, 0.82)), q = hpos(d, clamp(y, -0.15, KF.y0 - 0.002), 1 + (KF.puff || 1) * (0.15 + (r === RW2 ? 0.05 : 0.045 * Math.sin((r / RW2) * Math.PI)))); if (Math.abs(d) > 95) q[0] *= 1.02; return V(q); }), v = 4 + (r / RW2) * 100; capG.push(L); if (C0 && !KF.round) for (let i = 0; i < HCOL.length - 1; i++) quadG3(C0.L[i], C0.L[i + 1], L[i + 1], L[i], T.hair, (i * 11) % 53, C0.v, ((i * 11) % 53) + 10.5, v); C0 = { L, v }; } if (KF.round) { gridLight(capG, to([0, 0.02, -0.02])); for (let r = 0; r < RW2; r++) for (let i = 0; i < HCOL.length - 1; i++) quadG3(capG[r][i], capG[r][i + 1], capG[r + 1][i + 1], capG[r + 1][i], T.hair, (i * 7) % 53, 4 + (r / RW2) * 100, ((i * 7) % 53) + 9, 4 + ((r + 1) / RW2) * 100); }
    const t = w.pt || time; KF.fringe.forEach((f, k) => { const sg = Math.sign(f[0]), n = []; for (let i = 0; i <= 4; i++) { const u = i / 4, d = mixn(KF.part, f[0], Math.pow(u, 0.62)), y = mixn(KF.y0 - 0.016, f[1], Math.pow(u, 1.45)), q = hpos(d, y, 1 + (KF.puff || 1) * (0.18 + 0.06 * Math.sin(u * Math.PI) + (k % 3) * 0.008)), wv = Math.sin(t * 2.1 + k) * 0.004 * u * u; n.push([q[0] + wv + sg * u * u * 0.006, q[1], q[2] + 0.004 * u, f[2] * [0.45, 0.95, 1.05, 0.72, 0.06][i], (KF.round ? 0.014 : 0.009) * (1 - u * 0.7)]); } const s0 = n.map((q) => [...bpt(H, q[0] * KF.hx, (q[1] * KF.hy(q[1]) + 0.074) * KF.hs, q[2] * KF.hs + 0.006), q[3] * KF.hs, q[4] * KF.hs]); loftSkin(s0, H.X, KF.round ? 6 : 4, T.hair, [(k * 13) % 40, 6, ((k * 13) % 40) + 22, 118], wp); });
    GA.soft = 0; GA.base = 0.34;
  }
  const LIPS = skinOf(2, 2, () => [112, 50, 48]), NOIR = skinOf(2, 2, () => [10, 3, 8]);
  // ---- The skirt: one sheet, eighteen threads of cloth down from the hips, holes and all
  function drawSkirt(w, p, B, T, wp, sp) {
    const [sx0, sz0, sLen, N, sFl] = KF.skirt, M = 5, cN = wp(B.pel.o), t = w.pt || time, legs = ["R", "L"].map((n) => [B["th" + n].o, B["k" + n], B["fo" + n].o]), cols = []; for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), dir = [s, 0, c]; let q = bpt(B.pel, s * sx0, 0.03, c * sz0); const L = [q], st = sLen / M;
      for (let j = 1; j <= M; j++) { const u = j / M, wv = Math.sin(t * 2.4 + a * 2 - u * 3) * 0.08 * u; let d = norm([dir[0] * (sFl - u * 0.12) + wv + p.flow[0] * 0.3 * u, -1 + clamp(p.flow[1], 0, 1) * 0.55 * u, dir[2] * (sFl - u * 0.12) + wv * 0.5 - sp * 0.7 * u + p.flow[2] * 0.12 * u]); let e = vadd(q, d, st);
        for (const [h, kn, ft] of legs) { const y = e[1], hi = y > kn[1] || kn[1] > h[1] - 0.05, A = hi ? h : kn, Bk = hi ? kn : ft, len = vsub(Bk, A), l2 = dot(len, len) || 1e-6, k = clamp(dot(vsub(e, A), len) / l2, 0, 1), c0 = vadd(A, len, k), o = vsub(e, c0), m = Math.hypot(...o), R1 = KF.leg; if (m < R1 && (o[0] * dir[0] + o[2] * dir[2] > -0.03 || m < 0.03)) { const ps = vadd(c0, norm(vadd(vadd([0, 0, 0], dir), [0, kn[1] > h[1] - 0.1 ? 0.8 : 0, 0])), R1); e = ps; } } if (e[1] < 0.02) e = [q[0] + dir[0] * st * 0.8, 0.02, q[2] + dir[2] * st * 0.8]; L.push(e); q = e; } cols.push(L.map((q2) => gv(wp(q2)))); } if (KF.round) for (let i = 0; i < N; i++) for (let j = 0; j <= M; j++) { const a = cols[(i + N - 1) % N][j].p, b = cols[(i + 1) % N][j].p, c0 = cols[i][Math.max(0, j - 1)].p, d0 = cols[i][Math.min(M, j + 1)].p, v = cols[i][j]; let m = norm(cross(vsub(b, a), vsub(d0, c0))); if ((v.p[0] - cN[0]) * m[0] + (v.p[2] - cN[2]) * m[2] + m[1] * 0.02 < 0) m = [-m[0], -m[1], -m[2]]; cornerLight(v, m[0], m[1], m[2]); }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = cols[i], b = cols[(i + 1) % N]; quadG3(a[j], b[j], b[j + 1], a[j + 1], T.cloth, (i / N) * 127, 54 + (j / M) * 72, ((i + 1) / N) * 127, 54 + ((j + 1) / M) * 72); }
  }
  // ---- Hair that is let down, the shawl, the bundle
  function looseHair(w, p, B, T, wp) {
    const H = B.hea, C0 = bpt(B.che, 0, 0.07, 0), t = w.pt || time, fl = p.flow; for (let i = 0; i < LOCKS.length; i++) { const [deg, y0, len, r0, st0] = LOCKS[i], q0 = hpos(deg, y0, 1.1), at = (q) => bpt(H, q[0] * KF.hx, (q[1] * KF.hy(q[1]) + 0.074) * KF.hs, q[2] * KF.hs + 0.006), n = []; let q = at(q0); const o = norm([q[0] - H.o[0], 0, q[2] - H.o[2]]), N = 8, st = len / N; n.push([q[0], q[1], q[2], r0 * 0.9, r0 * 0.6]); let pd = [o[0] * 0.4, -1, o[2] * 0.4];
      for (let k = 1; k <= N; k++) { const u = k / N, wv = Math.sin(t * 1.9 + i * 1.3 - u * 4) * (0.07 + Math.hypot(...fl) * 0.13) * u; let d = norm([pd[0] * 0.55 + fl[0] * u + wv, -0.8 + fl[1] * u * 0.9, pd[2] * 0.55 + fl[2] * u * 0.95 + wv * 0.6]); pd = d; let e = vadd(q, d, st); const dx = e[0] - C0[0], dz = e[2] - C0[2], dy = e[1] - C0[1], rx = KF.sw + 0.035, rz = 0.145 + (KF.sw - 0.15), m = Math.hypot(dx / rx, dz / rz); if (dy < 0.13 && dy > -0.5 && m < 1) { const a = 1 / Math.max(m, 0.1); e = [C0[0] + dx * a, e[1], C0[2] + dz * a]; } if (e[1] < 0.025) e[1] = 0.025; const cu = 1 + 0.16 * Math.sin(u * 11 + i * 2); n.push([e[0], e[1], e[2], r0 * (1.15 - u * 0.75) * cu * (k === N ? 0.12 : 1), r0 * (0.8 - u * 0.5) * cu * (k === N ? 0.2 : 1)]); q = e; }
      loftSkin(n, H.X, 6, T.hair, [st0, 8, st0 + 22, 126], wp); }
  }
  const LOCKS = []; for (let i = 0; i < 17; i++) { const s = i & 1 ? 1 : -1, u = (i >> 1) / 8; LOCKS.push([s * mixn(68, 174, u), mixn(0.02, 0.06, u), 0.56 + hash(i, 21) * 0.24, 0.031 + hash(i, 22) * 0.012, (i * 11) % 40]); }
  function drawBundle(w, p, B, T, wp) {
    GA.soft = 0.15; looseHair(w, p, B, T, wp); GA.soft = 0;
    // a shawl over the shoulders, coming to pieces at the ends
    const S9 = [["nec", 0, 0.01, -0.012, 0.07, 0.074], ["che", 0, 0.178, -0.012, 0.14, 0.098], ["che", 0, 0.12, -0.008, 0.196, 0.136], ["che", 0, 0.03, 0, 0.212, 0.156], ["che", 0, -0.05, 0, 0.215, 0.165]].map((n) => [...bpt(B[n[0]], n[1], n[2], n[3]), n[4], n[5]]); loftSkin(S9, B.che.X, 14, T.cloth, [0, 70, 127, 118], wp);
    // what she carries. She has never once put it down
    const c = bpt(B.che, -0.03, -0.0, 0.215), X = B.che.X, Y = B.che.Y, Z = B.che.Z, rk = Math.sin(time * 1.4) * 0.05, ax = norm([0, 1, 2].map((i) => X[i] * -0.9 + Y[i] * (0.42 + rk) + Z[i] * 0.12)), n = (u, dy, a, b) => [0, 1, 2].map((i) => c[i] + ax[i] * u + Y[i] * dy).concat([a, b]); loftSkin([n(-0.2, -0.01, 0.012, 0.012), n(-0.17, -0.006, 0.045, 0.042), n(-0.1, 0, 0.076, 0.066), n(-0.02, 0.004, 0.088, 0.076), n(0.06, 0.004, 0.08, 0.071), n(0.115, 0.004, 0.06, 0.057), n(0.155, 0.01, 0.064, 0.062), n(0.2, 0.014, 0.057, 0.056), n(0.23, 0.016, 0.034, 0.034), n(0.238, 0.016, 0.006, 0.006)], Y, 10, T.swad, [0, 0, 31, 63], wp);
    const sw = Math.sin(time * 1.1) * 0.03, d0 = n(-0.05, -0.06, 0.05, 0.006); loftSkin([d0, [d0[0] + sw * 0.4, d0[1] - 0.12, d0[2] + 0.02, 0.04, 0.005], [d0[0] + sw, d0[1] - 0.26, d0[2] + 0.015, 0.012, 0.004]], X, 6, T.swad, [0, 10, 31, 60], wp);
  }
  function drawCinder() {
    const w = cinder;
    const dep = visible([w.x, w.y + 0.7, w.z], 1.4); if (dep < 0 || dep > 28) return; KF = SHE; const T = skins(), p = w.pose, again = MESH.at === pictureN - 1 && MESH.used < HER_PICTURES + (HIM.fresh ? 1 : 0) && MESH.n > 0, B = again ? null : bodyBones(p, KF.sw, KF.hw), { wp } = xform([w.x, w.y, w.z], w.a, KF.gk), pulse = 0.88 + 0.12 * Math.sin(time * 2.1) + 0.04 * Math.sin(time * 7.3), sp = (w.v || 0) * 0.14;
    lightFor([w.x, w.y + 0.6, w.z], 1.9); GA.K = norm([-cam.r[0] * 0.5 - cam.f[0] * 0.62, 0.62, -cam.r[2] * 0.5 - cam.f[2] * 0.62]); GA.col = GLOWC; GA.rad = (KF.rad[0] + KF.rad[1] * p.eye[0]) * pulse; GL3.vis = 1 - clamp(1 - Math.exp(-Math.pow(dep / 17, 1.6)), 0, 0.96) * 0.85; GL3.e = (0.55 + 0.6 * pulse) * (KF.glowE || 1); GA.soft = 0; GA.base = 0.34; if (again) { meshAgain(w); return; } meshStart(w);
    for (const q of KF.model) for (const s of q[2] ? [1, -1] : [1]) { if (q.only && q.only !== s) continue; const c = bodyPart(q, B, s); loftSkin(c.nodes, c.ref, dep < 10 ? q.k : Math.min(q.k, 6), T[s > 0 && q.tr ? q.tr : q.t], q.r, wp); }
    drawSkirt(w, p, B, T, wp, sp);
    if (dep < 14) for (const s of [1, -1]) { const h = B["ha" + (s > 0 ? "R" : "L")], g = p.grip[s > 0 ? 0 : 1]; for (let j = 0; j < 5; j++) { const th = j === 4, x = th ? -s * 0.032 : (j - 1.5) * 0.0165, l = th ? 0.7 : 1.15 - Math.abs(j - 1.3) * 0.08, a1 = g * 1.1, a2 = g * 2.3, y0 = th ? -0.03 : -0.08, P1 = [x * 1.3, y0 - Math.cos(a1) * 0.042 * l, 0.004 + Math.sin(a1) * 0.042 * l], P2 = [P1[0] * 1.1, P1[1] - Math.cos(a2) * 0.055 * l, P1[2] + Math.sin(a2) * 0.055 * l]; loftSkin([[...bpt(h, x, y0, 0.004), KF.fing, KF.fing], [...bpt(h, ...P1), KF.fing, 0.009], [...bpt(h, ...P2), 0.0015, 0.0015]], h.X, KF.round ? 5 : 3, s > 0 && T.char && KF.burnt ? T.char : T.limb, [j * 8, 40, j * 8 + 8, 63], wp); } }
    drawBundle(w, p, B, T, wp); drawHead(w, p, B, T, wp, dep); MESH.on = false;
  }
  // Soft light: behind her, so she stands dark-edged against it, and a little on the things that burn
  function cinderGlow() {
    const w = cinder;
    const v = view([w.x, w.y + 0.85, w.z]); if (v[2] < 0.5 || v[2] > 26) return; const C = GLOWC, E = (0.45 + 0.55 * w.pose.eye[0]) * SHE.halo, B = bodyBones(w.pose, SHE.sw, SHE.hw), wp = xform([w.x, w.y, w.z], w.a, SHE.gk).wp, h = scr(wp(bpt(B.hea, 0, 0.1, 0))), b = scr(wp(B.che.o)), pu = 0.9 + 0.1 * Math.sin(time * 2.1), c = (k) => [C[0] * k, C[1] * k, C[2] * k];
    glow(h[0], h[1], clamp(135 / v[2], 8, 105), c(120), 0.62 * E * pu, h[2] * 0.93); glow(b[0], b[1], clamp(190 / v[2], 8, 140), c(70), 0.5 * E * pu, b[2] * 0.9);
    if (w.throat) { const q = w.throat; glow(q[0], q[1], q[2], [255, 120, 30], 0.75 * q[4], q[3] * 1.2); w.throat = null; }
    for (const [x, y, r, z, k] of w.eyes) { glow(x, y, r * 2.2, [120, 40, 8], 0.5 * k, z * 1.12); glow(x, y, r * 0.8, [170, 110, 40], 0.45 * k, z * 1.12); } w.eyes.length = 0;
  }

  // =====================================================================
  //  HER ROOM. A clock too tall for its corner, a dolls' house with somebody in, letter blocks, lit toadstools, paper moths
  //  turning on threads. All of it is hers, and she is the only one who has ever been asked to play
  // =====================================================================
  let NTEX = null;
  function toySkins() {
    if (NTEX) return NTEX; const grain = (a, b) => (x, y) => mix3(a, b, clamp(vnoise(x * 0.5, y * 0.06) * 0.8 + vnoise(x * 1.7, y * 0.2) * 0.3, 0, 1));
    const wd1 = grain([96, 58, 44], [26, 14, 20]);
    const clock = skinOf(64, 64, (x, y) => { const u = (x - 31.5) / 31, v = (y - 31.5) / 31, r = Math.hypot(u, v), a = (Math.atan2(u, -v) / (Math.PI * 2)) * 12, f = Math.abs(a - Math.round(a)); if (r > 1) return null; if (r > 0.9) return [120, 84, 34]; let c = mix3([232, 214, 160], [150, 116, 70], smooth(0.2, 1, r) * 0.8 + vnoise(x * 0.2, y * 0.2) * 0.3); if (r > 0.66 && r < 0.84 && f < 0.1 + (Math.round(a) % 3 === 0 ? 0.08 : 0)) c = [32, 14, 18]; const d = segD(u, v, [-0.6, -0.5], [0.1, 0.15])[0]; if (d < 0.02) c = [50, 30, 30]; return [...c, 0.45]; });
    const house = skinOf(64, 64, (x, y) => { let c = mix3([124, 96, 112], [58, 38, 60], vnoise(x * 0.3, y * 0.3) * 0.7 + (y & 7 ? 0 : 0.5)), e = 0; const wx = (x - 4) % 20, wy = (y - 6) % 28; if (wx > 2 && wx < 14 && wy > 3 && wy < 19 && y < 54) { const on = hash(Math.floor((x - 4) / 20), Math.floor((y - 6) / 28)) > 0.3; c = on ? [255, 190, 84] : [18, 12, 26]; e = on ? 0.95 : 0; if (on) { c = mix3([255, 206, 110], [226, 112, 40], clamp((wy - 4) / 15, 0, 1)); if (wx === 8 || wy === 11) c = mix3(c, [120, 50, 30], 0.45); } } return [...c, e]; });
    const tile = skinOf(64, 64, (x, y) => { const r = Math.floor(y / 8), f = (x + (r & 1) * 5) % 10; return mix3([112, 40, 58], [34, 12, 30], (y % 8 > 5 || f < 1 ? 0.8 : 0) + hash(Math.floor((x + (r & 1) * 5) / 10), r) * 0.45); });
    const letter = (ch, a, b) => skinOf(32, 32, (x, y) => { const g = FONT[ch], i = Math.floor((x - 6) / 4), j = Math.floor((y - 2) / 4), on = i >= 0 && i < 5 && j >= 0 && j < 7 && (g[j] >> (4 - i)) & 1, ed = x < 2 || y < 2 || x > 29 || y > 29; return on ? [30, 12, 20] : ed ? b : mix3(a, b, vnoise(x * 0.3, y * 0.3) * 0.7); });
    const cap = skinOf(32, 32, (x, y) => { const s = [[8, 8, 4], [22, 12, 5], [14, 24, 4], [28, 27, 3]].some(([a, b, r]) => Math.hypot(x - a, y - b) < r); return s ? [250, 230, 210, 0.75] : [...mix3([206, 60, 70], [110, 22, 60], y / 32), 0.45]; }), stem = skinOf(8, 16, (x, y) => [...mix3([226, 210, 200], [120, 90, 120], y / 16), 0.2]), moth = skinOf(32, 32, (x, y) => { const u = x / 32, v = (y - 16) / 16; if (Math.abs(v) > 0.25 + u * 0.75 || Math.hypot(u - 0.35, v) > 0.95 - 0.12 * Math.sin(v * 9)) return null; const e = Math.hypot(u - 0.62, v + 0.1); return e < 0.1 ? [20, 12, 24] : e < 0.2 ? [230, 200, 130] : mix3([200, 190, 176], [96, 80, 100], clamp(u * 0.7 + vnoise(x, y) * 0.4, 0, 1)); });
    return (NTEX = { wd1: skinOf(64, 64, wd1), clock, house, tile, cap, stem, moth, L: ["M", "A", "O", "V"].map((c, i) => letter(c, [[200, 160, 96], [150, 172, 150], [196, 120, 100], [150, 140, 180]][i], [[92, 52, 40], [48, 62, 66], [84, 36, 42], [52, 42, 78]][i])) });
  }
  function roomSolids() { for (const [x, z, a, b, h] of [[57.75, 60.05, 0.42, 0.3, 2.3], [59.05, 62.35, 0.3, 0.3, 0.52]]) solid(x - a, x + a, CF, CF + h, z - b, z + b); }
  const TOADS = [[53.3, 63.75, 0.34, 0.15], [53.62, 63.5, 0.2, 0.1], [53.05, 64.1, 0.16, 0.08], [59.0, 65.75, 0.42, 0.18], [58.7, 66.0, 0.22, 0.11], [59.15, 65.3, 0.15, 0.08], [55.2, 71.2, 0.3, 0.14], [54.9, 71.5, 0.17, 0.09], [57.1, 62.0, 0.26, 0.12]];
  function drawRoom() {
    if (Math.hypot(cam.x - HOME.x, cam.z - HOME.z) > 21) return; const T = toySkins(); KF = TOY; GA.soft = 0; GA.base = 0.192; GA.rad = 0.18; GA.col = GLOWC; const dim = SHE.room; GA.K = norm([-cam.f[0] * 0.5 - cam.r[0] * 0.4, 0.7, -cam.f[2] * 0.5 - cam.r[2] * 0.4]);
    const set = (x, y, z) => { const d = visible([x, y, z], 1.6); if (d < 0 || d > 20) return 0; lightFor([x, y, z], 2); GL3.vis = 1 - clamp(1 - Math.exp(-Math.pow(d / 15, 1.6)), 0, 0.95) * 0.9; GL3.e = dim; return d; };
    const boxG = (at, x0, x1, y0, y1, z0, z1, t, o = {}) => { const V = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map((q) => gv(at(q))), F = [[7, 6, 5, 4], [2, 3, 0, 1], [6, 2, 1, 5], [3, 7, 4, 0], [3, 2, 6, 7]]; F.forEach((f, i) => { const q = o[i] || t; quadG3(V[f[0]], V[f[1]], V[f[2]], V[f[3]], q, 0, 0, q.w, q.h); }); };
    const place = (x, y, z, yaw, tilt, k = 1) => { const c = Math.cos(yaw), s = Math.sin(yaw), a = Math.cos(tilt), b = Math.sin(tilt); return (q) => { const X = q[0] * a - q[1] * b, Y = q[0] * b + q[1] * a; return [x + (X * c + q[2] * s) * k, y + Y * k, z + (-X * s + q[2] * c) * k]; }; };
    // the clock leans
    if (set(57.75, CF + 1.2, 60.05)) { const L = place(57.75, CF, 60.05, 0.06, 0.07 + Math.sin(time * 0.6) * 0.006), W1 = T.wd1; boxG(L, -0.34, 0.34, 0, 0.42, -0.22, 0.24, W1); boxG(L, -0.22, 0.22, 0.42, 1.6, -0.16, 0.17, W1); boxG(L, -0.36, 0.36, 1.58, 2.24, -0.2, 0.22, W1); const R = [[-0.42, 2.22, 0.24], [0.42, 2.22, 0.24], [0.1, 2.72, 0.05], [0.42, 2.22, -0.22], [-0.42, 2.22, -0.22]].map((q) => gv(L(q))); for (const [a, b] of [[0, 1], [1, 3], [4, 0]]) triG3(R[a], R[b], R[2], T.tile, 0, 40, 40, 40, 20, 0);
      quadG3(...[[-0.29, 2.2, 0.232], [0.29, 2.2, 0.232], [0.29, 1.62, 0.232], [-0.29, 1.62, 0.232]].map((q) => gv(L(q))), T.clock, 0, 0, 64, 64, 0.01); const hd = (a, l, b) => { const x = Math.sin(a) * l, y = Math.cos(a) * l, u = Math.cos(a) * b, v = -Math.sin(a) * b, q = [[-u, 1.91 - v, 0.24], [u, 1.91 + v, 0.24], [x, 1.91 + y, 0.24]].map((q2) => gv(L(q2))); triG3(q[0], q[1], q[2], NOIR, 0, 0, 1, 0, 0, 1, 0.02); }, tm = Math.floor(time * 2) / 2; hd(tm * 0.5, 0.21, 0.016); hd(tm * 0.042 + 1, 0.13, 0.022);
      const sw = Math.sin(time * Math.PI) * 0.16, pb = [Math.sin(sw) * 0.6, 1.5 - Math.cos(sw) * 0.62, 0.19], P1 = scr(L([0, 1.5, 0.19])), P2 = scr(L(pb)); quadG3(...[[-0.15, 1.5, 0.176], [0.15, 1.5, 0.176], [0.15, 0.62, 0.176], [-0.15, 0.62, 0.176]].map((q) => gv(L(q))), NOIR, 0, 0, 1, 1, 0.004); setRamp(RP.brass, RP.brass, 2); LL[0] = LL[1] = 0.6; hair(P1, P2, 1, 1, 1.02); dot2(L(pb), pk("#c89a48"), 0.1, 1.03); }
    // the dolls' house, on a stranger's tomb
    if (set(54.25, CF + 1.4, 61.25)) { const L = place(54.25, CF + 0.86, 61.25, 0.32, -0.05); boxG(L, -0.42, 0.42, 0, 0.72, -0.24, 0.24, T.house); const R = [[-0.48, 0.7, 0.29], [0.48, 0.7, 0.29], [0.4, 1.12, 0], [-0.4, 1.12, 0], [0.48, 0.7, -0.29], [-0.48, 0.7, -0.29]].map((q) => gv(L(q))); quadG3(R[3], R[2], R[1], R[0], T.tile, 0, 0, 64, 40); quadG3(R[2], R[3], R[5], R[4], T.tile, 0, 0, 64, 40); triG3(R[1], R[4], R[2], T.house, 0, 54, 64, 54, 32, 0); triG3(R[5], R[0], R[3], T.house, 0, 54, 64, 54, 32, 0); boxG(L, 0.18, 0.28, 0.86, 1.3, -0.12, -0.02, T.wd1); }
    // blocks: somebody was spelling it
    if (set(59.05, CF + 0.4, 62.35)) { const b = (x, y, z, a, i, s = 0.26) => { const L = place(x, y, z, a, 0, 1), q = T.L[i]; boxG(L, -s / 2, s / 2, 0, s, -s / 2, s / 2, q); }; b(59.18, CF, 62.45, 0.2, 0); b(58.88, CF, 62.25, -0.35, 1); b(59.05, CF + 0.26, 62.36, 0.05, 0); b(58.55, CF, 62.85, 0.8, 1); b(54.95, CF + 0.86, 61.0, 0.5, 2, 0.18); }
    for (const [x, z, h, r] of TOADS) { if (!set(x, CF + h, z)) continue; const y = CF, q = Math.sin(time * 1.1 + x * 5) * 0.01, id = (v) => v; loftSkin([[x, y, z, r * 0.24, r * 0.24], [x + q, y + h * 0.5, z, r * 0.17, r * 0.17], [x + q * 2, y + h, z, r * 0.2, r * 0.2]], [1, 0, 0], 5, T.stem, [0, 0, 8, 16], id); loftSkin([[x + q * 2, y + h * 0.86, z, r * 0.7, r * 0.7], [x + q * 2, y + h * 0.82, z, r, r], [x + q * 2, y + h + r * 0.35, z, r * 0.74, r * 0.74], [x + q * 2, y + h + r * 0.62, z, r * 0.05, r * 0.05]], [1, 0, 0], 7, T.cap, [0, 31, 32, 0], id); }
    for (let i = 0; i < 6; i++) { const x = 53.8 + hash(i, 31) * 5, z = 62 + hash(i, 32) * 7, y = CF + 1.75 + hash(i, 33) * 0.8 + Math.sin(time * 0.7 + i) * 0.03; if (!set(x, y, z)) continue; const a = time * (0.2 + hash(i, 34) * 0.3) * (i & 1 ? 1 : -1) + i, f = 0.35 + 0.3 * Math.sin(time * 1.6 + i * 2), c = Math.cos(a), s = Math.sin(a), k = 0.2; for (const sd of [-1, 1]) { const P = (u, v) => gv([x + (c * u * sd * Math.cos(f) + s * v) * k, y + u * Math.sin(f) * k, z + (-s * u * sd * Math.cos(f) + c * v) * k]); quadG3(P(0, -1), P(1, -1), P(1, 1), P(0, 1), T.moth, 0, 0, 32, 32); } setRamp(RP.bone, RP.bone, 4); LL[0] = 0.25; LL[1] = 0; const e = [x, CF + 3.65, z]; if (view(e)[2] > 0.3) hair(scr([x, y, z]), scr(e), 1, 0.7, 1.002); }
  }
  function roomLamps(cx, cz, out) {
    const w = cinder, rm = SHE.room; if (Math.abs(w.x - cx) < 26 && Math.abs(w.z - cz) < 26) out.push({ x: w.x, y: w.y + 0.95, z: w.z, c: GLOWC, f: (SHE.lamp[0] + SHE.lamp[1] * w.pose.eye[0]) * (0.92 + 0.08 * Math.sin(time * 2.1)), soul: true, dim: true, green: true, k: 90 }); if (Math.hypot(HOME.x - cx, HOME.z - cz) > 26) return;
    out.push({ x: 53.4, y: CF + 0.55, z: 63.9, c: [0.95, 0.24, 0.42], f: (0.42 + 0.05 * Math.sin(time * 1.3)) * rm, soul: true, dim: true, k: 91 }, { x: 58.9, y: CF + 0.6, z: 65.4, c: [0.6, 0.28, 0.85], f: (0.45 + 0.05 * Math.sin(time * 1.1 + 2)) * rm, soul: true, dim: true, k: 92 }, { x: 54.5, y: CF + 1.5, z: 62.0, c: [1, 0.6, 0.24], f: (0.5 + 0.03 * Math.sin(time * 7)) * (0.4 + 0.6 * rm), soul: true, dim: true, k: 93 });
  }
  // The colour of the page: shadows lean to violet near her. Looked up, one table per channel
  const GRD = { k: -1, r: new Uint8Array(256), g: new Uint8Array(256), b: new Uint8Array(256) };
  function roomGrade() {
    const d = Math.min(Math.hypot(P.x - HOME.x, P.z - HOME.z), Math.hypot(P.x - cinder.x, P.z - cinder.z)), k = Math.round(smooth(17, 6, d) * 8) / 8; if (k <= 0) return;
    if (GRD.k !== k) { GRD.k = k; const S = [[1.03, 1], [0.95, 0], [0.92, 6]]; ["r", "g", "b"].forEach((c, j) => { for (let v = 0; v < 256; v++) { const u = v / 255; GRD[c][v] = clamp(mixn(v, (u + (u * u * (3 - 2 * u) - u) * 0.35) * 255 * S[j][0] + S[j][1] * (1 - u) * (v > 0 ? 1 : 0.6), k), 0, 255); } }); }
    const R = GRD.r, G2 = GRD.g, B = GRD.b; for (let i = 0, n = W * VH; i < n; i++) { const p = buf[i]; buf[i] = (255 << 24) | (B[(p >>> 16) & 255] << 16) | (G2[(p >>> 8) & 255] << 8) | R[p & 255]; }
  }

  // =====================================================================
  //  HOW SHE SPENDS THE NIGHT. One small game after another, each with something to sing or to say (PLAYLIST). She never follows
  //  him, never touches him and never minds him. If he sits and listens for a while she remembers that she had a playmate once: the
  //  black stray in the graves (TOM, below). Each thing she then tells him is a little more use than the last: that he exists,
  //  that he pulls the lid shut, and which room his purring came from.
  //  ?seed=123 fixes the night's number, so the cat lies in the same grave every time
  // =====================================================================
  const HOME = { x: 56.4, z: 64.2, a: -2.4 };                      // where she sits
  const POSES = {
    // on her knees, rocking it
    rock: (t) => { const r = S1(t * 1.05), sob = Math.pow(Math.max(0, S1(t * 0.41)), 5) * S1(t * 15) * 0.022; return wpose({ pel: [0, 0.32, -0.14 + r * 0.015], pr: [0.06 + r * 0.04, 0, r * 0.02], sp: [0.16 + r * 0.03, 0, 0], ch: [0.18 + sob, 0, -0.04], nk: [0.22, -0.1, -0.05], hd: [0.26 + sob * 1.5, -0.28, -0.24], hR: [0.0, 0.62, 0.3], hL: [-0.02, 0.56, 0.32], eR: [1, -0.6, -0.1], eL: [-1, -0.6, -0.1], fR: [0.15, 0.07, -0.44], fL: [-0.15, 0.07, -0.44], kR: [0.3, 0.1, 1], kL: [-0.3, 0.1, 1], jaw: [0.06 + Math.max(0, sob) * 6], eye: [0.3], grip: [0.55, 0.55], flow: [0, -0.1, 0.12] }); },
    // a woman walking home with a child on her arm. That is all it is, until one sees her hand
    walk: (t, w) => { const p = w.ph, a = w.amp, s = S1(p), c = Math.cos(p); return wpose({ pel: [s * 0.035 * a, 0.9 + Math.abs(c) * 0.03 * a, 0], pr: [0.06, s * 0.14 * a, s * 0.05 * a], sp: [0.06, 0, 0], ch: [0.05, -s * 0.12 * a, -s * 0.03], nk: [0.02, 0, 0], hd: [0.02, S1(t * 0.7) * 0.08, -0.22 + S1(t * 0.9) * 0.08], hR: [0.2 + S1(t * 1.6) * 0.04, 1.28 + S1(t * 2.1) * 0.04, 0.56], hL: [0.0, 1.1, 0.27], eR: [0.8, -0.8, -0.3], eL: [-1, -0.6, -0.1], fR: [0.09, 0.07 + Math.max(0, c) * 0.13 * a, s * 0.33 * a], fL: [-0.09, 0.07 + Math.max(0, -c) * 0.13 * a, -s * 0.33 * a], jaw: [0.16 + Math.max(0, S1(t * 1.9)) * 0.18], eye: [0.7], grip: [0.35, 0.6], flow: [0, 0.02, -0.35 * a] }); },
    // hopscotch, one hand for balance. The stones have no numbers. She knows them anyway
    skip: (t, w) => { const p = w.ph, a = w.amp, s = S1(p), c = Math.cos(p), hop = Math.abs(s) * 0.15 * a; return wpose({ pel: [s * 0.03 * a, 0.89 + hop, 0], pr: [0.08 * a, s * 0.22 * a, s * 0.08 * a], sp: [0.05, 0, 0], ch: [0.03, -s * 0.24 * a, -s * 0.07 * a], nk: [-0.04, 0, 0], hd: [-0.08, S1(t * 1.3) * 0.12, 0.24 * S1(p * 0.5 + t * 0.6)], hR: [0.5 + 0.05 * s, 1.12 - s * 0.2 * a, 0.12 + c * 0.1 * a], hL: [0.0, 1.1 + hop * 0.6, 0.27], eR: [0.7, -0.6, -0.6], eL: [-1, -0.6, -0.1], fR: [0.08, 0.07 + Math.max(0, c) * 0.34 * a + hop * 0.6, s * 0.3 * a], fL: [-0.08, 0.07 + Math.max(0, -c) * 0.34 * a + hop * 0.6, -s * 0.3 * a], jaw: [0.1], eye: [0.85], grip: [0.2, 0.6], flow: [0, 0.18 * a, -0.45 * a] }); },
    // round and round, with the only partner she has
    twirl: (t) => { const s = S1(t * 2.03), c = Math.cos(t * 2.03), b = Math.abs(S1(t * 3.04)); return wpose({ pel: [s * 0.05, 0.9 + b * 0.05, 0], pr: [0, 0, s * 0.05], sp: [-0.04, 0, -s * 0.05], ch: [-0.08, 0, s * 0.06], nk: [-0.06, 0, 0.05], hd: [-0.14, 0.1, 0.16 + s * 0.12], hR: [0.56, 1.36 + s * 0.08, 0.08 + c * 0.06], hL: [0.02, 1.12, 0.27], eR: [0.5, -0.8, -0.5], eL: [-1, -0.6, -0.1], fR: [0.1, 0.07 + Math.max(0, s) * 0.1, 0.06 + c * 0.08], fL: [-0.1, 0.07 + Math.max(0, -s) * 0.1, -0.06 - c * 0.08], jaw: [0.1], eye: [0.6], grip: [0.15, 0.6], flow: [0.3, 0.22, -0.3] }); },
    // face to the clock, hand over her eyes. No peeping
    count: (t) => { const n = S1(t * 2.6); return wpose({ pel: [0, 0.9, 0], pr: [0.03, 0, 0], sp: [0.05, 0, 0], ch: [0.12, 0, n * 0.04], nk: [0.12, 0, 0], hd: [0.12, 0, n * 0.1], hR: [0.03, 1.55, 0.3], hL: [0.0, 1.1, 0.27], eR: [1, -0.4, 0.3], eL: [-1, -0.6, -0.1], fR: [0.08, 0.07 + Math.max(0, n) * 0.05, 0.03], fL: [-0.08, 0.07, 0], jaw: [0.08], eye: [0.02], grip: [0.12, 0.6] }); },
    // bent over a stone bed, looking for somebody
    peer: (t, w) => { const s = S1(t * 0.9), r = smooth(0.3, 1.4, w.t); return wpose({ pel: [s * 0.03, 0.87, -0.16 * r], pr: [0.42 * r, s * 0.08, 0], sp: [0.2 * r, 0, 0], ch: [0.12 * r, s * 0.14, 0], nk: [-0.12, 0, 0], hd: [-0.1, s * 0.3, 0.14], hR: [0.26, 0.82, 0.5 * r + 0.1], hL: [0.0, mixn(1.1, 0.96, r), mixn(0.27, 0.42, r)], eR: [0.8, 0.2, -0.6], eL: [-1, -0.6, -0.1], fR: [0.12, 0.07, 0.08], fL: [-0.12, 0.07, -0.18], jaw: [0.1], eye: [0.9], grip: [0.3, 0.6] }); },
    // standing, telling him something
    talk: (t, w) => { const s = S1(t * 1.15), g = S1(t * 2.3); return wpose({ pel: [s * 0.025, 0.91, 0], pr: [0.03, w.look * 0.15, s * 0.03], sp: [0.05, 0, 0], ch: [0.06, w.look * 0.25, 0], nk: [0.06, w.look * 0.3, 0], hd: [0.12, w.look * 0.4, -0.2 + s * 0.12], hR: [0.3 + g * 0.04, 1.12 + g * 0.06, 0.4], hL: [0.0, 1.1, 0.27], eR: [0.8, -0.8, -0.3], eL: [-1, -0.6, -0.1], fR: [0.09, 0.07, 0.05], fL: [-0.09, 0.07, -0.04], jaw: [0.08], eye: [0.9], grip: [0.2, 0.6] }); },
  };
  // What is sung and said, one string for every line that is marked in her score (cinderKit). NOTES: the ones without words, in seconds
  const LYRIC = {
    lull: ["SLEEP, LITTLE EMBER, THE NIGHT IS WARM ENOUGH.", "HUSH, LITTLE EMBER, THE DARK IS DEEP AND SOFT."],
    stones: ["ONE FOR THE CANDLE, TWO FOR THE STONE,", "THREE FOR THE LITTLE ONE SLEEPING ALONE.", "FOUR FOR THE EMBER, FIVE FOR THE COAL,", "SIX FOR THE BLACK CAT WHO CRAWLED DOWN A HOLE."],
    ashes: ["ROUND AND ROUND THE EMBERS GO,", "SOFT AS FEATHERS, GREY AS SNOW.", "ROUND AND ROUND AND DOWN THEY FALL.", "HUSH, MY LITTLE ONE. THAT IS ALL."],
    puss: ["BLACK CAT, BLACK CAT, WHERE DO YOU LIE?", "UNDER THE LID WHERE THE DEAD GO BY.", "BLACK CAT, BLACK CAT, WHAT DO YOU DREAM?", "MILK AND A MOON AND A SILVER STREAM."],
    greet: ["OH! A LITTLE ONE. WITH FOUR FEET.", "SIT, SIT. YOU ARE JUST IN TIME FOR EVERYTHING."], caps: ["THE TOADSTOOLS TALK ABOUT ME WHEN I SLEEP.", "SO I DO NOT SLEEP. THAT TEACHES THEM."], queen: ["I AM THE QUEEN OF THIS ROOM.", "THAT IS WHY NOBODY ELSE IS IN IT."], skulls: ["THE SKULLS ARE SUCH GOOD LISTENERS.", "THEY NEVER INTERRUPT. NOT ONCE."], clock: ["THE CLOCK SAYS IT IS SUPPER TIME.", "IT HAS SAID SO FOR A HUNDRED YEARS. I AM SO FULL."],
    count: ["ONE... TWO... THREE... FOUR...", "READY OR NOT, HERE I COME!"], nobody: ["NOBODY. I WIN AGAIN."],
    stray: ["THERE WAS A BLACK STRAY. WE PLAYED IN THE GRAVES, HE AND I.", "HE HID. I COUNTED TO A HUNDRED. HE NEVER CAME OUT."], peer: ["PUSS? PUSS, PUSS?", "NO. ONLY BONES IN THIS ONE."], lid: ["HE PULLS THE LID SHUT. HE SAYS THE DRAUGHT TICKLES.", "TRY THE BEDS, ONE BY ONE. HE COUNTS THAT AS PLAYING."],
    east: ["I HEARD HIM PURR LAST NIGHT.", "EAST. THE BIG COLD ROOM WITH THE MANY BEDS."], south: ["HE IS NOT FAR.", "SOUTH, WHERE THE ROOM IS SMALL AND THE BEDS STAND CLOSE."], deep: ["HE WENT A LONG WAY OFF.", "SOUTH AND EAST, PAST THE STONE FACES."], stair: ["HE LIKES THE PAINTED STAIR.", "FAR SOUTH. ONLY TWO BEDS THERE."],
    found: ["THERE YOU ARE! YOU HID TOO WELL.", "TAKE HIM TO THE SKULL THAT TALKS. HE LOVES A RIDDLE."], bye: ["HE IS WITH THE SKULL? GOOD. HE ALWAYS GUESSES FISH.", "THEY WILL BOTH WIN. I LET THEM."],
  }, NOTES = { hum: 11, croon: 7, weep: 6 };
  const PLAYLIST = [["skip", "stones"], ["rock", "hum"], ["walk", "caps"], ["count", "count"], ["twirl", "ashes"], ["walk", "queen"], ["rock", "lull"], ["walk", "skulls"], ["rock", "croon"], ["skip", "stones"], ["walk", "clock"], ["rock", "weep"], ["twirl", "hum"]];
  const SPOTS = { count: [57.75, 61.2, Math.PI], peer: [54.3, 67.2, 0] }, PACE = { walk: 0.95, skip: 1.7, count: 1.5, peer: 1.3, rock: 1.1, twirl: 1.2 };
  const cinder = { x: HOME.x, z: HOME.z, y: CF, a: HOME.a, form: 1, eyes: [], mode: "rock", t: 0, ph: 0, amp: 0, v: 0, look: 0, los: false, losT: 0, act: null, n: 0, heard: 0, since: 0, line: null, snd: null, met: false, grief: false, found: false, bye: false, mouth: 0, then: null, wait: 0, idle: 0, to: null, pl: -1 };
  cinder.pose = cinder.from = POSES.rock(0);

  // ---- Her voice, worked out in a second thread the first time anyone comes near. Kept in 16 bits, made into a buffer when it is wanted
  const VOICE = { got: {}, asked: new Set(), wk: null };
  function askVoice() {
    if (!Snd.ac || VOICE.asked.has(TOM.room)) return; const all = ["stones", "hum", "greet", "caps", "count", "nobody", "stray", "ashes", "queen", "lull", "peer", "lid", TOM.room, "skulls", "puss", "croon", "clock", "found", "weep", "bye"].filter((n) => !VOICE.asked.has(n)); for (const n of all) VOICE.asked.add(n);
    const pack16 = (f) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) o[i] = f[i] * 32000; return o; };
    try { if (!VOICE.wk) { VOICE.wk = new Worker(URL.createObjectURL(new Blob([`${cinderKit}; const K = cinderKit(), pack16 = ${pack16}; onmessage = (e) => { for (const n of e.data) { const q = K.make(n, 26000), l = pack16(q.l), r = pack16(q.r); postMessage([n, { l, r, cues: q.cues, mouth: q.mouth, words: q.words }], [l.buffer, r.buffer, q.mouth.buffer]); } };`], { type: "text/javascript" }))); VOICE.wk.onmessage = (e) => { VOICE.got[e.data[0]] = e.data[1]; }; } VOICE.wk.postMessage(all); }
    catch (e) { const K = cinderKit(); let k = 0; const go = () => { if (k >= all.length) return; const n = all[k++], q = K.make(n, 26000); VOICE.got[n] = { l: pack16(q.l), r: pack16(q.r), cues: q.cues, mouth: q.mouth, words: q.words }; setTimeout(go, 60); }; go(); }
  }
  function cinderHears(w) { const d = Math.hypot(w.x - cam.x, w.z - cam.z), wall = w.los ? 0 : 1; return [clamp(1.12 - d / 26, 0, 1) ** 1.4 * (wall ? 0.75 : 1), pan(w), clamp((wall ? 1500 : 9500) - d * 90, 500, 9500)]; }
  function hushNow(w) { if (w.snd) w.snd.stop(0.12); w.snd = null; w.line = null; }
  function speakLine(w, n) {                                       // one voice at a time. With the sound off, or not worked out yet, the words still come, at a reader's pace
    hushNow(w); const b = VOICE.got[n], T = LYRIC[n] || [], read = (s) => 1.3 + s.length * 0.075, L = { n, t: 0, i: 0, b: null, k: T.length && n !== "lull" ? 0.85 : 0.72 };
    if (b && Snd.ac) { const q = Snd.ac.createBuffer(2, b.l.length, 26000); for (const [c, a] of [[0, b.l], [1, b.r]]) { const f = q.getChannelData(c); for (let i = 0; i < a.length; i++) f[i] = a[i] / 32000; } const [v, pn, f] = cinderHears(w); w.snd = Snd.sample(q, v * L.k, pn, f); L.b = b; L.cues = b.cues; L.end = b.words + 0.3; }
    else { let at = 0.3; L.cues = T.map((s) => { const c = at; at += read(s); return c; }); L.end = T.length ? at : NOTES[n] || 6; } w.line = L;
  }
  function stepLine(w, dt, d) {
    const L = w.line; w.mouth += ((L && L.b ? Math.min(1, (L.b.mouth[Math.max(0, Math.floor((L.t - 0.02) * 30))] || 0) * 1.5) : L && LYRIC[L.n] ? 0.35 + 0.35 * Math.sin(L.t * 13) : 0) - w.mouth) * Math.min(1, dt * 22);
    if (w.snd) { const [v, pn, f] = cinderHears(w); w.snd.set(v * (L ? L.k : 0.7), pn, f); if (Snd.ac.currentTime > w.snd.end) w.snd = null; }
    if (!L) return; L.t += dt; const T = LYRIC[L.n]; if (T && L.i < T.length && L.t >= L.cues[L.i]) { const more = L.i + 1 < T.length; if (d < 15) say(T[L.i], Math.max(1.6, (more ? L.cues[L.i + 1] : L.end) - L.t + (more ? 0 : 0.7))); L.i++; } if (L.t > L.end) w.line = null;
  }

  // ---- The way through the tunnels, on the map of letters. She uses it, and so does the cat
  function tunnelWay(x, z, tx, tz) {
    const c = (v) => Math.floor(v / KS), i0 = c(x), j0 = c(z), i1 = c(tx), j1 = c(tz), N = KN; if (i0 === i1 && j0 === j1) return [tx, tz]; if (!ca(i1, j1)) return null; const seen = new Uint8Array(N * N), q = [[i1, j1]]; seen[j1 * N + i1] = 1;
    for (let h = 0; h < q.length; h++) { const [i, j] = q[h]; for (const [a, b] of SIDES) { const u = i + a, v = j + b; if (u === i0 && v === j0) return [(i + 0.5) * KS, (j + 0.5) * KS]; if (u < 0 || v < 0 || u >= N || v >= N || seen[v * N + u] || !ca(u, v)) continue; seen[v * N + u] = 1; q.push([u, v]); } } return null;
  }
  function walkTo(w, tx, tz, v, dt) {
    w.los2 = (w.los2 || 0) - dt; if (w.los2 < 0) { w.los2 = 0.15; const d = Math.hypot(tx - w.x, tz - w.z); w.clear = d < 13 && seeThrough(w.x, w.y + 0.45, w.z, tx, w.y + 0.45, tz) && seeThrough(w.x, w.y + 1.2, w.z, tx, w.y + 1.2, tz); w.way = w.clear ? null : tunnelWay(w.x, w.z, tx, tz); }
    const g = w.way || [tx, tz], ox = w.x, oz = w.z; moveTo(w, g[0], g[1], v, dt, 4, 0.32); const gy = groundAt(w.x, w.z, w.y, 0.35); if (gy > -90) w.y += (gy - w.y) * Math.min(1, dt * 12); w.ph += Math.hypot(w.x - ox, w.z - oz) * (w.mode === "skip" ? 3.9 : 3.5); w.v = Math.hypot(w.x - ox, w.z - oz) / Math.max(1e-3, dt);
  }
  // An open piece of her floor, in sight of where she stands
  function spotFor(w, far) { for (let n = 0; n < 40; n++) { const x = rnd(50.2, 61.9), z = rnd(60.6, 72.4), d = Math.hypot(x - w.x, z - w.z); if (d < far || d > 7.5 || solidHere(x, z, CF, 0.5) || Math.hypot(x - P.x, z - P.z) < 0.8 || !seeThrough(w.x, CF + 0.4, w.z, x, CF + 0.4, z)) continue; return [x, z]; } return [HOME.x, HOME.z]; }
  const mood = (w, m) => { if (w.mode === m) return; w.from = w.pose; w.mode = m; w.t = 0; };
  function begin(w, game, line) { w.act = { game, line, go: SPOTS[game] || (game === "rock" ? [HOME.x, HOME.z, HOME.a] : game === "twirl" ? spotFor(w, 0) : null), t: 0, at: false, said: false, over: 0 }; w.n++; w.to = null; }
  // What next? Something about the cat, if he has been listening long enough; otherwise whatever is next on her list
  function nextGame(w, near) {
    w.since++; if (near && !w.met) { w.met = true; begin(w, "talk", "greet"); return; }
    if (TOM.st > 0) w.then = null;
    if (near && TOM.st === 0) {
      const tell = (n, ...g) => { TOM.told = n; w.since = 0; begin(w, ...g); store(); };
      if (w.then) { const g = w.then; w.then = null; w.since = 0; begin(w, ...g); return; }
      if (TOM.told === 0 && w.heard > 30 && w.since > 2) { tell(1, "talk", "stray"); return; }
      if (TOM.told === 1 && w.since > 1) { tell(2, "peer", "peer"); w.then = ["talk", "lid"]; return; }
      if (TOM.told > 1 && w.since > (TOM.told === 2 ? 0 : 5)) { tell(3, "talk", TOM.room); return; }
      if (TOM.told > 0 && w.n % 4 === 0) { begin(w, "walk", "puss"); return; }
    }
    if (near && TOM.st === 1 && !w.found && Math.hypot(TOM.x - w.x, TOM.z - w.z) < 12) { w.found = true; begin(w, "talk", "found"); return; }
    if (near && TOM.st === 3 && !w.bye) { w.bye = true; begin(w, "talk", "bye"); return; }
    w.pl = (w.pl + 1) % PLAYLIST.length; begin(w, ...PLAYLIST[w.pl]);
  }
  function stepCinder(dt) {
    const w = cinder, dx = P.x - w.x, dz = P.z - w.z, d = Math.hypot(dx, dz), dy = Math.abs(P.y - w.y), here = dy < 2.6 && !P.dead; if (d < 34) askVoice(); w.t += dt; w.losT -= dt; if (w.losT < 0) { w.losT = 0.12; w.los = d < 24 && dy < 3 && seeThrough(w.x, w.y + 1.1, w.z, P.x, P.y + 0.45, P.z); }
    stepAir(w, dt, d); stepLine(w, dt, d); const near = here && d < 11 && (w.los || d < 5); if (near) w.heard += dt;
    if (near && w.los && !w.grief && !G.msg) { w.grief = true; say("SHE CARRIED IT OUT. SHE WAS NOT QUICK ENOUGH.", 4.4); w.wait = 4.5; if (!w.line) w.act = null; }
    if (d > 40 && !w.line) { w.act = null; return; }               // nobody to hear it: she waits where he left her
    if (near && !w.met && w.act && !w.line) w.act = null;          // company! Whatever it was can wait
    w.wait -= dt; if (!w.act && w.wait < 0 && (VOICE.got.stones || !Snd.ac || (w.idle += dt) > 9)) nextGame(w, near);
    const A = w.act; let v = 0; const turn = (a, r = 3) => { const e = wrapPi(a - w.a); w.a += clamp(e, -dt * r, dt * r); return Math.abs(e); };
    if (A) {
      A.t += dt; const speakNow = () => { if (!A.said) { A.said = true; speakLine(w, A.line); } };
      if (A.go && !A.at) {                                         // on her way to where this game is played
        const q = Math.hypot(A.go[0] - w.x, A.go[1] - w.z);
        if (q < 0.22 || A.t > 14) { if (q < 0.5) { w.x += (A.go[0] - w.x) * Math.min(1, dt * 5); w.z += (A.go[1] - w.z) * Math.min(1, dt * 5); } w.v = 0; if (A.go[2] === undefined || turn(A.go[2]) < 0.06) { A.at = true; A.t = 0; mood(w, A.game); } } else { mood(w, "walk"); walkTo(w, A.go[0], A.go[1], PACE[A.game] || 1, dt); v = w.v; }
      } else if (A.game === "walk" || A.game === "skip") {
        mood(w, A.game); w.stuck = w.v < 0.2 ? (w.stuck || 0) + dt : 0; if (!w.to || Math.hypot(w.to[0] - w.x, w.to[1] - w.z) < 0.45 || w.stuck > 0.9) { w.to = spotFor(w, 2); w.stuck = 0; }
        if (d > 0.8 || Math.abs(wrapPi(Math.atan2(dx, dz) - w.a)) > 1) { walkTo(w, w.to[0], w.to[1], PACE[A.game], dt); v = w.v; } else { w.v = 0; turn(Math.atan2(w.to[0] - w.x, w.to[1] - w.z)); }        // a cat in the way: she goes round him
        if (A.t > 0.8) speakNow();
      } else {
        mood(w, A.over ? "talk" : A.game); w.v = 0; if (A.game === "twirl") w.a = wrapPi(w.a + dt * 1.9 * smooth(0, 1.5, A.t)); else if (A.game === "talk") turn(Math.atan2(dx, dz), 2.4); else if (A.over) turn(A.over > 1.6 ? -1.25 : 1.1, 2.6);
        if (A.t > (A.game === "talk" ? 0.7 : 1.2)) speakNow();
        if (A.game === "count" && A.said && !w.line && A.over < 2.6) { A.over += dt; if (A.over >= 2.6) speakLine(w, "nobody"); }       // she turns round, looks left, looks right. There is nobody
      }
      if (A.said && !w.line && A.t > 2 && (A.game !== "count" || A.over >= 2.6)) { w.act = null; w.wait = 0.8 + Math.random() * 1.6; }
    } else w.v = 0;
    w.amp += (clamp(v / (w.mode === "skip" ? 1.3 : 1.1), 0, 1) - w.amp) * Math.min(1, dt * 6); w.look += ((d < 9 && w.mode === "talk" && A && !A.over ? clamp(-wrapPi(Math.atan2(dx, dz) - w.a), -1.3, 1.3) : 0) - w.look) * Math.min(1, dt * 2.4);
    const mx = wmix(w.from, POSES[w.mode](w.mode === "rock" ? w.t : time, w), smooth(0, w.mode === "rock" || w.from.pel[1] < 0.6 ? 1.6 : 0.8, w.t)); w.pose = w.line || w.mouth > 0.02 ? Object.assign({}, mx, { jaw: [Math.max(mx.jaw[0] * 0.4, w.mouth * (w.line && w.line.n === "hum" ? 0.12 : 0.5))] }) : mx;
    if (here && d < 0.5 && d > 1e-3) { P.x += (dx / d) * (0.5 - d); P.z += (dz / d) * (0.5 - d); pushOut(P, CATC, BODY.step, BODY.h); }       // her skirt gives way, and so does he
  }
  // what drifts in her air, where her eyes go, when she blinks; and the clock
  function stepAir(w, dt, d) {
    if (d > 26) return; const lost = w.mode === "rock" || w.mode === "count", sees = !lost && (d < 6 || w.mode === "talk"); w.pt = time; w.nb = (w.nb || 2) - dt; if (w.nb < 0) w.nb = 1.6 + Math.random() * 4; w.blinkK = w.nb < 0.16 ? 1 - Math.abs(w.nb - 0.08) / 0.08 : 0;
    const e = clamp(wrapPi(Math.atan2(P.x - w.x, P.z - w.z) - w.a), -0.7, 0.7), E = w.gaze || (w.gaze = [0, 0]); E[0] += ((sees ? -e : Math.sin(time * 0.4) * 0.15) - E[0]) * Math.min(1, dt * 9); E[1] += ((sees ? clamp(0.5 - d * 0.06, 0.05, 0.4) : lost ? 0.45 : 0.1) - E[1]) * Math.min(1, dt * 7);
    if (Math.random() < dt * (w.mode === "twirl" || w.mode === "skip" ? 14 : 7)) { const ash = Math.random() < 0.62; parts.push({ x: w.x + rnd(-0.35, 0.35), y: w.y + rnd(0.2, 1.4), z: w.z + rnd(-0.35, 0.35), vx: rnd(-0.12, 0.12), vy: ash ? rnd(-0.12, 0.1) : rnd(0.1, 0.4), vz: rnd(-0.12, 0.12), life: rnd(0.8, 2.4), c: pk(ash ? "#5a5452" : ["#ff8a30", "#c04a1c"][(Math.random() * 2) | 0]), g: 0 }); }
    if (Math.hypot(P.x - HOME.x, P.z - HOME.z) < 14 && Math.random() < dt * 9) parts.push({ x: rnd(53, 60), y: CF + rnd(0.1, 2.4), z: rnd(61, 71), vx: rnd(-0.06, 0.06), vy: rnd(-0.03, 0.09), vz: rnd(-0.06, 0.06), life: rnd(2, 4), c: pk("#7a4a68"), g: 0 });
    w.tick0 = (w.tick0 || 0) - dt; if (w.tick0 < 0) { w.tick0 = 1; const q = Math.hypot(P.x - 57.75, P.z - 60); if (q < 15) Snd.fx("clink", 0.3 * clamp(1 - q / 15, 0, 1) * ((w.tk = !w.tk) ? 1 : 0.6), pan({ x: 57.75, z: 60 })); }
  }
  function cinderReset() { const w = cinder; hushNow(w); Object.assign(w, { x: HOME.x, z: HOME.z, y: CF, a: HOME.a, mode: "rock", t: 0, v: 0, amp: 0, act: null, n: 0, heard: 0, since: 0, pl: -1, met: false, grief: false, found: false, bye: false, then: null, wait: 0, idle: 0, to: null }); w.pose = w.from = POSES.rock(time); }

  // =====================================================================
  //  TOM. The low-poly one (ALLEY TUFTS), asleep in one of the shut graves (BEDS). Which one is decided by the night's seed, so it is
  //  another every time a night begins, and the same again when that night is continued. Nothing gives him away: he is not drawn and
  //  makes no sound until somebody has moved the lid. Then he is up like a jack-in-the-box. He follows the cat who found him, talks of
  //  riddles, and stays for good once he has been led to the Riddler's chamber. Everything he says is one plain meow; the rest is subtitles.
  //    st: 0 asleep, unseen   1 awake, following   2 meeting the Riddler   3 at home in the chamber    told: how much Cinder has let slip (0-3)
  // =====================================================================
  const tomSay = (t, d = 4.5, k = 0.92) => { Snd.fx("meow", k, pan(TOM)); say("MEOW. (" + t + ")", d); };
  const ringAt = (a, r) => [COURT.x + Math.sin(a) * r, COURT.z + Math.cos(a) * r];
  function hideTom(seed, told, st) {
    const r = rng(seed ^ 0x7043a7); r(); const g = BEDS[Math.floor(r() * BEDS.length)], at = st > 1 ? ringAt(-1.9, 10) : st ? [g.x + (g.long ? 0 : 1.05), g.z + (g.long ? 1.05 : 0)] : [g.lx, g.lz]; for (const k of ["wet", "still", "way", "wayT", "paw", "away", "asks", "retort", "ri"]) TOM[k] = 0;
    Object.assign(TOM, { st, told: told | 0, seed, grave: g, room: g.room, x: at[0], y: CF, z: at[1], a: g.la, v: 0, amp: 0, run: 0, air: 0, sit: 0, loaf: 0, pawK: 0, crouch: 0, wig: 0, stretch: 0, t: st ? 10 : 0, go: 0, hop: null, said: st ? 2 : 0, talkT: 3, ans: 0, hy: 0, act: "sit", actT: 2, to: null }); TOM.crumbs.length = 0;
  }
  function wakeTom() {                                             // the lid is off. Up he comes
    const T = TOM, g = T.grave, dx = P.x - g.x, dz = P.z - g.z, d = Math.hypot(dx, dz) || 1; Object.assign(T, { st: 1, t: 0, x: g.lx, y: CF - 0.7, z: g.lz, a: g.la, sit: 0, air: 1, vy: 1, talkT: 6 }); Snd.fx("jump"); for (let i = 0; i < 5; i++) puff(g.lx + rnd(-0.3, 0.3), CF + 0.7, g.lz + rnd(-0.3, 0.3), 3); tomSay("FOUND ME! IS IT MY TURN TO COUNT?", 4.6, 1.05); store();
    if (LV === CAT && d < 6) { G.shake = Math.max(G.shake || 0, 0.3); P.idle = 0; if (d < 3 && !P.air && !P.dead) { P.vx = (dx / d) * 2.2; P.vz = (dz / d) * 2.2; P.vy = 2.6; P.air = true; P.dj = false; P.leap = false; P.press = false; P.fell = P.y; } }
  }
  function tomWalk(T, x, z, v, dt) {                               // one step of his own legs, over whatever a cat can jump
    const dx = x - T.x, dz = z - T.z, d = Math.hypot(dx, dz), k = Math.min(v * dt, d); if (d > 0.02) T.a += clamp(wrapPi(Math.atan2(dx, dz) - T.a), -dt * 9, dt * 9); if (d > 1e-4) { T.x += (dx / d) * k; T.z += (dz / d) * k; }
    const g = groundAt(T.x, T.z, T.y, 1.25); if (g > -90) T.y += (g - T.y) * Math.min(1, dt * (Math.abs(g - T.y) > 0.35 ? 9 : 16)); T.v = v; return d - k;
  }
  function tomSeek(T, dt) {                                        // he has lost sight of the other cat: by the map, not by the paw prints
    let g = [P.x, P.z]; T.wayT = (T.wayT || 0) - dt; if (T.wayT < 0) { T.wayT = 0.2; T.way = Math.hypot(g[0] - T.x, g[1] - T.z) < 9 && seeThrough(T.x, T.y + 0.25, T.z, g[0], T.y + 0.25, g[1]) && seeThrough(T.x, T.y + 0.6, T.z, g[0], T.y + 0.6, g[1]) ? null : tunnelWay(T.x, T.z, g[0], g[1]); } if (T.way) g = T.way;
    tomWalk(T, g[0], g[1], 5.4, dt);          // from square to square there are no walls, only tombs, and those he goes over
  }
  // On the way: the first three in this order, the others now and then
  const TOMTALK = ["SHE COUNTED TO A HUNDRED. I FELL ASLEEP AT NINE.", "I LIKE TO PLAY. HIDING IS GOOD. RIDDLES ARE BETTER.", "SOMEBODY ASKS RIDDLES DOWN HERE. I HEARD HIM THROUGH THE LID. TAKE ME TO HIM?", "WHAT HAS FOUR LEGS AND FOLLOWS YOU? NO, GUESS.", "IS IT FAR TO THE ONE WHO ASKS?", "YOU GO FIRST. I AM RIGHT BEHIND YOU."];
  const TOMHERE = ["GO ON. I AM WINNING.", "HE ASKED ME A HARD ONE. I SAID FISH.", "BRING BACK SOMETHING THAT ROLLS."];      // at home, when he is spoken to
  const GUESS = [["IS IT A FISH?", "NO."], ["A FISH. IT IS A FISH.", "IT IS NEVER A FISH."], ["TWO FISH?", "I HAD PEACE HERE ONCE. A THOUSAND YEARS OF IT."], ["I KNOW! I KNOW! ... I FORGOT.", "CLOSER THAN THE FISH."]];
  function stepTom(dt) {
    const T = TOM; if (T.st === 0) return; const dx = P.x - T.x, dz = P.z - T.z, d = Math.hypot(dx, dz), dy = Math.abs(P.y - T.y), toP = Math.atan2(dx, dz), below = !P.dead; if (T.st === 3 && d > 60) return; T.t += dt; T.talkT -= dt; think(T.b, dt); T.crouchTo = T.wigTo = T.stretchTo = T.loafTo = 0; let moving = false, sit = 0;
    if (T.hop) {                                                   // in the air: over the rim, or onto something only he can see
      const h = T.hop; h.t = Math.min(1, h.t + dt / h.s); T.x = mixn(h.x, h.to[0], h.t); T.z = mixn(h.z, h.to[1], h.t); T.y = mixn(h.y, CF, h.t) + Math.sin(h.t * Math.PI) * h.up; T.a += clamp(wrapPi(Math.atan2(h.to[0] - h.x, h.to[1] - h.z) - T.a), -dt * 12, dt * 12); T.vy = 1 - h.t * 2; if (h.t >= 1) { T.hop = null; T.y = CF; T.t = 10; Snd.fx("land", 0.6 * clamp(1.2 - d / 14, 0, 1)); puff(T.x, T.y, T.z, 4); }
    } else if (T.st === 1 && T.t < 9.9) {                          // out of the dark in a third of a second, and then very pleased with himself
      const u = clamp(T.t / 0.3, 0, 1); T.y = CF + 0.1 + (T.t < 0.3 ? mixn(-0.8, 0.42, 1 - (1 - u) ** 2) : 0.42 * (1 - smooth(0.3, 0.55, T.t))); T.vy = T.t < 0.3 ? 1 : -1; T.air = T.t < 0.5 ? 1 : T.air; T.hy = clamp(-wrapPi(toP - T.a), -1.1, 1.1) * smooth(0.4, 0.9, T.t); sit = T.t > 0.6 ? 1 : 0;
      if (T.t > 3) { const g = T.grave, s = Math.sin(g.la), c = Math.cos(g.la), to = [1.05, -1.05].map((k) => [g.lx + c * k, g.lz - s * k]).filter((p) => !solidHere(p[0], p[1], CF, 0.24)).sort((a, b) => Math.hypot(a[0] - P.x, a[1] - P.z) - Math.hypot(b[0] - P.x, b[1] - P.z))[0] || [P.x, P.z]; T.hop = { x: T.x, y: T.y, z: T.z, to, t: 0, s: 0.62, up: 0.95 }; Snd.fx("jump"); }
    } else if (T.st === 1) {
      const ok = below && P.y > CF - 0.6, K = T.crumbs, l = K[K.length - 1], far = l ? Math.hypot(P.x - l[0], P.z - l[1]) : 9; if (ok && !P.air && far > 0.28) { if (far > 2.2 || K.length > 260) K.length = 0; K.push([P.x, P.z]); }
      const c0 = K[0], trail = c0 && Math.hypot(c0[0] - T.x, c0[1] - T.z) < 2.4, left = K.length * 0.3;
      if (ok && (d > 1.35 || dy > 1.2)) { if (trail) { moving = true; if (tomWalk(T, c0[0], c0[1], clamp((Math.max(d, left * 0.8) - 0.7) * 2.1, 1.1, 6.6), dt) < 0.12) K.shift(); } else if (d > 1.7) { moving = true; K.length = 0; tomSeek(T, dt); } } else if (d < 1.2) K.length = 0;
      T.still = moving ? 0 : T.still + dt; sit = T.still > 1.4 ? 1 : 0; T.hy += ((d < 8 ? clamp(-wrapPi(toP - T.a), -1, 1) * (moving ? 0.3 : 1) : 0) - T.hy) * Math.min(1, dt * 5);
      if (below && T.talkT < 0 && d < 9 && !G.msg && !cinder.line) { const n = T.said++; tomSay(TOMTALK[n < 3 ? n : 3 + (n % 3)], n === 2 ? 6.5 : 5); T.talkT = n < 2 ? 8 : 38 + Math.random() * 25; }
      if (below && P.y < CF - 1.6 && !T.wet) { T.wet = 1; tomSay("WATER. NO. I WILL SIT HERE UNTIL YOU ARE SENSIBLE.", 5); } if (T.ans > 0 && (T.ans -= dt) <= 0) tomSay(T.said > 2 ? "ARE WE GOING TO THE RIDDLES?" : "STILL HERE.", 2.5);
      if (below && d < 9 && Math.hypot(P.x - COURT.x, P.z - COURT.z) < 14.6 && Math.hypot(T.x - COURT.x, T.z - COURT.z) < 17) { T.st = 2; T.t = 0; T.go = 0; K.length = 0; T.to = ringAt(Math.atan2(T.x - COURT.x, T.z - COURT.z), 9.6); store(); }       // from here on he is at home, whatever happens
    } else if (T.st === 2) {                                       // he has found somebody to play with
      const quiet = !G.msg && RID.talk <= 0, R0 = Math.atan2(RID.x - T.x, RID.z - T.z); T.hy *= 1 - Math.min(1, dt * 5);
      if (T.go === 0) { moving = true; if (tomWalk(T, T.to[0], T.to[1], 2.4, dt) < 0.08) { T.go = 1; T.t = 0; } } else { sit = 1; T.a += clamp(wrapPi((T.go > 3 ? toP : R0) - T.a), -dt * 4, dt * 4); }
      if (d > 20 || P.dead) { T.st = 3; tomAct(T, "sit", 4); }
      else if (T.go === 1 && quiet && T.t > 0.8 && (RID.met || T.t > 12)) { T.go = 2; T.t = 0; tomSay("ARE YOU THE ONE WHO ASKS? ASK ME. ASK ME!", 4.5, 1.05); }
      else if (T.go === 2 && quiet && T.t > 1) { T.go = 3; T.t = 0; ridSay("A VOLUNTEER. WELL. WHAT IS BLACK, AND SLEEPS IN OTHER PEOPLE'S GRAVES?", 7); }
      else if (T.go === 3 && quiet && T.t > 1) { T.go = 4; T.t = 0; tomSay("... IS IT A FISH? YOU GO ON. I WILL STAY AND PLAY.", 6); }
      else if (T.go === 4 && T.t > 5) { T.st = 3; T.talkT = 25; tomAct(T, "stretch", 2.2); store(); }
    } else { const q = tomHome(T, dt, d, toP); moving = q[0]; sit = q[1]; }
    const v = moving ? T.v : 0, e = (k, to, r) => { T[k] += (to - T[k]) * (1 - Math.exp(-dt * r)); }; e("amp", clamp(v / 1.1, 0, 1), 7); e("run", clamp((v - 1.35) / 2.5, 0, 1), 4.5); e("air", T.hop ? 1 : 0, 12); e("sit", sit, T.hop || moving ? 9 : 4); e("loaf", T.loafTo, 2.5); e("pawK", T.paw, 5); e("crouch", T.crouchTo, 7); e("wig", T.wigTo, 9); e("stretch", T.stretchTo, 4);
    const D = DESIGNS[0], st = D.leg * (0.8 + T.run * 0.9) / (0.64 - T.run * 0.22), o = Math.floor(T.ph / Math.PI); T.ph += (v / st) * Math.PI * 2 * dt * (1 - T.run * 0.34); if (Math.floor(T.ph / Math.PI) !== o && d < 9) Snd.fx("step", 0.45 * clamp(1 - d / 9, 0, 1), pan(T));
  }
  // ---- At home. He strolls round the Riddler, washes, stretches, lies like a loaf, stares at the skull, and hunts the sparks that fall off it
  function tomAct(T, act, t) {
    T.act = act; T.actT = t; T.paw = 0; T.to = null; if (act !== "walk" && act !== "hunt") return; const a = Math.atan2(T.x - COURT.x, T.z - COURT.z), r = Math.hypot(T.x - COURT.x, T.z - COURT.z);
    for (let n = 0; n < 24; n++) { const s = Math.random() < 0.5 ? -1 : 1, p = ringAt(a + s * (act === "hunt" ? rnd(0.18, 0.34) : rnd(0.35, 1)), act === "hunt" ? clamp(r + rnd(-1, 1), 9, 13) : rnd(9.2, 13)); if (solidHere(p[0], p[1], CF, 0.3) || Math.hypot(p[0] - P.x, p[1] - P.z) < 0.7 || !seeThrough(T.x, CF + 0.3, T.z, p[0], CF + 0.3, p[1])) continue; T.to = p; return; } T.act = "sit";
  }
  function tomHome(T, dt, d, toP) {
    const toR = Math.atan2(RID.x - T.x, RID.z - T.z), turn = (a) => { T.a += clamp(wrapPi(a - T.a), -dt * 4, dt * 4); }, near = d < 13 && !P.dead, quiet = !G.msg && RID.talk <= 0 && !(RID.ask > 0); let moving = false, sit = 0; T.actT -= dt; T.away = d > 24 ? T.away + dt : T.away;
    if (T.act === "walk") { moving = true; if (tomWalk(T, T.to[0], T.to[1], 0.95, dt) < 0.1) T.actT = -1; }
    else if (T.act === "hunt") {                                   // down, wriggle, and go
      if (T.actT > 0.5) { T.crouchTo = 1; T.wigTo = T.actT < 1.5 ? 1 : 0; turn(Math.atan2(T.to[0] - T.x, T.to[1] - T.z)); if (Math.random() < dt * 9) parts.push({ x: T.to[0] + rnd(-0.2, 0.2), y: CF + rnd(0.05, 0.5), z: T.to[1] + rnd(-0.2, 0.2), vx: rnd(-0.2, 0.2), vy: rnd(-0.1, 0.4), vz: rnd(-0.2, 0.2), life: rnd(0.5, 1.1), c: pk("#ffb04a"), g: 0 }); }
      else { T.hop = { x: T.x, y: T.y, z: T.z, to: T.to, t: 0, s: 0.5, up: 0.55 }; tomAct(T, "sit", 1.6); }
    } else if (T.act === "stretch") T.stretchTo = T.actT > 0.5 ? 1 : 0;
    else if (T.act === "loaf") { sit = 1; T.loafTo = 1; }
    else if (T.act === "groom") { sit = 1; T.paw = T.actT > 0.6 ? 1 : 0; }
    else { sit = 1; turn(T.act === "greet" ? toP : toR); }
    T.hy += ((sit && T.act !== "groom" ? clamp(-wrapPi((d < 4 ? toP : toR) - T.a), -1, 1) : 0) - T.hy) * Math.min(1, dt * 4);
    if (T.actT < 0 && !T.hop) { const w = Math.random(), was = T.act; if (was !== "walk" && w < 0.5) tomAct(T, "walk", 20); else if (w < 0.6) tomAct(T, "hunt", 2.4); else if (w < 0.7) tomAct(T, "stretch", 2.4); else if (w < 0.82) tomAct(T, "groom", rnd(3, 6)); else if (w < 0.92) tomAct(T, "loaf", rnd(7, 14)); else tomAct(T, "sit", rnd(3, 7)); }
    // what he has to say
    if (T.ans > 0 && (T.ans -= dt) <= 0) { tomAct(T, "greet", 3.5); tomSay(TOMHERE[T.ri++ % TOMHERE.length], 4); RID.asked = false; }
    else if (near && quiet && T.retort) { const s = T.retort; T.retort = 0; if (RID.state !== "sleep") ridSay(s, 4); }
    else if (near && quiet && RID.asked) { RID.asked = false; if (T.asks < GUESS.length || Math.random() < 0.35) { const q = GUESS[T.asks++ % GUESS.length]; tomSay(q[0], 3.4, 1); T.retort = q[1]; } }        // the Riddler has asked, and nobody else was going to answer
    else if (d < 6 && quiet && T.away > 20 && T.talkT < 0) { T.away = 0; T.talkT = 60; tomAct(T, "greet", 3.5); tomSay("YOU CAME BACK. HE IS STILL ASKING.", 4); }
    return [moving, sit];
  }
  function drawTom() {
    const T = TOM; if (T.st === 0 || LV !== CAT) return; const dep = visible([T.x, T.y + 0.35, T.z], 0.9); if (dep < 0 || dep > 24 || Math.hypot(T.x - cam.x, T.y + 0.3 - cam.y, T.z - cam.z) < 1.05) return; const q = FURQ; FURQ = q * clamp(5 / dep, 0.12, 0.8); lightFor([T.x, T.y, T.z]); LT.rim = 1.15; LT.amb = 0.11;
    drawCat(DESIGNS[0], { sit: smooth(0, 1, T.sit), loaf: T.loaf, t: time, phase: T.ph, wind: 0, amp: T.amp, run: T.run, air: T.air, vy: T.air > 0.3 ? T.vy : 0, crouch: T.crouch, wig: T.wig, stretch: T.stretch, hy: T.hy * (1 - T.pawK), hp: T.pawK * -0.3, blink: Math.max(T.b.blink, T.pawK * 0.7, T.loaf * 0.6), ear: T.b.ear, paw: T.pawK }, [T.x, T.y, T.z], T.a); FURQ = q;
  }

  // =====================================================================
  //  THE GRAVES. F, close to one, opens it. Stone grinds, the lid slides, tips and leans against the side. Mostly there is nothing in
  //  there. Now and then somebody has been waiting: a spirit is out before the dust has settled, and rises, face to the ceiling
  //  from first to last, and through it. It wants nothing from him. The whispers stay a while longer than it does.
  //  Which graves are empty, and which stand open from the start is decided by the night's seed. Tom's is shut like the rest
  // =====================================================================
  //  ---- To adjust:
  const SPIRIT_MAX = 2;                                            // no more than this many spirits ...
  const SPIRIT_WINDOW = 60;                                        // ... within this many seconds of play. A grave opened after that is simply empty
  const SPIRIT_CHANCE = 0.4;                                       // the share of closed graves that have somebody in them (0..1)
  //  (how brightly the graves stand out in the dark: GRAVE_LIGHT, in the shader)
  const spirits = [], risen = [];                                  // risen: when the last ones came, on the night's own clock (it stops while the game is paused)
  function mayRise() { while (risen.length && G.clock - risen[0] >= SPIRIT_WINDOW) risen.shift(); if (risen.length >= SPIRIT_MAX) return false; risen.push(G.clock); return true; }
  const GRAVETIP = { x: 0, z: 0, y: 999, r: 0, t: "", done: false, id: "tip:graves" }; hints.push(GRAVETIP);      // kept with the hints, so the save remembers that he has read it
  function layGraves(seed, opened) {
    const r = rng(seed ^ 0x51ed27); r(); spirits.length = risen.length = 0; G.grave = null; G.tip = null; G.wasIn = false; for (const g of GRAVES) { const a = r(), b = r(); Object.assign(g, { k: 0, open: false, by: false, side: g.id === "grave:15-19" || b < 0.5 ? 1 : -1, spirit: a < SPIRIT_CHANCE, wait: -1 }); }
    TOM.grave.spirit = false; const back = []; while (back.length < 4) { const g = BEDS[Math.floor(r() * BEDS.length)]; if (g !== TOM.grave && !back.includes(g)) back.push(g); } if (TOM.st) back.push(TOM.grave); for (const g of back) { g.open = true; g.k = 1; g.spirit = false; }
    if (Array.isArray(opened)) for (const g of GRAVES) if (opened.includes(g.id) && (g !== TOM.grave || TOM.st)) { g.open = g.by = true; g.k = 1; g.spirit = false; } for (const g of GRAVES) setLid(g);
  }
  function graveNear() {                                           // the closed grave his nose is nearest to, if he stands beside one
    if (LV !== CAT || P.dead || P.air || P.y > CF + 0.5) return null; const x = P.x + Math.sin(P.a) * 0.3, z = P.z + Math.cos(P.a) * 0.3; let b = null, bd = 0.62; for (const g of GRAVES) if (!g.open) { const U = g.long ? 1.13 : 0.53, V = g.long ? 0.53 : 1.13, d = Math.hypot(Math.max(0, Math.abs(x - g.x) - U), Math.max(0, Math.abs(z - g.z) - V)); if (d < bd) { bd = d; b = g; } } return b;
  }
  function openGrave(g) {
    g.open = g.by = true; g.gn = -1; const v = g.long ? P.z - g.z : P.x - g.x; if (!g.slide) g.side = v > 0 ? -1 : 1;                 // away from him
    Snd.fx("rumble", 0.5); P.noise = Math.max(P.noise, 6); P.idle = 0; G.grave = null; store();
  }
  function stepGraves(dt) {
    G.grave = graveNear(); if (G.tip && (G.tip.d -= dt) <= 0) G.tip = null;
    if (!GRAVETIP.done && P.y < CF + 2 && !P.dead) { if (hers(Math.floor(P.x / KS), Math.floor(P.z / KS))) G.wasIn = true; else if (G.wasIn) { GRAVETIP.done = true; G.tip = { t: touchUI ? "THE SNIFF BUTTON OPENS A GRAVE HE STANDS CLOSE TO." : "PRESS F CLOSE TO A GRAVE TO OPEN IT.", d: 8 }; store(); } }      // once a night, on his way out of Cinder's room
    for (const g of GRAVES) {
      if (g.open && g.k < 1) {
        const o = g.k; g.k = Math.min(1, g.k + dt / (g.k < 0.55 ? 2.4 : 0.9)); const n = Math.floor(g.k * 11), e = [g.x + (g.long ? rnd(-1, 1) : g.side * 0.45), g.z + (g.long ? g.side * 0.45 : rnd(-1, 1))]; if (n !== g.gn && (g.slide || g.k < 0.6)) { g.gn = n; Snd.fx("grind", 0.75, pan(g)); puff(e[0], CF + 0.7, e[1], 2); }
        if (!g.slide && o < 1 && g.k >= 1) { Snd.fx("clank", 0.5, pan(g)); Snd.fx("land", 1.3); G.shake = Math.max(G.shake || 0, 0.18); for (let i = 0; i < 4; i++) puff(g.x + (g.long ? rnd(-1, 1) : g.side * 1.1), CF, g.z + (g.long ? g.side * 1.1 : rnd(-1, 1)), 3); }
        setLid(g); if (g.k >= 1 && (g.spirit || (g === TOM.grave && !TOM.st))) g.wait = 0.5 + Math.random() * 1.1;                     // long enough to think: empty
      }
      if (g.wait > 0 && (g.wait -= dt) <= 0) { if (g === TOM.grave) { wakeTom(); continue; } g.spirit = false; if (!mayRise()) continue; const q = g.slide ? -g.side * 0.2 : 0; spirits.push({ x: g.x + (g.long ? 0 : q), z: g.z + (g.long ? q : 0), a: Math.atan2(P.x - g.x, P.z - g.z), t: 0, y: -1.7, sd: Math.random() * 9, next: 1.5, n: 0 }); scare(g); }
    }
    for (let i = spirits.length - 1; i >= 0; i--) {
      const s = spirits[i], t = (s.t += dt); s.y = t < 0.32 ? mixn(-1.7, 0.3, 1 - (1 - t / 0.32) ** 3) : 0.3 + 3.6 * smooth(0, 1, (t - 0.32) / 14) ; s.a += dt * 0.16; s.next -= dt;
      if (s.next < 0 && t < 20) { const d = Math.hypot(P.x - s.x, P.z - s.z); Snd.dead(false, clamp(1.05 - t / 22, 0.12, 1) * clamp(1.3 - d / 26, 0, 1), Math.sin(t * 1.7 + s.sd) * 0.95); s.n++; s.next = 1.1 + s.n * 0.32 + Math.random() * 0.6; }
      if (t < 12 && Math.random() < dt * 26) parts.push({ x: s.x + rnd(-0.25, 0.25), y: CF + s.y + rnd(0, 0.9), z: s.z + rnd(-0.25, 0.25), vx: rnd(-0.12, 0.12), vy: rnd(-0.35, 0.15), vz: rnd(-0.12, 0.12), life: rnd(0.5, 1.5), c: pk(Math.random() < 0.4 ? "#9adcec" : "#3a86ae"), g: 0 }); if (t > 21) spirits.splice(i, 1);
    }
  }
  function scare(g) {                                              // it costs him nothing but his dignity
    const dx = P.x - g.x, dz = P.z - g.z, d = Math.hypot(dx, dz) || 1; Snd.dead(true, clamp(1.15 - d / 18, 0, 1), pan(g)); if (LV !== CAT || d > 6 || P.dead) return; G.shake = Math.max(G.shake || 0, 0.55); P.idle = 0; if (d < 3 && !P.air) { P.vx = (dx / d) * 3.4; P.vz = (dz / d) * 3.4; P.vy = 3; P.air = true; P.dj = false; P.leap = false; P.press = false; P.stun = 0.3; P.fell = P.y; Snd.fx("hurt"); }
  }
  function drawLids() {                                            // drawn with the walls, lit with the walls
    polyMask = -1; for (const g of GRAVES) { polyLive = g.open && g.k < 1 ? 2 : 0;
      if ((g.x - cam.x) ** 2 + (g.z - cam.z) ** 2 > 620 || cam.y > CF + 6 || visible([g.x, CF + 0.6, g.z], 1.5) < 0) continue; const s = g.side, a = g.slide ? 0 : smooth(0, 1, (g.k - 0.55) / 0.45) ** 2, w = g.slide ? 0.42 * smooth(0, 1, g.k) : mixn(0.5 * smooth(0, 1, g.k / 0.55), 0.875, a), cy = mixn(0.79, 0.41, a), f = a * 0.765, c = Math.cos(f), n = Math.sin(f);
      const W3 = (u, v, y) => (g.long ? [g.x + u, CF + y, g.z + v] : [g.x + v, CF + y, g.z + u]), pt = (u, p, q) => W3(u, s * (w + p * c + q * n), Math.max(0.004, cy - p * n + q * c)), dir = (u, p, q) => { const v = s * (p * c + q * n), y = -p * n + q * c; return g.long ? [u, y, v] : [v, y, u]; };
      const F = (P4, N0, al) => { const p = P4.map((q) => pt(...q)), N = dir(...N0); if (N[0] * (cam.x - p[0][0]) + N[1] * (cam.y - p[0][1]) + N[2] * (cam.z - p[0][2]) <= 0) return; const A = dir(...al); poly(p, face(N, g.open ? 19 : 37, [p[0][0], p[0][2]], A[0], A[2], CF, 2.26, 0.14, 0.6)); }, U = 1.13, V = 0.53, H1 = 0.07;
      F([[-U, -V, H1], [U, -V, H1], [U, V, H1], [-U, V, H1]], [0, 0, 1], [1, 0, 0]); F([[-U, -V, -H1], [U, -V, -H1], [U, V, -H1], [-U, V, -H1]], [0, 0, -1], [1, 0, 0]); for (const k of [-1, 1]) { F([[-U, k * V, -H1], [U, k * V, -H1], [U, k * V, H1], [-U, k * V, H1]], [0, k, 0], [1, 0, 0]); F([[k * U, -V, -H1], [k * U, V, -H1], [k * U, V, H1], [k * U, -V, H1]], [k, 0, 0], [0, 1, 0]); }
    }
  }
  // ---- One of the dead: a shroud with nobody much in it, two arms that have given up, long hair, and a skull bent right back. Seen through a dither, and
  // thinner toward the hem. The skull is the Riddler's bone again, in moonlight
  const SHZ = new Float32Array(W * VH), SHB = new Uint32Array(W * VH);
  function drawSpirits() {
    for (const s of spirits) {
      if (s.t > 14) continue; const Y = CF + s.y, dep = visible([s.x, Y + 0.9, s.z], 1.4); if (dep < 0.3 || dep > 24) continue; SHZ.set(zb); SHB.set(buf); const t = time + s.sd, { wd, wp } = xform([s.x, Y, s.z], s.a), sw = (y) => Math.sin(t * 1.5 - y * 2.6) * 0.07 * (1.3 - y), sz = (y) => Math.cos(t * 1.2 - y * 2.1) * 0.06 * (1.3 - y) - 0.05, nd = (y, a, b) => [sw(y), y, sz(y), a, b];
      lightFor([s.x, Y + 0.9, s.z]); LT.keyAmt = 0.42; LT.rim = 1.5; LT.amb = 0.3; LT.lampAmt = 0; RC = RW = GHOST; const b = [c1([nd(-0.25, 0.004, 0.004), nd(0, 0.07, 0.06), nd(0.3, 0.17, 0.13), nd(0.65, 0.2, 0.15), nd(0.95, 0.15, 0.11), nd(1.18, 0.21, 0.13), nd(1.32, 0.2, 0.11), nd(1.4, 0.07, 0.065)]), c1([nd(1.36, 0.055, 0.055), [0, 1.47, -0.03, 0.045, 0.045], [0, 1.54, -0.05, 0.05, 0.05]])];
      for (const k of [-1, 1]) { const q = Math.sin(t * 1.1 + k) * 0.05, h = [k * (0.36 + q), 0.72 + q, 0.05 + Math.sin(t * 0.9 + k * 2) * 0.07]; b.push(c1([[k * 0.19, 1.3, -0.02, 0.06, 0.06], [k * 0.29, 1.02, -0.05, 0.05, 0.055], [k * 0.33, 0.9, -0.01, 0.075, 0.07], [k * 0.34, 0.84, 0, 0.03, 0.03]]), c1([[k * 0.32, 0.98, -0.03, 0.026, 0.026], [...h, 0.022, 0.018]])); for (let j = 0; j < 4; j++) b.push(c1([[h[0] + (j - 1.5) * 0.016, h[1], h[2], 0.009, 0.009], [h[0] + (j - 1.5) * 0.03, h[1] - 0.1, h[2] + 0.03, 0.007, 0.007], [h[0] + (j - 1.5) * 0.034, h[1] - 0.2, h[2] + 0.01, 0.002, 0.002]])); b.push(c1([[k * 0.1, 0.1, sz(0.1), 0.05, 0.012], [k * 0.16 + sw(-0.2), -0.12, sz(-0.2), 0.04, 0.01], [k * 0.14 + sw(-0.5) * 1.4, -0.42, sz(-0.5), 0.004, 0.004]])); }
      for (let j = 0; j < 7; j++) { const x = (j - 3) * 0.035, l = 0.5 + hash(j, 4) * 0.35, w = Math.sin(t * 1.8 + j) * 0.06; b.push(c1([[x, 1.6, -0.19, 0.02, 0.014], [x * 1.4, 1.46, -0.25, 0.022, 0.014], [x * 1.8 + w * 0.5, 1.46 - l * 0.5, -0.23 + w * 0.4, 0.017, 0.01], [x * 2.1 + w, 1.46 - l, -0.17 + w, 0.003, 0.003]])); }
      loft(b, wp, wd, true, (c) => (c.nodes.length > 6 ? 8 : c.nodes[0][3] > 0.03 ? 6 : 4), 1.05);
      // the face: up, always. It only sways a little, the way a head does on a neck that is no longer needed
      const th = 1.42 + Math.sin(t * 0.8) * 0.07, ct = Math.cos(th), st = Math.sin(th), jw = 0.3 + 0.22 * Math.abs(Math.sin(t * 1.3)), cj = Math.cos(jw), sj = Math.sin(jw), k = 0.185, pw = SK.w; let near = false;
      const at = (x, y, z) => wp([x * k, 1.62 + (y * ct + z * st) * k, -0.02 + (z * ct - y * st) * k]); for (let i = 0; i < SK.n; i++) { const x = SK.p[i * 3] / 127; let y = SK.p[i * 3 + 1] / 127, z = SK.p[i * 3 + 2] / 127; if (i >= SKULL.jaw) { const a = y - SK.hy, c = z - SK.hz; y = SK.hy + a * cj - c * sj; z = SK.hz + a * sj + c * cj; } const q = at(x, y, z); pw[i * 3] = q[0]; pw[i * 3 + 1] = q[1]; pw[i * 3 + 2] = q[2]; SK.s[i] = scr(q); if (SK.s[i][2] > 6) near = true; }
      const K = norm([-cam.r[0] * 0.5 - cam.f[0] * 0.5, 0.75, -cam.r[2] * 0.5 - cam.f[2] * 0.5]); if (!near) for (const q of SK.tris) { const a = q[0][0] * 3, e = q[1][0] * 3, c = q[2][0] * 3, A = [pw[a], pw[a + 1], pw[a + 2]]; let N = norm(cross([pw[e] - A[0], pw[e + 1] - A[1], pw[e + 2] - A[2]], [pw[c] - A[0], pw[c + 1] - A[1], pw[c + 2] - A[2]])); if (dot(N, [A[0] - cam.x, A[1] - cam.y, A[2] - cam.z]) > 0) N = [-N[0], -N[1], -N[2]]; const lv = Math.round((0.42 + Math.max(0, dot(N, K)) * 0.75) * 8) / 8; triTex(SK.s[q[0][0]], SK.s[q[1][0]], SK.s[q[2][0]], q, lv * 0.5, lv * 0.95, lv * 1.35); }
      s.eyes = [-1, 1].map((e) => scr(at(e * 0.235, 0.08, 0.78))); const f1 = cam.f[1], u1 = cam.u[1], top = clamp((14 - s.t) / 2.5, 0, 1), y0 = Y - cam.y; for (let y = 0; y < VH; y++) { const e1 = f1 + (u1 * (CY - y - 0.5)) / cam.foc; for (let x = 0; x < W; x++) { const i = y * W + x, z = zb[i]; if (z === SHZ[i] && buf[i] === SHB[i]) continue; const h = e1 / z - y0, a = clamp(0.32 + h * 0.5 + 0.09 * Math.sin(y * 0.31 - t * 4), 0.1, 0.9) * top; if (BAYER[((y + ((time * 8) | 0)) & 3) * 4 + (x & 3)] > a) { buf[i] = SHB[i]; zb[i] = SHZ[i]; } } }
    }
  }
  // Their light on the stones
  function spiritLamps(out) { for (const s of spirits) if (s.t < 14 && s.t > 0.05) out.push({ x: s.x, y: CF + s.y + 1, z: s.z, c: [0.2, 0.62, 0.86], f: 0.85 * Math.min(1, (14 - s.t) / 3) * (0.9 + 0.1 * Math.sin(time * 7 + s.sd)), soul: true, dim: true, green: true, k: 120 }); }
  function spiritGlow() { for (const s of spirits) { if (s.t > 14) continue; const v = view([s.x, CF + s.y + 1.1, s.z]); if (v[2] < 0.6 || v[2] > 24) continue; const k = clamp((14 - s.t) / 2.5, 0, 1), q = scr([s.x, CF + s.y + 1.1, s.z]); glow(q[0], q[1], clamp(230 / v[2], 8, 120), [26, 84, 112], 0.6 * k, q[2] * 0.9); if (s.eyes) for (const e of s.eyes) if (e[2] > 0.05) glow(e[0], e[1], clamp(14 / v[2], 1.6, 10), [120, 220, 255], 0.75 * k, e[2] * 1.1); } }


  // ---------- Frame ----------
  const heads = { c: ["..#...#..", "..##.##..", ".#######.", ".#o###o#.", ".#######.", "..#####.."], f: ["...###..#", ".######.#", "#o#######", ".######.#", "...###..#"] };
  function icon(g, x, y, c, o) { g.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== ".") rect(x + i, y + j, 1, 1, r[i] === "o" ? o : c); }); }
  // only 16 different darkenings exist for one strength (one per dither cell): worked out once per call, then looked up
  const FADEM = new Float64Array(16);
  function fadeBy(k) { if (k <= 0.02) return; for (let b = 0; b < 16; b++) FADEM[b] = 1 - Math.min(1, Math.floor(k * 12 + BAYER[b]) / 12); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, m = FADEM[(y & 3) * 4 + (x & 3)], p = buf[i]; buf[i] = pack((p & 255) * m, ((p >>> 8) & 255) * m, ((p >>> 16) & 255) * m); } }
  function bar(l, r) { rect(0, BARY, W, 16, UI.bar); rect(0, BARY, W, 1, UI.line); text(l, 6, BARY + 5, 1, UI.moon); text(r, W - 6, BARY + 5, 1, UI.bone, "right"); }
  function centred(str, y, col) { const words = str.split(" "); let l = "", o = []; for (const w of words) { if ((l + " " + w).length > 50) { o.push(l); l = w; } else l = l ? l + " " + w : w; } o.push(l); o.forEach((q, i) => text(q, CX, y + i * 10, 1, col, "center")); }
  // ---- Mr. Whiskers, kept. His finished pixels, colour and depth, are used again in the next picture, moved along with him on the screen. Only while he
  // is seen from the same side, at the same size, and only if the pose is less than HIM_KEEP seconds old: at sixty pictures a second he is worked
  // out thirty times, and on a machine that is slower than fifty, every time
  const HIM_KEEP = 0.0205;                                         // to adjust: 0 draws him afresh in every picture
  const HIM = { at: -9, t: 0, n: 0, fresh: true, I: new Int32Array(W * VH), C: new Uint32Array(W * VH), Z: new Float32Array(W * VH), s: [0, 0, 0], a: 0, p: 0, eyes: [], cat: -1, last: 0 };
  function drawHim(keep) {
    HIM.fresh = false; if (!(P.dead <= 0.5 && C.d > 0.62)) return;
    const M = HIM, root = scr([P.x, P.y + 0.3, P.z]), side = Math.atan2(cam.f[0], cam.f[2]) - P.a;
    if (keep && M.at === pictureN - 1 && M.cat === G.cat && time - M.t < HIM_KEEP && time >= M.t && Math.abs(root[2] / M.s[2] - 1) < 0.015 && Math.abs(wrapPi(side - M.a)) < 0.05 && Math.abs(cam.f[1] - M.p) < 0.04) {
      const ox = Math.round(root[0] - M.s[0]), oy = Math.round(root[1] - M.s[1]), k = root[2] / M.s[2], I = M.I, C5 = M.C, Z5 = M.Z; M.at = pictureN; M.last = time;
      for (let n = 0; n < M.n; n++) { const j = I[n], y = ((j / W) | 0) + oy, x = (j % W) + ox; if (x < 0 || y < 0 || x >= W || y >= VH) continue; const i = y * W + x, z = Z5[n] * k; if (z <= zb[i]) continue; zb[i] = z; buf[i] = C5[n]; }
      for (const e of M.eyes) eyesSeen.push([e[0] + ox, e[1] + oy, e[2], e[3]]); return;
    }
    const D = DESIGNS[G.cat], sh = mixn(BODY.nose - LOOK[G.cat].nose, 0, clamp(P.sit + P.eat, 0, 1)), pos = [P.x + Math.sin(P.a) * sh, P.y, P.z + Math.cos(P.a) * sh]; M.fresh = true;
    lightFor([P.x, P.y, P.z]); LT.rim = 1.05; LT.amb = 0.08 + flash * 0.2; drawCat(D, catState(), pos, P.a); const slow = time - M.last > HIM_KEEP; M.last = time; if (!keep || slow) return;       // too slow a machine: his pixels would not be used again
    let n = 0; const R5 = Math.ceil(1.7 * cam.foc * root[2]), x0 = Math.max(0, Math.floor(root[0] - R5)), x1 = Math.min(W, Math.ceil(root[0] + R5)), y0 = Math.max(0, Math.floor(root[1] - R5)), y1 = Math.min(VH, Math.ceil(root[1] + R5)); for (let y = y0; y < y1; y++) for (let x = x0, i = y * W + x0; x < x1; x++, i++) if (buf[i]) { M.I[n] = i; M.C[n] = buf[i]; M.Z[n++] = zb[i]; }
    M.n = n; M.at = pictureN; M.t = time; M.s = root; M.a = side; M.p = cam.f[1]; M.cat = G.cat; M.eyes = eyesSeen.map((e) => e.slice());
  }
  function renderPlay() {
    pictureN++; buildStreet(P.x, P.z); const re = PIXEL_REUSE && flash <= 0, her = re && LV === CAT && cam.y < -5.5 && Math.hypot(P.x - HOME.x, P.z - HOME.z) < 17, at = [P.x, P.y, P.z]; eyesSeen.length = 0;
    if (re) { buf.fill(0); drawHim(true); if (her) { drawRoom(); drawCinder(); } KEEP = true; carryOver(at); REUSE = true; drawSky(); shadeStreet(at); REUSE = KEEP = false; } else { oldOk = false; HIM.at = -9; drawSky(); shadeStreet(at); drawHim(false); } const deep = REGIONS[LV].deep && cam.y < -5.5, here = (o, r = 40) => (deep ? o.y < -12 : o.y > -12) && Math.abs(o.x - cam.x) < r && Math.abs(o.z - cam.z) < r && (deep || (o.y < -3) === (LV === 0 && cam.y < -2.4)) || Math.hypot(o.x - cam.x, o.z - cam.z) < 9;
    for (const f of fish) if (here(f, 26)) drawFish(f); for (const r of rats) if (here(r, 24)) drawRat(r); if (!deep) for (const g of grates) if (here(g, 24)) drawHand(g); if (!deep) { for (const f of folk) if (here(f, 34)) drawFolk(f); for (const c of crows) if (here(c)) drawCrow(c); for (const k of catchers) if (here(k, 46)) drawCatcher(k); drawSkull(); } for (const c of checks) if (here(c, 26)) drawSoul(c);
    if (!deep) for (const s of strays) if (here(s, 24)) drawFriend(s); if (!deep) for (const g of ghosts) if (here(g, 34)) drawGhost(g);
    drawTom(); if (deep && LV === CAT) drawSpirits();
    if (REGIONS[LV].deep) { if (deep && (LV === CAT || gateView() === CAT)) { drawRiddler(); drawShelfSkulls(); if (LV === CAT && !her) { drawRoom(); drawCinder(); } for (const b of busts) if (Math.abs(b.x - cam.x) < 24 && Math.abs(b.z - cam.z) < 24 && Math.abs(b.y - cam.y) < 6) drawBust(b); } drawFlames(); } else if (doorOpen() && cam.x < 60 && cam.x > 15) drawFlames();
    halos(); if (deep) { riddlerGlow(); if (LV === CAT) { cinderGlow(); spiritGlow(); roomGrade(); } } eyeGlow(1); drawParts(); drawGuides(); drawWind(); vignette(1 + 0.5 * P.seen + P.hidK * 0.45 + (G.zone === "dark" || G.zone === "sewer" || G.zone === "cata" ? 0.35 : 0));
    if (P.tiredK > 0.05) vignette(P.tiredK * (0.5 + 0.35 * Math.sin(time * 9.5))); if (G.dev) drawDev();
    // The screen stays empty unless something has changed
    if (G.livesT > 0) for (let i = 0; i < 9; i++) icon(heads.c, 112 + i * 11, 186, i < G.lives ? UI.grey : pk("#1a1d2a"), i < G.lives ? UI.gold : pk("#1a1d2a"));
    if (G.mealsT > 0) for (let i = 0; i < MEALS; i++) icon(heads.f, CX - 34 + i * 14, 174, i < G.fish ? pk("#8fd6d2") : pk("#27303f"), UI.ink);
    if (P.rope) { const x = CX - 40; rect(x, 184, 81, 5, UI.ink); rect(x + 1, 185, 79, 3, pk("#232a42")); rect(x, 185, 12, 3, UI.blood); rect(x + 69, 185, 12, 3, UI.blood); rect(CX, 184, 1, 5, UI.moon); rect(CX - 1 + clamp(P.lean * (Math.cos(P.a - C.a) < 0 ? -1 : 1), -1, 1) * 38, 183, 3, 7, UI.gold); }
    if (P.seen > 0.04 && G.mode === "play") { const w = Math.round(13 * P.seen), chase = P.seen >= 1, c = chase ? UI.blood : UI.gold, o = Math.round(1 + 4 * P.seen); for (let i = -9; i <= 9; i++) { const h = Math.round(Math.sqrt(Math.max(0, 1 - (i / 9.5) ** 2)) * o); rect(CX + i, 12 - h, 1, 1, c); rect(CX + i, 12 + h, 1, 1, c); } rect(CX - 1, 12 - Math.min(3, o - 1), 2, Math.min(6, o * 2 - 1), c); }          // an eye that opens as they notice him
    if (G.placeT > 0) { const k = Math.min(G.placeT, 4 - G.placeT); if (k > 0.25) text(G.place, CX, 150, 1, UI.gold, "center"); }
    if (G.msg) centred(G.msg.t, 162, G.msg.d > 0.4 || Math.floor(time * 12) & 1 ? UI.bone : UI.grey);
    if (G.tip && LV === CAT && G.mode === "play" && !(G.livesT > 0)) text(G.tip.t, CX, 184, 1, G.tip.d > 0.5 || Math.floor(time * 12) & 1 ? UI.moon : UI.dim, "center");
    if (P.stam < 0.985 || P.tired > 0) { const w = Math.round(40 * P.stam), c = P.tired > 0 ? UI.blood : P.stam < 0.3 ? UI.gold : UI.moon; rect(CX - 21, 195, 42, 3, UI.ink); rect(CX - w / 2, 196, w, 1, c); }
    if (touchUI) { text(G.grave ? "OPEN" : "SNIFF", W - 34, 18, 1, UI.grey); text("MEOW", W - 34, 34, 1, UI.grey); text("II", 8, 8, 1, UI.grey); }
  }
  let touchUI = false;
  function drawDev() {
    const L3 = (a, b, c) => { if (view(a)[2] < 0.15 || view(b)[2] < 0.15) return; const p = scr(a), q = scr(b), n = Math.min(400, Math.ceil(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])))); for (let i = 0; i <= n; i++) { const x = (p[0] + (q[0] - p[0]) * i / n) | 0, y = (p[1] + (q[1] - p[1]) * i / n) | 0; if (x >= 0 && x < W && y >= 0 && y < VH) buf[y * W + x] = c; } };
    for (const s of solidsAt(P.x, P.z)) { if (P.x < s.x0 - 5 || P.x > s.x1 + 5 || P.z < s.z0 - 5 || P.z > s.z1 + 5 || s.y1 < P.y - 4 || s.y1 > P.y + 4) continue; const c = [[s.x0, s.z0], [s.x1, s.z0], [s.x1, s.z1], [s.x0, s.z1]]; c.forEach((a, i) => { const b = c[(i + 1) % 4]; L3([a[0], topAt(s, a[0], a[1]), a[1]], [b[0], topAt(s, b[0], b[1]), b[1]], UI.blood); }); }
    for (const [o, r] of [[0, BODY.r], [BODY.headZ, BODY.headR]]) for (const h of [0.02, BODY.h]) for (let k = 0; k < 10; k++) { const a = k * 0.6283, b = a + 0.6283, x = P.x + Math.sin(P.a) * o, z = P.z + Math.cos(P.a) * o; L3([x + Math.cos(a) * r, P.y + h, z + Math.sin(a) * r], [x + Math.cos(b) * r, P.y + h, z + Math.sin(b) * r], UI.gold); }
    text(`X${P.x.toFixed(1)} Y${P.y.toFixed(1)} Z${P.z.toFixed(1)} MAP ${Math.floor(P.x / CS)},${Math.floor(P.z / CS)} ${G.zone.toUpperCase()} LIGHT ${P.lit.toFixed(2)}`, 5, 5, 1, UI.gold);
  }

  // ---------- Player select ----------
  function stepSelect(dt) {
    brain.forEach((b, i) => {
      const on = i === G.cat; b.t -= dt; b.hop = Math.max(0, b.hop - dt * 2.2);
      if (b.t < 0) { const o = on ? ["groom", "stretch", "look", "sit"] : ["sit", "sit", "groom"]; b.act = o[Math.floor(Math.random() * o.length)]; b.t = b.act === "stretch" ? 2.6 : 2.5 + Math.random() * 2; if (on && b.act === "groom") Snd.fx("purr"); }
      const e = (k, to, r = 5) => { b[k] += (to - b[k]) * Math.min(1, dt * r); };
      const up = b.act === "stretch" || b.act === "look" || (G.mode === "leap" && on); e("sit", up ? 0 : 1); e("paw", b.act === "groom" ? 1 : 0); e("stretch", b.act === "stretch" && b.t < 2.1 && b.t > 0.5 ? 1 : 0, 4); e("yaw", b.act === "look" && G.mode !== "leap" ? Math.sin(time * 1.1) * 0.8 : b.act === "stretch" && G.mode !== "leap" ? 0.9 : 0, 3);
    });
    if (G.mode === "leap" && G.t > 1.2) startLevel(G.saved);
  }
  function renderSelect() {
    sky(160, 70, 50, 150, 190); skyline(); setCam(0, 0.78, 9, Math.PI, 0.004, 690); zb.fill(0); eyesSeen.length = 0; wallTop(G.cat);
    const L = G.mode === "leap" ? G.t : -1;
    DESIGNS.forEach((D, i) => {
      const on = i === G.cat, b = brain[i], base = -(i - 1) * 0.34 + (i === 1 ? 0.2 : 0), go = on && L > 0.3 ? clamp((L - 0.3) / 0.85, 0, 1) : 0;
      const yaw = mixn(base + b.yaw, 0, clamp(L * 4, 0, 1) * (on ? 1 : 0)), hop = Math.sin(b.hop * Math.PI) * 0.16;
      LT.moon = norm([0, 0.55, -0.85]); LT.lamp = norm([-0.55, 0.1, 0.8]); LT.lampAmt = on ? 0.5 : 0.1; LT.rim = 1.1; LT.amb = 0.1;
      b.hy += ((on ? Math.sin(time * 0.6) * 0.3 * (1 - b.paw) : (G.cat - i) * -0.16) - b.hy) * 0.08;
      const x = mixn((i - 1) * 1.38, 0, go), y = 0.02 + hop + Math.sin(go * Math.PI) * 0.42 - go * 0.12;
      drawCat(D, { sit: on && L >= 0 ? b.sit : smooth(0, 1, b.sit), t: time + i * 2.1, phase: 0, wind: gust() * 0.8, loaf: 0, hy: on && L >= 0 ? 0 : b.hy + yaw * 0.85 - b.paw * 0.3, hp: -b.paw * 0.35 + b.stretch * 0.25, blink: Math.max(b.blink, b.paw * 0.75), ear: b.ear, paw: b.paw, stretch: b.stretch, crouch: L >= 0 && L < 0.36 && on ? clamp(L * 5, 0, 1) : 0, air: go > 0 ? 1 : 0, vy: go > 0 ? 1 - go * 1.2 : 0 }, [x, y, go * 7.1], yaw);
    });
    eyeGlow(1); vignette(0.9);
    if (L < 0) {
      text("THE SPOOKY TAILS OF", CX, 5, 1, UI.moon, "center"); text("MR. WHISKERS", CX, 15, 3, UI.bone, "center");
      DESIGNS.forEach((D, i) => text(D.name, 54 + i * 106, 160, 1, i === G.cat ? UI.gold : UI.grey, "center")); text(DESIGNS[G.cat].sub, CX, 172, 1, UI.bone, "center");
    }
    if (L >= 0) bar("", ""); else bar("< > CHOOSE YOUR CAT", G.saved ? "ENTER: CONTINUE   N: NEW NIGHT" : Math.floor(time * 1.6) & 1 ? "ENTER: PROWL" : "");
  }
  const MENU = ["RESUME", "CHOOSE ANOTHER CAT", "BACK TO THE LAST SOUL LAMP", "BEGIN THE NIGHT AGAIN", "SOUND", "CONTROLS"];
  const PAW = ["..##.##..", ".###.###.", "##.....##", "##.###.##", "..#####..", "..#####..", "...###..."];
  function overlay() {
    const T = G.title; if (G.mode === "play" && T) { const k = Math.min(T.t - 0.6, 6.5 - T.t); if (k > 0.3) { text(T.a, CX, 62, 1, UI.moon, "center"); text(T.b, CX, 74, 2, UI.bone, "center"); } }
    if (G.mode === "pause") {
      fadeBy(0.66); text("PAUSED", CX, 8, 3, UI.bone, "center");
      MENU.forEach((m, i) => { const on = i === G.menu; text(m === "SOUND" ? `SOUND ${G.muted ? "OFF" : "ON"}` : m, 92, 35 + i * 12, 1, on ? UI.gold : UI.grey); if (on) icon(PAW, 77 + Math.sin(time * 5) * 2, 34 + i * 12, UI.gold, UI.gold); });
      const M5 = fish.filter((f) => !f.milk); rect(0, 110, W, 1, UI.line); if (G.menu !== 5) M5.forEach((f, i) => { icon(heads.f, 14, 115 + i * 9, f.got ? UI.gold : UI.dim, UI.ink); text(f.got ? `${f.name} - EATEN` : f.where, 28, 114 + i * 9, 1, f.got ? UI.gold : UI.moon); }); if (G.menu === 5)
      ["ARROWS MOVE  -  SHIFT SNEAK  -  Q/E OR DRAG LOOK", "SPACE JUMP, AGAIN IN THE AIR FOR A SECOND JUMP", "HOLD SPACE TO CROUCH, LET GO TO LEAP FAR", "TAP FORWARD TWICE AND HOLD TO SPRINT", "F SNIFF FOR FOOD  -  R MEOW (THEY HEAR YOU TOO)", "F CLOSE TO A GRAVE: OPEN IT"].forEach((l, i) => text(l, CX, 119 + i * 12, 1, UI.moon, "center"));
      if (G.menu !== 5) { text("EAT THEM IN ANY ORDER. F SNIFFS OUT THE NEAREST.", CX, 164, 1, UI.grey, "center"); text("DEV: 1 2 3 CAT  H HITBOX  N NEXT LAMP", CX, 186, 1, UI.dim, "center"); }
    }
    if (G.mode === "over") { fadeBy(Math.min(0.88, G.t)); text("NINE LIVES", CX, 54, 3, UI.blood, "center"); text("ALL SPENT", CX, 80, 2, UI.bone, "center"); if (G.t > 1) centred("BUT WHAT HE HAS EATEN, HE KEEPS.", 106, UI.moon); if (G.t > 1.5 && Math.floor(time * 2) & 1) text("ENTER: WAKE IN THE CAT'S CORNER", CX, 130, 1, UI.gold, "center"); }
  }
  const KEY = "whiskers-save"; try { const q = JSON.parse(localStorage.getItem(KEY) || "{}"); if (q.cat >= 0 && q.cat < 3) G.cat = q.cat | 0; if (q.night && typeof q.night === "object") G.saved = q.night; } catch (e) { /* storage unavailable */ }
  const save = (o) => { try { localStorage.setItem(KEY, JSON.stringify(Object.assign(JSON.parse(localStorage.getItem(KEY) || "{}"), o))); } catch (e) { /* storage unavailable */ } };
  const readNight = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}").night || null; } catch (e) { return null; } };

  // ---------- Input ----------
  const held = {}; let stick = null, drag = null;
  const pickCat = (i) => { i = (i + 3) % 3; if (i === G.cat) return; G.cat = i; brain[i].hop = 1; brain[i].act = "sit"; brain[i].t = 1.6; save({ cat: i }); Snd.fx("move"); Snd.fx("meow", [1, 1.45, 0.8][i]); };
  const setPause = (p) => { if (p && G.mode === "play") { G.mode = "pause"; G.menu = 0; Snd.pause(true); } else if (!p && G.mode === "pause") { G.mode = "play"; Snd.pause(false); } };
  const toSelect = () => { Snd.pause(false); G.saved = readNight(); Object.assign(G, { mode: "select", t: 0, fade: 1, fadeTo: 0, msg: null }); brain.forEach((b) => { b.act = "sit"; b.t = 2; }); };
  function confirm() {
    if (G.mode === "select") { G.mode = "leap"; G.t = 0; Snd.play(); Snd.fx("pick"); Snd.fx("meow", [1, 1.45, 0.8][G.cat]); }
    else if (G.mode === "pause") { if (G.menu === 0) setPause(false); else if (G.menu === 5) G.menu = 5; else if (G.menu === 1) toSelect(); else if (G.menu === 2) { setPause(false); respawn(); } else if (G.menu === 3) { Snd.pause(false); startLevel(null); } else mute(); }
    else if (G.mode === "over" && G.t > 1) { G.mode = "play"; G.lives = 9; G.check = 0; G.fade = 1; respawn(); store(); }
  }
  function mute() { Snd.init(); G.muted = !Snd.mute(); }
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "F3") { e.preventDefault(); if (!e.repeat) DEV.on = !DEV.on; return; }
    const c = e.code; if (/^(Arrow|Space|Enter|Digit[123])/.test(c)) e.preventDefault();
    if (!e.repeat) { Snd.init(); if (G.mode !== "pause") Snd.play(); } held[c] = true; if (e.repeat) return;
    const L = c === "ArrowLeft" || c === "KeyA", R = c === "ArrowRight" || c === "KeyD", U = c === "ArrowUp" || c === "KeyW", D = c === "ArrowDown" || c === "KeyS";
    if (/^Digit[123]$/.test(c) && G.mode !== "leap") pickCat(+c[5] - 1);                     // works on the select screen AND live in the level
    else if (c === "KeyM") mute(); else if (c === "KeyG") glitchNow(); else if (c === "KeyV") { const q = Snd.state; G.msg = { t: "TUNNELS A " + Math.round(q.gains[0] * 105) + "% B " + Math.round(q.gains[1] * 105) + "% (DEV)", d: 2.5 }; }
    else if (G.mode === "select") { if (L) pickCat(G.cat - 1); else if (R) pickCat(G.cat + 1); else if (c === "KeyN") { G.saved = null; confirm(); } else if (c === "Enter" || c === "Space") confirm(); }
    else if (G.mode === "play") { if (U) { if (time - (inp.lastU || -9) < 0.34) inp.sprintL = true; inp.lastU = time; } if (c === "KeyF") sniffKey(); else if (c === "KeyR") meowKey(); else if (c === "Escape" || c === "KeyP") setPause(true); else if (c === "KeyH") G.dev = !G.dev; else if (c === "KeyN") { G.check = (G.check + 1) % checks.length; checks[G.check].lit = true; G.livesT = 0; respawn(); } }
    else if (G.mode === "pause") { if (U || D) { G.menu = (G.menu + (D ? 1 : 5)) % 6; } else if (c === "Enter" || c === "Space") confirm(); else if (c === "Escape" || c === "KeyP") setPause(false); }
    else if (c === "Enter" || c === "Space") confirm();
  });
  addEventListener("keyup", (e) => { held[e.code] = false; if (e.code === "ArrowUp" || e.code === "KeyW") inp.sprintL = false; });
  addEventListener("blur", () => { for (const k in held) held[k] = false; stick = drag = null; setPause(true); });
  const ptr = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
  canvas.addEventListener("pointerdown", (e) => {
    Snd.init(); if (G.mode !== "pause") Snd.play(); const [x, y] = ptr(e); e.preventDefault(); canvas.focus({ preventScroll: true });
    if (G.mode === "select") { const i = clamp(Math.floor(x / (W / 3)), 0, 2); if (i === G.cat || y > BARY) confirm(); else pickCat(i); return; }
    if (G.mode === "pause") { const i = Math.floor((y - 33) / 12); if (i >= 0 && i < 6) { G.menu = i; confirm(); } return; }
    if (G.mode !== "play") { confirm(); return; }
    touchUI = e.pointerType !== "mouse"; if (touchUI && x < 26 && y < 24) { setPause(true); return; } if (touchUI && x > W - 42 && y < 44) { if (y < 28) sniffKey(); else meowKey(); return; }
    try { canvas.setPointerCapture(e.pointerId); } catch (q) { /* synthetic pointer */ }
    if (e.pointerType !== "mouse" && x < W * 0.45) { stick = { id: e.pointerId, x, y, dx: 0, dy: 0 }; inp.sprintL = performance.now() - (inp.lastS || -9e9) < 320; } else { drag = { id: e.pointerId, x, y, mouse: e.pointerType === "mouse" }; if (!drag.mouse) held.touch = true; }
  });
  canvas.addEventListener("pointermove", (e) => { const [x, y] = ptr(e); if (stick && e.pointerId === stick.id) { stick.dx = clamp((x - stick.x) / 24, -1, 1); stick.dy = clamp((y - stick.y) / 24, -1, 1); } else if (drag && e.pointerId === drag.id) { C.a -= (x - drag.x) * 0.018; C.pitch = clamp(C.pitch + (y - drag.y) * 0.01, -0.05, 0.9); C.free = 1.6; drag.x = x; drag.y = y; } });
  const lift = (e) => { if (stick && e.pointerId === stick.id) { stick = null; inp.sprintL = false; inp.lastS = performance.now(); } if (drag && e.pointerId === drag.id) { drag = null; held.touch = false; } };
  canvas.addEventListener("pointerup", lift); canvas.addEventListener("pointercancel", lift);
  function readInput() {
    const k = (a, b) => (held[a] || held[b] ? 1 : 0);
    inp.x = k("ArrowRight", "KeyD") - k("ArrowLeft", "KeyA"); inp.z = k("ArrowUp", "KeyW") - k("ArrowDown", "KeyS"); if (stick) { inp.x = stick.dx; inp.z = -stick.dy; }
    inp.jump = !!(held.Space || held.touch || inp.bot); inp.sneak = !!(held.ShiftLeft || held.ShiftRight || inp.botSneak); if (P.tired > 0) inp.sprintL = false; inp.sprint = !!((inp.sprintL && (inp.z > 0 || stick)) || inp.botSprint); inp.orbit = k("KeyQ", "KeyQ") - k("KeyE", "KeyE");
  }

  // ---------- Main loop ----------
  let nextFlash = 40;
  function tick(dt) {
    time += dt; G.t += dt; brain.forEach((b) => think(b, dt));
    G.fade += clamp(G.fadeTo - G.fade, -dt * 1.2, dt * 1.2); G.livesT -= dt; G.mealsT -= dt; G.placeT -= dt; G.shake = Math.max(0, (G.shake || 0) - dt);
    if (G.msg && !(G.mode === "play" && G.eat && G.eat.t < 6)) { G.msg.d -= dt; if (G.msg.d <= 0) G.msg = null; }
    for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= p.g * dt; p.life -= dt; if (p.life <= 0) parts.splice(i, 1); }
    if (G.mode === "select" || G.mode === "leap") { G.wz += (1 - G.wz) * dt; Snd.fear(0); stepSelect(dt); return; }
    nextFlash -= dt; if (nextFlash < 0) { nextFlash = 50 + Math.random() * 60; G.fl = P.y < -2 || REGIONS[LV].deep ? 0 : 1; Snd.fx("thunder"); } G.fl = Math.max(0, (G.fl || 0) - dt * 0.9); flash = G.fl > 0.85 ? (1 - G.fl) / 0.15 * 0.8 : G.fl * 0.94;   // one slow swell of lightning, never a strobe
    if (G.mode === "play") {
      G.clock += dt; if (G.title && (G.title.t += dt) > 7) G.title = null; readInput(); G.y0 = P.y;
      if (P.dead > 0) { P.dead -= dt; if (P.dead <= 0) { if (G.lives <= 0) over(); else respawn(); } } else { const n = Math.ceil(dt / 0.0167); for (let i = 0; i < n; i++) { if (LV === 1) stepRiver(dt / n); stepPlayer(dt / n); } }
      if (G.mode === "play") stepWorld(dt); animate(dt); stepCam(dt);
      let fear = 0; for (const f of folk) if (f.mad > 0) fear = Math.max(fear, 0.7); for (const k of catchers) { const d = Math.hypot(k.x - P.x, k.z - P.z); if (Math.abs(k.y - P.y) < 5) fear = Math.max(fear, k.mode === "chase" || k.mode === "wind" ? 1 : clamp(1 - d / 15, 0, 1) * 0.6 + k.see * 0.3); } Snd.fear(fear);
      G.auto = (G.auto || 22) - dt; if (G.auto < 0) { G.auto = 24 + Math.random() * 34; glitchNow(); }
    } else if (G.mode === "over") { Snd.fear(0); stepCam(dt); }
  }
  // ---------- Developer frame meter: F3 shows or hides it (or open the game with ?fps). Top right: frames per second, the average
  // time the game spends on a frame, the longest gap between two frames in the last second, and the last 60 gaps as bars ----------
  const DEV = { on: typeof location !== "undefined" && /[?&]fps\b/.test(location.search), gap: new Float32Array(60), gi: 0, n: 0, t: 0, wsum: 0, worst: 0, l1: "", l2: "", l3: "" };
  function devFrame(gapMs, workMs) {
    const D = DEV; D.gap[D.gi] = gapMs; D.gi = (D.gi + 1) % 60; D.n++; D.t += gapMs; D.wsum += workMs; if (gapMs > D.worst) D.worst = gapMs;
    if (D.t >= 1000) { D.l1 = Math.round((D.n * 1000) / D.t) + " FPS"; D.l2 = (D.wsum / D.n).toFixed(1) + " MS"; D.l3 = "MAX " + Math.round(D.worst); D.n = 0; D.t = 0; D.wsum = 0; D.worst = 0; }
  }
  function devMeter() {
    const D = DEV, x1 = W - 3, x0 = x1 - 62; if (!D.l1) { D.l1 = "-- FPS"; D.l2 = "-- MS"; D.l3 = "MAX --"; }
    rect(x0 - 2, 2, 66, 46, UI.bar); text(D.l1, x1, 5, 1, UI.bone, "right"); text(D.l2, x1, 14, 1, UI.moon, "right"); text(D.l3, x1, 23, 1, UI.grey, "right");
    const gy = 46;
    for (let k = 0; k < 60; k++) { const g = D.gap[(D.gi + k) % 60], h = Math.min(14, Math.round(g / 2)); if (h > 0) rect(x0 + k, gy - h, 1, h, g > 25 ? UI.blood : g > 18 ? UI.gold : UI.dim); }
    rect(x0, gy - 8, 60, 1, UI.moon);                              // the line: one frame at 60 per second (16.7 ms); taller bars are slower frames
  }
  function render() { if (G.mode === "select" || G.mode === "leap") { if (G.mode === "select") warmCity(); renderSelect(); } else renderPlay(); if (G.mode === "leap") fadeBy(clamp((G.t - 0.85) / 0.3, 0, 1)); else fadeBy(G.fade); overlay(); if (DEV.on) devMeter(); present(); }
  // ---- The clock. The screen refreshes at an even beat but reports it unevenly; small errors are rounded to the beat and carried over,
  // so one drawn frame is always one equal step of movement. Detail follows the time the work really takes, not the time spent waiting.
  let last = performance.now(), auto = true, work = 8, beat = 1 / 60, carry = 0; const beats = new Float64Array(24); let bn = 0;
  function frame(now) {
    const raw = (now - last) / 1000; last = now; if (raw > 0.003 && raw < 0.05) { beats[bn++ % 24] = raw; if (bn > 24 && bn % 12 === 0) beat = Float64Array.from(beats).sort()[8]; }
    let dt = raw > 0.2 ? beat : Math.max(0, raw + carry); const n = Math.max(1, Math.round(dt / beat)), q = n * beat; if (Math.abs(dt - q) < beat * 0.3) { carry = clamp(dt - q, -0.004, 0.004); dt = q; } else carry = 0; dt = Math.min(0.05, dt);
    if (auto) { const t0 = performance.now(); if (G.mode !== "pause") tick(dt); else time += dt; render(); const ms = performance.now() - t0; devFrame(raw * 1000, ms); const room = clamp(beat * 1000, 8, 17); if (ms < 120 && G.mode === "play") work += (ms - work) * 0.04; if (work > room * 0.8) FURQ = Math.max(0.45, FURQ - 0.004); else if (work < room * 0.6) FURQ = Math.min(1, FURQ + 0.002); if (work > room * 0.95 && FURQ <= 0.46) lowD = true; else if (work < room * 0.55 && FURQ >= 0.99) lowD = false; }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.__whiskers = { MESH, HIM, get buf() { return buf; }, get brightness() { return brightness; }, set brightness(v) { setBrightness(v); }, cinder, POSES, begin, speakLine, askVoice, VOICE, LYRIC, SHE, TOM, GRAVES, BEDS, spirits, risen, GRAVETIP, layGraves, openGrave, sniffKey, hideTom, wakeTom, ridSay, stepCinder, stepTom, rawPose, catState, pawY, detail: (low, from) => { lowD = low; CHECK = from; }, sky: () => { let n = 0; for (let i = 0; i < W * VH; i++) if (!ids[i]) n++; return n; }, RID, COURT, RIVER, RF, wood, busts, skullsIn, area, buildBelow, CATA, hints, REGIONS, REG, stepBuild, useWorld, streamRegions, dropRegion, TEST_REGION, get BUILD() { return BUILD; }, CF, KS, torches, askRiddler, stepWorld, get LV() { return LV; }, WORLDS, get lampsAll() { return lampsAll; }, get work() { return { ms: work, beat, FURQ, lowD }; }, strays, crows, enterCatacombs() { G.fish = 5; buildBelow(true); useWorld(1); G.zone = "cata"; Object.assign(P, { x: 18, y: -0.6, z: 49, a: -Math.PI / 2, vx: 0, vy: 0, vz: 0, air: false }); C.y = P.y; }, G, P, C, BODY, DESIGNS, inp, meow: meowKey, places, HOMES, ALLEYS, enrage, toss, sleepers, menWalls, sideview: (o) => { C.a = P.a - o; C.y = P.y; C.free = 9; C.d = 2.5; const q = C.dist; C.dist = 2.5; C.pitch = 0.08; stepCam(0.0001); C.dist = q; C.pitch = 0.2; }, seat: seatGhost, kits, SIDES, roofOf, MEALS, fury: (v) => Snd.fury(v), setcam: stepCam, catchers, folk, strays, crows, ghosts, statics, CITY, at, under, topAtWorld, groundAt, seeThrough, route, pass, stepWorld, checks, fish, rats, grates, ropes, solids, ropePoint, gust, tick, render, confirm, pickCat, startLevel, respawn, Snd, set auto(v) { auto = v; } };
})();
