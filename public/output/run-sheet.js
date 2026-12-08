import {boardMm, readBoard} from "../model/board.js";
import {readRun} from "../model/print-run.js";
import {inspectBoard} from "../analysis/inspection.js";
import {summarizeProof} from "../analysis/proof-metrics.js";
import {pathsFor} from "./artifacts.js";
import {composite, recipe} from "../materials/recipes.js";

export const statusNames = {planned: "待试刷", pulled: "已试刷", approved: "已确认", repeat: "需重试"};

function escape(value) {
  return String(value).replace(/[<>&"']/g, char => ({
    "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;",
  })[char]);
}

function printablePaths(board, stats, sample, overlays) {
  const paths = pathsFor(board, stats);
  const paper = `<rect width="${board.width}" height="${board.height}" fill="${sample.paper}"/>`;
  const opened = `<path data-shape="opening" fill-rule="evenodd" fill="${sample.final}" d="${paths.opening}"/>`;
  if (!overlays) return [paper, opened];
  return [
    paper, opened,
    `<path data-shape="bridge" d="${paths.gaps}" fill="none" stroke="#b77027" stroke-width=".19"/>`,
    `<path data-shape="detached" d="${paths.islands}" fill="none" stroke="#a22839" stroke-width=".21"/>`,
  ];
}

export function generateSwatch(board, setup, overlays = false, passIndex = null) {
  const paper = recipe(setup);
  const sample = composite(paper);
  if (passIndex !== null) {
    const selected = sample.steps[passIndex];
    if (!selected) throw new Error("未找到这一层干样。");
    sample.final = selected.after;
  }
  const analysis = inspectBoard(board);
  const mm = boardMm(board);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escape(board.title + " " + paper.label)}"`,
    ` width="${mm.width}mm" height="${mm.height}mm" viewBox="0 0 ${board.width} ${board.height}">`,
    `<title>${escape(board.title)} · ${escape(paper.label)} · 屏幕试色</title>`,
    `<desc>${overlays ? "线框标出留桥和悬空纸片。" : "按当前纸色叠墨，仅模拟试刷外观。"}</desc>`,
    ...printablePaths(board, analysis, sample, overlays),
    "</svg>",
  ].join("");
}

export function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+@-]/.test(text.trimStart())) text = "'" + text;
  return /[\r\n,"]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function compareCSV(board, sides) {
  const rows = [[
    "稿件", "配方", "纸材", "纸色", "试刷后的墨色", "白纸与墨色对比",
    "宽 mm", "高 mm", "实开面积 mm2", "留桥面积 mm2", "悬空纸片", "可发普通裁版",
  ]];
  for (const side of sides) {
    const data = summarizeProof(board, side);
    const d = data.dimensions;
    rows.push([
      board.title, side.label, side.stock, side.paper, data.palette.final,
      data.palette.separation.toFixed(2), d.dimension.width, d.dimension.height,
      d.openMm2, d.bridgeMm2, data.inspection.detached, data.inspection.canCut ? "是" : "否",
    ]);
  }
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const STYLES = `
:root { color: #27342d; background: #eff1e9; font: 16px/1.5 system-ui,sans-serif; }
body { width: min(65rem, 95%); margin: 1rem auto; }
h1,h2,p { margin: 0 0 .55rem; }
article,header { padding: .8rem; margin: .75rem 0; background: white; border: 1px solid #cbcfbf; }
.swatches { display: grid; grid-template-columns: repeat(auto-fit,minmax(13rem,1fr)); gap: .8rem; }
figure,table { margin: 0; }
figure svg { max-width: 100%; display: block; border: 1px solid #90978b; }
table { border-collapse: collapse; width: 100%; margin-bottom: .65rem; }
td,th { text-align: left; border-bottom: 1px solid #e1e4dd; padding: .28rem .5rem; }
figcaption { font-weight: 650; margin-bottom: .3rem; }
.note { white-space: pre-wrap; overflow-wrap: anywhere; }
@media print {
  :root { background: white; }
  body { width: auto; }
  header,article { break-inside: avoid; }
}
`;

function recipeRows(data) {
  return data.steps.map((row, i) =>
    `<tr><th scope="row">${i + 1} · ${escape(row.label)}</th><td>${row.ink}</td><td>${row.cover}%</td><td>${row.after}</td></tr>`,
  ).join("");
}

function measurements(data) {
  const {dimensions: d, palette, inspection: i} = data;
  return [
    `<p>纸幅 ${d.dimension.width} × ${d.dimension.height} mm，实际开口 ${d.openMm2} mm²，留桥缺口 ${d.bridgeMm2} mm²。</p>`,
    `<p>屏幕相对对比估算：${palette.separation.toFixed(2)} : 1。原版悬空片：${i.detached}。</p>`,
    `<p>原版裁版检查：${i.canCut ? "可发放" : "暂不可发放"}。</p>`,
  ].join("");
}

export function printableRun(record, overlays = false) {
  const run = readRun(record);
  const board = readBoard(run.board);
  const setup = run.recipe;
  const data = summarizeProof(board, setup);
  const note = run.comment ? `<p class="note">${escape(run.comment)}</p>` : "";
  const times = "建立 " + run.created + " · 最后更新 " + run.modified;
  return [
    "<!doctype html><html lang='zh-Hans'><meta charset='utf-8'>",
    "<meta name='viewport' content='width=device-width,initial-scale=1'>",
    "<meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; style-src 'unsafe-inline'\">",
    "<title>" + escape(board.title) + " 试刷交接</title><style>" + STYLES + "</style><body>",
    `<header><h1>${escape(board.title)}</h1><p>${escape(setup.label)} · ${statusNames[run.status]}</p><p>${times}</p>${note}</header>`,
    `<article><h2>试刷纸样</h2><p>${escape(setup.stock)} · ${setup.paper}</p>${measurements(data)}`,
    `<figure><figcaption>屏幕试色</figcaption>${generateSwatch(board, setup, overlays)}</figure></article>`,
    "<article><h2>墨层顺序</h2><table><thead><tr><th scope='col'>步骤</th><th scope='col'>墨色</th><th scope='col'>覆盖</th><th scope='col'>混合色</th></tr></thead>",
    "<tbody>" + recipeRows(data.palette) + "</tbody></table>",
    `<p class="note">${escape(setup.notes)}</p></article></body></html>`,
  ].join("\n");
}

