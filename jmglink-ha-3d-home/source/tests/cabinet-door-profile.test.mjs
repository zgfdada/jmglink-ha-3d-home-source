import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { transformSync } from "esbuild";
import * as THREE from "three";

const component = new URL("../apps/web/src/components/cabinet-door-profile.jsx", import.meta.url);
const jsx = transformSync(await readFile(component, "utf8"), { loader: "jsx", format: "cjs" }).code;
let cleanup;
const react = {
  useMemo: fn => fn(), useEffect: fn => { cleanup = fn(); },
  createElement: (type, props, ...children) => ({ type, props, children }),
};
const mod = { exports: {} };
new Function("require", "module", "exports", jsx)(name => name === "three" ? THREE : { a: react }, mod, mod.exports);
const { default: CabinetDoorProfile, createCabinetDoorProfileGeometry } = mod.exports;

test("single and moulded fronts have an open field, bevelled faces and one draw per panel at drawer/door sizes", () => {
  for (const [width, height] of [[0.025,0.04], [0.6,0.16], [0.39,2.05], [1.2,0.9]]) {
    const counts = [];
    for (const motif of ["shaker","moulded"]) {
      const geometry = createCabinetDoorProfileGeometry(width, height, motif);
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      assert.ok(min.x > -width / 2 && max.x < width / 2);
      assert.ok(min.y > -height / 2 && max.y < height / 2);
      assert.ok(min.z >= -0.008 && max.z <= 0 && min.z < max.z);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
      assert.equal(new THREE.Raycaster(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0,0,1)).intersectObject(mesh).length, 0);
      const pos = geometry.attributes.position, normal = geometry.attributes.normal;
      assert.ok(normal.array.every(Number.isFinite));
      assert.ok(geometry.attributes.uv.array.every(x => x >= 0 && x <= 1));
      assert.ok(Array.from(normal.array).some((z,i) => i % 3 === 2 && z < -0.99));
      assert.ok(Array.from(normal.array).some((z,i) => i % 3 === 2 && z > -0.99 && z < -0.05));
      counts.push(pos.count);
      assert.ok(pos.count <= 320);
      geometry.dispose();
      mesh.material.dispose();
    }
    assert.ok(counts[1] > counts[0]);
  }
  assert.equal(createCabinetDoorProfileGeometry(1, 1, "slab"), null);
  assert.equal(createCabinetDoorProfileGeometry(0, 1, "shaker"), null);
});

test("local -Z faces project out of each rotated segment, with the selected finish and explicit geometry disposal", () => {
  const materialProps = {color: "#c69483", roughness: 0.62, clearcoat: 0.1};
  for (const [dx,dz] of [[1,0], [0,1], [-1,0], [0,-1], [0.7,-0.2]]) {
    const rotation = [0,-Math.atan2(dz,dx),0];
    const position = [0.15,0.22,-0.011];
    const node = CabinetDoorProfile({ motif: "shaker", width: 0.4, height: 0.8, rotation, position, materialProps });
    assert.equal(node.type, "mesh");
    assert.deepEqual(node.props.rotation, rotation);
    assert.deepEqual(node.props.position, position);
    assert.deepEqual(node.children[1].props, materialProps);
    const normal = new THREE.Vector3(0,0,-1).applyEuler(new THREE.Euler(...rotation));
    assert.ok(normal.distanceTo(new THREE.Vector3(dz,0,-dx).normalize()) < 1e-8);
    let disposed = false;
    node.children[0].props.object.addEventListener("dispose", () => { disposed = true; });
    cleanup();
    assert.ok(disposed);
  }
});
