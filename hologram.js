// 3D human brain neural network hologram for the hero section, built with Three.js.
// Loaded as a classic script that dynamic-imports three.js, so it also works when
// index.html is opened straight from disk.
//
// Layout: two sculpted cerebral hemispheres separated by a crisp longitudinal fissure,
// tucked cerebellum, descending brainstem, and corpus callosum bridges hovering above
// a holographic projector pad. The brain spins slowly clockwise and the camera is fitted
// to its real bounds, so zero nodes clip at any rotation angle or viewport size.
(async () => {
  "use strict";
  const container = document.getElementById("neuralHologram");
  if (!container) return;

  let THREE;
  try {
    THREE = await import("https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js");
  } catch (err) {
    console.warn("Hologram: could not load three.js", err);
    return; // the CSS panel stays as a graceful fallback
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  } catch (err) {
    console.warn("Hologram: WebGL unavailable", err);
    return;
  }
  const canvas = renderer.domElement;
  renderer.setClearColor(0x000000, 0);
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Interactive 3D hologram of a human brain neural network, slowly rotating");
  container.prepend(canvas);

  const TAU = Math.PI * 2;
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const motionOK = () => !reducedMotion.matches;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  // Deterministic random so the brain looks the same on every visit
  let seed = 20261210;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ------------------------------------------------------------------ config
  const BASE_Y = -1.72;
  const BASE_R = 1.24;
  const BASE_TILT = 0.28; // viewing angle from slightly above
  const BASE_SPIN = -0.19; // rad/s; negative = clockwise seen from above (~33s/rev)
  const FOV = 34;
  const ARCH_FRAC = 0.48; // matches CSS border-radius: 48% 48% 10px 10px
  const RESERVE_BOTTOM = 62;
  const PALETTE = ["#7fe6a6", "#88ecb6", "#95f0c6", "#9eeed8", "#aaeee8"].map((c) => new THREE.Color(c));
  const PULSE_COLOR = new THREE.Color("#f0fff6");
  const BEAM_COLOR = new THREE.Color("#5fd39a");

  const samplePalette = (t) => {
    const u = clamp(t, 0, 1) * (PALETTE.length - 1);
    const i = Math.min(PALETTE.length - 2, Math.floor(u));
    return PALETTE[i].clone().lerp(PALETTE[i + 1], u - i);
  };

  // ------------------------------------------------------------------ scene
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  const tilt = new THREE.Group(); // viewing angle + pointer parallax
  tilt.rotation.x = BASE_TILT;
  scene.add(tilt);
  const spinner = new THREE.Group(); // the brain itself, spins clockwise
  tilt.add(spinner);

  const U = {
    uTime: { value: 0 },
    uCamDist: { value: 10 },
    uDepthR: { value: 2.2 },
    uScale: { value: 400 },
    uScanY: { value: 99 },
    uFlicker: { value: 1 },
    uViewport: { value: new THREE.Vector2(1, 1) },
  };
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const COMMON = /* glsl */ `
    uniform float uTime;
    uniform float uCamDist;
    uniform float uDepthR;
    uniform float uScale;
    uniform float uScanY;
    float depthFade(vec4 mv, float far) {
      return mix(1.0, far, smoothstep(-uDepthR, uDepthR, -mv.z - uCamDist));
    }
    float scanGlow(float y) {
      float d = (y - uScanY) * 2.6;
      return exp(-d * d);
    }
  `;

  // ------------------------------------------------------------------ brain anatomy & neurons
  // Shared parametric 3D human brain surface for both the ghosted Fresnel contour shell
  // and the 88 well-spaced neurons:
  //   - Cerebral cortex: 34 nodes per hemisphere (68 total; 28 outer lobe/ridge neurons +
  //     6 deep C-arch corpus callosum anchors), sculpted with twin hemispheres, crisp
  //     V-grooved longitudinal fissure, full frontal lobe + elevated orbital floor,
  //     protruding lower-lateral temporal lobe + re-entrant Sylvian fissure notch,
  //     high parietal crown, and overhanging occipital pole.
  //   - Cerebellum: 6 nodes per side (12 total), bilobed & tucked beneath the occipital
  //     overhang with a clear rear tentorial notch.
  //   - Brainstem: 8 nodes across 4 staggered levels (midbrain -> pons -> medulla)
  //     descending in front of the cerebellum toward the projector pad.
  const nodes = []; // { pos, region, lobe, side, u, callosal, stemLevel, color, size }
  const callosalPairs = []; // { left, right, y, z }
  const OUTER_CORTEX_PER_HEMI = 28;
  const CALLOSAL_SPECS = [
    { nz: 0.44, ny: -0.18 }, // genu
    { nz: 0.28, ny: 0.01 },  // anterior body
    { nz: 0.11, ny: 0.07 },  // mid-anterior body
    { nz: -0.06, ny: 0.08 }, // mid-posterior body
    { nz: -0.23, ny: 0.04 }, // isthmus
    { nz: -0.40, ny: -0.10 }, // splenium
  ];
  const GAP = 0.19;

  function sculptCortexUnit(nx, ny, nz, side, withGyri = true) {
    // Unit-sphere coordinates: nx > 0 outer lateral dome, nx < 0 medial fissure wall,
    // ny > 0 dorsal crown, ny < 0 ventral floor, nz = +1 frontal pole, nz = -1 occipital pole.
    const lat = smooth(-0.08, 0.88, nx);
    const med = 1 - smooth(-0.36, 0.16, nx);
    const up = Math.max(0, ny);
    const dn = Math.max(0, -ny);

    let z = nz * 1.96;
    z += 0.06 * Math.sin(nz * Math.PI) * up;
    z -= 0.025 * smooth(0.4, 1.0, -nz);
    // Pronounced anterior & posterior interhemispheric V-groove cleft
    const poleMidNotch = med * (0.21 * smooth(0.48, 1.0, nz) + 0.23 * smooth(0.48, 1.0, -nz));
    z -= (nz >= 0 ? 1 : -1) * poleMidNotch;

    // Cerebral width profile: broad parietal dome (~1.30), tapering toward frontal & occipital poles
    let halfW = 0.90;
    halfW *= 1.0 + 0.11 * Math.exp(-((nz + 0.14) ** 2) / 0.34);
    halfW *= 1.0 - 0.25 * smooth(0.32, 1.0, nz);
    halfW *= 1.0 - 0.38 * smooth(0.24, 1.0, -nz);

    const poleSpread = 0.12 * Math.pow(smooth(0.62, 1.0, Math.abs(nz)), 1.4);

    // Lower-lateral temporal lobe mask (z in [-0.56, +0.61])
    const tempZ = smooth(-0.36, -0.12, nz) * (1 - smooth(0.08, 0.24, nz));
    const tempSpanX = smooth(-0.45, 0.10, nx);
    const tempLow = smooth(-0.04, 0.52, -ny);
    const tempMask = tempZ * tempSpanX * tempLow;
    const tempBellyX = 0.22 * tempZ * smooth(0.18, 0.78, -ny) * (1 - lat * 0.7);

    let x = GAP + poleSpread + tempBellyX + halfW * Math.pow(lat, 0.76);
    // Lateral temporal convexity reaches |x| ~ 1.40
    x += 0.14 * tempZ * smooth(0.12, 0.72, nx) * smooth(-0.08, 0.36, -ny) * (1 - 0.45 * smooth(0.58, 1.0, -ny));

    // Vertical profile: high parietal crown (+1.36 around z = -0.13) & elevated orbital floor (y >= -0.10)
    const crownProfile =
      1.13 +
      0.16 * Math.exp(-((nz + 0.06) ** 2) / 0.32) +
      0.11 * smooth(0.05, 0.72, nz) * (1 - smooth(0.74, 1.0, nz)) -
      0.15 * smooth(0.55, 1.0, -nz);
    const floorProfile = 0.29 + 0.05 * smooth(0.15, -0.65, nz);

    let y = 0.19 + (ny >= 0 ? ny * crownProfile : ny * floorProfile);
    y -= 0.15 * smooth(0.58, 1.0, -nz) * (1 - dn * 0.55);
    y -= 0.04 * smooth(0.72, 1.0, nz);

    // Superior longitudinal fissure V-groove indent along the dorsal midline
    const dorsalFissure = Math.exp(-((Math.max(0, nx + 0.04) / 0.28) ** 2)) * up;
    y -= 0.24 * dorsalFissure;

    // Occipital tentorial arch overhanging the cerebellum (y >= -0.20)
    const occArch = smooth(-0.22, -0.76, nz) * (1 - 0.45 * smooth(-0.82, -1.0, nz)) * dn;
    y += 0.11 * occArch;

    // Plump rounded temporal lobe hanging noticeably lower (down to y ~ -0.68)
    const tempRoundBottom = 0.72 + 0.28 * Math.exp(-(((nx - 0.32) / 0.42) ** 2));
    y -= 0.58 * tempMask * tempRoundBottom;

    // Anterior temporal pole juts forward (+Z to ~ +0.60) beneath the elevated frontal orbital floor
    const tempPoleJut =
      smooth(-0.04, 0.12, nz) *
      (1 - smooth(0.16, 0.26, nz)) *
      smooth(0.18, 0.70, -ny) *
      smooth(-0.18, 0.35, nx);
    z += 0.24 * tempPoleJut;

    // Oblique Sylvian fissure / lateral sulcus crease separating frontal/parietal operculum from temporal lobe
    const sylvianLineY = -0.02 - 0.56 * (nz - 0.02);
    const sylvianDist = ny - sylvianLineY;
    const sylvianBand =
      Math.exp(-((sylvianDist / 0.12) ** 2)) *
      smooth(-0.30, -0.10, nz) *
      (1 - smooth(0.14, 0.28, nz)) *
      smooth(0.18, 0.56, nx);
    x -= 0.18 * sylvianBand;
    y -= 0.04 * sylvianBand;

    // Anterior Sylvian stem notch (crisp step between frontal orbital floor and temporal pole)
    const sylvianStem =
      Math.exp(-(((nz - 0.21) / 0.08) ** 2)) *
      Math.exp(-(((ny + 0.13) / 0.14) ** 2)) *
      smooth(0.02, 0.42, nx);
    z -= 0.14 * sylvianStem;
    x -= 0.12 * sylvianStem;

    // Subtle central sulcus (Rolandic groove) hint between frontal and parietal lobes
    const centralSulcus =
      Math.exp(-(((nz - (0.10 - 0.16 * ny)) / 0.09) ** 2)) *
      smooth(0.15, 0.85, ny) *
      smooth(0.12, 0.55, nx);
    x -= 0.038 * centralSulcus;
    y -= 0.032 * centralSulcus;

    // Organic cortical gyri / sulci folds (kept quiet on the medial fissure wall)
    if (withGyri) {
      const foldMask = smooth(0.05, 0.38, nx);
      const fold =
        0.028 *
        foldMask *
        (Math.sin(z * 6.4 + y * 4.8) * Math.cos(x * 6.2 - z * 3.4) +
          0.45 * Math.sin(y * 9.5 - z * 5.2));
      x += fold * (0.55 + 0.45 * lat);
      y += fold * ny * 0.85;
      z += fold * nz * 0.65;
    }

    x = Math.max(GAP, x);
    return { pos: new THREE.Vector3(side * x, y, z), tempMask };
  }

  function sculptCerebellumUnit(nx, ny, nz, side, withFolia = true) {
    // Distinct rounded bilobed cerebellum tucked beneath the occipital overhang:
    // z ~ -0.89 to -1.65, y ~ -0.52 to -1.02, |x| ~ 0.16..0.91
    const lat = smooth(-0.12, 0.88, nx);
    const med = 1 - smooth(-0.35, 0.20, nx);

    let x = 0.17 + 0.74 * Math.pow(lat, 0.76);
    x *= 1 - 0.14 * (nz * nz);

    let y = -0.77 + ny * 0.25;
    // Rear tentorial roof slopes down slightly to accentuate the rear occipital-cerebellar notch
    y -= 0.05 * smooth(0.0, 1.0, -nz) * Math.max(0, ny);

    let z = -1.27 + nz * 0.38;
    // Posterior vermis notch & anterior petrosal concavity cradling the brainstem
    z += 0.09 * med * smooth(0.2, 1.0, -nz);
    z -= 0.06 * med * smooth(0.2, 1.0, nz);

    if (withFolia) {
      const folia = 0.014 * smooth(0.0, 0.3, nx) * Math.sin(y * 28.0 + z * 4.0);
      x += folia;
      z -= folia * 0.8;
    }

    return new THREE.Vector3(side * Math.max(0.16, x), y, z);
  }

  // Distribute outer cortical directions evenly in 3D sculpted surface metric (min spacing > 0.31)
  const cortexDirs = [];
  for (let i = 0; i < OUTER_CORTEX_PER_HEMI; i++) {
    const nx = 0.08 + 0.90 * ((i + 0.5) / OUTER_CORTEX_PER_HEMI);
    const r = Math.sqrt(Math.max(0, 1 - nx * nx));
    const th = i * GOLDEN;
    cortexDirs.push({ nx, ny: Math.cos(th) * r, nz: Math.sin(th) * r, callosal: false });
  }
  for (const c of CALLOSAL_SPECS) {
    const nx = -Math.sqrt(Math.max(0.05, 1 - c.ny * c.ny - c.nz * c.nz));
    cortexDirs.push({ nx, ny: c.ny, nz: c.nz, callosal: true });
  }
  for (let iter = 0; iter < 55; iter++) {
    const samplePts = cortexDirs.map((d) => sculptCortexUnit(d.nx, d.ny, d.nz, 1, false).pos);
    const fx = new Float32Array(OUTER_CORTEX_PER_HEMI);
    const fy = new Float32Array(OUTER_CORTEX_PER_HEMI);
    const fz = new Float32Array(OUTER_CORTEX_PER_HEMI);
    for (let i = 0; i < OUTER_CORTEX_PER_HEMI; i++) {
      const pi = samplePts[i];
      for (let j = 0; j < cortexDirs.length; j++) {
        if (i === j) continue;
        const pj = samplePts[j];
        const dx = pi.x - pj.x;
        const dy = pi.y - pj.y;
        const dz = pi.z - pj.z;
        const d2 = dx * dx + dy * dy + dz * dz + 1e-4;
        const f = 1 / (d2 * d2);
        fx[i] += dx * f;
        fy[i] += dy * f;
        fz[i] += dz * f;
      }
    }
    const step = 0.0085 * (1 - iter / 70);
    for (let i = 0; i < OUTER_CORTEX_PER_HEMI; i++) {
      const d = cortexDirs[i];
      const nx = Math.max(0.06, d.nx + fx[i] * step);
      const ny = d.ny + fy[i] * step;
      const nz = d.nz + fz[i] * step * 0.55;
      const len = Math.hypot(nx, ny, nz) || 1;
      d.nx = nx / len;
      d.ny = ny / len;
      d.nz = nz / len;
    }
  }

  const classifyLobe = (pos, tempMask, callosal) => {
    if (tempMask > 0.08 || (!callosal && pos.y < -0.16 && pos.z > -0.60 && pos.z <= 0.64)) return "temporal";
    if (pos.z > 0.22 - 0.18 * pos.y) return "frontal";
    if (pos.z < -0.92 - 0.16 * pos.y) return "occipital";
    return "parietal";
  };

  for (const d of cortexDirs) {
    const sL = sculptCortexUnit(d.nx, d.ny, d.nz, -1, true);
    const sR = sculptCortexUnit(d.nx, d.ny, d.nz, 1, true);
    if (!d.callosal && d.nx > 0.22) {
      sR.pos.x += (rand() - 0.5) * 0.025;
      sR.pos.y += (rand() - 0.5) * 0.025;
      sR.pos.z += (rand() - 0.5) * 0.025;
    }
    const baseSize = d.callosal ? 0.29 : 0.325;
    const leftId = nodes.length;
    nodes.push({
      pos: sL.pos,
      region: "cortex",
      lobe: classifyLobe(sL.pos, sL.tempMask, d.callosal),
      side: -1,
      u: d,
      callosal: d.callosal,
      size: baseSize + rand() * 0.05,
    });
    const rightId = nodes.length;
    nodes.push({
      pos: sR.pos,
      region: "cortex",
      lobe: classifyLobe(sR.pos, sR.tempMask, d.callosal),
      side: 1,
      u: d,
      callosal: d.callosal,
      size: baseSize + rand() * 0.05,
    });
    if (d.callosal) {
      callosalPairs.push({
        left: leftId,
        right: rightId,
        y: (sL.pos.y + sR.pos.y) * 0.5,
        z: (sL.pos.z + sR.pos.z) * 0.5,
      });
    }
  }

  // Cerebellum: 6 well-spaced outer nodes per side (12 total)
  const CEREBELLUM_PER_SIDE = 6;
  const cbDirs = [];
  for (let i = 0; i < CEREBELLUM_PER_SIDE; i++) {
    const nx = 0.08 + 0.88 * ((i + 0.5) / CEREBELLUM_PER_SIDE);
    const r = Math.sqrt(Math.max(0, 1 - nx * nx));
    const th = i * GOLDEN + 0.45;
    cbDirs.push({ nx, ny: Math.cos(th) * r, nz: Math.sin(th) * r });
  }
  for (let iter = 0; iter < 40; iter++) {
    const samplePts = cbDirs.map((d) => sculptCerebellumUnit(d.nx, d.ny, d.nz, 1, false));
    for (let i = 0; i < CEREBELLUM_PER_SIDE; i++) {
      let fx = 0, fy = 0, fz = 0;
      for (let j = 0; j < CEREBELLUM_PER_SIDE; j++) {
        if (i === j) continue;
        const dx = samplePts[i].x - samplePts[j].x;
        const dy = samplePts[i].y - samplePts[j].y;
        const dz = samplePts[i].z - samplePts[j].z;
        const d2 = dx * dx + dy * dy + dz * dz + 1e-4;
        const f = 1 / (d2 * d2);
        fx += dx * f;
        fy += dy * f;
        fz += dz * f;
      }
      const step = 0.008 * (1 - iter / 50);
      const nx = Math.max(0.04, cbDirs[i].nx + fx * step);
      const ny = clamp(cbDirs[i].ny + fy * step, -0.88, 0.65);
      const nz = cbDirs[i].nz + fz * step;
      const len = Math.hypot(nx, ny, nz) || 1;
      cbDirs[i] = { nx: nx / len, ny: ny / len, nz: nz / len };
    }
  }
  for (const side of [-1, 1]) {
    for (const d of cbDirs) {
      nodes.push({
        pos: sculptCerebellumUnit(d.nx, d.ny, d.nz, side, true),
        region: "cerebellum",
        lobe: "cerebellum",
        side,
        u: d,
        callosal: false,
        size: 0.295 + rand() * 0.045,
      });
    }
  }

  // Brainstem: 8 nodes across 4 staggered levels (medulla -> pons -> midbrain)
  const STEM_RINGS = [
    { y: -1.46, z0: -0.40, rx: 0.15, rz: 0.12, count: 2, phase: 0.16 },
    { y: -1.21, z0: -0.33, rx: 0.17, rz: 0.15, count: 2, phase: 0.16 + Math.PI / 2 },
    { y: -0.95, z0: -0.24, rx: 0.22, rz: 0.19, count: 2, phase: 0.16 },
    { y: -0.70, z0: -0.18, rx: 0.24, rz: 0.15, count: 2, phase: 0.16 + Math.PI / 2 },
  ];
  STEM_RINGS.forEach((ring, ri) => {
    for (let i = 0; i < ring.count; i++) {
      const a = ring.phase + (i / ring.count) * TAU;
      const pos = new THREE.Vector3(
        Math.cos(a) * ring.rx,
        ring.y + (rand() - 0.5) * 0.016,
        ring.z0 + Math.sin(a) * ring.rz
      );
      nodes.push({
        pos,
        region: "brainstem",
        lobe: "brainstem",
        side: 0,
        u: null,
        callosal: false,
        stemLevel: ri,
        size: 0.30 + rand() * 0.045,
      });
    }
  });

  // ------------------------------------------------------------------ holographic Fresnel brain shell
  // Smooth closed procedural surface mesh (~30x22 per cerebral hemisphere + ~16x12 per cerebellar lobe)
  // generated from the exact same sculpted surface equations so the twin hemispheres, central fissure,
  // frontal orbital step, temporal Sylvian notch, and cerebellum read unmistakably at every angle.
  const shellPosList = [];
  const shellRegList = [];
  const shellIdxList = [];

  function appendBrainSubmesh(evalPoint, nPhi, nTheta, side, regionFlag) {
    const base = shellPosList.length / 3;
    const pushVert = (v) => {
      shellPosList.push(v.x, v.y, v.z);
      shellRegList.push(regionFlag);
    };
    pushVert(evalPoint(0, 0, 1, side)); // anterior (+Z) pole
    for (let i = 1; i < nPhi; i++) {
      const phi = (i / nPhi) * Math.PI;
      const sp = Math.sin(phi);
      const cp = Math.cos(phi);
      for (let j = 0; j < nTheta; j++) {
        const th = (j / nTheta) * TAU;
        pushVert(evalPoint(sp * Math.sin(th), sp * Math.cos(th), cp, side));
      }
    }
    const southIdx = shellPosList.length / 3;
    pushVert(evalPoint(0, 0, -1, side)); // posterior (-Z) pole

    const pushTri = (a, b, c) => {
      if (side > 0) shellIdxList.push(a, b, c);
      else shellIdxList.push(a, c, b);
    };
    for (let j = 0; j < nTheta; j++) {
      const j1 = (j + 1) % nTheta;
      pushTri(base, base + 1 + j1, base + 1 + j);
    }
    for (let i = 0; i < nPhi - 2; i++) {
      const r0 = base + 1 + i * nTheta;
      const r1 = base + 1 + (i + 1) * nTheta;
      for (let j = 0; j < nTheta; j++) {
        const j1 = (j + 1) % nTheta;
        pushTri(r0 + j, r0 + j1, r1 + j);
        pushTri(r0 + j1, r1 + j1, r1 + j);
      }
    }
    const lastRow = base + 1 + (nPhi - 2) * nTheta;
    for (let j = 0; j < nTheta; j++) {
      const j1 = (j + 1) % nTheta;
      pushTri(lastRow + j, lastRow + j1, southIdx);
    }
  }

  for (const side of [-1, 1]) {
    appendBrainSubmesh((nx, ny, nz, s) => sculptCortexUnit(nx, ny, nz, s, true).pos, 30, 22, side, 0);
    appendBrainSubmesh((nx, ny, nz, s) => sculptCerebellumUnit(nx, ny, nz, s, true), 16, 12, side, 1);
  }

  const shellPos = new Float32Array(shellPosList);
  const shellGeo = new THREE.BufferGeometry();
  shellGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(shellIdxList), 1));
  shellGeo.setAttribute("position", new THREE.BufferAttribute(shellPos, 3));
  shellGeo.setAttribute("aRegion", new THREE.BufferAttribute(new Float32Array(shellRegList), 1));
  shellGeo.computeVertexNormals();

  const shellMat = new THREE.ShaderMaterial({
    uniforms: {
      ...U,
      uBaseColor: { value: BEAM_COLOR },
      uRimColor: { value: PALETTE[1] },
    },
    ...additive,
    side: THREE.FrontSide,
    vertexShader: COMMON + /* glsl */ `
      attribute float aRegion;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;
      varying float vDepth;
      varying float vRegion;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        vPos = position;
        vDepth = depthFade(mv, 0.36);
        vRegion = aRegion;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      uniform vec3 uBaseColor;
      uniform vec3 uRimColor;
      uniform float uFlicker;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;
      varying float vDepth;
      varying float vRegion;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 vd = normalize(vViewDir);
        float fresnel = pow(1.0 - clamp(abs(dot(n, vd)), 0.0, 1.0), 2.6);

        // Subtle cortical gyri & cerebellar folia contour wave modulation
        float gyri = 0.5 + 0.5 * sin(vPos.z * 7.2 + vPos.y * 5.4 + sin(vPos.x * 6.4 - vPos.z * 3.8) * 1.35);
        float scanLines = 0.5 + 0.5 * sin(vPos.y * 24.0 - uTime * 1.15);
        float folia = 0.5 + 0.5 * sin(vPos.y * 34.0 + vPos.z * 5.0);
        float contour = mix(0.80 + 0.20 * gyri * (0.72 + 0.28 * scanLines), 0.78 + 0.22 * folia, vRegion);

        float scan = scanGlow(vPos.y);
        vec3 col = mix(uBaseColor, uRimColor, clamp(fresnel * 1.15 + scan * 0.45, 0.0, 1.0));
        col = mix(col, vec3(0.94, 1.0, 0.96), scan * 0.35);

        float alpha = (0.014 + fresnel * 0.158 * contour + scan * (0.032 + fresnel * 0.12)) * vDepth * uFlicker;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }`,
  });
  const brainShell = new THREE.Mesh(shellGeo, shellMat);
  brainShell.renderOrder = 1;
  spinner.add(brainShell);

  let MIN_Y = Infinity;
  let MAX_Y = -Infinity;
  for (const n of nodes) {
    MIN_Y = Math.min(MIN_Y, n.pos.y);
    MAX_Y = Math.max(MAX_Y, n.pos.y);
  }
  for (let i = 1; i < shellPos.length; i += 3) {
    MIN_Y = Math.min(MIN_Y, shellPos[i]);
    MAX_Y = Math.max(MAX_Y, shellPos[i]);
  }
  const TOP_Y = MAX_Y;

  // Map emerald -> mint -> cyan gradient smoothly by height and anatomical region
  nodes.forEach((n) => {
    const hNorm = clamp((n.pos.y - MIN_Y) / (MAX_Y - MIN_Y), 0, 1);
    let colorT = hNorm;
    if (n.region === "brainstem") colorT = hNorm * 0.55;
    else if (n.region === "cerebellum") colorT = 0.12 + hNorm * 0.45;
    else colorT = clamp(0.22 + ((n.pos.y + 0.85) / (MAX_Y + 0.85)) * 0.78, 0.2, 1);
    n.color = samplePalette(colorT);
  });

  // Precompute brain horizontal radius profile by height for the inference scan ring
  const RAD_BINS = 28;
  const radProfile = new Float32Array(RAD_BINS);
  for (let b = 0; b < RAD_BINS; b++) {
    const yBin = MIN_Y + (b / (RAD_BINS - 1)) * (MAX_Y - MIN_Y);
    const band = (MAX_Y - MIN_Y) / 8;
    let maxR = 0.32;
    for (const n of nodes) {
      const dy = Math.abs(n.pos.y - yBin);
      if (dy < band) {
        const w = 1 - dy / band;
        const r = Math.hypot(n.pos.x, n.pos.z) * (0.85 + 0.15 * w);
        if (r > maxR) maxR = r;
      }
    }
    for (let i = 0; i < shellPos.length; i += 3) {
      const dy = Math.abs(shellPos[i + 1] - yBin);
      if (dy < band) {
        const w = 1 - dy / band;
        const r = Math.hypot(shellPos[i], shellPos[i + 2]) * (0.88 + 0.12 * w);
        if (r > maxR) maxR = r;
      }
    }
    radProfile[b] = maxR;
  }
  const radiusAt = (y) => {
    const u = clamp((y - MIN_Y) / (MAX_Y - MIN_Y), 0, 1) * (RAD_BINS - 1);
    const i = Math.min(RAD_BINS - 2, Math.floor(u));
    return radProfile[i] + (radProfile[i + 1] - radProfile[i]) * (u - i);
  };

  const nPos = new Float32Array(nodes.length * 3);
  const nColor = new Float32Array(nodes.length * 3);
  const nSize = new Float32Array(nodes.length);
  const nodeAct = new Float32Array(nodes.length);
  const nHover = new Float32Array(nodes.length);
  nodes.forEach((n, i) => {
    n.pos.toArray(nPos, i * 3);
    n.color.toArray(nColor, i * 3);
    nSize[i] = n.size;
  });
  const nodeGeo = new THREE.BufferGeometry();
  nodeGeo.setAttribute("position", new THREE.BufferAttribute(nPos, 3));
  nodeGeo.setAttribute("aColor", new THREE.BufferAttribute(nColor, 3));
  nodeGeo.setAttribute("aSize", new THREE.BufferAttribute(nSize, 1));
  nodeGeo.setAttribute("aAct", new THREE.BufferAttribute(nodeAct, 1));
  nodeGeo.setAttribute("aHover", new THREE.BufferAttribute(nHover, 1));
  const nodeMat = new THREE.ShaderMaterial({
    uniforms: U,
    ...additive,
    vertexShader: COMMON + /* glsl */ `
      attribute float aSize;
      attribute float aAct;
      attribute float aHover;
      attribute vec3 aColor;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vAct;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float act = clamp(aAct + scanGlow(position.y) * 0.7 + aHover * 0.9, 0.0, 1.6);
        float twinkle = 0.85 + 0.15 * sin(uTime * 2.2 + position.x * 7.0 + position.z * 5.0);
        vAct = act;
        vColor = mix(aColor, vec3(1.0), clamp(act, 0.0, 1.0) * 0.7);
        vAlpha = depthFade(mv, 0.34) * twinkle;
        gl_PointSize = aSize * (1.0 + act * 0.65) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uFlicker;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vAct;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = smoothstep(0.28, 0.11, d);
        float halo = exp(-d * d * 7.5) * (0.13 + vAct * 0.40);
        gl_FragColor = vec4(vColor, (core + halo) * vAlpha * uFlicker);
        #include <colorspace_fragment>
      }`,
  });
  const nodePoints = new THREE.Points(nodeGeo, nodeMat);
  nodePoints.renderOrder = 3;
  spinner.add(nodePoints);

  // ------------------------------------------------------------------ synapses
  // Lobe-aware intra-hemisphere cortical wiring (~2-3 nearest neighbors, forbidding chords
  // across the Sylvian notch), internal cerebellar peduncle + brainstem pathways (preserving
  // the rear occipital-cerebellar tentorial notch), and 6 deep corpus callosum bridges.
  const edges = []; // { a, b, ctrl, kind }
  const edgesFrom = nodes.map(() => []);
  const edgesTo = nodes.map(() => []);
  const edgePairSet = new Set();

  // General signal flow: brainstem/cerebellum -> temporal/occipital -> parietal -> frontal
  const flowScore = (id) => {
    const n = nodes[id];
    const bonus =
      n.region === "brainstem" ? -1.6 : n.region === "cerebellum" ? -1.0 : n.lobe === "temporal" ? -0.25 : 0;
    return bonus + n.pos.y * 1.05 + n.pos.z * 0.36;
  };

  const addEdge = (a, b, ctrl, kind = "local") => {
    if (a === b) return;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (edgePairSet.has(key)) return;
    edgePairSet.add(key);
    edgesFrom[a].push(edges.length);
    edgesTo[b].push(edges.length);
    edges.push({ a, b, ctrl, kind });
  };

  const addDirectedByFlow = (u, v, ctrlFn, kind = "local") => {
    const a = flowScore(u) <= flowScore(v) ? u : v;
    const b = a === u ? v : u;
    addEdge(a, b, ctrlFn(a, b), kind);
  };

  // Push cortical quadratic Bezier control points onto the sculpted cortical dome so ~3px ribbons
  // hug the brain's rounded lobes rather than cutting straight chords through the interior.
  const cortexCtrl = (side) => (a, b) => {
    const na = nodes[a];
    const nb = nodes[b];
    const mid = na.pos.clone().add(nb.pos).multiplyScalar(0.5);
    if (!na.callosal && !nb.callosal && na.u && nb.u) {
      const ux = Math.max(0.05, na.u.nx + nb.u.nx);
      const uy = na.u.ny + nb.u.ny;
      const uz = na.u.nz + nb.u.nz;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      const surf = sculptCortexUnit(ux / uLen, uy / uLen, uz / uLen, side, true).pos;
      const push = surf.sub(mid).multiplyScalar(1.55);
      const maxPush = na.pos.distanceTo(nb.pos) * 0.26;
      if (push.length() > maxPush) push.setLength(maxPush);
      mid.add(push);
    } else if (na.callosal && nb.callosal) {
      mid.y = Math.min(mid.y + 0.03, 0.30);
    }
    // Keep cortical curves strictly on their own side of the longitudinal fissure
    mid.x = side * Math.max(GAP * 0.98, Math.abs(mid.x));
    return mid;
  };

  const cerebellumCtrl = (side) => (a, b) => {
    const na = nodes[a];
    const nb = nodes[b];
    const mid = na.pos.clone().add(nb.pos).multiplyScalar(0.5);
    if (na.u && nb.u) {
      const ux = Math.max(0.04, na.u.nx + nb.u.nx);
      const uy = na.u.ny + nb.u.ny;
      const uz = na.u.nz + nb.u.nz;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      const surf = sculptCerebellumUnit(ux / uLen, uy / uLen, uz / uLen, side, true);
      const push = surf.sub(mid).multiplyScalar(1.35);
      const maxPush = na.pos.distanceTo(nb.pos) * 0.24;
      if (push.length() > maxPush) push.setLength(maxPush);
      mid.add(push);
    }
    mid.x = side * Math.max(0.15, Math.abs(mid.x));
    return mid;
  };

  const linearCtrl = (liftY = 0) => (a, b) => {
    const mid = nodes[a].pos.clone().add(nodes[b].pos).multiplyScalar(0.5);
    mid.y += liftY;
    return mid;
  };

  const nearestIds = (fromId, pool, k, filterFn = null) =>
    pool
      .filter((id) => id !== fromId && (!filterFn || filterFn(fromId, id)))
      .sort((u, v) => nodes[fromId].pos.distanceToSquared(nodes[u].pos) - nodes[fromId].pos.distanceToSquared(nodes[v].pos))
      .slice(0, k);

  // Forbid chords across the Sylvian notch (frontal <-> temporal) or ventral gap
  const canConnectCortex = (ia, ib) => {
    const a = nodes[ia];
    const b = nodes[ib];
    if ((a.lobe === "frontal" && b.lobe === "temporal") || (a.lobe === "temporal" && b.lobe === "frontal")) {
      return false;
    }
    if (
      (a.lobe === "occipital" && b.lobe === "temporal" && b.pos.z > -0.10) ||
      (b.lobe === "occipital" && a.lobe === "temporal" && a.pos.z > -0.10)
    ) {
      return false;
    }
    if (a.callosal !== b.callosal && a.pos.distanceTo(b.pos) > 0.76) return false;
    return true;
  };

  // 1. Cerebral cortex: 2-3 nearest lobe-compatible intra-hemisphere neighbors
  for (const side of [-1, 1]) {
    const hemi = [];
    nodes.forEach((n, i) => {
      if (n.region === "cortex" && n.side === side) hemi.push(i);
    });
    const ctrlFn = cortexCtrl(side);
    for (const id of hemi) {
      const nbs = nearestIds(id, hemi, 3, canConnectCortex);
      for (let j = 0; j < nbs.length; j++) {
        if (j < 2 || nodes[id].pos.distanceTo(nodes[nbs[j]].pos) < 0.72) {
          addDirectedByFlow(id, nbs[j], ctrlFn, "cortex");
        }
      }
    }
  }

  // 2. Cerebellum: lobe-hugging local mesh + internal peduncle links (leaving rear tentorial notch open)
  const stemIds = [];
  const cbBySide = { "-1": [], "1": [] };
  const internalTentorialBySide = { "-1": [], "1": [] };
  const temporalBaseBySide = { "-1": [], "1": [] };
  const deepMedialBySide = { "-1": [], "1": [] };
  nodes.forEach((n, i) => {
    if (n.region === "brainstem") stemIds.push(i);
    else if (n.region === "cerebellum") cbBySide[String(n.side)].push(i);
    else if (n.region === "cortex") {
      if (!n.callosal && n.pos.z > -1.22 && n.pos.z < -0.42 && n.pos.y < 0.16 && Math.abs(n.pos.x) < 1.15) {
        internalTentorialBySide[String(n.side)].push(i);
      }
      if (n.lobe === "temporal" && n.pos.z > -0.50 && n.pos.z < 0.35) {
        temporalBaseBySide[String(n.side)].push(i);
      }
      if ((n.callosal || Math.abs(n.pos.x) < 0.85) && n.pos.y < 0.34 && n.pos.z > -0.65 && n.pos.z < 0.65) {
        deepMedialBySide[String(n.side)].push(i);
      }
    }
  });

  const upperStemIds = stemIds.filter((i) => nodes[i].stemLevel >= 2);
  for (const side of [-1, 1]) {
    const cb = cbBySide[String(side)];
    const cbCtrl = cerebellumCtrl(side);
    for (const id of cb) {
      for (const nb of nearestIds(id, cb, 2)) {
        addDirectedByFlow(id, nb, cbCtrl, "cerebellum");
      }
    }
    // Anterior-superior cerebellum -> internal anterior occipital/temporal peduncle (z > -1.22)
    const antSupCb = cb
      .slice()
      .sort((a, b) => nodes[b].pos.z + nodes[b].pos.y * 0.6 - (nodes[a].pos.z + nodes[a].pos.y * 0.6))
      .slice(0, 2);
    for (const id of antSupCb) {
      const target = nearestIds(id, internalTentorialBySide[String(side)], 1)[0];
      if (target !== undefined) {
        const ctrl = nodes[id].pos.clone().add(nodes[target].pos).multiplyScalar(0.5);
        ctrl.x *= 0.88;
        ctrl.z = Math.max(-1.05, ctrl.z + 0.08);
        addEdge(id, target, ctrl, "cerebellum");
      }
    }
    // Pons/midbrain -> anterior cerebellum (middle/superior cerebellar peduncles)
    const frontCb = cb.slice().sort((a, b) => nodes[b].pos.z - nodes[a].pos.z).slice(0, 2);
    for (const id of frontCb) {
      const st = nearestIds(id, upperStemIds, 1)[0];
      if (st !== undefined) addEdge(st, id, linearCtrl(-0.02)(st, id), "stem");
    }
  }
  // Subtle deep cerebellar vermis bridge across midline
  {
    const leftCb = cbBySide["-1"]
      .slice()
      .sort((a, b) => Math.abs(nodes[a].pos.x) - nodes[a].pos.z * 0.3 - (Math.abs(nodes[b].pos.x) - nodes[b].pos.z * 0.3))[0];
    const rightCb = leftCb !== undefined ? nearestIds(leftCb, cbBySide["1"], 1)[0] : undefined;
    if (leftCb !== undefined && rightCb !== undefined) {
      addEdge(leftCb, rightCb, linearCtrl(0.03)(leftCb, rightCb), "cerebellum");
    }
  }

  // 3. Brainstem: 4-level ascending column + thalamocortical projections into temporal & deep cortex
  const stemByLevel = STEM_RINGS.map((_, lvl) => stemIds.filter((i) => nodes[i].stemLevel === lvl));
  for (let lvl = 0; lvl < stemByLevel.length; lvl++) {
    const ring = stemByLevel[lvl];
    for (let i = 0; i < ring.length; i++) {
      addDirectedByFlow(ring[i], ring[(i + 1) % ring.length], linearCtrl(0), "stem");
    }
    if (lvl < stemByLevel.length - 1) {
      const above = stemByLevel[lvl + 1];
      for (const id of ring) {
        for (const nb of nearestIds(id, above, 2)) {
          addEdge(id, nb, linearCtrl(0)(id, nb), "stem");
        }
      }
    }
  }
  for (const id of stemByLevel[stemByLevel.length - 1]) {
    for (const side of [-1, 1]) {
      const deepTarget = nearestIds(id, deepMedialBySide[String(side)], 1)[0];
      if (deepTarget !== undefined) addEdge(id, deepTarget, linearCtrl(0.05)(id, deepTarget), "stem");
      const tempTarget = nearestIds(id, temporalBaseBySide[String(side)], 1)[0];
      if (tempTarget !== undefined) addEdge(id, tempTarget, linearCtrl(0.03)(id, tempTarget), "stem");
    }
  }

  // 4. Corpus callosum: 6 deep commissural bridges tucked at corpus-callosum height (y in [-0.05, +0.32])
  callosalPairs.forEach((pair, i) => {
    const a = i % 2 === 0 ? pair.left : pair.right;
    const b = i % 2 === 0 ? pair.right : pair.left;
    const ctrl = new THREE.Vector3(0, clamp(pair.y + 0.04, -0.04, 0.31), pair.z);
    addEdge(a, b, ctrl, "callosum");
  });

  const edgePoint = (e, t, out) => {
    const a = nodes[e.a].pos, b = nodes[e.b].pos, c = e.ctrl, u = 1 - t;
    return out.set(
      u * u * a.x + 2 * u * t * c.x + t * t * b.x,
      u * u * a.y + 2 * u * t * c.y + t * t * b.y,
      u * u * a.z + 2 * u * t * c.z + t * t * b.z
    );
  };

  // Screen-space camera-facing ribbon quads (WebGL LineSegments is locked to 1px)
  const SEG = 12;
  const VPE = SEG * 4; // 4 vertices (2 triangles) per curve segment
  const ePos = new Float32Array(edges.length * VPE * 3);
  const eOther = new Float32Array(edges.length * VPE * 3);
  const eCorner = new Float32Array(edges.length * VPE * 2); // (dirSign, side)
  const eColor = new Float32Array(edges.length * VPE * 3);
  const eT = new Float32Array(edges.length * VPE);
  const eActV = new Float32Array(edges.length * VPE);
  const eHeadV = new Float32Array(edges.length * VPE).fill(-1);
  const eHoverV = new Float32Array(edges.length * VPE);
  const eIdx = new Uint16Array(edges.length * SEG * 6);
  const edgeAct = new Float32Array(edges.length);
  const edgeHead = new Float32Array(edges.length).fill(-1);
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const tmpC = new THREE.Color();
  const tmpC2 = new THREE.Color();
  edges.forEach((e, ei) => {
    for (let s = 0; s < SEG; s++) {
      const t0 = s / SEG;
      const t1 = (s + 1) / SEG;
      edgePoint(e, t0, tmpV);
      edgePoint(e, t1, tmpV2);
      tmpC.copy(nodes[e.a].color).lerp(nodes[e.b].color, t0);
      tmpC2.copy(nodes[e.a].color).lerp(nodes[e.b].color, t1);
      const base = ei * VPE + s * 4;
      for (let k = 0; k < 4; k++) {
        const isEnd = k >= 2;
        const side = k % 2 === 0 ? -1 : 1;
        const vi = base + k;
        (isEnd ? tmpV2 : tmpV).toArray(ePos, vi * 3);
        (isEnd ? tmpV : tmpV2).toArray(eOther, vi * 3);
        eCorner[vi * 2] = isEnd ? -1 : 1;
        eCorner[vi * 2 + 1] = side;
        eT[vi] = isEnd ? t1 : t0;
        (isEnd ? tmpC2 : tmpC).toArray(eColor, vi * 3);
      }
      const ii = (ei * SEG + s) * 6;
      eIdx[ii] = base;
      eIdx[ii + 1] = base + 1;
      eIdx[ii + 2] = base + 2;
      eIdx[ii + 3] = base + 2;
      eIdx[ii + 4] = base + 1;
      eIdx[ii + 5] = base + 3;
    }
  });
  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setIndex(new THREE.BufferAttribute(eIdx, 1));
  edgeGeo.setAttribute("position", new THREE.BufferAttribute(ePos, 3));
  edgeGeo.setAttribute("aOther", new THREE.BufferAttribute(eOther, 3));
  edgeGeo.setAttribute("aCorner", new THREE.BufferAttribute(eCorner, 2));
  edgeGeo.setAttribute("aColor", new THREE.BufferAttribute(eColor, 3));
  edgeGeo.setAttribute("aT", new THREE.BufferAttribute(eT, 1));
  edgeGeo.setAttribute("aAct", new THREE.BufferAttribute(eActV, 1));
  edgeGeo.setAttribute("aHead", new THREE.BufferAttribute(eHeadV, 1));
  edgeGeo.setAttribute("aHover", new THREE.BufferAttribute(eHoverV, 1));
  const edgeMat = new THREE.ShaderMaterial({
    uniforms: U,
    ...additive,
    side: THREE.DoubleSide,
    vertexShader: COMMON + /* glsl */ `
      uniform vec2 uViewport;
      attribute vec3 aOther;
      attribute vec2 aCorner;
      attribute float aT;
      attribute float aAct;
      attribute float aHead;
      attribute float aHover;
      attribute vec3 aColor;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vSide;
      varying float vHalfW;
      varying float vGlow;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec4 mvOther = modelViewMatrix * vec4(aOther, 1.0);
        vec4 clip = projectionMatrix * mv;
        vec4 clipOther = projectionMatrix * mvOther;

        float glow = 0.0;
        if (aHead >= 0.0) {
          float d = aHead - aT;
          glow = d >= 0.0 ? exp(-d * 6.0) : exp(d * 45.0);
        }
        float g = clamp(glow + aAct * 0.42 + aHover * 0.65 + scanGlow(position.y) * 0.35, 0.0, 1.0);

        vec2 vp = max(uViewport, vec2(1.0));
        vec2 ndc = clip.xy / max(clip.w, 0.0001);
        vec2 ndcOther = clipOther.xy / max(clipOther.w, 0.0001);
        vec2 deltaPx = (ndcOther - ndc) * 0.5 * vp * aCorner.x;
        float segLen = length(deltaPx);
        vec2 dir = segLen > 0.001 ? (deltaPx / segLen) : vec2(1.0, 0.0);
        vec2 perp = vec2(-dir.y, dir.x);

        // ~3px visual synapse core width (in CSS pixels; NDC offset scales automatically by DPR)
        float halfW = 2.45 + g * 0.85;
        clip.xy += ((perp * aCorner.y * halfW * 2.0) / vp) * clip.w;

        vSide = aCorner.y;
        vHalfW = halfW;
        vGlow = g;
        vColor = mix(aColor, vec3(1.0), g * 0.6);
        vAlpha = (0.34 + g * 0.66) * depthFade(mv, 0.32);
        gl_Position = clip;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uFlicker;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vSide;
      varying float vHalfW;
      varying float vGlow;
      void main() {
        float distPx = abs(vSide) * vHalfW;
        float coreRadius = 1.20 + vGlow * 0.35;
        float core = 1.0 - smoothstep(coreRadius - 0.48, coreRadius + 0.52, distPx);
        float edgeFade = 1.0 - smoothstep(0.72, 1.0, abs(vSide));
        float halo = exp(-distPx * distPx * 0.42) * (0.18 + vGlow * 0.36) * edgeFade;
        float a = vAlpha * clamp(core + halo, 0.0, 1.0) * uFlicker;
        if (a < 0.003) discard;
        gl_FragColor = vec4(vColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const edgeMesh = new THREE.Mesh(edgeGeo, edgeMat);
  edgeMesh.renderOrder = 2;
  spinner.add(edgeMesh);

  // Pre-filter nodes that have outgoing edges for ambient & scroll-triggered pulses
  const activeSources = [];
  const lowerSources = [];
  nodes.forEach((n, i) => {
    if (edgesFrom[i].length > 0) {
      activeSources.push(i);
      if (n.region !== "cortex" || n.pos.y < 0.25) lowerSources.push(i);
    }
  });

  // ------------------------------------------------------------------ signal pulses
  const POOL = 96;
  const pulses = Array.from({ length: POOL }, () => ({ on: false, edge: 0, t: 0, speed: 1, cascade: 0, ambient: false }));
  const pPos = new Float32Array(POOL * 3);
  const pAlpha = new Float32Array(POOL);
  const pulseGeo = new THREE.BufferGeometry();
  pulseGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
  pulseGeo.setAttribute("aAlpha", new THREE.BufferAttribute(pAlpha, 1));
  const pulseMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uColor: { value: PULSE_COLOR } },
    ...additive,
    vertexShader: COMMON + /* glsl */ `
      attribute float aAlpha;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vA = aAlpha * depthFade(mv, 0.4);
        gl_PointSize = aAlpha > 0.001 ? 0.27 * uScale / -mv.z : 0.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uFlicker;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = (smoothstep(0.35, 0.0, d) + exp(-d * d * 5.0) * 0.6) * vA * uFlicker;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const pulsePoints = new THREE.Points(pulseGeo, pulseMat);
  pulsePoints.frustumCulled = false;
  pulsePoints.renderOrder = 4;
  spinner.add(pulsePoints);

  // ------------------------------------------------------------------ click shockwaves
  const SHOCKS = 6;
  const sPos = new Float32Array(SHOCKS * 3);
  const sAge = new Float32Array(SHOCKS).fill(-1);
  const shockGeo = new THREE.BufferGeometry();
  shockGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
  shockGeo.setAttribute("aAge", new THREE.BufferAttribute(sAge, 1));
  const shockMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uColor: { value: PULSE_COLOR } },
    ...additive,
    vertexShader: COMMON + /* glsl */ `
      attribute float aAge;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vA = aAge < 0.0 ? 0.0 : 1.0 - aAge;
        gl_PointSize = aAge < 0.0 ? 0.0 : mix(0.22, 1.75, aAge) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float ring = smoothstep(0.1, 0.0, abs(d - 0.82)) + exp(-d * d * 8.0) * 0.25;
        float a = ring * vA * vA;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const shockPoints = new THREE.Points(shockGeo, shockMat);
  shockPoints.frustumCulled = false;
  shockPoints.renderOrder = 5;
  spinner.add(shockPoints);

  // ------------------------------------------------------------------ projector pad
  const padGeo = new THREE.CircleGeometry(BASE_R, 96);
  padGeo.rotateX(-Math.PI / 2);
  const padMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uColor: { value: BEAM_COLOR }, uR: { value: BASE_R } },
    ...additive,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vP;
      void main() {
        vP = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uR;
      uniform float uFlicker;
      varying vec3 vP;
      void main() {
        float r = length(vP.xz) / uR;
        float glow = pow(1.0 - r, 2.0) * 0.3;
        float ripple = pow(0.5 + 0.5 * sin(r * 26.0 - uTime * 1.8), 10.0) * 0.2 * (1.0 - r);
        float rim = smoothstep(0.03, 0.0, abs(r - 0.97)) * 0.55;
        gl_FragColor = vec4(uColor, (glow + ripple + rim) * uFlicker);
        #include <colorspace_fragment>
      }`,
  });
  const pad = new THREE.Mesh(padGeo, padMat);
  pad.position.y = BASE_Y;
  tilt.add(pad);

  // Rotating tick ring around the pad (turns counter to the brain for contrast)
  const tickPts = [];
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * TAU;
    const r1 = BASE_R * 1.02;
    const r2 = BASE_R * (i % 6 === 0 ? 1.1 : 1.05);
    tickPts.push(new THREE.Vector3(Math.cos(a) * r1, 0, Math.sin(a) * r1), new THREE.Vector3(Math.cos(a) * r2, 0, Math.sin(a) * r2));
  }
  const ticks = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(tickPts),
    new THREE.LineBasicMaterial({ color: BEAM_COLOR, opacity: 0.5, ...additive })
  );
  ticks.position.y = BASE_Y;
  tilt.add(ticks);
  const innerRingPts = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * TAU;
    innerRingPts.push(new THREE.Vector3(Math.cos(a) * BASE_R * 0.6, 0, Math.sin(a) * BASE_R * 0.6));
  }
  const innerRing = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(innerRingPts),
    new THREE.LineBasicMaterial({ color: BEAM_COLOR, opacity: 0.35, ...additive })
  );
  innerRing.position.y = BASE_Y;
  tilt.add(innerRing);

  // ------------------------------------------------------------------ light beam
  const BEAM_TOP = TOP_Y + 0.42;
  const beamGeo = new THREE.CylinderGeometry(1.16, BASE_R * 0.92, BEAM_TOP - BASE_Y, 64, 1, true);
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uColor: { value: BEAM_COLOR } },
    ...additive,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying float vH;
      varying float vRim;
      void main() {
        vH = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vRim = 1.0 - abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uFlicker;
      varying float vH;
      varying float vRim;
      void main() {
        float fall = pow(1.0 - vH, 1.6);
        float bands = 0.75 + 0.25 * sin(vH * 60.0 - uTime * 2.5);
        float a = (0.035 + pow(vRim, 2.5) * 0.2) * fall * bands * uFlicker;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.y = (BASE_Y + BEAM_TOP) / 2;
  beam.renderOrder = 0;
  tilt.add(beam);

  // ------------------------------------------------------------------ rising particles
  const DUST = 96;
  const dustSeed = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    dustSeed[i * 3] = rand() * TAU;
    dustSeed[i * 3 + 1] = rand();
    dustSeed[i * 3 + 2] = rand();
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
  dustGeo.setAttribute("aSeed", new THREE.BufferAttribute(dustSeed, 3));
  const dustMat = new THREE.ShaderMaterial({
    uniforms: {
      ...U,
      uColor: { value: PALETTE[2] },
      uYBase: { value: BASE_Y },
      uH: { value: BEAM_TOP - BASE_Y },
      uRBottom: { value: BASE_R * 0.88 },
      uRTop: { value: 1.12 },
    },
    ...additive,
    vertexShader: COMMON + /* glsl */ `
      attribute vec3 aSeed;
      uniform float uYBase;
      uniform float uH;
      uniform float uRBottom;
      uniform float uRTop;
      varying float vA;
      void main() {
        float speed = 0.12 + aSeed.z * 0.2;
        float h = fract(aSeed.z * 7.13 + uTime * speed / uH);
        float r = mix(uRBottom, uRTop, h) * sqrt(aSeed.y);
        float ang = aSeed.x + uTime * 0.12 + h * 1.5;
        vec4 mv = modelViewMatrix * vec4(cos(ang) * r, uYBase + h * uH, sin(ang) * r, 1.0);
        vA = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.6, 1.0, h)) * depthFade(mv, 0.35);
        gl_PointSize = (0.042 + aSeed.z * 0.05) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uFlicker;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-d * d * 4.0) * vA * 0.7 * uFlicker;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  tilt.add(dust);

  // ------------------------------------------------------------------ inference scan ring
  const scanGeo = new THREE.RingGeometry(0.975, 1.0, 128);
  scanGeo.rotateX(-Math.PI / 2);
  const scanMat = new THREE.MeshBasicMaterial({ color: PULSE_COLOR, opacity: 0, side: THREE.DoubleSide, ...additive });
  const scanRing = new THREE.Mesh(scanGeo, scanMat);
  scanRing.visible = false;
  tilt.add(scanRing);

  // ------------------------------------------------------------------ fit camera to bounds
  // Sample the 360-degree revolved silhouette of the sculpted Fresnel brain shell, every
  // neuron, synapse ribbon curve, and projector pad + tick ring, then fit the camera directly
  // against the panel's curved 48% elliptical top arch, side margins, and bottom caption area.
  const fitPts = [];
  const ringSample = (r, y, steps = 32) => {
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * TAU;
      fitPts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
  };
  // Envelope of the sculpted Fresnel brain contour shell across height slices
  const SHELL_FIT_BINS = 36;
  const shellFitR = new Float32Array(SHELL_FIT_BINS);
  for (let i = 0; i < shellPos.length; i += 3) {
    const y = shellPos[i + 1];
    const r = Math.hypot(shellPos[i], shellPos[i + 2]) + 0.12;
    const b = clamp(Math.round(((y - MIN_Y) / Math.max(1e-4, MAX_Y - MIN_Y)) * (SHELL_FIT_BINS - 1)), 0, SHELL_FIT_BINS - 1);
    if (r > shellFitR[b]) shellFitR[b] = r;
  }
  for (let b = 0; b < SHELL_FIT_BINS; b++) {
    if (shellFitR[b] <= 0) continue;
    const y = MIN_Y + (b / (SHELL_FIT_BINS - 1)) * (MAX_Y - MIN_Y);
    ringSample(shellFitR[b], y, 24);
    if (b >= SHELL_FIT_BINS - 3) ringSample(shellFitR[b], y + 0.14, 24);
  }
  for (const n of nodes) {
    const r = Math.hypot(n.pos.x, n.pos.z) + 0.25;
    ringSample(r, n.pos.y, 24);
    if (n.pos.y > MAX_Y - 0.35) ringSample(r, n.pos.y + 0.18, 24);
  }
  for (const e of edges) {
    for (const t of [0.25, 0.5, 0.75]) {
      edgePoint(e, t, tmpV);
      ringSample(Math.hypot(tmpV.x, tmpV.z) + 0.22, tmpV.y, 12);
    }
  }
  ringSample(BASE_R * 1.12, BASE_Y, 32);
  ringSample(BASE_R * 1.12, BASE_Y - 0.07, 32);

  const tiltBase = new THREE.Matrix4().makeRotationX(BASE_TILT);
  const tiltLo = new THREE.Matrix4().makeRotationX(BASE_TILT - 0.08);
  const tiltHi = new THREE.Matrix4().makeRotationX(BASE_TILT + 0.10);
  const tiltedPts = [];
  for (const p of fitPts) {
    tiltedPts.push(
      p.clone().applyMatrix4(tiltBase),
      p.clone().applyMatrix4(tiltLo),
      p.clone().applyMatrix4(tiltHi)
    );
  }
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  let viewW = 0, viewH = 0;

  function layout() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    viewW = w;
    viewH = h;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);

    const aspect = w / h;
    camera.clearViewOffset();
    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    const rx = ARCH_FRAC * w;
    const ry = ARCH_FRAC * h;
    const sidePad = Math.max(26, w * 0.062);
    const topPad = Math.max(34, h * 0.06);
    const bottomPad = RESERVE_BOTTOM;
    const rxSafe = Math.max(20, rx - sidePad);
    const rySafe = Math.max(20, ry - topPad);

    const fits = (d, cyVal) => {
      const invTan = 1 / tanHalf;
      const invTanAspect = invTan / aspect;
      for (let i = 0; i < tiltedPts.length; i++) {
        const p = tiltedPts[i];
        const depth = d - p.z;
        if (depth < 0.5) return false;
        const ndcX = (p.x * invTanAspect) / depth;
        const ndcY = ((p.y - cyVal) * invTan) / depth;
        const px = (ndcX * 0.5 + 0.5) * w;
        const py = (0.5 - ndcY * 0.5) * h;
        if (px < sidePad || px > w - sidePad) return false;
        if (py < topPad || py > h - bottomPad) return false;
        if (py < ry) {
          const dx = px < rx ? rx - px : px > w - rx ? px - (w - rx) : 0;
          const nx = dx / rxSafe;
          const ny = (ry - py) / rySafe;
          if (nx * nx + ny * ny > 1) return false;
        }
      }
      return true;
    };

    const search = (cyVal) => {
      let lo = 3, hi = 120;
      for (let i = 0; i < 24; i++) {
        const m = (lo + hi) / 2;
        if (fits(m, cyVal)) hi = m; else lo = m;
      }
      return hi;
    };

    const candidates = [];
    let minD = Infinity;
    for (let s = 0; s <= 18; s++) {
      const c = -0.65 + (s / 18) * 0.90;
      const d = search(c);
      candidates.push({ cy: c, d });
      if (d < minD) minD = d;
    }

    const targetMidPy = (topPad + (h - bottomPad)) * 0.5 + 10;
    let bestCy = candidates[0].cy;
    let dist = candidates[0].d;
    let bestMidErr = Infinity;
    for (const cand of candidates) {
      if (cand.d > minD * 1.02) continue;
      let minPy = Infinity, maxPy = -Infinity;
      for (let i = 0; i < tiltedPts.length; i += 3) {
        const p = tiltedPts[i];
        const ndcY = (p.y - cand.cy) / ((cand.d - p.z) * tanHalf);
        const py = (0.5 - ndcY * 0.5) * h;
        if (py < minPy) minPy = py;
        if (py > maxPy) maxPy = py;
      }
      const err = Math.abs((minPy + maxPy) * 0.5 - targetMidPy);
      if (err < bestMidErr) {
        bestMidErr = err;
        bestCy = cand.cy;
        dist = cand.d;
      }
    }

    camera.position.set(0, bestCy, dist);
    camera.lookAt(0, bestCy, 0);
    camera.updateMatrixWorld();
    U.uViewport.value.set(w, h);
    U.uCamDist.value = dist;
    U.uScale.value = (h * dpr) / (2 * tanHalf);
    renderer.render(scene, camera);
  }

  // ------------------------------------------------------------------ simulation
  let elapsed = 0;
  let shaderTime = 0;
  let vel = motionOK() ? BASE_SPIN : 0;
  let activePulses = 0;
  let hovered = -1;
  let wave = null;
  let nextWave = 2.2;
  let nextGlitch = 7;
  let glitchUntil = 0;
  let glitching = false;
  const parallax = { x: 0, y: 0 };
  const pointer = { x: 0, y: 0, inside: false, type: "mouse" };
  const DEFAULT_HERO_SCROLL = { progress: 0, velocity: 0, direction: 1, isActive: false };
  let heroScroll = { ...DEFAULT_HERO_SCROLL };
  let lastScrollProg = 0;
  let unsubscribeHeroScroll = null;
  const setHeroScroll = (state) => {
    if (!state || typeof state !== "object") {
      heroScroll = { ...DEFAULT_HERO_SCROLL };
      return;
    }
    heroScroll = {
      progress: Number.isFinite(state.progress) ? clamp(state.progress, 0, 1) : 0,
      velocity: Number.isFinite(state.velocity) ? state.velocity : 0,
      direction: state.direction === -1 ? -1 : 1,
      isActive: Boolean(state.isActive),
    };
  };

  function spawn(edge, speed, cascade = 0, ambient = false) {
    const p = pulses.find((q) => !q.on);
    if (!p) return;
    p.on = true; p.edge = edge; p.t = 0; p.speed = speed; p.cascade = cascade; p.ambient = ambient;
    edgeHead[edge] = Math.max(edgeHead[edge], 0);
  }

  function arrive(p) {
    const e = edges[p.edge];
    nodeAct[e.b] = Math.max(nodeAct[e.b], 1);
    edgeAct[p.edge] = 1;
    edgeHead[p.edge] = -1;
    const out = edgesFrom[e.b];
    p.on = false;
    if (p.cascade > 0 && out.length) {
      out.slice().sort(() => Math.random() - 0.5).slice(0, 2).forEach((id) => spawn(id, p.speed, p.cascade - 1));
    } else if (p.ambient && out.length && motionOK() && Math.random() < 0.78) {
      spawn(pick(out), p.speed, 0, true);
    }
  }

  function updatePulses(dt) {
    activePulses = 0;
    let ambient = 0;
    for (let i = 0; i < POOL; i++) {
      const p = pulses[i];
      if (p.on) {
        p.t += p.speed * dt;
        if (p.t >= 1) arrive(p);
      }
      if (p.on) {
        activePulses++;
        if (p.ambient) ambient++;
        edgeHead[p.edge] = Math.max(edgeHead[p.edge], p.t);
        edgePoint(edges[p.edge], p.t, tmpV).toArray(pPos, i * 3);
        pAlpha[i] = Math.min(1, p.t * 8);
      } else {
        pAlpha[i] = 0;
      }
    }
    // Keep a handful of ambient neural signals flowing upward and across hemispheres
    if (motionOK() && ambient < 6 && Math.random() < dt * 2.8) {
      const src = Math.random() < 0.65 && lowerSources.length ? pick(lowerSources) : pick(activeSources);
      spawn(pick(edgesFrom[src]), 0.55 + Math.random() * 0.4, 0, true);
    }
    pulseGeo.attributes.position.needsUpdate = true;
    pulseGeo.attributes.aAlpha.needsUpdate = true;
  }

  function runInference() {
    wave = { t: 0, dur: 2.6, fired: new Uint8Array(nodes.length) };
    nextWave = elapsed + 11;
    wake();
  }

  const WAVE_FROM = MIN_Y - 0.35;
  const WAVE_TO = MAX_Y + 0.35;
  function updateWave(dt) {
    if (!wave) {
      U.uScanY.value = 99;
      scanRing.visible = false;
      return;
    }
    wave.t += dt;
    const p = Math.min(1, wave.t / wave.dur);
    const y = WAVE_FROM + (WAVE_TO - WAVE_FROM) * p;
    U.uScanY.value = y;
    scanRing.visible = true;
    scanRing.position.y = y;
    scanRing.scale.setScalar(radiusAt(y) * 1.12 + 0.16);
    scanMat.opacity = 0.6 * Math.sin(Math.PI * p);
    for (let i = 0; i < nodes.length; i++) {
      if (wave.fired[i] || y < nodes[i].pos.y) continue;
      wave.fired[i] = 1;
      nodeAct[i] = Math.max(nodeAct[i], 1);
      for (const e of edgesFrom[i]) {
        if (Math.random() < 0.38) spawn(e, 1.35 + Math.random() * 0.35);
      }
    }
    if (p >= 1) wave = null;
  }

  function shock(pos) {
    let i = sAge.findIndex((a) => a < 0);
    if (i < 0) i = 0;
    pos.toArray(sPos, i * 3);
    sAge[i] = 0;
    shockGeo.attributes.position.needsUpdate = true;
  }

  function fire(n) {
    nodeAct[n] = 1.4;
    shock(nodes[n].pos);
    for (const e of edgesFrom[n]) spawn(e, 1.5, 3);
    wake();
  }

  const fillEdge = (arr, e, v) => arr.fill(v, e * VPE, (e + 1) * VPE);
  function setHover(n) {
    if (n === hovered) return;
    const prev = hovered;
    hovered = n;
    if (prev >= 0) {
      nHover[prev] = 0;
      for (const e of edgesFrom[prev].concat(edgesTo[prev])) fillEdge(eHoverV, e, 0);
    }
    if (n >= 0) {
      nHover[n] = 1;
      for (const e of edgesFrom[n].concat(edgesTo[n])) fillEdge(eHoverV, e, 1);
    }
    nodeGeo.attributes.aHover.needsUpdate = true;
    edgeGeo.attributes.aHover.needsUpdate = true;
    container.classList.toggle("is-over-node", n >= 0);
    if (!running) renderer.render(scene, camera);
  }

  // Screen-space picking of the neuron nearest to the pointer
  function pickNode(px, py, threshold) {
    let best = -1;
    let bestD = threshold * threshold;
    for (let i = 0; i < nodes.length; i++) {
      tmpV.copy(nodes[i].pos).applyMatrix4(spinner.matrixWorld).project(camera);
      const dx = ((tmpV.x + 1) / 2) * viewW - px;
      const dy = ((1 - tmpV.y) / 2) * viewH - py;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  // ------------------------------------------------------------------ frame loop
  const clock = new THREE.Clock();
  function frame() {
    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;
    const allowMotion = motionOK();
    if (allowMotion) shaderTime += dt;
    U.uTime.value = shaderTime;

    const dProg = heroScroll.progress - lastScrollProg;
    lastScrollProg = heroScroll.progress;

    // Spin: drag inertia relaxes back to the slow clockwise rotation;
    // scroll progress adds a non-interfering spin delta without overwriting vel
    if (!dragging) {
      spinner.rotation.y += vel * dt - (allowMotion ? dProg * 0.35 : 0);
      vel += ((allowMotion ? BASE_SPIN : 0) - vel) * (1 - Math.exp(-dt * 1.2));
    }
    if (allowMotion) {
      const k = 1 - Math.exp(-dt * 2.5);
      const scrollTilt = heroScroll.progress * 0.14;
      tilt.rotation.x += (BASE_TILT + scrollTilt - parallax.y * 0.12 - tilt.rotation.x) * k;
      tilt.rotation.z += (-parallax.x * 0.07 - tilt.rotation.z) * k;
      tilt.position.y += (-heroScroll.progress * 0.12 - tilt.position.y) * k;
      ticks.rotation.y += 0.06 * dt;
      innerRing.rotation.y -= 0.03 * dt;
      if (Math.abs(dProg) > 0.012 && activePulses < 12) {
        const targetY = MIN_Y + heroScroll.progress * (MAX_Y - MIN_Y);
        const band = activeSources.filter((i) => Math.abs(nodes[i].pos.y - targetY) < 0.45);
        const n = band.length ? pick(band) : pick(activeSources);
        const out = edgesFrom[n];
        if (out.length) {
          nodeAct[n] = Math.max(nodeAct[n], 0.55);
          spawn(pick(out), 0.65 + Math.random() * 0.35, 0, true);
        }
      }
      if (!wave && elapsed > nextWave) runInference();
    } else {
      tilt.position.y = 0;
      tilt.rotation.x = BASE_TILT;
      tilt.rotation.z = 0;
    }

    updateWave(dt);
    updatePulses(dt);

    // Decay activations and push them to the GPU
    let maxAct = 0;
    for (let i = 0; i < nodes.length; i++) {
      nodeAct[i] = Math.max(0, nodeAct[i] - dt * 1.6);
      maxAct = Math.max(maxAct, nodeAct[i]);
    }
    for (let e = 0; e < edges.length; e++) {
      edgeAct[e] = Math.max(0, edgeAct[e] - dt * 1.1);
      maxAct = Math.max(maxAct, edgeAct[e]);
      eActV.fill(edgeAct[e], e * VPE, (e + 1) * VPE);
      eHeadV.fill(edgeHead[e], e * VPE, (e + 1) * VPE);
    }
    nodeGeo.attributes.aAct.needsUpdate = true;
    edgeGeo.attributes.aAct.needsUpdate = true;
    edgeGeo.attributes.aHead.needsUpdate = true;

    let shocking = false;
    for (let i = 0; i < SHOCKS; i++) {
      if (sAge[i] < 0) continue;
      sAge[i] += dt / 0.9;
      if (sAge[i] > 1) sAge[i] = -1;
      else shocking = true;
    }
    shockGeo.attributes.aAge.needsUpdate = true;

    // Hologram flicker + occasional glitch
    let flick = 1;
    if (motionOK()) {
      flick = 0.95 + 0.05 * Math.sin(elapsed * 2.3);
      if (elapsed > nextGlitch) {
        glitchUntil = elapsed + 0.18;
        nextGlitch = elapsed + 6 + Math.random() * 6;
      }
      if (elapsed < glitchUntil) {
        flick *= 0.55 + Math.random() * 0.45;
        canvas.style.transform = `translateX(${((Math.random() - 0.5) * 4).toFixed(1)}px)`;
        glitching = true;
      } else if (glitching) {
        canvas.style.transform = "";
        glitching = false;
      }
    }
    U.uFlicker.value = flick;

    renderer.render(scene, camera);

    if (pointer.inside && pointer.type === "mouse" && !dragging) setHover(pickNode(pointer.x, pointer.y, 22));

    // With reduced motion, only animate while something user-triggered is happening
    if (!motionOK() && !dragging && !wave && !shocking && activePulses === 0 && Math.abs(vel) < 0.002 && maxAct < 0.01) {
      stopLoop();
    }
  }

  let onScreen = true;
  let running = false;
  const shouldRun = () => onScreen && !document.hidden;
  function startLoop() {
    if (running || !shouldRun()) return;
    running = true;
    clock.getDelta(); // don't jump after a pause
    lastScrollProg = heroScroll.progress;
    renderer.setAnimationLoop(frame);
  }
  function stopLoop() {
    if (!running) return;
    running = false;
    renderer.setAnimationLoop(null);
  }
  function refreshLoop() {
    if (!shouldRun()) return stopLoop();
    if (motionOK()) startLoop();
    else {
      vel = 0;
      tilt.position.y = 0;
      tilt.rotation.x = BASE_TILT;
      tilt.rotation.z = 0;
      lastScrollProg = heroScroll.progress;
      renderer.render(scene, camera);
    }
  }
  const wake = () => startLoop();

  // ------------------------------------------------------------------ interaction
  let dragging = false;
  let dragDist = 0;
  let lastX = 0;
  let lastT = 0;
  const setPointer = (e) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = e.clientX - r.left;
    pointer.y = e.clientY - r.top;
    pointer.type = e.pointerType;
    container.style.setProperty("--mx", `${pointer.x}px`);
    container.style.setProperty("--my", `${pointer.y}px`);
  };

  canvas.addEventListener("pointerdown", (e) => {
    setPointer(e);
    dragging = true;
    dragDist = 0;
    lastX = e.clientX;
    lastT = performance.now();
    canvas.setPointerCapture(e.pointerId);
    container.classList.add("is-dragging");
    wake();
  });
  canvas.addEventListener("pointermove", (e) => {
    setPointer(e);
    pointer.inside = true;
    if (!dragging) {
      if (e.pointerType === "mouse") setHover(pickNode(pointer.x, pointer.y, 22));
      return;
    }
    const now = performance.now();
    const dx = e.clientX - lastX;
    const dt = Math.max(1, now - lastT) / 1000;
    lastX = e.clientX;
    lastT = now;
    dragDist += Math.abs(dx);
    const dAng = dx * 0.0085;
    spinner.rotation.y += dAng;
    vel += (dAng / dt - vel) * 0.5;
    if (dragDist > 6) setHover(-1);
    if (!running) renderer.render(scene, camera);
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    container.classList.remove("is-dragging");
    if (performance.now() - lastT > 90) vel = 0; // released without flinging
    vel = clamp(vel, -6, 6);
    if (e.type === "pointerup" && dragDist < 6) {
      const n = pickNode(pointer.x, pointer.y, e.pointerType === "mouse" ? 22 : 30);
      if (n >= 0) fire(n);
      else runInference();
    }
    wake();
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("pointerleave", () => {
    pointer.inside = false;
    if (!dragging) setHover(-1);
  });

  // Gentle parallax: the hologram leans toward the mouse anywhere on the page
  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse") return;
      const r = container.getBoundingClientRect();
      parallax.x = clamp((e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2), -1, 1);
      parallax.y = clamp((e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2), -1, 1);
    },
    { passive: true }
  );

  // ------------------------------------------------------------------ lifecycle
  new ResizeObserver(layout).observe(container);
  layout();

  // Subscribe to GSAP ScrollTrigger hero progress without waking an off-screen or reduced-motion loop
  const connectHeroScroll = () => {
    if (unsubscribeHeroScroll || typeof window.PortfolioMotion?.subscribeHeroScroll !== "function") return;
    unsubscribeHeroScroll = window.PortfolioMotion.subscribeHeroScroll(setHeroScroll);
    lastScrollProg = heroScroll.progress;
  };
  connectHeroScroll();
  if (!unsubscribeHeroScroll && document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", connectHeroScroll, { once: true });
  }

  // Pause rendering when the hero is off-screen or the tab is hidden
  if ("contentVisibility" in document.documentElement.style) {
    container.addEventListener("contentvisibilityautostatechange", (e) => {
      onScreen = !e.skipped;
      refreshLoop();
    });
  } else {
    new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.isIntersecting;
        refreshLoop();
      },
      { rootMargin: "200px" }
    ).observe(container);
  }
  document.addEventListener("visibilitychange", refreshLoop);
  reducedMotion.addEventListener("change", refreshLoop);

  container.classList.add("holo-ready");
  refreshLoop();
})();
