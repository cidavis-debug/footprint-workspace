import { useEffect, useRef, type ReactNode } from 'react'
import ceramic from '../../../design-references/images/ceramic.png'

/*
 * Nanobot transition: 10px squares swarm up from the bottom while the visitor scrolls, flash orange,
 * then settle into pieces of the site's own background texture. The next section rises over it.
 */

// The surface the squares build. To use another texture, change these four values.
const TEXTURE = ceramic                       // any imported image, or a /public path such as '/textures/slate.jpg'
const TILE_WIDTH = 1000                       // px, same as the CSS background-size
const WASH = 'rgba(255, 255, 255, 0.48)'      // colour laid over the texture, same as the CSS gradient
const BASE = '#e6e8eb'

const SIZE = 10           // square size in px
const TRAVEL_VH = 1.7     // scroll distance of the whole effect, in screen heights
const FRONT = 0.72        // share of the scroll the swarm front takes to cross the screen
const LIFE = 0.2          // share of the scroll one square takes to fly in and settle
const SETTLED = FRONT + LIFE + 0.005   // every square has landed: the text may start
const UNSETTLED = 0.86    // scrolled back this far: hide the text again (lower than SETTLED so it does not flicker)
const LINE_GAP = 0.7      // seconds between one line of the statement starting to appear and the next

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const ease = (t: number) => 1 - Math.pow(1 - t, 3)
const noise = (a: number, b: number, c: number) => { const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return n - Math.floor(n) }

/** Tells each word which visual line it is on (it depends on the window width), so a line appears as one piece. */
function numberLines(root: HTMLElement) {
  let line = -1, top = -Infinity
  for (const word of root.querySelectorAll<HTMLElement>('.lp-words span')) {
    // Half-risen words can differ by a few pixels; a real new line is much further down.
    if (word.offsetTop - top > word.offsetHeight / 2) { line++; top = word.offsetTop }
    word.style.setProperty('--line', String(line))
  }
  root.style.setProperty('--lines', String(line + 1))
}

const CSS = `
.nb { position: relative; margin-top: -68px; height: ${(1 + TRAVEL_VH) * 100}vh; }
.nb-pin { position: sticky; top: 0; height: 100vh; overflow: hidden; }
.nb-canvas { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 5; pointer-events: none; }
.nb[data-done="true"] .nb-canvas { -webkit-mask-image: linear-gradient(#000 80%, transparent); mask-image: linear-gradient(#000 80%, transparent); }
.nb[data-done="true"] .nb-first { visibility: hidden; }
.nb-next { position: relative; z-index: 6; margin-top: -100vh; }
.nb[data-covered="true"] + .nb-next { pointer-events: auto; }
.nb[data-on="true"] + .nb-next[data-hidden="true"] { pointer-events: none; }
.lp .nb-next > .lp-problem { background: transparent; }

/* The text after the swarm: hidden until the squares have landed, then revealed on a clock, not by the scroll:
   label, then the statement one line at a time, then the paragraph and list. Scrolling back up hides it again. */
.lp .nb[data-on="true"] + .nb-next .lp-eyebrow,
.lp .nb[data-on="true"] + .nb-next .lp-words span,
.lp .nb[data-on="true"] + .nb-next .lp-split-text > * { position: relative; opacity: 0; top: 16px; filter: blur(8px); transition: opacity .25s ease, top .25s ease, filter .25s ease; }
.lp .nb[data-on="true"] + .nb-next[data-settled="true"] .lp-eyebrow,
.lp .nb[data-on="true"] + .nb-next[data-settled="true"] .lp-words span,
.lp .nb[data-on="true"] + .nb-next[data-settled="true"] .lp-split-text > * { opacity: 1; top: 0; filter: blur(0); transition: opacity 1.1s cubic-bezier(.33, 0, .2, 1) var(--at), top 1.1s cubic-bezier(.22, .61, .36, 1) var(--at), filter 1.1s cubic-bezier(.33, 0, .2, 1) var(--at); }
.lp .nb-next .lp-eyebrow { --at: .25s; }
.lp .nb-next .lp-words span { --at: calc(.7s + var(--line, 0) * ${LINE_GAP}s); }
.lp .nb-next .lp-split-text > * { --at: calc(1s + var(--lines, 5) * ${LINE_GAP}s); }
.lp .nb-next .lp-split-text > * + * { --at: calc(1.5s + var(--lines, 5) * ${LINE_GAP}s); }

/* hero: the whole puzzle, standing still beside the copy */
.lp .nb-first .lp-hero { height: 100vh; margin: 0; --text: 1; }
.lp .nb-first .lp-hero-sticky { position: relative; height: 100%; }
.lp .nb-first .lp-puzzle { position: absolute; inset: 68px var(--pad) 0 auto; width: 48%; display: flex; align-items: center; justify-content: center; transform: none; -webkit-mask-image: none; mask-image: none; container-type: size; }
.lp .nb-first .lp-puzzle-box { position: relative; left: auto; top: auto; width: min(100cqw, 94cqh); height: auto; aspect-ratio: 1; transform: none; }
.lp .nb-first .lp-hero-copy { max-width: min(600px, 46%); }

/* small screens and reduced motion: a plain stacked page */
@media (max-width: 899px), (max-height: 619px), (prefers-reduced-motion: reduce) {
  .nb { height: auto; }
  .nb-pin { position: relative; height: auto; }
  .nb-canvas { display: none; }
  .nb-next { margin-top: 0; }
  .lp .nb-first .lp-hero { height: auto; min-height: 100vh; }
}
@media (max-width: 899px) {
  .lp .nb-first .lp-hero-sticky { height: auto; display: flex; flex-direction: column; }
  .lp .nb-first .lp-hero-inner { height: auto; padding-top: 88px; }
  .lp .nb-first .lp-puzzle { order: 2; position: static; width: 100%; display: block; padding: 8px 12px 32px; container-type: normal; }
  .lp .nb-first .lp-puzzle-box { width: min(100%, 460px); margin-inline: auto; }
  .lp .nb-first .lp-hero-copy { max-width: none; }
  .lp .nb-first .lp-scrollcue { display: none; }
}
`

const MOTION_OK = '(min-width: 900px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)'

export function NanobotTransition({ first, next }: { first: ReactNode; next: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null)
  const after = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = outer.current, nx = after.current, cv = canvas.current
    const g = cv?.getContext('2d')
    if (!el || !nx || !cv || !g || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(MOTION_OK)
    const image = new Image()
    const surface = document.createElement('canvas') // the finished background, drawn once per size
    let tiles: { x: number; y: number; at: number; dx: number; dy: number }[] = []
    let w = 0, h = 0, dpr = 1, raf = 0, shown = -1, last = performance.now()

    const build = () => {
      w = cv.clientWidth; h = cv.clientHeight; dpr = Math.min(window.devicePixelRatio || 1, 2)
      if (!w || !h) return
      cv.width = surface.width = Math.round(w * dpr); cv.height = surface.height = Math.round(h * dpr)
      const s = surface.getContext('2d')!
      s.scale(dpr, dpr)
      s.fillStyle = BASE; s.fillRect(0, 0, w, h)
      if (image.naturalWidth) {
        const th = TILE_WIDTH * image.naturalHeight / image.naturalWidth
        const left = ((w - TILE_WIDTH) / 2) % TILE_WIDTH - TILE_WIDTH // matches "top center"
        for (let x = left; x < w; x += TILE_WIDTH) for (let y = 0; y < h; y += th) s.drawImage(image, x, y, TILE_WIDTH, th)
      }
      s.fillStyle = WASH; s.fillRect(0, 0, w, h)

      tiles = []
      const cols = Math.ceil(w / SIZE), rows = Math.ceil(h / SIZE)
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1), up = 1 - r / (rows - 1)
        // an organic front: two slow waves plus a little grain
        const wave = 0.11 * Math.sin(u * 7.1 + 0.6) + 0.06 * Math.sin(u * 17.3 + r * 0.05)
        const grain = noise(c, r, 1)
        const at = Math.max(0, up * 0.86 + wave + 0.16 + grain * grain * 0.16) / 1.35
        tiles.push({ x: c * SIZE, y: r * SIZE, at: at * FRONT, dx: (noise(c, r, 2) - 0.5) * 70, dy: 40 + noise(c, r, 3) * 90 })
      }
      shown = -1
    }

    const piece = (x: number, y: number, dx: number, dy: number, size: number) =>
      g.drawImage(surface, x * dpr, y * dpr, SIZE * dpr, SIZE * dpr, dx, dy, size, size)

    const draw = (p: number) => {
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, cv.width, cv.height)
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      for (const q of tiles) {
        const t = (p - q.at) / LIFE
        if (t <= 0) continue
        if (t >= 1) { g.globalAlpha = 1; piece(q.x, q.y, q.x, q.y, SIZE + 0.6); continue }
        const e = ease(t)
        const size = SIZE * (0.35 + 0.65 * e)
        const x = q.x + (SIZE - size) / 2 + q.dx * (1 - e), y = q.y + (SIZE - size) / 2 + q.dy * (1 - e)
        g.globalAlpha = Math.min(1, t * 3)
        piece(q.x, q.y, x, y, size)
        g.globalAlpha *= clamp((1 - t) / 0.55)       // orange while flying, fades into the texture
        g.fillStyle = '#ff5e00'
        g.fillRect(x, y, size, size)
      }
      g.globalAlpha = 1
    }

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(64, now - last); last = now
      const on = query.matches
      el.dataset['on'] = String(on)
      if (!on || !tiles.length) return
      const target = clamp(-el.getBoundingClientRect().top / (window.innerHeight * TRAVEL_VH))
      let p = shown < 0 ? target : shown + (target - shown) * (1 - Math.exp(-dt / 90))
      if (Math.abs(target - p) < 0.0005) p = target
      if (p === shown) return
      shown = p
      draw(p)
      const settled = p >= SETTLED || (nx.dataset['settled'] === 'true' && p > UNSETTLED)
      if (settled && nx.dataset['settled'] !== 'true') numberLines(nx)
      nx.dataset['settled'] = String(settled)
      nx.dataset['hidden'] = String(!settled)
      el.dataset['done'] = String(p >= 0.999)
      el.dataset['covered'] = String(p > 0.15)
      // no clicking hero buttons through the swarm
      const hero = el.querySelector<HTMLElement>('.nb-first')
      if (hero) hero.style.pointerEvents = p > 0.15 ? 'none' : ''
    }

    const rebuild = () => { build(); }
    image.onload = rebuild
    image.src = TEXTURE
    build()
    raf = requestAnimationFrame(frame)
    window.addEventListener('resize', rebuild)
    query.addEventListener?.('change', rebuild)
    return () => {
      cancelAnimationFrame(raf)
      image.onload = null
      window.removeEventListener('resize', rebuild)
      query.removeEventListener?.('change', rebuild)
    }
  }, [])

  return <>
    <style>{CSS}</style>
    <div className="nb" ref={outer}>
      <div className="nb-pin">
        <div className="nb-first">{first}</div>
        <canvas className="nb-canvas" ref={canvas} aria-hidden="true" />
      </div>
    </div>
    <div className="nb-next" ref={after}>{next}</div>
  </>
}
