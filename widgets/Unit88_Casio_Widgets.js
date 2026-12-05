// UNIT-88 // CASIO TACTICAL WIDGETS FOR iPHONE 15 PRO (Scriptable)
// Modus über Widget-Parameter wählbar: "hud" (Standard), "ops" (Training), "streaks" (Streaks & Sleep)
// Liest automatisch iCloud Drive -> Scriptable/unit88_widget.json

const MODE = (args.widgetParameter || "hud").trim().toLowerCase();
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
  themeBg: "#000000",
  themeFg: "#c41e1e",
  themeDim: "#7a1616",
};

if (fm.fileExists(filePath)) {
  try {
    await fm.downloadFileFromiCloud(filePath);
    const raw = fm.readString(filePath);
    data = { ...data, ...JSON.parse(raw) };
  } catch (e) {}
}

const BG = new Color(data.themeBg || "#000000");
const FG = new Color(data.themeFg || "#c41e1e");
const DIM = new Color(data.themeDim || "#7a1616");

const w = new ListWidget();
w.backgroundColor = BG;
w.setPadding(12, 12, 12, 12);
w.url = "gymcoach://open";

function addLine(stack, text, size, color, bold = false) {
  const t = stack.addText(String(text));
  t.font = bold ? Font.boldMonospacedSystemFont(size) : Font.regularMonospacedSystemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  return t;
}

if (MODE === "streaks") {
  addLine(w, "UNIT-88 // STREAKS", 9, DIM, true);
  w.addSpacer(4);
  addLine(w, `PROTO-X  ${String(data.protoXDays).padStart(2, "0")}D`, 14, FG, true);
  addLine(w, `ETHANOL  ${String(data.ethanolDays).padStart(2, "0")}D`, 14, FG, true);
  w.addSpacer(4);
  addLine(w, `STIM ${data.caffTodayMg}MG (@23:${data.caffAt2300Mg})`, 9, DIM, false);
  addLine(w, `SLP-3D ${data.sleepAvg3d} | VIT-D ${data.vitDDue ? "DUE" : "OK"}`, 9, data.vitDDue ? FG : DIM, true);
} else if (MODE === "ops") {
  addLine(w, "UNIT-88 // NEXT OPS", 9, DIM, true);
  w.addSpacer(4);
  addLine(w, data.nextWorkout, 18, FG, true);
  w.addSpacer(4);
  addLine(w, `DEPLOY  ${data.deployTime}`, 11, FG, true);
  addLine(w, `PRE-OPS ${data.preFuelTime}`, 10, DIM, false);
  w.addSpacer(4);
  addLine(w, `REM-KC  ${data.remKcal}`, 10, DIM, true);
} else {
  // Default "hud" (Medium / Small combined Casio HUD)
  addLine(w, "UNIT-88 // FIELD MONITOR", 9, DIM, true);
  w.addSpacer(5);
  const row = w.addStack();
  row.layoutHorizontally();

  const left = row.addStack();
  left.layoutVertically();
  addLine(left, `OPS: ${data.nextWorkout}`, 14, FG, true);
  addLine(left, `GYM: ${data.deployTime}`, 11, FG, false);
  addLine(left, `SLP-3D: ${data.sleepAvg3d}`, 10, DIM, false);

  row.addSpacer();

  const right = row.addStack();
  right.layoutVertically();
  addLine(right, `PROTO-X: ${data.protoXDays}D`, 11, FG, true);
  addLine(right, `ETHANOL: ${data.ethanolDays}D`, 11, FG, true);
  addLine(right, `STIM: ${data.caffTodayMg}MG`, 10, DIM, false);

  if (data.vitDDue) {
    w.addSpacer(5);
    addLine(w, "[!] VITAMIN D FAELLIG", 10, FG, true);
  }
}

if (config.runsInWidget) {
  Script.setWidget(w);
} else {
  w.presentMedium();
}
Script.complete();
