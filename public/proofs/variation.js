import {chooseVariants, VARIATION_MAX, variationModel} from "../materials/variation.js";
import {stripLayout, stripSVG, variationsCSV} from "../output/proof-strip.js";
import {nameFor} from "../workspace/proof-preferences.js";
import {action, download, field, id, node, paintCode, pairList, table} from "./components.js";

const LIST_PAGE = 12;

function coverField(pass, value, index) {
  const input = node("input");
  input.type = "number";
  input.min = "0";
  input.max = String(VARIATION_MAX);
  input.step = "1";
  input.required = true;
  input.value = value;
  input.dataset.pass = String(index);
  return field(pass.label + " ± 百分点", input);
}

function modelSummary(model) {
  const nominal = model.center.ratio.toFixed(2);
  const lower = model.lowest.ratio.toFixed(2);
  const upper = model.highest.ratio.toFixed(2);
  return pairList([
    ["配方", model.plan.label],
    ["原纸墨对比", nominal + " : 1"],
    ["样本低值与高值", lower + " / " + upper],
    ["抽取组合达到目标", model.successful + " / " + model.scenarios.length],
    ["覆盖组合下限", model.lowest.selected.join(" / ") + " %"],
    ["覆盖组合上限", model.highest.selected.join(" / ") + " %"],
  ]);
}

export class VariationView {
  constructor(source, notify) {
    this.source = source;
    this.notify = notify;
    this.form = id("variation-form");
    this.strip = id("strip-settings");
    this.current = null;
    this.pending = null;
    this.page = 0;
    this.result = null;
    this.tolerance = id("drift-levels");
    this.form.elements.side.addEventListener("change", () => this.invalidate());
    this.form.addEventListener("submit", event => this.measure(event));
    this.form.elements.filter.addEventListener("change", () => {
      this.page = 0;
      this.renderList();
    });
    this.strip.addEventListener("input", () => this.renderStrip());
    this.strip.addEventListener("submit", event => this.saveStrip(event));
    id("variation-csv").addEventListener("click", () => this.saveCSV());
  }

  install() {
    const {board, setup} = this.source(this.form.elements.side.value);
    if (board !== this.pending?.board || setup !== this.pending?.setup) this.invalidate();
  }

  resetPage() {
    this.page = 0;
    this.current = null;
    this.result = null;
    id("variation-summary").replaceChildren();
    id("variation-table").replaceChildren(node("p", "先填覆盖变化，再试算所选配方。", "subtle"));
    id("variation-pages").replaceChildren();
    id("sample-case").replaceChildren();
    id("variation-csv").disabled = true;
    this.renderStrip();
  }

  invalidate() {
    const src = this.source(this.form.elements.side.value);
    const preview = src.setup;
    if (!src.board || !preview) return;
    const preserved = this.pending?.setup === preview
      ? [...this.tolerance.querySelectorAll("input")].map(input => input.value)
      : [];
    this.tolerance.replaceChildren(...preview.passes.map((pass, index) =>
      coverField(pass, preserved[index] ?? 8, index),
    ));
    this.pending = src;
    this.resetPage();
  }

  formData() {
    return {
      tolerances: Array.from(this.tolerance.querySelectorAll("input"), input => input.valueAsNumber),
      target: this.form.elements.target.valueAsNumber,
    };
  }

  measure(event) {
    event.preventDefault();
    try {
      const {tolerances, target} = this.formData();
      this.result = variationModel(this.pending.setup, tolerances, target);
      this.current = null;
      this.page = 0;
      id("variation-summary").replaceChildren(modelSummary(this.result));
      this.renderList();
      this.select(this.result.center);
      this.renderStrip();
      id("variation-csv").disabled = false;
      this.notify("已按各层取值预览覆盖波动。");
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  visible(mode) {
    const records = this.result.scenarios;
    if (mode === "fail") return records.filter(row => !row.marked);
    if (mode === "pass") return records.filter(row => row.marked);
    return records;
  }

  renderList() {
    if (!this.result) return;
    const found = this.visible(this.form.elements.filter.value);
    const pages = Math.max(1, Math.ceil(found.length / LIST_PAGE));
    this.page = Math.min(this.page, pages - 1);
    const first = this.page * LIST_PAGE;
    const rows = found.slice(first, first + LIST_PAGE).map(row => {
      const label = row.selected.join(" / ") + (row.nominal ? " · 原配方" : "");
      return [
        action(label, () => this.select(row)), paintCode(row.drawing, row.text),
        row.ratio.toFixed(2), row.marked ? "达标" : "未达屏幕目标",
      ];
    });
    id("variation-table").replaceChildren(table(
      ["各层覆盖 %", "混合色", "纸墨对比", "目标"], rows, "墨层波动样本", "这个范围没有组合。",
    ));
    this.pager(pages);
  }

  pager(pages) {
    const target = id("variation-pages");
    target.replaceChildren();
    if (pages <= 1) return;
    for (const [label, direction] of [["上一页", -1], ["下一页", 1]]) {
      const control = action(label, () => {
        this.page += direction;
        this.renderList();
      });
      control.disabled = this.page + direction < 0 || this.page + direction >= pages;
      target.append(control);
    }
    target.append(node("span", "第 " + (this.page + 1) + " / " + pages + " 页"));
  }

  select(row) {
    this.current = row;
    const counter = row.marked ? "达到纸墨目标" : "未达纸墨目标";
    id("sample-case").replaceChildren(pairList([
      ["所选覆盖", row.selected.join(" / ") + " %"],
      ["混合样色", paintCode(row.drawing, row.text)],
      ["结论", counter + "，相对对比 " + row.ratio.toFixed(2)],
    ]));
    if (this.strip.elements.selection.value === "selected") this.renderStrip();
  }

  spec() {
    const {size, columns, selection, count} = this.strip.elements;
    const value = count.valueAsNumber;
    if (!Number.isInteger(value) || value < 1 || value > 18) {
      throw new Error("试色条数量须为 1 至 18。");
    }
    return {size: size.value, columns: columns.value, selection: selection.value, count: value};
  }

  sheet() {
    if (!this.result) return null;
    const {board} = this.pending;
    const data = this.spec();
    const layout = stripLayout(board, data);
    let samples;
    if (data.selection === "selected") {
      samples = this.current ? [this.current] : [];
    } else {
      samples = chooseVariants(this.result, data.count, data.selection);
    }
    return {board, samples, layout, spec: data};
  }

  renderStrip() {
    const paper = id("strip-output");
    const save = id("strip-download");
    save.disabled = true;
    paper.replaceChildren();
    try {
      const plan = this.sheet();
      if (!plan) {
        paper.append(node("p", "试算后再排试色条。", "subtle"));
        return;
      }
      const {board, samples, spec, layout} = plan;
      const picture = node("div", undefined, "strip-preview");
      picture.innerHTML = stripSVG(board, this.result, samples, spec);
      paper.append(node("p", `一页最多 ${layout.capacity} 张，所选 ${samples.length} 张。`), picture);
      save.disabled = false;
    } catch (error) {
      paper.append(node("p", error.message, "subtle"));
    }
  }

  saveStrip(event) {
    event.preventDefault();
    try {
      const plan = this.sheet();
      if (!plan) return;
      const body = stripSVG(plan.board, this.result, plan.samples, plan.spec);
      download(body, nameFor(plan.board.title, "-swatch-strip.svg"), "image/svg+xml");
      this.notify("已下载带尺寸的试色条。");
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  saveCSV() {
    if (!this.result) return;
    const {board} = this.pending;
    download(variationsCSV(board, this.result), nameFor(board.title, "-variation.csv"), "text/csv;charset=utf-8");
    this.notify("已下载全部抽取组合的覆盖和对比结果。");
  }
}

