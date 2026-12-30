'use client'
import {useCallback,useEffect,useMemo,useState} from 'react'
import {AlertTriangle,ArrowDownToLine,CheckCircle2,ChevronLeft,ChevronRight,Copy,CreditCard,Download,ExternalLink,FileText,Image as ImageIcon,Plus,QrCode,RefreshCw,ScanLine,Settings2,ShoppingCart,StickyNote} from 'lucide-react'
import {Button} from './ui/button'
import {Dialog} from './ui/dialog'
import {Form,Run,val} from './forms'
import {CollapsibleGameGroups} from './collapsible-games'
import {ItemGalleryDialog,copyImageToClipboard} from './gallery'
import {type Ctx,type Row,Brand,Empty,Field,ProductIcon,SectionTitle,SearchBox,Status,csv,date,download,orderNetTotal,orderProfit,php,receipt,upload,timestamp} from './shared'

const ADMIN_METHODS = ['GCash', 'Maya', 'MariBank', 'Metrobank'] as const

function statusLabel(o: Row) {
  if (o.kind === 'Purchase') {
    if (o.status === 'Pending' || o.status === 'Awaiting Payment') return 'Pending Payment'
    if (o.status === 'Pending Verification') return 'Waiting for Admin Payment Verification'
    if (o.status === 'Completed') return 'Confirmed'
  }
  return o.status
}

function formatDeliveryCopy(card: Row) {
  const codeText = Array.isArray(card.codes) ? card.codes.join('\n') : String(card.codes || '—')
  return [
    `Code: ${codeText}`,
    `Instructions: ${card.instructions || '—'}`,
    `Custom Message: ${card.notes || '—'}`,
    `Link for Vouch: ${card.vouch_url || '—'}`,
  ].join('\n\n')
}

function DeliveryCard({ card, toast }: { card: Row; toast: (m: string) => void }) {
  const codes: string[] = Array.isArray(card.codes) ? card.codes : []
  return (
    <div className="deliverycard">
      <div className="receiptbrand" style={{ marginBottom: 12 }}>
        <div>
          <small>Released Delivery Card</small>
          <b style={{ display: 'block', fontSize: 15 }}>
            {card.order_number ? `Order #${card.order_number}` : card.id} · {card.product_name}
          </b>
        </div>
        <Status value={card.status || 'Delivering'} />
      </div>
      <div className="deliveryrow">
        <span className="deliverylabel">Code:</span>
        <pre className="deliverycode">{codes.length ? codes.join('\n') : '—'}</pre>
      </div>
      <div className="deliveryrow">
        <span className="deliverylabel">Instructions:</span>
        <div className="deliveryval">{card.instructions || '—'}</div>
      </div>
      <div className="deliveryrow">
        <span className="deliverylabel">Custom Message:</span>
        <div className="deliveryval">{card.notes || '—'}</div>
      </div>
      <div className="deliveryrow">
        <span className="deliverylabel">Link for Vouch:</span>
        <div className="deliveryval">
          {card.vouch_url ? (
            <a className="textlink" href={card.vouch_url} target="_blank" rel="noreferrer">
              {card.vouch_url} <ExternalLink size={12} />
            </a>
          ) : (
            '—'
          )}
        </div>
      </div>
      <div className="actionbar">
        <Button
          variant="default"
          onClick={async () => {
            await navigator.clipboard.writeText(formatDeliveryCopy(card))
            toast('Delivery card copied')
          }}
        >
          <Copy size={14} /> Copy Delivery Card
        </Button>
      </div>
    </div>
  )
}

export function Orders(ctx: Ctx & { view: string; owner?: string }) {
  const { d, act, view, openOrder } = ctx
  const admin = d.user.role === 'ADMIN'
  const isReseller = d.user.role === 'RESELLER'
  const [search, S] = useState('')
  const [status, T] = useState('All statuses')
  const [tab, setTab] = useState('all')
  const [sort, G] = useState('Newest first')
  const [page, P] = useState(0)
  const [noteTarget, setNoteTarget] = useState<Row | null>(null)
  const [defectTarget, setDefectTarget] = useState<Row | null>(null)
  const defectiveByOrder = useMemo(() => {
    const map = new Map<string, Row[]>()
    for (const r of d.defectiveReports || []) {
      const arr = map.get(r.order_id) || []
      arr.push(r)
      map.set(r.order_id, arr)
    }
    return map
  }, [d.defectiveReports])

  const base = d.orders.filter(
    (o) =>
      (!ctx.owner || o.owner_id === ctx.owner) &&
      (view !== 'Transactions' || isReseller || o.payment_status === 'Paid' || o.status === 'Refunded'),
  )
  const awaitingCount = base.filter((o) => o.status === 'Pending Verification').length
  const pendingPayCount = base.filter((o) => ['Pending', 'Awaiting Payment', 'Waiting for Payment'].includes(o.status)).length
  const tabFiltered = base.filter((o) => {
    if (view === 'Transactions' || tab === 'all') return true
    if (tab === 'verify') return o.status === 'Pending Verification'
    if (tab === 'pending') return ['Pending', 'Awaiting Payment', 'Waiting for Payment'].includes(o.status)
    if (tab === 'completed') return ['Completed', 'Delivering'].includes(o.status)
    if (tab === 'closed') return ['Cancelled', 'Failed', 'Expired', 'Refunded'].includes(o.status)
    return true
  })
  const list = tabFiltered
    .filter(
      (o) =>
        (status === 'All statuses' || o.status === status) &&
        [o.id, o.order_number ? `Order #${o.order_number}` : '', o.product_name, o.buyer, o.reference]
          .join(' ')
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'Highest amount'
        ? b.total - a.total
        : sort === 'Oldest first'
          ? +new Date(a.created_at) - +new Date(b.created_at)
          : +new Date(b.created_at) - +new Date(a.created_at),
    )
  const pages = Math.max(1, Math.ceil(list.length / 12))
  const index = Math.min(page, pages - 1)

  return (
    <>
      {!ctx.owner && (
        <SectionTitle
          title={view}
          subtitle={
            view === 'Transactions'
              ? 'Review recorded payments and download transaction history.'
              : admin
                ? 'Review incoming reseller orders, verify payment proofs, and confirm stock transfers.'
                : 'Track your stock purchases, customer orders, and fulfillment status.'
          }
        >
          <Button
            disabled={!list.length}
            onClick={() =>
              csv(
                'stockpulse-' + view.toLowerCase() + '.csv',
                list.map((o) => ({
                  order: o.order_number ? `Order #${o.order_number}` : o.id,
                  buyer: o.buyer,
                  product: o.product_name,
                  quantity: o.qty,
                  total_php: o.total / 100,
                  status: statusLabel(o),
                  reference: o.reference,
                  date: o.created_at,
                })),
              )
            }
          >
            <Download size={15} /> Export CSV
          </Button>
        </SectionTitle>
      )}
      {view === 'Orders' && !ctx.owner && (
        <div className="tabs">
          {(
            [
              ['all', 'All orders', base.length],
              ['verify', 'Waiting for Admin Verification', awaitingCount],
              ['pending', 'Waiting for Payment', pendingPayCount],
              ['completed', 'Delivering / Confirmed', base.filter((o) => ['Completed', 'Delivering'].includes(o.status)).length],
              ['closed', 'Failed / Cancelled', base.filter((o) => ['Cancelled', 'Failed', 'Expired', 'Refunded'].includes(o.status)).length],
            ] as const
          ).map(([k, l, c]) => (
            <button
              key={k}
              className={tab === k ? 'selected' : ''}
              onClick={() => {
                setTab(k)
                T('All statuses')
                P(0)
              }}
            >
              {l}
              {c > 0 && k === 'verify' ? ` (${c})` : ''}
            </button>
          ))}
        </div>
      )}
      <section className="panel">
        <div className="toolbar">
          <SearchBox
            value={search}
            set={(v) => {
              S(v)
              P(0)
            }}
            placeholder="Search orders, buyers, or products…"
          />
          <select
            aria-label="Filter status"
            value={status}
            onChange={(e) => {
              T(e.target.value)
              P(0)
            }}
          >
            {['All statuses', ...new Set(base.map((o) => o.status))].map((v) => (
              <option key={v} value={v}>
                {v === 'All statuses' ? v : v === 'Pending Verification' ? 'Waiting for Admin Payment Verification' : v}
              </option>
            ))}
          </select>
          <select aria-label="Sort orders" value={sort} onChange={(e) => G(e.target.value)}>
            <option>Newest first</option>
            <option>Oldest first</option>
            <option>Highest amount</option>
          </select>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                {[
                  'Product / order',
                  'Buyer',
                  'Date',
                  'Amount',
                  'Payment method',
                  'Status',
                  ...(isReseller ? ['Notes'] : []),
                  ...(admin && view === 'Orders' ? ['Action'] : []),
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.slice(index * 12, (index + 1) * 12).map((o) => (
                <tr key={o.id} onClick={() => openOrder(o.id)}>
                  <td>
                    <button className="productcell" onClick={() => openOrder(o.id)}>
                      <ProductIcon name={o.product_name} />
                      <span>
                        <b>{o.product_name}</b>
                        <small>
                          {o.order_number ? `Order #${o.order_number} · ` : ''}
                          {o.id} · {o.qty} {o.qty === 1 ? 'unit' : 'units'}
                        </small>
                      </span>
                    </button>
                  </td>
                  <td>{o.buyer}</td>
                  <td>{date(o.created_at)}</td>
                  <td className="amount">{php(o.total)}</td>
                  <td>{o.method}</td>
                  <td>
                    <Status value={statusLabel(o)} />
                  </td>
                  {isReseller && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="actions">
                        {o.notes && (
                          <span className="notechip" title={o.notes}>
                            {o.notes}
                          </span>
                        )}
                        <Button size="sm" onClick={() => setNoteTarget(o)}>
                          <StickyNote size={13} /> {o.notes ? 'Edit Notes' : 'Add Notes'}
                        </Button>
                        {((o.kind === 'Purchase' && o.status === 'Completed') || (o.kind === 'Customer' && ['Delivering', 'Completed'].includes(o.status))) &&
                          (defectiveByOrder.get(o.id) || []).reduce((s, r) => s + Number(r.qty || 0), 0) < Number(o.qty || 1) && (
                            <Button size="sm" onClick={() => setDefectTarget(o)}>
                              <AlertTriangle size={13} /> Report defective
                            </Button>
                          )}
                      </div>
                    </td>
                  )}
                  {admin && view === 'Orders' && (
                    <td onClick={(e) => e.stopPropagation()}>
                      {o.status === 'Pending Verification' ? (
                        <Button size="sm" variant="default" onClick={() => openOrder(o.id)}>
                          <CheckCircle2 size={13} /> Verify
                        </Button>
                      ) : (
                        <Button size="sm" onClick={() => openOrder(o.id)}>
                          View
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && <Empty>No matching orders.</Empty>}
        </div>
        <div className="pagination">
          <span>{list.length} orders</span>
          <Button size="icon" disabled={!index} aria-label="Previous page" onClick={() => P(index - 1)}>
            <ChevronLeft size={15} />
          </Button>
          <small>
            {index + 1} / {pages}
          </small>
          <Button size="icon" disabled={index === pages - 1} aria-label="Next page" onClick={() => P(index + 1)}>
            <ChevronRight size={15} />
          </Button>
        </div>
      </section>
      {isReseller && !ctx.owner && (d.defectiveReports || []).length > 0 && (
        <section className="panel" style={{ marginTop: 18 }}>
          <div className="panelheader">
            <div>
              <h2>
                <AlertTriangle /> Reported defective items
              </h2>
              <p>Track admin stock replacements and supplier refunds for your reported items</p>
            </div>
            <span className="countpill">{(d.defectiveReports || []).length}</span>
          </div>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Order / product</th>
                  <th>Defective code</th>
                  <th>Replacement code</th>
                  <th>Refund due</th>
                  <th>Notes</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(d.defectiveReports || []).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <b>{r.product_name}</b>
                      <small style={{ display: 'block', color: 'var(--muted)' }}>
                        {r.order_id} · {r.qty} {Number(r.qty) === 1 ? 'unit' : 'units'} · {date(r.created_at)}
                      </small>
                    </td>
                    <td>
                      <code style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{r.defective_code || '—'}</code>
                    </td>
                    <td>
                      {r.replacement_code ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <code style={{ fontSize: 12, whiteSpace: 'pre-wrap', color: 'var(--good)' }}>{r.replacement_code}</code>
                          <Button
                            size="sm"
                            onClick={async () => {
                              await navigator.clipboard.writeText(r.replacement_code)
                              ctx.toast('Replacement code copied')
                            }}
                          >
                            <Copy size={12} /> Copy
                          </Button>
                        </div>
                      ) : (
                        <small style={{ color: 'var(--muted)' }}>—</small>
                      )}
                    </td>
                    <td className="amount">{php(r.refund_due, true)}</td>
                    <td>
                      <span style={{ fontSize: 12.5 }}>{r.reseller_notes}</span>
                      {r.admin_notes && (
                        <small style={{ display: 'block', color: 'var(--muted)' }}>
                          <b>Admin:</b> {r.admin_notes}
                        </small>
                      )}
                    </td>
                    <td>
                      <Status value={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {defectTarget && (
        <Dialog
          title={`Report defective item · ${defectTarget.order_number ? `Order #${defectTarget.order_number}` : defectTarget.id}`}
          close={() => setDefectTarget(null)}
        >
          <p style={{ marginBottom: 12 }}>
            <b>{defectTarget.product_name}</b> · Reporting a defective item will notify Admin immediately for stock replacement or supplier refund.
          </p>
          <Form
            label="Submit defective report"
            run={async (f) => {
              await act(
                'reportDefective',
                {
                  orderId: defectTarget.id,
                  orderKind: defectTarget.kind,
                  qty: Number(val(f, 'qty') || 1),
                  notes: val(f, 'notes'),
                },
                'Defective item reported · Admin notified',
              )
              setDefectTarget(null)
            }}
          >
            <Field label="Defective units">
              <input
                name="qty"
                type="number"
                min={1}
                max={Math.max(
                  1,
                  Number(defectTarget.qty || 1) -
                    (defectiveByOrder.get(defectTarget.id) || []).reduce((s, r) => s + Number(r.qty || 0), 0),
                )}
                defaultValue={1}
                required
              />
            </Field>
            <Field label="Reason / defective notes" wide>
              <textarea
                name="notes"
                rows={4}
                minLength={3}
                required
                placeholder="Describe the issue (e.g., invalid password, already redeemed, account locked)…"
              />
            </Field>
          </Form>
        </Dialog>
      )}
      {noteTarget && (
        <Dialog
          title={`Transaction notes · ${noteTarget.order_number ? `Order #${noteTarget.order_number}` : noteTarget.id}`}
          close={() => setNoteTarget(null)}
        >
          <p style={{ marginBottom: 12 }}>
            <b>{noteTarget.product_name}</b> · {noteTarget.kind === 'Purchase' ? 'Stock purchase from Admin' : `Customer PO (${noteTarget.buyer})`}
          </p>
          <Form
            label="Save notes"
            run={async (f) => {
              await act('orderNotes', { id: noteTarget.id, kind: noteTarget.kind, notes: val(f, 'notes') }, 'Transaction notes saved')
              setNoteTarget(null)
            }}
          >
            <Field label="Custom notes" wide>
              <textarea
                name="notes"
                rows={4}
                defaultValue={noteTarget.notes || ''}
                placeholder="Add a reminder, buyer handle, payment note, or tracking remark…"
              />
            </Field>
          </Form>
        </Dialog>
      )}
    </>
  )
}

function BuyStockFlow(ctx: Ctx & { selected?: string }) {
  const { d, act, openOrder } = ctx
  const [game, G] = useState('')
  const [cat, C] = useState('')
  const [id, I] = useState(ctx.selected || '')
  const [qty, Q] = useState(1)
  const [method, M] = useState<string>('GCash')
  const [adminQrUrl, setAdminQrUrl] = useState('')
  const [qrDialog, R] = useState('')
  const [request, K] = useState(() => crypto.randomUUID())

  const products = d.products.filter((p) => p.available > 0)
  const list = products.filter((p) => (!game || p.game === game) && (!cat || p.category === cat))
  const p = list.find((r) => r.id === id) || list[0]
  const max = p?.available || 0
  const unit = p?.price || 0
  const total = unit * qty

  const merchantChannels = d.merchantQrChannels || []
  const matchedChannel = merchantChannels.find((c) => c.label.toLowerCase() === method.toLowerCase())

  useEffect(() => {
    let live = true
    async function loadQr() {
      if (matchedChannel?.qr_path) {
        const r = await fetch('/api/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'qrChannelUrl', input: { id: matchedChannel.id } }),
        })
        if (r.ok && live) {
          const data = await r.json()
          setAdminQrUrl(data.url || '')
          return
        }
      }
      if (method === 'GCash' && d.merchant.enabled && d.merchant.gcash_qr) {
        const r = await fetch('/api/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'qr', input: { recipient: 'merchant', type: 'gcash' } }),
        })
        if (r.ok && live) {
          const data = await r.json()
          setAdminQrUrl(data.url || '')
          return
        }
      }
      if (method === 'Metrobank' && d.merchant.enabled && d.merchant.bank_qr) {
        const r = await fetch('/api/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'qr', input: { recipient: 'merchant', type: 'bank' } }),
        })
        if (r.ok && live) {
          const data = await r.json()
          setAdminQrUrl(data.url || '')
          return
        }
      }
      if (live) setAdminQrUrl('')
    }
    loadQr().catch(() => {
      if (live) setAdminQrUrl('')
    })
    return () => {
      live = false
    }
  }, [method, matchedChannel, d.merchant.enabled, d.merchant.gcash_qr, d.merchant.bank_qr])

  const accountDetails = matchedChannel
    ? [matchedChannel.account_name, matchedChannel.account_number].filter(Boolean).join(' · ')
    : method === 'GCash'
      ? [d.merchant.gcash_name, d.merchant.gcash_number].filter(Boolean).join(' · ')
      : method === 'Metrobank'
        ? [d.merchant.bank_name, d.merchant.bank_account, d.merchant.bank_number].filter(Boolean).join(' · ')
        : ''

  return (
    <>
      <SectionTitle
        title="Buy stock"
        subtitle="Select available admin stock, scan the Admin QR for GCash, Maya, MariBank, or Metrobank, and finalize for verification."
      />
      <div className="stepper" aria-label="Buying stock steps" style={{ marginBottom: 18 }}>
        <span className="active">
          <b>1</b> Input Item &amp; Quantity
        </span>
        <span className="active">
          <b>2</b> Select Admin QR Method
        </span>
        <span>
          <b>3</b> Waiting for Admin Verification
        </span>
      </div>

      <section className="panel" style={{ marginBottom: 17 }}>
        <div className="panelheader">
          <div>
            <h2>
              <ShoppingCart /> Available admin stock
            </h2>
            <p>Only products currently in stock are shown</p>
          </div>
          <span className="countpill">{list.length}</span>
        </div>
        <div className="toolbar">
          <select aria-label="Filter game" value={game} onChange={(e) => G(e.target.value)}>
            <option value="">All games</option>
            {[...new Set(products.map((r) => r.game))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select aria-label="Filter category" value={cat} onChange={(e) => C(e.target.value)}>
            <option value="">All categories</option>
            {[...new Set(products.map((r) => r.category))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <CollapsibleGameGroups
          items={list}
          getGame={(r) => r.game}
          getAvailable={(r) => Number(r.available || 0)}
          getSubtypeKey={(r) => `${r.category}::${r.subtype}`}
          emptyText="No products are currently in stock."
          renderBody={(group) => (
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Category → Sub-type</th>
                    <th>Available</th>
                    <th>Unit price</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {group.items.map((r) => (
                    <tr
                      key={r.id}
                      className={p?.id === r.id ? 'selectedrow' : ''}
                      onClick={() => {
                        I(r.id)
                        Q(Math.max(1, Number(r.min_units || 1)))
                      }}
                    >
                      <td>
                        <div className="productcell">
                          <ProductIcon name={r.name} />
                          <span>
                            <b>{r.name}</b>
                            <small>
                              {r.category} → {r.subtype}
                            </small>
                          </span>
                        </div>
                      </td>
                      <td className="amount">{r.available}</td>
                      <td className="amount">{php(r.price, true)}</td>
                      <td>
                        <Button
                          size="sm"
                          variant={p?.id === r.id ? 'default' : 'outline'}
                          onClick={(e) => {
                            e.stopPropagation()
                            I(r.id)
                            Q(Math.max(1, Number(r.min_units || 1)))
                          }}
                        >
                          {p?.id === r.id ? 'Selected' : 'Buy'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        />
      </section>

      <div className="commercegrid">
        <section className="panel formpanel">
          <h2>
            <ShoppingCart /> Checkout &amp; payment method
          </h2>
          {d.user.pre_approved && (
            <p className="notice" style={{ marginBottom: 14 }}>
              <b>Pre-approved reseller:</b> Your stock orders are automatically confirmed and transferred into your inventory upon checkout.
            </p>
          )}
          <Form
            label={d.user.pre_approved ? 'Place & auto-confirm order' : 'Finalize order for Admin Verification'}
            run={async (f) => {
              if (!p) throw Error('Select an available product.')
              const file = f.get('proof') as File
              const proofPath = file?.size ? await upload(file, 'proof') : ''
              const reference = val(f, 'reference')
              const result = await act(
                'buy',
                {
                  product: p.id,
                  qty,
                  method,
                  request,
                  finalize: method !== 'QR Ph',
                  ...(reference ? { reference } : {}),
                  ...(proofPath ? { proof: proofPath } : {}),
                },
                d.user.pre_approved
                  ? 'Order auto-confirmed · Stock transferred to your inventory'
                  : 'Order submitted · Waiting for Admin Payment Verification',
              )
              K(crypto.randomUUID())
              openOrder(result.id)
            }}
          >
            <Field label="Selected item" wide>
              <select
                required
                value={p?.id || ''}
                onChange={(e) => {
                  I(e.target.value)
                  Q(1)
                }}
              >
                {!list.length && <option value="">No stock available</option>}
                {list.map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.name} ({r.game} · {r.available} avail)
                  </option>
                ))}
              </select>
            </Field>
            <Field label={`Quantity · min ${p?.min_units||1} / max ${Math.min(max||1,p?.max_units||5000)} (${max} avail)`}>
              <input type="number" min={p?.min_units||1} max={Math.min(max||1,p?.max_units||5000)} value={qty || ''} required onChange={(e) => Q(Number(e.target.value))} />
            </Field>
            <Field label="Unit price">
              <input readOnly value={php(unit, true)} />
            </Field>
            <Field label="Admin payment method" wide>
              <div className="method-pills" role="radiogroup" aria-label="Admin payment method">
                {[...ADMIN_METHODS, ...(d.paymongoEnabled ? ['QR Ph'] : [])].map((m) => (
                  <button
                    type="button"
                    key={m}
                    className={method === m ? 'active' : ''}
                    onClick={() => M(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Payment reference (optional — or submit after scan)" wide>
              <input name="reference" placeholder="e.g. GCash / Maya / Bank transfer reference number" />
            </Field>
            <Field label="Proof of payment screenshot (optional)" wide>
              <input type="file" name="proof" accept="image/png,image/jpeg,image/webp" />
            </Field>
          </Form>
        </section>

        <section className="panel formpanel summarycard">
          <h2>
            <CreditCard /> Order summary &amp; Admin QR
          </h2>
          <div className="kv">
            <span>Item</span>
            <b>{p?.name || '—'}</b>
          </div>
          <div className="kv">
            <span>Quantity</span>
            <b>{qty}</b>
          </div>
          <div className="kv">
            <span>Unit price</span>
            <b>{php(unit, true)}</b>
          </div>
          <div className="kv">
            <span>Payment method</span>
            <b>{method}</b>
          </div>
          <div className="kv total">
            <span>Total</span>
            <b>{php(total, true)}</b>
          </div>

          <div className="qrbox">
            <small>Admin {method} QR code</small>
            {adminQrUrl ? (
              <>
                <img className="paymentqr" src={adminQrUrl} alt={`Admin ${method} QR code`} />
                {accountDetails && <p>{accountDetails}</p>}
                {(matchedChannel?.instructions || d.merchant.instructions) && (
                  <p>{matchedChannel?.instructions || d.merchant.instructions}</p>
                )}
                <div className="actionbar" style={{ justifyContent: 'center' }}>
                  <a className="btn outline" href={adminQrUrl} download={`admin-${method.toLowerCase()}-qr.png`}>
                    <Download size={14} /> Download QR
                  </a>
                  <Button onClick={() => R(adminQrUrl)}>
                    <ScanLine size={14} /> Enlarge
                  </Button>
                </div>
              </>
            ) : (
              <p>
                No Admin {method} QR uploaded yet. You can still finalize the order for Admin review, or ask the admin to upload the {method} QR in Settings.
              </p>
            )}
          </div>
        </section>
      </div>
      {qrDialog && (
        <Dialog title={`Admin ${method} QR`} close={() => R('')}>
          <img className="paymentqr" alt="Admin payment QR" src={qrDialog} />
        </Dialog>
      )}
    </>
  )
}

function CustomerPOFlow(ctx: Ctx & { selected?: string }) {
  const { d, act, go, toast } = ctx
  const isAdmin = d.user.role === 'ADMIN'
  const available = d.stock.filter((s) => s.state === 'Available')
  const instrMap = useMemo(() => new Map<string, string>((d.instructions || []).map((r) => [r.product_id, r.instructions || ''])), [d.instructions])
  const sellPriceMap = useMemo(() => new Map<string, number>((d.instructions || []).filter((r) => r.sell_price != null).map((r) => [r.product_id, Number(r.sell_price)])), [d.instructions])

  // Shared product source: Admin sells directly from unsold inventory_items; Reseller sells from reseller_inventory
  const products = useMemo(() => {
    if (isAdmin) {
      return d.products
        .filter((p) => !p.archived && Number(p.available) > 0)
        .map((p) => ({
          id: p.id,
          name: p.name,
          game: p.game || 'Other',
          category: p.category || 'General',
          subtype: p.subtype || 'Standard',
          price: Number(p.price),
          unitCost: Number(p.cost || 0),
          count: Number(p.available),
        }))
    }
    const map = new Map<string, Row>()
    for (const s of available) {
      if (!map.has(s.product_id)) {
        map.set(s.product_id, {
          id: s.product_id,
          name: s.product_name,
          game: s.game || 'Other',
          category: s.category || 'General',
          subtype: s.subtype || 'Standard',
          price: s.price,
          unitCost: s.price,
          count: 0,
        })
      }
      map.get(s.product_id)!.count += 1
    }
    return Array.from(map.values())
  }, [isAdmin, d.products, available])

  const groupedByHierarchy = useMemo(() => {
    const map = new Map<string, Row[]>()
    for (const prod of products) {
      const key = `${prod.game} → ${prod.category} → ${prod.subtype}`
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(prod)
    }
    return Array.from(map.entries())
  }, [products])

  const qrChannels = (d.qrChannels || []).filter((c) => c.enabled)

  const [id, setId] = useState(ctx.selected || '')
  const p = products.find((r) => r.id === id) || products[0]
  const units = isAdmin ? [] : available.filter((s) => s.product_id === p?.id)
  const max = isAdmin ? Number(p?.count || 0) : units.length

  const [qty, setQty] = useState(1)
  const initialSellCents = p ? (!isAdmin && sellPriceMap.has(p.id) ? sellPriceMap.get(p.id)! : Number(p.price)) : 0
  const [price, setPrice] = useState(() => (p ? String((initialSellCents / 100).toFixed(2)) : ''))
  const [discount, setDiscount] = useState('0')
  const [selectedChannelId, setSelectedChannelId] = useState<string>(() => qrChannels[0]?.id || 'cash')
  const [instructions, setInstructions] = useState(() => (p ? instrMap.get(p.id) || '' : ''))
  const [vouchUrl, setVouchUrl] = useState(d.user.vouch_url || '')
  const [qrUrl, setQrUrl] = useState('')
  const [qrDialog, setQrDialog] = useState('')
  const [request, setRequest] = useState(() => crypto.randomUUID())

  // Stage tracking: 1 = Create, 2 = Waiting for Payment (PAID button), 3 = Released Delivery Card
  const [activeOrderId, setActiveOrderId] = useState('')
  const [deliveryCard, setDeliveryCard] = useState<Row | null>(null)
  const [paidRef, setPaidRef] = useState('')
  const [poModalOpen, setPoModalOpen] = useState(() => !isAdmin && Boolean(ctx.selected))
  const [showExtras, setShowExtras] = useState(false)
  const [galleryTarget, setGalleryTarget] = useState<{ id: string; name: string } | null>(null)

  // Sync default instructions & saved default selling price when selected product changes
  useEffect(() => {
    if (!p) return
    setInstructions(instrMap.get(p.id) || '')
    const defaultSell = !isAdmin && sellPriceMap.has(p.id) ? sellPriceMap.get(p.id)! : Number(p.price)
    setPrice(String((defaultSell / 100).toFixed(2)))
  }, [p?.id, isAdmin, instrMap, sellPriceMap])

  const selectedChannel = qrChannels.find((c) => c.id === selectedChannelId)
  const methodLabel = selectedChannel ? `${selectedChannel.label} (QR ${selectedChannel.slot})` : 'Cash'

  useEffect(() => {
    let live = true
    if (!selectedChannel?.qr_path) {
      setQrUrl('')
      return
    }
    fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'qrChannelUrl', input: { id: selectedChannel.id } }),
    })
      .then((r) => r.json().then((data) => ({ ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (live) setQrUrl(ok ? data.url || '' : '')
      })
      .catch(() => {
        if (live) setQrUrl('')
      })
    return () => {
      live = false
    }
  }, [selectedChannel])

  const unitCents = Math.max(0, Math.round(Number(price || 0) * 100))
  const discountCents = Math.max(0, Math.round(Number(discount || 0) * 100))
  const subtotal = unitCents * qty
  const netTotal = Math.max(0, subtotal - discountCents)
  const totalCost = isAdmin ? Number(p?.unitCost || 0) * qty : units.slice(0, qty).reduce((sum, item) => sum + Number(item.price || 0), 0)
  const profit = netTotal - totalCost

  const activeOrder = d.orders.find((o) => o.id === activeOrderId)
  const stage = deliveryCard ? 3 : activeOrder ? 2 : 1
  const recentCustomerPOs = d.orders.filter((o) => o.kind === 'Customer').slice(0, 8)
  const openResellerPO = (productId?: string) => {
    if (productId) {
      setId(productId)
      setQty(1)
    }
    setDiscount('0')
    setActiveOrderId('')
    setDeliveryCard(null)
    setPaidRef('')
    setShowExtras(false)
    setRequest(crypto.randomUUID())
    setPoModalOpen(true)
  }

  if (!isAdmin) {
    return (
      <>
        <SectionTitle
          title="Purchase order"
          subtitle="Pick an item to launch a focused checkout pop-up, copy negotiation gallery images, or manage up to 10 saved payment QRs."
        >
          <Button onClick={() => go('Settings')}>
            <QrCode size={15} /> My QRs ({qrChannels.length}/10)
          </Button>
          <Button variant="default" disabled={!products.length} onClick={() => openResellerPO()}>
            <Plus size={15} /> New Purchase Order
          </Button>
        </SectionTitle>

        <section className="panel" style={{ marginBottom: 17 }}>
          <div className="panelheader">
            <div>
              <h2>
                <ShoppingCart /> Items ready to sell
              </h2>
              <p>Click Create PO for a focused blurred-background checkout, or open Gallery to copy reference images during negotiation</p>
            </div>
            <span className="countpill">{products.length}</span>
          </div>
          {products.length > 0 ? (
            <div className="cataloggrid">
              {products.map((item) => {
                const sellCents = sellPriceMap.has(item.id) ? sellPriceMap.get(item.id)! : Number(item.price)
                const gCount = (d.gallery || []).filter((img) => img.product_id === item.id).length
                return (
                  <div className="catalogcard" key={item.id}>
                    <div className="productcell">
                      <ProductIcon name={item.name} />
                      <span>
                        <b>{item.name}</b>
                        <small>
                          {item.game} · {item.subtype}
                        </small>
                      </span>
                    </div>
                    <div className="kv" style={{ marginTop: 8 }}>
                      <span>Default sell</span>
                      <b className="amount">{php(sellCents, true)}</b>
                    </div>
                    <div className="kv">
                      <span>Available</span>
                      <b className="amount">{item.count}</b>
                    </div>
                    <div className="actions" style={{ marginTop: 'auto', paddingTop: 8 }}>
                      <Button size="sm" variant="default" onClick={() => openResellerPO(item.id)}>
                        <Plus size={13} /> Create PO
                      </Button>
                      <Button size="sm" onClick={() => setGalleryTarget({ id: item.id, name: item.name })}>
                        <ImageIcon size={13} /> Gallery{gCount > 0 ? ` (${gCount})` : ''}
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <Empty>No available stock in your inventory yet. Buy stock from Admin first.</Empty>
          )}
        </section>

        <section className="panel">
          <div className="panelheader">
            <div>
              <h2>
                <FileText /> Recent customer POs
              </h2>
              <p>Re-open any pending order to confirm payment and release codes</p>
            </div>
            <span className="countpill">{recentCustomerPOs.length}</span>
          </div>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Order / Item</th>
                  <th>Customer</th>
                  <th>Total</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {recentCustomerPOs.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <b>{o.product_name}</b>
                      <small style={{ display: 'block', color: 'var(--muted)' }}>
                        {o.order_number ? `Order #${o.order_number}` : o.id} · {o.qty} {o.qty === 1 ? 'unit' : 'units'}
                      </small>
                    </td>
                    <td>{o.buyer}</td>
                    <td className="amount">{php(o.total, true)}</td>
                    <td>{o.method}</td>
                    <td>
                      <Status value={o.status} />
                    </td>
                    <td>
                      {['Pending', 'Waiting for Payment'].includes(o.status) ? (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => {
                            setActiveOrderId(o.id)
                            setDeliveryCard(null)
                            setPaidRef('')
                            setPoModalOpen(true)
                          }}
                        >
                          <CheckCircle2 size={13} /> Mark PAID
                        </Button>
                      ) : (
                        <Button size="sm" onClick={() => ctx.openOrder(o.id)}>
                          View
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!recentCustomerPOs.length && <Empty>No customer orders yet. Click New Purchase Order above to start.</Empty>}
          </div>
        </section>

        {poModalOpen && (
          <Dialog
            wide
            title={
              stage === 3
                ? 'Released delivery card'
                : stage === 2 && activeOrder
                  ? `Waiting for payment · ${activeOrder.order_number ? `Order #${activeOrder.order_number}` : activeOrder.id}`
                  : 'New customer purchase order'
            }
            close={() => setPoModalOpen(false)}
          >
            <div className="stepper" aria-label="Customer PO stages" style={{ marginBottom: 14 }}>
              <span className={stage > 1 ? 'done' : 'active'}>
                <b>1</b> Order &amp; QR
              </span>
              <span className={stage > 2 ? 'done' : stage === 2 ? 'active' : ''}>
                <b>2</b> Confirm PAID
              </span>
              <span className={stage === 3 ? 'active' : ''}>
                <b>3</b> Release Code
              </span>
            </div>

            {stage === 3 && deliveryCard && (
              <>
                <DeliveryCard card={deliveryCard} toast={toast} />
                <div className="actionbar">
                  {deliveryCard.status === 'Delivering' && (
                    <Run
                      run={async () => {
                        await act('customerStatus', { id: deliveryCard.id, status: 'Completed', reference: '' }, 'Order marked completed')
                        setDeliveryCard({ ...deliveryCard, status: 'Completed' })
                      }}
                    >
                      Mark Completed
                    </Run>
                  )}
                  <Button variant="default" onClick={() => openResellerPO(p?.id)}>
                    New order
                  </Button>
                  <Button onClick={() => setPoModalOpen(false)}>Done</Button>
                </div>
              </>
            )}

            {stage === 2 && activeOrder && (
              <>
                <div className="po-focus-summary">
                  <div>
                    <small style={{ color: 'var(--muted)' }}>
                      {activeOrder.buyer} · {activeOrder.qty} × {activeOrder.product_name}
                      {Number(activeOrder.discount || 0) > 0 ? ` · -${php(activeOrder.discount, true)} discount` : ''}
                    </small>
                    <b style={{ display: 'block', fontSize: 18 }} className="amount">
                      {php(orderNetTotal(activeOrder), true)}
                    </b>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <small style={{ color: 'var(--muted)' }}>Profit</small>
                    <b
                      style={{ display: 'block' }}
                      className={orderProfit(activeOrder) >= 0 ? 'positive amount' : 'negative amount'}
                    >
                      {php(orderProfit(activeOrder), true)}
                    </b>
                  </div>
                </div>

                {qrUrl && (
                  <div className="qrbox" style={{ marginBottom: 14 }}>
                    <small>{activeOrder.method}</small>
                    <img className="paymentqr" src={qrUrl} alt="Reseller payment QR" />
                    <div className="actionbar" style={{ justifyContent: 'center' }}>
                      <Button size="sm" variant="default" onClick={() => copyImageToClipboard(qrUrl, toast, 'Payment QR')}>
                        <Copy size={13} /> Copy QR image
                      </Button>
                      <a className="btn outline sm" href={qrUrl} download={`order-${activeOrder.order_number || activeOrder.id}-qr.png`}>
                        <Download size={13} /> Download
                      </a>
                    </div>
                  </div>
                )}

                <Field label="Payment reference (optional)" wide>
                  <input value={paidRef} onChange={(e) => setPaidRef(e.target.value)} placeholder="Customer payment reference" />
                </Field>

                <div className="actionbar" style={{ marginTop: 14 }}>
                  <Run
                    primary
                    run={async () => {
                      const card = await act(
                        'releaseCustomerOrder',
                        { id: activeOrder.id, reference: paidRef },
                        'Order marked PAID · Code released',
                      )
                      setDeliveryCard(card)
                    }}
                  >
                    <CheckCircle2 size={15} /> PAID — Release Code
                  </Run>
                  <Run
                    run={async () => {
                      await act('customerStatus', { id: activeOrder.id, status: 'Cancelled', reference: '' }, 'Order cancelled')
                      setActiveOrderId('')
                      setPoModalOpen(false)
                    }}
                  >
                    Cancel order
                  </Run>
                </div>
              </>
            )}

            {stage === 1 && (
              <Form
                label="Create Order"
                run={async (f) => {
                  if (!p) throw Error('Select an available item from your inventory.')
                  const result = await act(
                    'customer',
                    {
                      request,
                      product: p.id,
                      qty,
                      price: unitCents,
                      discount: discountCents,
                      buyer: val(f, 'buyer'),
                      method: methodLabel,
                      instructions,
                      notes: val(f, 'notes'),
                      vouchUrl,
                      qrChannelId: selectedChannel?.id || null,
                      stageFlow: true,
                    },
                    'Order created · Waiting for Payment',
                  )
                  setActiveOrderId(result.id)
                  setRequest(crypto.randomUUID())
                }}
              >
                <Field label="Customer name" wide>
                  <input name="buyer" required maxLength={120} placeholder="Buyer name or handle" />
                </Field>

                <Field label="Item" wide>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <select
                      required
                      style={{ flex: 1 }}
                      value={p?.id || ''}
                      onChange={(e) => {
                        setId(e.target.value)
                        setQty(1)
                      }}
                    >
                      {!products.length && <option value="">No available stock</option>}
                      {groupedByHierarchy.map(([groupLabel, items]) => (
                        <optgroup key={groupLabel} label={groupLabel}>
                          {items.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} ({item.count} avail)
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    {p && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setGalleryTarget({ id: p.id, name: p.name })}
                        title="Open item reference gallery"
                      >
                        <ImageIcon size={14} /> Gallery ({(d.gallery || []).filter((img) => img.product_id === p.id).length})
                      </Button>
                    )}
                  </div>
                </Field>

                <Field label={`Qty (${max} avail)`}>
                  <input type="number" min={1} max={max || 1} value={qty || ''} required onChange={(e) => setQty(Number(e.target.value))} />
                </Field>
                <Field label="Unit sell price (₱)">
                  <input type="number" min="0" step=".01" required value={price} onChange={(e) => setPrice(e.target.value)} />
                </Field>
                <Field label="Discount (₱)" wide>
                  <input type="number" min="0" step=".01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                </Field>

                <div className="field wide">
                  <span className="fieldlabel-row">
                    <span>Payment method ({qrChannels.length}/10 saved QRs)</span>
                    <button type="button" className="locktoggle" onClick={() => { setPoModalOpen(false); go('Settings') }}>
                      <Settings2 size={11} /> Manage QRs
                    </button>
                  </span>
                  <div className="po-qr-grid">
                    {qrChannels.slice(0, 10).map((ch, idx) => (
                      <button
                        type="button"
                        key={ch.id}
                        className={'po-qr-pill ' + (selectedChannelId === ch.id ? 'active' : '')}
                        onClick={() => setSelectedChannelId(ch.id)}
                      >
                        <small>QR {ch.slot || idx + 1}</small>
                        <b>{ch.label}</b>
                      </button>
                    ))}
                    <button
                      type="button"
                      className={'po-qr-pill ' + (selectedChannelId === 'cash' ? 'active' : '')}
                      onClick={() => setSelectedChannelId('cash')}
                    >
                      <small>Direct</small>
                      <b>Cash</b>
                    </button>
                  </div>
                </div>

                {selectedChannel && qrUrl && (
                  <div className="qrbox wide" style={{ padding: 12 }}>
                    <small>
                      QR {selectedChannel.slot} · {selectedChannel.label}
                    </small>
                    <img className="paymentqr" style={{ maxWidth: 160 }} alt={selectedChannel.label + ' QR'} src={qrUrl} />
                    <div className="actionbar" style={{ justifyContent: 'center', marginTop: 6 }}>
                      <Button type="button" size="sm" onClick={() => copyImageToClipboard(qrUrl, toast, `${selectedChannel.label} QR`)}>
                        <Copy size={12} /> Copy QR
                      </Button>
                    </div>
                  </div>
                )}

                <div className="po-focus-summary wide">
                  <div>
                    <small style={{ color: 'var(--muted)' }}>
                      Net total{discountCents > 0 ? ` (${php(subtotal, true)} - ${php(discountCents, true)})` : ''}
                    </small>
                    <b style={{ display: 'block', fontSize: 17 }} className="amount">
                      {php(netTotal, true)}
                    </b>
                  </div>
                  <div>
                    <small style={{ color: 'var(--muted)' }}>Cost</small>
                    <b style={{ display: 'block' }} className="amount">
                      {php(totalCost, true)}
                    </b>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <small style={{ color: 'var(--muted)' }}>Profit</small>
                    <b style={{ display: 'block' }} className={profit >= 0 ? 'positive amount' : 'negative amount'}>
                      {php(profit, true)}
                    </b>
                  </div>
                </div>

                <div className="field wide">
                  <button type="button" className="textlink" onClick={() => setShowExtras((v) => !v)}>
                    {showExtras ? 'Hide optional note / instructions / vouch link' : '+ Optional: custom message, instructions, vouch link'}
                  </button>
                </div>

                {showExtras && (
                  <>
                    <Field label="Instructions (auto-filled)" wide>
                      <textarea rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
                    </Field>
                    <Field label="Custom message (optional)" wide>
                      <textarea name="notes" rows={2} placeholder="Thank you note for buyer" />
                    </Field>
                    <Field label="Link for Vouch (optional)" wide>
                      <input type="url" value={vouchUrl} onChange={(e) => setVouchUrl(e.target.value)} placeholder="https://..." />
                    </Field>
                  </>
                )}
              </Form>
            )}
          </Dialog>
        )}

        {galleryTarget && <ItemGalleryDialog product={galleryTarget} d={d} act={act} toast={toast} close={() => setGalleryTarget(null)} />}
      </>
    )
  }

  return (
    <>
      <SectionTitle
        title="Customer purchase order"
        subtitle="Create a customer order with your labeled payment QR, confirm payment, and release a copy-ready delivery card."
      >
        {stage > 1 && (
          <Button
            onClick={() => {
              setActiveOrderId('')
              setDeliveryCard(null)
              setPaidRef('')
              setRequest(crypto.randomUUID())
            }}
          >
            New Customer PO
          </Button>
        )}
      </SectionTitle>

      <div className="stepper" aria-label="Customer PO stages" style={{ marginBottom: 18 }}>
        <span className={stage > 1 ? 'done' : 'active'}>
          <b>1</b> Create Order &amp; Payment QR
        </span>
        <span className={stage > 2 ? 'done' : stage === 2 ? 'active' : ''}>
          <b>2</b> Waiting for Payment → PAID
        </span>
        <span className={stage === 3 ? 'active' : ''}>
          <b>3</b> Released Delivery Card
        </span>
      </div>

      {stage === 3 && deliveryCard && (
        <section className="panel formpanel" style={{ maxWidth: 720 }}>
          <DeliveryCard card={deliveryCard} toast={toast} />
          <div className="actionbar">
            {deliveryCard.status === 'Delivering' && (
              <Run
                run={async () => {
                  await act('customerStatus', { id: deliveryCard.id, status: 'Completed', reference: '' }, 'Order marked completed')
                  setDeliveryCard({ ...deliveryCard, status: 'Completed' })
                }}
              >
                Mark Completed
              </Run>
            )}
            <Button
              onClick={() => {
                setActiveOrderId('')
                setDeliveryCard(null)
                setPaidRef('')
                setRequest(crypto.randomUUID())
              }}
            >
              Create another order
            </Button>
          </div>
        </section>
      )}

      {stage === 2 && activeOrder && (
        <div className="commercegrid">
          <section className="panel formpanel">
            <div className="receiptbrand" style={{ marginBottom: 14 }}>
              <div>
                <small>Stage 2 · Order Tracking &amp; Payment Confirmation</small>
                <h2 style={{ marginTop: 4 }}>
                  {activeOrder.order_number ? `Order #${activeOrder.order_number}` : activeOrder.id}
                </h2>
              </div>
              <Status value={activeOrder.status} />
            </div>
            <div className="kv">
              <span>Customer</span>
              <b>{activeOrder.buyer}</b>
            </div>
            <div className="kv">
              <span>Item</span>
              <b>
                {activeOrder.qty} × {activeOrder.product_name}
              </b>
            </div>
            <div className="kv">
              <span>Payment Method</span>
              <b>{activeOrder.method}</b>
            </div>
            <div className="kv">
              <span>Total</span>
              <b>{php(Number(activeOrder.total) + Number(activeOrder.discount || 0), true)}</b>
            </div>
            <div className="kv">
              <span>- Discount</span>
              <b>-{php(Number(activeOrder.discount || 0), true)}</b>
            </div>
            <div className="kv total">
              <span>Net Total</span>
              <b>{php(orderNetTotal(activeOrder), true)}</b>
            </div>
            <div className="kv">
              <span>Total Cost</span>
              <b>{php(activeOrder.cost, true)}</b>
            </div>
            <div className="kv">
              <span>Profit</span>
              <b className={orderProfit(activeOrder) >= 0 ? 'positive' : 'negative'}>
                {php(orderProfit(activeOrder), true)}
              </b>
            </div>

            <div style={{ marginTop: 18 }}>
              <Field label="Payment reference (optional)">
                <input
                  value={paidRef}
                  onChange={(e) => setPaidRef(e.target.value)}
                  placeholder="Enter customer payment reference"
                />
              </Field>
            </div>
            <div className="actionbar">
              <Run
                primary
                run={async () => {
                  const card = await act(
                    'releaseCustomerOrder',
                    { id: activeOrder.id, reference: paidRef },
                    'Order marked PAID · Code released for delivery',
                  )
                  setDeliveryCard(card)
                }}
              >
                <CheckCircle2 size={15} /> PAID — Click to release code/product
              </Run>
              <Run
                run={async () => {
                  await act('customerStatus', { id: activeOrder.id, status: 'Cancelled', reference: '' }, 'Order cancelled')
                  setActiveOrderId('')
                }}
              >
                Cancel order
              </Run>
            </div>
          </section>

          <section className="panel formpanel summarycard">
            <h2>
              <CreditCard /> Customer Payment QR
            </h2>
            {qrUrl ? (
              <div className="qrbox">
                <small>{methodLabel}</small>
                <img className="paymentqr" src={qrUrl} alt="Reseller payment QR" />
                {selectedChannel && (
                  <p>{[selectedChannel.account_name, selectedChannel.account_number].filter(Boolean).join(' · ')}</p>
                )}
                <a className="btn outline" href={qrUrl} download={`order-${activeOrder.order_number || activeOrder.id}-qr.png`}>
                  <Download size={14} /> Download QR
                </a>
              </div>
            ) : (
              <p className="notice">Share your payment details with {activeOrder.buyer}, then click PAID to release the code and delivery card.</p>
            )}
          </section>
        </div>
      )}

      {stage === 1 && (
        <div className="commercegrid">
          <section className="panel formpanel">
            <h2>
              <FileText /> Stage 1 · Create order &amp; select payment QR
            </h2>
            <Form
              label="Checkout · Create Order"
              run={async (f) => {
                if (!p) throw Error('Select an available item from your inventory.')
                const result = await act(
                  'customer',
                  {
                    request,
                    product: p.id,
                    qty,
                    price: unitCents,
                    discount: discountCents,
                    buyer: val(f, 'buyer'),
                    method: methodLabel,
                    instructions,
                    notes: val(f, 'notes'),
                    vouchUrl,
                    qrChannelId: selectedChannel?.id || null,
                    stageFlow: true,
                  },
                  'Order created · Waiting for Payment',
                )
                setActiveOrderId(result.id)
                setRequest(crypto.randomUUID())
              }}
            >
              <Field label="Customer name" wide>
                <input name="buyer" required maxLength={120} placeholder="Buyer name or handle" />
              </Field>
              <Field label="Select item (Game → Category → Sub-type)" wide>
                <select
                  required
                  value={p?.id || ''}
                  onChange={(e) => {
                    setId(e.target.value)
                    setQty(1)
                  }}
                >
                  {!products.length && <option value="">No available stock in your inventory</option>}
                  {groupedByHierarchy.map(([groupLabel, items]) => (
                    <optgroup key={groupLabel} label={groupLabel}>
                      {items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} ({item.count} available)
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </Field>
              <Field label={'Quantity · ' + max + ' available'}>
                <input type="number" min={1} max={max || 1} value={qty || ''} required onChange={(e) => setQty(Number(e.target.value))} />
              </Field>
              <Field label="Unit selling price (₱)">
                <input type="number" min="0" step=".01" required value={price} onChange={(e) => setPrice(e.target.value)} />
              </Field>
              <Field label="Manual discount (₱ · optional)">
                <input type="number" min="0" step=".01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
              </Field>
              <Field label="Select payment method (Your saved QRs)">
                <select value={selectedChannelId} onChange={(e) => setSelectedChannelId(e.target.value)}>
                  {qrChannels.map((ch, idx) => (
                    <option key={ch.id} value={ch.id}>
                      QR {ch.slot || idx + 1} · {ch.label}
                    </option>
                  ))}
                  <option value="cash">Cash / Direct</option>
                </select>
              </Field>
              <Field label="Instructions (auto-populated from saved item instructions)" wide>
                <textarea rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Auto-filled when saved in My Inventory" />
              </Field>
              <Field label="Custom Message (optional)" wide>
                <textarea name="notes" rows={2} placeholder="Thank you note or delivery remark for the buyer" />
              </Field>
              <Field label="Link for Vouch (optional)" wide>
                <input type="url" value={vouchUrl} onChange={(e) => setVouchUrl(e.target.value)} placeholder="https://..." />
              </Field>
            </Form>
          </section>

          <section className="panel formpanel summarycard">
            <h2>
              <CreditCard /> Order summary
            </h2>
            <div className="kv">
              <span>Item</span>
              <b>{p?.name || '—'}</b>
            </div>
            <div className="kv">
              <span>Quantity</span>
              <b>{qty}</b>
            </div>
            <div className="kv">
              <span>Total</span>
              <b>{php(subtotal, true)}</b>
            </div>
            <div className="kv">
              <span>- Discount</span>
              <b>-{php(discountCents, true)}</b>
            </div>
            <div className="kv total">
              <span>Net Total</span>
              <b>{php(netTotal, true)}</b>
            </div>
            <div className="kv">
              <span>Total Cost</span>
              <b>{php(totalCost, true)}</b>
            </div>
            <div className="kv">
              <span>Profit</span>
              <b className={profit >= 0 ? 'positive' : 'negative'}>{php(profit, true)}</b>
            </div>

            {selectedChannel ? (
              qrUrl ? (
                <div className="qrbox">
                  <small>
                    QR {selectedChannel.slot} · {selectedChannel.label}
                  </small>
                  <img className="paymentqr" alt={selectedChannel.label + ' QR'} src={qrUrl} />
                  <p>{[selectedChannel.account_name, selectedChannel.account_number].filter(Boolean).join(' · ')}</p>
                  <div className="actionbar" style={{ justifyContent: 'center' }}>
                    <a className="btn outline" href={qrUrl} download={`qr-${selectedChannel.slot}-${selectedChannel.label}.png`}>
                      <Download size={14} /> Download QR
                    </a>
                    <Button onClick={() => setQrDialog(qrUrl)}>
                      <ScanLine size={14} /> Enlarge
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="notice">
                  <p>No QR image uploaded for {selectedChannel.label} yet.</p>
                  <Button size="sm" onClick={() => go('Settings')}>
                    <Settings2 size={13} /> Upload QR in Settings
                  </Button>
                </div>
              )
            ) : (
              <div className="notice">
                <p>Save labeled QR codes (QR 1, QR 2, QR 3) in Settings to display them here.</p>
                <Button size="sm" onClick={() => go('Settings')}>
                  <Settings2 size={13} /> Manage my QRs
                </Button>
              </div>
            )}
          </section>
        </div>
      )}

      {qrDialog && (
        <Dialog title="Your customer payment QR" close={() => setQrDialog('')}>
          <img className="paymentqr" alt="Reseller payment QR" src={qrDialog} />
        </Dialog>
      )}
    </>
  )
}

export function Checkout(ctx: Ctx & { customer: boolean; selected?: string }) {
  return ctx.customer ? <CustomerPOFlow {...ctx} /> : <BuyStockFlow {...ctx} />
}

export function OrderDetail(ctx: Ctx & { o: Row; close: () => void }) {
  const { d, o, act, refresh, close, toast } = ctx
  const [extra, X] = useState<Row>({})
  const [card, setCard] = useState<Row | null>(null)
  const [error, E] = useState('')
  const [now, N] = useState(Date.now())
  const [confirm, C] = useState(false)
  const [reportingDefect, setReportingDefect] = useState(false)
  const admin = d.user.role === 'ADMIN'
  const isReseller = d.user.role === 'RESELLER'
  const isShop = o.kind === 'Shop'
  const purchase = o.kind === 'Purchase'
  const auto = o.method === 'QR Ph'
  const pending = ['Pending', 'Awaiting Payment', 'Waiting for Payment'].includes(o.status)
  const orderDefects = (d.defectiveReports || []).filter((r) => r.order_id === o.id)
  const reportedDefectQty = orderDefects.reduce((s, r) => s + Number(r.qty || 0), 0)
  const canReportDefect =
    isReseller &&
    ((purchase && o.status === 'Completed') || (!purchase && !isShop && ['Delivering', 'Completed'].includes(o.status))) &&
    reportedDefectQty < Number(o.qty || 1)

  useEffect(() => {
    let live = true
    async function read() {
      if (isShop) {
        if (o.status === 'Pending' && (o.method === 'GCash' || o.method === 'Bank transfer')) {
          const t = o.method === 'Bank transfer' ? 'bank' : 'gcash'
          const s = await fetch('/api/action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ op: 'resellerQr', input: { reseller: o.reseller_id, type: t } }),
          })
          const qr = await s.json()
          if (s.ok && live) X({ qr: qr.url })
        }
        return
      }
      if (!purchase) {
        if (['Delivering', 'Completed'].includes(o.status) && o.owner_id === d.user.id) {
          const r = await fetch('/api/action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ op: 'deliveryCard', input: { id: o.id } }),
          })
          const data = await r.json()
          if (r.ok && live) setCard(data)
        } else if (pending && o.qr_channel_id) {
          const r = await fetch('/api/action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ op: 'qrChannelUrl', input: { id: o.qr_channel_id } }),
          })
          const data = await r.json()
          if (r.ok && live) X({ qr: data.url })
        }
        return
      }
      const r = await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'payment', input: { id: o.id } }),
      })
      const data = await r.json()
      if (!r.ok) {
        throw Error(data.error)
      }
      if (live) X(data)
    }
    read().catch((e) => {
      if (live) E(e.message)
    })
    return () => {
      live = false
    }
  }, [o.id, o.status, o.reseller_id, o.qr_channel_id, isShop, purchase, auto, pending, admin, o.method])

  const checkStatus = useCallback(async () => {
    const res = await fetch('/api/orders/' + encodeURIComponent(o.id) + '/status', { cache: 'no-store' })
    const result = await res.json()
    if (!res.ok) throw Error(result.error)
    if (result.status !== o.status) await refresh()
  }, [o.id, o.status, refresh])

  useEffect(() => {
    if (!pending || !purchase) return
    const timer = setInterval(() => N(Date.now()), 1000)
    const poll = setInterval(() => checkStatus().catch((e) => E(e.message)), 5000)
    return () => {
      clearInterval(timer)
      clearInterval(poll)
    }
  }, [pending, purchase, checkStatus])

  const seconds = Math.max(0, Math.floor((+new Date(o.expires_at) - now) / 1000))
  async function change(op: string, input: Row = {}) {
    await act(op, { id: o.id, ...input }, 'Order updated')
    C(false)
  }
  const step = o.status === 'Completed' ? 3 : o.status === 'Pending Verification' ? 2 : ['Pending', 'Awaiting Payment'].includes(o.status) ? 1 : 0

  return (
    <Dialog title={pending && (purchase || isShop) ? 'Payment details' : 'Order details'} close={close}>
      <div className="receiptbrand">
        <Brand />
        <Status value={statusLabel(o)} />
      </div>
      <div className="orderid">
        {o.order_number ? `Order #${o.order_number} · ` : ''}
        {o.id} · {timestamp(o.created_at)}
      </div>
      {purchase && step > 0 && (
        <div className="stepper" aria-label="Order progress">
          {(['Pending Payment', 'Waiting for Admin Verification', 'Confirmed'] as const).map((label, i) => (
            <span key={label} className={step > i + 1 ? 'done' : step === i + 1 ? 'active' : ''}>
              <b>{i + 1}</b>
              {label}
            </span>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="formerror">
          {error}
        </p>
      )}
      {card && <DeliveryCard card={card} toast={toast} />}
      {orderDefects.length > 0 && (
        <div className="notice" style={{ marginBottom: 14 }}>
          {orderDefects.map((r) => (
            <div key={r.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <b>
                  <AlertTriangle size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                  Defective report ({r.qty} {Number(r.qty) === 1 ? 'unit' : 'units'})
                </b>
                <Status value={r.status} />
              </div>
              <small>Reseller note: {r.reseller_notes}</small>
              {r.admin_notes && <small>Admin note: {r.admin_notes}</small>}
              {r.replacement_code && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
                  <small style={{ color: 'var(--good)' }}>
                    Replacement: <code>{r.replacement_code}</code>
                  </small>
                  <Button
                    size="sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(r.replacement_code)
                      toast('Replacement code copied')
                    }}
                  >
                    <Copy size={12} /> Copy
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {extra.qr && pending && (
        <div className="qrbox">
          <small>{purchase ? `Admin ${o.method} QR` : isShop ? `${o.seller_name} payment QR` : 'Your customer payment QR'}</small>
          <img className="paymentqr" src={extra.qr} alt="Scan the payment QR" />
          <a className="btn outline" href={extra.qr} download={o.id + '.png'}>
            <Download size={14} /> Download QR
          </a>
        </div>
      )}
      {[
        ['Product', o.product_name],
        ['Buyer', o.buyer],
        ['Quantity', o.qty],
        ['Unit price', php(o.price, true)],
        ['Discount', php(o.discount, true)],
        ['Total amount', php(o.total, true)],
        ['Payment channel', o.method],
        ['Seller', purchase ? d.merchantName : isShop ? o.seller_name : d.user.name],
        ['Payment status', o.payment_status],
        ['Reference', o.reference || '—'],
        ...(o.notes ? [['Custom Message', o.notes]] : []),
        ...(o.instructions ? [['Instructions', o.instructions]] : []),
        ...(o.vouch_url ? [['Link for Vouch', o.vouch_url]] : []),
      ].map(([k, v]) => (
        <div key={k} className="kv">
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
      {purchase && pending && (
        <div className="kv">
          <span>Reservation expires in</span>
          <b>
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
          </b>
        </div>
      )}
      {pending && purchase && !auto && !admin && (
        <Form
          label="Submit for Admin Verification"
          run={async (f) => {
            const file = f.get('file') as File
            const path = file?.size ? await upload(file, 'proof') : ''
            await change('proof', { path, reference: val(f, 'reference') })
          }}
        >
          <Field label="Transaction reference" wide>
            <input name="reference" minLength={4} placeholder="Enter payment reference number" required />
          </Field>
          <Field label="Proof of payment screenshot (optional)" wide>
            <input name="file" type="file" accept="image/png,image/jpeg,image/webp" />
          </Field>
        </Form>
      )}
      {isShop && o.status === 'Pending' && (
        <Form label="Submit payment reference" run={async (f) => change('shopPay', { reference: val(f, 'reference') })}>
          <Field label="Payment reference" wide>
            <input name="reference" minLength={4} defaultValue={o.reference || ''} placeholder="Enter your GCash / bank transfer reference" required />
          </Field>
        </Form>
      )}
      {extra.proof && (
        <div className="qrbox">
          <small>Submitted payment proof</small>
          <img className="proofimg" src={extra.proof} alt="Uploaded payment proof" />
          <a className="textlink" target="_blank" rel="noreferrer" href={extra.proof}>
            Open full image <ExternalLink size={13} />
          </a>
        </div>
      )}
      {purchase && !auto && ['Pending', 'Awaiting Payment', 'Pending Verification'].includes(o.status) && admin && (
        <div className="actionbar">
          <Button variant="default" onClick={() => C(true)}>
            <CheckCircle2 size={14} /> {o.status === 'Pending Verification' ? 'Approve & transfer stock' : 'Pre-confirm & transfer stock'}
          </Button>
          {o.status === 'Pending Verification' && <Run run={() => change('reject')}>Reject payment</Run>}
        </div>
      )}
      {confirm && (
        <div className="notice">
          <p>
            Confirm that {php(o.total, true)} reached the receiving account for reference <b>{o.reference || '—'}</b>. Confirming will immediately transfer {o.qty} {o.qty === 1 ? 'unit' : 'units'} into {o.buyer}&apos;s inventory.
          </p>
          <Run primary run={() => change('approve')}>
            Confirm receipt and transfer stock
          </Run>
        </div>
      )}
      {!purchase && !isShop && pending && (
        <div className="actionbar">
          <Run
            primary
            run={async () => {
              const released = await act('releaseCustomerOrder', { id: o.id, reference: o.reference || '' }, 'Order marked PAID · Code released')
              setCard(released)
            }}
          >
            <CheckCircle2 size={14} /> PAID — Click to release code/product
          </Run>
        </div>
      )}
      {reportingDefect && canReportDefect && (
        <div className="notice" style={{ marginTop: 12 }}>
          <Form
            label="Submit defective report"
            run={async (f) => {
              await act(
                'reportDefective',
                {
                  orderId: o.id,
                  orderKind: o.kind,
                  qty: Number(val(f, 'qty') || 1),
                  notes: val(f, 'notes'),
                },
                'Defective item reported · Admin notified',
              )
              setReportingDefect(false)
            }}
          >
            <Field label="Defective units">
              <input
                name="qty"
                type="number"
                min={1}
                max={Math.max(1, Number(o.qty || 1) - reportedDefectQty)}
                defaultValue={1}
                required
              />
            </Field>
            <Field label="Defect reason / notes" wide>
              <textarea
                name="notes"
                rows={3}
                minLength={3}
                required
                placeholder="Describe why this item is defective…"
              />
            </Field>
          </Form>
        </div>
      )}
      <div className="actionbar">
        {canReportDefect && (
          <Button onClick={() => setReportingDefect((v) => !v)}>
            <AlertTriangle size={14} /> {reportingDefect ? 'Hide defect form' : 'Report defective'}
          </Button>
        )}
        {!purchase && !isShop && ['Paid', 'Delivering'].includes(o.status) && (
          <Run primary run={() => change('customerStatus', { status: 'Completed', reference: '' })}>
            Mark completed
          </Run>
        )}
        {pending && (
          <Run run={() => (purchase ? change('cancel') : isShop ? change('shopCancel') : change('customerStatus', { status: 'Cancelled', reference: '' }))}>
            Cancel {purchase ? 'payment' : 'order'}
          </Run>
        )}
        {purchase && pending && (
          <Run
            run={async () => {
              await checkStatus()
              toast('Payment status checked')
            }}
          >
            <RefreshCw size={14} /> Refresh payment status
          </Run>
        )}
        <Button onClick={() => download(o.id + '.txt', receipt(o))}>
          <ArrowDownToLine size={14} /> Download receipt
        </Button>
      </div>
    </Dialog>
  )
}
