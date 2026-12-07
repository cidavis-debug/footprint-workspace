import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { AlertTriangle, ArrowRight, ArrowUpRight, FileText, FolderOpen, RotateCcw } from 'lucide-react'
import { Header, Mark, Plane, Reveal, Stage, WordReveal, nav, useInView, useOpenApp, v, type OpenHandler } from './shared'
import { NanobotTransition } from './NanobotTransition'

/* ---------- 1. hero: the whole puzzle beside the copy ---------- */

// Prepared puzzle: the ceramic board without its centre mark, plus a hi-res Footprint mark laid over the centre piece
// (same placement as the title slide of the investor deck). The mark is a separate layer so it stays crisp.
const PUZZLE_SRC = '/puzzle/puzzle-base.webp'
const PUZZLE_MARK_SRC = '/puzzle/puzzle-foot.png'

function Hero({ onOpen }: { onOpen: OpenHandler }) {
  return <section className="lp-hero">
    <div className="lp-hero-sticky">
      <div className="lp-puzzle">
        <div className="lp-puzzle-box">
          <img className="lp-puzzle-base" src={PUZZLE_SRC} alt="" width={1254} height={1254} decoding="async" fetchPriority="high" draggable={false} aria-hidden="true" />
          <img className="lp-puzzle-mark" src={PUZZLE_MARK_SRC} alt="" decoding="async" draggable={false} aria-hidden="true" />
        </div>
      </div>
      <div className="lp-inner lp-hero-inner">
        <div className="lp-hero-copy">
          <p className="lp-mono lp-eyebrow">Robotics and hardware engineering teams</p>
          <h1 className="lp-h1">The future, <span>built together.</span></h1>
          <p className="lp-lead">Put your requirements, design reviews, BOMs and notes in one workspace. Ask questions with cited sources, and Footprint flags where your files disagree, before it turns into a redesign.</p>
          <div className="lp-actions">
            <Link to="/app" className="lp-btn lp-btn-primary lp-btn-lg" onClick={onOpen}>Open Footprint AI <ArrowRight size={18} aria-hidden="true" /></Link>
            <Link to="/demo" className="lp-btn lp-btn-ghost lp-btn-lg">Try a demo</Link>
            <Link to="/how-it-works" className="lp-btn lp-btn-ghost lp-btn-lg">See how it works</Link>
          </div>
          <ul className="lp-trio">
            <li><FolderOpen size={18} aria-hidden="true" /> Upload your files</li>
            <li><FileText size={18} aria-hidden="true" /> Ask with citations</li>
            <li><AlertTriangle size={18} aria-hidden="true" /> Catch conflicts</li>
          </ul>
        </div>
      </div>
      <p className="lp-scrollcue lp-mono" aria-hidden="true">Scroll to open</p>
    </div>
  </section>
}

/* ---------- 2. problem: typographic statement ---------- */

const hiding = [
  { n: '01', t: 'Drawings and CAD exports', d: 'Where a dimension or interface is actually defined.' },
  { n: '02', t: 'Requirements', d: 'What the design is obliged to satisfy, and from which revision.' },
  { n: '03', t: 'Test reports', d: 'What was measured, under which conditions.' },
  { n: '04', t: 'Review notes', d: 'Why a decision was made, and who agreed to it.' },
] as const

function Problem() {
  return <Stage className="lp-section lp-problem" aria-labelledby="lp-problem-h">
    <div className="lp-inner">
      <p className="lp-mono lp-eyebrow">01 — The problem</p>
      <h2 id="lp-problem-h" className="lp-sr">The problem</h2>
      <WordReveal className="lp-statement" text="The answer exists. It’s spread across drawings, requirements, test reports, and decisions — and teams lose time rebuilding context instead of using it." />
      <div className="lp-split-text">
        <Reveal dir="none"><p className="lp-body">Every hardware program accumulates documents, tickets and threads that each hold part of the truth. Everyone works from a different source of truth, so conflicts surface late and force redesigns.</p></Reveal>
        <Reveal dir="none" className="arc-plate arc-f-steel arc-inset arc-bleed-r lp-rules-slab">
          <ul className="lp-rules">
            {hiding.map(h => <li key={h.n}><div><span className="lp-mono">{h.n}</span><b>{h.t}</b><em>{h.d}</em></div></li>)}
          </ul>
        </Reveal>
      </div>
    </div>
  </Stage>
}

/* ---------- 3. ingest: slate + glass ---------- */

function Ingest() {
  return <Stage className="lp-section lp-dark lp-slate lp-ingest arc-sec arc-wt arc-wb arc-t-l arc-b-r" aria-labelledby="lp-ingest-h">
    <div className="lp-dark-bg" aria-hidden="true" />
    <i className="arc-tiband" aria-hidden="true" />
    <div className="lp-inner">
      <div className="lp-ingest-top">
        <Reveal dir="none" className="lp-ingest-title">
          <p className="lp-mono lp-eyebrow">02 — Superfolders <span className="lp-roadmap">Roadmap</span></p>
          <h2 className="lp-h2" id="lp-ingest-h">Connect it all, <span>keep it in sync.</span></h2>
          <p className="lp-body">Today you upload files and add links to a workspace. Live syncing with the tools below is planned, not built.</p>
        </Reveal>
        <Reveal dir="none" className="lp-lit lp-glass lp-spec">
          <p className="lp-mono lp-spec-title">What superfolders will connect</p>
          <dl>
            <div><dt>Local</dt><dd>Folders, Word, OneNote</dd></div>
            <div><dt>Cloud</dt><dd>Drive, OneDrive, SharePoint</dd></div>
            <div><dt>Teams</dt><dd>Jira, Confluence, Slack, Teams</dd></div>
            <div><dt>Systems</dt><dd>PLM, PDM and ERP</dd></div>
          </dl>
        </Reveal>
      </div>
      <div className="lp-steel lp-steel-dark lp-columns">
        <Reveal dir="none"><b>Workspaces</b><p>One home per program for its sources, questions and alerts. Shared team access is on the roadmap.</p></Reveal>
        <Reveal dir="none"><b>Sub-workspaces</b><p>Break a program into subsystems, several levels deep, without losing the parent context.</p></Reveal>
        <Reveal dir="none"><b>Superfolders <span className="lp-roadmap">Roadmap</span></b><p>Combine a local folder, a Word doc, a OneNote notebook and a Slack channel. Footprint tracks them and stays up to date.</p></Reveal>
      </div>
    </div>
  </Stage>
}

/* ---------- 4. connected intelligence ---------- */

const demoQuestions: { q: string; sources: string[]; a: string; excerpt: string }[] = [
  { q: 'What clearance does the actuator housing need?', sources: ['Interface Drawing · Rev C', 'Assembly Specification · Rev B'],
    a: 'The housing needs 2 mm of radial clearance on all sides. The interface drawing defines it, and the assembly specification repeats it for the installed configuration.',
    excerpt: '“Radial clearance to housing wall: 2 mm minimum, all sides.” — Interface Drawing, section 4.2' },
  { q: 'Which tests cover the thermal limits?', sources: ['Test Report · Run 14', 'Design Review Notes'],
    a: 'Thermal soak runs are documented in the test report, and the pass criteria they were checked against are recorded in the design review notes.',
    excerpt: '“Pass criteria for thermal soak agreed at review; see run table.” — Design Review Notes' },
  { q: 'What changed in the latest revision?', sources: ['Design Review Notes', 'Interface Drawing · Rev C'],
    a: 'The review notes record the bore change requested at the last review, and the interface drawing carries the updated revision marker.',
    excerpt: '“Bore diameter updated following review action 7.” — Design Review Notes' },
]

function Intelligence() {
  const [i, setI] = useState(0)
  const cur = demoQuestions[i]!
  return <Stage className="lp-section lp-intel" aria-labelledby="lp-intel-h">
    <div className="lp-inner">
      <div className="lp-intel-grid">
        <Reveal dir="none" className="lp-intel-left">
          <p className="lp-mono lp-eyebrow">03 — Connected intelligence</p>
          <h2 className="lp-h2" id="lp-intel-h">Ask once. <span>See where it came from.</span></h2>
          <ol className="lp-qlist" aria-label="Example questions">
            {demoQuestions.map((d, n) => <li key={d.q}><button type="button" aria-pressed={n === i} onClick={() => setI(n)}><span className="lp-mono">0{n + 1}</span>{d.q}</button></li>)}
          </ol>
        </Reveal>
        <div className="arc-overlap">
        <i className="arc-plate arc-f-steel arc-slab" aria-hidden="true" />
        <Reveal dir="none" className="lp-lit lp-glass-light lp-answer-panel">
          <div key={i} className="lp-answer-inner" aria-live="polite">
            <p className="lp-mono lp-answer-label">Answer · illustrative example</p>
            <p className="lp-answer-text">{cur.a}</p>
            <div className="lp-cited">
              <p className="lp-mono">Cited sources</p>
              <ul>{cur.sources.map((s, n) => <li key={s}><b className="lp-mono">{n + 1}</b>{s}</li>)}</ul>
            </div>
            <details className="lp-details">
              <summary>Show the supporting excerpt</summary>
              <p>{cur.excerpt}</p>
            </details>
          </div>
        </Reveal>
        </div>
      </div>
    </div>
  </Stage>
}

/* ---------- 5. radar ---------- */

function Radar() {
  const [ref, seen] = useInView<HTMLDivElement>(0.4)
  const [run, setRun] = useState(0)
  const [hover, setHover] = useState<'a' | 'b' | null>(null)
  return <Stage className="lp-section lp-radar arc-sec arc-wt arc-t-r arc-b-l" aria-labelledby="lp-radar-h">
    <div className="arc-bg arc-bg-steel" aria-hidden="true" />
    <div className="lp-inner">
      <div className="lp-radar-head">
        <Reveal dir="none"><p className="lp-mono lp-eyebrow">04 — Engineering Change Radar</p><h2 className="lp-h2" id="lp-radar-h">Two sources. <span>One number that doesn’t match.</span></h2></Reveal>
        <Reveal dir="none" delay={100}><p className="lp-body">When sources disagree, Footprint AI surfaces the difference with the evidence behind it and points to the likely out-of-date source. It does not decide which source is right.</p></Reveal>
      </div>
      <div className="lp-steel lp-measure" ref={ref} key={run} data-shown={seen} data-hover={hover ?? ''}>
        <div className="lp-mrow lp-mrow-a" onPointerEnter={() => setHover('a')} onPointerLeave={() => setHover(null)}>
          <div className="lp-mlabel"><span className="lp-mono"><FileText size={13} aria-hidden="true" /> Interface Drawing · Rev C · §4.2</span><strong>8<small>mm</small></strong></div>
          <div className="lp-mtrack"><i className="lp-mbar" style={v({ '--w': 0.8 })} /></div>
        </div>
        <div className="lp-mrow lp-mrow-b" onPointerEnter={() => setHover('b')} onPointerLeave={() => setHover(null)}>
          <div className="lp-mlabel"><span className="lp-mono"><FileText size={13} aria-hidden="true" /> Assembly Specification · Rev B · §2.1</span><strong>10<small>mm</small></strong></div>
          <div className="lp-mtrack"><i className="lp-mbar" style={v({ '--w': 1 })} /></div>
        </div>
        <div className="lp-mzone" aria-hidden="true"><span className="lp-mono">2 mm</span></div>
        <div className="lp-mscale lp-mono" aria-hidden="true">{[0, 2, 4, 6, 8, 10].map(n => <span key={n}>{n}</span>)}</div>
        <div className="lp-verdict" role="status"><AlertTriangle size={18} aria-hidden="true" /><span><b>Potential conflict — review required.</b> The two sources differ by 2 mm.</span></div>
      </div>
      <div className="lp-radar-foot">
        <div className="lp-expand">
          <details className="lp-details"><summary>What Footprint AI compares</summary><p>Claims (subject, attribute, value, unit and excerpt) are compared across the sources in a workspace, raising possible conflicts, changed constraints, interface mismatches and unsupported assumptions, each with a confidence level and a likely-stale-source hint.</p></details>
          <details className="lp-details"><summary>What your team can do</summary><p>Review the evidence side by side, mark each alert reviewed, resolved or dismissed, and export a report. Nothing is changed in your documents.</p></details>
        </div>
        <button type="button" className="lp-btn lp-btn-ghost" onClick={() => setRun(r => r + 1)}><RotateCcw size={15} aria-hidden="true" /> Replay</button>
      </div>
    </div>
  </Stage>
}

/* ---------- 6. security + conclusion ---------- */

const claims = [
  { n: '01', h: 'Your account.', t: 'Sign-in is required to reach your workspaces, and every request is made as you.' },
  { n: '02', h: 'Your workspace.', t: 'Sources and what is derived from them stay inside your workspace.' },
  { n: '03', h: 'Your sources.', t: 'Answers draw on the active workspace and cite what they used. Remove a source, and its uploaded file, whenever you choose.' },
] as const

function Security({ onOpen }: { onOpen: OpenHandler }) {
  return <Stage className="lp-section lp-dark lp-slate lp-security arc-sec arc-wt arc-t-r arc-pull" aria-labelledby="lp-sec-h">
    <div className="lp-dark-bg" aria-hidden="true" />
    <Plane className="arc-plane-closing" speed={0} />
    <div className="lp-inner">
      <Reveal dir="none"><p className="lp-mono lp-eyebrow">05 — Security</p><h2 className="lp-h2 lp-sec-h2" id="lp-sec-h">Your engineering information <span>stays in your workspace.</span></h2></Reveal>
      <ol className="lp-claims">
        {claims.map(c => <li key={c.n}><Reveal dir="none"><span className="lp-mono">{c.n}</span><b>{c.h}</b><p>{c.t}</p></Reveal></li>)}
      </ol>
      <Link to="/security" className="lp-textlink">Read the security details <ArrowUpRight size={15} aria-hidden="true" /></Link>
      <Reveal dir="up" className="lp-lit lp-glass lp-closing">
        <h2 className="lp-h2">Unlock your engineers’ <span>full output.</span></h2>
        <div className="lp-actions">
          <Link to="/app" className="lp-btn lp-btn-primary lp-btn-lg" onClick={onOpen}>Open Footprint AI <ArrowRight size={18} aria-hidden="true" /></Link>
          <Link to="/demo" className="lp-btn lp-btn-dark lp-btn-lg">Try a demo</Link>
          <Link to="/how-it-works" className="lp-btn lp-btn-dark lp-btn-lg">See how it works</Link>
        </div>
      </Reveal>
      <footer className="lp-footer">
        <Link to="/" className="lp-brand" aria-label="Footprint AI home"><Mark size={16} /><span>Footprint AI</span></Link>
        <nav aria-label="Footer navigation">{nav.map(n => <Link key={n.to} to={n.to} className="lp-nav-link">{n.label}</Link>)}</nav>
      </footer>
    </div>
  </Stage>
}

/* ---------- page ---------- */

export function Landing() {
  const { open, reveal } = useOpenApp()
  return <div className="lp">
    <Header onOpen={open} />
    <main>
      <NanobotTransition first={<Hero onOpen={open} />} next={<Problem />} />
      <Ingest />
      <Intelligence />
      <Radar />
      <Security onOpen={open} />
    </main>
    <div className="lp-reveal" data-on={reveal} aria-hidden="true" />
  </div>
}
