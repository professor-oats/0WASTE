// =====================================================================
//  MOZZARELLA MAN & MOZZARELLA WOMAN — BONUS STAGES + RACING
//  A DOS-style pseudo-3D game. Everything is generated in this file:
//  a software polygon rasterizer (ordered-dither shading, contact
//  shadows, camera roll) drawing into a 320x200 framebuffer, pixel
//  sprites, a bitmap font and four chiptune tracks. No libraries.
// =====================================================================
(() => {
  "use strict";

  // ---------- Screen & software framebuffer ----------
  const W = 320, H = 200, VH = 184;        // VH = 3D viewport height (status bar below)
  const CX = W / 2, CY = VH / 2, BASE_FOC = 190;
  const canvas = document.getElementById("screen");
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(W, H);
  const buf = new Uint32Array(img.data.buffer);

  // ---------- Tunables ----------
  const WALL_H = 0.7, PR = 0.3, VIEW = 15, FOG_NEAR = 6, NEAR = 0.06;
  const CAM_DIST = 1.9, CAM_H = 1.25, CAM_PITCH = 0.22;
  const CRUISE = 3.4, SPRINT = 5.4, CRAWL = 1.2, BOOST = 8.5, ACCEL = 7;
  const JUMP_V = 5.6, ROLL_JUMP_V = 6.6, GRAVITY = 17, HURDLE_H = 0.45;
  const TT_SPIN = 2.0, SPIN_ROLL = 3.4;
  const DOUBLE_TAP = 0.3, SUN_BEARING = 2.4;
  const LIGHT = norm3(0.45, 0.85, -0.3);
  const SAVE_KEY = "mozzman-save";

  // ---------- Heroes ----------
  const HERO_ORDER = ["man", "woman", "baby"];
  const HERO_DEF = {
    man: { first: "MOZZARELLA", last: "MAN", cape: ["r", "R"], band: "bandana", boots: ["c", "C"], speed: 1, roll: 8.4, turn: 2.6, rollTurn: 1.9, kart: "#d6332b", stats: { SPEED: 3, ROLL: 5, TURN: 3 } },
    woman: { first: "MOZZARELLA", last: "WOMAN", cape: ["g", "G"], band: "bow", boots: ["r", "R"], speed: 1, roll: 7.8, turn: 3.0, rollTurn: 2.35, kart: "#49b043", stats: { SPEED: 3, ROLL: 4, TURN: 5 } },
    baby: { first: "THE CUTE", last: "BABYRELLA", cape: ["b", "B"], band: "sprout", boots: ["p", "p"], baby: true, energy: true, speed: 1.3, roll: 10.2, turn: 2.9, rollTurn: 2.2, kart: "#8fd3ff", stats: { SPEED: 5, ROLL: 5, TURN: 4 } },
  };
  // ---------- Levels ----------
  // Each character is a 2x2 block of world tiles.
  // #=wall  .=floor  o=gem  B=bumper  >=boost pad  T=clock (+10s)  S=start (facing east)  E=exit star
  // H=hurdle (jump it)  @=turntable (spins you)  ~=spin lane (the world barrel-rolls)
  const LEVELS = [
    { name: "COUNTERTOP", tag: "CLASSIC", theme: "kitchen", song: "caprese", time: 75, need: 10, map: [
      "#############",
      "#S..o..o..o.#",
      "#.###.#.###.#",
      "#o#.o.#.o.#o#",
      "#.#.#####.#.#",
      "#...o.B.o...#",
      "#.###.#.###.#",
      "#o..#>o.#..o#",
      "#.T.#.E.#.o.#",
      "#############"] },
    { name: "PEPPER ALLEY", tag: "CLASSIC", theme: "kitchen", song: "caprese", time: 80, need: 10, map: [
      "###############",
      "#S....o...o...#",
      "#.#.#####.###.#",
      "#o#...B...#o#.#",
      "#.###.#.#.#.#o#",
      "#..o..#>#..o..#",
      "###.###.###.#.#",
      "#o..#.o.B.#.#.#",
      "#.#.#.###.#T#o#",
      "#o#...>..o..#E#",
      "###############"] },
    { name: "THE BIG CHEESE", tag: "CLASSIC", theme: "kitchen", song: "caprese", time: 95, need: 14, map: [
      "#################",
      "#S.o.o.o.#o.o.o.#",
      "#.#######.#####.#",
      "#o#..B..#.#>..#.#",
      "#.#.###.#...#.#o#",
      "#o..#o#.###.#...#",
      "###.#.#...#.###.#",
      "#o..#.###.#.#o..#",
      "#.###...B.#.#.###",
      "#.#o..#.#.#...#E#",
      "#o..#.o.#T..o...#",
      "#################"] },
    { name: "CRUST HIGHWAY", tag: "SPEED", theme: "kitchen", song: "overdrive", time: 100, need: 26, map: [
      "#########################",
      "#S.o..o..o..o..o..o..o..#",
      "#.#####################.#",
      "#o#.......o.....o.....#o#",
      "#.#.#################.#.#",
      "#o#.#o..o..o..o..o..#.#o#",
      "#.#.#.#############.#.#.#",
      "#o.........T............#",
      "#.#.#.#############.#.#.#",
      "#o#.#.....o..B..o...#.#o#",
      "#.#.#################.#.#",
      "#o#....H....H....H...>#o#",
      "#.#####################.#",
      "#..o..o..o..o..E..o..o..#",
      "#########################"] },
    { name: "FROSTY FEAST", tag: "CHRISTMAS", theme: "xmas", song: "xmas", time: 85, need: 18, map: [
      "#######################",
      "#S..o...o...o...o...o.#",
      "#.###.#####.#####.###.#",
      "#.#o#.#o..#.#..o#.#o#.#",
      "#.#.#.#.#.#.#.#.#.#.#.#",
      "#o..B...#.o.o.#...B..o#",
      "#####.#####.#####.#####",
      "#o..>...H...T...H...>.#",
      "#.#################.#.#",
      "#.o..o..o..E..o..o..o.#",
      "#######################"] },
    { name: "OVEN RUN", tag: "SPEED", theme: "oven", song: "overdrive", time: 95, need: 12, map: [
      "#########################",
      "#S...H..o...H...o...H..o#",
      "######################..#",
      "#o......o...>...o.......#",
      "#..######################",
      "#...o.......o...B...o...#",
      "######################..#",
      "#T......o...>...o.......#",
      "#..######################",
      "#...o...B...o.......o..E#",
      "#########################"] },
    { name: "HAUNTED PANTRY", tag: "HALLOWEEN", theme: "halloween", song: "halloween", time: 95, need: 11, map: [
      "#####################",
      "#S.o...#.o.o.#...o..#",
      "#.###.##.###.##.###.#",
      "#.#o....B...B....o#.#",
      "#.#.#####.#.#####.#.#",
      "#o..#..o..#..o..#..o#",
      "###.#.#####.###.#.###",
      "#o..H.#..T..#...H...#",
      "#.###.#.###.#.#####.#",
      "#.#o..B.....B..o.#E.#",
      "#####################"] },
    { name: "SPIN CYCLE", tag: "SPIN", theme: "candy", song: "caprese", time: 0, need: 0, map: [
      "#######################",
      "#S..o..~~~~~~~..o..@..#",
      "#.#####.#####.#####.#.#",
      "#.#o.@..#o.o#..@.o#.#.#",
      "#.#.###.#.#.#.###.#.#o#",
      "#o..#o..~~~~~..o#.....#",
      "###.#.#####.#####.###.#",
      "#o..H..o..@..o..H..o..#",
      "#.###################.#",
      "#..~~~~~~~~~~~~~~..E..#",
      "#######################"] },
    { name: "HURDLE HOP", tag: "JUMP", theme: "kitchen", song: "overdrive", time: 0, need: 0, map: [
      "#########################",
      "#S..o..H..o..H..o..H..o.#",
      "######################..#",
      "#.o..H..o..H..>..H..o...#",
      "#..######################",
      "#...o..H..@..H..o..H..o.#",
      "######################..#",
      "#E..o..H..o..H..o..H..o.#",
      "#########################"] },
    { name: "GRAND PIZZERIA", tag: "SPEED", theme: "kitchen", song: "overdrive", time: 125, need: 22, map: [
      "###########################",
      "#S.o..o..o..o..o..o..o..o.#",
      "#.#######.#######.#######.#",
      "#.#o..B..o#..>..#o..B..o#.#",
      "#.#.#####.#.###.#.#####.#.#",
      "#o#.#o..T.#.#E#.#.o..o#.#o#",
      "#.#.#####.#.#.#.#.#####.#.#",
      "#.#o..B..o#.#.#.#o..B..o#.#",
      "#.#######.###.###.#######.#",
      "#o.....o..H..>..H..o.....o#",
      "###########################"] },
    { name: "ICE RINK RUSH", tag: "ICE", theme: "ice", song: "xmas", time: 0, need: 0, map: [
      "#######################",
      "#S.o...o...o...o...o..#",
      "#.....................#",
      "#..###..#######..###..#",
      "#o.#o...#o...o#...o#.o#",
      "#..###..###.###..###..#",
      "#.........>...........#",
      "#o..##..o.....o..##..o#",
      "#...##...........##...#",
      "#.o.....o..E..o.....o.#",
      "#######################"] },
    { name: "LAVA LOOP", tag: "LAVA", theme: "lava", song: "overdrive", time: 0, need: 0, map: [
      "#########################",
      "#S..o...o...o...o...o...#",
      "#.##########.##########.#",
      "#o#...................#o#",
      "#.#.o..H..o..@..o..H..#.#",
      "#o#...................#o#",
      "#.##########.##########.#",
      "#...o...o..>o...o...o..E#",
      "#########################"] },
    { name: "NEON NIGHTS", tag: "NEON", theme: "neon", song: "dream", time: 0, need: 0, map: [
      "#######################",
      "#S..~~~~~~~..o..@..o..#",
      "#.###########.#######.#",
      "#o..@..o..~~~~~~~..o..#",
      "#.#######.###########.#",
      "#o..~~~~~~~..o..@..o..#",
      "#.###########.#######.#",
      "#o..@..o..~~~~~~~..o.E#",
      "#######################"] },
    { name: "AURORA ALLEY", tag: "ICE", theme: "ice", song: "caprese", time: 0, need: 0, map: [
      "#########################",
      "#S..o..>..o..H..o..o..o.#",
      "######################..#",
      "#..o..o..@..o..H..o..o..#",
      "#..######################",
      "#..o..H..o..>..o..o..@..#",
      "######################..#",
      "#E..o..o..H..o..o..>..o.#",
      "#########################"] },
    { name: "MOLTEN MAZE", tag: "LAVA", theme: "lava", song: "overdrive", time: 0, need: 0, map: [
      "###########################",
      "#S..o..o..H..o..o..H..o..o#",
      "#.#####.#########.#######.#",
      "#.#o..#.#o..@..o#.#..o..#.#",
      "#.#.#.#.#.#####.#.#.###.#.#",
      "#o..#..~~~~~~~~~~~~~..#...#",
      "#.###.#.#.#####.#.#.#.###.#",
      "#.#..o#.#o..@..o#.#o..o#..#",
      "#.#.###.#########.#####.#.#",
      "#o..>..o..o..H..o..o..>..E#",
      "###########################"] },
  ];
  const TUNING = { 7: [95, 11], 8: [80, 12], 10: [80, 16], 11: [85, 14], 12: [58, 9], 13: [80, 16], 14: [110, 18] };   // [seconds, gems] for the newest stages
  for (const i in TUNING) { LEVELS[i].time = TUNING[i][0]; LEVELS[i].need = TUNING[i][1]; }
  LEVELS.forEach((l) => { l.angle = Math.PI / 2; });


  // ---------- Race track definitions ----------
  // Section kinds: 0 rainbow ribbon, 1 mine tunnel, 2 ship flight (Claude's Comet Run), 3 open-air plank track
  const K_RAINBOW = 0, K_MINE = 1, K_SHIP = 2, K_OPEN = 3, K_ICE = 4, K_TUBE = 5, K_LAVA = 6;
  const TUBE_R = 4.2, WARP_JUMP = 34;
  const TRACK_DEFS = [
    {
      id: "rainbow", name: "RAINBOW RALLY", sub: "A RAINBOW RIBBON ACROSS DEEP SPACE", theme: "space", song: "overdrive", tip: "LET GO OF SPACE FOR A SLIDE BOOST", speed: 1, gap: true, laps: 3, base: K_RAINBOW, sections: [], seed: 3,
      ctrl: [[0, 0, 0], [50, 0, -5], [90, 3, 10], [110, 8, 45], [95, 12, 80], [60, 12, 90], [40, 6, 70], [20, 2, 85], [-10, 0, 110], [-50, 4, 100], [-70, 10, 70], [-60, 6, 30], [-35, 0, 5]],
    },
    {
      id: "mine", name: "DEEP MINE COMET RUN", sub: "DOWN THE MINES, THEN BLAST OFF AS A SHIP", theme: "mine", song: "overdrive", credit: "COMET RUN BY CLAUDE", tip: "SHIP: UP/DN ALT  2X L/R BARREL ROLL", speed: 1.5, gap: false, laps: 3, base: K_MINE, seed: 11,
      sections: [[7, 14, K_SHIP], [14, 17, K_OPEN]],
      ctrl: [[0, 0, 0], [40, -2, 0], [70, -8, 15], [80, -14, 45], [60, -20, 70], [30, -26, 75], [10, -30, 100], [20, -34, 135],
        [60, -28, 165], [110, -16, 175], [150, -4, 150], [165, 6, 105], [150, 10, 55], [115, 8, 20], [75, 4, -25], [30, 2, -30], [-5, 0, -15]],
    },
    {
      id: "glacier", name: "GLACIER CORKSCREW", sub: "SLIPPERY ICE + A TWISTING ICE TUBE", theme: "glacier", song: "xmas", speed: 1.6, gap: false, laps: 3, base: K_ICE, seed: 23,
      credit: "CORKSCREW TUBE BY CLAUDE", tip: "ICE SLIDES  TUBE: STEER ROUND THE WALL", sections: [[2, 5, K_TUBE]],
      ctrl: [[0, 0, 0], [60, 2, 0], [110, 6, 20], [140, 10, 60], [130, 14, 110], [90, 18, 140], [40, 20, 150], [-10, 16, 140], [-50, 10, 110], [-70, 4, 60], [-50, 0, 20]],
    },
    {
      id: "magma", name: "MAGMA WARP", sub: "LAVA RIVER, GEYSER JUMP, WARP GATES", theme: "magma", song: "overdrive", speed: 1.9, gap: true, laps: 3, base: K_LAVA, seed: 31, warps: true,
      credit: "WARP GATES BY CLAUDE", tip: "HIT THE WARP GATES  GEYSER JUMPS LAVA", sections: [],
      ctrl: [[0, 0, 0], [70, -4, 10], [130, 0, 0], [170, 6, 40], [160, 4, 100], [110, -2, 130], [50, 4, 140], [0, 10, 120], [-40, 6, 80], [-60, 0, 30], [-40, -4, -5]],
    },
  ];

  // ---------- Themes ----------
  const BASE_THEME = {
    fog: "#f6c9a0", skyTop: "#3b1d5e", skyMid: "#c2456b", skyLow: "#f6c9a0", abyss: null,
    hillsFar: "#a35480", hillsNear: "#74345f", sun: "#ffe28a",
    floorA: "#f3e2b6", floorB: "#cf9455", outA: "#7a3b22", outB: "#69311c",
    wallA: "#f2cc55", wallB: "#e6bb3f", rind: "#b9822a", wallTop: null,
    boostA: "#ff8a1e", boostB: "#ffd23a", padOff: "#8d8d99",
    gemA: "#5ee36b", gemB: "#2e9b3d", bumper: "#d8322a", bumperTop: "#ff7058",
    clock: "#ffd34d", clockRim: "#c48a16",
    exitOn: "#ffd84a", exitOn2: "#ff9a1e", exitOff: "#9a9aa8", exitOff2: "#6c6c7a",
    hurdleA: "#e8b25a", hurdleB: "#fff0c8", ttA: "#ff4d6d", ttB: "#fff0c8", spinA: "#b45cff", spinB: "#4dc3ff",
    moon: false, stars: false, planet: false, weather: null, aurora: false, haze: false, slip: false,
  };
  const THEMES = {
    kitchen: {},
    oven: {
      fog: "#f0a060", skyTop: "#2a0a08", skyMid: "#9c2a14", skyLow: "#f0a060", hillsFar: "#6e2412", hillsNear: "#3e1209",
      floorA: "#ebc28a", floorB: "#b96d38", wallA: "#a8432a", wallB: "#943a22", rind: "#4a1a10", wallTop: "#c45230",
      hurdleA: "#5a3a2a", hurdleB: "#c88a5a", weather: "embers",
    },
    candy: {
      fog: "#ffd1e8", skyTop: "#5a2a8c", skyMid: "#ff7ab8", skyLow: "#ffd1e8", hillsFar: "#ff9ccc", hillsNear: "#d867a8",
      floorA: "#dffff0", floorB: "#8fe3c4", outA: "#7a3a6a", outB: "#6a2e5c",
      wallA: "#ff7ab8", wallB: "#ff5aa0", rind: "#ffffff", wallTop: "#ffc2e0",
      gemA: "#4dc3ff", gemB: "#2a7bd8", hurdleA: "#ff3b3b", hurdleB: "#ffffff", ttA: "#ffd84a", ttB: "#4dc3ff",
    },
    xmas: {
      fog: "#2b3f6b", skyTop: "#070b24", skyMid: "#18245a", skyLow: "#2b3f6b", hillsFar: "#c9d9f0", hillsNear: "#8fa9cf", sun: "#f4f1d0",
      floorA: "#eef4ff", floorB: "#a9c8ea", outA: "#1d2b4a", outB: "#17233d",
      wallA: "#c8323a", wallB: "#2f8f4e", rind: "#f2c14e", wallTop: "#ffffff",
      boostA: "#ff3b3b", boostB: "#ffffff", gemA: "#ff3b3b", gemB: "#ffd84a", bumper: "#2f8f4e", bumperTop: "#ff3b3b",
      hurdleA: "#ff3b3b", hurdleB: "#ffffff", moon: true, stars: true, weather: "snow",
    },
    halloween: {
      fog: "#2a1230", skyTop: "#06020c", skyMid: "#3a0f4d", skyLow: "#ff7a1a", hillsFar: "#1f0b2b", hillsNear: "#0d0512", sun: "#fff2b0",
      floorA: "#4a3560", floorB: "#2a1a38", outA: "#140b1a", outB: "#0f0814",
      wallA: "#ff7a1a", wallB: "#e0660f", rind: "#3a1d0a", wallTop: "#b8540c",
      boostA: "#5ee36b", boostB: "#b45cff", gemA: "#b45cff", gemB: "#5ee36b", bumper: "#ff8a1e", bumperTop: "#ffd23a",
      exitOn: "#9dff6a", exitOn2: "#3fbf4a", hurdleA: "#6b6b7a", hurdleB: "#a8a8b8", moon: true, stars: true, weather: "bats",
    },
    ice: {
      fog: "#a8e0f0", skyTop: "#061230", skyMid: "#1a5a8a", skyLow: "#a8e0f0", hillsFar: "#d8f0ff", hillsNear: "#9cc8e8",
      floorA: "#eefaff", floorB: "#b4dcf2", outA: "#2a5a8a", outB: "#244f7a", wallA: "#7fc8ff", wallB: "#5aa8e8", rind: "#ffffff", wallTop: "#e8f8ff",
      gemA: "#ff5ad0", gemB: "#b43aa0", boostA: "#5affb0", boostB: "#ffffff", hurdleA: "#ff3b3b", hurdleB: "#ffffff", aurora: true, weather: "snow", slip: true,
    },
    lava: {
      fog: "#e0602a", skyTop: "#140200", skyMid: "#7a1404", skyLow: "#e0602a", hillsFar: "#4a0e04", hillsNear: "#220602", sun: "#ffcf5a",
      floorA: "#5a4646", floorB: "#3a2c2c", outA: "#ff5a1a", outB: "#ffb02a", wallA: "#3a2a3a", wallB: "#2e2030", rind: "#ff7a2a", wallTop: "#4a3040",
      gemA: "#5affff", gemB: "#2ab8d8", hurdleA: "#2a1a2a", hurdleB: "#ff7a2a", weather: "embers", haze: true,
    },
    neon: {
      fog: "#2a0a4a", skyTop: "#05000f", skyMid: "#3a0a6a", skyLow: "#2a0a4a", hillsFar: "#ff3ad0", hillsNear: "#5a0a8a",
      floorA: "#1a0a34", floorB: "#2a1458", outA: "#0a0418", outB: "#120828", wallA: "#2af0ff", wallB: "#ff3ad0", rind: "#ffffff", wallTop: "#1a0a3a",
      gemA: "#ffe84a", gemB: "#ff8a1e", ttA: "#2af0ff", ttB: "#ff3ad0", spinA: "#ffe84a", spinB: "#2af0ff", stars: true,
    },
    glacier: { fog: "#9fd8f0", skyTop: "#061230", skyMid: "#1a5a8a", skyLow: "#9fd8f0", abyss: "#e8f6ff", hillsFar: "#d8f0ff", hillsNear: "#9cc8e8", aurora: true, stars: true },
    magma: { fog: "#a8301a", skyTop: "#140200", skyMid: "#5a0e04", skyLow: "#a8301a", abyss: "#ff6a1a", hillsFar: "#3a0a04", hillsNear: "#1a0402", sun: "#ffcf5a", haze: true },
    dream: { fog: "#0a0420", skyTop: "#000000", skyMid: "#1a0640", skyLow: "#0a0420", abyss: "#000000", hillsFar: null, hillsNear: null, stars: true },
    mine: { fog: "#140a05", skyTop: "#030201", skyMid: "#0a0604", skyLow: "#140a05", hillsFar: null, hillsNear: null },
    comet: { fog: "#24083e", skyTop: "#04010c", skyMid: "#2a0a4a", skyLow: "#24083e", abyss: "#06010f", hillsFar: null, hillsNear: null, sun: "#ffb35a", stars: true, planet: true },
    space: {
      fog: "#1c0c3e", skyTop: "#020108", skyMid: "#0c0624", skyLow: "#1c0c3e", abyss: "#030110",
      hillsFar: null, hillsNear: null, sun: "#ffb35a", stars: true, planet: true,
    },
  };
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  function makeTheme(name) {
    const t = Object.assign({}, BASE_THEME, THEMES[name] || {});
    for (const k in t) if (typeof t[k] === "string" && t[k][0] === "#") t[k] = hex(t[k]);
    return t;
  }
  let COL = makeTheme("kitchen");
  const RAINBOW = ["#ff3b3b", "#ff8a1e", "#ffd84a", "#5ee36b", "#4dc3ff", "#5b5bff", "#b45cff"].map(hex);
  const UI = {
    ink: pk("#1a0b06"), cream: pk("#fff6e0"), gold: pk("#ffe28a"), red: pk("#ff5a45"), green: pk("#5ee36b"),
    blue: pk("#8fd3ff"), orange: pk("#ff8a1e"), purple: pk("#c58cff"), pink: pk("#ff7ab8"), grey: pk("#9a8f86"),
    bar: pk("#2a120a"), barHi: pk("#e2a54e"), barLo: pk("#5c2a14"), panel: pk("#3a160b"), white: pk("#ffffff"),
  };
  const TAG_COL = { CLASSIC: UI.cream, SPEED: UI.orange, CHRISTMAS: UI.blue, HALLOWEEN: UI.purple, SPIN: UI.pink, JUMP: UI.green, ICE: UI.blue, LAVA: UI.red, NEON: UI.pink };
  const SHADOW = 0; // special "colour": darken what's underneath

  function pack(r, g, b) { return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0; }
  function pk(h) { const c = hex(h); return pack(c[0], c[1], c[2]); }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function lit(c, l, f) {
    const fc = COL.fog;
    return pack(
      (Math.min(255, c[0] * l) * (1 - f) + fc[0] * f) | 0,
      (Math.min(255, c[1] * l) * (1 - f) + fc[1] * f) | 0,
      (Math.min(255, c[2] * l) * (1 - f) + fc[2] * f) | 0);
  }
  // Ordered-dither shading: light quantised to 1/8 steps, fog dithered between two of 5 levels.
  let DA = 0, DB = 0, DR = 0;
  function shadeD(c, light, fog) {
    const l = Math.round(light * 8) / 8;
    const ft = Math.max(0, Math.min(1, fog)) * 4, f0 = Math.floor(ft), f1 = Math.min(4, f0 + 1);
    DA = lit(c, l, f0 / 4); DB = lit(c, l, f1 / 4); DR = ft - f0;
  }
  const shade = (c, light, fog) => lit(c, Math.round(light * 8) / 8, Math.round(fog * 4) / 4);
  function norm3(x, y, z) { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; }
  function lightOf(nx, ny, nz) { return 0.48 + 0.6 * Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]); }
  let fogNear = FOG_NEAR, fogFar = VIEW;
  const fogAt = (d) => Math.max(0, Math.min(1, (d - fogNear) / (fogFar - fogNear)));
  const wrapPi = (a) => { a %= Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pad = (n, l) => String(Math.max(0, n | 0)).padStart(l, "0");
  const clockStr = (s) => `${Math.floor(s / 60)}:${pad(s % 60, 2)}`;
  const raceClock = (t) => `${Math.floor(t / 60)}:${pad(Math.floor(t % 60), 2)}.${Math.floor((t * 10) % 10)}`;
  const ordinal = (n) => n + (n === 1 ? "ST" : n === 2 ? "ND" : n === 3 ? "RD" : "TH");

  // ---------- Camera, projection & screen roll ----------
  const cam = { x: 0, y: 0, z: 0, a: 0, pitch: 0, fx: 0, fz: 1, rx: -1, rz: 0, cp: 1, sp: 0 };
  let FOC = BASE_FOC, rollA = 0, rollC = 1, rollS = 0, pivX = CX, pivY = CY, SX = 0, SY = 0, ox = 0, oy = 0, horizonU = 0;
  function setCam(x, y, z, a, pitch) {
    cam.x = x; cam.y = y; cam.z = z; cam.a = a; cam.pitch = pitch;
    cam.fx = Math.sin(a); cam.fz = Math.cos(a);
    cam.rx = -cam.fz; cam.rz = cam.fx;
    cam.cp = Math.cos(pitch); cam.sp = Math.sin(pitch);
  }
  function setRoll(a, px, py) { rollA = a; rollC = Math.cos(a); rollS = Math.sin(a); pivX = px; pivY = py; }
  function toCam(x, y, z) {
    const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    const fz = dx * cam.fx + dz * cam.fz;
    return { x: dx * cam.rx + dz * cam.rz, y: dy * cam.cp + fz * cam.sp, z: fz * cam.cp - dy * cam.sp };
  }
  function dirToCam(dx, dy, dz) { const fz = dx * cam.fx + dz * cam.fz; return { x: dx * cam.rx + dz * cam.rz, y: dy * cam.cp + fz * cam.sp, z: fz * cam.cp - dy * cam.sp }; }
  // "unrotated" screen point -> rotated around the pivot (camera roll) + shake
  function rotU(ux, uy) { const dx = ux - pivX, dy = uy - pivY; SX = pivX + rollC * dx - rollS * dy + ox; SY = pivY + rollS * dx + rollC * dy + oy; }
  function proj(q) { rotU(CX + (q.x / q.z) * FOC, CY - (q.y / q.z) * FOC); }
  function inView(mx, mz, m) {
    const fz = mx * cam.fx + mz * cam.fz;
    if (fz < -m) return false;
    const k = (CX / FOC) * (1.15 + Math.min(0.9, Math.abs(rollS) * 1.4));
    return Math.abs(mx * cam.rx + mz * cam.rz) < fz * k + m + 0.6;
  }

  // ---------- Rasterizer ----------
  const PX = new Float64Array(32), PY = new Float64Array(32);
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  function clipNear(pts) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const ain = a.z >= NEAR, bin = b.z >= NEAR;
      if (ain) out.push(a);
      if (ain !== bin) { const t = (NEAR - a.z) / (b.z - a.z); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: NEAR }); }
    }
    return out;
  }
  function fillPoly(pts, color, color2, ratio) {
    let p = pts;
    for (let i = 0; i < p.length; i++) if (p[i].z < NEAR) { p = clipNear(p); break; }
    const n = p.length;
    if (n < 3) return;
    for (let i = 0; i < n; i++) { proj(p[i]); PX[i] = SX; PY[i] = SY; }
    fillConvex(n, color, color2, ratio);
  }
  const fillPolyD = (pts, c, light, fog) => { shadeD(c, light, fog); fillPoly(pts, DA, DB, DR); };
  // Scanline fill of a convex polygon (top-left rule). Optional 4x4 Bayer dither to color2, or SHADOW darkening.
  function fillConvex(n, color, color2, ratio) {
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) { if (PY[i] < minY) minY = PY[i]; if (PY[i] > maxY) maxY = PY[i]; }
    const y0 = Math.max(0, Math.ceil(minY - 0.5)), y1 = Math.min(VH - 1, Math.ceil(maxY - 0.5) - 1);
    const dith = color2 !== undefined && ratio > 0.03 && ratio < 0.97 && color !== color2;
    if (color2 !== undefined && ratio >= 0.97) color = color2;
    const th = (ratio || 0) * 16;
    for (let y = y0; y <= y1; y++) {
      const sy = y + 0.5;
      let xl = Infinity, xr = -Infinity;
      for (let i = 0; i < n; i++) {
        const j = i + 1 === n ? 0 : i + 1, ya = PY[i], yb = PY[j];
        if ((ya <= sy && yb > sy) || (yb <= sy && ya > sy)) {
          const x = PX[i] + ((sy - ya) * (PX[j] - PX[i])) / (yb - ya);
          if (x < xl) xl = x;
          if (x > xr) xr = x;
        }
      }
      if (!(xl < xr)) continue;
      const a = Math.max(0, Math.ceil(xl - 0.5)), b = Math.min(W, Math.ceil(xr - 0.5));
      if (b <= a) continue;
      const row = y * W;
      if (color === SHADOW) { for (let x = a; x < b; x++) { const i = row + x; buf[i] = ((((buf[i] >>> 1) & 0x7f7f7f) + ((buf[i] >>> 2) & 0x3f3f3f)) | 0xff000000) >>> 0; } }
      else if (dith) { const br = (y & 3) * 4; for (let x = a; x < b; x++) buf[row + x] = BAYER[br + (x & 3)] < th ? color2 : color; }
      else buf.fill(color, row + a, row + b);
    }
  }
  function quadU(x0, y0, x1, y1, c, c2, r) {     // axis-aligned quad in unrotated screen space
    rotU(x0, y0); PX[0] = SX; PY[0] = SY; rotU(x1, y0); PX[1] = SX; PY[1] = SY;
    rotU(x1, y1); PX[2] = SX; PY[2] = SY; rotU(x0, y1); PX[3] = SX; PY[3] = SY;
    fillConvex(4, c, c2, r);
  }
  function rect(x, y, w, h, c, maxY = H) {
    x = Math.round(x); y = Math.round(y);
    const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(W, x + w), y1 = Math.min(maxY, y + h);
    if (x1 <= x0) return;
    for (let yy = y0; yy < y1; yy++) buf.fill(c, yy * W + x0, yy * W + x1);
  }
  function darken(x, y, w, h, maxY = H) {
    const x0 = Math.max(0, x | 0), y0 = Math.max(0, y | 0), x1 = Math.min(W, (x + w) | 0), y1 = Math.min(maxY, (y + h) | 0);
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = yy * W + xx; buf[i] = (((buf[i] >>> 1) & 0x7f7f7f) | 0xff000000) >>> 0; }
  }
  // Soft blob shadow on the ground (octagon)
  function blobShadow(x, y, z, r) {
    const pts = [];
    for (let k = 0; k < 8; k++) { const t = (k / 8) * Math.PI * 2; pts.push(toCam(x + Math.cos(t) * r, y + 0.01, z + Math.sin(t) * r)); }
    fillPoly(pts, SHADOW);
  }

  // ---------- Meshes (low poly, multi-part) ----------
  function bipyr(n, r, h) {
    const v = [[0, h, 0], [0, -h, 0]];
    for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; v.push([Math.cos(t) * r, 0, Math.sin(t) * r]); }
    const f = [];
    for (let i = 0; i < n; i++) { const a = 2 + i, b = 2 + ((i + 1) % n); f.push({ i: [0, b, a], c: i % 2 }, { i: [1, a, b], c: (i + 1) % 2 }); }
    return { verts: v, faces: f };
  }
  function prism(n, r, h, rot = 0, y0 = 0) {
    const v = [];
    for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) { const t = rot + (i / n) * Math.PI * 2; v.push([Math.cos(t) * r, y0 + k * h, Math.sin(t) * r]); }
    const f = [];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; f.push({ i: [i, j, n + j, n + i], c: 0 }); }
    f.push({ i: Array.from({ length: n }, (_, i) => n + i), c: 1 });
    f.push({ i: Array.from({ length: n }, (_, i) => n - 1 - i), c: 1 });
    return { verts: v, faces: f };
  }
  function box(x0, x1, y0, y1, z0, z1, c, cTop = c) {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
    return { verts: v, faces: [
      { i: [0, 1, 5, 4], c }, { i: [1, 2, 6, 5], c }, { i: [2, 3, 7, 6], c }, { i: [3, 0, 4, 7], c },
      { i: [4, 5, 6, 7], c: cTop }, { i: [3, 2, 1, 0], c }] };
  }
  function standUp(m) { m.verts = m.verts.map(([x, y, z]) => [x, z, y - 0.05]); return m; }
  const MESH = {
    gem: [bipyr(4, 0.2, 0.3)], star: [bipyr(6, 0.42, 0.62)], bumper: [prism(8, 0.4, 0.55, Math.PI / 8)],
    clock: [standUp(prism(8, 0.26, 0.1, Math.PI / 8))],
    kart: [
      box(-0.62, 0.62, 0.18, 0.46, -0.95, 0.8, 0),            // chassis
      box(-0.42, 0.42, 0.18, 0.36, 0.8, 1.2, 0),               // nose
      box(-0.36, 0.36, 0.46, 0.85, -0.85, -0.55, 2),           // seat back
      box(-0.68, 0.68, 0.78, 0.86, -1.12, -0.88, 2),           // spoiler
      box(-0.86, -0.6, 0, 0.38, 0.38, 0.82, 1), box(0.6, 0.86, 0, 0.38, 0.38, 0.82, 1),     // front wheels
      box(-0.9, -0.62, 0, 0.42, -0.9, -0.42, 1), box(0.62, 0.9, 0, 0.42, -0.9, -0.42, 1),   // rear wheels
    ],
    post: [prism(4, 0.13, 1.3, Math.PI / 4), (() => { const m = bipyr(4, 0.26, 0.26); m.verts = m.verts.map(([x, y, z]) => [x, y + 1.55, z]); m.faces.forEach((f) => { f.c = 2 + (f.c & 1); }); return m; })()],
    ship: [
      box(-0.34, 0.34, 0.2, 0.58, -1.1, 1.2, 0), box(-0.2, 0.2, 0.24, 0.48, 1.2, 1.85, 0),
      box(-1.5, 1.5, 0.3, 0.4, -0.75, 0.25, 0, 2), box(-0.06, 0.06, 0.58, 1.05, -1.1, -0.55, 1), box(-0.3, 0.3, 0.24, 0.52, -1.32, -1.1, 3),
    ],
    rock: [(() => { const m = bipyr(5, 0.9, 0.8); m.verts = m.verts.map(([x, y, z], k) => [x * (0.8 + ((k * 37) % 10) / 25), y * (0.85 + ((k * 53) % 10) / 30), z * (0.8 + ((k * 71) % 10) / 25)]); return m; })()],
    milk: [prism(6, 0.14, 0.3, 0, 0), prism(6, 0.08, 0.12, 0, 0.3), (() => { const m = prism(6, 0.095, 0.07, 0, 0.42); m.faces.forEach((f) => { f.c = 2; }); return m; })()],
    beam: [box(-3.55, -3.25, 0, 3.2, -0.22, 0.22, 0, 1), box(3.25, 3.55, 0, 3.2, -0.22, 0.22, 0, 1), box(-3.55, 3.55, 3.2, 3.5, -0.22, 0.22, 1, 1)],
    doubt: [bipyr(3, 0.55, 0.85)],
    lantern: [box(-0.14, 0.14, 0, 0.3, -0.14, 0.14, 0, 1)],
    crystal: [bipyr(4, 0.22, 0.5), (() => { const m = bipyr(4, 0.15, 0.35); m.verts = m.verts.map(([x, y, z]) => [x + 0.3, y - 0.1, z + 0.1]); return m; })()],
  };
  // Painter's draw of a set of convex parts: outward normals per part, back-face culling, flat shading + dithered fog.
  function drawParts(parts, px, py, pz, rot, scale, cols, d, ry = 1, roll = 0) {
    const cs = Math.cos(rot), sn = Math.sin(rot), fog = fogAt(d), cr = Math.cos(roll), sr = Math.sin(roll);
    const polys = [];
    for (const m of parts) {
      const wv = m.verts.map(([x0, y0, z]) => { const x = roll ? x0 * cr + y0 * sr : x0, y = roll ? -x0 * sr + y0 * cr : y0; return [px + (x * cs + z * sn) * scale, py + y * scale * ry, pz + (-x * sn + z * cs) * scale]; });
      let cx = 0, cy = 0, cz = 0;
      for (const p of wv) { cx += p[0]; cy += p[1]; cz += p[2]; }
      cx /= wv.length; cy /= wv.length; cz /= wv.length;
      for (const f of m.faces) {
        const p0 = wv[f.i[0]], p1 = wv[f.i[1]], p2 = wv[f.i[2]];
        const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
        const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        let fx = 0, fy = 0, fz = 0;
        for (const k of f.i) { fx += wv[k][0]; fy += wv[k][1]; fz += wv[k][2]; }
        fx /= f.i.length; fy /= f.i.length; fz /= f.i.length;
        if (nx * (fx - cx) + ny * (fy - cy) + nz * (fz - cz) < 0) { nx = -nx; ny = -ny; nz = -nz; }
        if (nx * (cam.x - fx) + ny * (cam.y - fy) + nz * (cam.z - fz) <= 0) continue;
        const len = Math.hypot(nx, ny, nz) || 1;
        polys.push({ d: (cam.x - fx) ** 2 + (cam.y - fy) ** 2 + (cam.z - fz) ** 2, pts: f.i.map((k) => toCam(wv[k][0], wv[k][1], wv[k][2])), c: cols[f.c], l: lightOf(nx / len, ny / len, nz / len) });
      }
    }
    polys.sort((a, b) => b.d - a.d);
    for (const p of polys) fillPolyD(p.pts, p.c, p.l, fog);
  }

  // ---------- Bitmap font (5x7) ----------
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
  function glyphs(str, x, y, s, c) {
    for (let i = 0; i < str.length; i++) {
      const g = FONT[str[i]] || FONT["?"];
      for (let r = 0; r < 7; r++) {
        const bits = g[r];
        if (bits) for (let b = 0; b < 5; b++) if (bits & (16 >> b)) rect(x + (i * 6 + b) * s, y + r * s, s, s, c);
      }
    }
  }
  function text(str, x, y, s = 1, col = UI.cream, align = "left") {
    str = String(str).toUpperCase();
    const w = str.length * 6 * s - s;
    if (align === "center") x -= w / 2; else if (align === "right") x -= w;
    x = Math.round(x); y = Math.round(y);
    glyphs(str, x + s, y + s, s, UI.ink);
    glyphs(str, x, y, s, col);
  }
  function panel(x, y, w, h, border = UI.barHi) {
    rect(x - 1, y - 1, w + 2, h + 2, UI.ink);
    rect(x, y, w, h, border);
    rect(x + 1, y + 1, w - 2, h - 2, UI.panel);
  }

  // ---------- Sprites ----------
  const SPAL = {
    k: "#24130b", w: "#fbf6e9", s: "#ddd1b6", S: "#b8a888", g: "#49b043", G: "#2a6e26", r: "#d6332b", R: "#8e1d18",
    c: "#e8a94f", C: "#9a6524", p: "#f4a3a0", e: "#ffffff", t: "#e8402a", T: "#a8261a", h: "#ff8a70",
    b: "#8fd3ff", B: "#4a8ac8", y: "#ffd84a", q: "#7ff7ff", Q: "#2a9ab8", m: "#ff6ad5", M: "#a83a98", u: "#e8ffff",
  };
  const SPC = {};
  for (const k in SPAL) SPC[k] = pk(SPAL[k]);
  function grid(w = 24, h = 28) { const g = []; for (let y = 0; y < h; y++) g.push(new Array(w).fill("")); g.w = w; g.h = h; return g; }
  const gset = (g, x, y, c) => { if (x >= 0 && y >= 0 && x < g.w && y < g.h) g[y][x] = c; };
  function gdisc(g, cx, cy, r, c) { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) gset(g, x, y, c); }
  const inBody = (x, y) => { const dx = (x - 11.5) / 9.2, dy = (y - 12.5) / 9.8; return dx * dx + dy * dy <= 1; };
  const inBaby = (x, y) => { const dx = (x - 11.5) / 9, dy = (y - 14.5) / 9.3; return dx * dx + dy * dy <= 1; };
  function gshade(g, inside, cx, cy, rx, ry) {
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (inside(x, y)) {
      const l = ((x - cx) / rx) * 0.6 + ((y - cy) / ry) * 0.8;
      gset(g, x, y, l > 0.75 ? "S" : l > 0.4 ? "s" : "w");
    }
  }
  const gbody = (g) => gshade(g, inBody, 11.5, 12.5, 9.2, 9.8);
  const gbaby = (g) => gshade(g, inBaby, 11.5, 14.5, 9, 9.3);
  function gboots(g, h, lu, ru) {
    const [a, b] = h.boots;
    for (let x = 6; x < 11; x++) { gset(g, x, 23 - lu, a); gset(g, x, 24 - lu, a); gset(g, x, 25 - lu, b); }
    for (let x = 13; x < 18; x++) { gset(g, x, 23 - ru, a); gset(g, x, 24 - ru, a); gset(g, x, 25 - ru, b); }
  }
  function gbow(g, y0) {
    for (let y = y0; y < y0 + 3; y++) { for (let x = 8; x < 11; x++) gset(g, x, y, "r"); for (let x = 13; x < 16; x++) gset(g, x, y, "r"); }
    gset(g, 11, y0 + 1, "R"); gset(g, 12, y0 + 1, "R"); gset(g, 8, y0 + 2, "R"); gset(g, 15, y0 + 2, "R");
  }
  function gsprout(g, bob) {
    gset(g, 11, 5, "G"); gset(g, 11, 4, "G");
    for (const [x, y] of [[9, 3], [10, 3], [10, 4], [12, 2], [13, 2], [13, 3], [12, 3]]) gset(g, x, y - bob, "g");
    gset(g, 9, 4 - bob, "G"); gset(g, 14, 3 - bob, "G");
  }
  function gdiaper(g, y0, pinX) {
    for (let y = y0; y < 25; y++) for (let x = 0; x < g.w; x++) if (inBaby(x, y)) gset(g, x, y, y > y0 + 4 ? "B" : "b");
    gset(g, pinX, y0 + 1, "e"); gset(g, pinX + 1, y0 + 1, "e");
  }
  function finish(g) {
    const o = g.map((r) => r.slice());
    const filled = (x, y) => x >= 0 && y >= 0 && x < g.w && y < g.h && g[y][x];
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (!g[y][x] && (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1))) o[y][x] = "k";
    const px = new Uint32Array(g.w * g.h);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (o[y][x]) px[y * g.w + x] = SPC[o[y][x]];
    return { w: g.w, h: g.h, px };
  }
  // Adult heroes, seen from behind
  function backFrame(h, f, air) {
    const g = grid(), sw = air ? -3 : [0, 1, 0, -1][f];
    gdisc(g, 2, 14 + sw, 2, "w"); gdisc(g, 21, 14 + (air ? -3 : -sw), 2, "w");
    gbody(g);
    if (h.band === "bandana") {
      for (let x = 0; x < g.w; x++) for (const y of [5, 6, 7]) if (inBody(x, y)) gset(g, x, y, y === 7 ? "G" : "g");
      gset(g, 19, 6, "G");
      for (let i = 0; i < 4; i++) { const ty = 6 + Math.round(Math.sin(i * 1.1 + (f * Math.PI) / 2) * 1.2); gset(g, 20 + i, ty, "g"); gset(g, 20 + i, ty + 1, "G"); }
    }
    const [c1, c2] = h.cape;
    for (let y = 10; y <= 23; y++) {
      const half = Math.round(5 + ((y - 10) / 13) * (air ? 6 : 4));
      for (let x = 12 - half; x < 12 + half; x++) { if (y === 23 && (x + f) % 3 === 0) continue; gset(g, x, y, (x + f * 2) % 5 === 0 ? c2 : c1); }
    }
    for (let x = 7; x < 17; x++) gset(g, x, 10, c2);
    if (h.band === "bow") {
      for (let y = 4; y <= 14; y++) {
        const cx = 11.5 + Math.round(Math.sin((f * Math.PI) / 2 + y * 0.45) * ((y - 4) / 10) * 2);
        gset(g, Math.floor(cx) - 1, y, "G"); gset(g, Math.floor(cx), y, "g"); gset(g, Math.floor(cx) + 1, y, y > 11 ? "G" : "g");
      }
      gbow(g, 1);
    }
    gboots(g, h, air ? 1 : f === 1 ? 2 : 0, air ? 1 : f === 3 ? 2 : 0);
    return finish(g);
  }
  // Curled-up rolling ball (any hero): stripes in the hero's two colours scroll as it rolls
  function rollFrame(h, f) {
    const g = grid(), cx = 11.5, cy = 16, R0 = h.baby ? 9.5 : 10.5;
    const bandCol = h.band === "bow" ? ["r", "R"] : ["g", "G"];
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy > R0 * R0) continue;
      const l = (dx * 0.5 + dy * 0.7) / R0;
      let c = l > 0.55 ? "S" : l > 0.2 ? "s" : "w";
      const lat = Math.asin(clamp(dy / R0, -1, 1)) + f * 0.39;
      const k = Math.floor(lat / 0.78 + 8), frac = lat / 0.78 + 8 - k;
      if (frac < 0.32) { const pal = k % 2 ? h.cape : bandCol; c = l > 0.4 ? pal[1] : pal[0]; }
      gset(g, x, y, c);
    }
    if (f & 1) { gset(g, 1, 26, "S"); gset(g, 2, 25, "s"); gset(g, 22, 26, "S"); gset(g, 21, 25, "s"); }
    return finish(g);
  }
  // Adult heroes facing the camera: idle (open eyes / blink) and victory (arms up)
  function frontFrame(h, f, win) {
    const g = grid();
    const [c1, c2] = h.cape;
    for (let y = 9; y <= 24; y++) {
      const half = Math.round(8 + ((y - 9) / 15) * 3);
      for (let x = 12 - half; x < 12 + half; x++) gset(g, x, y, (x === 12 - half || x === 11 + half) ? c2 : c1);
    }
    if (win) { gdisc(g, 2, 5 + f, 2, "w"); gdisc(g, 21, 5 + f, 2, "w"); }
    else { gdisc(g, 2, 15, 2, "w"); gdisc(g, 21, 15, 2, "w"); }
    gbody(g);
    if (h.band === "bandana") {
      for (let x = 0; x < g.w; x++) for (const y of [5, 6, 7]) if (inBody(x, y)) gset(g, x, y, y === 7 ? "G" : "g");
      gset(g, 20, 5, "g"); gset(g, 21, 4, "g"); gset(g, 21, 7, "G"); gset(g, 22, 8, "G");
    } else { gbow(g, 1); gset(g, 7, 9, "k"); gset(g, 16, 9, "k"); }
    const blink = !win && f === 1;
    if (blink) { for (const x of [8, 9, 14, 15]) gset(g, x, 11, "k"); }
    else for (const x0 of [8, 14]) { for (let y = 10; y < 13; y++) { gset(g, x0, y, "k"); gset(g, x0 + 1, y, "k"); } gset(g, x0, 10, "e"); }
    for (const x of [6, 7, 16, 17]) gset(g, x, 14, "p");
    if (win) { for (let x = 10; x < 14; x++) { gset(g, x, 15, "k"); gset(g, x, 16, "R"); } gset(g, 11, 17, "k"); gset(g, 12, 17, "k"); }
    else { gset(g, 9, 15, "k"); gset(g, 14, 15, "k"); for (let x = 10; x < 14; x++) gset(g, x, 16, h.band === "bow" ? "r" : "k"); }
    gboots(g, h, win && f ? 1 : 0, win && !f ? 1 : 0);
    return finish(g);
  }
  // Babyrella: a round baby mozzarella in a blue diaper with a basil sprout on top
  function babyBack(f, air) {
    const g = grid(), sw = air ? -4 : [0, 1, 0, -1][f];
    gdisc(g, 2.5, 15 + sw, 1.8, "w"); gdisc(g, 20.5, 15 + (air ? -4 : -sw), 1.8, "w");
    gbaby(g);
    gdiaper(g, 18, 15);
    gsprout(g, f & 1);
    const lu = air ? 1 : f === 1 ? 2 : 0, ru = air ? 1 : f === 3 ? 2 : 0;
    for (let x = 7; x < 11; x++) { gset(g, x, 24 - lu, "p"); gset(g, x, 25 - lu, "p"); }
    for (let x = 13; x < 17; x++) { gset(g, x, 24 - ru, "p"); gset(g, x, 25 - ru, "p"); }
    return finish(g);
  }
  function babyFront(f, win, tired) {
    const g = grid();
    if (win) { gdisc(g, 2.5, 6 + f, 1.8, "w"); gdisc(g, 20.5, 6 + f, 1.8, "w"); }
    else { gdisc(g, 2.5, 16, 1.8, "w"); gdisc(g, 20.5, 16, 1.8, "w"); }
    gbaby(g);
    gdiaper(g, 19, 15);
    gsprout(g, 0);
    for (const x0 of [7, 14]) {
      if (tired) { for (let x = x0; x < x0 + 3; x++) { gset(g, x, 11, "S"); gset(g, x, 12, "k"); } }
      else if (!win && f === 1) { for (let x = x0; x < x0 + 3; x++) gset(g, x, 12, "k"); }
      else { for (let y = 10; y < 13; y++) for (let x = x0; x < x0 + 3; x++) gset(g, x, y, "k"); gset(g, x0, 10, "e"); gset(g, x0 + 1, 10, "e"); }
    }
    for (const x of [5, 6, 17, 18]) gset(g, x, 15, "p");
    if (win) { for (let x = 10; x < 14; x++) gset(g, x, 16, "k"); gset(g, 11, 17, "R"); gset(g, 12, 17, "R"); }
    else if (tired) { gset(g, 11, 16, "k"); gset(g, 12, 16, "k"); gset(g, 11, 17, "k"); gset(g, 12, 17, "k"); }
    else { for (const x of [10, 11, 12, 13]) gset(g, x, 16, "y"); gset(g, 11, 17, "B"); gset(g, 12, 17, "B"); }    // pacifier
    const lu = win && f ? 1 : 0, ru = win && !f ? 1 : 0;
    for (let x = 7; x < 11; x++) { gset(g, x, 24 - lu, "p"); gset(g, x, 25 - lu, "p"); }
    for (let x = 13; x < 17; x++) { gset(g, x, 24 - ru, "p"); gset(g, x, 25 - ru, "p"); }
    return finish(g);
  }
  // Angry tomato racer (front = scowling face, back = leafy calyx), 20x20
  function tomatoFrame(front) {
    const g = grid(20, 20);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) {
      const dx = (x - 9.5) / 8.8, dy = (y - 11) / 7.8;
      if (dx * dx + dy * dy > 1) continue;
      const l = dx * 0.6 + dy * 0.7;
      gset(g, x, y, l > 0.55 ? "T" : (dx < -0.35 && dy < -0.3) ? "h" : "t");
    }
    gset(g, 10, 1, "G"); gset(g, 10, 2, "G");
    for (const [x, y] of [[6, 4], [7, 4], [8, 3], [9, 4], [11, 4], [12, 3], [13, 4], [14, 4], [10, 3], [10, 4]]) gset(g, x, y, "g");
    gset(g, 8, 5, "G"); gset(g, 12, 5, "G");
    if (front) {
      for (const [x, y] of [[4, 7], [5, 7], [6, 8], [7, 9], [8, 9], [15, 7], [14, 7], [13, 8], [12, 9], [11, 9]]) gset(g, x, y, "k");
      for (const [x, y] of [[6, 10], [7, 10], [6, 11], [7, 11], [12, 10], [13, 10], [12, 11], [13, 11]]) gset(g, x, y, "e");
      gset(g, 7, 11, "k"); gset(g, 12, 11, "k");
      for (let x = 6; x < 14; x++) { gset(g, x, 14, "k"); gset(g, x, 15, x & 1 ? "e" : "k"); gset(g, x, 16, "k"); }
    }
    return finish(g);
  }
  const HEROES = {};
  for (const id in HERO_DEF) {
    const h = HERO_DEF[id];
    HEROES[id] = h.baby
      ? { back: [0, 1, 2, 3].map((f) => babyBack(f, false)), air: babyBack(0, true), roll: [0, 1, 2, 3].map((f) => rollFrame(h, f)),
          front: [0, 1].map((f) => babyFront(f, false, false)), win: [0, 1].map((f) => babyFront(f, true, false)), tired: babyFront(0, false, true) }
      : { back: [0, 1, 2, 3].map((f) => backFrame(h, f, false)), air: backFrame(h, 0, true), roll: [0, 1, 2, 3].map((f) => rollFrame(h, f)),
          front: [0, 1].map((f) => frontFrame(h, f, false)), win: [0, 1].map((f) => frontFrame(h, f, true)), tired: null };
  }
  const TOMATO = { front: tomatoFrame(true), back: tomatoFrame(false) };
  function blit(spr, x, y, s = 1, maxY = H) {
    x = Math.round(x); y = Math.round(y);
    for (let j = 0; j < spr.h; j++) for (let i = 0; i < spr.w; i++) {
      const c = spr.px[j * spr.w + i];
      if (!c) continue;
      if (s === 1) { const X = x + i, Y = y + j; if (X >= 0 && X < W && Y >= 0 && Y < maxY) buf[Y * W + X] = c; }
      else rect(x + i * s, y + j * s, s, s, c, maxY);
    }
  }
  function blitScaled(spr, cx, by, hpx) {
    const s = hpx / spr.h;
    if (s < 0.12 || s > 12) return;
    const w = spr.w * s, x0 = Math.round(cx - w / 2), y0 = Math.round(by - hpx), dw = Math.round(w), dh = Math.round(hpx);
    for (let y = Math.max(0, y0); y < Math.min(VH, y0 + dh); y++) {
      const sy = Math.min(spr.h - 1, Math.floor((y - y0) / s)), row = sy * spr.w;
      for (let x = Math.max(0, x0); x < Math.min(W, x0 + dw); x++) { const c = spr.px[row + Math.min(spr.w - 1, Math.floor((x - x0) / s))]; if (c) buf[y * W + x] = c; }
    }
  }

  // ---------- Sound: four original chiptunes, effects and the music GLITCH engine (WebAudio) ----------
  const Snd = (() => {
    let ac = null, music, musicBus, layerBus, filt, drums, sfxBus, noiseBuf, pulse25;
    let playing = false, timer = null, nextT = 0, step = 0, musicOn = true, cur = null, song = null, STEP = 0.1, boost = 0;
    let glitch = null, xpose = 0;
    const mtof = (m) => 440 * Math.pow(2, (m + xpose - 69) / 12);
    function init() {
      if (ac) { if (ac.state === "suspended") ac.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        ac = new AC();
        const master = ac.createGain(); master.gain.value = 0.45; master.connect(ac.destination);
        musicBus = ac.createGain(); musicBus.gain.value = musicOn ? 0.6 : 0; musicBus.connect(master);
        filt = ac.createBiquadFilter(); filt.type = "lowpass"; filt.frequency.value = 18000; filt.Q.value = 0.9; filt.connect(musicBus);
        music = filt;
        layerBus = ac.createGain(); layerBus.gain.value = 0.55; layerBus.connect(filt);
        const shaper = ac.createWaveShaper(), curve = new Float32Array(1024);
        for (let i = 0; i < 1024; i++) curve[i] = Math.tanh(2.6 * (i / 511.5 - 1));
        shaper.curve = curve; shaper.connect(filt);
        drums = ac.createGain(); drums.gain.value = 0.85; drums.connect(shaper);
        sfxBus = ac.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
        noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const n = 32, re = new Float32Array(n), im = new Float32Array(n);
        for (let k = 1; k < n; k++) { re[k] = Math.sin(2 * Math.PI * k * 0.25) / (Math.PI * k); im[k] = (1 - Math.cos(2 * Math.PI * k * 0.25)) / (Math.PI * k); }
        pulse25 = ac.createPeriodicWave(re, im);
      } catch (e) { ac = null; }
    }
    function tone(bus, wave, freq, t, dur, vol, slideTo, vib) {
      const o = ac.createOscillator(), g = ac.createGain();
      if (wave === "pulse") o.setPeriodicWave(pulse25); else o.type = wave;
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      if (vib) {
        const l = ac.createOscillator(), lg = ac.createGain();
        l.frequency.value = 6; lg.gain.value = freq * (vib === true ? 0.012 : vib);
        l.connect(lg); lg.connect(o.frequency); l.start(t + 0.06); l.stop(t + dur + 0.05);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
      g.gain.setValueAtTime(vol, t + Math.max(0.01, dur * 0.7));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.03);
    }
    function noise(bus, t, dur, vol, type, freq, sweepTo) {
      const s = ac.createBufferSource(); s.buffer = noiseBuf;
      const f = ac.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t);
      if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
      const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
    }
    const kick = (t, v, bus = drums) => { tone(bus, "sine", 170, t, 0.15, v, 42); noise(bus, t, 0.012, v * 0.4, "highpass", 3000); };
    const snare = (t, v, bus = drums) => { noise(bus, t, 0.11, v, "bandpass", 1900); tone(bus, "triangle", 220, t, 0.06, v * 0.5, 140); };
    const hat = (t, v, bus = drums) => noise(bus, t, 0.03, v, "highpass", 8000);
    const clap = (t, v = 0.28, bus = drums) => { for (let k = 0; k < 3; k++) noise(bus, t + k * 0.012, 0.025, v, "bandpass", 1300); noise(bus, t + 0.036, 0.17, v * 0.8, "bandpass", 1100); };
    const crash = (t) => noise(music, t, 1.1, 0.16, "highpass", 5000);
    const bell = (t, m, dur, v = 0.09) => { const f = mtof(m); tone(music, "sine", f, t, dur, v); tone(music, "sine", f * 2.76, t, dur * 0.45, v * 0.3); tone(music, "sine", f * 5.4, t, dur * 0.25, v * 0.15); };

    // Track 1: "Caprese Groove" (D minor, 138 BPM)
    const CHORDS = [[62, 65, 69], [58, 62, 65], [60, 64, 67], [57, 61, 64]];
    const BASS = [[38, 50, 38, 50, 41, 50, 45, 50], [34, 46, 34, 46, 41, 46, 38, 46], [36, 48, 36, 48, 43, 48, 40, 48], [33, 45, 33, 45, 40, 45, 49, 45]];
    const LEAD = new Map([
      [0, 81, 2], [2, 81, 1], [3, 79, 1], [4, 77, 2], [6, 74, 2], [8, 77, 2], [10, 79, 2], [12, 81, 4],
      [16, 82, 2], [18, 81, 2], [20, 79, 2], [22, 77, 2], [24, 79, 4], [28, 74, 4],
      [32, 84, 2], [34, 82, 1], [35, 81, 1], [36, 79, 2], [38, 76, 2], [40, 79, 2], [42, 81, 2], [44, 84, 4],
      [48, 81, 2], [50, 79, 2], [52, 77, 2], [54, 76, 2], [56, 73, 4], [60, 76, 2], [62, 69, 2],
      [64, 86, 1], [65, 84, 1], [66, 81, 2], [68, 77, 1], [69, 79, 1], [70, 81, 2], [72, 86, 2], [74, 81, 2], [76, 77, 2], [78, 81, 2],
      [80, 82, 3], [83, 81, 1], [84, 82, 2], [86, 86, 2], [88, 89, 4], [92, 86, 2], [94, 82, 2],
      [96, 84, 3], [99, 82, 1], [100, 84, 2], [102, 88, 2], [104, 91, 4], [108, 88, 2], [110, 84, 2],
      [112, 85, 2], [114, 88, 2], [116, 93, 4], [120, 91, 2], [122, 88, 2], [124, 85, 2], [126, 81, 2],
    ].map(([s, n, l]) => [s, [n - 12, l]]));
    function capreseStep(s, t) {
      const bar = (s >> 4) & 7, ci = bar & 3, s16 = s & 15, partB = bar >= 4;
      if ((s16 & 1) === 0) { const n = BASS[ci][s16 >> 1]; tone(music, "triangle", mtof(n), t, STEP * 1.7, 0.32); tone(music, "square", mtof(n), t, STEP * 0.9, 0.035); }
      const ld = LEAD.get(s);
      if (ld) tone(music, "square", mtof(ld[0]), t, STEP * ld[1] * 0.95, 0.075, 0, ld[1] >= 3);
      tone(music, "pulse", mtof(CHORDS[ci][s % 3] + 12), t, STEP * 0.8, partB ? 0.03 : 0.018);
      if (s16 === 0 || s16 === 8 || (s16 === 10 && (bar & 1))) kick(t, 0.5, music);
      if (s16 === 4 || s16 === 12 || (bar === 7 && s16 >= 13)) snare(t, 0.22, music);
      if ((s16 & 3) === 2 || (partB && (s16 & 1))) hat(t, partB ? 0.07 : 0.09, music);
    }
    // Track 2: "Mozz Overdrive" — crescendo build, breakcore drop, claps, boost layer
    const OD_ROOT = [38, 34, 36, 33];
    const BREAKS = ["K.h.S.hKh.K.S.hg", "K.hKS.gS.SK.S.xS", "K.h.S.hKh.K.S.hg", "KxK.S.hSK.KhSxSS", "K..KS.KxS.K.xxxx"];
    function overdriveStep(s, t) {
      const bar = s >> 4, s16 = s & 15, ci = bar & 3, intro = bar < 4, climax = bar >= 12;
      if (s === 0) { filt.frequency.cancelScheduledValues(t); filt.frequency.setValueAtTime(320, t); filt.frequency.exponentialRampToValueAtTime(17000, t + 64 * STEP); }
      const bn = OD_ROOT[ci] + ((s16 & 3) === 2 ? 12 : 0);
      if (intro) {
        if (!(s16 & 1)) tone(music, "sawtooth", mtof(bn), t, STEP * 0.9, 0.05 + bar * 0.015);
        const every = bar === 0 ? 8 : bar === 1 ? 4 : bar === 2 ? 2 : 1;
        if (s16 % every === 0) snare(t, 0.06 + (s / 64) * 0.24);
        if (s16 === 0 && bar < 3) kick(t, 0.5);
        if (!(s16 & 1)) hat(t, 0.04);
        tone(music, "pulse", mtof(CHORDS[ci][s % 3] + 12 + (bar >= 2 ? 12 : 0)), t, STEP * 0.7, 0.012 + bar * 0.007);
        return;
      }
      tone(drums, "sawtooth", mtof(bn), t, STEP * 0.8, 0.09);
      if (s16 === 0 && (bar === 4 || bar === 12)) crash(t);
      const pat = BREAKS[bar % 4 === 3 ? 3 + (Math.random() < 0.5 ? 1 : 0) : bar % 4];
      const ch = pat[s16];
      if (ch === "K") kick(t, 0.6);
      else if (ch === "S") snare(t, 0.3);
      else if (ch === "g") snare(t, 0.1);
      else if (ch === "x") { snare(t, 0.22); snare(t + STEP / 2, 0.18); }
      if (!(s16 & 1) && ch !== "K") hat(t, 0.05);
      if (s16 === 4 || s16 === 12) clap(t);
      const ls = climax ? 64 + ((s - 192) & 63) : (s - 64) & 127;
      const ld = LEAD.get(ls);
      if (ld) {
        const n = ld[0] + (climax ? 12 : 0);
        if (climax && (bar & 1) && s16 >= 12) for (let k = 0; k < 4; k++) tone(music, "square", mtof(n), t + (k * STEP) / 2, (STEP / 2) * 0.8, 0.06);
        else tone(music, "square", mtof(n), t, STEP * ld[1] * 0.9, 0.07, 0, ld[1] >= 3 ? 0.02 : 0);
      }
      tone(music, "pulse", mtof(CHORDS[ci][s % 3] + 24), t, STEP * 0.5, 0.02);
      if (boost > 0) {
        hat(t + STEP / 2, 0.06);
        if (s16 & 1) kick(t, 0.22);
        if ((s16 & 3) === 3) { snare(t + STEP / 4, 0.12); snare(t + (STEP * 3) / 4, 0.12); }
        if (s16 === 8) clap(t, 0.2);
      }
    }
    // Track 3: "Snowfall Shuffle" (G major, 120 BPM)
    const X_ROOT = [43, 40, 36, 38];
    const X_CH = [[67, 71, 74], [64, 67, 71], [60, 64, 67], [62, 66, 69]];
    const X_LEAD = new Map([
      [0, 71, 2], [2, 74, 2], [4, 79, 4], [8, 78, 2], [10, 76, 2], [12, 74, 4],
      [16, 76, 2], [18, 79, 2], [20, 71, 4], [24, 72, 2], [26, 71, 2], [28, 69, 4],
      [32, 72, 2], [34, 76, 2], [36, 79, 4], [40, 81, 2], [42, 79, 2], [44, 76, 4],
      [48, 78, 2], [50, 76, 2], [52, 74, 2], [54, 72, 2], [56, 71, 2], [58, 69, 2], [60, 74, 4],
      [64, 79, 1], [65, 78, 1], [66, 79, 2], [68, 74, 2], [70, 71, 2], [72, 79, 2], [74, 81, 2], [76, 83, 4],
      [80, 83, 2], [82, 81, 2], [84, 79, 2], [86, 76, 2], [88, 79, 4], [92, 71, 4],
      [96, 72, 2], [98, 76, 2], [100, 81, 2], [102, 79, 2], [104, 76, 2], [106, 72, 2], [108, 76, 4],
      [112, 74, 2], [114, 78, 2], [116, 81, 4], [120, 79, 8],
    ].map(([s, n, l]) => [s, [n, l]]));
    function xmasStep(s, t) {
      const bar = (s >> 4) & 7, ci = bar & 3, s16 = s & 15;
      if ((s16 & 3) === 0) tone(music, "triangle", mtof(X_ROOT[ci] + (s16 === 8 ? 7 : 0)), t, STEP * 3.5, 0.3);
      if (s16 === 0) for (const n of X_CH[ci]) tone(music, "triangle", mtof(n), t, STEP * 15, 0.03);
      const ld = X_LEAD.get(s);
      if (ld) bell(t, ld[0] + 12, Math.min(1.2, STEP * ld[1] * 1.4));
      if (s16 & 1) tone(music, "sine", mtof(X_CH[ci][(s >> 1) % 3] + 24), t, 0.12, 0.018);
      hat(t, (s16 & 2) ? 0.06 : 0.03, music);
      if (bar >= 4 && (s16 & 1)) noise(music, t, 0.05, 0.04, "highpass", 9000);
      if (s16 === 0 || s16 === 8) kick(t, 0.35, music);
      if (s16 === 4 || s16 === 12) noise(music, t, 0.16, 0.1, "bandpass", 3000);
    }
    // Track 4: "Pumpkin Creep" (E phrygian, 112 BPM)
    const H_BASS = [[40, 47, 40, 47, 43, 47, 40, 46], [41, 48, 41, 48, 45, 48, 41, 40], [40, 47, 40, 47, 43, 47, 40, 46], [35, 42, 45, 47, 35, 42, 39, 42]];
    const H_CH = [[64, 67, 71], [65, 69, 72], [64, 67, 71], [63, 66, 69]];
    const H_LEAD = new Map([
      [0, 71, 3], [3, 72, 1], [4, 71, 2], [6, 67, 2], [8, 64, 4], [12, 65, 2], [14, 67, 2],
      [16, 69, 3], [19, 70, 1], [20, 69, 2], [22, 65, 2], [24, 72, 4], [28, 70, 2], [30, 69, 2],
      [32, 67, 2], [34, 71, 2], [36, 76, 4], [40, 74, 2], [42, 72, 2], [44, 71, 4],
      [48, 75, 2], [50, 78, 2], [52, 81, 2], [54, 78, 2], [56, 75, 4], [60, 71, 4],
    ].map(([s, n, l]) => [s, [n, l]]));
    function halloweenStep(s, t) {
      const bar = (s >> 4) & 7, ci = bar & 3, s16 = s & 15, second = bar >= 4;
      if (!(s16 & 1)) { const n = H_BASS[ci][s16 >> 1]; tone(music, "triangle", mtof(n), t, STEP * 1.2, 0.3); tone(music, "square", mtof(n), t, STEP * 0.5, 0.03); }
      const ld = H_LEAD.get(s & 63);
      if (ld) tone(music, "sine", mtof(ld[0] + (second ? 12 : 0)), t, STEP * ld[1] * 1.05, 0.11, 0, 0.035);
      if (s16 === 2 || s16 === 6 || s16 === 10 || s16 === 14) for (const n of H_CH[ci]) tone(music, "square", mtof(n), t, STEP * 0.6, 0.018);
      if (s16 === 3 || s16 === 11) noise(music, t, 0.03, 0.12, "bandpass", 2500);
      if (s16 === 0 || s16 === 8) kick(t, 0.45, music);
      if (s16 === 12) snare(t, 0.12, music);
      if (second && (s16 & 1)) tone(music, "triangle", mtof(H_CH[ci][Math.floor(Math.random() * 3)] + 24), t, 0.06, 0.04);
      if (bar === 7 && s16 === 14) noise(music, t, 0.5, 0.08, "highpass", 3000);
    }
    // Track 5: "Clauderella's Dream" — generative: lydian pads + arps, a random-walk bell melody, key shifts per chapter
    let dreamKey = 0, dMel = 7;
    const D_SCALE = [0, 2, 4, 6, 7, 9, 11], D_PROG = [[0, 2, 4], [1, 3, 5], [4, 6, 8], [5, 7, 9]];
    const dn = (deg, oct) => 60 + dreamKey + D_SCALE[((deg % 7) + 7) % 7] + 12 * (Math.floor(deg / 7) + oct);
    function dreamStep(s, t) {
      const s16 = s & 15, bar = s >> 4, ch = D_PROG[bar & 3];
      if (s16 === 0) { for (const dg of ch) tone(music, "triangle", mtof(dn(dg, -1)), t, STEP * 15, 0.035); tone(music, "sine", mtof(dn(ch[0], -2)), t, STEP * 7, 0.25); }
      if (s16 === 8) tone(music, "sine", mtof(dn(ch[0], -2)), t, STEP * 7, 0.2);
      tone(music, "pulse", mtof(dn(ch[(s * 2 + (s >> 3)) % 3] + (s16 & 4 ? 7 : 0), 0)), t, STEP * 0.7, 0.02);
      if ((s16 & 1) === 0 && Math.random() < 0.55) { dMel = clamp(dMel + [-2, -1, 1, 2, 0][Math.floor(Math.random() * 5)], 3, 14); bell(t, dn(dMel, 0) + 12, STEP * 3, 0.06); }
      if (s16 === 0 || s16 === 10) kick(t, 0.3, music);
      if (s16 === 4 || s16 === 12) noise(music, t, 0.12, 0.06, "bandpass", 5000);
      if (s16 & 1) hat(t, 0.025, music);
    }
    const SONGS = {
      dream: { bpm: 128, len: 64, step: dreamStep },
      caprese: { bpm: 138, len: 128, step: capreseStep },
      overdrive: { bpm: 174, len: 256, step: overdriveStep },
      xmas: { bpm: 120, len: 128, step: xmasStep },
      halloween: { bpm: 112, len: 128, step: halloweenStep },
    };
    // The scheduler runs one 16th-note step at a time. A glitch rewrites what that step plays:
    // layer (a 2nd song on top), switch (a different song), stutter (32nd-note repeats),
    // xpose (pitch jump), reverse (steps run backwards) and tape (slows down + filter dive).
    function scheduler() {
      if (!ac || !playing) return;
      while (nextT < ac.currentTime + 0.15) {
        const g = glitch;
        let s = step, sng = song, stepLen = STEP;
        if (g) {
          if (g.type === "stutter") s = g.hold + (g.n & 1);
          else if (g.type === "reverse") s = (((g.hold - g.n) % song.len) + song.len) % song.len;
          else if (g.type === "switch") sng = SONGS[g.other];
          else if (g.type === "tape") stepLen = STEP * (1 + g.n * 0.09);
          xpose = g.type === "xpose" ? g.xp : 0;
        }
        sng.step(s % sng.len, nextT);
        if (g && g.type === "stutter") sng.step(s % sng.len, nextT + STEP / 2);
        if (g && g.type === "layer") { const m = music; music = layerBus; SONGS[g.other].step(s % SONGS[g.other].len, nextT); music = m; }
        if (g) {
          g.n++;
          if (g.n >= g.len) {
            glitch = null; xpose = 0;
            filt.frequency.cancelScheduledValues(nextT); filt.frequency.setValueAtTime(g.type === "tape" ? 400 : 18000, nextT);
            filt.frequency.exponentialRampToValueAtTime(18000, nextT + 0.35);
          }
        }
        nextT += stepLen; step = (step + 1) % song.len;
      }
    }
    const GLITCHES = ["layer", "switch", "stutter", "xpose", "reverse", "tape"];
    function triggerGlitch(kind) {
      if (!ac || !playing || glitch) return null;
      const k = GLITCHES.includes(kind) ? kind : GLITCHES[Math.floor(Math.random() * GLITCHES.length)];
      const others = Object.keys(SONGS).filter((n) => n !== cur);
      glitch = { type: k, n: 0, len: k === "stutter" ? 8 : k === "tape" ? 12 : k === "reverse" ? 16 : 32, other: others[Math.floor(Math.random() * others.length)], hold: step & ~1, xp: [12, -12, 7, -5][Math.floor(Math.random() * 4)] };
      if (k === "tape") { const t = ac.currentTime; filt.frequency.cancelScheduledValues(t); filt.frequency.setValueAtTime(18000, t); filt.frequency.exponentialRampToValueAtTime(300, t + glitch.len * STEP * 1.5); }
      sfx("glitch");
      return k;
    }
    function play(name) {
      if (!ac || !SONGS[name]) return;
      if (cur === name && playing) return;
      stop();
      cur = name; song = SONGS[name]; STEP = 60 / song.bpm / 4;
      filt.frequency.cancelScheduledValues(ac.currentTime); filt.frequency.setValueAtTime(18000, ac.currentTime);
      playing = true; step = 0; nextT = ac.currentTime + 0.06; timer = setInterval(scheduler, 25);
    }
    function stop() { playing = false; glitch = null; xpose = 0; if (timer) { clearInterval(timer); timer = null; } }
    function resume() { if (cur) play(cur); }
    function toggleMusic() { musicOn = !musicOn; if (musicBus) musicBus.gain.setTargetAtTime(musicOn ? 0.6 : 0, ac.currentTime, 0.05); return musicOn; }
    function setBoost(v) { boost = v; }
    function seq(notes, wave, dur, vol) {
      const t0 = ac.currentTime + 0.01;
      notes.forEach((n, i) => { if (n) tone(sfxBus, wave, 440 * Math.pow(2, (n - 69) / 12), t0 + i * dur, dur * 1.1, vol); });
    }
    function sfx(name) {
      if (!ac) return;
      const t = ac.currentTime + 0.005;
      switch (name) {
        case "gem": seq([81, 88, 93], "square", 0.045, 0.08); break;
        case "clock": seq([72, 79, 84, 91], "pulse", 0.05, 0.1); break;
        case "boing": tone(sfxBus, "square", 520, t, 0.28, 0.09, 130); tone(sfxBus, "triangle", 260, t, 0.28, 0.2, 65); break;
        case "thud": tone(sfxBus, "sine", 140, t, 0.12, 0.4, 50); noise(sfxBus, t, 0.08, 0.15, "lowpass", 800); break;
        case "crash": tone(sfxBus, "sine", 120, t, 0.25, 0.5, 35); noise(sfxBus, t, 0.25, 0.3, "lowpass", 1200); break;
        case "boost": noise(sfxBus, t, 0.45, 0.25, "bandpass", 300, 5000); tone(sfxBus, "sawtooth", 200, t, 0.4, 0.05, 800); break;
        case "roll": tone(sfxBus, "square", 180, t, 0.22, 0.07, 900); noise(sfxBus, t, 0.3, 0.18, "bandpass", 500, 4000); break;
        case "jump": tone(sfxBus, "square", 300, t, 0.18, 0.07, 760); break;
        case "land": tone(sfxBus, "triangle", 160, t, 0.08, 0.2, 70); break;
        case "spin": tone(sfxBus, "pulse", 500, t, 0.25, 0.05, 1000, 0.08); break;
        case "fall": tone(sfxBus, "square", 700, t, 0.9, 0.07, 80); break;
        case "warp": noise(sfxBus, t, 0.6, 0.25, "bandpass", 200, 6000); tone(sfxBus, "sawtooth", 110, t, 0.6, 0.06, 1760); break;
        case "ring": seq([84, 91, 96], "pulse", 0.04, 0.09); break;
        case "milk": tone(sfxBus, "sine", 320, t, 0.09, 0.25, 180); tone(sfxBus, "sine", 320, t + 0.12, 0.09, 0.25, 180); seq([0, 0, 0, 79, 84], "triangle", 0.06, 0.14); break;
        case "yawn": tone(sfxBus, "triangle", 420, t, 0.7, 0.18, 180, 0.03); break;
        case "drift": noise(sfxBus, t, 0.2, 0.15, "highpass", 3000); break;
        case "mini": tone(sfxBus, "square", 500, t, 0.25, 0.08, 1500); break;
        case "glitch": noise(sfxBus, t, 0.09, 0.14, "bandpass", 3000, 300); tone(sfxBus, "square", 2000, t, 0.08, 0.05, 90); break;
        case "open": seq([72, 76, 79, 84, 0, 84], "square", 0.08, 0.09); seq([60, 64, 67, 72, 0, 72], "triangle", 0.08, 0.2); break;
        case "win": seq([72, 76, 79, 84, 79, 84, 88, 0, 91], "square", 0.1, 0.09); seq([48, 52, 55, 60, 55, 60, 64, 0, 67], "triangle", 0.1, 0.25); break;
        case "lose": seq([67, 66, 63, 60, 55], "sawtooth", 0.16, 0.07); break;
        case "tick": tone(sfxBus, "square", 1200, t, 0.03, 0.05); break;
        case "beep": tone(sfxBus, "square", 660, t, 0.12, 0.08); break;
        case "go": tone(sfxBus, "square", 1320, t, 0.3, 0.08); break;
        case "need": seq([60, 56], "square", 0.1, 0.07); break;
        case "move": tone(sfxBus, "square", 880, t, 0.04, 0.05); break;
        case "select": seq([76, 83], "square", 0.06, 0.08); break;
        case "denied": tone(sfxBus, "square", 150, t, 0.15, 0.08); break;
        case "lap": seq([79, 84, 88], "pulse", 0.07, 0.1); break;
      }
    }
    function setDreamKey(k) { dreamKey = [0, 5, -3, 2, 7, -5, 4][k % 7]; }
    return { init, sfx, play, stop, resume, toggleMusic, setBoost, glitch: triggerGlitch, setDreamKey };
  })();

  // ---------- Save data (JSON) ----------
  const save = { version: 1, character: "man", unlocked: 1, completed: [], bestTime: [], current: null, hi: 0, races: {}, glitch: true, clauderella: { best: 0, bestEasy: 0, chapter: 0 }, clEasy: false };
  const clampInt = (v, a, b, d) => { v = Math.floor(Number(v)); return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
  function applySave(d) {
    if (!d || typeof d !== "object" || d.version !== 1) throw new Error("bad save");
    save.character = HERO_ORDER.includes(d.character) ? d.character : "man";
    save.unlocked = clampInt(d.unlocked, 1, LEVELS.length, 1);
    save.completed = LEVELS.map((_, i) => !!(Array.isArray(d.completed) && d.completed[i]));
    save.bestTime = LEVELS.map((_, i) => clampInt(Array.isArray(d.bestTime) ? d.bestTime[i] : 0, 0, 999, 0));
    save.hi = clampInt(d.hi, 0, 1e9, 0);
    const c = d.current;
    save.current = c && typeof c === "object"
      ? { level: clampInt(c.level, 0, LEVELS.length - 1, 0), loop: clampInt(c.loop, 0, 99, 0), score: clampInt(c.score, 0, 1e9, 0), lives: clampInt(c.lives, 1, 99, 3) }
      : null;
    const rs = d.races && typeof d.races === "object" ? d.races : {};
    save.races = {};
    for (const t of TRACK_DEFS) {
      const r = (rs[t.id] && typeof rs[t.id] === "object" && rs[t.id]) || (t.id === "rainbow" && d.race && typeof d.race === "object" && d.race) || {};
      save.races[t.id] = { bestPlace: clampInt(r.bestPlace, 0, 6, 0), bestTime: clampInt(r.bestTime, 0, 99999, 0) };
    }
    save.glitch = d.glitch !== false;
    const cl = d.clauderella && typeof d.clauderella === "object" ? d.clauderella : {};
    save.clauderella = { best: clampInt(cl.best, 0, 1e9, 0), bestEasy: clampInt(cl.bestEasy, 0, 1e9, 0), chapter: clampInt(cl.chapter, 0, 999, 0) };
    save.clEasy = !!d.clEasy;
  }
  for (const t of TRACK_DEFS) save.races[t.id] = { bestPlace: 0, bestTime: 0 };
  function writeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* storage unavailable */ } }
  try { const raw = localStorage.getItem(SAVE_KEY); if (raw) applySave(JSON.parse(raw)); } catch (e) { /* fresh start */ }

  function exportSave() {
    const json = JSON.stringify(save, null, 2);
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      a.download = "mozzarella-save.json";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { /* downloads blocked */ }
    try { if (navigator.clipboard) navigator.clipboard.writeText(json).catch(() => {}); } catch (e) { /* no clipboard */ }
    say("SAVE EXPORTED + COPIED", 2.2, UI.green);
  }
  const fileInput = document.getElementById("loadFile");
  if (fileInput) {
    fileInput.addEventListener("change", () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      f.text().then((txt) => { applySave(JSON.parse(txt)); writeSave(); buildMenu(); say("SAVE LOADED!", 2, UI.green); Snd.sfx("select"); })
        .catch(() => { say("THAT FILE IS NOT A SAVE", 2, UI.red); Snd.sfx("denied"); })
        .finally(() => { fileInput.value = ""; });
    });
  }

  // ---------- Shared state ----------
  const game = { levelIdx: 0, loop: 0, score: 0, lives: 3 };
  const P = { x: 0, z: 0, a: 0, v: 0, kx: 0, kz: 0, turn: 0, boost: 0, run: 0, bonkCD: 0, roll: false, y: 0, vy: 0, air: false, spinCD: 0, energy: 100, tired: false };
  const particles = [];
  let weather = [];
  let L = null, mode = "title", modeT = 0, time = 0, camDist = CAM_DIST, shake = 0, spinRoll = 0, ttWobble = 0, pausedFrom = "play";
  let msg = null, msgCD = 0, lastTick = 99, beeps = 0, tally = null, musicOn = true, lastUpTap = -9;
  let menu = [], menuIdx = 0, levelSel = 0, charSel = "man", charReturn = "title", trackSel = 0;
  let gfx = 0, glitchTimer = 14, glitchMsg = null;
  const hero = () => HERO_DEF[save.character];
  const sprites = () => HEROES[save.character];
  const MENU_MODES = new Set(["title", "select", "levels", "tracks"]);
  const RACE_MODES = new Set(["rintro", "race", "rfinish"]);
  const STARS = Array.from({ length: 160 }, (_, i) => { const az = i * 2.39996, el = Math.asin(((i * 0.618034) % 1) * 2 - 1); return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el), i % 7]; });

  function say(text, t = 1.6, col = UI.cream) { msg = { text, t, col }; }
  function saveHi() { if (game.score > save.hi) save.hi = game.score; writeSave(); }
  function musicGlitch(kind, chance = 1, manual = false) {
    if (!manual && (!save.glitch || Math.random() > chance)) return;
    const k = Snd.glitch(kind);
    if (k) { gfx = 0.32; glitchMsg = { text: `GLITCH: ${k.toUpperCase()}`, t: 1.4 }; }
  }

  // ---------- Maze levels ----------
  function loadLevel(i) {
    const def = LEVELS[i], rows = def.map;
    COL = makeTheme(def.theme); fogNear = FOG_NEAR; fogFar = VIEW;
    const w = rows[0].length * 2, h = rows.length * 2, grid = new Uint8Array(w * h);
    const gems = [], bumpers = [], clocks = [], hurdles = [], tables = [];
    let exit = null, start = null, sr = 1, sc = 1;
    const at = (r, c) => (rows[r] && rows[r][c]) || "#";
    rows.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        const ch = row[c], cx = c * 2 + 1, cz = r * 2 + 1;
        const fill = (v) => { for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) grid[(r * 2 + dz) * w + c * 2 + dx] = v; };
        if (ch === "#") fill(1);
        else if (ch === ">") fill(2);
        else if (ch === "E") { fill(3); exit = { x: cx, z: cz }; }
        else if (ch === "@") { fill(4); tables.push({ x: cx, z: cz, dir: tables.length % 2 ? -1 : 1 }); }
        else if (ch === "~") fill(5);
        else if (ch === "o") gems.push({ x: cx, z: cz, taken: false, ph: Math.random() * 6 });
        else if (ch === "B") bumpers.push({ x: cx, z: cz, hit: 0 });
        else if (ch === "T") clocks.push({ x: cx, z: cz, taken: false });
        else if (ch === "S") { start = { x: cx, z: cz }; sr = r; sc = c; }
        else if (ch === "H") {
          const alongZ = at(r, c - 1) === "#" && at(r, c + 1) === "#";
          const hx = alongZ ? 1 : 0.15, hz = alongZ ? 0.15 : 1, parts = [];
          for (let k = 0; k < 4; k++) {
            const a0 = -1 + k * 0.5, a1 = a0 + 0.5;
            parts.push(alongZ ? box(cx + a0, cx + a1, 0, HURDLE_H, cz - hz, cz + hz, k & 1) : box(cx - hx, cx + hx, 0, HURDLE_H, cz + a0, cz + a1, k & 1));
          }
          hurdles.push({ x: cx, z: cz, hx, hz, parts });
        }
      }
    });
    // milk bottles: spread evenly over plain floor blocks away from the start
    const cand = [];
    rows.forEach((row, r) => { for (let c = 0; c < row.length; c++) if (row[c] === "." && Math.abs(r - sr) + Math.abs(c - sc) > 3) cand.push([c, r]); });
    const milkN = Math.max(3, Math.round(gems.length / 4)), milks = [];
    for (let k = 0; k < milkN && cand.length; k++) { const [c, r] = cand[Math.floor(((k + 0.5) / milkN) * cand.length)]; milks.push({ x: c * 2 + 1, z: r * 2 + 1, taken: false, back: 0 }); }
    const ao = new Float32Array(w * h);
    const sol = (x, z) => x < 0 || z < 0 || x >= w || z >= h || grid[z * w + x] === 1;
    for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
      const orth = sol(x - 1, z) + sol(x + 1, z) + sol(x, z - 1) + sol(x, z + 1);
      const diag = sol(x - 1, z - 1) + sol(x + 1, z - 1) + sol(x - 1, z + 1) + sol(x + 1, z + 1);
      ao[z * w + x] = Math.max(0.62, 1 - 0.09 * orth - 0.05 * diag);
    }
    L = { idx: i, def, w, h, grid, ao, gems, bumpers, clocks, hurdles, tables, milks, exit, start, need: Math.min(def.need, gems.length), got: 0, open: false, time: Math.round(def.time * Math.pow(0.85, game.loop)) };
    Object.assign(P, { x: start.x, z: start.z, a: def.angle, v: 0, kx: 0, kz: 0, turn: 0, boost: 0, run: 0, bonkCD: 0, roll: false, y: 0, vy: 0, air: false, spinCD: 0, energy: 100, tired: false, ma: def.angle });
    camDist = CAM_DIST; particles.length = 0; msg = null; lastTick = 99; shake = 0; spinRoll = 0; ttWobble = 0; FOC = BASE_FOC;
    initWeather(COL.weather);
    Snd.setBoost(0);
  }
  function attract() { game.loop = 0; loadLevel(0); }
  const cell = (tx, tz) => (tx < 0 || tz < 0 || tx >= L.w || tz >= L.h ? -1 : L.grid[tz * L.w + tx]);
  const solid = (tx, tz) => { const v = cell(tx, tz); return v === -1 || v === 1; };
  const hits = (x, z, r) =>
    solid(Math.floor(x - r), Math.floor(z - r)) || solid(Math.floor(x + r), Math.floor(z - r)) ||
    solid(Math.floor(x - r), Math.floor(z + r)) || solid(Math.floor(x + r), Math.floor(z + r));

  // ---------- Racing: track building ----------
  const HALF = 3.5, SEG = 1.5;
  const SEC_THEME = { 0: ["space", 25, 80], 1: ["mine", 6, 42], 2: ["comet", 30, 95], 3: ["comet", 25, 85], 4: ["glacier", 25, 85], 5: ["glacier", 6, 50], 6: ["magma", 25, 90] };
  const RACERS = [
    { name: "ROTTEN RALPH", kart: "#3b7dff", max: 17.8 }, { name: "SAUCY SAL", kart: "#ffd84a", max: 18.3 },
    { name: "BIG BEEFSTEAK", kart: "#b45cff", max: 18.7 }, { name: "CHERRY CHUCK", kart: "#5ee36b", max: 17.2 },
    { name: "ROMA RITA", kart: "#ff8a1e", max: 19.1 },
  ];
  const TRK_CACHE = {};
  let TRK = null, RD = TRACK_DEFS[0];
  function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function buildTrack(def) {
    const C = def.ctrl, n = C.length, dense = [];
    for (let i = 0; i < n; i++) {
      const p0 = C[(i - 1 + n) % n], p1 = C[i], p2 = C[(i + 1) % n], p3 = C[(i + 2) % n];
      for (let k = 0; k < 40; k++) {
        const t = k / 40, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]), f(p0[2], p1[2], p2[2], p3[2])]);
      }
    }
    const cum = [0];
    for (let i = 1; i <= dense.length; i++) { const a = dense[i - 1], b = dense[i % dense.length]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[2] - a[2])); }
    const total = cum[dense.length], N = Math.round(total / SEG), seg = total / N;
    const T = {
      N, seg, def, x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), a: new Float32Array(N), nx: new Float32Array(N), nz: new Float32Array(N),
      curv: new Float32Array(N), bank: new Float32Array(N), fly: new Float32Array(N), flag: new Uint8Array(N), sec: new Uint8Array(N).fill(def.base), rings: [], rocks: [], milk: [], ramps: [], warps: [], gap0: -999, gapN: 6, twist: new Float32Array(N), twistRate: new Float32Array(N),
    };
    let j = 0;
    for (let k = 0; k < N; k++) {
      const d = k * seg;
      while (cum[j + 1] < d) j++;
      const a = dense[j], b = dense[(j + 1) % dense.length], u = (d - cum[j]) / (cum[j + 1] - cum[j] || 1);
      T.x[k] = a[0] + (b[0] - a[0]) * u; T.y[k] = a[1] + (b[1] - a[1]) * u; T.z[k] = a[2] + (b[2] - a[2]) * u;
    }
    const ctrlS = (c) => (c >= n ? 0 : Math.round(cum[c * 40] / seg) % N);
    for (const [a, b, kind] of def.sections) { const s1 = ctrlS(b); for (let k = ctrlS(a); k !== s1; k = (k + 1) % N) T.sec[k] = kind; }
    for (let k = 0; k < N; k++) {
      const p = (k - 1 + N) % N, q = (k + 1) % N;
      T.a[k] = Math.atan2(T.x[q] - T.x[p], T.z[q] - T.z[p]);
      T.nx[k] = -Math.cos(T.a[k]); T.nz[k] = Math.sin(T.a[k]);
    }
    const raw = new Float32Array(N);
    for (let k = 0; k < N; k++) raw[k] = wrapPi(T.a[(k + 1) % N] - T.a[(k - 1 + N) % N]) / (2 * seg);
    for (let k = 0; k < N; k++) { let s = 0; for (let o = -3; o <= 3; o++) s += raw[(k + o + N) % N]; T.curv[k] = s / 7; }
    let best = -999;
    if (def.gap) {                       // straightest window in the back half -> boost, ramp, gap
      let bestSum = 1e9;
      for (let k = Math.floor(N * 0.35); k < Math.floor(N * 0.8); k++) { let s = 0; for (let o = 0; o < 28; o++) s += Math.abs(T.curv[(k + o) % N]); if (s < bestSum) { bestSum = s; best = k; } }
      T.gap0 = best + 12;
      for (let o = 0; o < 4; o++) T.flag[(best + 2 + o) % N] |= 1;
      for (let o = 0; o < 3; o++) { const k = (best + 9 + o) % N; T.flag[k] |= 2; T.y[k] += 0.3 * (o + 1); T.ramps.push(k); }
      for (let o = 0; o < T.gapN; o++) T.flag[(T.gap0 + o) % N] |= 4;
    }
    const inGapZone = (k) => def.gap && ((k - best + N) % N) < 24;
    for (const [lo, hi] of [[0.08, 0.3], [0.82, 0.95], [0.5, 0.62]]) {
      let bk = -1, bs = 1e9;
      for (let k = Math.floor(N * lo); k < Math.floor(N * hi); k++) {
        if (T.sec[k] === K_SHIP || inGapZone(k)) continue;
        let s = 0; for (let o = 0; o < 10; o++) s += Math.abs(T.curv[(k + o) % N]);
        if (s < bs) { bs = s; bk = k; }
      }
      if (bk >= 0) for (let o = 0; o < 4; o++) T.flag[(bk + 3 + o) % N] |= 1;
    }
    for (let k = 0; k < N; k++) {
      const kind = T.sec[k];
      if (kind === K_RAINBOW || kind === K_ICE || kind === K_LAVA) {
        T.bank[k] = inGapZone(k) ? 0 : clamp(T.curv[k] * 6, -0.32, 0.32);
        if (!inGapZone(k) && T.curv[k] > 0.03) T.flag[k] |= 8;
        if (!inGapZone(k) && T.curv[k] < -0.03) T.flag[k] |= 16;
      } else if (kind === K_MINE) { T.bank[k] = clamp(T.curv[k] * 3, -0.15, 0.15); T.flag[k] |= 24; }
      else if (kind === K_OPEN) { T.bank[k] = clamp(T.curv[k] * 6, -0.3, 0.3); T.flag[k] |= 24; }
      T.fly[k] = T.y[k];
      T.twistRate[k] = kind === K_TUBE ? 0.075 : 0;
      T.twist[k] = (k ? T.twist[k - 1] : 0) + T.twistRate[k];
    }
    if (def.warps) for (const fr of [0.27, 0.64]) {
      let k = Math.floor(N * fr), guard = 0;
      while ((inGapZone(k) || T.sec[k] !== def.base) && guard++ < N) k = (k + 5) % N;
      T.flag[k] |= 64; T.warps.push(k);
    }
    if (def.gap) {
      const y0 = T.y[(T.gap0 - 1 + N) % N], y1 = T.y[(T.gap0 + T.gapN) % N];
      for (let o = 0; o < T.gapN; o++) { const u = (o + 1) / (T.gapN + 1), k = (T.gap0 + o) % N; T.y[k] = y0 + (y1 - y0) * u; T.fly[k] = T.y[k] + 2.4 * Math.sin(Math.PI * u); }
    }
    const rnd = mulberry(def.seed || 7);
    for (let k = 0; k < N; k++) {
      if (T.sec[k] !== K_SHIP) continue;
      if (k % 9 === 0) { T.flag[k] |= 32; T.rings.push(k); }
      if (k % 5 === 2 && rnd() < 0.8) T.rocks.push({ i: k, lat: rnd() * 9 - 4.5, alt: 0.6 + rnd() * 4.2, r: 0.55 + rnd() * 0.7, spin: 0.5 + rnd() * 2 });
    }
    for (let k = 30; k < N - 10; k += 55) {
      if (inGapZone(k)) continue;
      T.milk.push({ i: k, lat: Math.floor(k / 55) % 2 ? 1.6 : -1.6, alt: T.sec[k] === K_SHIP ? 2.5 : 0.45, away: 0 });
    }
    for (const o of T.rocks.concat(T.milk)) { o.x = T.x[o.i] + T.nx[o.i] * o.lat; o.y = T.y[o.i] + o.alt; o.z = T.z[o.i] + T.nz[o.i] * o.lat; }
    return T;
  }
  function trackAt(s, lat) {
    const T = TRK, N = T.N, u = ((s % N) + N) % N, i = Math.floor(u), t = u - i, j = (i + 1) % N;
    const nx = T.nx[i] + (T.nx[j] - T.nx[i]) * t, nz = T.nz[i] + (T.nz[j] - T.nz[i]) * t;
    const bank = T.bank[i] + (T.bank[j] - T.bank[i]) * t;
    const y = T.y[i] + (T.y[j] - T.y[i]) * t + lat * Math.sin(bank), fly = T.fly[i] + (T.fly[j] - T.fly[i]) * t;
    return { x: T.x[i] + (T.x[j] - T.x[i]) * t + nx * lat, z: T.z[i] + (T.z[j] - T.z[i]) * t + nz * lat, y: Math.max(y, fly), a: T.a[i] + wrapPi(T.a[j] - T.a[i]) * t, i, flag: T.flag[i] };
  }
  function locate(x, z, hint) {
    const T = TRK, N = T.N;
    let best = hint, bd = 1e18;
    for (let o = -14; o <= 14; o++) { const i = (hint + o + N) % N, d = (x - T.x[i]) ** 2 + (z - T.z[i]) ** 2; if (d < bd) { bd = d; best = i; } }
    let i = best, j = (i + 1) % N, dx = T.x[j] - T.x[i], dz = T.z[j] - T.z[i];
    let t = ((x - T.x[i]) * dx + (z - T.z[i]) * dz) / (dx * dx + dz * dz);
    if (t < 0) { i = (best - 1 + N) % N; j = best; dx = T.x[j] - T.x[i]; dz = T.z[j] - T.z[i]; t = ((x - T.x[i]) * dx + (z - T.z[i]) * dz) / (dx * dx + dz * dz); }
    t = clamp(t, 0, 1);
    const nx = T.nx[i] + (T.nx[j] - T.nx[i]) * t, nz = T.nz[i] + (T.nz[j] - T.nz[i]) * t;
    const lat = (x - (T.x[i] + dx * t)) * nx + (z - (T.z[i] + dz * t)) * nz;
    const bank = T.bank[i] + (T.bank[j] - T.bank[i]) * t;
    return { i, t, lat, y: T.y[i] + (T.y[j] - T.y[i]) * t + lat * Math.sin(bank), flag: T.flag[i] };
  }

  // ---------- Racing: state & physics ----------
  const R = { racers: [], p: null, t: 0, finished: false, place: 0, camA: 0, camY: 0, turboT: 0, boostT: 0, bumpCD: 0, flash: 0, laps: 3, shipHint: false, warpT: 0 };
  const progressOf = (r) => (r.ai ? r.s : r.lap * TRK.N + r.i + r.t);
  function setSection(kind) { const [th, fn, ff] = SEC_THEME[kind]; COL = makeTheme(th); fogNear = fn; fogFar = ff; }
  function startRace(idx = trackSel) {
    trackSel = idx; RD = TRACK_DEFS[idx];
    TRK = TRK_CACHE[RD.id] || (TRK_CACHE[RD.id] = buildTrack(RD));
    for (const m of TRK.milk) m.away = 0;
    R.racers = []; R.t = 0; R.finished = false; R.place = 0; R.bumpCD = 0; R.flash = 0; R.laps = RD.laps; R.shipHint = false; R.warpT = 0;
    particles.length = 0; msg = null;
    initWeather(RD.theme === "glacier" ? "snow" : RD.theme === "magma" ? "embers" : null);
    const HD = hero(), pSlot = 3;
    for (let k = 0; k < 6; k++) {
      const s = -2 - k * 2.2, lat = k % 2 ? 1.7 : -1.7, pt = trackAt(s, lat);
      if (k === pSlot) {
        R.p = { ai: false, name: HD.last, kart: hex(HD.kart), x: pt.x, z: pt.z, y: pt.y, a: pt.a, v: 0, vy: 0, air: false, fall: false, fallT: 0, lat, i: pt.i, t: 0, lap: -1, hint: pt.i,
          turn: 0, charges: 3, finishTime: 0, ma: pt.a, sT: 0, th: 0, tube: false, ship: false, alt: 1.5, energy: 100, tired: false, drift: 0, driftT: 0, hopping: false, brT: 0, brDir: 1, secKind: TRK.sec[pt.i], lastLT: -9, lastRT: -9 };
        R.racers.push(R.p);
      } else {
        const d = RACERS[R.racers.filter((r) => r.ai).length];
        R.racers.push({ ai: true, name: d.name, kart: hex(d.kart), max: d.max, s, lat, lane: lat, laneT: rand(2, 4), v: 0, boostT: 0, x: pt.x, y: pt.y, z: pt.z, a: pt.a, finishTime: 0, ship: false, tube: false, th: 0, lastI: pt.i });
      }
    }
    setSection(R.p.secKind);
    R.camA = R.p.a; R.camY = R.p.y; R.turboT = 0; R.boostT = 0;
    mode = "rintro"; modeT = 0; beeps = 0; FOC = BASE_FOC; spinRoll = 0;
    Snd.play(RD.song || "overdrive"); Snd.setBoost(0);
    updateRaceCam(0);
  }
  function respawn(p) {
    const back = (p.i - (TRK.flag[p.i] & 4 ? 14 : 4) + TRK.N) % TRK.N, pt = trackAt(back, 0);
    Object.assign(p, { x: pt.x, z: pt.z, y: pt.y, a: pt.a, v: 0, vy: 0, air: false, fall: false, fallT: 0, hint: back, drift: 0 });
    if (back > p.i) p.lap--;
    p.i = back; R.camA = p.a; R.camY = p.y;
  }
  function raceJump() {
    const p = R.p;
    if (mode !== "race" || p.fall) return;
    if (p.ship) { shipBoost(); return; }
    if (!p.air) { p.air = true; p.vy = 4; p.hopping = true; Snd.sfx("jump"); }
  }
  function raceTurbo() {
    const p = R.p;
    if (mode === "race" && !p.ship && p.charges > 0 && R.turboT <= 0 && !R.finished) { p.charges--; R.turboT = 1.4; Snd.sfx("boost"); say("CHEESE TURBO!", 1, UI.orange); musicGlitch(null, 0.3); }
  }
  function shipBoost() {
    const p = R.p;
    if (R.turboT > 0 || R.finished) return;
    if (hero().energy) { if (p.energy >= 20) { p.energy -= 20; R.turboT = 1.2; Snd.sfx("boost"); } else Snd.sfx("denied"); }
    else if (p.charges > 0) { p.charges--; R.turboT = 1.2; Snd.sfx("boost"); say("AFTERBURNER!", 1, UI.orange); }
  }
  function barrelRoll(dir) { const p = R.p; if (mode === "race" && p.ship && p.brT <= 0) { p.brT = 0.5; p.brDir = dir; Snd.sfx("drift"); } }
  function lapCheck(prevI, i) {
    const N = TRK.N, p = R.p;
    if (prevI > N - 20 && i < 20) { p.lap++; if (p.lap >= 1 && p.lap < R.laps) { Snd.sfx("lap"); say(p.lap === R.laps - 1 ? "FINAL LAP!" : `LAP ${p.lap + 1}`, 1.5, UI.gold); } }
    else if (prevI < 20 && i > N - 20) p.lap--;
  }
  function raceEdges(p, loc) {
    if (p.fall || Math.abs(p.lat) <= HALF - 0.25) return;
    const right = p.lat > 0, rail = loc.flag & (right ? 8 : 16), T = TRK;
    if (rail) {
      const push = Math.abs(p.lat) - (HALF - 0.3), sg = right ? -1 : 1;
      p.x += T.nx[loc.i] * push * sg; p.z += T.nz[loc.i] * push * sg; p.v *= 0.97;
      if (R.bumpCD <= 0) { Snd.sfx("thud"); R.bumpCD = 0.4; shake = 0.12; }
    } else if (!p.air && Math.abs(p.lat) > HALF + 0.35) { p.air = true; p.vy = 0; p.fall = true; p.drift = 0; Snd.sfx("fall"); if (T.sec[loc.i] === K_LAVA) say("TOO HOT!", 1, UI.red); }
  }
  function updateKart(dt, tiredK) {
    const p = R.p, T = TRK, N = T.N, mul = RD.speed, ctl = !R.finished && mode === "race";
    const turnIn = ctl ? (held("left") ? 1 : 0) - (held("right") ? 1 : 0) : 0;
    p.turn += (turnIn - p.turn) * Math.min(1, dt * 10);
    const baseTurn = (save.character === "woman" ? 2.1 : 1.9) * clamp(Math.abs(p.v) / (8 * mul), 0.3, 1) * (mul > 1 ? 0.92 : 1);
    if (p.drift) {                                   // powerslide: tighter turn, sparks, mini-turbo on release
      p.driftT += dt;
      p.a += (p.drift * 1.05 + p.turn * 0.55) * baseTurn * dt;
      if (!held("jump") || p.v < 6 * mul || !ctl) {
        if (p.driftT > 1.5) { R.boostT = Math.max(R.boostT, 1.0); Snd.sfx("mini"); say("SUPER SLIDE BOOST!", 0.9, UI.blue); }
        else if (p.driftT > 0.7) { R.boostT = Math.max(R.boostT, 0.55); Snd.sfx("mini"); }
        p.drift = 0;
      } else if (Math.random() < 0.7) {
        const col = p.driftT > 1.5 ? [77, 195, 255] : p.driftT > 0.7 ? [255, 138, 30] : [255, 240, 200];
        particles.push({ x: p.x - Math.sin(p.a) * 1.0 + rand(-0.6, 0.6), y: p.y + 0.15, z: p.z - Math.cos(p.a) * 1.0, vx: rand(-1, 1), vy: rand(1, 2.5), vz: rand(-1, 1), life: 0.25, c: col });
      }
    } else p.a += p.turn * baseTurn * Math.sign(p.v || 1) * dt;
    const fast = R.turboT > 0 || R.boostT > 0;
    const top = (R.turboT > 0 ? 26 : R.boostT > 0 ? 24 : 18) * mul * tiredK;
    if (fast) p.v += Math.min(top - p.v, 30 * mul * dt);
    else if (ctl && held("up")) p.v += clamp(top - p.v, -25 * dt, 11 * mul * dt);
    else if (ctl && held("down")) p.v = Math.max(-5, p.v - 22 * mul * dt);
    else p.v -= Math.sign(p.v) * Math.min(Math.abs(p.v), (R.finished ? 8 : 4) * mul * dt);
    if (p.v > top) p.v = Math.max(top, p.v - 12 * mul * dt);
    const want = p.a - p.drift * 0.32;
    if (T.sec[p.i] === K_ICE) p.ma += wrapPi(want - p.ma) * (1 - Math.exp(-dt * 2.6)); else p.ma = want;   // ice: low grip
    p.x += Math.sin(p.ma) * p.v * dt; p.z += Math.cos(p.ma) * p.v * dt;
    const prevI = p.i, loc = locate(p.x, p.z, p.hint);
    p.hint = loc.i; p.i = loc.i; p.t = loc.t; p.lat = loc.lat;
    lapCheck(prevI, loc.i);
    const adv = (loc.i - prevI + N) % N;
    if (adv > 0 && adv < 10) for (let c = 1; c <= adv; c++) if (T.flag[(prevI + c) % N] & 64) { warpPlayer(); return; }
    const gap = loc.flag & 4;
    if (p.air) {
      p.vy -= 20 * dt; p.y += p.vy * dt;
      if (!gap && p.y <= loc.y) {
        p.y = loc.y; p.air = false; p.vy = 0; Snd.sfx("land"); shake = 0.06;
        if (p.hopping && held("jump") && turnIn && p.v > 8 * mul) { p.drift = turnIn; p.driftT = 0; Snd.sfx("drift"); }
        p.hopping = false;
      } else if (gap && p.y < loc.y - 1.2) { p.fall = true; p.drift = 0; Snd.sfx("fall"); }
    } else if (gap) { p.air = true; p.vy = 0; }
    else {
      p.y = loc.y;
      const nextFlag = T.flag[(loc.i + 1) % N];
      if ((loc.flag & 2) && (nextFlag & 4) && p.v > 2) { p.air = true; p.vy = p.v * 0.42 + 1; p.drift = 0; Snd.sfx("jump"); }
      if ((loc.flag & 1) && R.boostT < 0.7) { R.boostT = 1.1; Snd.sfx("boost"); musicGlitch(null, 0.2); }
    }
    raceEdges(p, loc);
  }
  // CLAUDE'S COMET RUN — ship handling: auto-throttle, altitude on up/down, gentle auto-align to the
  // corridor, rings that boost you, asteroid field, and a double-tap barrel roll that dodges sideways.
  function updateShip(dt, tiredK) {
    const p = R.p, T = TRK, N = T.N, mul = RD.speed, ctl = !R.finished && mode === "race";
    const turnIn = ctl ? (held("left") ? 1 : 0) - (held("right") ? 1 : 0) : 0;
    p.turn += (turnIn - p.turn) * Math.min(1, dt * 8);
    p.a += p.turn * 1.5 * dt + wrapPi(T.a[p.i] - p.a) * 1.6 * dt;
    if (ctl && held("up")) p.alt += 4.5 * dt;
    if (ctl && held("down")) p.alt -= 4.5 * dt;
    p.alt = clamp(p.alt, 0.6, 5);
    const top = (R.turboT > 0 || R.boostT > 0 ? 31 : 24) * mul * tiredK;
    p.v += clamp(top - p.v, -20 * dt, 22 * dt);
    let sx = 0, sz = 0;
    if (p.brT > 0) { p.brT -= dt; const rv = 10 * p.brDir; sx = -Math.cos(p.a) * rv; sz = Math.sin(p.a) * rv; }
    p.x += (Math.sin(p.a) * p.v + sx) * dt; p.z += (Math.cos(p.a) * p.v + sz) * dt;
    const prevI = p.i, loc = locate(p.x, p.z, p.hint);
    p.hint = loc.i; p.i = loc.i; p.t = loc.t; p.lat = loc.lat;
    lapCheck(prevI, loc.i);
    p.y = T.y[loc.i] + (T.y[(loc.i + 1) % N] - T.y[loc.i]) * loc.t + p.alt;
    if (Math.abs(p.lat) > 5.3) { const sg = p.lat > 0 ? -1 : 1, push = Math.abs(p.lat) - 5.3; p.x += T.nx[loc.i] * push * sg; p.z += T.nz[loc.i] * push * sg; p.v *= 0.985; }
    const adv = (loc.i - prevI + N) % N;
    if (adv > 0 && adv < 10) for (let k = (prevI + 1) % N, c = 0; c < adv; k = (k + 1) % N, c++) {
      if (!(T.flag[k] & 32)) continue;
      if (Math.abs(p.lat) < 2.1 && Math.abs(p.alt - 2.5) < 2.1) { R.boostT = Math.max(R.boostT, 0.9); Snd.sfx("ring"); game.score += 50; burst(p.x, p.y, p.z, RAINBOW, 10, 0); }
    }
    if (p.brT <= 0) for (const rk of T.rocks) {
      const di = Math.abs(rk.i - loc.i);
      if (di > 8 && di < N - 8) continue;
      if (Math.hypot(p.x - rk.x, p.y - rk.y, p.z - rk.z) < rk.r + 0.8 && R.bumpCD <= 0) {
        p.v *= 0.55; R.bumpCD = 0.6; shake = 0.35; Snd.sfx("crash"); burst(rk.x, rk.y, rk.z, [[150, 140, 130], [255, 138, 30]], 12, 0);
      }
    }
    particles.push({ x: p.x - Math.sin(p.a) * 1.5 + rand(-0.15, 0.15), y: p.y + 0.35, z: p.z - Math.cos(p.a) * 1.5, vx: 0, vy: 0, vz: 0, life: 0.22, c: R.turboT > 0 || R.boostT > 0 ? [77, 195, 255] : [255, 138, 30], g: 0 });
  }
  function updateRace(dt) {
    const p = R.p, T = TRK, N = T.N, HD = hero(), mul = RD.speed;
    R.t += dt; R.bumpCD -= dt; R.flash = Math.max(0, R.flash - dt); R.warpT -= dt; R.turboT -= dt; R.boostT -= dt;
    if (HD.energy && !R.finished && mode === "race") {          // Babyrella runs on milk
      let drain = 1;
      if (held("up") && p.v > 15 * mul && !p.ship) drain = 5;
      if (R.turboT > 0) drain = 14;
      if (held("down") && !p.ship) drain = -3;
      p.energy = clamp(p.energy - drain * dt, 0, 100);
      if (p.energy <= 0 && !p.tired) { p.tired = true; say("BABYRELLA IS SLEEPY! GRAB MILK!", 2, UI.blue); Snd.sfx("yawn"); }
      if (p.tired && p.energy > 25) p.tired = false;
    }
    const tiredK = p.tired ? 0.72 : HD.baby ? 1.08 : 1;
    if (p.fall) {
      p.fallT += dt; p.vy -= 25 * dt; p.y += p.vy * dt;
      p.x += Math.sin(p.a) * p.v * 0.6 * dt; p.z += Math.cos(p.a) * p.v * 0.6 * dt;
      if (p.fallT > 1.3) respawn(p);
    } else if (p.ship) updateShip(dt, tiredK);
    else if (p.tube) updateTube(dt, tiredK);
    else updateKart(dt, tiredK);
    for (const m of T.milk) {
      if (m.away > 0) { m.away -= dt; continue; }
      if (Math.hypot(p.x - m.x, p.z - m.z) < 1.5 && Math.abs(p.y - m.y) < 1.8) {
        m.away = 10; Snd.sfx("milk"); burst(m.x, m.y, m.z, [[255, 255, 255], [143, 211, 255]], 10);
        if (HD.energy) { p.energy = Math.min(100, p.energy + 55); say("GULP! MILK +55", 1.2, UI.blue); }
        else if (p.charges < 3) { p.charges++; say("MILK: +1 TURBO", 1.2, UI.blue); }
        else { R.boostT = Math.max(R.boostT, 0.8); say("MILK BOOST!", 1, UI.blue); }
      }
    }
    const kind = T.sec[p.i];
    if (!p.fall && kind !== p.secKind) {
      if (p.secKind === K_TUBE) exitTube();
      if (kind === K_TUBE) enterTube();
      else if (kind === K_SHIP) {
        p.ship = true; p.alt = clamp(p.y - T.y[p.i], 1.2, 4); p.air = false; p.drift = 0; R.flash = 0.45;
        say(R.shipHint ? "SHIP MODE!" : "CLAUDE'S COMET RUN! UP/DOWN=ALTITUDE", 2.2, UI.pink); R.shipHint = true;
        Snd.sfx("warp"); musicGlitch(Math.random() < 0.5 ? "switch" : "layer", 0.8);
      } else if (p.secKind === K_SHIP) { p.ship = false; p.air = true; p.vy = 0; R.flash = 0.3; say("TOUCHDOWN!", 1.2, UI.gold); Snd.sfx("warp"); }
      else if (kind === K_MINE) say("INTO THE MINES!", 1.4, UI.orange);
      p.secKind = kind; setSection(kind);
    }
    if (!R.finished && p.lap >= R.laps) finishRace();
    const pp = progressOf(p);
    R.racers.forEach((r, idx) => {
      if (!r.ai) return;
      const fi = ((Math.floor(r.s) % N) + N) % N, kindA = T.sec[fi], k = Math.abs(T.curv[(fi + 10) % N]);
      let target = r.max * mul * (kindA === K_SHIP ? 1.25 : 1) * (1 - Math.min(0.3, k * 5));
      if (T.flag[fi] & 1) r.boostT = 1;
      if (fi !== r.lastI) { if ((T.flag[fi] & 32) && Math.random() < 0.45) r.boostT = 0.8; if (T.flag[fi] & 64) { r.s += WARP_JUMP; r.boostT = 1; } r.lastI = fi; }
      if (r.boostT > 0) { r.boostT -= dt; target *= 1.3; }
      const lead = r.s - pp;
      if (lead < -25) target *= 1.08; else if (lead > 40) target *= 0.93;
      if (mode !== "race" && mode !== "rfinish") target = 0;
      if (r.finishTime) target *= 0.6;
      r.v += clamp(target - r.v, -15 * mul * dt, 10 * mul * dt);
      r.s += (r.v * dt) / T.seg;
      r.laneT -= dt;
      if (r.laneT <= 0) { r.lane = rand(-2.4, 2.4); r.laneT = rand(2, 5); }
      const ahead = pp - r.s;
      if (ahead > 0 && ahead < 4 && Math.abs(p.lat - r.lat) < 1.4) r.lane = clamp(p.lat > r.lat ? p.lat - 2 : p.lat + 2, -2.6, 2.6);
      r.lat += clamp(r.lane - r.lat, -2 * dt, 2 * dt);
      const pt = trackAt(r.s, r.lat);
      r.ship = kindA === K_SHIP; r.tube = kindA === K_TUBE;
      r.x = pt.x; r.z = pt.z; r.a = pt.a; r.y = pt.y + (r.ship ? 2.4 + Math.sin(R.t * 2 + idx) * 0.6 : 0);
      if (r.tube) {
        r.th = clamp(r.lat / 2.6, -1, 1) * 0.9 + Math.sin(R.t * 1.3 + idx) * 0.5;
        const c0 = trackAt(r.s, 0), ti = c0.i, sn = Math.sin(r.th) * TUBE_R * 0.97;
        r.x = c0.x + T.nx[ti] * sn; r.z = c0.z + T.nz[ti] * sn; r.y = c0.y + TUBE_R - Math.cos(r.th) * TUBE_R * 0.97;
      }
      if (!r.finishTime && r.s >= R.laps * N) r.finishTime = R.t;
      if (!p.fall && !p.ship && !r.ship && !p.tube && !r.tube) {
        const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz);
        if (d < 1.45 && Math.abs(p.y - r.y) < 1) {
          const push = (1.45 - d) / (d || 1);
          p.x += dx * push; p.z += dz * push; p.v *= 0.9; r.v *= 0.92;
          if (R.bumpCD <= 0) { Snd.sfx("boing"); R.bumpCD = 0.5; shake = 0.15; }
        }
      }
    });
    for (const k of T.ramps) {
      if (T.sec[k] !== K_LAVA || Math.random() > 0.6 || Math.hypot(T.x[k] - p.x, T.z[k] - p.z) > 70) continue;
      particles.push({ x: T.x[k] + T.nx[k] * rand(-3, 3), y: T.y[k] + 0.2, z: T.z[k] + T.nz[k] * rand(-3, 3), vx: rand(-0.5, 0.5), vy: rand(5, 10), vz: rand(-0.5, 0.5), life: rand(0.5, 0.9), c: Math.random() < 0.5 ? [255, 106, 26] : [255, 207, 90] });
    }
    updateWeather(dt, p.turn);
    Snd.setBoost(R.turboT > 0 || R.boostT > 0 || p.ship ? 1 : 0);
    updateRaceCam(dt);
  }
  function racePlace() {
    if (R.finished) return R.place;
    const pp = progressOf(R.p);
    return 1 + R.racers.filter((r) => r.ai && (r.finishTime || progressOf(r) > pp)).length;
  }
  function finishRace() {
    R.place = racePlace(); R.finished = true; R.p.finishTime = R.t;
    mode = "rfinish"; modeT = 0; Snd.stop(); Snd.sfx(R.place <= 3 ? "win" : "lose"); Snd.setBoost(0);
    const t10 = Math.round(R.t * 10), rec = save.races[RD.id];
    if (!rec.bestPlace || R.place < rec.bestPlace) rec.bestPlace = R.place;
    if (!rec.bestTime || t10 < rec.bestTime) rec.bestTime = t10;
    writeSave();
  }
  function updateRaceCam(dt) {
    const p = R.p, k = dt ? Math.min(1, dt * 6) : 1;
    if (p.tube) {                                   // inside the corkscrew: the camera rolls with you
      const sb = p.sT - 2.8, cpt = trackAt(sb, 0), ci = cpt.i, rr = TUBE_R - 1.5, sn = Math.sin(p.th), cs = Math.cos(p.th);
      FOC += (BASE_FOC - clamp(p.v / (30 * RD.speed), 0, 1.2) * 60 - FOC) * (dt ? Math.min(1, dt * 4) : 1);
      setCam(cpt.x + TRK.nx[ci] * sn * rr, cpt.y + TUBE_R - cs * rr, cpt.z + TRK.nz[ci] * sn * rr, cpt.a, 0.03);
      setRoll(p.th + warpSpin(), CX, CY);
      R.camA = p.a; R.camY = p.y;
      return;
    }
    R.camA += wrapPi(p.a - R.camA) * k;
    if (!p.fall) R.camY += (p.y - R.camY) * (dt ? Math.min(1, dt * 8) : 1);
    const kind = TRK.sec[p.i];
    const back = p.ship ? 5.2 : kind === K_MINE ? 3.8 : 4.6, up = p.ship ? 1.25 : kind === K_MINE ? 1.75 : 2.1, pitch = p.ship ? 0.07 : kind === K_MINE ? 0.16 : 0.2;
    const fx = Math.sin(R.camA), fz = Math.cos(R.camA), speedK = clamp(p.v / (30 * RD.speed), 0, 1.2);
    FOC += (BASE_FOC - speedK * 60 - FOC) * (dt ? Math.min(1, dt * 4) : 1);
    setCam(p.x - fx * back, R.camY + up, p.z - fz * back, R.camA, pitch);
    const bank = TRK.bank[p.i] || 0, br = p.brT > 0 ? (1 - p.brT / 0.5) * Math.PI * 2 * p.brDir : 0;
    setRoll(bank * 0.5 + p.turn * (p.ship ? 0.12 : 0.06) + p.drift * 0.05 + br + warpSpin(), CX, VH * 0.72);
  }

  // ---------- Flow ----------
  function buildMenu() {
    menu = [];
    if (save.current) menu.push({ id: "continue", label: `CONTINUE  STAGE ${save.current.level + 1}` });
    menu.push({ id: "new", label: "NEW GAME" }, { id: "levels", label: "LEVEL SELECT" }, { id: "racing", label: "RACING" }, { id: "clauderella", label: "CLAUDERELLA" },
      { id: "char", label: `HERO: ${hero().last}` }, { id: "glitch", label: `GLITCH: ${save.glitch ? "AUTO" : "OFF"}` },
      { id: "export", label: "EXPORT SAVE" }, { id: "import", label: "IMPORT SAVE" });
    menuIdx = Math.min(menuIdx, menu.length - 1);
  }
  function toTitle() { mode = "title"; modeT = 0; setRoll(0, CX, CY); attract(); buildMenu(); Snd.play("caprese"); }
  function startRun(levelIdx, keep) {
    Object.assign(game, keep || { score: 0, lives: 3, loop: 0 });
    game.levelIdx = levelIdx;
    beginLevel();
  }
  function beginLevel() {
    loadLevel(game.levelIdx);
    mode = "intro"; modeT = 0; beeps = 0;
    save.current = { level: game.levelIdx, loop: game.loop, score: game.score, lives: game.lives };
    writeSave();
    Snd.play(L.def.song);
  }
  function nextLevel() {
    game.levelIdx++;
    if (game.levelIdx >= LEVELS.length) { game.levelIdx = 0; game.loop++; }
    beginLevel();
  }
  function win() {
    mode = "win"; modeT = 0; Snd.stop(); Snd.sfx("win"); Snd.setBoost(0); P.roll = false;
    const t = Math.ceil(L.time), i = L.idx;
    const storyDone = i === LEVELS.length - 1 && !save.completed[i];
    tally = { gems: L.got, time: t, timeBonus: t * 50, perfect: L.got === L.gems.length ? 2000 : 0, storyDone, newBest: t > (save.bestTime[i] || 0) };
    game.score += tally.timeBonus + tally.perfect;
    game.lives++;
    save.completed[i] = true;
    save.bestTime[i] = Math.max(save.bestTime[i] || 0, t);
    save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, i + 2));
    const next = i + 1 >= LEVELS.length ? 0 : i + 1;
    save.current = { level: next, loop: i + 1 >= LEVELS.length ? game.loop + 1 : game.loop, score: game.score, lives: game.lives };
    saveHi();
  }
  function fail() {
    mode = "fail"; modeT = 0; Snd.stop(); Snd.sfx("lose"); Snd.setBoost(0); P.roll = false;
    game.lives--;
    if (game.lives <= 0) { mode = "over"; save.current = null; saveHi(); }
  }
  function startRoll() {
    if (P.roll || mode !== "play") return;
    if (hero().energy && P.tired) { Snd.sfx("denied"); say("TOO SLEEPY TO ROLL - FIND MILK!", 1.2, UI.blue); return; }
    P.roll = true; Snd.sfx("roll");
    burst(P.x, 0.1, P.z, [[255, 255, 255], COL.floorB], 8);
  }
  function jump() {
    if (mode === "play" && !P.air) {
      P.air = true; P.vy = (P.roll ? ROLL_JUMP_V : JUMP_V) * (P.tired ? 0.8 : 1); Snd.sfx("jump");
      if (hero().energy) P.energy = Math.max(0, P.energy - 4);
    } else if (mode === "clauderella") clJump();
    else raceJump();
  }
  function menuAction(id) {
    Snd.sfx("select");
    if (id === "continue") { const c = save.current; startRun(c.level, { score: c.score, lives: c.lives, loop: c.loop }); }
    else if (id === "new") { charSel = save.character; charReturn = "new"; mode = "select"; modeT = 0; }
    else if (id === "levels") { levelSel = Math.min(save.unlocked - 1, game.levelIdx); mode = "levels"; modeT = 0; }
    else if (id === "racing") { mode = "tracks"; modeT = 0; }
    else if (id === "clauderella") startClauderella();
    else if (id === "char") { charSel = save.character; charReturn = "title"; mode = "select"; modeT = 0; }
    else if (id === "glitch") { save.glitch = !save.glitch; writeSave(); buildMenu(); say(save.glitch ? "MUSIC GLITCHES: AUTO (G = GLITCH NOW)" : "MUSIC GLITCHES: OFF (G STILL WORKS)", 2, UI.pink); }
    else if (id === "export") exportSave();
    else if (id === "import") { if (fileInput) fileInput.click(); }
  }
  function confirmChar() {
    save.character = charSel; writeSave(); buildMenu(); Snd.sfx("select");
    if (charReturn === "new") startRun(0); else { mode = "title"; modeT = 0; }
  }
  function playSelected() {
    if (levelSel >= save.unlocked) { Snd.sfx("denied"); say("LOCKED - CLEAR THE STAGE BEFORE IT", 1.6, UI.red); return; }
    Snd.sfx("select"); startRun(levelSel);
  }
  function confirm() {
    if (mode === "title") menuAction(menu[menuIdx].id);
    else if (mode === "select") confirmChar();
    else if (mode === "levels") playSelected();
    else if (mode === "tracks") { Snd.sfx("select"); startRace(trackSel); }
    else if (mode === "win" && modeT > 1) nextLevel();
    else if (mode === "fail" && modeT > 1) beginLevel();
    else if (mode === "over" && modeT > 1) toTitle();
    else if (mode === "rfinish" && modeT > 1.5) startRace(trackSel);
    else if (mode === "cintro") { CL.easy = !!save.clEasy; CL.lives = CL.easy ? 3 : 1; mode = "clauderella"; modeT = 0; say("DREAM!", 1, UI.pink); }
    else if (mode === "cover" && modeT > 1.2) startClauderella();
  }
  function back() {
    if (mode === "select" || mode === "levels" || mode === "tracks") { mode = "title"; modeT = 0; Snd.sfx("move"); }
    else if (mode === "rfinish" || mode === "cintro" || mode === "cover") toTitle();
    else if (mode === "play" || mode === "race" || mode === "clauderella" || mode === "pause") togglePause();
  }
  function togglePause() {
    if (mode === "play" || mode === "race" || mode === "clauderella") { pausedFrom = mode; mode = "pause"; Snd.stop(); P.roll = false; Snd.setBoost(0); }
    else if (mode === "pause") { mode = pausedFrom; Snd.resume(); }
  }
  function navigate(dir) {
    if (mode === "title") { menuIdx = (menuIdx + (dir === "down" ? 1 : dir === "up" ? -1 : 0) + menu.length) % menu.length; Snd.sfx("move"); }
    else if (mode === "select" && (dir === "left" || dir === "right")) {
      const i = HERO_ORDER.indexOf(charSel), n = HERO_ORDER.length;
      charSel = HERO_ORDER[(i + (dir === "right" ? 1 : -1) + n) % n]; Snd.sfx("move");
    } else if (mode === "cintro" && (dir === "left" || dir === "right")) { save.clEasy = !save.clEasy; writeSave(); Snd.sfx("move"); }
    else if (mode === "tracks" && (dir === "up" || dir === "down")) { const n = TRACK_DEFS.length; trackSel = (trackSel + (dir === "down" ? 1 : -1) + n) % n; Snd.sfx("move"); }
    else if (mode === "levels") {
      const n = LEVELS.length;
      if (dir === "left" || dir === "right") levelSel ^= 1;
      else levelSel = (levelSel + (dir === "down" ? 2 : -2) + n) % n;
      levelSel = Math.min(levelSel, n - 1);
      Snd.sfx("move");
    }
  }

  // ---------- Input ----------
  const keys = { left: false, right: false, up: false, down: false, jump: false };
  const KEYMAP = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down" };
  const touches = new Map();
  const held = (k) => {
    if (keys[k]) return true;
    for (const z of touches.values()) if (z === k || (z === "jump" && (k === "up" || k === "jump"))) return true;
    return false;
  };
  function upTapped() {
    if (time - lastUpTap < DOUBLE_TAP) { if (mode === "play") startRoll(); else if (mode === "race") raceTurbo(); else if (mode === "clauderella") clDash(); }
    lastUpTap = time;
  }
  function sideTapped(k) {
    if (mode === "clauderella") {
      const key = k === "left" ? "lastLT" : "lastRT";
      if (time - CL[key] < DOUBLE_TAP) clSpin(k === "left" ? -1 : 1);
      CL[key] = time;
      return;
    }
    if (mode !== "race" || !R.p || !R.p.ship) return;
    const p = R.p, key = k === "left" ? "lastLT" : "lastRT";
    if (time - p[key] < DOUBLE_TAP) barrelRoll(k === "left" ? -1 : 1);
    p[key] = time;
  }
  window.addEventListener("keydown", (e) => {
    Snd.init();
    const k = KEYMAP[e.code];
    if (k) { keys[k] = true; e.preventDefault(); }
    if (e.code === "Space") { keys.jump = true; e.preventDefault(); }
    if (MENU_MODES.has(mode)) Snd.play("caprese");
    if (e.repeat) return;
    if (k === "up") upTapped();
    if (k === "left" || k === "right") sideTapped(k);
    if (k && MENU_MODES.has(mode)) navigate(k);
    if (e.code === "Space" && (mode === "play" || mode === "race" || mode === "clauderella")) jump();
    else if (e.code === "Enter" || e.code === "Space") confirm();
    else if (e.code === "Escape" || e.code === "Backspace") back();
    else if (e.code === "KeyP") togglePause();
    else if (e.code === "KeyQ" && mode === "pause") toTitle();
    else if (e.code === "KeyG") musicGlitch(null, 1, true);
    else if (e.code === "KeyM") { musicOn = Snd.toggleMusic(); say(musicOn ? "MUSIC ON" : "MUSIC OFF", 1); }
  });
  window.addEventListener("keyup", (e) => { const k = KEYMAP[e.code]; if (k) keys[k] = false; if (e.code === "Space") keys.jump = false; });
  window.addEventListener("blur", () => { for (const k in keys) keys[k] = false; touches.clear(); if (mode === "play" || mode === "race" || mode === "clauderella") togglePause(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && (mode === "play" || mode === "race")) togglePause(); });

  const toScreen = (e) => { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }; };
  const zoneOf = (e) => { const p = toScreen(e); return p.x < W * 0.33 ? "left" : p.x > W * 0.67 ? "right" : p.y > H * 0.6 ? "jump" : "up"; };
  canvas.addEventListener("pointerdown", (e) => {
    Snd.init();
    e.preventDefault();
    const p = toScreen(e);
    if (MENU_MODES.has(mode)) Snd.play("caprese");
    if (mode === "title") {
      const i = Math.floor((p.y - 47) / 15);
      if (i >= 0 && i < menu.length && p.x > 100) { menuIdx = i; menuAction(menu[i].id); }
      return;
    }
    if (mode === "select") { const pick = HERO_ORDER[clamp(Math.floor(p.x / (W / 3)), 0, 2)]; if (pick === charSel) confirmChar(); else { charSel = pick; Snd.sfx("move"); } return; }
    if (mode === "tracks") {
      const i = Math.floor((p.y - 22) / 38);
      if (i < 0 || i >= TRACK_DEFS.length) { back(); return; }
      if (i === trackSel) confirm(); else { trackSel = i; Snd.sfx("move"); }
      return;
    }
    if (mode === "levels") {
      const row = Math.floor((p.y - 22) / 19), idx = row * 2 + (p.x < CX ? 0 : 1);
      if (row < 0 || idx >= LEVELS.length) { back(); return; }
      if (idx === levelSel) playSelected(); else { levelSel = idx; Snd.sfx("move"); }
      return;
    }
    if (mode === "pause") { togglePause(); return; }
    if (mode === "cintro" && p.y > 126 && p.y < 144) { navigate("left"); return; }
    if (mode !== "play" && mode !== "intro" && mode !== "race" && mode !== "rintro" && mode !== "clauderella") { confirm(); return; }
    const z = zoneOf(e);
    if (z === "up") upTapped();
    if (z === "left" || z === "right") sideTapped(z);
    if (z === "jump") jump();
    touches.set(e.pointerId, z);
    if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => { if (touches.has(e.pointerId)) touches.set(e.pointerId, zoneOf(e)); });
  const lift = (e) => touches.delete(e.pointerId);
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);

  // ---------- Maze update ----------
  function burst(x, y, z, cols, n = 10, g) {
    for (let i = 0; i < n; i++) particles.push({ x, y, z, vx: rand(-2, 2), vy: rand(1.5, 4), vz: rand(-2, 2), life: rand(0.35, 0.6), c: cols[i % cols.length], g });
  }
  const anchorY = () => {
    const cp = Math.cos(CAM_PITCH), sp = Math.sin(CAM_PITCH);
    return CY + ((CAM_H * cp - CAM_DIST * sp) / (CAM_DIST * cp + CAM_H * sp)) * FOC;
  };
  function updateCamera(dt) {
    const fx = Math.sin(P.a), fz = Math.cos(P.a);
    let target = CAM_DIST;
    for (let t = 0.3; t <= CAM_DIST; t += 0.1) if (hits(P.x - fx * t, P.z - fz * t, 0.15)) { target = Math.max(0.25, t - 0.15); break; }
    camDist = target < camDist ? target : camDist + (target - camDist) * Math.min(1, dt * 5);
    const bob = mode === "play" && !P.air && !P.roll ? Math.abs(Math.sin(P.run * Math.PI)) * 0.03 : 0;
    FOC += (BASE_FOC - clamp((P.v - 4) * 7, 0, 45) - FOC) * Math.min(1, dt * 4);
    setCam(P.x - fx * camDist, CAM_H + bob, P.z - fz * camDist, P.a, CAM_PITCH);
    setRoll(spinRoll + P.turn * 0.045 + Math.sin(time * 9) * ttWobble, CX, anchorY() - 12);
  }
  function updatePlay(dt) {
    const HD = hero();
    L.time -= dt;
    const tc = Math.ceil(L.time);
    if (L.time <= 10 && tc !== lastTick) { lastTick = tc; if (L.time > 0) Snd.sfx("tick"); }
    if (L.time <= 0) { L.time = 0; fail(); return; }

    if (P.roll && (!held("up") || held("down"))) P.roll = false;
    if (HD.energy) {                                             // Babyrella's energy
      let drain = 1.5 + (P.roll ? 7 : held("up") ? 4 : 0);
      if (held("down")) drain = -4;
      P.energy = clamp(P.energy - drain * dt, 0, 100);
      if (P.energy <= 0 && !P.tired) { P.tired = true; P.roll = false; say("BABYRELLA IS SLEEPY... FIND MILK!", 2, UI.blue); Snd.sfx("yawn"); }
      if (P.tired && P.energy > 25) { P.tired = false; say("WIDE AWAKE!", 1, UI.green); }
    }
    const turn = (held("left") ? 1 : 0) - (held("right") ? 1 : 0);
    P.turn += (turn - P.turn) * Math.min(1, dt * 12);
    P.a += P.turn * (P.roll ? HD.rollTurn : HD.turn) * dt;
    let target = P.roll ? HD.roll : held("up") ? SPRINT * HD.speed : held("down") ? CRAWL : CRUISE * HD.speed;
    if (P.boost > 0) { P.boost -= dt; target = P.roll ? BOOST + 2.5 : BOOST; }
    if (P.tired) target = Math.min(target, 2.0);
    const dv = target - P.v;
    P.v += Math.sign(dv) * Math.min(Math.abs(dv), (P.boost > 0 || P.roll ? ACCEL * 2 : ACCEL) * dt);
    Snd.setBoost(P.roll || P.boost > 0 ? 1 : 0);

    if (P.air) {
      P.vy -= GRAVITY * dt; P.y += P.vy * dt;
      if (P.y <= 0) { P.y = 0; P.vy = 0; P.air = false; Snd.sfx("land"); burst(P.x, 0.05, P.z, [[255, 255, 255]], 4); }
    }
    const grounded = P.y < 0.05;
    if (COL.slip) P.ma += wrapPi(P.a - P.ma) * (1 - Math.exp(-dt * 3)); else P.ma = P.a;   // ice: momentum lags your heading
    const fx = Math.sin(P.ma), fz = Math.cos(P.ma);
    P.bonkCD -= dt;
    const bonk = () => {
      if (P.roll && P.v > 5) {
        P.roll = false; P.v = 0.6; P.bonkCD = 0.4; shake = 0.3; Snd.sfx("crash");
        burst(P.x, 0.3, P.z, [[255, 255, 255], COL.wallA], 8);
        return;
      }
      if (P.v > 2.5 && P.bonkCD <= 0) { Snd.sfx("thud"); P.bonkCD = 0.35; shake = Math.max(shake, 0.12); }
      P.v *= 0.92; P.kx *= 0.3; P.kz *= 0.3;
    };
    const nx = P.x + (fx * P.v + P.kx) * dt;
    if (!hits(nx, P.z, PR)) P.x = nx; else bonk();
    const nz = P.z + (fz * P.v + P.kz) * dt;
    if (!hits(P.x, nz, PR)) P.z = nz; else bonk();
    const kd = Math.exp(-5 * dt);
    P.kx *= kd; P.kz *= kd;
    P.run += P.v * dt * (P.roll ? 1.8 : 2.4);

    const here = cell(Math.floor(P.x), Math.floor(P.z));
    if (grounded && here === 2) { if (P.boost <= 0.6) { Snd.sfx("boost"); musicGlitch(null, 0.15); } P.boost = 1; }
    ttWobble = Math.max(0, ttWobble - dt * 0.5);
    P.spinCD -= dt;
    if (grounded && here === 4) {
      const t = L.tables.find((q) => Math.abs(q.x - P.x) <= 1 && Math.abs(q.z - P.z) <= 1);
      if (t) {
        const ang = t.dir * TT_SPIN * dt, dx = P.x - t.x, dz = P.z - t.z, c = Math.cos(ang), s = Math.sin(ang);
        const rx = t.x + dx * c + dz * s, rz = t.z - dx * s + dz * c;
        if (!hits(rx, rz, PR)) { P.x = rx; P.z = rz; }
        P.a += ang; ttWobble = 0.03;
        if (P.spinCD <= 0) { Snd.sfx("spin"); P.spinCD = 0.5; }
      }
    }
    if (here === 5) { if (Math.abs(spinRoll % (Math.PI * 2)) < 0.05) musicGlitch("reverse", 0.4); spinRoll += SPIN_ROLL * dt; }
    else { const tgt = Math.round(spinRoll / (Math.PI * 2)) * Math.PI * 2; spinRoll += (tgt - spinRoll) * Math.min(1, dt * 3); }
    for (const h of L.hurdles) {
      if (P.y >= HURDLE_H - 0.03) continue;
      const dx = P.x - h.x, dz = P.z - h.z;
      if (Math.abs(dx) < h.hx + PR && Math.abs(dz) < h.hz + PR) {
        if (h.hz < h.hx) { const sg = dz >= 0 ? 1 : -1; P.z = h.z + sg * (h.hz + PR + 0.02); P.kz = sg * 5; }
        else { const sg = dx >= 0 ? 1 : -1; P.x = h.x + sg * (h.hx + PR + 0.02); P.kx = sg * 5; }
        P.v = Math.min(P.v, 0.5);
        if (P.bonkCD <= 0) { Snd.sfx(P.roll ? "crash" : "thud"); P.bonkCD = 0.4; shake = 0.2; say("JUMP IT! (SPACE)", 1.2, UI.gold); }
        P.roll = false;
      }
    }
    const grab = P.roll ? 0.75 : 0.6;
    for (const g of L.gems) {
      if (g.taken || Math.hypot(g.x - P.x, g.z - P.z) > grab) continue;
      g.taken = true; L.got++; game.score += 100;
      Snd.sfx("gem"); burst(g.x, 0.45, g.z, [COL.gemA, COL.gemB, [255, 255, 255]]);
      if (!L.open && L.got >= L.need) { L.open = true; Snd.sfx("open"); say("THE STAR IS OPEN!", 2.2, UI.gold); }
    }
    for (const c of L.clocks) {
      if (c.taken || Math.hypot(c.x - P.x, c.z - P.z) > grab) continue;
      c.taken = true; L.time += 10; game.score += 250;
      Snd.sfx("clock"); say("+10 SECONDS", 1.2, UI.gold); burst(c.x, 0.5, c.z, [COL.clock, COL.clockRim]);
    }
    for (const m of L.milks) {
      if (m.taken) { m.back -= dt; if (m.back <= 0) m.taken = false; continue; }
      if (Math.hypot(m.x - P.x, m.z - P.z) > grab + 0.1) continue;
      m.taken = true; m.back = 20; Snd.sfx("milk"); burst(m.x, 0.4, m.z, [[255, 255, 255], [143, 211, 255]], 10);
      if (HD.energy) { P.energy = Math.min(100, P.energy + 60); if (P.energy > 25) P.tired = false; say("GULP! ENERGY +60", 1.3, UI.blue); }
      else { L.time += 5; game.score += 150; say("MILK! +5 SECONDS", 1.2, UI.blue); }
    }
    for (const b of L.bumpers) {
      b.hit = Math.max(0, b.hit - dt);
      if (P.y > 0.6) continue;
      let dx = P.x - b.x, dz = P.z - b.z, d = Math.hypot(dx, dz);
      const rr = 0.4 + PR;
      if (d >= rr) continue;
      if (d < 1e-4) { dx = -fx; dz = -fz; d = 1; }
      dx /= d; dz /= d;
      if (!hits(b.x + dx * (rr + 0.01), b.z + dz * (rr + 0.01), PR)) { P.x = b.x + dx * (rr + 0.01); P.z = b.z + dz * (rr + 0.01); }
      const kk = P.roll ? 10 : 7;
      P.kx = dx * kk; P.kz = dz * kk; P.v = Math.min(P.v, 0.5); P.roll = false;
      if (b.hit <= 0.1) { Snd.sfx("boing"); game.score += 10; }
      b.hit = 0.3; shake = 0.25;
    }
    if (Math.hypot(L.exit.x - P.x, L.exit.z - P.z) < 0.9) {
      if (L.open) { burst(L.exit.x, 0.9, L.exit.z, RAINBOW, 24); win(); return; }
      if (msgCD <= 0) { const left = L.need - L.got; say(`NEED ${left} MORE GEM${left === 1 ? "" : "S"}!`, 1.4, UI.red); Snd.sfx("need"); msgCD = 1.5; }
    }
  }
  function updateWeather(dt, turn = P.turn) {
    for (const w of weather) {
      if (COL.weather === "snow") { w.y += w.v * dt; w.x += Math.sin(time * 1.5 + w.ph) * 8 * dt - turn * 40 * dt; if (w.y > VH) { w.y = -2; w.x = rand(0, W); } }
      else if (COL.weather === "embers") { w.y -= w.v * dt; w.x += Math.sin(time * 2 + w.ph) * 10 * dt - turn * 40 * dt; if (w.y < 0) { w.y = VH; w.x = rand(0, W); } }
      else { w.x += w.v * dt - turn * 30 * dt; w.y += Math.sin(time * 3 + w.ph) * 6 * dt; }
      if (w.x < -10) w.x += W + 20; else if (w.x > W + 10) w.x -= W + 20;
    }
  }
  function update(dt) {
    modeT += dt;
    msgCD -= dt;
    if (msg) { msg.t -= dt; if (msg.t <= 0) msg = null; }
    if (glitchMsg) { glitchMsg.t -= dt; if (glitchMsg.t <= 0) glitchMsg = null; }
    gfx = Math.max(0, gfx - dt);
    shake = Math.max(0, shake - dt);
    if ((mode === "play" || mode === "race" || mode === "clauderella") && save.glitch) { glitchTimer -= dt; if (glitchTimer <= 0) { musicGlitch(null, 1); glitchTimer = rand(12, 24); } }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      const pdt = CL_MODES.has(mode) ? dt * CL.timeScale : dt;
      p.x += p.vx * pdt; p.y += p.vy * pdt; p.z += p.vz * pdt; p.vy -= (p.g ?? 9) * pdt; p.life -= pdt;
      if (p.life <= 0 || p.y < -60) particles.splice(i, 1);
    }
    if (CL_MODES.has(mode)) { updateCL(dt); return; }
    if (RACE_MODES.has(mode)) {
      if (mode === "rintro") {
        const marks = [1.0, 1.7, 2.4, 3.1];
        while (beeps < marks.length && modeT >= marks[beeps]) { Snd.sfx(beeps === 3 ? "go" : "beep"); beeps++; }
        if (modeT >= 3.1) { mode = "race"; say("GO GO GO!", 1, UI.green); }
        updateRaceCam(dt);
      } else updateRace(dt);
      return;
    }
    updateWeather(dt);
    if (MENU_MODES.has(mode) || mode === "over") {
      const ang = time * 0.12, mx = L.w / 2, mz = L.h / 2, r = Math.min(L.w, L.h) * 0.35;
      const x = mx + Math.sin(ang) * r, z = mz + Math.cos(ang) * r;
      FOC = BASE_FOC; setRoll(0, CX, CY);
      setCam(x, 6, z, Math.atan2(mx - x, mz - z), 0.62);
      return;
    }
    if (mode === "intro") {
      const marks = [1.4, 1.9, 2.4, 2.9];
      while (beeps < marks.length && modeT >= marks[beeps]) { Snd.sfx(beeps === 3 ? "go" : "beep"); beeps++; }
      if (modeT >= 2.9) { mode = "play"; say("GO!", 0.8, UI.green); }
    } else if (mode === "play") updatePlay(dt);
    else if (mode === "win") { P.a += dt * 1.5; P.run += dt * 6; spinRoll *= 0.9; }
    updateCamera(dt);
  }

  // ---------- Render: sky ----------
  function gradAt(t) { return t < 0.5 ? mix(COL.skyTop, COL.skyMid, t * 2) : mix(COL.skyMid, COL.skyLow, (t - 0.5) * 2); }
  const pk3 = (c) => pack(c[0] | 0, c[1] | 0, c[2] | 0);
  function projDir(dx, dy, dz) { const q = dirToCam(dx, dy, dz); if (q.z <= 0.02) return null; return { ux: CX + (q.x / q.z) * FOC, uy: CY - (q.y / q.z) * FOC }; }
  function drawSky() {
    buf.fill(pk3(COL.fog), 0, VH * W);
    const uh = CY - Math.tan(cam.pitch) * FOC;
    horizonU = uh;
    const X0 = -460, X1 = W + 460;
    if (COL.abyss) {                                       // looking down into space
      const steps = 12, span = 220;
      for (let i = 0; i < steps; i++) {
        const c0 = pk3(mix(COL.fog, COL.abyss, i / steps)), c1 = pk3(mix(COL.fog, COL.abyss, (i + 1) / steps));
        for (let s = 0; s < 4; s++) quadU(X0, uh + ((i * 4 + s) / (steps * 4)) * span, X1, uh + ((i * 4 + s + 1) / (steps * 4)) * span + 1, c0, c1, s / 4);
      }
      quadU(X0, uh + span, X1, uh + 700, pk3(COL.abyss));
    }
    const S = Math.max(70, uh + 20), steps = 12;
    quadU(X0, uh - S - 700, X1, uh - S + 1, pk3(COL.skyTop));
    for (let i = 0; i < steps; i++) {
      const c0 = pk3(gradAt(i / steps)), c1 = pk3(gradAt((i + 1) / steps));
      for (let s = 0; s < 4; s++) { const a = (i * 4 + s) / (steps * 4), b = (i * 4 + s + 1) / (steps * 4); quadU(X0, uh - S + a * S, X1, uh - S + b * S + 0.5, c0, c1, s / 4); }
    }
    if (COL.aurora && uh > 20) {                           // shimmering dithered aurora ribbons
      for (let band = 0; band < 2; band++) {
        const base = uh - S * (0.62 - band * 0.2), c0 = band ? pk("#5affb0") : pk("#7fd8ff"), c1 = band ? pk("#b45cff") : pk("#5affb0");
        const yAt = (ux) => base + Math.sin(ux * 0.021 + time * 0.6 + band * 2) * 10 + Math.sin(ux * 0.05 - time * 0.9) * 4;
        for (let ux = -220; ux < W + 220; ux += 6) {
          const y0 = yAt(ux), y1 = yAt(ux + 6);
          rotU(ux, y0); PX[0] = SX; PY[0] = SY; rotU(ux + 6, y1); PX[1] = SX; PY[1] = SY;
          rotU(ux + 6, y1 + 12); PX[2] = SX; PY[2] = SY; rotU(ux, y0 + 12); PX[3] = SX; PY[3] = SY;
          fillConvex(4, c0, c1, 0.35 + 0.3 * Math.sin(ux * 0.03 + time));
        }
      }
    }
    if (COL.stars) {
      for (const [dx, dy, dz, tw] of STARS) {
        if (!COL.abyss && dy < 0.05) continue;
        const p = projDir(dx, dy, dz);
        if (!p) continue;
        rotU(p.ux, p.uy);
        if (SX >= 0 && SX < W && SY >= 0 && SY < VH) buf[(SY | 0) * W + (SX | 0)] = ((tw + Math.floor(time * 3)) % 7) ? UI.cream : UI.blue;
      }
    }
    if (COL.planet) {                                      // low-poly ringed planet
      const p = projDir(Math.sin(1.1) * 0.9, 0.42, Math.cos(1.1) * 0.9);
      if (p) {
        const R0 = 30, cA = pk("#ff8a5a"), cB = pk("#a83a5a"), cR = pk("#ffd8a0");
        for (let dy = -R0; dy <= R0; dy++) { const hw = Math.sqrt(R0 * R0 - dy * dy); quadU(p.ux - hw, p.uy + dy, p.ux + hw, p.uy + dy + 1, cA, cB, clamp(0.5 + (dy + R0 * 0.4) / (R0 * 1.6), 0, 1)); }
        for (let k = 0; k < 140; k++) {
          const t = (k / 140) * Math.PI * 2, rx = Math.cos(t) * 52, ry = Math.sin(t) * 11;
          if (ry < 0 && rx * rx / (R0 * R0) + ry * ry / (R0 * R0) < 1) continue;
          quadU(p.ux + rx, p.uy + ry - rx * 0.18, p.ux + rx + 1.5, p.uy + ry - rx * 0.18 + 1.5, cR);
        }
      }
    }
    const sun = projDir(Math.sin(SUN_BEARING) * 0.99, COL.moon ? 0.2 : 0.13, Math.cos(SUN_BEARING) * 0.99);
    if (sun && !COL.planet) {
      const R0 = COL.moon ? 13 : 16, c = pk3(COL.sun);
      for (let dy = -R0; dy <= R0; dy++) {
        if (!COL.moon && dy > 3 && dy % 4 < 2) continue;
        if (sun.uy + dy >= uh) continue;
        const hw = Math.floor(Math.sqrt(R0 * R0 - dy * dy));
        quadU(sun.ux - hw, sun.uy + dy, sun.ux + hw, sun.uy + dy + 1, c);
      }
      if (COL.moon) { const cr = pk3(mix(COL.sun, COL.skyMid, 0.35)); for (const [cx, cy, r] of [[-4, -3, 3], [4, 4, 2], [3, -6, 1.5]]) for (let dy = -r; dy <= r; dy++) { const hw = Math.sqrt(r * r - dy * dy); quadU(sun.ux + cx - hw, sun.uy + cy + dy, sun.ux + cx + hw, sun.uy + cy + dy + 1, cr); } }
    }
    if (COL.hillsFar) {
      const hills = (col, base, fr, am, ph) => {
        const c = pk3(col);
        const hAt = (ux) => { const b = cam.a - Math.atan((ux - CX) / FOC); let h = base; for (let k = 0; k < fr.length; k++) h += Math.sin(b * fr[k] + ph * (k + 1)) * am[k]; return Math.max(2, h); };
        let hPrev = hAt(X0 / 2);
        for (let ux = X0 / 2; ux < X1 - 230; ux += 4) {
          const hN = hAt(ux + 4);
          rotU(ux, uh + 1); PX[0] = SX; PY[0] = SY; rotU(ux + 4, uh + 1); PX[1] = SX; PY[1] = SY;
          rotU(ux + 4, uh - hN); PX[2] = SX; PY[2] = SY; rotU(ux, uh - hPrev); PX[3] = SX; PY[3] = SY;
          fillConvex(4, c);
          hPrev = hN;
        }
      };
      hills(COL.hillsFar, 18, [3, 7, 13], [8, 5, 3], 0);
      hills(COL.hillsNear, 8, [5, 11, 2], [5, 3, 2], 1.7);
    }
  }

  // ---------- Render: maze ----------
  function drawFloor() {
    const FL = lightOf(0, 1, 0);
    const bx = Math.floor(cam.x), bz = Math.floor(cam.z), blink = Math.floor(time * 8), sw = Math.floor(time * 12);
    for (let tz = bz - VIEW; tz <= bz + VIEW; tz++) {
      for (let tx = bx - VIEW; tx <= bx + VIEW; tx++) {
        const v = cell(tx, tz);
        if (v === 1) continue;
        const mx = tx + 0.5 - cam.x, mz = tz + 0.5 - cam.z, d = Math.hypot(mx, mz);
        if (d > VIEW || !inView(mx, mz, 1.2)) continue;
        const odd = (tx + tz) & 1;
        let base;
        if (v === -1) base = odd ? COL.outA : COL.outB;
        else if (v === 2) base = ((tx + tz + blink) & 1) ? COL.boostA : COL.boostB;
        else if (v === 3) base = L.open ? RAINBOW[(blink + tx + tz) % RAINBOW.length] : odd ? COL.padOff : COL.exitOff2;
        else if (v === 4) base = COL.outB;
        else if (v === 5) base = (((tx + tz * 2 + sw) >> 1) & 1) ? COL.spinA : COL.spinB;
        else base = odd ? COL.floorA : COL.floorB;
        const ao = v === -1 ? 1 : L.ao[tz * L.w + tx];
        fillPolyD([toCam(tx, 0, tz), toCam(tx + 1, 0, tz), toCam(tx + 1, 0, tz + 1), toCam(tx, 0, tz + 1)], base, FL * ao, fogAt(d));
      }
    }
    for (const t of L.tables) {                       // spinning turntable discs
      const mx = t.x - cam.x, mz = t.z - cam.z, d = Math.hypot(mx, mz);
      if (d > VIEW || !inView(mx, mz, 1.5)) continue;
      const fog = fogAt(d), rot = time * TT_SPIN * t.dir, K = 10;
      for (let k = 0; k < K; k++) {
        const a0 = rot + (k / K) * Math.PI * 2, a1 = rot + ((k + 1) / K) * Math.PI * 2;
        fillPolyD([toCam(t.x, 0.01, t.z), toCam(t.x + Math.cos(a0) * 0.97, 0.01, t.z + Math.sin(a0) * 0.97), toCam(t.x + Math.cos(a1) * 0.97, 0.01, t.z + Math.sin(a1) * 0.97)], k & 1 ? COL.ttA : COL.ttB, FL, fog);
      }
    }
  }
  function drawWall(tx, tz, d) {
    const fog = fogAt(d), base = ((tx * 7 + tz * 13) & 1) ? COL.wallA : COL.wallB, Hh = WALL_H, Rr = WALL_H - 0.14, Ao = 0.18;
    const side = (x0, z0, x1, z1, nx, nz) => {
      const l = lightOf(nx, 0, nz);
      fillPolyD([toCam(x0, 0, z0), toCam(x1, 0, z1), toCam(x1, Ao, z1), toCam(x0, Ao, z0)], base, l * 0.74, fog);   // contact shadow
      fillPolyD([toCam(x0, Ao, z0), toCam(x1, Ao, z1), toCam(x1, Rr, z1), toCam(x0, Rr, z0)], base, l, fog);
      fillPolyD([toCam(x0, Rr, z0), toCam(x1, Rr, z1), toCam(x1, Hh, z1), toCam(x0, Hh, z0)], COL.rind, l, fog);
    };
    if (cam.x < tx && !solid(tx - 1, tz)) side(tx, tz + 1, tx, tz, -1, 0);
    if (cam.x > tx + 1 && !solid(tx + 1, tz)) side(tx + 1, tz, tx + 1, tz + 1, 1, 0);
    if (cam.z < tz && !solid(tx, tz - 1)) side(tx, tz, tx + 1, tz, 0, -1);
    if (cam.z > tz + 1 && !solid(tx, tz + 1)) side(tx + 1, tz + 1, tx, tz + 1, 0, 1);
    if (cam.y > Hh) fillPolyD([toCam(tx, Hh, tz), toCam(tx + 1, Hh, tz), toCam(tx + 1, Hh, tz + 1), toCam(tx, Hh, tz + 1)], COL.wallTop || base, lightOf(0, 1, 0) * 1.05, fog);
  }
  function drawPlayer() {
    const S = sprites();
    let spr, bob = 0;
    if (mode === "win") spr = S.win[Math.floor(time * 4) & 1];
    else if (P.roll) spr = S.roll[Math.floor(P.run) & 3];
    else if (P.air) spr = S.air;
    else { const f = Math.floor(P.run) & 3; spr = S.back[f]; bob = f & 1; }
    blobShadow(P.x, 0, P.z, 0.34 * (1 - Math.min(0.5, P.y * 0.5)));
    const ay = anchorY(), zA = CAM_DIST * Math.cos(CAM_PITCH) + CAM_H * Math.sin(CAM_PITCH);
    const lift = Math.round((P.y * FOC) / zA);
    blit(spr, CX - 12 + Math.round(-P.turn * 2) + ox, ay - 26 - bob - lift + oy, 1, VH);
    if (P.tired) text("Z", CX + 10 + ox, ay - 40 - lift - Math.floor((time * 10) % 8), 1, UI.blue);
  }
  function drawObjects() {
    const list = [];
    const bx = Math.floor(cam.x), bz = Math.floor(cam.z);
    for (let tz = Math.max(0, bz - VIEW); tz <= Math.min(L.h - 1, bz + VIEW); tz++) {
      for (let tx = Math.max(0, bx - VIEW); tx <= Math.min(L.w - 1, bx + VIEW); tx++) {
        if (L.grid[tz * L.w + tx] !== 1) continue;
        const mx = tx + 0.5 - cam.x, mz = tz + 0.5 - cam.z, d = Math.hypot(mx, mz);
        if (d <= VIEW && inView(mx, mz, 1.2)) list.push({ d, k: 0, tx, tz });
      }
    }
    const add = (o, k) => { const mx = o.x - cam.x, mz = o.z - cam.z, d = Math.hypot(mx, mz); if (d <= VIEW && inView(mx, mz, 1.2)) list.push({ d, k, o }); };
    for (const g of L.gems) if (!g.taken) add(g, 1);
    for (const b of L.bumpers) add(b, 2);
    for (const c of L.clocks) if (!c.taken) add(c, 3);
    for (const h of L.hurdles) add(h, 7);
    for (const m of L.milks) if (!m.taken) add(m, 8);
    add(L.exit, 4);
    for (const p of particles) add(p, 5);
    if (!MENU_MODES.has(mode) && mode !== "over") list.push({ d: camDist, k: 6 });
    list.sort((a, b) => b.d - a.d);
    for (const it of list) {
      const o = it.o;
      switch (it.k) {
        case 0: drawWall(it.tx, it.tz, it.d); break;
        case 1: { const y = 0.45 + Math.sin(time * 3 + o.ph) * 0.08; blobShadow(o.x, 0, o.z, 0.16); drawParts(MESH.gem, o.x, y, o.z, time * 2.5 + o.ph, 1, [COL.gemA, COL.gemB], it.d); break; }
        case 2: blobShadow(o.x, 0, o.z, 0.5); drawParts(MESH.bumper, o.x, 0, o.z, 0, 1 + o.hit * 0.6, [COL.bumper, COL.bumperTop], it.d); break;
        case 3: blobShadow(o.x, 0, o.z, 0.2); drawParts(MESH.clock, o.x, 0.5 + Math.sin(time * 4) * 0.05, o.z, time * 2.5, 1, [COL.clockRim, COL.clock], it.d); break;
        case 4: {
          const open = L.open;
          blobShadow(o.x, 0, o.z, 0.4);
          drawParts(MESH.star, o.x, 0.85 + (open ? Math.sin(time * 5) * 0.1 : 0), o.z, time * (open ? 3 : 0.6), 1, open ? [COL.exitOn, COL.exitOn2] : [COL.exitOff, COL.exitOff2], it.d);
          break;
        }
        case 5: drawParticle(o); break;
        case 6: drawPlayer(); break;
        case 7: drawParts(o.parts, 0, 0, 0, 0, 1, [COL.hurdleA, COL.hurdleB], it.d); break;
        case 8: blobShadow(o.x, 0, o.z, 0.22); drawParts(MESH.milk, o.x, 0.08 + Math.abs(Math.sin(time * 3)) * 0.12, o.z, time * 1.5, 1.6, [MC.milk, MC.milkB, MC.cap], it.d); break;
      }
    }
  }
  function drawParticle(o) {
    const q = toCam(o.x, o.y, o.z);
    if (q.z <= NEAR) return;
    proj(q);
    const s = q.z < 2 ? 3 : 2;
    rect(SX - 1, SY - 1, s, s, shade(o.c, 1, 0), VH);
  }

  // ---------- Render: racing ----------
  const RAIL_COL = hex("#4dfff0"), SKIRT_COL = hex("#2a1a5a"), BOOST_A = hex("#ffffff"), BOOST_B = hex("#ffe28a");
  const MC = {
    plankA: hex("#7a4a26"), plankB: hex("#6a3e1f"), steel: hex("#b8c0c8"), rockA: hex("#5c4a3c"), rockB: hex("#4e3e32"), ceil: hex("#3a2c22"),
    woodA: hex("#8a5a30"), woodB: hex("#a8743c"), lamp: hex("#ffd84a"), lampB: hex("#ff9a1e"),
    rock: hex("#78706a"), rockD: hex("#4f4844"), milk: hex("#ffffff"), milkB: hex("#f0ebdc"), cap: hex("#4d96ff"),
    shipD: hex("#282834"), cream: hex("#fff0c8"), glowA: hex("#4dc3ff"), glowB: hex("#ff8a1e"), dark: hex("#2a2a33"),
  };
  const MINE_PROF = [[-HALF, 0], [-4.6, 2.2], [-3.0, 3.8], [3.0, 3.8], [4.6, 2.2], [HALF, 0]];
  const MINE_FACE_L = [0.85, 0.68, 0.5, 0.6, 0.75];
  function wpt(i, lat, h = 0) { const T = TRK; return toCam(T.x[i] + T.nx[i] * lat, T.y[i] + lat * Math.sin(T.bank[i]) + h, T.z[i] + T.nz[i] * lat); }
  function lanternLight(i) { const m = (((i - 4) % 8) + 8) % 8, dd = Math.min(m, 8 - m); return 0.36 + 0.82 * Math.max(0, 1 - dd / 3.2); }
  function drawSegment(i, d) {
    const T = TRK, j = (i + 1) % T.N, fl = T.flag[i], kind = T.sec[i], fog = fogAt(d), FL = lightOf(0, 1, 0);
    if (kind === K_SHIP) {                                   // the flight corridor: neon guide lights at the tube corners
      if (i % 3 === 0) for (const [lat, h] of [[-5.6, 0.2], [5.6, 0.2], [-5.6, 5.2], [5.6, 5.2]]) {
        const q = wpt(i, lat, h);
        if (q.z > NEAR) { proj(q); const s = q.z < 8 ? 3 : 2; rect(SX - 1, SY - 1, s, s, shade(((i / 3 + Math.floor(time * 8)) & 1) ? [77, 255, 240] : [255, 90, 200], 1.1, fog), VH); }
      }
      return;
    }
    if (fl & 4) return;
    const blink = (Math.floor(time * 10) + i) & 1;
    if (kind === K_TUBE) { drawTubeSeg(i, j, fl, fog, blink); return; }
    if (kind === K_ICE || kind === K_LAVA) { drawIceLavaSeg(i, j, fl, kind, fog, blink, FL); return; }
    if (kind === K_RAINBOW) {
      const band = (i >> 1) & 1 ? 1 : 0.86, L0 = FL * band;
      for (const lat of [-HALF, HALF]) fillPolyD([wpt(i, lat), wpt(j, lat), wpt(j, lat, -0.45), wpt(i, lat, -0.45)], SKIRT_COL, 0.8, fog);
      for (let s = 0; s < 7; s++) {
        const l0 = -HALF + s, l1 = l0 + 1;
        const c = (fl & 1) && s >= 2 && s <= 4 ? (blink ? BOOST_A : BOOST_B) : RAINBOW[s];
        fillPolyD([wpt(i, l0), wpt(i, l1), wpt(j, l1), wpt(j, l0)], c, L0 * ((fl & 2) ? 1.1 : 1), fog);
      }
      for (const [bit, lat] of [[8, HALF], [16, -HALF]]) {
        if (!(fl & bit)) continue;
        fillPolyD([wpt(i, lat), wpt(j, lat), wpt(j, lat, 0.55), wpt(i, lat, 0.55)], RAIL_COL, 0.9 + 0.2 * ((Math.floor(time * 6) + i) & 1), fog);
      }
      return;
    }
    const lf = kind === K_MINE ? lanternLight(i) : 1;          // warm pools of lantern light (dithered)
    if (kind === K_OPEN) for (const lat of [-HALF, HALF]) fillPolyD([wpt(i, lat), wpt(j, lat), wpt(j, lat, -0.5), wpt(i, lat, -0.5)], SKIRT_COL, 0.8, fog);
    fillPolyD([wpt(i, -HALF), wpt(i, HALF), wpt(j, HALF), wpt(j, -HALF)], (fl & 1) ? (blink ? BOOST_A : BOOST_B) : (i & 1 ? MC.plankA : MC.plankB), FL * lf, fog);
    for (const rl of [-1.3, 1.3]) fillPolyD([wpt(i, rl - 0.09, 0.06), wpt(i, rl + 0.09, 0.06), wpt(j, rl + 0.09, 0.06), wpt(j, rl - 0.09, 0.06)], MC.steel, 1.1 * lf, fog);
    if (kind === K_OPEN) {
      for (const lat of [-HALF, HALF]) fillPolyD([wpt(i, lat), wpt(j, lat), wpt(j, lat, 0.6), wpt(i, lat, 0.6)], (i >> 1) & 1 ? MC.woodA : MC.woodB, 0.9, fog);
      return;
    }
    const rock = (i >> 1) & 1 ? MC.rockA : MC.rockB;
    for (let k = 0; k < MINE_PROF.length - 1; k++) {
      const [l0, h0] = MINE_PROF[k], [l1, h1] = MINE_PROF[k + 1];
      fillPolyD([wpt(i, l0, h0), wpt(i, l1, h1), wpt(j, l1, h1), wpt(j, l0, h0)], k === 2 ? MC.ceil : rock, MINE_FACE_L[k] * lf, fog);
    }
  }
  function drawRing(i, d) {
    const T = TRK, cx = T.x[i], cy = T.y[i] + 2.5, cz = T.z[i], nx = T.nx[i], nz = T.nz[i], fog = fogAt(d), K = 12;
    const P3 = (a, r) => toCam(cx + nx * Math.cos(a) * r, cy + Math.sin(a) * r, cz + nz * Math.cos(a) * r);
    for (let k = 0; k < K; k++) {
      const a0 = (k / K) * Math.PI * 2, a1 = ((k + 1) / K) * Math.PI * 2;
      fillPolyD([P3(a0, 1.95), P3(a1, 1.95), P3(a1, 2.45), P3(a0, 2.45)], RAINBOW[(k + Math.floor(time * 10)) % 7], 1.15, fog);
    }
  }
  function drawVehicle(r, d) {
    const T = TRK, fog = fogAt(d), ship = !!r.ship;
    if (!ship && !r.tube) {
      const gi = r.ai ? ((Math.floor(r.s) % T.N) + T.N) % T.N : r.i;
      if (!(T.flag[gi] & 4) && !r.fall) blobShadow(r.x, r.ai ? r.y : T.y[gi] + (r.lat || 0) * Math.sin(T.bank[gi]), r.z, 1.0);
    }
    if (ship) drawParts(MESH.ship, r.x, r.y, r.z, r.a, 1, [r.kart, MC.shipD, MC.cream, (Math.floor(R.t * 12) & 1) ? MC.glowA : MC.glowB], d);
    else drawParts(MESH.kart, r.x, r.y, r.z, r.a, 1, [r.kart, MC.dark, MC.cream], d, 1, r.tube ? r.th : 0);
    const q = toCam(r.x, r.y + (ship ? 0.52 : 0.42), r.z);
    if (q.z <= (r.ai ? 1.6 : 0.3) || fog > 0.95) return;
    proj(q);
    const facing = Math.sin(r.a) * (cam.x - r.x) + Math.cos(r.a) * (cam.z - r.z) > 0;
    const spr = r.ai ? (facing ? TOMATO.front : TOMATO.back) : sprites().back[0];
    blitScaled(spr, SX, SY, ((r.ai ? 0.95 : hero().baby ? 0.85 : 1.0) * FOC) / q.z);
    if (!r.ai && r.tired) text("Z", SX + 8, SY - 30 - ((time * 12) % 8), 1, UI.blue);
  }
  function renderRace() {
    drawSky();
    const T = TRK, list = [];
    for (let i = 0; i < T.N; i++) {
      const mx = T.x[i] - cam.x, mz = T.z[i] - cam.z, d = Math.hypot(mx, mz);
      if (d > fogFar || !inView(mx, mz, 7)) continue;
      const kind = T.sec[i];
      list.push({ d, k: 0, i });
      if ((kind === K_RAINBOW || kind === K_OPEN || kind === K_ICE || kind === K_LAVA) && i % 10 === 0 && !(T.flag[i] & 4)) list.push({ d: d - 0.1, k: 1, i });
      if (kind === K_MINE) {
        if (i % 6 === 0) list.push({ d: d - 0.15, k: 4, i });
        if (i % 8 === 4) list.push({ d: d - 0.12, k: 5, i });
        if (i % 11 === 7) list.push({ d: d - 0.12, k: 6, i });
      }
      if (T.flag[i] & 32) list.push({ d: d - 0.2, k: 7, i });
      if (T.flag[i] & 64) list.push({ d: d - 0.25, k: 10, i });
    }
    for (const r of R.racers) { const d = Math.hypot(r.x - cam.x, r.z - cam.z); if (d < fogFar && inView(r.x - cam.x, r.z - cam.z, 3)) list.push({ d: d - 1.2, k: 2, r }); }
    for (const rk of T.rocks) { const d = Math.hypot(rk.x - cam.x, rk.z - cam.z); if (d < fogFar && inView(rk.x - cam.x, rk.z - cam.z, 3)) list.push({ d, k: 8, o: rk }); }
    for (const m of T.milk) if (m.away <= 0) { const d = Math.hypot(m.x - cam.x, m.z - cam.z); if (d < fogFar && inView(m.x - cam.x, m.z - cam.z, 2)) list.push({ d: d - 0.3, k: 9, o: m }); }
    for (const p of particles) list.push({ d: Math.hypot(p.x - cam.x, p.z - cam.z), k: 3, o: p });
    list.sort((a, b) => b.d - a.d);
    for (const it of list) {
      const i = it.i;
      switch (it.k) {
        case 0: drawSegment(i, it.d); break;
        case 1: {
          const kd = T.sec[i], tk = Math.floor(time * 4);
          const cols = kd === K_ICE ? [hex("#cfeeff"), hex("#ffffff"), hex("#7fd8ff"), hex("#5affb0")]
            : kd === K_LAVA ? [hex("#2a1a2a"), hex("#4a2a3a"), (tk + i) & 1 ? LAVA.glow : LAVA.glow2, LAVA.glow]
            : [hex("#3a2a6a"), hex("#5a4a9a"), RAINBOW[((i / 10) + tk) % 7 | 0], RAINBOW[((i / 10) + 3 + tk) % 7 | 0]];
          for (const lat of [-HALF - 0.5, HALF + 0.5]) drawParts(MESH.post, T.x[i] + T.nx[i] * lat, T.y[i] + lat * Math.sin(T.bank[i]) - 0.45, T.z[i] + T.nz[i] * lat, time, 1, cols, it.d);
          break;
        }
        case 2: drawVehicle(it.r, it.d); break;
        case 3: drawParticle(it.o); break;
        case 4: drawParts(MESH.beam, T.x[i], T.y[i], T.z[i], T.a[i], 1, [MC.woodA, MC.woodB], it.d); break;
        case 5: drawParts(MESH.lantern, T.x[i] - T.nx[i] * 3.3, T.y[i] + 2.3, T.z[i] - T.nz[i] * 3.3, time, 1, [MC.lamp, MC.lampB], it.d); break;
        case 6: { const c = RAINBOW[((i / 11) | 0) % 7]; drawParts(MESH.crystal, T.x[i] + T.nx[i] * 3.7, T.y[i] + 2.4, T.z[i] + T.nz[i] * 3.7, time * 0.6, 1, [c, mix(c, [255, 255, 255], 0.5)], it.d); break; }
        case 7: drawRing(i, it.d); break;
        case 10: drawWarp(i, it.d); break;
        case 8: drawParts(MESH.rock, it.o.x, it.o.y, it.o.z, time * it.o.spin, it.o.r, [MC.rock, MC.rockD], it.d); break;
        case 9: { const m = it.o; if (T.sec[m.i] !== K_SHIP) blobShadow(m.x, m.y - m.alt, m.z, 0.35); drawParts(MESH.milk, m.x, m.y - 0.25 + Math.sin(time * 3 + m.i) * 0.1, m.z, time * 2, 1.7, [MC.milk, MC.milkB, MC.cap], it.d); break; }
      }
    }
    if (R.turboT > 0 || R.boostT > 0 || R.p.ship || R.p.tube) drawSpeedLines(true);
    drawWeather();
    if (R.flash > 0) { const k = clamp(R.flash / 0.45, 0, 1); if (k > 0.5) { for (let i = 0; i < VH * W; i++) buf[i] = ((((buf[i] >>> 1) & 0x7f7f7f) + 0x7f7f7f) | 0xff000000) >>> 0; } else darken(0, 0, W, VH); }
  }
  function drawMinimap() {
    const T = TRK, x0 = 262, y0 = 26, sz = 52;
    if (!T.mm) {
      let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
      for (let i = 0; i < T.N; i++) { a = Math.min(a, T.x[i]); b = Math.max(b, T.x[i]); c = Math.min(c, T.z[i]); d = Math.max(d, T.z[i]); }
      T.mm = { a, c, s: sz / Math.max(b - a, d - c) };
    }
    const m = T.mm, mp = (x, z) => [x0 + sz - (x - m.a) * m.s, y0 + sz - (z - m.c) * m.s];
    const SEC_C = [UI.cream, UI.orange, UI.pink, UI.cream];
    darken(x0 - 3, y0 - 3, sz + 6, sz + 6, VH);
    for (let i = 0; i < T.N; i += 2) { const [x, y] = mp(T.x[i], T.z[i]); rect(x, y, 1, 1, T.flag[i] & 4 ? UI.red : SEC_C[T.sec[i]], VH); }
    for (const r of R.racers) { const [x, y] = mp(r.x, r.z); rect(x - 1, y - 1, 3, 3, r.ai ? pk3(r.kart) : ((Math.floor(time * 6) & 1) ? UI.gold : UI.white), VH); }
  }

  // ---------- Render: overlays ----------
  const BAT = [["#.....#", "##.#.##", ".#####."], ["..###..", ".#####.", "#.....#"]];
  function drawWeather() {
    if (COL.weather === "snow") { const c = pack(255, 255, 255); for (const w of weather) rect(w.x, w.y, w.s, w.s, c, VH); }
    else if (COL.weather === "embers") { for (const w of weather) rect(w.x, w.y, 1, 1, ((Math.floor(time * 8 + w.ph)) & 1) ? UI.orange : UI.gold, VH); }
    else if (COL.weather === "bats" && Math.abs(rollS) < 0.2) {
      const c = pack(18, 7, 24), top = Math.min(VH, horizonU);
      for (const w of weather) {
        const fr = BAT[Math.floor(time * 8 + w.ph) & 1];
        for (let r = 0; r < 3; r++) for (let i = 0; i < 7; i++) if (fr[r][i] === "#") rect(w.x + i, w.y + r, 1, 1, c, top);
      }
    }
  }
  function drawSpeedLines(force) {
    if (!force && (mode !== "play" || P.v < 6)) return;
    const c = pk3(mix(COL.fog, [255, 255, 255], 0.6));
    for (let i = 0; i < 16; i++) {
      const side = i & 1, x = side ? W - 8 - ((i * 23) % 56) : 8 + ((i * 29) % 56);
      rect(x, (i * 53 + time * 460) % VH, 1, 9, c, VH);
    }
  }
  function drawExitArrow() {
    const rel = wrapPi(Math.atan2(L.exit.x - P.x, L.exit.z - P.z) - P.a);
    const dx = -Math.sin(rel), dy = -Math.cos(rel), cx = CX, cy = 14;
    PX[0] = cx + dx * 8; PY[0] = cy + dy * 8;
    PX[1] = cx - dx * 5 - dy * 5; PY[1] = cy - dy * 5 + dx * 5;
    PX[2] = cx - dx * 5 + dy * 5; PY[2] = cy - dy * 5 - dx * 5;
    fillConvex(3, (Math.floor(time * 6) & 1) ? UI.gold : pk3(COL.exitOn2));
  }
  function drawEnergy(x, y, e, tired) {
    rect(x + 1, y, 3, 2, UI.blue); rect(x, y + 2, 5, 7, UI.white); rect(x + 1, y + 4, 3, 3, UI.blue);   // milk bottle icon
    rect(x + 8, y + 2, 52, 6, UI.ink); rect(x + 9, y + 3, 50, 4, UI.barLo);
    rect(x + 9, y + 3, Math.round((50 * e) / 100), 4, e > 50 ? UI.green : e > 20 ? UI.orange : UI.red);
    if (tired && (Math.floor(time * 3) & 1)) text("ZZZ SLEEPY", x + 64, y + 1, 1, UI.blue);
  }
  function glitchFx() {                                       // visual glitch synced to the music glitch
    const bands = 4 + ((Math.random() * 5) | 0);
    for (let b = 0; b < bands; b++) {
      const y0 = (Math.random() * VH) | 0, hh = 2 + ((Math.random() * 10) | 0), sh = ((Math.random() * 2 - 1) * 16) | 0, tint = Math.random() < 0.45;
      for (let y = y0; y < Math.min(VH, y0 + hh); y++) {
        const row = y * W;
        if (sh > 0) buf.copyWithin(row + sh, row, row + W - sh); else if (sh < 0) buf.copyWithin(row, row - sh, row + W);
        if (tint) for (let x = 0; x < W; x++) buf[row + x] = ((buf[row + x] ^ 0x00ff3f00) | 0xff000000) >>> 0;
      }
    }
  }
  function drawBar() {
    rect(0, VH, W, H - VH, UI.bar);
    rect(0, VH, W, 1, UI.barHi);
    rect(0, VH + 1, W, 1, UI.barLo);
    const y = VH + 5;
    if (MENU_MODES.has(mode)) {
      const done = save.completed.filter(Boolean).length;
      text(`HI ${pad(save.hi, 7)}`, 8, y, 1, UI.gold);
      const places = Object.values(save.races).map((r) => r.bestPlace).filter(Boolean);
      if ((Math.floor(time / 3) & 1) && (save.clauderella.best || save.clauderella.bestEasy)) text(`DREAM ${pad(Math.max(save.clauderella.best, save.clauderella.bestEasy), 6)}`, CX, y, 1, UI.purple, "center");
      else if (places.length) text(`BEST RACE ${ordinal(Math.min(...places))}`, CX, y, 1, UI.pink, "center");
      text(`CLEARED ${done}/${LEVELS.length}`, W - 8, y, 1, UI.cream, "right");
      return;
    }
    if (CL_MODES.has(mode) || (mode === "pause" && pausedFrom === "clauderella")) { drawCLBar(y); return; }
    if (RACE_MODES.has(mode) || (mode === "pause" && pausedFrom === "race")) {
      const p = R.p;
      text(`LAP ${clamp(p.lap + 1, 1, R.laps)}/${R.laps}`, 6, y, 1, UI.cream);
      text(raceClock(R.t), 66, y, 1, UI.gold);
      const sp = clamp(Math.abs(p.v) / (30 * RD.speed), 0, 1);
      rect(126, y, 60, 7, UI.barLo); rect(126, y, Math.round(60 * sp), 7, sp > 0.75 ? UI.orange : UI.green);
      text("TURBO", 194, y, 1, UI.cream);
      for (let k = 0; k < 3; k++) rect(230 + k * 9, y, 7, 7, k < p.charges ? UI.orange : UI.barLo);
      text(`${ordinal(racePlace())}/6`, W - 6, y, 1, UI.gold, "right");
      return;
    }
    for (let i = 0; i < 4; i++) { rect(7 - i, y + i, 1 + i * 2, 1, pk3(COL.gemA)); rect(7 - i, y + 6 - i, 1 + i * 2, 1, pk3(COL.gemB)); }
    text(`${pad(L.got, 2)}/${pad(L.need, 2)}`, 15, y, 1, L.open ? UI.green : UI.cream);
    const t = Math.ceil(L.time), low = t <= 10 && (Math.floor(time * 4) & 1);
    text(`TIME ${clockStr(t)}`, 66, y, 1, low ? UI.red : UI.cream);
    if (P.roll) text("ROLL!", 132, y, 1, (Math.floor(time * 10) & 1) ? UI.orange : UI.gold);
    text(`SCORE ${pad(game.score, 7)}`, 168, y, 1, UI.gold);
    blit(sprites().front[0], 260, VH + 2, 1, H);
    text(`X${game.lives}`, 288, y, 1, UI.cream);
  }
  function drawTitle() {
    const HD = hero();
    text(HD.first, CX, 1, 2, UI.cream, "center");
    text(HD.last, CX, 15, 3, UI.red, "center");
    text("- BONUS STAGES, RACING & CLAUDERELLA -", CX, 38, 1, UI.gold, "center");
    blit(sprites().front[(time % 3) < 0.15 ? 1 : 0], 30, 76 + Math.round(Math.sin(time * 3) * 2), 2, VH);
    menu.forEach((m, i) => {
      const sel = i === menuIdx, y = 47 + i * 15, small = m.label.length > 15;
      if (sel) text(">", 104, y, 2, UI.gold);
      const col = m.id === "clauderella" ? pk3(hsv(time * 0.3, 0.6, 1)) : sel ? (m.id === "racing" || m.id === "glitch" ? UI.pink : UI.gold) : UI.cream;
      text(m.label, 120, small ? y + 3 : y, small ? 1 : 2, col);
    });
    if (msg) text(msg.text, CX, 1, 1, msg.col, "center");
  }
  function drawSelect() {
    darken(0, 0, W, VH);
    text("CHOOSE YOUR CHEESE", CX, 5, 2, UI.gold, "center");
    HERO_ORDER.forEach((id, i) => {
      const x = 6 + i * 105, sel = charSel === id, d = HERO_DEF[id], S = HEROES[id];
      panel(x, 24, 98, 146, sel ? UI.gold : UI.barLo);
      blit(sel ? S.win[Math.floor(time * 4) & 1] : S.front[(time % 2.5) < 0.15 ? 1 : 0], x + 25, 30, 2, VH);
      text(d.first, x + 49, 90, 1, sel ? UI.cream : UI.grey, "center");
      text(d.last, x + 49, 100, d.last.length > 7 ? 1 : 2, sel ? UI.red : UI.grey, "center");
      let sy = 118;
      for (const k in d.stats) {
        text(k, x + 6, sy, 1, UI.cream);
        for (let s = 0; s < 5; s++) rect(x + 42 + s * 10, sy, 8, 7, s < d.stats[k] ? (sel ? UI.gold : UI.grey) : UI.barLo);
        sy += 10;
      }
      if (d.energy) text("NEEDS MILK!", x + 49, 152, 1, sel ? UI.blue : UI.grey, "center");
      if (!sel) darken(x, 24, 98, 146, VH);
    });
    text("LEFT/RIGHT CHOOSE   ENTER OK   ESC BACK", CX, 176, 1, UI.cream, "center");
  }
  function drawTracks() {
    darken(0, 0, W, VH);
    text("RACING", CX, 4, 2, UI.pink, "center");
    const TC = [UI.pink, UI.orange, UI.blue, UI.red];
    TRACK_DEFS.forEach((t, i) => {
      const y = 22 + i * 38, sel = i === trackSel, rec = save.races[t.id];
      panel(8, y, 304, 35, sel ? UI.gold : UI.barLo);
      text(t.name, 14, y + 4, 2, TC[i % 4]);
      text("*".repeat(Math.round(t.speed * 3)), 306, y + 5, 1, UI.gold, "right");
      text(t.sub, 14, y + 19, 1, UI.cream);
      text(rec.bestPlace ? `BEST ${ordinal(rec.bestPlace)} ${raceClock(rec.bestTime / 10)}` : "NOT RACED", 14, y + 27, 1, rec.bestPlace ? UI.green : UI.grey);
      if (t.credit) text(t.credit, 306, y + 27, 1, UI.blue, "right");
      if (!sel) darken(8, y, 304, 35, VH);
    });
    text("UP/DOWN  ENTER RACE  ESC BACK", CX, 176, 1, UI.cream, "center");
  }
  function drawLevels() {
    darken(0, 0, W, VH);
    text("LEVEL SELECT", CX, 4, 2, UI.gold, "center");
    LEVELS.forEach((lv, i) => {
      const col = i & 1, row = i >> 1, x = col ? 162 : 6, y = 22 + row * 19, sel = i === levelSel, locked = i >= save.unlocked;
      panel(x, y, 152, 17, sel ? UI.gold : UI.barLo);
      rect(x + 2, y + 2, 3, 13, locked ? UI.grey : TAG_COL[lv.tag]);
      text(`${i + 1}.${locked ? "?????" : lv.name}`, x + 8, y + 5, 1, locked ? UI.grey : UI.cream);
      if (locked) text("LOCK", x + 148, y + 5, 1, UI.grey, "right");
      else if (save.completed[i]) text(clockStr(save.bestTime[i] || 0), x + 148, y + 5, 1, UI.green, "right");
      else text("NEW", x + 148, y + 5, 1, (Math.floor(time * 3) & 1) ? UI.gold : UI.orange, "right");
      if (locked) darken(x, y, 152, 17, VH);
    });
    const lv = LEVELS[levelSel];
    if (msg) text(msg.text, CX, 176, 1, msg.col, "center");
    else text(`${lv.tag}  -  ENTER PLAY  ESC BACK`, CX, 176, 1, TAG_COL[lv.tag], "center");
  }
  function drawRaceOverlay() {
    drawMinimap();
    const p = R.p, pl = racePlace();
    text(ordinal(pl), 8, 6, 3, pl <= 3 ? UI.gold : UI.cream);
    text("/6", 8 + ordinal(pl).length * 18, 14, 1, UI.cream);
    if (hero().energy) drawEnergy(8, 32, p.energy, p.tired);
    if (p.ship) {                                                // altitude gauge
      rect(6, 60, 6, 60, UI.ink); rect(7, 61, 4, 58, UI.barLo);
      const ay = 61 + Math.round(58 * (1 - (p.alt - 0.6) / 4.4));
      rect(5, ay - 1, 8, 3, UI.pink); rect(7, 61 + Math.round(58 * (1 - 1.9 / 4.4)), 4, 1, UI.green);
      text("ALT", 4, 122, 1, UI.pink);
    }
    if (p.drift) rect(CX - 20, 170, Math.min(40, Math.round(p.driftT * 26)), 3, p.driftT > 1.5 ? UI.blue : p.driftT > 0.7 ? UI.orange : UI.cream, VH);
    if (msg && (msg.t > 0.3 || Math.floor(time * 10) & 1)) text(msg.text, CX, 40, msg.text.length > 22 ? 1 : 2, msg.col, "center");
    if (mode === "rintro") {
      panel(36, 46, 220, 76);
      text(RD.name, 146, RD.name.length > 17 ? 56 : 53, RD.name.length > 17 ? 1 : 2, RD.id === "mine" ? UI.orange : UI.pink, "center");
      text(`${R.laps} LAPS VS 5 ANGRY TOMATOES`, 146, 71, 1, UI.cream, "center");
      text("2X UP TURBO  HOLD SPACE+TURN SLIDE", 146, 83, 1, UI.gold, "center");
      text(RD.tip, 146, 95, 1, UI.blue, "center");
      if (RD.credit) text(RD.credit, 146, 108, 1, UI.pink, "center");
      const lights = Math.min(3, Math.floor((modeT - 0.3) / 0.7));
      for (let k = 0; k < 3; k++) rect(CX - 26 + k * 20, 130, 12, 12, modeT > 3.0 ? UI.green : k < lights ? UI.red : UI.barLo);
    }
    if (p.fall) text("WHOOPS!", CX, 70, 3, UI.red, "center");
    if (mode === "rfinish") {
      panel(40, 14, 240, 150);
      text(R.place === 1 ? "YOU WIN THE RACE!" : `FINISHED ${ordinal(R.place)}`, CX, 22, 2, R.place <= 3 ? UI.gold : UI.cream, "center");
      const order = R.racers.slice().sort((a, b) => {
        const fa = a.finishTime || Infinity, fb = b.finishTime || Infinity;
        return fa !== fb ? fa - fb : progressOf(b) - progressOf(a);
      });
      order.forEach((r, k) => {
        const y = 46 + k * 14, me = !r.ai;
        rect(48, y, 5, 7, pk3(r.kart));
        text(`${k + 1}. ${r.name}`, 56, y, 1, me ? UI.gold : UI.cream);
        text(r.finishTime ? raceClock(r.finishTime) : "RACING", 264, y, 1, me ? UI.gold : r.finishTime ? UI.cream : UI.grey, "right");
      });
      const rec = save.races[RD.id];
      text(`BEST: ${ordinal(rec.bestPlace)}  ${rec.bestTime ? raceClock(rec.bestTime / 10) : "-"}`, CX, 136, 1, UI.pink, "center");
      if (modeT > 1.5 && (Math.floor(time * 2) & 1)) text("ENTER RACE AGAIN   ESC MENU", CX, 150, 1, UI.white, "center");
    }
  }
  function drawOverlay() {
    if (mode === "title") return drawTitle();
    if (mode === "select") return drawSelect();
    if (mode === "levels") return drawLevels();
    if (mode === "tracks") return drawTracks();
    if (CL_MODES.has(mode) || (mode === "pause" && pausedFrom === "clauderella")) return drawClauderellaOverlay();
    if (RACE_MODES.has(mode) || (mode === "pause" && pausedFrom === "race")) {
      drawRaceOverlay();
      if (mode === "pause") { darken(0, 0, W, VH); text("PAUSED", CX, 66, 3, UI.cream, "center"); text("P: RESUME    Q: QUIT TO MENU", CX, 96, 1, UI.gold, "center"); if (RD.credit) text(RD.credit, CX, 112, 1, UI.pink, "center"); }
      return;
    }
    if ((mode === "play" || mode === "intro") && hero().energy) drawEnergy(6, 5, P.energy, P.tired);
    if (msg && mode === "play" && (msg.t > 0.3 || Math.floor(time * 10) & 1)) text(msg.text, CX, 36, 1, msg.col, "center");
    if (mode === "play" && L.open) drawExitArrow();
    switch (mode) {
      case "intro": {
        panel(44, 26, 232, 76);
        const round = game.loop ? `  ROUND ${game.loop + 1}` : "";
        text(`STAGE ${game.levelIdx + 1}${round}`, CX, 34, 2, UI.gold, "center");
        text(L.def.name, CX, 54, 1, TAG_COL[L.def.tag], "center");
        text(`COLLECT ${L.need} GEMS, THEN REACH THE STAR`, CX, 66, 1, UI.cream, "center");
        const tips = { SPEED: "LONG STRAIGHTS - DOUBLE-TAP UP TO ROLL!", SPIN: "TURNTABLES SPIN YOU - SPIN LANES FLIP THE WORLD", JUMP: "SPACE JUMPS - ROLL + JUMP GOES FURTHER", ICE: "ICE IS SLIPPERY - STEER EARLY!", LAVA: "FEEL THE HEAT - ROLL THE LONG LOOPS!", NEON: "NEON SPIN LANES AND TURNTABLES!" };
        const tip = hero().energy ? "BABYRELLA: GRAB MILK TO STAY AWAKE!" : tips[L.def.tag] || (L.hurdles.length ? "SPACE JUMPS HURDLES - 2X UP ROLLS" : "TIP: DOUBLE-TAP UP TO ROLL");
        text(tip, CX, 84, 1, hero().energy ? UI.blue : L.def.tag === "SPEED" ? UI.orange : UI.gold, "center");
        if (modeT >= 1.4) { const n = 3 - Math.floor((modeT - 1.4) / 0.5); if (n > 0) text(String(n), CX, 112, 4, UI.white, "center"); }
        break;
      }
      case "pause": darken(0, 0, W, VH); text("PAUSED", CX, 70, 3, UI.cream, "center"); text("P: RESUME    Q: QUIT TO MENU", CX, 100, 1, UI.gold, "center"); text("PROGRESS IS SAVED AT EACH STAGE START", CX, 114, 1, UI.cream, "center"); break;
      case "win": {
        panel(44, 8, 232, 112);
        text(tally.storyDone ? "STORY COMPLETE!" : "BONUS COMPLETE!", CX, 16, 2, UI.gold, "center");
        text(`GEMS   ${pad(tally.gems, 2)} * 100 = ${tally.gems * 100}`, 60, 38, 1, UI.green);
        text(`TIME   ${pad(tally.time, 2)} *  50 = ${tally.timeBonus}`, 60, 50, 1, UI.cream);
        if (tally.perfect) text(`PERFECT!       +${tally.perfect}`, 60, 62, 1, UI.gold);
        if (tally.newBest) text("NEW BEST TIME!", 216, 62, 1, UI.orange, "center");
        text(`1UP!  LIVES ${game.lives}`, CX, 78, 2, UI.red, "center");
        text(`SCORE ${pad(game.score, 7)}  - SAVED`, CX, 98, 1, UI.cream, "center");
        if (modeT > 1 && (Math.floor(time * 2) & 1)) text("PRESS ENTER", CX, 108, 1, UI.white, "center");
        break;
      }
      case "fail": {
        darken(0, 0, W, VH);
        text("TIME UP!", CX, 56, 3, UI.red, "center");
        text(`LIVES LEFT ${game.lives}`, CX, 92, 1, UI.cream, "center");
        if (modeT > 1 && (Math.floor(time * 2) & 1)) text("PRESS ENTER TO RETRY", CX, 112, 1, UI.white, "center");
        break;
      }
      case "over": {
        darken(0, 0, W, VH);
        text("GAME OVER", CX, 50, 3, UI.red, "center");
        text(`SCORE ${pad(game.score, 7)}`, CX, 88, 1, UI.cream, "center");
        text(`HI    ${pad(save.hi, 7)}`, CX, 100, 1, UI.gold, "center");
        text("CLEARED STAGES STAY IN LEVEL SELECT", CX, 114, 1, UI.cream, "center");
        if (modeT > 1 && (Math.floor(time * 2) & 1)) text("PRESS ENTER", CX, 130, 1, UI.white, "center");
        break;
      }
    }
  }
  function render() {
    ox = shake > 0 ? Math.round(rand(-3, 3)) : 0;
    oy = shake > 0 ? Math.round(rand(-2, 2)) : 0;
    const racing = RACE_MODES.has(mode) || (mode === "pause" && pausedFrom === "race");
    const dreaming = CL_MODES.has(mode) || (mode === "pause" && pausedFrom === "clauderella");
    if (dreaming) { renderClauderella(); clPostFX(); }
    else if (racing) renderRace();
    else {
      drawSky();
      drawFloor();
      drawObjects();
      drawWeather();
      drawSpeedLines(false);
    }
    if (COL.haze) heatHaze();
    if (gfx > 0) glitchFx();
    drawBar();
    drawOverlay();
    if (glitchMsg && !MENU_MODES.has(mode)) text(glitchMsg.text, W - 4, racing ? 84 : 2, 1, (Math.floor(time * 12) & 1) ? UI.pink : UI.blue, "right");
    ctx.putImageData(img, 0, 0);
  }

  // ---------- Weather helper ----------
  function initWeather(kind) {
    weather = [];
    if (kind === "snow") for (let k = 0; k < 70; k++) weather.push({ x: rand(0, W), y: rand(0, VH), v: rand(14, 34), s: Math.random() < 0.25 ? 2 : 1, ph: rand(0, 6) });
    if (kind === "bats") for (let k = 0; k < 6; k++) weather.push({ x: rand(0, W), y: rand(6, 46), v: rand(18, 40) * (Math.random() < 0.5 ? -1 : 1), ph: rand(0, 6) });
    if (kind === "embers") for (let k = 0; k < 30; k++) weather.push({ x: rand(0, W), y: rand(0, VH), v: rand(10, 26), ph: rand(0, 6) });
  }
  // Heat haze: per-row horizontal wobble of the finished 3D image (lava themes)
  function heatHaze() {
    for (let y = 0; y < VH; y++) {
      const sh = Math.round(Math.sin(y * 0.21 + time * 8) * (0.4 + (y / VH) * 1.4));
      if (!sh) continue;
      const row = y * W;
      if (sh > 0) buf.copyWithin(row + sh, row, row + W - sh); else buf.copyWithin(row, row - sh, row + W);
    }
  }
  function hsv(h, s, v) {
    h = ((h % 1) + 1) % 1;
    const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    const c = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
    return [c[0] * 255, c[1] * 255, c[2] * 255];
  }
  function line2(x0, y0, x1, y1, c) {
    let dx = x1 - x0, dy = y1 - y0;
    const n = Math.min(1600, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    if (!n) return;
    dx /= n; dy /= n;
    for (let i = 0; i <= n; i++) { const xi = x0 | 0, yi = y0 | 0; if (xi >= 0 && xi < W && yi >= 0 && yi < VH) buf[yi * W + xi] = c; x0 += dx; y0 += dy; }
  }
  function line3(a, b, c) {
    if (a.z < NEAR && b.z < NEAR) return;
    if (a.z < NEAR) { const t = (NEAR - a.z) / (b.z - a.z); a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: NEAR }; }
    else if (b.z < NEAR) { const t = (NEAR - b.z) / (a.z - b.z); b = { x: b.x + (a.x - b.x) * t, y: b.y + (a.y - b.y) * t, z: NEAR }; }
    proj(a); const x0 = SX, y0 = SY; proj(b); line2(x0, y0, SX, SY, c);
  }

  // ---------- Race extras: CLAUDE'S CORKSCREW (tube) and WARP GATES ----------
  const ICE = { a: hex("#e8f8ff"), b: hex("#bfe6fa"), sparkle: hex("#ffffff"), snow: hex("#ffffff"), skirt: hex("#8fb8d8"), boost: hex("#5affb0") };
  const LAVA = { a: hex("#4a3a3a"), b: hex("#3a2c2c"), glow: hex("#ff6a1a"), glow2: hex("#ffcf5a"), wall: hex("#2a1a2a"), skirt: hex("#1a0e0e") };
  const TUBE_COL = ["#9fe8ff", "#e8fbff", "#5ab8f0", "#e8fbff"].map(hex);
  const warpSpin = () => (R.warpT > 0 ? (1 - R.warpT / 0.9) * Math.PI * 2 : 0);
  function drawIceLavaSeg(i, j, fl, kind, fog, blink, FL) {
    const ice = kind === K_ICE, band = (i >> 1) & 1 ? 1 : 0.9;
    for (const lat of [-HALF, HALF]) fillPolyD([wpt(i, lat), wpt(j, lat), wpt(j, lat, -0.5), wpt(i, lat, -0.5)], ice ? ICE.skirt : LAVA.skirt, 0.8, fog);
    if (ice) {
      for (let s = 0; s < 7; s++) {
        const l0 = -HALF + s, l1 = l0 + 1;
        let c = ((s + (i >> 1)) & 1) ? ICE.a : ICE.b;
        if ((fl & 1) && s >= 2 && s <= 4) c = blink ? BOOST_A : ICE.boost;
        else if ((i * 7 + s * 13) % 29 === 0) c = ICE.sparkle;
        fillPolyD([wpt(i, l0), wpt(i, l1), wpt(j, l1), wpt(j, l0)], c, FL * band, fog);
      }
    } else {
      fillPolyD([wpt(i, -HALF + 0.35), wpt(i, HALF - 0.35), wpt(j, HALF - 0.35), wpt(j, -HALF + 0.35)], (fl & 1) ? (blink ? BOOST_A : BOOST_B) : (i & 1 ? LAVA.a : LAVA.b), FL * band * ((fl & 2) ? 1.3 : 1), fog);
      const pulse = 1.05 + 0.25 * Math.sin(time * 6 + i * 0.4);
      for (const [l0, l1] of [[-HALF, -HALF + 0.35], [HALF - 0.35, HALF]]) fillPolyD([wpt(i, l0), wpt(i, l1), wpt(j, l1), wpt(j, l0)], (i & 2) ? LAVA.glow : LAVA.glow2, pulse, fog * 0.6);
      if ((i & 3) === 0) fillPolyD([wpt(i, -0.12, 0.01), wpt(i, 0.12, 0.01), wpt(j, 0.12, 0.01), wpt(j, -0.12, 0.01)], LAVA.glow2, 1.1, fog);
    }
    for (const [bit, lat] of [[8, HALF], [16, -HALF]]) {
      if (!(fl & bit)) continue;
      fillPolyD([wpt(i, lat), wpt(j, lat), wpt(j, lat, 0.5), wpt(i, lat, 0.5)], ice ? ICE.snow : LAVA.wall, ice ? 0.95 : 0.8, fog);
      if (!ice) fillPolyD([wpt(i, lat, 0.42), wpt(j, lat, 0.42), wpt(j, lat, 0.5), wpt(i, lat, 0.5)], LAVA.glow, 1.2, fog * 0.6);
    }
  }
  // The tube: 16 facets per ring; stripe phase follows the accumulated twist, so the stripes corkscrew.
  function drawTubeSeg(i, j, fl, fog, blink) {
    const T = TRK, K = 16, stp = (Math.PI * 2) / K, off = Math.floor(T.twist[i] / stp), band = (i >> 1) & 1 ? 1 : 0.9;
    const tp = (ii, phi) => { const s = Math.sin(phi), c = Math.cos(phi); return toCam(T.x[ii] + T.nx[ii] * s * TUBE_R, T.y[ii] + TUBE_R - c * TUBE_R, T.z[ii] + T.nz[ii] * s * TUBE_R); };
    for (let k = 0; k < K; k++) {
      const a0 = k * stp, a1 = a0 + stp, mid = a0 + stp / 2;
      const c = (fl & 1) && (k === 0 || k === K - 1) ? (blink ? BOOST_A : BOOST_B) : TUBE_COL[(((k + off) % 4) + 4) % 4];
      fillPolyD([tp(i, a0), tp(i, a1), tp(j, a1), tp(j, a0)], c, (0.62 + 0.4 * Math.cos(mid)) * band, fog);
    }
  }
  function drawWarp(i, d) {
    const T = TRK, cx = T.x[i], cy = T.y[i] + 2.4, cz = T.z[i], nx = T.nx[i], nz = T.nz[i], fog = fogAt(d) * 0.5, K = 20, spin = time * 4;
    const P3 = (a, r) => toCam(cx + nx * Math.cos(a) * r, cy + Math.sin(a) * r, cz + nz * Math.cos(a) * r);
    const cA = hex("#b45cff"), cB = hex("#4dfff0");
    for (let k = 0; k < K; k++) {
      const a0 = spin + (k / K) * Math.PI * 2, a1 = a0 + (Math.PI * 2) / K;
      fillPolyD([P3(a0, 3.3), P3(a1, 3.3), P3(a1, 4.0), P3(a0, 4.0)], k & 1 ? cA : cB, 1.2, fog);
    }
    for (let k = 0; k < 5; k++) { const a = -spin * 1.5 + k * 1.2566; fillPolyD([P3(a, 0.3), P3(a + 0.35, 3.2), P3(a + 0.18, 3.2)], k & 1 ? cB : cA, 1.1, fog); }
  }
  function enterTube() {
    const p = R.p;
    p.tube = true; p.sT = p.i + p.t; p.th = Math.asin(clamp(p.lat / TUBE_R, -1, 1)); p.drift = 0; p.air = false; R.flash = 0.25;
    say("CLAUDE'S CORKSCREW! STEER ROUND THE WALL", 2, UI.blue); Snd.sfx("spin"); musicGlitch("reverse", 0.6);
  }
  function exitTube() {
    const p = R.p, th = p.th;
    p.tube = false;
    const lat = clamp(Math.sin(th) * TUBE_R, -HALF * 0.8, HALF * 0.8), pt = trackAt(p.sT, lat);
    Object.assign(p, { x: pt.x, z: pt.z, y: pt.y, a: pt.a, ma: pt.a, hint: p.i, lat, th: 0 });
    if (Math.cos(th) < 0.2) { p.air = true; p.vy = 2; }
    R.camA = p.a;
  }
  // Inside the tube: drive along it with throttle; left/right walks you round the circumference while the
  // corkscrew twist keeps dragging you around. The camera rolls with you, so the whole world spins.
  function updateTube(dt, tiredK) {
    const p = R.p, T = TRK, N = T.N, mul = RD.speed, ctl = !R.finished && mode === "race";
    const turnIn = ctl ? (held("left") ? 1 : 0) - (held("right") ? 1 : 0) : 0;
    p.turn += (turnIn - p.turn) * Math.min(1, dt * 10);
    const top = (R.turboT > 0 ? 26 : R.boostT > 0 ? 24 : 18) * mul * tiredK;
    if (R.turboT > 0 || R.boostT > 0) p.v += Math.min(top - p.v, 30 * mul * dt);
    else if (ctl && held("up")) p.v += clamp(top - p.v, -25 * dt, 11 * mul * dt);
    else if (ctl && held("down")) p.v = Math.max(2, p.v - 22 * mul * dt);
    else p.v -= Math.min(Math.max(0, p.v - 2), 4 * mul * dt);
    p.sT += (p.v * dt) / T.seg;
    const u = ((p.sT % N) + N) % N, i = Math.floor(u), prevI = p.i;
    p.i = i; p.t = u - i; lapCheck(prevI, i);
    p.th = wrapPi(p.th + T.twistRate[i] * (p.v / T.seg) * 0.55 * dt - p.turn * 2.4 * dt);
    const pt = trackAt(p.sT, 0), r = TUBE_R * 0.97, s = Math.sin(p.th);
    p.x = pt.x + T.nx[i] * s * r; p.z = pt.z + T.nz[i] * s * r; p.y = pt.y + TUBE_R - Math.cos(p.th) * r;
    p.a = pt.a; p.ma = pt.a; p.lat = s * TUBE_R;
    if ((T.flag[i] & 1) && R.boostT < 0.7) { R.boostT = 1.1; Snd.sfx("boost"); }
  }
  function warpPlayer() {
    const p = R.p, N = TRK.N, prevI = p.i, target = (p.i + WARP_JUMP) % N, pt = trackAt(target, p.lat);
    Object.assign(p, { x: pt.x, z: pt.z, y: pt.y, a: pt.a, ma: pt.a, hint: target, i: target, air: false, drift: 0 });
    lapCheck(prevI, target);
    R.camA = p.a; R.camY = p.y; R.warpT = 0.9; R.flash = 0.4; R.boostT = Math.max(R.boostT, 1);
    Snd.sfx("warp"); say("WARP!", 0.9, UI.purple); musicGlitch(Math.random() < 0.5 ? "stutter" : "switch", 0.9);
  }

  // =====================================================================
  //  CLAUDERELLA — a dream mode imagined by Claude.
  //  A little cheese of light runs an endless, procedurally dreamed road
  //  through six mathematical "journeys". The road yaws, climbs,
  //  corkscrews and curls into gravity pipes you can run all the way
  //  round. A director stages rushes, sudden bullet time, swooping camera
  //  moves and full glitch-outs. Sparks keep the dream alive, doubts
  //  drain it, and every chapter the dream rewrites one of its rules.
  // =====================================================================
  const CL_SEG = 2, CL_HALF = 4, CL_AHEAD = 70, CL_BEHIND = 8, CL_ZONE_LEN = 420;
  const CL_RULES = [
    { id: "spin", name: "SPIN DREAM" }, { id: "mirror", name: "MIRROR WORLD" }, { id: "moon", name: "MOON GRAVITY" },
    { id: "hyper", name: "HYPERSPEED" }, { id: "glitch", name: "GLITCH STORM" }, { id: "rainbow", name: "PAINTED DREAM" },
  ];
  const CL_MODES = new Set(["cintro", "clauderella", "cover"]);

  // ---- mathematical art (unit-scale local coordinates) ----
  const MATH = (() => {
    const lis = [], knot = [], lor = [], spiro = [], rose = [], sier = [];
    for (let i = 0; i <= 360; i++) { const t = (i / 360) * Math.PI * 2; lis.push([Math.sin(3 * t + 0.5), Math.sin(4 * t), Math.sin(5 * t + 1)]); }
    for (let i = 0; i <= 300; i++) { const t = (i / 300) * Math.PI * 2, r = 1 + 0.45 * Math.cos(5 * t); knot.push([(r * Math.cos(3 * t)) / 1.45, (0.45 * Math.sin(5 * t)) / 1.45, (r * Math.sin(3 * t)) / 1.45]); }
    let x = 0.1, y = 0, z = 0;
    for (let i = 0; i < 1700; i++) {
      const dx = 10 * (y - x), dy = x * (28 - z) - y, dz = x * y - (8 / 3) * z;
      x += dx * 0.008; y += dy * 0.008; z += dz * 0.008;
      if (i > 100 && i % 2 === 0) lor.push([x / 22, (z - 25) / 22, y / 22]);
    }
    for (let i = 0; i <= 420; i++) { const t = (i / 420) * Math.PI * 6, R0 = 5, r = 3, d = 5; spiro.push([((R0 - r) * Math.cos(t) + d * Math.cos(((R0 - r) / r) * t)) / 7, ((R0 - r) * Math.sin(t) - d * Math.sin(((R0 - r) / r) * t)) / 7, 0.15 * Math.sin(t * 2)]); }
    for (let i = 0; i <= 420; i++) { const t = (i / 420) * Math.PI * 6, r = Math.cos((5 / 3) * t); rose.push([r * Math.cos(t), r * Math.sin(t), 0.25 * Math.sin(3 * t)]); }
    const tri = (a, b, c, depth) => {
      if (!depth) { sier.push([a, b], [b, c], [c, a]); return; }
      const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      const ab = m(a, b), bc = m(b, c), ca = m(c, a);
      tri(a, ab, ca, depth - 1); tri(ab, b, bc, depth - 1); tri(ca, bc, c, depth - 1);
    };
    tri([0, 1, 0], [-0.95, -0.7, 0.2], [0.95, -0.7, -0.2], 4);
    return { lissajous: { strip: lis }, knot: { strip: knot }, lorenz: { strip: lor }, spiro: { strip: spiro }, rose: { strip: rose }, sierpinski: { edges: sier } };
  })();
  const POLY = (() => {
    const mk = (v) => {
      let min = Infinity;
      for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) min = Math.min(min, Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]));
      const e = [];
      for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if (Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]) < min * 1.01) e.push([i, j]);
      return { v, e };
    };
    const g = (1 + Math.sqrt(5)) / 2, ico = [];
    for (const a of [-1, 1]) for (const b of [-g, g]) ico.push([0, a, b], [a, b, 0], [b, 0, a]);
    return {
      octa: mk([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]),
      tetra: mk([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map((p) => p.map((c) => c * 0.7))),
      ico: mk(ico.map((p) => p.map((c) => c / g))),
    };
  })();
  const CL_ZONES = [
    { name: "LISSAJOUS SEA", art: "lissajous", pylon: "octa", hue: 0.55 },
    { name: "TORUS KNOT", art: "knot", pylon: "ico", hue: 0.85 },
    { name: "STRANGE ATTRACTOR", art: "lorenz", pylon: "tetra", hue: 0.08 },
    { name: "SIERPINSKI SKY", art: "sierpinski", pylon: "tetra", hue: 0.3 },
    { name: "SPIROGRAPH GARDEN", art: "spiro", pylon: "ico", hue: 0.7 },
    { name: "ROSE MANDALA", art: "rose", pylon: "octa", hue: 0.95 },
  ];
  const CL_CAMS = { swing: "CAMERA SWING", flyby: "FLYBY", top: "OVERHEAD", back: "LOOKING BACK", side: "SIDE TRACK" };
  const CL = {
    segs: [], objs: [], base: 0, gen: null, s: 0, lat: 0, h: 0, vh: 0, v: 14, meter: 100, score: 0, sparks: 0, chapter: 1, rule: null, nextChapter: 25,
    inv: 0, spinT: 0, spinDir: 1, dash: 0, lucid: 0, dist: 0, hue: 0, glT: 0, chapterSpin: 0, lastLT: -9, lastRT: -9, newBest: false,
    lives: 1, easy: false, timeScale: 1, zone: 0, nextEv: 140, ev: "", evT: 0, rush: 0, bullet: 0, fx: null, fxT: 0,
    cam: null, zoom: 1, zoomV: 0, inPipe: false, camPos: [0, 0, 0], flyPos: null,
  };
  function clauderellaFrame(f, front) {
    const g = grid();
    gdisc(g, 2.5, 13 + (f & 1), 1.8, "q"); gdisc(g, 20.5, 14, 1.8, "q");
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const dx = (x - 11.5) / 8.6, dy = (y - 12) / 8.8, q = dx * dx + dy * dy;
      if (q > 1) continue;
      gset(g, x, y, q > 0.72 ? "q" : (y + f) % 3 === 0 ? "u" : y & 1 ? "Q" : "q");
    }
    for (let y = 18; y < 28; y++) {
      const half = Math.max(0, Math.round(7 - (y - 18) * 0.75)), off = Math.round(Math.sin(y * 0.7 + f * 1.6) * 1.5);
      for (let x = 12 - half + off; x < 12 + half + off; x++) gset(g, x, y, (x + y + f) % 4 === 0 ? "u" : y > 23 ? "M" : "m");
    }
    for (let x = 8; x < 16; x++) gset(g, x, 3, "y");
    for (const [x, y] of [[8, 2], [11, 1], [12, 1], [15, 2], [11, 2], [12, 2]]) gset(g, x, y, "y");
    gset(g, 11, 0, "m");
    gset(g, 21, 13, "y"); gset(g, 22, 12, "y"); gset(g, 20, 14, "Q");
    const sp = [[23, 10], [21, 9], [23, 14], [19, 10]][f];
    gset(g, sp[0], sp[1], "u");
    if (front) {
      for (const x0 of [8, 14]) { gset(g, x0, 10, "u"); gset(g, x0 + 1, 10, "k"); gset(g, x0, 11, "k"); gset(g, x0 + 1, 11, "k"); }
      for (const x of [10, 11, 12, 13]) gset(g, x, 15, x === 10 || x === 13 ? "m" : "M");
      gset(g, 6, 13, "m"); gset(g, 17, 13, "m");
    }
    return finish(g);
  }
  const CLAUDERELLA = { back: [0, 1, 2, 3].map((f) => clauderellaFrame(f, false)), front: [0, 1, 2, 3].map((f) => clauderellaFrame(f, true)) };

  // ---- the dreamed road: turtle frames + "pipe" amount k (0 flat ribbon .. 1 full gravity tube) ----
  function clFrame(seg) {
    const cy = Math.cos(seg.yaw), sy = Math.sin(seg.yaw), cp = Math.cos(seg.pitch), sp = Math.sin(seg.pitch);
    const f = [sy * cp, sp, cy * cp], r0 = [-cy, 0, sy];
    const u0 = [r0[1] * f[2] - r0[2] * f[1], r0[2] * f[0] - r0[0] * f[2], r0[0] * f[1] - r0[1] * f[0]];
    const cr = Math.cos(seg.roll), sr = Math.sin(seg.roll);
    seg.f = f;
    seg.r = [r0[0] * cr + u0[0] * sr, r0[1] * cr + u0[1] * sr, r0[2] * cr + u0[2] * sr];
    seg.u = [-r0[0] * sr + u0[0] * cr, -r0[1] * sr + u0[1] * cr, -r0[2] * sr + u0[2] * cr];
  }
  const clPhi = (seg, lat) => (seg.k > 0.01 ? (lat / CL_HALF) * seg.k * Math.PI : 0);
  // Surface point at lateral position `lat`, lifted `h` along the local surface normal (which points at the pipe centre)
  function clSurf(seg, lat, h) {
    let a = lat, b = h;
    if (seg.k > 0.01) {
      const Rr = Math.max(3.2, CL_HALF / (seg.k * Math.PI)), ph = clPhi(seg, lat), sp = Math.sin(ph), cp = Math.cos(ph);
      a = Rr * sp - sp * h; b = Rr * (1 - cp) + cp * h;
    }
    return [seg.x + seg.r[0] * a + seg.u[0] * b, seg.y + seg.r[1] * a + seg.u[1] * b, seg.z + seg.r[2] * a + seg.u[2] * b];
  }
  function clGenSeg() {
    const g = CL.gen;
    if (--g.left <= 0) {
      g.left = 12 + Math.floor(Math.random() * 18);
      g.dyaw = Math.random() < 0.3 ? 0 : rand(-0.06, 0.06);
      g.dpitch = rand(-0.03, 0.03);
      const spin = CL.rule && CL.rule.id === "spin", tw = spin ? 0.12 : 0.05;
      g.droll = Math.random() < (spin ? 0.8 : 0.45) ? rand(-tw, tw) : 0;
    }
    // gravity pipe schedule: ramp up, hold, ramp down
    if (g.pipePhase === 0) { if (--g.pipeCD <= 0 && g.n > 40) { g.pipePhase = 1; g.pipeI = 0; g.pipeLen = 30 + Math.floor(Math.random() * 30); g.pipeDir = Math.random() < 0.5 ? -1 : 1; } }
    else {
      g.pipeI++;
      if (g.pipePhase === 1 && g.pipeI >= 14) { g.pipePhase = 2; g.pipeI = 0; }
      else if (g.pipePhase === 2 && g.pipeI >= g.pipeLen) { g.pipePhase = 3; g.pipeI = 0; }
      else if (g.pipePhase === 3 && g.pipeI >= 14) { g.pipePhase = 0; g.pipeCD = 70 + Math.floor(Math.random() * 60); }
    }
    const ramp = g.pipePhase === 1 ? g.pipeI / 14 : g.pipePhase === 2 ? 1 : g.pipePhase === 3 ? 1 - g.pipeI / 14 : 0;
    const k = ramp * ramp * (3 - 2 * ramp);
    g.yaw += g.dyaw * (1 - k * 0.6);
    g.pitch = clamp(g.pitch + g.dpitch, -0.22, 0.22);
    if (Math.abs(g.pitch) >= 0.22) g.dpitch = -g.dpitch;
    g.roll += g.droll;
    const seg = { idx: g.n++, x: g.x, y: g.y, z: g.z, yaw: g.yaw, pitch: g.pitch, roll: g.roll, k, pdir: g.pipeDir || 1 };
    clFrame(seg);
    g.x += seg.f[0] * CL_SEG; g.y += seg.f[1] * CL_SEG; g.z += seg.f[2] * CL_SEG;
    CL.segs.push(seg);
    if (seg.idx > 14) {
      if (k > 0.5) {                                         // a helix of sparks spirals round the pipe
        if (seg.idx % 2 === 0) CL.objs.push({ k: "spark", s: seg.idx + 0.5, lat: (((seg.idx * 0.9) % 8) + 8) % 8 - 4, h: 0.6, taken: false });
        if (seg.idx % 9 === 4 && Math.random() < 0.6) CL.objs.push({ k: "doubt", s: seg.idx + 0.5, lat: rand(-4, 4), h: 0.55, taken: false, rot: rand(0, 6) });
      } else {
        if (seg.idx % 3 === 0 && Math.random() < 0.6) {
          const lane = (Math.floor(seg.idx / 9) % 5) - 2;
          CL.objs.push({ k: "spark", s: seg.idx + 0.5, lat: clamp(lane * 1.5 + Math.sin(seg.idx * 0.4) * 0.6, -3.4, 3.4), h: 0.6, taken: false });
        }
        if (seg.idx % 7 === 3 && Math.random() > 0.25 && k < 0.05) {
          const free = Math.floor(Math.random() * 5);
          for (let l = 0; l < 5; l++) if (l !== free && Math.random() < 0.42 + Math.min(0.25, CL.chapter * 0.03)) CL.objs.push({ k: "doubt", s: seg.idx + 0.5, lat: (l - 2) * 1.6, h: 0.55, taken: false, rot: rand(0, 6) });
        }
      }
      if (seg.idx % 97 === 50) CL.objs.push({ k: "prism", s: seg.idx + 0.5, lat: rand(-2, 2), h: 1.1, taken: false });
    }
  }
  const clSeg = (s) => CL.segs[Math.floor(s) - CL.base];
  function clPoint(s, lat, h) {
    const a = clSeg(s);
    if (!a) return null;
    const b = clSeg(s + 1) || a, t = s - Math.floor(s), pa = clSurf(a, lat, h), pb = clSurf(b, lat, h);
    return [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t];
  }
  function clStream() {
    while (CL.segs[CL.segs.length - 1].idx < CL.s + CL_AHEAD) clGenSeg();
    while (CL.segs[0].idx < CL.s - CL_BEHIND) { CL.segs.shift(); CL.base++; }
    CL.objs = CL.objs.filter((o) => o.s > CL.s - CL_BEHIND);
  }
  function startClauderella() {
    CL.segs = []; CL.objs = []; CL.base = 0;
    CL.gen = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, dyaw: 0, dpitch: 0, droll: 0, left: 10, n: 0, pipePhase: 0, pipeCD: 90, pipeI: 0, pipeLen: 0, pipeDir: 1 };
    CL.easy = !!save.clEasy;
    Object.assign(CL, { s: CL_BEHIND + 2, lat: 0, h: 0, vh: 0, v: 14, meter: 100, score: 0, sparks: 0, chapter: 1, rule: null, nextChapter: 25,
      inv: 0, spinT: 0, dash: 0, lucid: 0, dist: 0, hue: Math.random() * 0.1, glT: 0, chapterSpin: 0, newBest: false, lives: CL.easy ? 3 : 1,
      timeScale: 1, zone: 0, nextEv: 140, ev: "", evT: 0, rush: 0, bullet: 0, fx: null, fxT: 0, cam: null, zoom: 1, zoomV: 0, inPipe: false, flyPos: null });
    for (let k = 0; k < CL_AHEAD + CL_BEHIND + 4; k++) clGenSeg();
    COL = makeTheme("dream"); fogNear = 40; fogFar = 125;
    particles.length = 0; weather = []; msg = null;
    mode = "cintro"; modeT = 0; FOC = BASE_FOC;
    Snd.play("dream"); Snd.setDreamKey(0); Snd.setBoost(0);
    updateCLCam(0);
  }
  function clNextChapter() {
    CL.chapter++;
    CL.nextChapter += 25 + CL.chapter * 3;
    const pool = CL_RULES.filter((r) => !CL.rule || r.id !== CL.rule.id);
    CL.rule = pool[Math.floor(Math.random() * pool.length)];
    CL.chapterSpin = 1.2; CL.meter = Math.min(100, CL.meter + 25); gfx = 0.3; CL.zoomV -= 1.5;
    say(`CHAPTER ${CL.chapter}: ${CL.rule.name}`, 2.6, UI.pink);
    Snd.sfx("open"); Snd.setDreamKey(CL.chapter);
  }
  function clLoseLife() {
    if (CL.lives > 1) {
      CL.lives--; CL.meter = 100; CL.inv = 2.5; CL.bullet = 1.6; CL.chapterSpin = 1.2; CL.zoomV += 3;
      say(`WAKE UP... AND DREAM AGAIN! ${CL.lives} ${CL.lives === 1 ? "LIFE" : "LIVES"} LEFT`, 2.2, UI.blue);
      Snd.sfx("need"); Snd.glitch("tape");
      return;
    }
    CL.meter = 0;
    mode = "cover"; modeT = 0; Snd.stop(); Snd.sfx("lose");
    CL.timeScale = 1; CL.fx = null; CL.fxT = 0; CL.bullet = 0; CL.rush = 0; CL.cam = null;
    const sc = Math.floor(CL.score), rec = save.clauderella, key = CL.easy ? "bestEasy" : "best";
    CL.newBest = sc > (rec[key] || 0);
    rec[key] = Math.max(rec[key] || 0, sc); rec.chapter = Math.max(rec.chapter, CL.chapter);
    writeSave();
  }
  function clJump() { if (CL.h <= 0 && CL.vh <= 0) { CL.vh = CL.rule && CL.rule.id === "moon" ? 5 : 7; Snd.sfx("jump"); } }
  function clDash() { if (CL.meter > 12 && CL.dash <= 0) { CL.meter -= 10; CL.dash = 1; CL.zoomV -= 2; Snd.sfx("boost"); } }
  function clSpin(dir) { if (CL.spinT <= 0) { CL.spinT = 0.5; CL.inv = Math.max(CL.inv, 0.55); CL.spinDir = dir; Snd.sfx("spin"); } }

  // ---- the director: stages rushes, bullet time, camera moves and glitch-outs ----
  function clEvent() {
    const pick = ["rush", "camera", "glitchout", "camera", "rush", "glitchout"][Math.floor(Math.random() * 6)];
    if (pick === "rush" && CL.bullet <= 0) { CL.rush = 3.6; CL.ev = "RUSH!"; CL.zoomV -= 2.5; Snd.sfx("boost"); musicGlitch("stutter", 0.6); }
    else if (pick === "camera" || pick === "rush") {
      const m = ["swing", "flyby", "top", "back", "side"][Math.floor(Math.random() * 5)];
      CL.cam = { mode: m, t: 0, dur: m === "flyby" ? 3.2 : 5.5, w: [0.35, 1.1, 2.6][Math.floor(Math.random() * 3)] };
      CL.flyPos = m === "flyby" ? clPoint(CL.s + 16, CL.lat + 6, 3) : null;
      CL.ev = CL_CAMS[m] + (m === "swing" ? ["  (SLOW PAN)", "  (PAN)", "  (WHIP PAN)"][[0.35, 1.1, 2.6].indexOf(CL.cam.w)] : "");
    } else {
      const fx = { invert: false, split: 0, mosaic: 0, kaleido: false, swap: false, scan: false, smear: false };
      const keys = ["invert", "split", "mosaic", "kaleido", "swap", "scan", "smear"].sort(() => Math.random() - 0.5).slice(0, 2 + Math.floor(Math.random() * 2));
      for (const k of keys) fx[k] = k === "split" ? 3 + Math.floor(Math.random() * 4) : k === "mosaic" ? 3 + Math.floor(Math.random() * 3) : true;
      CL.fx = fx; CL.fxT = 3.5 + Math.random() * 2; CL.ev = "GLITCH OUT: " + keys.join(" + ").toUpperCase();
      musicGlitch(null, 1, true);
    }
    CL.evT = 2;
  }
  function updateCLCam(dt) {
    const seg = clSeg(CL.s) || CL.segs[0], sb = CL.s - 3.2, sbSeg = clSeg(sb) || CL.segs[0];
    const kNow = seg.k, latCam = CL.lat * (0.6 + 0.4 * kNow);
    const c = clPoint(sb, latCam, 2.4) || [sbSeg.x, sbSeg.y, sbSeg.z];
    let yaw = sbSeg.yaw, pitch = 0.15 - sbSeg.pitch, pos = c;
    let roll = seg.roll + clPhi(seg, CL.lat);
    // special camera moves blend in and out around the chase camera
    if (CL.cam) {
      const cm = CL.cam, P = clPoint(CL.s, CL.lat, CL.h + 0.7);
      const b = clamp(Math.min(cm.t / 0.6, (cm.dur - cm.t) / 0.6), 0, 1), e = b * b * (3 - 2 * b);
      const n = (() => { const q = clPoint(CL.s, CL.lat, CL.h + 1.7); return [q[0] - P[0], q[1] - P[1], q[2] - P[2]]; })();
      const f = seg.f, rr = [f[1] * n[2] - f[2] * n[1], f[2] * n[0] - f[0] * n[2], f[0] * n[1] - f[1] * n[0]];
      const at = (a, bR, cU) => [P[0] + f[0] * a + rr[0] * bR + n[0] * cU, P[1] + f[1] * a + rr[1] * bR + n[1] * cU, P[2] + f[2] * a + rr[2] * bR + n[2] * cU];
      let q;
      if (cm.mode === "swing") { const ang = Math.sin(cm.t * cm.w * 2) * 1.25; q = at(-4.8 * Math.cos(ang), 4.8 * Math.sin(ang), 2.0); }
      else if (cm.mode === "side") q = at(-1.2, 5.5, 1.3);
      else if (cm.mode === "top") q = at(-2.5, 0, 9.5);
      else if (cm.mode === "back") q = at(5.5, 0.8, 1.6);
      else q = CL.flyPos || at(6, 6, 3);
      const d = [P[0] - q[0], P[1] - q[1], P[2] - q[2]], dl = Math.hypot(d[0], d[1], d[2]) || 1;
      const sy = Math.atan2(d[0], d[2]), sp = clamp(-Math.asin(d[1] / dl), -1.3, 1.3);
      pos = [c[0] + (q[0] - c[0]) * e, c[1] + (q[1] - c[1]) * e, c[2] + (q[2] - c[2]) * e];
      yaw = yaw + wrapPi(sy - yaw) * e; pitch = pitch + (sp - pitch) * e;
    }
    if (CL.rule && CL.rule.id === "spin") roll += time * 1.2;
    if (CL.spinT > 0) roll += (1 - CL.spinT / 0.5) * Math.PI * 2 * CL.spinDir;
    if (CL.chapterSpin > 0) roll += (1 - CL.chapterSpin / 1.2) * Math.PI * 2;
    // zoom: a damped spring around a target (zoom out in rushes, zoom in for bullet time)
    const tgt = CL.bullet > 0 ? 1.55 : CL.rush > 0 ? 0.6 : 1 - clamp((CL.v - 14) / 40, 0, 0.3) - (CL.rule && CL.rule.id === "hyper" ? 0.1 : 0);
    if (dt) { CL.zoomV += ((tgt - CL.zoom) * 40 - CL.zoomV * 8) * dt; CL.zoom = clamp(CL.zoom + CL.zoomV * dt, 0.45, 2.2); } else CL.zoom = tgt;
    FOC = BASE_FOC * CL.zoom;
    CL.camPos = pos;
    setCam(pos[0], pos[1], pos[2], yaw, pitch);
    setRoll(roll, CX, CY);
  }
  function updateCL(dtReal) {
    CL.chapterSpin = Math.max(0, CL.chapterSpin - dtReal);
    if (mode !== "clauderella") { CL.s += (6 * dtReal) / CL_SEG; CL.hue += dtReal * 0.03; clStream(); updateCLCam(dtReal); return; }
    // time warps: rush -> abrupt bullet time
    if (CL.rush > 0) { CL.rush -= dtReal; if (CL.rush <= 0) { CL.bullet = 2.3; CL.ev = "BULLET TIME"; CL.evT = 2; CL.zoomV += 4; Snd.glitch("tape"); } }
    if (CL.bullet > 0) CL.bullet -= dtReal;
    CL.timeScale = CL.bullet > 0 ? (CL.bullet < 0.5 ? 0.22 + (0.5 - CL.bullet) * 1.56 : 0.22) : 1;
    const dt = dtReal * CL.timeScale;
    CL.evT -= dtReal; CL.fxT -= dtReal; if (CL.fxT <= 0) CL.fx = null;
    if (CL.cam) { CL.cam.t += dtReal; if (CL.cam.t >= CL.cam.dur) CL.cam = null; }
    if (CL.dist > CL.nextEv) { CL.nextEv = CL.dist + 150 + Math.random() * 130; clEvent(); }
    const zone = Math.floor(CL.dist / CL_ZONE_LEN) % CL_ZONES.length;
    if (zone !== CL.zone) { CL.zone = zone; say(`JOURNEY: ${CL_ZONES[zone].name}`, 2.4, UI.gold); CL.zoomV -= 2; musicGlitch("layer", 0.7); }
    const rule = CL.rule && CL.rule.id;
    const base = Math.min(34, 14 + CL.dist * 0.006) * (rule === "hyper" ? 1.4 : 1) * (CL.rush > 0 ? 2.2 : 1);
    CL.dash = Math.max(0, CL.dash - dt);
    CL.v += ((CL.dash > 0 ? base * 1.5 : base) - CL.v) * Math.min(1, dtReal * (CL.rush > 0 ? 4 : 2));
    CL.s += (CL.v * dt) / CL_SEG; CL.dist += CL.v * dt;
    clStream();
    const seg = clSeg(CL.s) || CL.segs[0], full = seg.k > 0.97;
    if (seg.k > 0.5 && !CL.inPipe) { CL.inPipe = true; say("GRAVITY WALL! RUN ROUND THE PIPE", 1.8, UI.blue); CL.zoomV -= 1.5; }
    else if (seg.k < 0.3) CL.inPipe = false;
    let st = (held("right") ? 1 : 0) - (held("left") ? 1 : 0);
    if (rule === "mirror") st = -st;
    const steerDt = dtReal * Math.max(CL.timeScale, 0.5);
    CL.lat += st * 8.5 * steerDt + (CL.spinT > 0 ? CL.spinDir * 9 * dt : 0) + seg.k * seg.pdir * 1.7 * dt;   // the pipe's gravity current drags you round
    if (full) { if (CL.lat > CL_HALF) CL.lat -= CL_HALF * 2; else if (CL.lat < -CL_HALF) CL.lat += CL_HALF * 2; }
    else CL.lat = clamp(CL.lat, -CL_HALF + 0.4, CL_HALF - 0.4);
    const grav = rule === "moon" ? 6 : 18;
    if (CL.h > 0 || CL.vh > 0) { CL.vh -= grav * dt; CL.h += CL.vh * dt; if (CL.h <= 0) { CL.h = 0; CL.vh = 0; } }
    CL.spinT = Math.max(0, CL.spinT - dt); CL.inv = Math.max(0, CL.inv - dt); CL.lucid = Math.max(0, CL.lucid - dt);
    CL.meter -= (4 + CL.chapter * 0.4) * dt;
    const at = (o) => clPoint(o.s, o.lat, o.h) || [0, 0, 0];
    for (const o of CL.objs) {
      if (o.taken) continue;
      if (CL.lucid > 0 && o.k === "spark" && o.s > CL.s && o.s - CL.s < 8) o.lat += (CL.lat - o.lat) * Math.min(1, dt * 6);
      if (Math.abs(o.s - CL.s) > 0.6) continue;
      let dl = Math.abs(o.lat - CL.lat);
      if (full) dl = Math.min(dl, CL_HALF * 2 - dl);
      if (o.k === "spark" && dl < 1.0) {
        o.taken = true; CL.sparks++; CL.meter = Math.min(100, CL.meter + 7); CL.score += 50; Snd.sfx("gem"); CL.zoomV -= 0.5;
        const p = at(o); burst(p[0], p[1], p[2], [hsv(CL.hue, 0.6, 1), [255, 232, 74], [255, 255, 255]], 8, 0);
      } else if (o.k === "doubt" && dl < 1.0 && CL.h < 0.8) {
        o.taken = true;
        const p = at(o);
        if (CL.inv > 0 || CL.lucid > 0) { CL.score += 25; Snd.sfx("ring"); burst(p[0], p[1], p[2], [[255, 58, 208], [42, 10, 58]], 10, 0); }
        else { CL.meter -= 26; shake = 0.35; gfx = 0.25; CL.zoomV += 2.5; Snd.sfx("crash"); say("A DOUBT! KEEP DREAMING!", 1, UI.purple); }
      } else if (o.k === "prism" && dl < 1.4) {
        o.taken = true; CL.lucid = 6; CL.meter = Math.min(100, CL.meter + 20); Snd.sfx("open");
        say("LUCID DREAM! INVINCIBLE + MAGNET", 1.8, UI.gold);
      }
    }
    if (CL.sparks >= CL.nextChapter) clNextChapter();
    if (rule === "glitch") { CL.glT -= dtReal; if (CL.glT <= 0) { musicGlitch(null, 1, true); CL.glT = 3; } }
    CL.hue += dt * (rule === "rainbow" ? 0.25 : 0.02);
    CL.score += CL.v * dt * 0.5 * (CL.easy ? 0.6 : 1);
    Snd.setBoost(CL.dash > 0 || CL.rush > 0 || rule === "hyper" ? 1 : 0);
    const pp = clPoint(CL.s, CL.lat, CL.h + 0.2);
    if (pp) particles.push({ x: pp[0], y: pp[1], z: pp[2], vx: rand(-0.6, 0.6), vy: rand(-0.4, 0.6), vz: rand(-0.6, 0.6), life: 0.45, c: hsv(CL.hue + Math.random() * 0.2, 0.7, 1), g: 0 });
    if (CL.meter <= 0) clLoseLife();
    updateCLCam(dtReal);
  }

  // ---- rendering ----
  function clW(seg, lat, h = 0) { const p = clSurf(seg, lat, h); return toCam(p[0], p[1], p[2]); }
  const clHue = () => CL.hue + CL_ZONES[CL.zone].hue;
  function drawDreamSeg(seg, d) {
    const nxt = CL.segs[seg.idx + 1 - CL.base];
    if (!nxt) return;
    const fog = fogAt(d), rainbow = CL.rule && CL.rule.id === "rainbow", hb = clHue();
    const neon = pk3(mix(hsv(hb + seg.idx * 0.006, 0.75, 1), COL.fog, fog * 0.85));
    const pipe = seg.k > 0.25 || nxt.k > 0.25, lanes = pipe ? 10 : 5, lw = (CL_HALF * 2) / lanes;
    if (!pipe) for (const lat of [-CL_HALF, CL_HALF]) fillPolyD([clW(seg, lat), clW(nxt, lat), clW(nxt, lat, -0.35), clW(seg, lat, -0.35)], hsv(hb + 0.5, 0.8, 0.5), 1, fog);
    for (let l = 0; l < lanes; l++) {
      const l0 = -CL_HALF + l * lw, l1 = l0 + lw, li = Math.floor((l * 5) / lanes);
      const base = rainbow ? RAINBOW[(li + Math.floor(seg.idx / 2)) % 7] : hsv(hb + 0.55 + li * 0.03 + (pipe ? l * 0.02 : 0), 0.7, (seg.idx & 1) ? 0.24 : 0.17);
      fillPolyD([clW(seg, l0), clW(seg, l1), clW(nxt, l1), clW(nxt, l0)], base, rainbow ? 0.9 : 1, fog);
    }
    for (let l = 0; l <= lanes; l++) { const lat = -CL_HALF + l * lw; line3(clW(seg, lat, 0.03), clW(nxt, lat, 0.03), neon); }
    if (seg.idx % 4 === 0) for (let l = 0; l < lanes; l++) { const lat = -CL_HALF + l * lw; line3(clW(seg, lat, 0.03), clW(seg, lat + lw, 0.03), neon); }
  }
  function drawPylon(seg, side, d) {
    const z = CL_ZONES[CL.zone], P = POLY[z.pylon], fog = fogAt(d);
    const c = clSurf(seg, side * 7.5, 1.8), rot = time * 0.9 + seg.idx, ca = Math.cos(rot), sa = Math.sin(rot), cb = Math.cos(rot * 0.7), sb = Math.sin(rot * 0.7), sc = 1.3;
    const pts = P.v.map(([x, y, zz]) => { const x1 = x * ca + zz * sa, z1 = -x * sa + zz * ca, y1 = y * cb - z1 * sb, z2 = y * sb + z1 * cb; return toCam(c[0] + x1 * sc, c[1] + y1 * sc, c[2] + z2 * sc); });
    const col = pk3(mix(hsv(clHue() + 0.3 + side * 0.1, 0.8, 1), COL.fog, fog * 0.8));
    for (const [a, b] of P.e) line3(pts[a], pts[b], col);
  }
  // Giant rotating mathematical sculpture in the sky of each journey (rainbow gradient along the curve)
  function drawSculpture() {
    const z = CL_ZONES[CL.zone], art = MATH[z.art], fx = Math.sin(cam.a), fz = Math.cos(cam.a);
    const cx = cam.x + fx * 170, cy = cam.y + 28, cz = cam.z + fz * 170, S = 70 * (1 + Math.sin(time * 0.5) * 0.08);
    const A = time * 0.15, B = time * 0.11, ca = Math.cos(A), sa = Math.sin(A), cb = Math.cos(B), sb = Math.sin(B);
    const T = ([x, y, zz]) => { const x1 = x * ca + zz * sa, z1 = -x * sa + zz * ca, y1 = y * cb - z1 * sb, z2 = y * sb + z1 * cb; return toCam(cx + x1 * S, cy + y1 * S, cz + z2 * S); };
    const hb = clHue();
    if (art.strip) {
      const pts = art.strip.map(T), n = pts.length;
      let col = 0;
      for (let i = 1; i < n; i++) {
        if (i % 8 === 1) col = pk3(mix(hsv(hb + (i / n) * 0.6 + time * 0.05, 0.75, 1), COL.fog, 0.25));
        line3(pts[i - 1], pts[i], col);
      }
    } else for (let i = 0; i < art.edges.length; i++) {
      const [a, b] = art.edges[i];
      line3(T(a), T(b), pk3(mix(hsv(hb + (i / art.edges.length) * 0.5 + time * 0.05, 0.7, 1), COL.fog, 0.25)));
    }
  }
  function drawRadialStreaks(k) {
    const c = pk3(mix(hsv(clHue(), 0.4, 1), [255, 255, 255], 0.5)), n = Math.floor(24 * k);
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + Math.floor(time * 12) * 0.7, r0 = 40 + ((i * 53 + time * 900) % 140), r1 = r0 + 18 * k;
      line2(CX + Math.cos(a) * r0, CY + Math.sin(a) * r0 * 0.75, CX + Math.cos(a) * r1, CY + Math.sin(a) * r1 * 0.75, c);
    }
  }
  function renderClauderella() {
    drawSky();
    drawSculpture();
    const list = [];
    for (const seg of CL.segs) {
      const d = Math.hypot(seg.x - cam.x, seg.y - cam.y, seg.z - cam.z);
      if (d >= fogFar) continue;
      list.push({ d, k: 0, seg });
      if (seg.idx % 9 === 0 && seg.k < 0.05) { list.push({ d: d - 0.2, k: 4, seg, side: -1 }); list.push({ d: d - 0.2, k: 4, seg, side: 1 }); }
    }
    for (const o of CL.objs) {
      if (o.taken) continue;
      const p = clPoint(o.s, o.lat, o.h);
      if (!p) continue;
      const d = Math.hypot(p[0] - cam.x, p[1] - cam.y, p[2] - cam.z);
      if (d < fogFar) list.push({ d: d - 0.3, k: 1, o, p });
    }
    const pp = clPoint(CL.s, CL.lat, CL.h);
    if (pp && mode !== "cintro") list.push({ d: Math.hypot(pp[0] - cam.x, pp[1] - cam.y, pp[2] - cam.z) - 0.6, k: 2, p: pp });
    for (const p of particles) list.push({ d: Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z), k: 3, o: p });
    list.sort((a, b) => b.d - a.d);
    for (const it of list) {
      if (it.k === 0) drawDreamSeg(it.seg, it.d);
      else if (it.k === 4) drawPylon(it.seg, it.side, it.d);
      else if (it.k === 1) {
        const o = it.o, seg = clSeg(o.s) || CL.segs[0], [x, y, z] = it.p;
        if (o.k === "spark") drawParts(MESH.gem, x, y, z, time * 3 + o.s, 1.1, [hex("#ffe84a"), hex("#ff9a1e")], it.d);
        else if (o.k === "doubt") drawParts(MESH.doubt, x, y, z, seg.yaw + o.rot + time, 1, [hex("#2a0a3a"), hex("#ff3ad0")], it.d, 1, seg.roll + clPhi(seg, o.lat));
        else drawParts(MESH.star, x, y, z, time * 2, 1.6, [RAINBOW[Math.floor(time * 8) % 7], RAINBOW[(Math.floor(time * 8) + 3) % 7]], it.d);
      } else if (it.k === 2) {
        const q = toCam(it.p[0], it.p[1], it.p[2]);
        if (q.z > 0.3) {
          proj(q);
          const seg = clSeg(CL.s) || CL.segs[0], cp = CL.camPos;
          const facing = seg.f[0] * (cp[0] - it.p[0]) + seg.f[1] * (cp[1] - it.p[1]) + seg.f[2] * (cp[2] - it.p[2]) > 0;
          if (CL.lucid > 0 || CL.inv > 0) for (let k = 0; k < 6; k++) { const a = time * 6 + k; rect(SX + Math.cos(a) * 16, SY - 14 + Math.sin(a) * 12, 2, 2, pk3(hsv(clHue() + k / 6, 0.8, 1)), VH); }
          blitScaled((facing ? CLAUDERELLA.front : CLAUDERELLA.back)[Math.floor(time * 8) & 3], SX, SY + 2, (1.25 * FOC) / q.z);
        }
      } else drawParticle(it.o);
    }
    if (CL.rush > 0) drawRadialStreaks(1);
    else if (CL.dash > 0 || (CL.rule && CL.rule.id === "hyper")) drawSpeedLines(true);
  }
  // Full-screen post effects (no strobing: each effect is held steady for its whole event)
  function clPostFX() {
    const n = VH * W;
    if (CL.bullet > 0 && mode === "clauderella") {         // bullet time: cool cinematic monochrome
      for (let i = 0; i < n; i++) {
        const c = buf[i], l = (((c & 255) * 3 + ((c >>> 8) & 255) * 6 + ((c >>> 16) & 255)) / 10) | 0;
        buf[i] = (0xff000000 | (Math.min(255, l + 50) << 16) | (Math.min(255, l + 15) << 8) | l) >>> 0;
      }
    }
    const fx = CL.fxT > 0 && mode === "clauderella" ? CL.fx : null;
    if (!fx) return;
    if (fx.mosaic) {
      const m = fx.mosaic;
      for (let by = 0; by < VH; by += m) for (let bx = 0; bx < W; bx += m) {
        const c = buf[by * W + bx];
        for (let y = by; y < Math.min(VH, by + m); y++) buf.fill(c, y * W + bx, y * W + Math.min(W, bx + m));
      }
    }
    if (fx.kaleido) for (let y = 0; y < VH; y++) { const row = y * W; for (let x = 0; x < CX; x++) buf[row + W - 1 - x] = buf[row + x]; }
    if (fx.split) { const sh = fx.split; for (let y = 0; y < VH; y++) { const row = y * W; for (let x = W - 1; x >= sh; x--) buf[row + x] = ((buf[row + x] & 0xffffff00) | (buf[row + x - sh] & 0xff)) >>> 0; } }
    if (fx.swap) for (let i = 0; i < n; i++) { const c = buf[i]; buf[i] = ((c & 0xff00ff00) | ((c & 0xff) << 16) | ((c >>> 16) & 0xff)) >>> 0; }
    if (fx.invert) for (let i = 0; i < n; i++) buf[i] = (buf[i] ^ 0x00ffffff) >>> 0;
    if (fx.scan) for (let y = 1; y < VH; y += 2) darken(0, y, W, 1, VH);
    if (fx.smear) for (let k = 0; k < 40; k++) {
      const x = (Math.random() * W) | 0, y0 = (Math.random() * (VH - 30)) | 0, c = buf[y0 * W + x], len = 8 + ((Math.random() * 26) | 0);
      for (let y = y0; y < Math.min(VH, y0 + len); y++) buf[y * W + x] = c;
    }
  }
  function drawHeart(x, y, c) { rect(x, y, 2, 1, c); rect(x + 3, y, 2, 1, c); rect(x, y + 1, 5, 2, c); rect(x + 1, y + 3, 3, 1, c); rect(x + 2, y + 4, 1, 1, c); }
  function drawClauderellaOverlay() {
    if (mode === "cintro") {
      panel(16, 6, 288, 172, UI.pink);
      blit(CLAUDERELLA.front[Math.floor(time * 4) & 3], 26, 22, 2, VH);
      text("CLAUDERELLA", 194, 13, 2, pk3(hsv(time * 0.2, 0.6, 1)), "center");
      text("A DREAM MODE IMAGINED BY CLAUDE", 194, 30, 1, UI.blue, "center");
      ["WHEN THE KITCHEN SLEEPS, A LITTLE", "CHEESE OF LIGHT DREAMS A ROAD", "THROUGH SIX MATHEMATICAL SKIES.", "CATCH SPARKS TO KEEP DREAMING.", "DODGE THE DARK DOUBTS.",
        "RUN ROUND THE GRAVITY PIPES.", "THE DREAM REWRITES ITS RULES."].forEach((l, k) => text(l, 88, 42 + k * 9, 1, k === 4 ? UI.pink : k === 5 ? UI.blue : UI.cream));
      text("<- -> GLIDE  SPACE JUMP  2X UP DASH", CX, 110, 1, UI.gold, "center");
      text("2X <- OR -> = SPIN (BREAKS THROUGH DOUBTS)", CX, 119, 1, UI.gold, "center");
      rect(40, 129, 240, 12, UI.barLo);
      text(save.clEasy ? "<  DREAMER: 3 LIVES, BAR REFILLS  >" : "<  LUCID: ONE LIFE, FULL SCORE  >", CX, 132, 1, save.clEasy ? UI.green : UI.pink, "center");
      const rec = save.clauderella;
      text(`BEST LUCID ${pad(rec.best, 7)}   BEST DREAMER ${pad(rec.bestEasy || 0, 7)}`, CX, 148, 1, UI.cream, "center");
      if (Math.floor(time * 2) & 1) text("PRESS ENTER TO DREAM", CX, 162, 1, UI.white, "center");
      return;
    }
    text(`CHAPTER ${CL.chapter}`, 6, 4, 1, UI.pink);
    text(CL.rule ? CL.rule.name : "THE FIRST DREAM", 6, 13, 1, pk3(hsv(CL.hue, 0.5, 1)));
    text(`NEXT IN ${Math.max(0, CL.nextChapter - CL.sparks)} SPARKS`, 6, 22, 1, UI.cream);
    text(CL_ZONES[CL.zone].name, W - 6, 4, 1, pk3(hsv(clHue(), 0.5, 1)), "right");
    if (CL.lucid > 0) text(`LUCID ${CL.lucid.toFixed(1)}`, W - 6, 13, 1, UI.gold, "right");
    if (CL.evT > 0 && mode === "clauderella") text(CL.ev, CX, 30, 1, (Math.floor(time * 4) & 1) ? UI.pink : UI.blue, "center");
    if (msg && (msg.t > 0.3 || Math.floor(time * 10) & 1)) text(msg.text, CX, 44, msg.text.length > 22 ? 1 : 2, msg.col, "center");
    if (mode === "cover") {
      panel(56, 30, 208, 122, UI.pink);
      text("THE DREAM FADES...", CX, 38, 2, UI.pink, "center");
      text(`DISTANCE   ${Math.floor(CL.dist)} M`, 76, 58, 1, UI.cream);
      text(`SPARKS     ${CL.sparks}`, 76, 68, 1, UI.gold);
      text(`CHAPTER    ${CL.chapter}`, 76, 78, 1, UI.blue);
      text(`JOURNEY    ${CL_ZONES[CL.zone].name}`, 76, 88, 1, UI.purple);
      text(`SCORE ${pad(CL.score, 7)}`, CX, 102, 2, UI.white, "center");
      const key = CL.easy ? "bestEasy" : "best";
      text(CL.newBest ? `NEW BEST ${CL.easy ? "DREAMER" : "LUCID"} DREAM!` : `BEST ${pad(save.clauderella[key] || 0, 7)}`, CX, 122, 1, CL.newBest ? UI.green : UI.cream, "center");
      if (modeT > 1.2 && (Math.floor(time * 2) & 1)) text("ENTER DREAM AGAIN   ESC MENU", CX, 138, 1, UI.white, "center");
    }
    if (mode === "pause") { darken(0, 0, W, VH); text("PAUSED", CX, 70, 3, UI.cream, "center"); text("P: RESUME    Q: QUIT TO MENU", CX, 100, 1, UI.gold, "center"); }
  }
  function drawCLBar(y) {
    text("DREAM", 6, y, 1, UI.pink);
    rect(40, y, 72, 7, UI.ink); rect(41, y + 1, 70, 5, UI.barLo);
    const m = clamp(CL.meter, 0, 100);
    rect(41, y + 1, Math.round(0.7 * m), 5, m > 50 ? pk3(hsv(CL.hue, 0.6, 1)) : m > 20 ? UI.orange : UI.red);
    for (let k = 0; k < (CL.easy ? 3 : 1); k++) drawHeart(117 + k * 8, y + 1, k < CL.lives ? UI.pink : UI.barLo);
    text(`SPARKS ${CL.sparks}`, 146, y, 1, UI.gold);
    text(`SCORE ${pad(CL.score, 7)}`, W - 6, y, 1, UI.cream, "right");
  }

  // ---------- Main loop ----------
  function step(dt) {
    time += dt;
    if (mode !== "pause") update(dt);
    render();
  }
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    step(dt);
    requestAnimationFrame(frame);
  }
  attract();
  buildMenu();
  requestAnimationFrame(frame);

  // Hook for automated tests / console tinkering.
  window.__mozz = {
    LEVELS, TRACK_DEFS, step, keys, P, R, save, game, confirm, navigate, back, startRoll, jump, menuAction, applySave, startRace, raceTurbo, toTitle,
    barrelRoll, raceJump, musicGlitch, CL, startClauderella, clSpin, clDash, clEvent, CL_ZONES,
    get mode() { return mode; }, get L() { return L; }, get menu() { return menu; }, get TRK() { return TRK; },
    set levelSel(v) { levelSel = v; }, set charSel(v) { charSel = v; }, set trackSel(v) { trackSel = v; },
  };
})();
