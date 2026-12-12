import assert from "node:assert/strict";
import test from "node:test";
import { bindPhoneLayout } from "../apps/web/src/app/plan2d/phone-layout.js";

test("手机旋转时复用项目、楼层和缩放控件，回桌面后恢复原位置和焦点", () => {
  const body = { dataset: {} };
  const nodes = {};
  const doc = { body, querySelector: key => nodes[key] };
  function group(key, children) {
    const node = {
      children: [],
      insertBefore(item, ref) {
        if (doc.activeElement === item) doc.activeElement = body;
        if (item.parent)
          item.parent.children.splice(item.parent.children.indexOf(item), 1);
        const index = ref ? this.children.indexOf(ref) : this.children.length;
        assert.ok(index >= 0);
        this.children.splice(index, 0, item);
        item.parent = this;
      },
      prepend(item) { this.insertBefore(item, this.children[0]); },
      append(item) { this.insertBefore(item, null); },
    };
    nodes[key] = node;
    for (const name of children) {
      nodes[name] = { name, focus() { doc.activeElement = this; } };
      node.append(nodes[name]);
    }
    return () => node.children.map(child => child.name).join(" ");
  }
  const header = group(".topinner", [".brand", ".topactions"]);
  const card = group(".cardbar", [".floor-title", ".scope-index"]);
  const map = group("#board", ["#map", ".nav-tools", ".scale"]);
  const key = group(".device-key", [".key-scope", ".key-types"]);
  const media = () => ({
    matches: false,
    addEventListener(type, cb) { this[type] = cb; },
    set(value) { this.matches = value; this.change(); },
  });
  const mobile = media(), landscape = media();
  const frameElement = { toggleAttribute(name, on) { this[name] = on; } };
  const scope = nodes[".scope-index"];
  scope.focus();
  bindPhoneLayout(doc, { frameElement, matchMedia: () => landscape }, mobile);
  for (let i = 0; i < 2; i++) {
    mobile.set(true);
    assert.equal(body.dataset.phone, "stack");
    assert.equal(frameElement["data-plan-phone"], true);
    assert.equal(card(), ".scope-index");
    landscape.set(true);
    assert.equal(body.dataset.phone, "wide");
    assert.equal(header(), ".brand .floor-title .scope-index .topactions");
    assert.equal(key(), ".key-scope .key-types .nav-tools");
    assert.equal(map(), "#map .scale");
    assert.equal(doc.activeElement, scope);
    landscape.set(false);
    assert.equal(map(), "#map .nav-tools .scale");
    mobile.set(false);
    assert.equal(body.dataset.phone, undefined);
    assert.equal(frameElement["data-plan-phone"], false);
    assert.equal(header(), ".brand .topactions");
    assert.equal(key(), ".key-scope .key-types");
    assert.equal(card(), ".floor-title .scope-index");
    assert.equal(doc.activeElement, scope);
  }
});
