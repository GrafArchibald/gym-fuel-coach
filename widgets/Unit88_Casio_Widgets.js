// GYM-OPS // CASIO 3000 WATCH-DIAL WIDGET (Scriptable)
// Modus über Widget-Parameter wählbar: "hud" (Standard), "ops" (Training), "streaks" (Streaks & Sleep)
// Liest automatisch iCloud Drive -> Scriptable/unit88_widget.json

const MODE = (args.widgetParameter || "hud").trim().toLowerCase();
const FAMILY = config.widgetFamily || "medium";
const IS_SMALL = FAMILY === "small";

const fm = FileManager.iCloud();
const filePath = fm.joinPath(fm.documentsDirectory(), "unit88_widget.json");

let data = {
  nextWorkout: "PUSH",
  deployTime: "17:30",
  preFuelTime: "16:30",
  remKcal: 2100,
  protoXDays: 0,
  ethanolDays: 0,
  caffTodayMg: 0,
  caffAt2300Mg: 0,
  sleepAvg3d: "--",
  vitDDue: false,
  casioLcdBg: "#aeb99d",
  casioInk: "#151a13",
  casioAccent1: "#b53028",
  casioAccent2: "#3b82b8",
  casioAccent3: "#d8ddd2",
  casioAccent4: "#c4a265",
};

if (fm.fileExists(filePath)) {
  try {
    await fm.downloadFileFromiCloud(filePath);
    const raw = fm.readString(filePath);
    data = { ...data, ...JSON.parse(raw) };
  } catch (e) {}
}

// High-res retina canvas for crisp Casio LCD bezel & 3D ink shadows
const W = IS_SMALL ? 170 : 360;
const H = 170;

const ctx = new DrawContext();
ctx.size = new Size(W, H);
ctx.opaque = true;
ctx.respectScreenScale = true;

// Casio 3000 Color Palette (uses your custom Casio colors from SETUP if exported)
const C_CASE = new Color("#070808");
const C_LCD = new Color(data.casioLcdBg || "#aeb99d");
const C_LCD_SHEEN = new Color("#eef8dc", 0.24);
const C_LCD_DOT = new Color("#121a0e", 0.13);
const C_LCD_INSET_DARK = new Color("#000000", 0.29);
const C_LCD_INSET_LIGHT = new Color("#ffffff", 0.22);
const C_INK = new Color(data.casioInk || "#151a13");
const C_INK_DIM = new Color(data.casioInk || "#151a13", 0.72);
const C_SHADOW = new Color("#0c140a", 0.34);
const C_RED = new Color(data.casioAccent1 || "#b53028");
const C_BLUE = new Color(data.casioAccent2 || "#3b82b8");
const C_STEEL = new Color(data.casioAccent3 || "#d8ddd2");
const C_GOLD = new Color(data.casioAccent4 || data.casioAccent3 || "#c4a265");
const C_WHITE = new Color("#f0f2ec");

// Fill matte-black watch casing
ctx.setFillColor(C_CASE);
ctx.fillRect(new Rect(0, 0, W, H));

function drawLcdWindow(x, y, w, h, radius, rimColor) {
  const rect = new Rect(x, y, w, h);
  const p = new Path();
  p.addRoundedRect(rect, radius, radius);

  // Base sage-olive LCD plate
  ctx.addPath(p);
  ctx.setFillColor(C_LCD);
  ctx.fillPath();

  // Subtle top-left reflective LCD glass sheen
  const sheen = new Path();
  sheen.addRoundedRect(new Rect(x + 2, y + 2, w * 0.65, h * 0.45), Math.max(2, radius - 2), Math.max(2, radius - 2));
  ctx.addPath(sheen);
  ctx.setFillColor(C_LCD_SHEEN);
  ctx.fillPath();

  // Fine dot-matrix pixel texture inside LCD cutout
  ctx.setFillColor(C_LCD_DOT);
  for (let gx = x + 5; gx < x + w - 4; gx += 6) {
    for (let gy = y + 5; gy < y + h - 4; gy += 6) {
      ctx.fillRect(new Rect(gx, gy, 1.2, 1.2));
    }
  }

  // Balanced recessed 3D glass inner shadow (top & left edges)
  const topShadow = new Path();
  topShadow.addRoundedRect(new Rect(x + 1.6, y + 1.6, w - 3.2, h - 3.2), Math.max(2, radius - 1), Math.max(2, radius - 1));
  ctx.addPath(topShadow);
  ctx.setStrokeColor(C_LCD_INSET_DARK);
  ctx.setLineWidth(2.6);
  ctx.strokePath();

  // Subtle bottom-right highlight inside bezel
  const innerLight = new Path();
  innerLight.move(new Point(x + radius, y + h - 2));
  innerLight.addLine(new Point(x + w - radius, y + h - 2));
  ctx.addPath(innerLight);
  ctx.setStrokeColor(C_LCD_INSET_LIGHT);
  ctx.setLineWidth(1);
  ctx.strokePath();

  // Signature Casio colored accent bezel rim
  ctx.addPath(p);
  ctx.setStrokeColor(rimColor);
  ctx.setLineWidth(1.6);
  ctx.strokePath();
}

// Authentic 3D Casio LCD ink with offset drop shadow onto reflective plate
function drawLcdText(text, x, y, w, h, size, bold = false, color = C_INK, align = "left", depth = 1.6) {
  const font = bold ? Font.boldMonospacedSystemFont(size) : Font.regularMonospacedSystemFont(size);
  ctx.setFont(font);
  if (align === "center") ctx.setTextAlignedCenter();
  else if (align === "right") ctx.setTextAlignedRight();
  else ctx.setTextAlignedLeft();

  // 1. Cast shadow beneath LCD glass
  ctx.setTextColor(C_SHADOW);
  ctx.drawTextInRect(String(text), new Rect(x + depth, y + depth * 1.3, w, h));

  // 2. Crisp dark liquid-crystal ink on top
  ctx.setTextColor(color);
  ctx.drawTextInRect(String(text), new Rect(x, y, w, h));
}

function drawBezelText(text, x, y, w, h, size, bold, color, align = "left") {
  ctx.setFont(bold ? Font.boldMonospacedSystemFont(size) : Font.regularMonospacedSystemFont(size));
  if (align === "center") ctx.setTextAlignedCenter();
  else if (align === "right") ctx.setTextAlignedRight();
  else ctx.setTextAlignedLeft();
  ctx.setTextColor(color);
  ctx.drawTextInRect(String(text), new Rect(x, y, w, h));
}

function drawCasioRadar(cx, cy, r) {
  const now = new Date();
  const secAngle = ((now.getSeconds() * 6) - 90) * (Math.PI / 180);

  // Outer dial ring
  const ring = new Path();
  ring.addEllipse(new Rect(cx - r, cy - r, r * 2, r * 2));
  ctx.addPath(ring);
  ctx.setStrokeColor(C_INK_DIM);
  ctx.setLineWidth(1.2);
  ctx.strokePath();

  // Crosshair
  const cross = new Path();
  cross.move(new Point(cx - r, cy));
  cross.addLine(new Point(cx + r, cy));
  cross.move(new Point(cx, cy - r));
  cross.addLine(new Point(cx, cy + r));
  ctx.addPath(cross);
  ctx.setStrokeColor(new Color("#161e12", 0.32));
  ctx.setLineWidth(0.9);
  ctx.strokePath();

  // Sweep hand shadow + ink
  const hx = cx + Math.cos(secAngle) * (r - 3);
  const hy = cy + Math.sin(secAngle) * (r - 3);
  const sh = new Path();
  sh.move(new Point(cx + 1.4, cy + 1.8));
  sh.addLine(new Point(hx + 1.4, hy + 1.8));
  ctx.addPath(sh);
  ctx.setStrokeColor(C_SHADOW);
  ctx.setLineWidth(1.8);
  ctx.strokePath();

  const hand = new Path();
  hand.move(new Point(cx, cy));
  hand.addLine(new Point(hx, hy));
  ctx.addPath(hand);
  ctx.setStrokeColor(C_INK);
  ctx.setLineWidth(1.8);
  ctx.strokePath();

  // Center pivot shadow + dot
  const dotSh = new Path();
  dotSh.addEllipse(new Rect(cx - 3.2 + 1.4, cy - 3.2 + 1.8, 6.4, 6.4));
  ctx.addPath(dotSh);
  ctx.setFillColor(C_SHADOW);
  ctx.fillPath();

  const dot = new Path();
  dot.addEllipse(new Rect(cx - 3.2, cy - 3.2, 6.4, 6.4));
  ctx.addPath(dot);
  ctx.setFillColor(C_INK);
  ctx.fillPath();
}

function drawGoldBars(x, y) {
  const filled = new Date().getSeconds() % 5;
  for (let i = 0; i < 4; i++) {
    const bx = x + i * 13;
    const p = new Path();
    p.addRoundedRect(new Rect(bx, y, 10, 6), 1.5, 1.5);
    ctx.addPath(p);
    ctx.setFillColor(i < filled ? C_INK : C_LCD);
    ctx.fillPath();
    ctx.addPath(p);
    ctx.setStrokeColor(C_GOLD);
    ctx.setLineWidth(1);
    ctx.strokePath();
  }
}

// Unlabeled Casio 16-segment Day-Progress Bar (07:00 -> 23:00 = 16 hours)
function drawDayProgressBar(x, y, w, h) {
  drawLcdWindow(x, y, w, h, 4, C_BLUE);
  const d = new Date();
  const mins = d.getHours() * 60 + d.getMinutes();
  const ratio = Math.min(1, Math.max(0, (mins - 420) / 960));
  const total = 16;
  const exact = ratio * total;
  const full = Math.floor(exact);
  const padX = 4;
  const padY = 3;
  const gap = 1.6;
  const cellW = (w - padX * 2 - gap * (total - 1)) / total;
  const cellH = h - padY * 2;

  for (let i = 0; i < total; i++) {
    const cx = x + padX + i * (cellW + gap);
    const cy = y + padY;
    if (i < full) {
      ctx.setFillColor(C_SHADOW);
      ctx.fillRect(new Rect(cx + 0.9, cy + 1.1, cellW, cellH));
      ctx.setFillColor(C_INK);
      ctx.fillRect(new Rect(cx, cy, cellW, cellH));
    } else if (i === full && mins >= 420 && mins < 1380) {
      ctx.setFillColor(new Color("#151a13", 0.14));
      ctx.fillRect(new Rect(cx, cy, cellW, cellH));
      const ph = Math.max(2, cellH * (exact - full));
      ctx.setFillColor(C_INK);
      ctx.fillRect(new Rect(cx, cy + (cellH - ph), cellW, ph));
    } else {
      ctx.setFillColor(new Color("#151a13", 0.14));
      ctx.fillRect(new Rect(cx, cy, cellW, cellH));
    }
  }
}

const now = new Date();
const dateStr = now
  .toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })
  .toUpperCase();

if (IS_SMALL) {
  // SMALL CASIO WATCH DIAL (170 x 170)
  drawDayProgressBar(12, 7, 146, 14);

  if (MODE === "streaks") {
    drawLcdWindow(10, 26, 150, 122, 12, C_RED);
    drawLcdText("STREAK MONITOR", 18, 33, 134, 13, 8, true, C_INK_DIM, "left", 1.1);
    drawLcdText(`PX ${String(data.protoXDays).padStart(2, "0")}D`, 18, 49, 134, 26, 20, true, C_INK, "left", 2.0);
    drawLcdText(`ET ${String(data.ethanolDays).padStart(2, "0")}D`, 18, 76, 134, 24, 18, true, C_INK, "left", 1.8);
    drawLcdText(`SLP ${data.sleepAvg3d} | STIM ${data.caffTodayMg}`, 18, 106, 134, 14, 9, true, C_INK_DIM, "left", 1.1);
    drawLcdText(data.vitDDue ? "[!] VIT-D DUE" : "VIT-D OK // WR100", 18, 124, 134, 14, 9, true, C_INK, "left", 1.1);
  } else {
    drawLcdWindow(10, 26, 150, 72, 12, C_RED);
    drawLcdText(dateStr, 18, 32, 134, 12, 8, true, C_INK_DIM, "left", 1.0);
    drawLcdText(data.nextWorkout, 18, 46, 134, 28, 22, true, C_INK, "left", 2.2);
    drawLcdText(`GYM ${data.deployTime} | KC ${data.remKcal}`, 18, 76, 134, 14, 9, true, C_INK_DIM, "left", 1.1);

    drawLcdWindow(10, 104, 150, 44, 10, C_BLUE);
    drawLcdText(`PX:${data.protoXDays}D  ET:${data.ethanolDays}D`, 18, 111, 134, 16, 11, true, C_INK, "left", 1.4);
    drawLcdText(`SLP:${data.sleepAvg3d}  STIM:${data.caffTodayMg}MG`, 18, 128, 134, 14, 9, false, C_INK_DIM, "left", 1.1);
  }

  drawBezelText("WATER RESIST", 10, 153, 150, 12, 8, true, C_GOLD, "center");
} else {
  // MEDIUM CASIO 3000 MULTI-WINDOW WATCH DIAL (360 x 170)
  // Top-left 5-step gold bars + dead-center unlabeled 07:00-23:00 Casio day bar + DATE micro-label
  drawGoldBars(14, 11);
  drawDayProgressBar(100, 6, 160, 15);
  drawBezelText(dateStr, 266, 9, 80, 13, 8, true, C_GOLD, "right");

  if (MODE === "ops") {
    // Full-width OPS focus Casio dial
    drawLcdWindow(12, 26, 86, 120, 12, C_BLUE);
    drawCasioRadar(55, 72, 28);
    drawLcdText("OPS RADAR", 16, 112, 78, 13, 8, true, C_INK_DIM, "center", 1.0);
    drawLcdText(`SLP ${data.sleepAvg3d}`, 16, 126, 78, 14, 10, true, C_INK, "center", 1.3);

    drawLcdWindow(106, 26, 242, 120, 12, C_RED);
    drawLcdText("NEXT DEPLOYMENT", 118, 34, 218, 13, 9, true, C_INK_DIM, "left", 1.1);
    drawLcdText(data.nextWorkout, 118, 49, 218, 34, 28, true, C_INK, "left", 2.4);
    drawLcdText(`DEPLOY   ${data.deployTime}`, 118, 88, 218, 18, 13, true, C_INK, "left", 1.6);
    drawLcdText(`PRE-OPS  ${data.preFuelTime}   |   REM-KC ${data.remKcal}`, 118, 112, 218, 16, 10, true, C_INK_DIM, "left", 1.2);
  } else if (MODE === "streaks") {
    // Full-width Streaks focus Casio dial
    drawLcdWindow(12, 26, 166, 120, 12, C_RED);
    drawLcdText("PROTO-X CLEAN", 22, 34, 146, 13, 9, true, C_INK_DIM, "left", 1.1);
    drawLcdText(`${String(data.protoXDays).padStart(2, "0")} DAYS`, 22, 52, 146, 30, 24, true, C_INK, "left", 2.3);
    drawLcdText(`ETHANOL  ${String(data.ethanolDays).padStart(2, "0")}D`, 22, 92, 146, 18, 13, true, C_INK, "left", 1.6);
    drawLcdText(data.vitDDue ? "[!] VITAMIN D DUE" : "VITAMIN D: OK", 22, 118, 146, 15, 10, true, C_INK_DIM, "left", 1.1);

    drawLcdWindow(186, 26, 162, 120, 12, C_STEEL);
    drawLcdText("SLEEP & STIM", 196, 34, 142, 13, 9, true, C_INK_DIM, "left", 1.1);
    drawLcdText(`SLP ${data.sleepAvg3d}`, 196, 54, 142, 28, 22, true, C_INK, "left", 2.2);
    drawLcdText(`STIM ${data.caffTodayMg}MG`, 196, 92, 142, 18, 12, true, C_INK, "left", 1.5);
    drawLcdText(`@23:00  ~${data.caffAt2300Mg}MG`, 196, 116, 142, 16, 10, true, C_INK_DIM, "left", 1.2);
  } else {
    // Default "hud": Authentic Casio 3000 3-Cutout Watch Face
    // Left Blue-Rimmed Circular Radar Cutout
    drawLcdWindow(12, 26, 74, 74, 12, C_BLUE);
    drawCasioRadar(49, 63, 25);

    // Top-Right Red-Rimmed Main OPS / Deploy LCD Window
    drawLcdWindow(94, 26, 254, 74, 12, C_RED);
    drawLcdText("NEXT OPS", 104, 32, 120, 12, 8, true, C_INK_DIM, "left", 1.0);
    drawLcdText(`GYM ${data.deployTime}`, 216, 32, 122, 13, 9, true, C_INK_DIM, "right", 1.1);
    drawLcdText(data.nextWorkout, 104, 46, 148, 30, 24, true, C_INK, "left", 2.3);
    drawLcdText(`KC ${data.remKcal}`, 248, 52, 90, 20, 14, true, C_INK, "right", 1.7);
    drawLcdText(
      data.vitDDue ? "[!] VIT-D FAELLIG" : `PRE-OPS ${data.preFuelTime} // SLP-3D ${data.sleepAvg3d}`,
      104,
      79,
      234,
      14,
      9,
      true,
      C_INK_DIM,
      "left",
      1.1
    );

    // Bottom Full-Width Steel-Rimmed Telemetry / Streak LCD Window
    drawLcdWindow(12, 106, 336, 42, 10, C_STEEL);
    drawLcdText(`PROTO-X ${String(data.protoXDays).padStart(2, "0")}D`, 22, 115, 106, 18, 12, true, C_INK, "left", 1.5);
    drawLcdText(`ETHANOL ${String(data.ethanolDays).padStart(2, "0")}D`, 132, 115, 106, 18, 12, true, C_INK, "center", 1.5);
    drawLcdText(`STIM ${data.caffTodayMg}MG`, 242, 115, 96, 18, 12, true, C_INK, "right", 1.5);
    drawLcdText("3D LCD // FIELD MONITOR", 22, 132, 316, 12, 7.5, true, C_INK_DIM, "center", 0.9);
  }

  // Bottom matte-black watch casing engraving
  drawBezelText("— FIELD TIME —", 14, 153, 160, 12, 8, true, C_GOLD, "left");
  drawBezelText("WATER RESIST", 186, 153, 160, 12, 8, true, C_WHITE, "right");
}

const widget = new ListWidget();
widget.backgroundImage = ctx.getImage();
widget.setPadding(0, 0, 0, 0);
widget.url = "gymcoach://open";

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
