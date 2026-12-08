import {boardMm} from "../model/board.js";
import {pathsFor} from "./artifacts.js";
import {csvCell} from "./run-sheet.js";

const PAGES = {a4: [210, 297], letter: [215.9, 279.4]};
const PAD = 13;
const GAP = 6;
const CAPTION = 12;
const MIN_TILE = 46;
const MAX_STRIP_CARDS = 18;

function xml(value) {
  return String(value).replace(/[<>&"']/g, character => ({
    "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;",
  })[character]);
}

function n(value) {
  return Math.round(value * 1000) / 1000;
}

export function stripLayout(board, raw) {
  const room = Object.hasOwn(PAGES, raw.size) ? PAGES[raw.size] : null;
  if (!room) throw new Error("请选择 A4 或 Letter 纸幅。");
  if (!["single", "double"].includes(raw.columns)) throw new Error("组合试色条可单列或双列排版。");
  const columns = raw.columns === "double" ? 2 : 1;
  const [paperW, paperH] = room;
  const real = boardMm(board);
  const cardW = (paperW - 2 * PAD - (columns - 1) * GAP) / columns;
  const heightLimit = 62;
  const scale = Math.min(1, (cardW - 2 * GAP) / real.width, heightLimit / real.height);
  if (roundSize(real.width, scale) <= 0 || roundSize(real.height, scale) <= 0) {
    throw new Error("该稿件尺寸无法在试色条上清楚显示。");
  }
  const drawn = {width: roundSize(real.width, scale), height: roundSize(real.height, scale)};
  const cardH = Math.max(MIN_TILE, CAPTION + drawn.height + 6);
  const rows = Math.floor((paperH - 2 * PAD - 18 + GAP) / (cardH + GAP));
  return {paperW, paperH, cardW, cardH, rows, columns, scale, drawn, real, capacity: rows * columns};
}

function roundSize(length, scale) {
  return n(length * scale);
}

function cardPosition(layout, index) {
  const col = index % layout.columns;
  const row = Math.floor(index / layout.columns);
  return [PAD + col * (layout.cardW + GAP), PAD + 18 + row * (layout.cardH + GAP)];
}

function truncate(text, limit) {
  const string = [...text];
  return string.length > limit ? string.slice(0, limit - 1).join("") + "…" : text;
}

function linesFor(row, position, header) {
  const {plan} = header;
  const modifier = row.nominal ? " · 原配方" : "";
  return [
    truncate(`${position} · ${plan.label}${modifier}`, 28),
    truncate(`覆盖 ${row.selected.join("/")} · ${row.ratio.toFixed(2)}:1`, 34),
  ];
}

function region(board, data, sheet, path) {
  const width = sheet.drawn.width;
  const height = sheet.drawn.height;
  const left = sheet.cardW / 2 - width / 2;
  const ratioX = width / board.width;
  const ratioY = height / board.height;
  return [
    `<svg x="${n(left)}" y="${CAPTION}" width="${width}" height="${height}" viewBox="0 0 ${n(width)} ${n(height)}">`,
    `<g transform="scale(${ratioX} ${ratioY})"><rect width="${board.width}" height="${board.height}" fill="${data.candidate.paper}"/>`,
    `<path fill-rule="evenodd" fill="${data.drawing}" d="${path}"/></g></svg>`,
  ].join("");
}

function card(board, layout, row, index, model, path) {
  const [x, y] = cardPosition(layout, index);
  const [headline, topic] = linesFor(row, index + 1, model);
  const frame = row.marked ? "#578270" : "#a04f33";
  return [
    `<g transform="translate(${n(x)} ${n(y)})" data-variant="${index + 1}">`,
    `<rect width="${n(layout.cardW)}" height="${n(layout.cardH)}" rx="1.5" fill="#ffffff" stroke="${frame}" stroke-width=".32"/>`,
    `<text x="3" y="4.8" font-size="3.1">${xml(headline)}</text>`,
    `<text x="3" y="9" font-size="2.7">${xml(topic)}</text>`,
    region(board, row, layout, path),
    "</g>",
  ].join("");
}

export function stripSVG(board, shot, samples, spec) {
  const layout = stripLayout(board, spec);
  if (!samples.length) throw new Error("没有符合筛选的试色组合。");
  if (samples.length > Math.min(layout.capacity, MAX_STRIP_CARDS)) {
    throw new Error("这一页容不下全部组合。请改用双列或减少数量。");
  }
  const path = pathsFor(board).opening;
  const scale = (100 * layout.scale).toFixed(1);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.paperW}mm" height="${layout.paperH}mm" viewBox="0 0 ${layout.paperW} ${layout.paperH}" role="img" aria-label="组合试色条">`,
    `<title>${xml(board.title)} 的组合试色条</title>`,
    `<g fill="#24352e" font-family="sans-serif"><rect width="${layout.paperW}" height="${layout.paperH}" fill="#ffffff"/>`,
    `<text x="${PAD}" y="${PAD + 4}" font-size="4.3">${xml(truncate(board.title + " · 组合试色条", 32))}</text>`,
    `<text x="${PAD}" y="${PAD + 10}" font-size="2.9">屏幕估算 · 图案 ${scale}% · 对比目标 ${shot.settings.target}:1</text>`,
    ...samples.map((row, index) => card(board, layout, row, index, shot, path)),
    "</g></svg>",
  ].join("");
}

export function variationsCSV(board, model) {
  const rows = [[
    "稿件", "配方", "纸色", ...model.plan.passes.map(pass => pass.label + " 覆盖%"),
    "墨色", "对比", "达到目标", "原配方",
  ]];
  for (const row of model.scenarios) {
    rows.push([
      board.title, model.plan.label, model.paper, ...row.selected,
      row.drawing, row.ratio.toFixed(3), row.marked ? "是" : "否", row.nominal ? "是" : "否",
    ]);
  }
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

