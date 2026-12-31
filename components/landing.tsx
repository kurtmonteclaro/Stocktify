'use client'
import {useMemo,useState} from 'react'
import {ArrowRight,ChevronDown} from 'lucide-react'
import {BrandFull,BrandLogo} from './brand'
import {ThemeToggle} from './theme'
import {CollapsibleGameGroups} from './collapsible-games'
import {ProductIcon,SearchBox,Status,php} from './shared'
import type {PublicCatalogItem} from '@/lib/public-catalog'

const FALLBACK_PREVIEW: PublicCatalogItem[] = [
  { id: 'poe2-drop', name: 'Twitch Drop – Full Pack', game: 'POE 2', category: 'Twitch Drop', subtype: 'Full Pack', price: 15000, available: 48 },
  { id: 'poe2-div', name: 'Divine Orb Bundle', game: 'POE 2', category: 'Currency', subtype: 'Divines', price: 37500, available: 124 },
  { id: 'aion2-key', name: 'Early Access Key', game: 'AION 2', category: 'Game Key', subtype: 'Key', price: 85000, available: 19 },
]

export function LandingPage({ items }: { items: PublicCatalogItem[] }) {
  const [query, setQuery] = useState('')
  const catalog = items.length ? items : FALLBACK_PREVIEW

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return catalog
    return catalog.filter((item) =>
      [item.name, item.game, item.category, item.subtype].join(' ').toLowerCase().includes(q),
    )
  }, [catalog, query])

  const previewGames = useMemo(() => {
    const map = new Map<string, { game: string; total: number; rows: { label: string; qty: number; price: number }[] }>()
    for (const item of catalog.slice(0, 6)) {
      const entry = map.get(item.game) || { game: item.game, total: 0, rows: [] }
      entry.total += item.available
      entry.rows.push({ label: `${item.category} · ${item.subtype}`, qty: item.available, price: item.price })
      map.set(item.game, entry)
    }
    return Array.from(map.values()).slice(0, 2)
  }, [catalog])

  const [openGame, setOpenGame] = useState<string>(() => previewGames[0]?.game || '')

  return (
    <div className="landing-shell">
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <div className="landing-nav-left">
            <BrandLogo href="/" size="md" />
            <nav className="landing-links" aria-label="Primary">
              <a href="#games">Available Stock</a>
              <a href="#pillars">Features</a>
            </nav>
          </div>

          <div className="landing-nav-right">
            <ThemeToggle />
            <a className="btn ghost desktoponly" href="/login">
              Sign In
            </a>
            <a className="btn primary" href="/signup">
              Become a Reseller
            </a>
          </div>
        </div>
      </header>

      <section className="landing-hero">
        <div className="landing-hero-glow" aria-hidden="true" />
        <div className="landing-hero-grid" aria-hidden="true" />
        <div className="landing-container landing-hero-inner">
          <div className="landing-hero-copy">
            <BrandFull />
            <h1>Digital game stock, simplified.</h1>
            <p>
              Bulk-parse stock codes, verify reseller QR payments, and release customer orders from one clean workspace.
            </p>
            <div className="landing-hero-ctas">
              <a className="btn primary" href="/signup">
                Become a Reseller <ArrowRight size={15} />
              </a>
              <a className="btn outline landing-hero-sec" href="#games">
                Browse Available Stock
              </a>
            </div>
          </div>

          <div className="landing-preview" aria-label="Live stock preview">
            <div className="landing-preview-top">
              <span>Live stock overview</span>
              <span className="tabular">
                {catalog.reduce((sum, item) => sum + item.available, 0).toLocaleString()} units
              </span>
            </div>
            <div className="landing-preview-body">
              {previewGames.map((g) => {
                const open = openGame === g.game
                return (
                  <div className="landing-preview-group" key={g.game}>
                    <button
                      type="button"
                      className="landing-preview-head"
                      aria-expanded={open}
                      onClick={() => setOpenGame(open ? '' : g.game)}
                    >
                      <b>{g.game}</b>
                      <span className="landing-preview-right">
                        <span className="tabular">{g.total.toLocaleString()} avail</span>
                        <ChevronDown size={14} className={'gameacc-chev ' + (open ? 'open' : '')} />
                      </span>
                    </button>
                    {open && (
                      <div className="landing-preview-rows">
                        {g.rows.slice(0, 3).map((row) => (
                          <div className="landing-preview-row" key={row.label}>
                            <span>{row.label}</span>
                            <b className="tabular">
                              {row.qty} · {php(row.price)}
                            </b>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="landing-strip" id="pillars">
        <div className="landing-container">
          <div className="landing-pillars">
            <div className="landing-pillar">
              <span className="landing-num tabular">01</span>
              <h3>Instant Bulk Restock</h3>
              <p>Paste user:pass lists, auto-count units, and organize stock by Game → Category → Sub-type.</p>
            </div>
            <div className="landing-pillar">
              <span className="landing-num tabular">02</span>
              <h3>Labeled QR Payments</h3>
              <p>Separate Admin and Reseller QRs for GCash, Maya, MariBank, and Metrobank with clear verification.</p>
            </div>
            <div className="landing-pillar">
              <span className="landing-num tabular">03</span>
              <h3>One-Click Code Release</h3>
              <p>Live profit and discount math, saved delivery instructions, and copy-ready customer delivery cards.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-section" id="games">
        <div className="landing-container">
          <div className="landing-section-head">
            <div>
              <h2>Available stock by game</h2>
              <p>Expand a game to inspect current subtypes and wholesale pricing.</p>
            </div>
            <SearchBox value={query} set={setQuery} placeholder="Search games or subtypes…" />
          </div>

          <section className="panel">
            <CollapsibleGameGroups
              id="home"
              items={filtered}
              getGame={(r) => r.game}
              getAvailable={(r) => r.available}
              getSubtypeKey={(r) => `${r.category}::${r.subtype}`}
              emptyText="No matching games or items found."
              renderBody={(group) => (
                <div className="tablewrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Category → Sub-type</th>
                        <th>Available</th>
                        <th>Unit price</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <div className="productcell">
                              <ProductIcon name={item.name} />
                              <span>
                                <b>{item.name}</b>
                                <small>
                                  {item.category} → {item.subtype}
                                </small>
                              </span>
                            </div>
                          </td>
                          <td className="amount">{item.available}</td>
                          <td className="amount">{php(item.price, true)}</td>
                          <td>
                            <Status value="In Stock" />
                          </td>
                          <td>
                            <a className="btn small outline" href="/login">
                              Sign in
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            />
          </section>
        </div>
      </section>

      <footer className="landing-footer">
        <div className="landing-container landing-footer-inner">
          <div className="landing-footer-brand">
            <BrandLogo size="sm" />
            <small>© 2026 MK Gaming Supply</small>
          </div>
          <div className="landing-footer-links">
            <a href="#games">Available Stock</a>
            <a href="/login">Sign In</a>
            <a href="/signup">Create Account</a>
          </div>
        </div>
      </footer>
    </div>
  )
}
