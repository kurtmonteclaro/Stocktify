'use client'
import {useEffect,useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import {Clock,LogOut,XCircle} from 'lucide-react'
import {Button} from './ui/button'
import {Dialog} from './ui/dialog'
import {Run} from './forms'
import {ThemeToggle} from './theme'
import {type Ctx,type Row,BrandFull,date,php} from './shared'

/** What a reseller sees until Admin accepts them. It checks by itself and opens the workspace once approved. */
export function ApprovalWait({ name, email, declined }: { name: string; email: string; declined: boolean }) {
  const router = useRouter()
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh()
    }, 10000)
    return () => clearInterval(timer)
  }, [router])
  const Icon = declined ? XCircle : Clock
  return (
    <main className="authpage">
      <section className="panel authcard">
        <div className="authbrand">
          <BrandFull />
          <ThemeToggle />
        </div>
        <h1>{declined ? 'Request not approved' : 'Waiting for approval'}</h1>
        <p>
          {declined
            ? 'The admin did not approve this reseller account. Contact the admin if you think this is a mistake.'
            : `Thanks, ${name}. The admin has been told about your request. This page opens your account as soon as it is approved.`}
        </p>
        <div className="notice" role="status">
          <Icon size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
          Signed in as {email}
        </div>
        <Button
          onClick={async () => {
            await fetch('/api/auth/logout', { method: 'POST' })
            location.assign('/login')
          }}
        >
          <LogOut size={14} /> Sign out
        </Button>
      </section>
    </main>
  )
}

/** Opens by itself for each new reseller request, but never on top of another popup Admin is using. */
export function ResellerRequests({ d, act, openId, setOpenId }: Ctx & { openId: string; setOpenId: (id: string) => void }) {
  const asked = useRef(new Set<string>())
  useEffect(() => {
    if (openId || document.querySelector('.modal')) return
    const next = d.resellers.find((r) => r.approval === 'pending' && !asked.current.has(r.id))
    if (!next) return
    asked.current.add(next.id)
    setOpenId(next.id)
  }, [d, openId, setOpenId])

  const r = d.resellers.find((v) => v.id === openId && v.approval !== 'approved')
  return r ? <RequestDialog key={r.id} r={r} d={d} act={act} close={() => setOpenId('')} /> : null
}

function RequestDialog({ r, d, act, close }: { r: Row; d: Ctx['d']; act: Ctx['act']; close: () => void }) {
  const [step, setStep] = useState<'ask' | 'decline' | 'prices'>('ask')
  const [typed, setTyped] = useState<Record<string, string>>({})
  const items = d.products.filter((p) => !p.archived && p.available > 0)
  const saved = (p: Row) => d.pricing.find((v) => v.owner_id === r.id && v.product_id === p.id)
  const shown = (p: Row) => typed[p.id] ?? (Number(saved(p)?.price ?? p.price) / 100).toFixed(2)
  const cents = (p: Row) => Math.round(Number(shown(p)) * 100)
  const valid = items.every((p) => cents(p) >= 100)

  if (step === 'prices') {
    return (
      <Dialog title={`Prices for ${r.name}`} close={close}>
        <p>These are your items in stock, at the standard price. Change any price for this reseller, then approve.</p>
        {items.map((p) => (
          <div className="pricerow" key={p.id}>
            <span>
              <b>{p.name}</b>
              <small>
                {p.game} · {p.available} in stock · standard {php(p.price, true)}
              </small>
            </span>
            <input type="number" min="1" step=".01" aria-label={'Price for ' + p.name} value={shown(p)} onChange={(e) => setTyped((t) => ({ ...t, [p.id]: e.target.value }))} />
          </div>
        ))}
        {!items.length && <p className="notice">Nothing is in stock right now, so this reseller will start with your standard prices.</p>}
        {!valid && <p className="formerror">Each price must be at least ₱1.00.</p>}
        <div className="actionbar" style={{ marginTop: 14 }}>
          <Run
            primary
            disabled={!valid}
            run={async () => {
              const prices = items
                .filter((p) => cents(p) !== Number(saved(p)?.price ?? p.price))
                .map((p) => ({ product: p.id, price: cents(p) === Number(p.price) ? null : cents(p) }))
              await act('approveReseller', { id: r.id, prices }, `${r.name} approved`)
              close()
            }}
          >
            Save prices and approve
          </Run>
          <Button onClick={() => setStep('ask')}>Back</Button>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog title={r.approval === 'declined' ? 'Declined reseller' : 'New reseller request'} close={close}>
      <div className="kv">
        <span>Name</span>
        <b>{r.name}</b>
      </div>
      {r.store_name && (
        <div className="kv">
          <span>Store</span>
          <b>{r.store_name}</b>
        </div>
      )}
      <div className="kv">
        <span>Email</span>
        <b>{r.email}</b>
      </div>
      <div className="kv">
        <span>Signed up</span>
        <b>{date(r.created_at, true)}</b>
      </div>
      {step === 'decline' ? (
        <>
          <p style={{ marginTop: 12 }}>Decline this request? They will not be able to use the site. You can still accept them later from Resellers.</p>
          <div className="actionbar">
            <Run primary run={async () => { await act('declineReseller', { id: r.id }, 'Request declined'); close() }}>
              Yes, decline
            </Run>
            <Button onClick={() => setStep('ask')}>Back</Button>
          </div>
        </>
      ) : (
        <>
          <p style={{ marginTop: 12 }}>They cannot see your stock or prices until you accept.</p>
          <div className="actionbar">
            <Button variant="default" onClick={() => setStep('prices')}>
              Accept and set prices
            </Button>
            {r.approval === 'pending' && <Button onClick={() => setStep('decline')}>Decline</Button>}
            <Button variant="ghost" onClick={close}>
              Later
            </Button>
          </div>
        </>
      )}
    </Dialog>
  )
}
