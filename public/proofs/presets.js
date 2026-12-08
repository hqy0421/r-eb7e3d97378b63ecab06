import {addRecipe, getLibrary, LIBRARY_KEY, removeRecipe} from "../materials/palette-library.js";
import {choices, id, pairList} from "./components.js";

export class Presets {
  constructor(mix, notify) {
    this.mix = mix;
    this.notify = notify;
    this.form = id("save-preset");
    this.list = id("read-preset").elements.preset;
    this.side = id("read-preset").elements.side;
    this.info = id("preset-description");

    this.form.addEventListener("submit", event => this.capture(event));
    id("read-preset").addEventListener("submit", event => this.apply(event));
    id("remove-preset").addEventListener("click", () => this.remove());
    this.list.addEventListener("change", () => this.explain());
    addEventListener("storage", event => {
      if (event.key === LIBRARY_KEY) this.refresh();
    });
    this.refresh();
  }

  refresh(choose = this.list.value) {
    try {
      this.entries = getLibrary(localStorage);
      choices(this.list, [["", "选择常用配方"], ...this.entries.map(item => [item.name, item.name])], choose);
      this.explain();
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  explain() {
    const current = this.entries?.find(item => item.name === this.list.value);
    const show = id("read-preset").querySelector('[type="submit"]');
    show.disabled = !current;
    id("remove-preset").disabled = !current;
    if (!current) {
      this.info.replaceChildren();
      return;
    }
    const setup = current.recipe;
    this.info.replaceChildren(pairList([
      ["保存的配方", setup.label],
      ["纸材", setup.stock + " · " + setup.paper],
      ["墨层", setup.passes.map(pass => pass.label + " " + pass.cover + "%").join(" → ")],
    ]));
  }

  async mutate(update) {
    try {
      if (navigator.locks) await navigator.locks.request(LIBRARY_KEY, update);
      else update();
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  capture(event) {
    event.preventDefault();
    const {side, alias} = this.form.elements;
    const prepared = this.mix(side.value).applied;
    const name = alias.value;
    this.mutate(() => {
      const saved = addRecipe(localStorage, name, prepared);
      this.refresh(saved.name);
      alias.value = "";
      this.notify("已添加常用配方：" + saved.name);
    });
  }

  apply(event) {
    event.preventDefault();
    const found = this.entries?.find(item => item.name === this.list.value);
    if (!found) return;
    const panel = this.mix(this.side.value);
    panel.setRecipe(found.recipe);
    panel.apply();
  }

  remove() {
    const name = this.list.value;
    if (!name || !confirm("移除常用配方“" + name + "”？")) return;
    this.mutate(() => {
      removeRecipe(localStorage, name);
      this.refresh();
      this.notify("已移除常用配方。");
    });
  }
}

