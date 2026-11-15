// The picture the caller sees: Blaze the Mustang as a 2.5D "memoji" (the same blue-mane horse as the web page).
// One RGBA frame per call to drawFace. It is drawn live with @napi-rs/canvas (Skia, no browser needed).
//
// Why it reads as 3D without a 3D engine: every layer sits at a different depth, so when the head turns the
// mane (far) slides one way and the face, eyes and muzzle (near) slide the other; surfaces are shaded with
// gradients lit from the upper left; the eyes are glossy; the head sways, nods, breathes and blinks.
import { createCanvas, Path2D } from '@napi-rs/canvas';

export const WIDTH = 640;
export const HEIGHT = 360;
export const FPS = 15;

const canvas = createCanvas(WIDTH, HEIGHT);
const ctx = canvas.getContext('2d');

// ---- Art (same vector shapes as the web mascot, in a 160 x 140 box) --------------------------------------
const INK = '#0a2240';
const BACKDROP = '#d4e6f7';
const SKIN_LIGHT = '#f4f8fe';
const MANE = new Path2D('M60 34C46 46 38 70 40 94L27 106L42 110L33 127L52 121L50 137L68 124L68 40Z');
const MANE_STRANDS = new Path2D('M44 84q-3 12 0 22M50 76q-3 16 0 30');
const EAR_L = new Path2D('M58 38L45 3L79 28Z');
const EAR_L_IN = new Path2D('M57 31L50 14L68 27Z');
const EAR_R = new Path2D('M102 38L115 3L81 28Z');
const EAR_R_IN = new Path2D('M103 31L110 14L92 27Z');
const HEAD = new Path2D('M80 24C62 24 52 38 52 56C52 76 58 88 60 104C62 120 68 130 80 130C92 130 98 120 100 104C102 88 108 76 108 56C108 38 98 24 80 24Z');
const DOME = new Path2D('M55 42C53 22 65 8 80 8C95 8 107 22 105 42Q80 47 55 42Z');   // the Odyssey helmet, sits on the head
const DOME_SHINE = new Path2D('M61 29C63 17 71 10 80 9');
const BROWS = new Path2D('M57 50q9-6 18-1M85 49q9-5 18 1');

// Screen placement: art y=0 sits 72px down so the plume has room above the head; the mane and chin fill the rest.
const SCALE = 2.1, ART_TOP = 56, PIVOT_Y = 122, CX = WIDTH / 2, PIVOT_SCREEN_Y = ART_TOP + PIVOT_Y * SCALE;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

function linear(x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}
function radial(x0, y0, r0, x1, y1, r1, stops) {
  const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}
function outline(path, width = 1.5, color = INK) {
  ctx.lineWidth = width; ctx.strokeStyle = color; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(path);
}
function ellipsePath(x, y, rx, ry, rot = 0) {
  const p = new Path2D();
  p.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, Math.PI * 2);
  return p;
}

// ---- Animation state (drawFace is called once per frame, in order) ---------------------------------------
let mouth = 0;   // 0 closed .. 1 wide open, smoothed
let energy = 0;  // 0 idle .. 1 talking, smoothed (drives bigger head motion and raised brows)

function drawMane(side, yaw, pitch) {
  // Far layer: slides against the head's turn.
  ctx.save();
  ctx.translate(-yaw * 6 + (side < 0 ? 0 : 0), -pitch * 2);
  if (side > 0) { ctx.translate(160, 0); ctx.scale(-1, 1); }
  ctx.fillStyle = linear(27, 40, 68, 130, [[0, '#4a85ff'], [0.45, '#1d5bd6'], [1, '#123f9e']]);
  ctx.fill(MANE);
  outline(MANE, 1.5);
  ctx.strokeStyle = '#123f9e'; ctx.lineWidth = 2; ctx.stroke(MANE_STRANDS);
  ctx.strokeStyle = 'rgba(160,195,255,0.55)'; ctx.lineWidth = 0.8; ctx.stroke(MANE_STRANDS);
  if (side > 0) { ctx.fillStyle = 'rgba(8,24,70,0.30)'; ctx.fill(MANE); }   // the right side is away from the light
  ctx.restore();
}

function drawEar(side, yaw, twitch) {
  ctx.save();
  const baseX = side < 0 ? 58 : 102, baseY = 36;
  ctx.translate(yaw * 1.5, 0);
  ctx.translate(baseX, baseY); ctx.rotate(twitch * (side < 0 ? -1 : 1)); ctx.translate(-baseX, -baseY);
  ctx.fillStyle = linear(45, 3, 100, 38, [[0, '#ffffff'], [1, '#d6e3f7']]);
  ctx.fill(side < 0 ? EAR_L : EAR_R); outline(side < 0 ? EAR_L : EAR_R, 1.5);
  ctx.fillStyle = '#a9c4ff'; ctx.fill(side < 0 ? EAR_L_IN : EAR_R_IN);
  ctx.restore();
}

function drawEye(ex, ey, scaleX, lookX, lookY, blink) {
  ctx.save();
  ctx.translate(ex, ey); ctx.scale(scaleX, 1); ctx.translate(-ex, -ey);
  // soft socket shadow gives the eye depth
  ctx.fillStyle = 'rgba(60,90,150,0.14)'; ctx.fill(ellipsePath(ex, ey + 1.2, 10.8, 12.6));
  const eyeball = ellipsePath(ex, ey, 8.5, 10.5);
  ctx.fillStyle = radial(ex - 2, ey - 4, 1, ex, ey, 12, [[0, '#ffffff'], [0.7, '#f2f6fc'], [1, '#cfdcf0']]);
  ctx.fill(eyeball);
  ctx.save(); ctx.clip(eyeball);
  const ix = ex + lookX, iy = ey + 1 + lookY;
  ctx.fillStyle = radial(ix - 1, iy - 2, 0.5, ix, iy, 6, [[0, '#6aa0ff'], [0.6, '#1d5bd6'], [1, '#123f9e']]);
  ctx.beginPath(); ctx.arc(ix, iy, 5.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(ix, iy, 3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(ix - 1.9, iy - 2.3, 1.4, 0, Math.PI * 2); ctx.fill();            // big glint
  ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.arc(ix + 1.8, iy + 1.9, 0.7, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
  if (blink > 0.02) {                                                                       // lids close from top and bottom
    const lidY = ey - 10.8 + 13.8 * blink, lowY = ey + 10.8 - 7.8 * blink;                  // they meet at ey + 3
    ctx.fillStyle = linear(0, ey - 11, 0, ey + 11, [[0, '#e6eef9'], [1, SKIN_LIGHT]]);
    ctx.fillRect(ex - 10, ey - 12, 20, lidY - (ey - 12));
    ctx.fillRect(ex - 10, lowY, 20, ey + 12 - lowY);
    ctx.strokeStyle = INK; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ex - 8.2, lidY); ctx.quadraticCurveTo(ex, lidY + 3.4 * blink, ex + 8.2, lidY); ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1 - blink * 0.9;                                                        // the eye outline fades as it closes
  outline(eyeball, 1.5);
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawFeatures(yaw, pitch, t, blink) {
  const fx = yaw * 7, fy = pitch * 5;                       // near layer: slides with the turn
  const lookX = clamp(1.7 * Math.sin(t * 0.55) + 0.9 * Math.sin(t * 1.4) + yaw * 1.5, -2.4, 2.4);
  const lookY = clamp(0.9 * Math.sin(t * 0.43 + 2), -1.2, 1.2);

  // cheeks (soft blush) and forehead shade under the forelock
  ctx.fillStyle = radial(60 + fx, 94 + fy, 1, 60 + fx, 94 + fy, 11, [[0, 'rgba(255,140,150,0.30)'], [1, 'rgba(255,140,150,0)']]);
  ctx.fillRect(40, 78, 40, 34);
  ctx.fillStyle = radial(100 + fx, 94 + fy, 1, 100 + fx, 94 + fy, 11, [[0, 'rgba(255,140,150,0.30)'], [1, 'rgba(255,140,150,0)']]);
  ctx.fillRect(80, 78, 40, 34);
  ctx.fillStyle = radial(82 + fx, 52 + fy, 2, 82 + fx, 52 + fy, 22, [[0, 'rgba(10,34,64,0.16)'], [1, 'rgba(10,34,64,0)']]);
  ctx.fillRect(55, 30, 55, 50);

  // eyes: the far eye is narrower when the head turns
  drawEye(66 + fx, 63 + fy, 1 + 0.16 * yaw, lookX, lookY, blink);
  drawEye(94 + fx, 63 + fy, 1 - 0.16 * yaw, lookX, lookY, blink);

  // brows lift a little while talking
  const lift = -(energy * 1.4 + mouth * 1.2);
  ctx.save(); ctx.translate(fx, fy + lift);
  ctx.strokeStyle = INK; ctx.lineWidth = 2.3; ctx.lineCap = 'round'; ctx.stroke(BROWS);
  ctx.restore();

}

// The muzzle and mouth are drawn on top of the head outline (not clipped), so the jaw can drop open.
function drawMuzzle(yaw, pitch) {
  const mx = yaw * 10, my = pitch * 7;                      // nearest layer: slides furthest with the turn
  // muzzle: a rounded bump, lit from the upper left; the jaw drops as the mouth opens
  const ry = 17 + mouth * 2.2;
  const muzzle = ellipsePath(80 + mx, 113 + my + mouth * 1.2, 17.5, ry);
  ctx.fillStyle = radial(73 + mx, 104 + my, 1.5, 80 + mx, 114 + my, 23, [[0, '#ffffff'], [0.55, '#e8eff9'], [1, '#bfd0ec']]);
  ctx.fill(muzzle);
  outline(muzzle, 1.2, 'rgba(10,34,64,0.55)');
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill(ellipsePath(72.5 + mx, 103.5 + my, 5.5, 2.6, -0.5));  // shine
  ctx.fillStyle = INK;
  ctx.fill(ellipsePath(73.5 + mx, 108 + my, 2.5, 3.6, 0.21));
  ctx.fill(ellipsePath(86.5 + mx, 108 + my, 2.5, 3.6, -0.21));

  // mouth: the closed smile crescent from the web art, opening into a talking mouth
  const open = clamp(mouth, 0, 1);
  const mouthPath = new Path2D(`M${68 + mx} ${122 + my}Q${80 + mx} ${138 + open * 14 + my} ${92 + mx} ${122 + my}Q${80 + mx} ${127 - open * 4 + my} ${68 + mx} ${122 + my}Z`);
  ctx.fillStyle = '#8c1230'; ctx.fill(mouthPath);
  if (open > 0.22) {
    ctx.save(); ctx.clip(mouthPath);
    ctx.fillStyle = '#f2f6fc';                                                              // top teeth
    ctx.fillRect(72 + mx, 121 + my, 16, Math.min(5, open * 7.5));
    ctx.fillStyle = '#e8606f';                                                              // tongue
    ctx.fill(ellipsePath(80 + mx, 134 + open * 10 + my, 8, 4 + open * 3));
    ctx.restore();
  }
  outline(mouthPath, 1.3);
}

// Crimson horsehair plume fanning over the helmet. Strands sway with the head and ripple a little in the "wind".
const PLUME_STRANDS = 48;
function drawPlume(roll, t, energy) {
  const sway = -roll * 70 + 2.6 * Math.sin(t * 2.1) + energy * 2.2 * Math.sin(t * 5.3);
  const tips = [], strands = [];
  for (let i = 0; i < PLUME_STRANDS; i++) {
    const u = i / (PLUME_STRANDS - 1), s = (u - 0.5) * 2;                        // -1 .. 1 across the helmet
    const a = s * 0.95;
    const bx = 80 + s * 20, by = 10 + 18 * s * s;                               // where the strand starts on the dome
    const len = 24 + 12 * Math.pow(1 - Math.abs(s), 0.7) + ((i * 37) % 11) / 11 * 4;
    const wave = 0.9 * Math.sin(t * 3 + i * 0.7) * (len / 40);
    const tx = bx + len * Math.sin(a) + sway * (len / 40) ** 2 + wave;
    const ty = by - len * Math.cos(a) * 0.9 + 14 * Math.sin(a) ** 2;
    tips.push([tx, ty]);
    strands.push([bx, by, tx, ty, i]);
  }
  // body of the plume, so there are no gaps between strands (its base follows the dome, hidden by the helmet)
  const body = new Path2D();
  body.moveTo(strands[0][0], strands[0][1]);
  for (const [x, y] of tips) body.lineTo(x, y);
  for (let i = strands.length - 1; i >= 0; i--) body.lineTo(strands[i][0], strands[i][1] + 6);
  body.closePath();
  ctx.fillStyle = linear(0, -26, 0, 30, [[0, '#8a1634'], [1, '#3f0a1c']]); ctx.fill(body);
  ctx.lineCap = 'round';
  for (const [bx, by, tx, ty, i] of strands) {
    ctx.strokeStyle = ['#a31838', '#6e0f26', '#c4405e', '#8c1230'][i % 4];
    ctx.globalAlpha = 0.85; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx, by - (by - ty) * 0.8, tx, ty); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// The plume is drawn first, behind the ears and head; it is further out than the helmet so it slides a bit more.
function drawPlumeLayer(yaw, roll, t, energy) {
  ctx.save();
  ctx.translate(yaw * 4.6, 0);
  ctx.translate(80, 24); ctx.rotate(-roll * 0.6); ctx.translate(-80, -24);
  drawPlume(roll, t, energy);
  ctx.restore();
}

// Bronze dome with an embossed wave band (like the reference) and a glossy sheen.
function drawHelmet(yaw) {
  const baseline = x => 40 + 4.5 * (1 - ((x - 80) / 25) ** 2);
  ctx.save();
  ctx.translate(yaw * 3.2, 0);                                                  // sits just in front of the skull

  ctx.fillStyle = linear(55, 8, 105, 46, [[0, '#9a8260'], [0.35, '#54483c'], [1, '#221d1b']]);
  ctx.fill(DOME);
  ctx.save(); ctx.clip(DOME);
  ctx.fillStyle = radial(68, 21, 1, 68, 21, 26, [[0, 'rgba(255,238,205,0.55)'], [1, 'rgba(255,238,205,0)']]);
  ctx.fillRect(52, 6, 56, 44);                                                  // glossy highlight
  const band = new Path2D();                                                    // embossed band along the lower edge
  for (let x = 52; x <= 108; x += 2) (x === 52 ? band.moveTo(x, baseline(x) - 7) : band.lineTo(x, baseline(x) - 7));
  for (let x = 108; x >= 52; x -= 2) band.lineTo(x, baseline(x) + 4);
  band.closePath();
  ctx.fillStyle = linear(0, 30, 0, 48, [[0, '#a88f68'], [1, '#4d4236']]); ctx.fill(band);
  ctx.strokeStyle = 'rgba(10,34,64,0.7)'; ctx.lineWidth = 0.9;
  ctx.beginPath(); for (let x = 52; x <= 108; x += 2) (x === 52 ? ctx.moveTo(x, baseline(x) - 7) : ctx.lineTo(x, baseline(x) - 7)); ctx.stroke();
  const wave = new Path2D();                                                    // the meander / wave pattern
  for (let x = 54; x <= 106; x += 1) { const y = baseline(x) - 3 + 1.7 * Math.sin((x - 54) * 0.95); x === 54 ? wave.moveTo(x, y) : wave.lineTo(x, y); }
  ctx.strokeStyle = 'rgba(245,228,190,0.9)'; ctx.lineWidth = 1.1; ctx.lineJoin = 'round'; ctx.stroke(wave);
  ctx.restore();
  outline(DOME, 1.6);
  ctx.strokeStyle = 'rgba(255,240,210,0.65)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round'; ctx.stroke(DOME_SHINE);
  ctx.restore();
}

/**
 * One frame of Blaze. `tick` counts frames; `speaking` is true while the agent talks.
 * Returns WIDTH x HEIGHT pixels, four bytes each: red, green, blue, alpha.
 */
export function drawFace(tick, speaking) {
  const t = tick / FPS;
  energy = lerp(energy, speaking ? 1 : 0, 0.18);
  const target = speaking ? 0.2 + 0.8 * Math.abs(Math.sin(tick * 0.85) * (0.65 + 0.35 * Math.sin(tick * 0.31))) : 0;
  mouth = lerp(mouth, target, 0.55);

  // head pose: idle sway, then bigger sway and a nod in time with the voice
  const yaw = clamp((0.16 + 0.14 * energy) * Math.sin(t * (0.7 + 0.9 * energy)), -0.6, 0.6);
  const pitch = 0.18 * Math.sin(t * 1.1 + 0.6) + energy * (0.3 * mouth - 0.1);
  const roll = (0.022 + 0.03 * energy) * Math.sin(t * 0.9 + 1);
  const bob = 2.2 * Math.sin(t * 1.6) + energy * mouth * 4;
  const breath = 1 + 0.006 * Math.sin(t * 1.3);

  const blinkPhase = t % 4.3;
  const blink = blinkPhase < 0.2 ? Math.sin(Math.PI * blinkPhase / 0.2) : 0;
  const twitchPhase = t % 6.5, twitchSide = Math.floor(t / 6.5) % 2 ? 1 : -1;
  const twitch = twitchPhase < 0.4 ? 0.28 * Math.sin(Math.PI * twitchPhase / 0.4) : 0;

  // backdrop and a soft ground shadow that shrinks as the head dips
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = BACKDROP; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = 'rgba(10,34,64,0.12)';
  ctx.fill(ellipsePath(CX + yaw * 18, HEIGHT - 14, 118 - bob * 2, 11));

  ctx.save();
  ctx.translate(CX, PIVOT_SCREEN_Y + bob); ctx.rotate(roll); ctx.scale(SCALE * breath, SCALE * breath); ctx.translate(-80, -PIVOT_Y);
  const base = ctx.getTransform();

  drawMane(-1, yaw, pitch);
  drawMane(1, yaw, pitch);
  drawPlumeLayer(yaw, roll, t, energy);
  drawEar(-1, yaw, twitchSide < 0 ? twitch : 0);
  drawEar(1, yaw, twitchSide > 0 ? twitch : 0);

  // head silhouette (squashes a touch as it turns) + lighting, then the features clipped inside it
  ctx.save();
  ctx.translate(80 + yaw * 2, 0); ctx.scale(1 - 0.05 * Math.abs(yaw), 1); ctx.translate(-80, 0);
  ctx.fillStyle = radial(70, 52, 4, 80, 88, 62, [[0, '#ffffff'], [0.55, SKIN_LIGHT], [1, '#c9d9f0']]);
  ctx.fill(HEAD);
  ctx.save(); ctx.clip(HEAD);
  ctx.fillStyle = linear(58, 40, 112, 124, [[0, 'rgba(60,90,160,0)'], [0.55, 'rgba(60,90,160,0.06)'], [1, 'rgba(40,70,140,0.30)']]);
  ctx.fillRect(40, 20, 80, 120);                                                            // shade on the far side
  ctx.fillStyle = radial(66, 46, 1, 66, 46, 24, [[0, 'rgba(255,255,255,0.75)'], [1, 'rgba(255,255,255,0)']]);
  ctx.fillRect(40, 20, 50, 50);                                                             // highlight
  ctx.restore();
  const silhouette = ctx.getTransform();
  ctx.restore();

  ctx.save();
  ctx.setTransform(silhouette); ctx.clip(HEAD);          // clip to the squashed head, in device space
  ctx.setTransform(base);
  drawFeatures(yaw, pitch, t, blink);
  ctx.restore();

  ctx.save(); ctx.setTransform(silhouette); outline(HEAD, 1.6); ctx.restore();
  ctx.setTransform(base);
  drawMuzzle(yaw, pitch);
  drawHelmet(yaw);
  ctx.restore();

  // A small bar slides along the bottom edge, so a frozen picture is easy to spot.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bar = (tick * 6) % (WIDTH - 40);
  ctx.fillStyle = '#f58025'; ctx.fillRect(bar, HEIGHT - 8, 40, 4);

  const { data } = ctx.getImageData(0, 0, WIDTH, HEIGHT);
  return new Uint8Array(data.buffer, data.byteOffset, data.length);
}

/** The last drawn frame as a PNG (for previews and tests). */
export function toPng() {
  return canvas.toBuffer('image/png');
}