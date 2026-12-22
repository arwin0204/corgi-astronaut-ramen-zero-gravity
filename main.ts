// Corgi Astronaut Slurping Ramen in Zero Gravity
// A deterministic, dependency-free vector illustration rendered to a PNG.
// The scene is drawn at 2x supersampling and box-downsampled to 1024x1024,
// then encoded as a PNG with Node's built-in zlib. No network, no clock,
// no unseeded randomness: two runs produce byte-identical output.

import { deflateSync } from "node:zlib";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SIZE = 1024;
const SS = 2; // supersampling factor
const W = SIZE * SS;
const H = SIZE * SS;

type RGBA = [number, number, number, number];
const rgb = (hex: string, a = 255): RGBA => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
  a,
];

// ---------- seeded rng (mulberry32) ----------
let seed = 20261223; // fixed seed: the starfield is the same every run
function rnd(): number {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rr = (lo: number, hi: number) => lo + rnd() * (hi - lo);

// ---------- framebuffer ----------
const buf = new Uint8ClampedArray(W * H * 4);

type Clip =
  | { kind: "circle"; x: number; y: number; r: number }
  | { kind: "rrect"; x: number; y: number; w: number; h: number; r: number }
  | null;
let clip: Clip = null;

function insideClip(x: number, y: number): boolean {
  if (!clip) return true;
  if (clip.kind === "circle") {
    const dx = x - clip.x;
    const dy = y - clip.y;
    return dx * dx + dy * dy <= clip.r * clip.r;
  }
  const { x: cx, y: cy, w, h, r } = clip;
  if (x < cx || y < cy || x > cx + w || y > cy + h) return false;
  const qx = Math.max(cx + r - x, 0, x - (cx + w - r));
  const qy = Math.max(cy + r - y, 0, y - (cy + h - r));
  return qx * qx + qy * qy <= r * r;
}

// coordinates are in final-image space; scaled by SS here
function blend(px: number, py: number, c: RGBA): void {
  if (px < 0 || py < 0 || px >= W || py >= H) return;
  if (!insideClip(px / SS, py / SS)) return;
  const i = (py * W + px) * 4;
  const a = c[3] / 255;
  buf[i] = c[0] * a + buf[i] * (1 - a);
  buf[i + 1] = c[1] * a + buf[i + 1] * (1 - a);
  buf[i + 2] = c[2] * a + buf[i + 2] * (1 - a);
  buf[i + 3] = 255;
}

function fillRect(x: number, y: number, w: number, h: number, c: RGBA): void {
  const x0 = Math.max(0, Math.floor(x * SS));
  const y0 = Math.max(0, Math.floor(y * SS));
  const x1 = Math.min(W, Math.ceil((x + w) * SS));
  const y1 = Math.min(H, Math.ceil((y + h) * SS));
  for (let py = y0; py < y1; py++)
    for (let px = x0; px < x1; px++) blend(px, py, c);
}

function ellipse(
  cx: number, cy: number, rx: number, ry: number, c: RGBA, rot = 0,
): void {
  const rad = Math.max(rx, ry);
  const x0 = Math.max(0, Math.floor((cx - rad) * SS));
  const x1 = Math.min(W, Math.ceil((cx + rad) * SS));
  const y0 = Math.max(0, Math.floor((cy - rad) * SS));
  const y1 = Math.min(H, Math.ceil((cy + rad) * SS));
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const dx = px / SS - cx;
      const dy = py / SS - cy;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      if (u * u + v * v <= 1) blend(px, py, c);
    }
  }
}
const circle = (x: number, y: number, r: number, c: RGBA) =>
  ellipse(x, y, r, r, c);

function ring(cx: number, cy: number, r: number, width: number, c: RGBA): void {
  const rad = r + width;
  const x0 = Math.max(0, Math.floor((cx - rad) * SS));
  const x1 = Math.min(W, Math.ceil((cx + rad) * SS));
  const y0 = Math.max(0, Math.floor((cy - rad) * SS));
  const y1 = Math.min(H, Math.ceil((cy + rad) * SS));
  for (let py = y0; py < y1; py++)
    for (let px = x0; px < x1; px++) {
      const d = Math.hypot(px / SS - cx, py / SS - cy);
      if (Math.abs(d - r) <= width / 2) blend(px, py, c);
    }
}

function arc(
  cx: number, cy: number, r: number, a0: number, a1: number,
  width: number, c: RGBA,
): void {
  const steps = Math.max(8, Math.floor(Math.abs(a1 - a0) * r * 1.5));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    circle(cx + Math.cos(a) * r, cy + Math.sin(a) * r, width / 2, c);
  }
}

function capsule(
  x0: number, y0: number, x1: number, y1: number, width: number, c: RGBA,
): void {
  const steps = Math.max(2, Math.floor(Math.hypot(x1 - x0, y1 - y0) * 1.6));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    circle(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, width / 2, c);
  }
}

function poly(points: [number, number][], c: RGBA): void {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const x0 = Math.max(0, Math.floor(minX * SS));
  const x1 = Math.min(W, Math.ceil(maxX * SS));
  const y0 = Math.max(0, Math.floor(minY * SS));
  const y1 = Math.min(H, Math.ceil(maxY * SS));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const x = px / SS;
      const y = py / SS;
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if (
          yi > y !== yj > y &&
          x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
        )
          inside = !inside;
      }
      if (inside) blend(px, py, c);
    }
  }
}

function rrect(
  x: number, y: number, w: number, h: number, r: number, c: RGBA,
): void {
  fillRect(x + r, y, w - 2 * r, h, c);
  fillRect(x, y + r, w, h - 2 * r, c);
  circle(x + r, y + r, r, c);
  circle(x + w - r, y + r, r, c);
  circle(x + r, y + h - r, r, c);
  circle(x + w - r, y + h - r, r, c);
}

function bezier(
  p: [number, number][], width: number, c: RGBA,
): void {
  // cubic bezier through 4 control points, stroked with round caps
  const steps = 90;
  let prev: [number, number] | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x =
      u * u * u * p[0][0] + 3 * u * u * t * p[1][0] +
      3 * u * t * t * p[2][0] + t * t * t * p[3][0];
    const y =
      u * u * u * p[0][1] + 3 * u * u * t * p[1][1] +
      3 * u * t * t * p[2][1] + t * t * t * p[3][1];
    if (prev) capsule(prev[0], prev[1], x, y, width, c);
    prev = [x, y];
  }
}

function vGradient(top: RGBA, bottom: RGBA): void {
  for (let py = 0; py < H; py++) {
    const t = py / H;
    const c: RGBA = [
      top[0] + (bottom[0] - top[0]) * t,
      top[1] + (bottom[1] - top[1]) * t,
      top[2] + (bottom[2] - top[2]) * t,
      255,
    ];
    for (let px = 0; px < W; px++) blend(px, py, c);
  }
}

function glow(cx: number, cy: number, r: number, c: RGBA, peak: number): void {
  const x0 = Math.max(0, Math.floor((cx - r) * SS));
  const x1 = Math.min(W, Math.ceil((cx + r) * SS));
  const y0 = Math.max(0, Math.floor((cy - r) * SS));
  const y1 = Math.min(H, Math.ceil((cy + r) * SS));
  for (let py = y0; py < y1; py++)
    for (let px = x0; px < x1; px++) {
      const d = Math.hypot(px / SS - cx, py / SS - cy) / r;
      if (d < 1) blend(px, py, [c[0], c[1], c[2], peak * (1 - d) * (1 - d)]);
    }
}

function sparkle(x: number, y: number, s: number, c: RGBA): void {
  poly(
    [[x, y - s], [x + s * 0.22, y - s * 0.22], [x + s, y],
     [x + s * 0.22, y + s * 0.22], [x, y + s], [x - s * 0.22, y + s * 0.22],
     [x - s, y], [x - s * 0.22, y - s * 0.22]],
    c,
  );
}

// ---------- tiny 5x7 bitmap font ----------
const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};
function text(str: string, cx: number, cy: number, px: number, c: RGBA): void {
  const w = str.length * 6 * px - px;
  let x = cx - w / 2;
  for (const ch of str) {
    const glyph = FONT[ch] ?? FONT[" "];
    for (let row = 0; row < 7; row++)
      for (let col = 0; col < 5; col++)
        if (glyph[row][col] === "1")
          fillRect(x + col * px, cy - 3.5 * px + row * px, px * 0.92, px * 0.92, c);
    x += 6 * px;
  }
}

// ---------- palette ----------
const INK = rgb("#26304a");
const CREAM = rgb("#fff6e8");
const SUIT = rgb("#f4f1ea");
const SUIT_SHADE = rgb("#d8dbe4");
const ORANGE = rgb("#e8842c");
const ORANGE_D = rgb("#c9661a");
const CORGI = rgb("#eda04b");
const CORGI_D = rgb("#d17f2e");
const PINK = rgb("#f6a8a0");
const RED = rgb("#d64541");
const NOODLE = rgb("#f7cf6b");
const NOODLE_D = rgb("#e0a83e");
const BROTH = rgb("#b96a2e");
const TEAL = rgb("#2e7f86");

// =====================================================================
// SCENE
// =====================================================================

// --- cabin wall ---
vGradient(rgb("#33536e"), rgb("#182a42"));
glow(500, 430, 720, rgb("#7fb6c9"), 46);
// wall panels
for (const x of [70, 950]) capsule(x, 60, x, 960, 5, rgb("#223c55", 170));
capsule(40, 905, 985, 905, 5, rgb("#223c55", 170));
for (let i = 0; i < 9; i++) {
  circle(70, 110 + i * 100, 6, rgb("#8fa9bd"));
  circle(950, 110 + i * 100, 6, rgb("#8fa9bd"));
}
// hazard stripe along the floor line
for (let i = 0; i < 14; i++) {
  poly(
    [[30 + i * 72, 940], [66 + i * 72, 940], [48 + i * 72, 972], [12 + i * 72, 972]],
    i % 2 ? rgb("#e8b13c", 190) : rgb("#22304a", 190),
  );
}

// --- big round window with Earth ---
const WIN = { x: 585, y: 455, r: 330 };
circle(WIN.x, WIN.y, WIN.r + 44, rgb("#5d7488"));
circle(WIN.x, WIN.y, WIN.r + 34, rgb("#a9bfce"));
circle(WIN.x, WIN.y, WIN.r + 16, rgb("#71879b"));

clip = { kind: "circle", x: WIN.x, y: WIN.y, r: WIN.r };
// space
for (let py = 0; py < H; py++) {
  const t = py / H;
  const c: RGBA = [10 + 26 * t, 18 + 30 * t, 44 + 52 * t, 255];
  for (let px = 0; px < W; px++) blend(px, py, c);
}
glow(800, 240, 420, rgb("#5a4a9e"), 70);
glow(360, 300, 340, rgb("#1d6f8e"), 60);
// stars
for (let i = 0; i < 240; i++) {
  const x = rr(WIN.x - WIN.r, WIN.x + WIN.r);
  const y = rr(WIN.y - WIN.r, WIN.y + WIN.r);
  const s = rr(1, 3.4);
  circle(x, y, s, rgb("#ffffff", Math.floor(rr(90, 255))));
}
for (let i = 0; i < 16; i++)
  sparkle(rr(320, 870), rr(150, 560), rr(6, 13), rgb("#ffe9b0", 220));
// little moon
circle(812, 222, 34, rgb("#e8e4d4"));
circle(800, 212, 8, rgb("#cfc9b4"));
circle(824, 234, 6, rgb("#cfc9b4"));
circle(826, 208, 5, rgb("#d8d2be"));
// Earth: a huge blue limb rising across the bottom of the window
const EARTH = { x: 620, y: 902, r: 478 };
circle(EARTH.x, EARTH.y, EARTH.r + 14, rgb("#7fd4ff", 90));
circle(EARTH.x, EARTH.y, EARTH.r, rgb("#2f7fd0"));
ellipse(EARTH.x - 150, EARTH.y - 330, 330, 190, rgb("#4aa3e8", 120));
// continents (soft blobby clusters)
const land: [number, number, number, number][] = [
  [385, 540, 104, 46], [470, 585, 82, 38], [815, 515, 92, 42],
  [865, 585, 66, 34], [555, 640, 100, 38], [340, 625, 62, 30],
  [725, 655, 76, 32],
];
for (const [x, y, rx, ry] of land) {
  ellipse(x, y, rx, ry, rgb("#58b368"));
  ellipse(x - rx * 0.3, y - ry * 0.35, rx * 0.55, ry * 0.55, rgb("#7cc47f"));
}
// clouds: swirly white streaks
for (let i = 0; i < 26; i++) {
  const x = rr(300, 880);
  const y = rr(485, 700);
  ellipse(x, y, rr(38, 95), rr(9, 18), rgb("#ffffff", Math.floor(rr(120, 215))), rr(-0.25, 0.25));
}
arc(EARTH.x, EARTH.y, EARTH.r - 6, Math.PI * 1.08, Math.PI * 1.92, 7, rgb("#bfeaff", 200));
// night-side shading on the right limb
ellipse(950, 650, 170, 290, rgb("#0a1c3d", 95));
// tiny satellite drifting past
capsule(300, 250, 348, 228, 7, rgb("#cfd8e2"));
rrect(268, 228, 34, 22, 4, rgb("#3f6fb8"));
rrect(348, 206, 34, 22, 4, rgb("#3f6fb8"));
circle(324, 239, 11, rgb("#e8b13c"));
clip = null;
// window frame details: bolts + glass glints
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2;
  circle(WIN.x + Math.cos(a) * (WIN.r + 25), WIN.y + Math.sin(a) * (WIN.r + 25), 8, rgb("#43586c"));
  circle(WIN.x + Math.cos(a) * (WIN.r + 25) - 2, WIN.y + Math.sin(a) * (WIN.r + 25) - 2, 3, rgb("#c7d6e2"));
}
arc(WIN.x, WIN.y, WIN.r - 26, Math.PI * 1.14, Math.PI * 1.4, 12, rgb("#ffffff", 34));
arc(WIN.x, WIN.y, WIN.r - 60, Math.PI * 1.2, Math.PI * 1.34, 7, rgb("#ffffff", 26));

// --- wall props: menu sign + sticky note + floating plant pod ---
rrect(56, 84, 196, 118, 14, rgb("#f7ecd2"));
capsule(56, 84, 252, 84, 6, ORANGE);
text("MENU", 154, 122, 5.2, INK);
text("RAMEN", 154, 160, 5.2, RED);
circle(76, 100, 6, RED);
circle(232, 100, 6, TEAL);
// sticky note that has escaped in zero gravity
poly([[104, 262], [214, 244], [226, 322], [116, 340]], rgb("#ffe27a"));
text("SLURP!", 165, 293, 3.0, rgb("#8a6d1a"));

// =====================================================================
// THE CORGI ASTRONAUT (floating, tilted, delighted)
// =====================================================================

// motion arcs behind the kicking feet
arc(330, 800, 74, Math.PI * 0.75, Math.PI * 1.25, 7, rgb("#ffffff", 110));
arc(330, 800, 98, Math.PI * 0.8, Math.PI * 1.2, 6, rgb("#ffffff", 70));
arc(640, 795, 70, Math.PI * -0.25, Math.PI * 0.3, 7, rgb("#ffffff", 110));

// tether hose from backpack curling away
bezier([[612, 702], [760, 790], [728, 892], [862, 880]], 13, rgb("#8fa9bd"));
bezier([[612, 702], [760, 790], [728, 892], [862, 880]], 6, rgb("#c7d6e2"));

// corgi butt patch peeking out of the suit's back (heart-shaped, of course)
ellipse(282, 662, 62, 74, CORGI, 0.5);
ellipse(258, 640, 34, 42, CREAM, 0.5);
ellipse(300, 700, 30, 36, CREAM, 0.4);

// legs first (behind belly): short suit legs + chunky boots
capsule(392, 712, 332, 792, 74, SUIT_SHADE);
capsule(392, 712, 332, 792, 58, SUIT);
ellipse(318, 806, 56, 34, ORANGE, -0.35);
ellipse(300, 820, 48, 20, ORANGE_D, -0.35);
capsule(520, 724, 606, 786, 74, SUIT_SHADE);
capsule(520, 724, 606, 786, 58, SUIT);
ellipse(632, 788, 56, 34, ORANGE, 0.3);
ellipse(650, 802, 48, 20, ORANGE_D, 0.3);
// suit leg stripes
capsule(352, 762, 382, 736, 16, TEAL);
capsule(572, 752, 544, 726, 16, TEAL);

// body: round little spacesuit, tilted as it drifts
ellipse(452, 638, 196, 158, SUIT_SHADE, -0.28);
ellipse(446, 628, 190, 152, SUIT, -0.28);
ellipse(408, 578, 128, 92, rgb("#ffffff", 160), -0.28);
// belly panel + belt
ellipse(452, 676, 108, 82, rgb("#e9ecf2"), -0.28);
capsule(330, 716, 540, 652, 24, ORANGE);
circle(440, 684, 21, rgb("#f7c948"));
circle(440, 684, 12, ORANGE_D);
// chest control box with chunky buttons
rrect(462, 600, 104, 84, 16, rgb("#33415e"));
circle(486, 626, 11, RED);
circle(518, 626, 11, rgb("#58b368"));
circle(486, 656, 11, rgb("#f7c948"));
rrect(508, 646, 44, 20, 6, rgb("#7fd4ff"));
// mission patch: tiny Earth + noodle swirl
circle(340, 602, 29, rgb("#2f7fd0"));
ellipse(329, 593, 15, 9, rgb("#58b368"));
ellipse(350, 613, 11, 7, rgb("#58b368"));
ring(340, 602, 29, 6, rgb("#f7c948"));
text("ZERO-G", 342, 652, 3.0, INK);

arc(446, 640, 150, Math.PI * 0.15, Math.PI * 0.75, 7, rgb("#c3cad8", 150));
arc(446, 628, 172, Math.PI * 0.2, Math.PI * 0.62, 6, rgb("#c3cad8", 110));

// left arm waving hello
capsule(300, 566, 228, 478, 66, SUIT_SHADE);
capsule(300, 566, 228, 478, 52, SUIT);
circle(218, 462, 40, ORANGE);
circle(190, 430, 17, ORANGE);
circle(222, 420, 17, ORANGE);
circle(250, 434, 16, ORANGE);
ellipse(218, 470, 20, 15, PINK);

// right arm reaching out with the chopsticks
capsule(566, 584, 648, 512, 66, SUIT_SHADE);
capsule(566, 584, 648, 512, 52, SUIT);
capsule(596, 548, 622, 578, 15, TEAL);

// ---------- head inside the helmet bubble ----------
// ears (one flopped by weightlessness)
poly([[318, 330], [282, 176], [392, 252]], CORGI_D);
poly([[322, 312], [300, 212], [372, 262]], PINK);
poly([[512, 300], [592, 196], [556, 348]], CORGI_D);
poly([[520, 300], [566, 232], [544, 328]], PINK);
// head
ellipse(430, 392, 168, 146, CORGI);
ellipse(430, 360, 150, 112, rgb("#f4b264"));
// white blaze down the face
ellipse(452, 420, 74, 104, CREAM);
ellipse(430, 318, 44, 58, CREAM);
// cheeks
ellipse(330, 452, 62, 52, rgb("#f7c078"));
ellipse(540, 440, 56, 48, rgb("#f7c078"));
circle(322, 470, 24, rgb("#f49a8a", 165)); // blush
circle(548, 458, 22, rgb("#f49a8a", 165));
// freckle dots on the muzzle
for (const [x, y] of [[414, 452], [432, 460], [498, 448], [484, 458]])
  circle(x, y, 4, CORGI_D);
// eyes: big, shiny, locked onto the incoming noodle
ellipse(378, 392, 27, 34, rgb("#2b2118"));
ellipse(502, 384, 27, 34, rgb("#2b2118"));
circle(390, 406, 9, rgb("#ffffff")); // glints drift toward the ramen
circle(514, 398, 9, rgb("#ffffff"));
circle(368, 376, 5, rgb("#ffffff", 220));
circle(492, 368, 5, rgb("#ffffff", 220));
// raised happy brows
arc(378, 352, 34, Math.PI * 1.15, Math.PI * 1.8, 9, CORGI_D);
arc(502, 344, 34, Math.PI * 1.2, Math.PI * 1.85, 9, CORGI_D);
// nose + open slurping mouth with tongue
ellipse(458, 448, 30, 21, rgb("#33302e"));
ellipse(448, 441, 11, 7, rgb("#ffffff", 190));
ellipse(470, 498, 40, 34, rgb("#7a2e2e"));
ellipse(472, 514, 27, 17, rgb("#ef7d8c")); // tongue
arc(470, 498, 40, Math.PI * 0.05, Math.PI * 0.95, 8, rgb("#8a4b2a"));
// a stray noodle already stuck to the cheek
bezier([[536, 472], [566, 500], [540, 532], [570, 556]], 9, NOODLE_D);
bezier([[536, 472], [566, 500], [540, 532], [570, 556]], 5, NOODLE);

// helmet glass bubble + collar ring
ring(436, 388, 212, 13, rgb("#bfe6f2", 200));
arc(436, 388, 196, Math.PI * 1.12, Math.PI * 1.38, 10, rgb("#ffffff", 65));
arc(436, 388, 178, Math.PI * 1.16, Math.PI * 1.34, 7, rgb("#ffffff", 55));
sparkle(300, 252, 17, rgb("#ffffff", 230));
bezier([[306, 532], [380, 592], [512, 592], [586, 532]], 27, rgb("#8fa9bd"));
bezier([[306, 532], [380, 592], [512, 592], [586, 532]], 16, rgb("#e8eef4"));
bezier([[322, 540], [390, 592], [502, 592], [570, 540]], 8, ORANGE);

// =====================================================================
// THE RAMEN — cup, chopsticks, and the great noodle lift
// =====================================================================

// chopsticks from glove up to the lifted noodles
capsule(648, 516, 728, 348, 13, rgb("#6e4525"));
capsule(666, 528, 754, 360, 13, rgb("#7d5029"));
capsule(648, 516, 728, 348, 5, rgb("#c98d54"));
// lifted noodle bundle hanging from the chopstick tips
for (let i = 0; i < 7; i++) {
  const x = 706 + i * 9;
  const sway = (i - 3) * 7;
  bezier(
    [[x, 378], [x + sway, 440], [x - sway, 500], [x + sway * 0.6, 556]],
    8, NOODLE_D,
  );
  bezier(
    [[x, 378], [x + sway, 440], [x - sway, 500], [x + sway * 0.6, 556]],
    4.5, NOODLE,
  );
}
ellipse(733, 380, 44, 20, NOODLE);
ellipse(733, 374, 36, 14, rgb("#ffe39a"));

// the heroic strand travelling from the bundle to the corgi's mouth
bezier([[712, 430], [640, 520], [560, 540], [504, 500]], 10, NOODLE_D);
bezier([[712, 430], [640, 520], [560, 540], [504, 500]], 6, NOODLE);
bezier([[724, 462], [652, 548], [570, 556], [500, 514]], 8, NOODLE_D);
bezier([[724, 462], [652, 548], [570, 556], [500, 514]], 4.5, rgb("#ffe39a"));
// noodle loop escaping upward, because zero gravity
bezier([[748, 372], [806, 300], [884, 330], [862, 404]], 9, NOODLE_D);
bezier([[748, 372], [806, 300], [884, 330], [862, 404]], 5, NOODLE);
circle(862, 404, 9, NOODLE);

// floating cup (tilted, broth beading at the rim)
const CUP = { x: 758, y: 622 };
poly(
  [[CUP.x - 108, CUP.y - 58], [CUP.x + 108, CUP.y - 58],
   [CUP.x + 78, CUP.y + 118], [CUP.x - 78, CUP.y + 118]],
  rgb("#fdf3e3"),
);
poly(
  [[CUP.x - 108, CUP.y - 58], [CUP.x + 108, CUP.y - 58],
   [CUP.x + 98, CUP.y + 6], [CUP.x - 98, CUP.y + 6]],
  RED,
);
poly(
  [[CUP.x - 92, CUP.y + 44], [CUP.x + 92, CUP.y + 44],
   [CUP.x + 84, CUP.y + 84], [CUP.x - 84, CUP.y + 84]],
  rgb("#f2b04e"),
);
text("RAMEN", CUP.x, CUP.y + 64, 5.0, rgb("#7a2e1a"));
// little corgi face printed on the cup
circle(CUP.x, CUP.y - 24, 24, CORGI);
poly([[CUP.x - 20, CUP.y - 38], [CUP.x - 26, CUP.y - 62], [CUP.x - 4, CUP.y - 46]], CORGI_D);
poly([[CUP.x + 20, CUP.y - 38], [CUP.x + 26, CUP.y - 62], [CUP.x + 4, CUP.y - 46]], CORGI_D);
ellipse(CUP.x, CUP.y - 14, 13, 10, CREAM);
circle(CUP.x - 9, CUP.y - 28, 3.4, INK);
circle(CUP.x + 9, CUP.y - 28, 3.4, INK);
circle(CUP.x, CUP.y - 18, 4, INK);
// broth surface + toppings
ellipse(CUP.x, CUP.y - 58, 108, 30, rgb("#e8e2d4"));
ellipse(CUP.x, CUP.y - 60, 100, 26, BROTH);
ellipse(CUP.x - 18, CUP.y - 64, 58, 17, NOODLE);
for (let i = 0; i < 5; i++)
  arc(CUP.x - 52 + i * 24, CUP.y - 64, 13, Math.PI, Math.PI * 2, 6, NOODLE_D);
// halved egg
ellipse(CUP.x + 58, CUP.y - 70, 27, 19, rgb("#ffffff"));
ellipse(CUP.x + 58, CUP.y - 70, 14, 11, rgb("#f7a83c"));
// narutomaki swirl
circle(CUP.x - 72, CUP.y - 72, 17, rgb("#ffffff"));
arc(CUP.x - 72, CUP.y - 72, 10, 0, Math.PI * 1.6, 6, rgb("#ef7d9c"));
arc(CUP.x - 72, CUP.y - 72, 4.5, Math.PI * 1.6, Math.PI * 3.2, 5, rgb("#ef7d9c"));
// spring onion rings
for (const [x, y] of [[716, 554], [778, 546], [742, 568], [812, 562]])
  ring(x, y, 7, 4.5, rgb("#58b368"));
// glove gripping them
circle(650, 522, 41, ORANGE);
circle(626, 498, 16, ORANGE);
circle(658, 490, 16, ORANGE);
ellipse(646, 532, 19, 14, PINK);

// steam curls drifting sideways
bezier([[700, 528], [668, 478], [706, 444], [682, 400]], 9, rgb("#ffffff", 120));
bezier([[806, 524], [836, 476], [800, 440], [826, 398]], 9, rgb("#ffffff", 100));

// zero-gravity broth droplets + escaped toppings orbiting the cup
const drops: [number, number, number][] = [
  [612, 420, 13], [880, 500, 16], [908, 612, 11], [636, 640, 10],
  [852, 716, 14], [596, 330, 9], [920, 420, 9], [668, 262, 11],
];
for (const [x, y, r] of drops) {
  circle(x, y, r, rgb("#d98a3c", 225));
  circle(x - r * 0.35, y - r * 0.35, r * 0.34, rgb("#ffe9b0", 235));
}
// a meatball and an egg making their escape
circle(896, 306, 24, rgb("#9c5a34"));
circle(888, 297, 7, rgb("#c98d54"));
ellipse(158, 560, 26, 20, rgb("#ffffff"), 0.6);
ellipse(158, 560, 13, 10, rgb("#f7a83c"), 0.6);
// sauce packet tumbling by
poly([[120, 700], [188, 678], [204, 742], [136, 764]], RED);
poly([[120, 700], [188, 678], [194, 706], [128, 728]], rgb("#f2b04e"));
sparkle(896, 806, 15, rgb("#ffe9b0", 220));
sparkle(140, 420, 12, rgb("#ffffff", 200));
sparkle(930, 168, 13, rgb("#ffffff", 190));

// soft vignette to settle the corners
for (let py = 0; py < H; py += 2) {
  for (let px = 0; px < W; px += 2) {
    const dx = px / SS - 512;
    const dy = py / SS - 512;
    const d = Math.hypot(dx, dy) / 760;
    if (d > 0.72) {
      const a = Math.min(90, (d - 0.72) * 190);
      fillRect(px / SS, py / SS, 2, 2, [8, 12, 26, a]);
    }
  }
}

// =====================================================================
// PNG ENCODE (downsample 2x2, filter-none rows, zlib level 9)
// =====================================================================
function downsample(): Uint8ClampedArray {
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const o = (y * SIZE + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        let sum = 0;
        for (let dy = 0; dy < SS; dy++)
          for (let dx = 0; dx < SS; dx++)
            sum += buf[((y * SS + dy) * W + x * SS + dx) * 4 + ch];
        out[o + ch] = sum / (SS * SS);
      }
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++)
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(rgba: Uint8ClampedArray): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
  for (let y = 0; y < SIZE; y++) {
    raw[y * (SIZE * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, y * SIZE * 4, SIZE * 4).copy(
      raw, y * (SIZE * 4 + 1) + 1,
    );
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- write /output/entry.png ----------
// The grader's /output parent is not writable by the run user, so never
// remove the directory itself: create it, then clear only its contents.
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
for (const name of readdirSync(outDir)) {
  rmSync(join(outDir, name), { recursive: true, force: true });
}
const png = encodePng(downsample());
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} (${png.length} bytes, ${SIZE}x${SIZE})`);
