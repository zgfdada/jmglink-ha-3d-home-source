const categories = {
  washer: "洗衣机",
  dishwasher: "洗碗机",
  water_dispenser: "饮水设备",
  speaker: "音箱",
  projector: "投影仪",
  projector_screen: "投影幕",
  light: "灯光",
  climate: "空调",
  cover: "窗帘",
  switch: "开关",
  input_boolean: "开关",
  sensor: "传感器",
  binary_sensor: "二值传感器",
  camera: "摄像头",
  fan: "风扇",
  media_player: "播放器",
  lock: "门锁",
  vacuum: "扫地机",
  button: "按钮",
  other: "其他设备",
  device_tracker: "定位设备",
  alarm_control_panel: "安防主机",
  custom: "自定义设备",
};
const switchable = new Set(["light", "climate", "cover", "switch", "input_boolean", "fan"]);
const kinds = (item) =>
  item.fixture ? "light" : String(item.kind || item.entityId?.split(".")[0] || "other");
const pretty = (kind) => (Object.hasOwn(categories, kind) ? categories[kind] : kind);
const string = (value) => (typeof value === "string" ? value.trim() : "");
let context = null,
  selected = 0,
  ui;
function readOnly(item) {
  if (item.displayStateText) return String(item.displayStateText);
  if (item.stateText != null) return String(item.stateText);
  const raw = item.state ?? item.rawState;
  if (!["string", "number", "boolean"].includes(typeof raw)) return "只读";
  const aliases = { unknown: "未知", unavailable: "不可用", on: "开启", off: "关闭" };
  return (
    String(Object.hasOwn(aliases, raw) ? aliases[raw] : raw) +
    (item.unit || item.attributes?.unit_of_measurement || "")
  );
}
function getCurrent() {
  const item = context?.items[selected];
  if (!item) return null;
  const kind = kinds(item);
  const control = item.controlType || (switchable.has(kind) ? kind : "readonly");
  const write = control !== "readonly" && typeof context.setState === "function";
  const state = write ? context.getState?.(item) || {} : {};
  const raw = state.value;
  const value = raw != null && raw !== "" && Number.isFinite(+raw) ? +raw : null;
  return { item, kind, control, write, on: !!state.on, value, motion: state.motion };
}
function caption(item) {
  const from = context.labelFor?.(item);
  const name =
    string(from?.name) || string(item.name) || string(item.entityId) || pretty(kinds(item));
  const place =
    string(from?.roomName) ||
    string(from?.location) ||
    string(from) ||
    string(item.roomName) ||
    (item.roomId === null ? "未分房间" : "");
  return { name, place: place === name ? "" : place };
}
function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}
function button(action, label, glyph) {
  const node = element("button", "di-button", glyph);
  node.type = "button";
  node.dataset.diAction = action;
  node.setAttribute("aria-label", label);
  return node;
}
function setup() {
  if (ui) return;
  const dialog = element("dialog", "di-dialog");
  dialog.setAttribute("aria-label", "设备详情");
  const head = element("div", "di-heading"),
    eyebrow = element("span", "di-category");
  const dismiss = button("close", "关闭设备详情", "×");
  head.append(eyebrow, dismiss);
  const title = element("h2", "di-title"),
    location = element("div", "di-location");
  const choice = element("label", "di-choice", "此处设备");
  const select = element("select");
  select.setAttribute("aria-label", "选择设备");
  choice.append(select);
  const main = element("div", "di-state-row"),
    caption = element("span", "di-label", "状态");
  const controls = element("div", "di-inline"),
    status = element("output", "di-status"),
    toggle = button("power", "设备开关");
  toggle.className = "di-toggle";
  toggle.setAttribute("role", "switch");
  toggle.append(element("i"));
  controls.append(status, toggle);
  main.append(caption, controls);
  const climate = element("div", "di-adjust"),
    cluster = element("div", "di-inline"),
    temp = element("output", "di-value");
  const minus = button("minus", "降低温度", "−"),
    plus = button("plus", "升高温度", "＋");
  cluster.append(minus, temp, plus);
  climate.append(element("span", "di-label", "设定温度"), cluster);
  const rangeWrap = element("label", "di-range"),
    rangeLabel = element("span", "di-label");
  const slider = element("input");
  slider.type = "range";
  slider.max = "100";
  slider.step = "1";
  const amount = element("output", "di-value");
  rangeWrap.append(rangeLabel, slider, amount);
  dialog.append(head, title, location, choice, main, climate, rangeWrap);
  document.body.append(dialog);
  ui = {
    dialog,
    eyebrow,
    title,
    location,
    choice,
    select,
    toggle,
    status,
    climate,
    minus,
    plus,
    temp,
    rangeWrap,
    rangeLabel,
    slider,
    amount,
    dismiss,
  };
  select.addEventListener("change", () => {
    selected = Number(select.value);
    sync();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (
        event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom
      )
        close();
      return;
    }
    const target = event.target.closest("button[data-di-action]");
    if (!target || target.disabled) return;
    const action = target.dataset.diAction;
    if (action === "close") {
      close();
      return;
    }
    const current = getCurrent();
    if (!current?.write) return;
    const { item, on, kind, control, value } = current;
    if (action === "power") {
      context.setState(item, kind === "cover" ? { on: !on, value: on ? 0 : 100 } : { on: !on });
    } else if (
      control === "climate" &&
      on &&
      value !== null &&
      (action === "minus" || action === "plus")
    ) {
      context.setState(item, {
        on: true,
        value: Math.max(16, Math.min(30, value + (action === "plus" ? 1 : -1))),
      });
    }
    sync();
  });
  slider.addEventListener("input", () => {
    amount.textContent = slider.value + "%";
  });
  slider.addEventListener("change", () => {
    const current = getCurrent();
    if (!current?.write || slider.disabled || ui.rangeWrap.hidden) return;
    const value = Number(slider.value);
    context.setState(current.item, { on: value > 0, value });
    sync();
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    const trigger = context?.trigger;
    context = null;
    if (trigger?.isConnected && typeof trigger.focus === "function")
      trigger.focus({ preventScroll: true });
  });
}
function sync() {
  if (!ui?.dialog.open || !context) return;
  const current = getCurrent();
  if (!current) return;
  const { item, kind, control, on, value, write, motion } = current;
  const { name, place } = caption(item);
  ui.title.textContent = name;
  ui.eyebrow.textContent = pretty(item.displayKind || kind);
  ui.location.textContent = place;
  ui.location.hidden = !place;
  ui.toggle.hidden = !write;
  ui.toggle.setAttribute("aria-checked", String(on));
  ui.toggle.setAttribute("aria-label", name + "开关");
  ui.status.textContent = write
    ? kind === "cover"
      ? value === null
        ? on
          ? "已打开"
          : "已关闭"
        : value + "%"
      : on
        ? "已开启"
        : "已关闭"
    : readOnly(item);
  if (write && kind === "cover" && motion)
    ui.status.textContent =
      (motion === "opening" ? "正在打开" : "正在关闭") + " · " + ui.status.textContent;
  ui.climate.hidden = !write || control !== "climate";
  ui.temp.textContent = value === null ? "—" : value + "°C";
  ui.minus.disabled = !on || value === null || value <= 16;
  ui.plus.disabled = !on || value === null || value >= 30;
  ui.minus.setAttribute("aria-label", name + "降低温度");
  ui.plus.setAttribute("aria-label", name + "升高温度");
  const dimmer = control === "light" && item.dimmable !== false && item.fixture?.dimmable !== false;
  ui.rangeWrap.hidden = !write || !(dimmer || control === "cover");
  const rangeName = kind === "cover" ? "开度" : "亮度";
  ui.rangeLabel.textContent = rangeName;
  ui.slider.setAttribute("aria-label", name + rangeName);
  ui.slider.min = "0";
  ui.slider.disabled = kind === "light" && !on;
  ui.slider.value = String(value ?? ui.slider.min);
  ui.amount.textContent = value === null ? "—" : value + "%";
}
function close() {
  if (ui?.dialog.open) ui.dialog.close();
}
function open(options) {
  const items = Array.isArray(options?.items) ? options.items.filter(Boolean) : [];
  if (!items.length) {
    close();
    return false;
  }
  setup();
  context = { ...options, items, trigger: options.trigger || document.activeElement };
  selected = 0;
  ui.choice.hidden = items.length < 2;
  ui.select.replaceChildren(
    ...items.map((item, i) => {
      const { name, place } = caption(item),
        opt = element("option");
      opt.value = String(i);
      opt.textContent = i + 1 + " · " + name + (place ? " · " + place : "");
      return opt;
    }),
  );
  ui.select.value = "0";
  if (!ui.dialog.open) ui.dialog.showModal();
  sync();
  const first = !ui.choice.hidden ? ui.select : !ui.toggle.hidden ? ui.toggle : ui.dismiss;
  first.focus({ preventScroll: true });
  return true;
}
export { open, sync, close };
