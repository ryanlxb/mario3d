// Perspective projection bookkeeping for the render camera.
//
// Pure module (no three.js import) so the resize contract can be unit-tested
// from Node: changing `aspect` without calling `updateProjectionMatrix()` leaves
// the projection stale, which stretches everything on window resize.

export function viewportAspect(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 1;
  }
  return width / height;
}

// Applies a viewport size to any camera-like object exposing `aspect` and
// `updateProjectionMatrix()`. Returns the aspect that was applied.
export function applyViewport(camera, width, height) {
  const aspect = viewportAspect(width, height);
  camera.aspect = aspect;
  // MUST be called after every aspect change or the projection stays stale.
  camera.updateProjectionMatrix();
  return aspect;
}

// The horizontal scale term of a vertical-FOV perspective projection. Tests use
// it to prove the projection matrix actually reflects the current aspect.
export function projectionXScale(aspect, fovDegrees) {
  const tanHalf = Math.tan((fovDegrees * Math.PI) / 360);
  return 1 / (aspect * tanHalf);
}

// Inverse: recovers the aspect actually baked into a camera's projection
// matrix. Unlike reading `camera.aspect`, this goes stale if
// updateProjectionMatrix() was forgotten, which is exactly the resize bug.
export function projectionAspect(camera) {
  const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
  const m00 = camera.projectionMatrix.elements[0];
  if (!Number.isFinite(m00) || m00 === 0) return 1;
  return 1 / (m00 * tanHalf);
}
