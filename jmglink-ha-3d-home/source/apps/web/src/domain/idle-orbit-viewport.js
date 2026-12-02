const fullViewport = Object.freeze({ left: 0, right: 0, top: 0, bottom: 0 });

// Rectangles use the same CSS pixel coordinates as getBoundingClientRect().
export function idleOrbitInsets(view, panels) {
  const visible = panels.filter(rect =>
    rect.right > rect.left && rect.bottom > rect.top &&
    rect.left < view.right && rect.right > view.left &&
    rect.top < view.bottom && rect.bottom > view.top);
  if (!visible.length || view.width <= 0 || view.height <= 0) return fullViewport;

  // A sidebar docked on the left can span the top on a narrow screen.
  // Choose the largest clear strip based on the actual shape after CSS layout.
  const cut = {
    left: Math.min(view.width, Math.max(...visible.map(r => r.right)) - view.left),
    right: Math.min(view.width, view.right - Math.min(...visible.map(r => r.left))),
    top: Math.min(view.height, Math.max(...visible.map(r => r.bottom)) - view.top),
    bottom: Math.min(view.height, view.bottom - Math.min(...visible.map(r => r.top))),
  };
  const remaining = {
    left: (view.width - cut.left) * view.height,
    right: (view.width - cut.right) * view.height,
    top: (view.height - cut.top) * view.width,
    bottom: (view.height - cut.bottom) * view.width,
  };
  const edge = Object.keys(remaining).reduce((best, key) => remaining[key] > remaining[best] ? key : best);
  return { ...fullViewport, [edge]: cut[edge] };
}
