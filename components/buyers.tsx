'use client'
import {useCallback,useEffect,useState} from 'react'
import {Download,ExternalLink,Pencil,RefreshCw,UsersRound} from 'lucide-react'
import {facebookLink} from '@/lib/facebook'
import {Button} from './ui/button'
import {CollapsiblePanel,FilterBar} from './panels'
import {type Ctx,type Row,Empty,SearchBox,SectionTitle,Status,csv,date,orderNetTotal,php,statusLabel} from './shared'

const find = (o: Row, search: string) =>
  [o.buyer, o.reseller, o.product_name, o.buyer_link, o.id, o.order_number ? `Order #${o.order_number}` : ''].join(' ').toLowerCase().includes(search.trim().toLowerCase())

function FacebookLink({ href }: { href: string }) {
  const safe = facebookLink(href)
  if (!safe) return <small>None</small>
  return (
    <a className="textlink buyerlink" href={safe} target="_blank" rel="noopener noreferrer" title={safe}>
      <span>{safe.replace(/^https:\/\/((www|web|m)\.(?=facebook))?/, '')}</span> <ExternalLink size={12} />
    </a>
  )
}

/** Paste box for one order. Shows the saved link once there is one. */
function LinkCell({ order, act }: { order: Row; act: Ctx['act'] }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (order.buyer_link && !editing) {
    return (
      <div className="actions">
        <FacebookLink href={order.buyer_link} />
        <button type="button" className="iconbtn ghost" aria-label={`Change Facebook link for ${order.buyer}`} title="Change link" onClick={() => { setText(order.buyer_link); setError(''); setEditing(true) }}>
          <Pencil size={13} />
        </button>
      </div>
    )
  }
  return (
    <form
      className="linkform"
      onSubmit={async (e) => {
        e.preventDefault()
        if (text.trim() && !facebookLink(text)) return setError('Paste a Facebook or Messenger link.')
        setBusy(true)
        setError('')
        try {
          await act('saveBuyerLink', { id: order.id, link: text.trim() }, text.trim() ? 'Facebook link saved' : 'Facebook link removed')
          setEditing(false)
        } catch (err) {
          setError((err as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <input aria-label={`Facebook link of ${order.buyer}`} placeholder="Paste Facebook link" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" size="sm" variant="default" disabled={busy || (!editing && !text.trim())}>
        Save
      </Button>
      {editing && (
        <Button size="sm" onClick={() => setEditing(false)}>
          Back
        </Button>
      )}
      {error && <small className="formerror" role="alert">{error}</small>}
    </form>
  )
}

/** Reseller's popup in Manage Inventory: every customer order, with a place to paste the buyer's link. */
export function MyBuyers({ d, act }: Ctx) {
  const [search, setSearch] = useState('')
  const list = d.orders.filter((o) => o.kind === 'Customer' && o.status !== 'Cancelled' && find(o, search))
  return (
    <>
      <p>Paste the Facebook link of the buyer for each order. Your admin can see these buyers and links.</p>
      <div className="toolbar">
        <SearchBox value={search} set={setSearch} placeholder="Search buyers or items…" />
      </div>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Buyer</th>
              <th>Item</th>
              <th>Facebook link</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 100).map((o) => (
              <tr key={o.id}>
                <td>
                  <b>{o.buyer}</b>
                  <small style={{ display: 'block' }}>{date(o.created_at)}</small>
                </td>
                <td>
                  {o.qty} × {o.product_name}
                  <small style={{ display: 'block' }}>{o.order_number ? `Order #${o.order_number}` : o.id}</small>
                </td>
                <td>
                  <LinkCell order={o} act={act} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list.length && <Empty>{search ? 'No orders match your search.' : 'No customer orders yet.'}</Empty>}
      {list.length > 100 && <p>Showing the newest 100 of {list.length}. Search to find older orders.</p>}
    </>
  )
}

const PAGE = 50

/** Admin only: every reseller's customer orders in one sheet, to see who their buyers are. */
export function BuyerSheet({ d, reseller = '' }: Ctx & { reseller?: string }) {
  const [data, setData] = useState<{ rows: Row[]; total: number } | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [owner, setOwner] = useState(reseller)
  const [link, setLink] = useState('')
  const [page, setPage] = useState(0)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'buyerSheet', input: {} }) })
      const result = await r.json()
      if (!r.ok) throw Error(result.error)
      setData(result)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    load()
    const timer = setInterval(() => {
      if (!document.hidden) load()
    }, 20000)
    return () => clearInterval(timer)
  }, [load])

  const all = data?.rows || []
  const list = all.filter((o) => (!owner || o.owner_id === owner) && (!link || Boolean(o.buyer_link) === (link === 'with')) && find(o, search))
  const pages = Math.max(1, Math.ceil(list.length / PAGE))
  const index = Math.min(page, pages - 1)
  const missing = all.filter((o) => !o.buyer_link && o.status !== 'Cancelled').length
  const active = [owner, link].filter(Boolean).length

  return (
    <>
      <SectionTitle title="Buyers" subtitle="Everyone your resellers sold to, order by order.">
        <Button onClick={load}>
          <RefreshCw size={14} /> Refresh
        </Button>
        <Button
          disabled={!list.length}
          onClick={() =>
            csv(
              'mk-gaming-supply-buyers.csv',
              list.map((o) => ({
                date: o.created_at,
                reseller: o.reseller,
                buyer: o.buyer,
                facebook: o.buyer_link,
                item: o.product_name,
                quantity: o.qty,
                total_php: orderNetTotal(o) / 100,
                payment_method: o.method,
                status: statusLabel(o),
                order: o.id,
              })),
            )
          }
        >
          <Download size={15} /> Export CSV
        </Button>
      </SectionTitle>
      <CollapsiblePanel
        id="buyers"
        title="Buyer sheet"
        icon={UsersRound}
        summaryBadge={[data ? `${list.length} ${list.length === 1 ? 'order' : 'orders'}` : null, missing > 0 && `${missing} without a link`, (active > 0 || search) && { text: 'Filtered', tone: 'alert' }]}
      >
        <FilterBar
          id="buyers-filters"
          active={active}
          clear={() => {
            setOwner('')
            setLink('')
            setPage(0)
          }}
          search={<SearchBox value={search} set={(v) => { setSearch(v); setPage(0) }} placeholder="Search buyers, resellers, or items…" />}
        >
          <select aria-label="Filter reseller" value={owner} onChange={(e) => { setOwner(e.target.value); setPage(0) }}>
            <option value="">All resellers</option>
            {d.resellers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <select aria-label="Filter Facebook link" value={link} onChange={(e) => { setLink(e.target.value); setPage(0) }}>
            <option value="">With or without link</option>
            <option value="with">With Facebook link</option>
            <option value="without">No Facebook link</option>
          </select>
        </FilterBar>
        {error && <p className="notice" role="alert">{error}</p>}
        <div className="tablewrap">
          <table className="sheet">
            <thead>
              <tr>
                {['Date', 'Reseller', 'Buyer', 'Facebook', 'Item', 'Qty', 'Total', 'Payment', 'Status'].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.slice(index * PAGE, (index + 1) * PAGE).map((o) => (
                <tr key={o.id}>
                  <td>{date(o.created_at, true)}</td>
                  <td>
                    {o.reseller}
                    {o.is_tester ? ' · Tester' : ''}
                  </td>
                  <td>
                    <b>{o.buyer}</b>
                  </td>
                  <td>
                    <FacebookLink href={o.buyer_link} />
                  </td>
                  <td>{o.product_name}</td>
                  <td>{o.qty}</td>
                  <td className="amount">{php(orderNetTotal(o), true)}</td>
                  <td>{o.method}</td>
                  <td>
                    <Status value={statusLabel(o)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && !error && <Empty>{data ? 'No reseller sales to show.' : 'Loading…'}</Empty>}
        </div>
        <div className="pagination">
          <span>{data && data.total > all.length ? `Newest ${all.length.toLocaleString()} of ${data.total.toLocaleString()} orders` : `${list.length} orders`}</span>
          <Button size="sm" disabled={!index} onClick={() => setPage(index - 1)}>
            Previous
          </Button>
          <small>
            {index + 1} / {pages}
          </small>
          <Button size="sm" disabled={index === pages - 1} onClick={() => setPage(index + 1)}>
            Next
          </Button>
        </div>
      </CollapsiblePanel>
    </>
  )
}
