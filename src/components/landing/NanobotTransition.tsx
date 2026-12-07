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
const HOLD_VH = 0.6       // extra scroll, in screen heights, with the text held still while it finishes appearing
const TEXT_FROM = 1.38    // scroll (screen heights) at which the first piece of text starts to appear
const TEXT_TO = TRAVEL_VH + 0.4   // scroll at which all of it is in

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const ease = (t: number) => 1 - Math.pow(1 - t, 3)
const noise = (a: number, b: number, c: number) => { const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return n - Math.floor(n) }

/** Gives every piece of the text its turn. Which words share a line depends on the window width. */
function numberTurns(root: HTMLElement) {
  let turn = 0, top = -Infinity
  for (const word of root.querySelectorAll<HTMLElement>('.lp-words span')) {
    // Half-risen words can differ by a few pixels; a real new line is much further down.
    if (word.offsetTop - top > word.offsetHeight / 2) { turn++; top = word.offsetTop }
    word.style.setProperty('--i', String(turn))
  }
  for (const part of root.querySelectorAll<HTMLElement>('.lp-split-text > *')) part.style.setProperty('--i', String(++turn))
  root.style.setProperty('--turns', String(turn + 1))
}

const CSS = `
.nb { position: relative; margin-top: -68px; height: ${(1 + TRAVEL_VH + HOLD_VH) * 100}vh; }
.nb-pin { position: sticky; top: 0; height: 100vh; overflow: hidden; }
.nb-canvas { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 5; pointer-events: none; }
.nb[data-done="true"] .nb-canvas { -webkit-mask-image: linear-gradient(#000 80%, transparent); mask-image: linear-gradient(#000 80%, transparent); }
.nb[data-done="true"] .nb-first { visibility: hidden; }
.nb-next { position: relative; z-index: 6; margin-top: -${(1 + HOLD_VH) * 100}vh; }
.nb-hold { position: sticky; top: 0; }
.nb-room { height: ${HOLD_VH * 100}vh; }
.nb[data-covered="true"] + .nb-next { pointer-events: auto; }
.nb[data-on="true"] + .nb-next[data-hidden="true"] { pointer-events: none; }
.lp .nb-next .lp-problem { background: transparent; }

/* The text after the swarm appears with the scroll position, never on a timer: label, the statement line by line,
   then the paragraph and list. --r (0 to 1) is how far the scroll is through that stretch; --i is each piece's turn. */
.lp .nb[data-on="true"] + .nb-next .lp-eyebrow,
.lp .nb[data-on="true"] + .nb-next .lp-words span,
.lp .nb[data-on="true"] + .nb-next .lp-split-text > * { --a: clamp(0, calc((var(--r, 0) * (var(--turns, 8) + 1) - var(--i, 0)) / 1.5), 1); position: relative; opacity: var(--a); top: calc((1 - var(--a)) * 16px); filter: blur(calc((1 - var(--a)) * 7px)); transition: opacity .18s linear, top .18s linear, filter .18s linear; }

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
  .nb-hold { position: static; }
  .nb-room { display: none; }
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
    let w = 0, h = 0, dpr = 1, raf = 0, shown = -1, revealed = -1, last = performance.now()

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
      revealed = -1 // line breaks may have moved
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
      const scrolled = -el.getBoundingClientRect().top / window.innerHeight
      // Read straight from the scroll position, so it is right after jumps, fast flicks and mid-page loads.
      const r = clamp((scrolled - TEXT_FROM) / (TEXT_TO - TEXT_FROM))
      if (r !== revealed) {
        revealed = r
        numberTurns(nx)
        nx.style.setProperty('--r', r.toFixed(3))
        nx.dataset['hidden'] = String(r === 0)
      }
      const target = clamp(scrolled / TRAVEL_VH)
      let p = shown < 0 ? target : shown + (target - shown) * (1 - Math.exp(-dt / 90))
      if (Math.abs(target - p) < 0.0005) p = target
      if (p === shown) return
      shown = p
      draw(p)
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
    <div className="nb-next" ref={after}><div className="nb-hold">{next}</div><div className="nb-room" aria-hidden="true" /></div>
  </>
}
