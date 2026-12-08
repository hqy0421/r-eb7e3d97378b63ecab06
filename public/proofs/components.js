export const id = name => document.getElementById(name);

export function node(tag, value, className) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  if (className) element.className = className;
  return element;
}

export function action(label, run) {
  const button = node("button", label);
  button.type = "button";
  button.addEventListener("click", run);
  return button;
}

export function field(label, input) {
  const row = node("label", label);
  row.append(input);
  return row;
}

export function choices(select, pairs, current) {
  select.replaceChildren(...pairs.map(([key, label]) => new Option(label, key)));
  if (pairs.some(([key]) => key === current)) select.value = current;
}

export function table(headers, rows, title, empty) {
  if (!rows.length) return node("p", empty, "subtle");
  const wrap = node("div", undefined, "table-wrap");
  wrap.tabIndex = 0;
  const grid = node("table");
  grid.setAttribute("aria-label", title);
  const head = grid.createTHead().insertRow();
  for (const caption of headers) {
    const th = node("th", caption);
    th.scope = "col";
    head.append(th);
  }
  const body = grid.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    values.forEach((value, i) => {
      const cell = node(i ? "td" : "th");
      if (!i) cell.scope = "row";
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? "—";
      row.append(cell);
    });
  }
  wrap.append(grid);
  return wrap;
}

export function pairList(rows) {
  const result = node("dl", undefined, "properties");
  for (const [header, detail] of rows) {
    const name = node("dt", header);
    const value = node("dd");
    if (detail instanceof Node) value.append(detail);
    else value.textContent = detail ?? "—";
    result.append(name, value);
  }
  return result;
}

export function paintCode(hex, text) {
  const label = node("span", hex, "swatch-value");
  label.style.backgroundColor = hex;
  label.style.color = text;
  return label;
}

export function download(text, name, contentType) {
  const file = new Blob([text], {type: contentType});
  const url = URL.createObjectURL(file);
  const button = node("a");
  button.href = url;
  button.download = name;
  document.body.append(button);
  button.click();
  button.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

export function dateTime(value) {
  return new Date(value).toLocaleString("zh-Hans", {dateStyle: "short", timeStyle: "short"});
}

export function decimals(value) {
  return value === null ? "—" : value.toLocaleString("zh-Hans", {maximumFractionDigits: 2});
}

