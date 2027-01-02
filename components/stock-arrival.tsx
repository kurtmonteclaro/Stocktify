'use client'
import {useEffect,useState} from 'react'
import {Boxes,ChevronDown,ChevronUp,PackagePlus} from 'lucide-react'
import {Button} from './ui/button'
import {type Ctx,Status,statusLabel,timestamp} from './shared'
import {stockArrivals} from '@/lib/stock-arrivals'

/** Slides up from the bottom when stock from the admin lands in a reseller's inventory. Stays until they close it. */
export function StockArrival({ d, act, go, toast }: Ctx) {
  const [open, setOpen] = useState(true)
  const [closed, setClosed] = useState<string[]>([])
  const list = stockArrivals(d.notifications, d.orders, Date.now()).filter((a) => !closed.includes(a.id))
  const newest = list[0]?.id
  // Newer stock opens the window again after it was minimized.
  useEffect(() => {
    if (newest) setOpen(true)
  }, [newest])
  if (!list.length) return null

  const done = () => {
    const ids = list.map((a) => a.id)
    setClosed((old) => [...old, ...ids])
    act('seen', { ids }).catch((e) => toast(e.message))
  }
  return (
    <section className="stockslide" data-open={open} aria-label="New stock from admin">
      <button type="button" className="stockslide-head" aria-expanded={open} aria-controls="stock-arrival" onClick={() => setOpen(!open)}>
        <PackagePlus size={17} />
        <b role="status">New stock from admin</b>
        {list.length > 1 && <em>{list.length}</em>}
        {open ? <ChevronDown size={17} aria-label="Minimize" /> : <ChevronUp size={17} aria-label="Open" />}
      </button>
      {open && (
        <div id="stock-arrival" className="stockslide-body">
          <ul>
            {list.map((a) => (
              <li key={a.id}>
                <div>
                  <b>{a.replacement ? `Replacement: ${a.order.product_name}` : `${a.order.qty} × ${a.order.product_name}`}</b>
                  <small>{timestamp(a.at)}</small>
                </div>
                {!a.replacement && <Status value={statusLabel(a.order)} />}
              </li>
            ))}
          </ul>
          <div className="actions">
            <Button
              size="sm"
              variant="default"
              onClick={() => {
                done()
                go('Manage Inventory')
              }}
            >
              <Boxes size={14} /> View my stock
            </Button>
            <Button size="sm" onClick={done}>
              Got it
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
