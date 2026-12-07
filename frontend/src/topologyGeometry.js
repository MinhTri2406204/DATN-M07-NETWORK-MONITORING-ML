// Intersect a parallel traffic line with the hub circle and rectangular device.
export function topologyEdgePath(node, center, radius, width, height, offset = 0, reverse = false) {
  const dx = node.x - center.x;
  const dy = node.y - center.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const px = -uy * offset;
  const py = ux * offset;
  const hubDistance = Math.sqrt(Math.max(0, radius * radius - offset * offset));
  const nodeDistance = Math.min(
    ux ? (width / 2 + Math.sign(ux) * px) / Math.abs(ux) : Infinity,
    uy ? (height / 2 + Math.sign(uy) * py) / Math.abs(uy) : Infinity,
  ) + 3;
  const start = { x: center.x + ux * hubDistance + px, y: center.y + uy * hubDistance + py };
  const end = { x: node.x - ux * nodeDistance + px, y: node.y - uy * nodeDistance + py };
  return reverse
    ? `M ${end.x} ${end.y} L ${start.x} ${start.y}`
    : `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
}
