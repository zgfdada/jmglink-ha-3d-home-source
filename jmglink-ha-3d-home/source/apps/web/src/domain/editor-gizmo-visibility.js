import { Matrix4, Raycaster, Vector3 } from "three";

// The gizmo draws over its own model. Cast through the model anchor to decide
// whether a wall hides it, using the same solid meshes marked for pointer picks.
export function createEditorGizmoVisibility() {
  const raycaster = new Raycaster();
  const projected = new Vector3();
  const offset = new Vector3();
  const hits = [];
  const lastPivot = new Vector3();
  const lastView = new Matrix4();
  const lastProjection = new Matrix4();
  const lastWallTransform = new Matrix4();
  let lastRoot, lastRevision, lastLayerMask, visible;

  function wallIntersects(node, insideSolid) {
    if (!node.visible || node.userData.editorWallResizeHandle) return false;
    const solid = insideSolid || node.userData.editorWallOccluder === true;
    if (solid && node.isMesh && node.layers.test(raycaster.layers)) {
      hits.length = 0;
      node.raycast(raycaster, hits);
      for (const hit of hits) {
        const material = Array.isArray(node.material) ? node.material[hit.face.materialIndex] : node.material;
        if (material?.visible && !(material.transparent && material.opacity === 0)) return true;
      }
    }
    for (const child of node.children) {
      if (wallIntersects(child, solid)) return true;
    }
    return false;
  }

  return function isPivotVisible(camera, pivot, wallRoot, revision) {
    if (!wallRoot) {
      lastRoot = null;
      return true;
    }
    camera.updateWorldMatrix(true, false);
    wallRoot.updateWorldMatrix(true, false);
    if (wallRoot === lastRoot && revision === lastRevision && camera.layers.mask === lastLayerMask &&
        pivot.equals(lastPivot) && camera.matrixWorld.equals(lastView) &&
        camera.projectionMatrix.equals(lastProjection) && wallRoot.matrixWorld.equals(lastWallTransform)) return visible;

    lastRoot = wallRoot;
    lastRevision = revision;
    lastLayerMask = camera.layers.mask;
    lastPivot.copy(pivot);
    lastView.copy(camera.matrixWorld);
    lastProjection.copy(camera.projectionMatrix);
    lastWallTransform.copy(wallRoot.matrixWorld);

    projected.copy(pivot).project(camera);
    raycaster.setFromCamera(projected, camera);
    raycaster.layers.mask = camera.layers.mask;
    const { origin, direction } = raycaster.ray;
    raycaster.near = Math.max(0, projected.setZ(-1).unproject(camera).sub(origin).dot(direction));
    raycaster.far = offset.subVectors(pivot, origin).dot(direction) - 1e-5;
    wallRoot.updateWorldMatrix(false, true);
    visible = raycaster.far >= raycaster.near && !wallIntersects(wallRoot, false);
    return visible;
  };
}
