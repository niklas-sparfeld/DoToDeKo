// Four tiles per hexadecimal digit. A compact layout may use only the
// beginning of a larger validated mask. Bound reads by playable tile count.
export function discovered(mask, tile, tiles) {
  if (typeof mask !== 'string' || mask.length < Math.ceil(tiles / 4)) return false
  if (!Number.isInteger(tile) || tile < 0 || tile >= tiles) return false
  return (parseInt(mask[tile >> 2], 16) >> (tile & 3) & 1) === 1
}

// Trace between tile centres. A blocking tile is visible itself. At an
// exact corner either adjacent trunk blocks the ray, just as for movement.
export function traceVisible(cx, cy, a, b, blocked) {
  const dx = Math.abs(a - cx), dy = Math.abs(b - cy)
  const sx = Math.sign(a - cx), sy = Math.sign(b - cy)
  let ix = 0, iy = 0
  while (ix < dx || iy < dy) {
    const cross = (2 * ix + 1) * dy - (2 * iy + 1) * dx
    if (!cross && (blocked(cx + sx, cy) || blocked(cx, cy + sy))) return false
    if (cross <= 0) { ix++; cx += sx }
    if (cross >= 0) { iy++; cy += sy }
    if ((ix < dx || iy < dy) && blocked(cx, cy)) return false
  }
  return true
}
