/** Where to put the walkthrough card so it stays on screen and, when there is room, off the thing it points at. */
export type Rect = { top: number; left: number; width: number; height: number }
type Size = { width: number; height: number }

const GAP = 16
const EDGE = 12
const BOTTOM = 56 // the demo banner
const TOP = 76 // the app header

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), Math.max(min, max))

const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top))

export function placeCard(target: Rect | null, card: Size, view: Size): { top: number; left: number } {
  const minLeft = EDGE, maxLeft = view.width - card.width - EDGE
  const minTop = EDGE, maxTop = view.height - card.height - BOTTOM
  const corner = { left: Math.max(minLeft, maxLeft), top: Math.max(minTop, maxTop) }
  if (!target) return corner
  const x = clamp(target.left, minLeft, maxLeft), y = clamp(target.top, TOP, maxTop)
  const right = target.left + target.width + GAP, left = target.left - card.width - GAP
  const below = target.top + target.height + GAP, above = target.top - card.height - GAP
  // Beside, below or above the target, whichever fits first.
  if (right <= maxLeft) return { left: right, top: y }
  if (left >= minLeft) return { left, top: y }
  if (below <= maxTop) return { left: x, top: below }
  if (above >= minTop) return { left: x, top: above }
  // No clear space: stay in the bottom corner (so a tall target keeps its top visible) unless another hides far less of it.
  const hidden = (p: { top: number; left: number }) => overlap(target, { ...p, ...card })
  const others = [{ left: minLeft, top: corner.top }, { left: corner.left, top: Math.min(TOP, corner.top) }, { left: minLeft, top: Math.min(TOP, corner.top) }]
  return others.reduce((best, p) => hidden(p) < hidden(best) * 0.6 ? p : best, corner)
}
