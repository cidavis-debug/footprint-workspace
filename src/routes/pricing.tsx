import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { ArrowUpRight, Check } from 'lucide-react'
import { pageHead } from '@/components/page-head'
import { MarketingPage, Rail, Reveal, SplitHeading, Stage } from '@/components/landing/shared'
import { annualPrice, clampSeats, MAX_SEATS, MIN_SEATS, ONBOARDING_FEE_ONCE, PLATFORM_FEE_PER_YEAR, SEAT_PER_MONTH, seatFeesPerYear, usd } from '@/lib/pricing'

export const Route = createFileRoute('/pricing')({
  head: () => pageHead('Pricing — Footprint AI', 'Pricing for Footprint AI: $60 per seat per month billed annually, plus a $6,000 per company yearly platform fee and a one-time $1,500 onboarding fee. Prices may change after design-partner pilots.'),
  component: Pricing,
})

/** Opens the visitor's own mail app; nothing is collected by the site. */
const pilotMail = (seats: number) => `mailto:cameronid2005@gmail.com?subject=${encodeURIComponent('Footprint AI pilot request')}&body=${encodeURIComponent(`Company:\nSeats: about ${seats}\nWhat we would use it for:\n`)}`

/** Example company sizes for the one price. Not tiers: only the seat count changes. */
const sizes = [
  { seats: 25, blurb: 'A typical smaller team is about 20 to 30 seats.' },
  { seats: 50, blurb: 'The average size we plan around.' },
  { seats: 100, blurb: 'A larger company.' },
] as const

const rows: { label: string; vals: [string, string, string]; note?: string }[] = [
  { label: 'Seat fees per year', vals: sizes.map(z => usd(seatFeesPerYear(z.seats))) as [string, string, string], note: `${usd(SEAT_PER_MONTH)} per seat per month` },
  { label: 'Platform fee per year', vals: [usd(PLATFORM_FEE_PER_YEAR), usd(PLATFORM_FEE_PER_YEAR), usd(PLATFORM_FEE_PER_YEAR)], note: 'Once per company' },
  { label: 'Onboarding, first year only', vals: [usd(ONBOARDING_FEE_ONCE), usd(ONBOARDING_FEE_ONCE), usd(ONBOARDING_FEE_ONCE)], note: 'Once, for setup and data loading' },
  { label: 'First year total', vals: sizes.map(z => usd(annualPrice(z.seats) + ONBOARDING_FEE_ONCE)) as [string, string, string], note: 'Later years are the headline price' },
  { label: 'All-in per seat per year', vals: sizes.map(z => usd(annualPrice(z.seats) / z.seats)) as [string, string, string], note: 'Without onboarding' },
  { label: 'Workspaces and sub-workspaces', vals: ['Included', 'Included', 'Included'] },
  { label: 'Cited answers', vals: ['Included', 'Included', 'Included'] },
  { label: 'Engineering Change Radar', vals: ['Included', 'Included', 'Included'] },
  { label: 'Shared team access', vals: ['Included', 'Included', 'Included'] },
  { label: 'Superfolders (desktop app)', vals: ['Early build', 'Early build', 'Early build'] },
  { label: 'Slack and Teams routing', vals: ['Roadmap', 'Roadmap', 'Roadmap'] },
]

const faq = [
  { q: 'Are these final prices?', a: 'Not yet. We will test pricing in pilots with hardware teams, and it can change.' },
  { q: 'What is a seat?', a: 'One engineer, program manager or reviewer who uploads documents, runs conflict checks or manages sources.' },
  { q: 'What does the platform fee cover?', a: 'Security, integrations and support, charged once per company each year. Direct tool integrations are still being built.' },
  { q: 'Is there a setup cost?', a: 'A one-time $1,500 onboarding fee for a new company, covering setup and data loading.' },
  { q: 'Is there a pilot?', a: 'Design partners get a 60-day free pilot.' },
  { q: 'How do we pay?', a: 'There is no checkout in the app. Plans are arranged with the team and billed annually.' },
  { q: 'What counts as a source?', a: 'A file you upload, a web link you add, or a file in a folder watched by the desktop app (early build). Direct connections to Jira, Confluence, Slack and PLM are planned.' },
  { q: 'Does it replace our PLM or PDM?', a: 'No. Footprint is meant to complement the systems of record you already use, and it never rewrites your documents.' },
  { q: 'Who is Footprint AI built for?', a: 'Hardware engineering teams, starting with mid-size robotics and hardware companies, then drones, EV batteries, medical devices and industrial automation. Aerospace and defense are the long-term goal through on-prem and ITAR-compliant deployment.' },
]

function Pricing() {
  const [typed, setTyped] = useState(String(sizes[1].seats))
  const seats = clampSeats(Number(typed || Number.NaN))
  // The highlighted column follows the seat count, so the table and the estimate never disagree.
  const sel = sizes.findIndex(z => z.seats === seats)
  const choose = (i: number) => setTyped(String(sizes[i]!.seats))
  return <MarketingPage lean="l">
    <section className="lp-pagehero lp-price-hero">
      <div className="lp-inner">
      <div className="arc-plate arc-f-steel arc-inset lp-price-slab">
      <Rail className="arc-rail-wide" />
      <div className="lp-price-hero-inner">
        <div>
          <p className="lp-mono lp-eyebrow">Footprint AI pricing</p>
          <SplitHeading className="lp-mega" lines={[{ t: 'Pay per seat.' }, { t: 'One platform fee.', accent: true }]} />
        </div>
        <Reveal dir="none" delay={400} className="lp-lit lp-price-note lp-glass-light">
          <b>{usd(SEAT_PER_MONTH)} per seat per month, billed annually</b>
          <p>Plus {usd(PLATFORM_FEE_PER_YEAR)} per company per year and a one-time {usd(ONBOARDING_FEE_ONCE)} onboarding fee. Design partners get a 60-day free pilot.</p>
        </Reveal>
      </div>
      </div>
      </div>
    </section>

    <section className="lp-price-compare" aria-labelledby="lp-plans-h">
      <div className="lp-inner">
        <div className="lp-price-controls">
          <h2 id="lp-plans-h" className="lp-h2 lp-h2-sm">Three example sizes</h2>
        </div>
        <Reveal dir="slide-u" className="lp-lit lp-glass-light lp-table-wrap">
          <table className="lp-table lp-price-table">
            <caption className="lp-sr">Yearly price at 25, 50 and 100 seats. Select a size heading to use it in the estimate below.</caption>
            <thead>
              <tr><td />
                {sizes.map((z, i) => <th key={z.seats} scope="col" data-sel={sel === i}>
                  <button type="button" aria-pressed={sel === i} onClick={() => choose(i)}>
                    <span className="lp-plan-name">{z.seats} seats</span>
                    <span className="lp-plan-price">{usd(annualPrice(z.seats))}<small> / year</small></span>
                  </button>
                </th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => <tr key={r.label}>
                <th scope="row">{r.label}{r.note && <small>{r.note}</small>}</th>
                {r.vals.map((val, i) => <td key={i} data-sel={sel === i}>{val === 'Included' ? <Check size={16} aria-label="Included" /> : val}</td>)}
              </tr>)}
            </tbody>
          </table>
        </Reveal>
      </div>
    </section>

    <Stage className="lp-section lp-dark lp-slate lp-price-spot arc-sec arc-wt arc-wb arc-t-l arc-b-r arc-tib" aria-label="Price estimate">
      <div className="lp-dark-bg" aria-hidden="true" />
      <i className="arc-tiband" aria-hidden="true" />
      <div className="lp-inner lp-spot-grid">
        <div className="lp-spot-copy">
          <p className="lp-mono lp-eyebrow">Your team size</p>
          <h2 className="lp-h2">{seats} {seats === 1 ? 'seat' : 'seats'}<span>{sizes[sel]?.blurb ?? 'Your own estimate from the same formula.'}</span></h2>
        </div>
        <div className="lp-lit lp-glass lp-spot-panel">
          <label className="lp-seats">
            <span>Number of seats</span>
            <input type="number" inputMode="numeric" min={MIN_SEATS} max={MAX_SEATS} step={1} value={typed} onChange={e => setTyped(e.target.value)} onBlur={() => setTyped(String(seats))} />
          </label>
          <p className="lp-spot-price" aria-live="polite">{usd(annualPrice(seats))}<small> / year</small></p>
          <p className="lp-mono lp-spot-sub">{seats} × {usd(SEAT_PER_MONTH)} × 12 + {usd(PLATFORM_FEE_PER_YEAR)} platform fee</p>
          <ul>
            <li><span>Seat fees</span><b>{usd(seatFeesPerYear(seats))}</b></li>
            <li><span>Platform fee</span><b>{usd(PLATFORM_FEE_PER_YEAR)}</b></li>
            <li><span>First year with onboarding</span><b>{usd(annualPrice(seats) + ONBOARDING_FEE_ONCE)}</b></li>
            <li><span>All-in per seat per year</span><b>{usd(annualPrice(seats) / seats)}</b></li>
          </ul>
          <div className="lp-price-actions">
            <a href={pilotMail(seats)} className="lp-btn lp-btn-primary">Request a pilot <ArrowUpRight size={16} aria-hidden="true" /></a>
            <Link to="/demo" className="lp-btn lp-btn-ghost">Try the demo</Link>
          </div>
          <p className="lp-fine">Pricing may change after design-partner pilots. No checkout in the app: pilots and plans are arranged by email.</p>
        </div>
      </div>
    </Stage>

    <section className="lp-section lp-price-faq" aria-labelledby="lp-faq-h">
      <div className="lp-inner lp-faq-grid">
        <Reveal dir="slide-l" className="arc-plate arc-f-steel arc-inset arc-bleed-l"><p className="lp-mono lp-eyebrow">Useful details</p><h2 id="lp-faq-h" className="lp-h2">Before you <span>ask.</span></h2></Reveal>
        <div className="lp-faq">
          {faq.map((f, i) => <Reveal key={f.q} dir={i % 2 ? 'none' : 'fade'} delay={i * 70}><details className="lp-details"><summary>{f.q}</summary><p>{f.a}</p></details></Reveal>)}
          <Link to="/security" className="lp-textlink lp-textlink-ink">Understand the data boundaries <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  </MarketingPage>
}
