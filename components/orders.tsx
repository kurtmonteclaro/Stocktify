'use client'
import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {AlertTriangle,ArrowDownToLine,CheckCircle2,ChevronLeft,ChevronRight,Copy,Download,ExternalLink,FileText,Image as ImageIcon,Plus,QrCode,RefreshCw,Settings2,ShoppingCart,StickyNote} from 'lucide-react'
import {Button} from './ui/button'
import {Dialog} from './ui/dialog'
import {CollapsiblePanel,FilterBar} from './panels'
import {Form,Run,val} from './forms'
import {ItemGalleryDialog,copyImageToClipboard} from './gallery'
import {type Ctx,type Row,type SaleDraft,Brand,Empty,Field,ProductIcon,SectionTitle,SearchBox,Status,csv,date,download,isUnpaid,needsVerification,php,receipt,statusLabel,upload,timestamp} from './shared'

import {facebookLink} from '@/lib/facebook'
import {formatCodes,parseAccount} from '@/lib/account-format'

function formatDeliveryCopy(card: Row) {
  const codes: string[] = Array.isArray(card.codes) ? card.codes : []
  const codeText = codes.some(parseAccount) ? formatCodes(codes, card.product_name) : `Code: ${codes.join('\n') || '—'}`
  const parts = [
    `Item: ${card.product_name || '—'}`,
    codeText,
    `Instructions: ${card.instructions || '—'}`,
  ]
  if (card.notes && String(card.notes).trim()) {
    parts.push(String(card.notes).trim())
  }
  if (card.vouch_url && String(card.vouch_url).trim()) {
    parts.push(`Link for Vouch: ${String(card.vouch_url).trim()}`)
  }
  return parts.join('\n\n')
}

export function DeliveryCard({ card, toast }: { card: Row; toast: (m: string) => void }) {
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
        <span className="deliverylabel">Item:</span>
        <div className="deliveryval">{card.product_name || '—'}</div>
      </div>
      <div className="deliveryrow">
        <span className="deliverylabel">{codes.some(parseAccount) ? 'Account:' : 'Code:'}</span>
        <pre className="deliverycode">{codes.length ? formatCodes(codes, card.product_name) : '—'}</pre>
      </div>
      <div className="deliveryrow">
        <span className="deliverylabel">Instructions:</span>
        <div className="deliveryval">{card.instructions || '—'}</div>
      </div>
      {card.notes && String(card.notes).trim() && (
        <div className="deliveryrow">
          <div className="deliveryval">{card.notes}</div>
        </div>
      )}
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
      (view !== 'Transactions' || isReseller || o.payment_status === 'Paid' || isUnpaid(o) || o.status === 'Refunded'),
  )
  const awaitingCount = base.filter(needsVerification).length
  const pendingPayCount = base.filter((o) => ['Pending', 'Awaiting Payment', 'Waiting for Payment'].includes(o.status)).length
  const tabFiltered = base.filter((o) => {
    if (view === 'Transactions' || tab === 'all') return true
    if (tab === 'verify') return needsVerification(o)
    if (tab === 'pending') return ['Pending', 'Awaiting Payment', 'Waiting for Payment'].includes(o.status)
    if (tab === 'completed') return ['Completed', 'Delivering'].includes(o.status)
    if (tab === 'closed') return ['Cancelled', 'Failed', 'Expired', 'Refunded'].includes(o.status)
    return true
  })
  const list = tabFiltered
    .filter(
      (o) =>
        (status === 'All statuses' || statusLabel(o) === status) &&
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
  const panelId = ctx.owner ? 'reseller-orders' : view === 'Transactions' ? 'transactions' : 'orders'
  const waitingDefects = (d.defectiveReports || []).filter((r) => r.status === 'Pending').length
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
                'mk-gaming-supply-' + view.toLowerCase() + '.csv',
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
              {c > 0 && k !== 'all' ? ` (${c})` : ''}
            </button>
          ))}
        </div>
      )}
      <CollapsiblePanel
        id={panelId}
        title={ctx.owner ? 'Purchase history' : 'Order list'}
        icon={ShoppingCart}
        defaultCollapsed={Boolean(ctx.owner)}
        summaryBadge={[list.length, awaitingCount > 0 && { text: `${awaitingCount} to verify`, tone: 'alert' }, (status !== 'All statuses' || search || tab !== 'all') && { text: 'Filtered', tone: 'alert' }]}
      >
        <FilterBar
          id={panelId + '-filters'}
          active={[status !== 'All statuses', sort !== 'Newest first'].filter(Boolean).length}
          clear={() => {
            T('All statuses')
            G('Newest first')
            P(0)
          }}
          search={<SearchBox
            value={search}
            set={(v) => {
              S(v)
              P(0)
            }}
            placeholder="Search orders, buyers, or products…"
          />}
        >
          <select
            aria-label="Filter status"
            value={status}
            onChange={(e) => {
              T(e.target.value)
              P(0)
            }}
          >
            {['All statuses', ...new Set(base.map(statusLabel))].map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          <select aria-label="Sort orders" value={sort} onChange={(e) => G(e.target.value)}>
            <option>Newest first</option>
            <option>Oldest first</option>
            <option>Highest amount</option>
          </select>
        </FilterBar>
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
                      {needsVerification(o) ? (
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
      </CollapsiblePanel>
      {isReseller && !ctx.owner && (d.defectiveReports || []).length > 0 && (
        <CollapsiblePanel
          id="my-defective"
          title="Reported defective items"
          icon={AlertTriangle}
          defaultCollapsed
          summaryBadge={[(d.defectiveReports || []).length, waitingDefects > 0 && { text: `${waitingDefects} pending`, tone: 'alert' }]}
        >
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
                      <code style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{formatCodes(r.defective_code) || '—'}</code>
                    </td>
                    <td>
                      {r.replacement_code ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <code style={{ fontSize: 12, whiteSpace: 'pre-wrap', color: 'var(--good)' }}>{formatCodes(r.replacement_code)}</code>
                          <Button
                            size="sm"
                            onClick={async () => {
                              await navigator.clipboard.writeText(formatCodes(r.replacement_code))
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
        </CollapsiblePanel>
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

export function PriceBreakdown({ subtotal, discount, total, cost, profit }: { subtotal: number; discount: number; total: number; cost: number; profit: number }) {
  return (
    <div className="pricebreakdown wide">
      {discount > 0 && (
        <>
          <div>
            <span>Subtotal</span>
            <b>{php(subtotal, true)}</b>
          </div>
          <div>
            <span>Discount</span>
            <b>-{php(discount, true)}</b>
          </div>
        </>
      )}
      <div className="pricebreakdown-total">
        <span>Net total</span>
        <b>{php(total, true)}</b>
      </div>
      <div>
        <span>Cost</span>
        <b>{php(cost, true)}</b>
      </div>
      <div>
        <span>Profit</span>
        <b className={profit >= 0 ? 'positive' : 'negative'}>{php(profit, true)}</b>
      </div>
    </div>
  )
}

export function CustomerPOFlow(ctx: Ctx & { selected?: string; draft?: SaleDraft }) {
  const { d, act, go, toast } = ctx
  const draft = ctx.draft?.form
  const isAdmin = d.user.role === 'ADMIN'
  const available = d.stock.filter((s) => s.state === 'Available')
  const instrMap = useMemo(() => new Map<string, string>((d.instructions || []).map((r) => [r.product_id, r.instructions || ''])), [d.instructions])
  const limitMap = useMemo(() => new Map<string, Row>((d.instructions || []).map((r) => [r.product_id, r])), [d.instructions])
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

  // Admin can also sell straight to a reseller. Tester accounts only ever see test stock.
  // "to:<reseller id>" opens the popup ready to deliver to that reseller.
  const directTo = isAdmin && ctx.selected?.startsWith('to:') ? ctx.selected.slice(3) : ''
  const [toReseller, setToReseller] = useState<boolean>(draft?.toReseller ?? Boolean(directTo))
  const [resellerId, setResellerId] = useState<string>(draft?.resellerId ?? directTo)
  const [paid, setPaid] = useState<boolean>(draft?.paid ?? false)
  const [directMethod, setDirectMethod] = useState<string>(draft?.directMethod ?? 'Cash')
  const [customerName, setCustomerName] = useState<string>(draft?.customerName ?? '')
  const [buyerLink, setBuyerLink] = useState<string>(draft?.buyerLink ?? '')
  const resellers = isAdmin ? (d.resellers || []).filter((r) => !r.suspended && r.approval === 'approved') : []
  const buyer = toReseller ? resellers.find((r) => r.id === resellerId) : undefined
  const saleProducts = useMemo(
    () =>
      buyer?.is_tester
        ? (d.testProducts || []).filter((t: Row) => t.available > 0).map((t: Row) => ({ ...t, price: Number(t.price), unitCost: Number(t.cost || 0), count: Number(t.available) }) as Row)
        : (products as Row[]),
    [buyer?.is_tester, d.testProducts, products],
  )

  const groupedByHierarchy = useMemo(() => {
    const map = new Map<string, Row[]>()
    for (const prod of saleProducts) {
      const key = `${prod.game} → ${prod.category} → ${prod.subtype}`
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(prod)
    }
    return Array.from(map.entries())
  }, [saleProducts])

  const qrChannels = (d.qrChannels || []).filter((c) => c.enabled)

  const [id, setId] = useState<string>(draft?.id ?? (directTo ? '' : ctx.selected || ''))
  const p = saleProducts.find((r) => r.id === id) || saleProducts[0]
  const units = isAdmin ? [] : available.filter((s) => s.product_id === p?.id)
  const max = isAdmin ? Number(p?.count || 0) : units.length

  const [qty, setQty] = useState<number>(draft?.qty ?? 1)
  const [priceTyped, setPriceTyped] = useState<boolean>(draft?.priceTyped ?? false)
  const presetFor = (product?: Row, reseller?: Row) => (d.pricing || []).find((r) => r.owner_id === reseller?.id && r.product_id === product?.id)
  // Resellers pay their own preset price, or the item's standard price. Customers pay your saved default.
  const sellCentsFor = (product: Row, reseller?: Row, direct = toReseller) =>
    Number(direct ? (presetFor(product, reseller)?.price ?? product.price) : (sellPriceMap.get(product.id) ?? product.price))
  const minQty = Number(limitMap.get(p?.id)?.min_qty || 1)
  const savedMax = Number(limitMap.get(p?.id)?.max_qty || 0)
  const maxQty = savedMax ? Math.min(savedMax, max) : max
  const [editDefaults, setEditDefaults] = useState(false)
  const [draftMin, setDraftMin] = useState('1')
  const [draftMax, setDraftMax] = useState('')
  const [savingDefaults, setSavingDefaults] = useState(false)
  const initialSellCents = p ? sellCentsFor(p) : 0
  const [price, setPrice] = useState<string>(() => draft?.price ?? (p ? String((initialSellCents / 100).toFixed(2)) : ''))
  const [discount, setDiscount] = useState<string>(draft?.discount ?? '0')
  const [selectedChannelId, setSelectedChannelId] = useState<string>(() => draft?.selectedChannelId ?? (qrChannels[0]?.id || 'cash'))
  const [instructions, setInstructions] = useState<string>(() => draft?.instructions ?? (p ? instrMap.get(p.id) || '' : ''))
  const [customMsg, setCustomMsg] = useState<string>(draft?.customMsg ?? '')
  const [presetLabel, setPresetLabel] = useState('')
  const [savingPreset, setSavingPreset] = useState(false)
  const [vouchUrl, setVouchUrl] = useState<string>(draft?.vouchUrl ?? (d.user.vouch_url || ''))
  const messagePresets = d.messagePresets || []
  const [qrUrl, setQrUrl] = useState('')
  const [qrDialog, setQrDialog] = useState('')
  const [request, setRequest] = useState<string>(() => ctx.draft?.request ?? crypto.randomUUID())

  const [poModalOpen, setPoModalOpen] = useState(() => Boolean(ctx.selected || draft))
  const [showExtras, setShowExtras] = useState<boolean>(draft?.showExtras ?? false)
  const [galleryTarget, setGalleryTarget] = useState<{ id: string; name: string } | null>(null)

  function loadDefaults(product?: Row) {
    if (!product) return
    setInstructions(instrMap.get(product.id) || '')
    setPrice((sellCentsFor(product, buyer) / 100).toFixed(2))
    setPriceTyped(false)
    setEditDefaults(false)
    setQty(Number(limitMap.get(product.id)?.min_qty || 1))
  }
  // Only when the item changes. The background refresh rebuilds the maps every few seconds and must not undo typed values.
  // A reopened draft keeps its own values until the item is changed.
  const loadedFor = useRef<string | undefined>(draft?.id)
  useEffect(() => {
    if (loadedFor.current === p?.id) return
    loadedFor.current = p?.id
    loadDefaults(p)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.id])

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

  function minimizeSale() {
    if (!p) return setPoModalOpen(false)
    ctx.keepDraft({
      request,
      label: `${qty || 0} × ${p.name}`,
      total: netTotal,
      form: { id: p.id, qty, price, priceTyped, discount, toReseller, resellerId, paid, directMethod, customerName, buyerLink, selectedChannelId, instructions, customMsg, vouchUrl, showExtras },
    })
    setRequest(crypto.randomUUID())
    setPoModalOpen(false)
  }

  const recentCustomerPOs = d.orders.filter((o) => o.kind === 'Customer').slice(0, 8)
  const unpaidPOs = recentCustomerPOs.filter((o) => ['Pending', 'Waiting for Payment'].includes(o.status)).length
  const openResellerPO = (productId?: string) => {
    const next = products.find((r) => r.id === (productId || id)) || products[0]
    if (next) setId(next.id)
    loadDefaults(next)
    if (next) setPrice((sellCentsFor(next, undefined, false) / 100).toFixed(2))
    setToReseller(false)
    setResellerId('')
    setPaid(false)
    setDirectMethod('Cash')
    setCustomerName('')
    setBuyerLink('')
    setDiscount('0')
    setCustomMsg('')
    setPresetLabel('')
    setShowExtras(false)
    setRequest(crypto.randomUUID())
    setPoModalOpen(true)
  }

  function chooseBuyer(reseller?: Row, direct = true) {
    setResellerId(reseller?.id || '')
    // Keep a price that was typed by hand.
    if (p && !priceTyped) setPrice((sellCentsFor(p, reseller, direct) / 100).toFixed(2))
  }
  async function saveDefaults() {
    if (!p) return
    setSavingDefaults(true)
    try {
      const min = Number(draftMin || 1)
      await act('savePoDefaults', { product: p.id, sellPrice: toReseller ? (sellPriceMap.get(p.id) ?? Number(p.price)) : unitCents, minQty: min, maxQty: draftMax ? Number(draftMax) : null }, toReseller ? 'Default quantity saved' : 'Default price and quantity saved')
      setQty((q) => Math.max(min, draftMax ? Math.min(q, Number(draftMax)) : q))
      setEditDefaults(false)
    } catch (e: any) {
      toast(e.message || 'Could not save defaults')
    } finally {
      setSavingDefaults(false)
    }
  }

  async function saveResellerPrice() {
    if (!p || !buyer) return
    setSavingDefaults(true)
    try {
      await act('pricing', { id: buyer.id, product: p.id, price: unitCents }, `Price saved for ${buyer.name}`)
      setPriceTyped(false)
    } catch (e: any) {
      toast(e.message || 'Could not save price')
    } finally {
      setSavingDefaults(false)
    }
  }
  const buyerCents = p && buyer ? sellCentsFor(p, buyer, true) : 0

  return (
      <>
        <SectionTitle
          title="Purchase order"
          subtitle={
            isAdmin
              ? 'Pick an available item to launch a focused checkout pop-up with blurred background, confirm PAID, and release the delivery card.'
              : 'Pick an item to launch a focused checkout pop-up, copy negotiation gallery images, or manage up to 10 saved payment QRs.'
          }
        >
          <Button onClick={() => go('Settings')}>
            <QrCode size={15} /> {isAdmin ? `Admin QRs (${qrChannels.length})` : `My QRs (${qrChannels.length}/10)`}
          </Button>
          <Button variant="default" disabled={!products.length} onClick={() => openResellerPO()}>
            <Plus size={15} /> New Purchase Order
          </Button>
        </SectionTitle>

        <CollapsiblePanel id="po-items" title="Items ready to sell" icon={ShoppingCart} summaryBadge={products.length}>
          {products.length > 0 ? (
            <div className="cataloggrid">
              {products.map((item) => {
                const sellCents = sellCentsFor(item, undefined, false)
                const limits = limitMap.get(item.id)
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
                      <span>{isAdmin ? 'Sell price' : 'Default sell'}</span>
                      <b className="amount">{php(sellCents, true)}</b>
                    </div>
                    <div className="kv">
                      <span>Available</span>
                      <b className="amount">{item.count}</b>
                    </div>
                    {limits && (limits.min_qty > 1 || limits.max_qty) && (
                      <div className="kv">
                        <span>Per order</span>
                        <b className="amount">{limits.max_qty ? `${limits.min_qty || 1}–${limits.max_qty}` : `${limits.min_qty} or more`}</b>
                      </div>
                    )}
                    <div className="actions" style={{ marginTop: 'auto', paddingTop: 8 }}>
                      <Button size="sm" variant="default" onClick={() => openResellerPO(item.id)}>
                        <Plus size={13} /> Create PO
                      </Button>
                      {!isAdmin && (
                        <Button size="sm" onClick={() => setGalleryTarget({ id: item.id, name: item.name })}>
                          <ImageIcon size={13} /> Gallery{gCount > 0 ? ` (${gCount})` : ''}
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <Empty>{isAdmin ? 'No available stock in inventory yet. Add stock first.' : 'No available stock in your inventory yet. Buy stock from Admin first.'}</Empty>
          )}
        </CollapsiblePanel>

        <CollapsiblePanel
          id="po-recent"
          title="Recent customer POs"
          icon={FileText}
          defaultCollapsed
          summaryBadge={[recentCustomerPOs.length, unpaidPOs > 0 && { text: `${unpaidPOs} unpaid`, tone: 'alert' }]}
        >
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
                      <Status value={statusLabel(o)} />
                    </td>
                    <td>
                      {['Pending', 'Waiting for Payment'].includes(o.status) ? (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => ctx.openOrder(o.id)}
                        >
                          <CheckCircle2 size={13} /> Continue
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
        </CollapsiblePanel>

        {poModalOpen && (
          <Dialog
            title={isAdmin ? 'New purchase order' : 'New customer purchase order'}
            close={() => setPoModalOpen(false)}
            minimize={minimizeSale}
          >
            {isAdmin && (
              <div className="sellto" role="group" aria-label="Sell to">
                <button type="button" aria-pressed={!toReseller} className={'po-qr-pill ' + (toReseller ? '' : 'active')} onClick={() => { setToReseller(false); chooseBuyer(undefined, false) }}>
                  <b>Customer</b>
                </button>
                <button type="button" aria-pressed={toReseller} className={'po-qr-pill ' + (toReseller ? 'active' : '')} onClick={() => { setToReseller(true); setDiscount('0'); chooseBuyer() }}>
                  <b>Reseller</b>
                </button>
              </div>
            )}
            {!toReseller && <div className="stepper postepper" aria-label="Customer PO stages">
              <span className="active">
                <b>1</b> Order
              </span>
              <span>
                <b>2</b> Payment
              </span>
              <span>
                <b>3</b> Code
              </span>
            </div>}

              <Form
                label={toReseller ? 'Sell and add to their stock' : 'Create Order'}
                run={async (f) => {
                  if (!p) throw Error('Select an available item from your inventory.')
                  if (toReseller) {
                    if (!buyer) throw Error('Choose a reseller.')
                    await act(
                      'sellToReseller',
                      { request, reseller: buyer.id, product: p.id, qty, price: unitCents, method: directMethod, paid },
                      `${qty} ${qty === 1 ? 'item' : 'items'} added to ${buyer.name}'s stock`,
                    )
                    setRequest(crypto.randomUUID())
                    setPoModalOpen(false)
                    return
                  }
                  if (buyerLink.trim() && !facebookLink(buyerLink)) throw Error('Paste a Facebook or Messenger link for the buyer.')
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
                      notes: customMsg,
                      vouchUrl,
                      buyerLink: buyerLink.trim(),
                      qrChannelId: selectedChannel?.id || null,
                      stageFlow: true,
                    },
                    'Order created · Waiting for Payment',
                  )
                  setRequest(crypto.randomUUID())
                  setPoModalOpen(false)
                  ctx.openSale(result.id)
                }}
              >
                {toReseller ? (
                  <Field label="Reseller" wide>
                    <select required value={resellerId} onChange={(e) => chooseBuyer(resellers.find((r) => r.id === e.target.value))}>
                      <option value="">Choose a reseller</option>
                      {resellers.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                          {r.store_name && r.store_name !== r.name ? ` · ${r.store_name}` : ''}
                          {r.is_tester ? ' (tester · test stock only)' : ''}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : (
                  <Field label="Customer name" wide>
                    <input name="buyer" required maxLength={120} placeholder="Buyer name or handle" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                  </Field>
                )}
                {!toReseller && (
                  <Field label={isAdmin ? 'Facebook link of buyer (optional)' : 'Facebook link of buyer (optional, your admin can see this)'} wide>
                    <input name="buyerLink" maxLength={500} placeholder="facebook.com/…" value={buyerLink} onChange={(e) => setBuyerLink(e.target.value)} />
                  </Field>
                )}

                <Field label="Item" wide>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <select
                      required
                      style={{ flex: 1 }}
                      value={p?.id || ''}
                      onChange={(e) => setId(e.target.value)}
                    >
                      {!saleProducts.length && <option value="">{buyer?.is_tester ? 'No test stock yet. Add it in Resellers → Manage' : 'No available stock'}</option>}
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
                    {!isAdmin && p && (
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

                <div className="poamounts wide" style={toReseller ? { gridTemplateColumns: '1fr 1fr' } : undefined}>
                <Field label={`Qty (${max} avail)`}>
                  <input type="number" min={Math.min(minQty, maxQty || 1)} max={maxQty || 1} value={qty || ''} required onChange={(e) => setQty(Number(e.target.value))} />
                </Field>
                <Field label="Unit price (₱)">
                  <input type="number" min={toReseller ? '1' : '0'} step=".01" required value={price} onChange={(e) => { setPrice(e.target.value); setPriceTyped(true) }} />
                </Field>
                {!toReseller && <Field label="Discount (₱)">
                  <input type="number" min="0" step=".01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                </Field>}
                </div>

                {p && <div className="podefaults wide">
                  {buyer && (
                    <div>
                      <span>
                        {presetFor(p, buyer) ? `${buyer.name}'s price` : 'Standard price'}: {php(buyerCents, true)}
                      </span>
                      {unitCents !== buyerCents && (
                        <span className="actions">
                          <button type="button" className="locktoggle" onClick={() => { setPrice((buyerCents / 100).toFixed(2)); setPriceTyped(false) }}>
                            Use it
                          </button>
                          <button type="button" className="locktoggle" disabled={savingDefaults || unitCents < 100} onClick={saveResellerPrice}>
                            Save {php(unitCents, true)} as their price
                          </button>
                        </span>
                      )}
                    </div>
                  )}
                  <div>
                    <span>
                      {toReseller ? 'Quantity' : `Default: ${php(sellPriceMap.get(p.id) ?? Number(p.price), true)}`} · {savedMax ? `${minQty}–${savedMax}` : `${minQty} or more`} per order
                    </span>
                    <button
                      type="button"
                      className="locktoggle"
                      aria-expanded={editDefaults}
                      onClick={() => {
                        setDraftMin(String(minQty))
                        setDraftMax(savedMax ? String(savedMax) : '')
                        setEditDefaults((v) => !v)
                      }}
                    >
                      <Settings2 size={11} /> {editDefaults ? 'Close' : toReseller ? 'Set quantity limits' : 'Set defaults'}
                    </button>
                  </div>
                  {editDefaults && (
                    <div className="poamounts">
                      <Field label="Min qty">
                        <input type="number" min={1} max={5000} value={draftMin} onChange={(e) => setDraftMin(e.target.value)} />
                      </Field>
                      <Field label="Max qty">
                        <input type="number" min={1} max={5000} value={draftMax} placeholder="No limit" onChange={(e) => setDraftMax(e.target.value)} />
                      </Field>
                      <Button type="button" disabled={savingDefaults} onClick={saveDefaults}>
                        Save as default
                      </Button>
                    </div>
                  )}
                </div>}

                {toReseller && (
                  <div className="poamounts wide" style={{ gridTemplateColumns: '1fr 1fr' }}>
                    <Field label="Payment">
                      <select value={paid ? 'paid' : 'unpaid'} onChange={(e) => setPaid(e.target.value === 'paid')}>
                        <option value="unpaid">Not paid yet</option>
                        <option value="paid">Already paid</option>
                      </select>
                    </Field>
                    <Field label="Method">
                      <select value={directMethod} onChange={(e) => setDirectMethod(e.target.value)}>
                        {['Cash', 'GCash', 'Maya', 'MariBank', 'Metrobank'].map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                )}

                {!toReseller && <div className="field wide">
                  <span className="fieldlabel-row">
                    <span>{isAdmin ? `Payment method (${qrChannels.length} Admin QRs)` : `Payment method (${qrChannels.length}/10 saved QRs)`}</span>
                    <button type="button" className="locktoggle" onClick={() => { setPoModalOpen(false); go('Settings') }}>
                      <Settings2 size={11} /> Manage QRs
                    </button>
                  </span>
                  <div className="po-qr-grid">
                    {qrChannels.slice(0, isAdmin ? 20 : 10).map((ch, idx) => (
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
                </div>}

                {!toReseller && selectedChannel && qrUrl && (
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

                {minQty > max && max > 0 ? (
                  <p className="notice buywarning wide" role="alert">
                    <AlertTriangle size={15} />
                    <span>Your minimum is {minQty} but only {max} available. Lower the saved minimum to sell these.</span>
                  </p>
                ) : qty > max ? (
                  <p className="notice buywarning wide" role="alert">
                    <AlertTriangle size={15} />
                    <span>Only {max} available. Lower the quantity to see the total and profit.</span>
                  </p>
                ) : (
                  <PriceBreakdown subtotal={subtotal} discount={discountCents} total={netTotal} cost={totalCost} profit={profit} />
                )}

                {toReseller && !paid && (
                  <small className="wide">It will show as DELIVERED - UNPAID until you confirm it in Verify payments.</small>
                )}

                {!toReseller && messagePresets.length > 0 && (
                  <div className="field wide">
                    <span>Message presets (1-click fill)</span>
                    <div className="actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                      {messagePresets.map((preset) => (
                        <Button
                          key={preset.id}
                          type="button"
                          size="sm"
                          variant={customMsg === preset.body ? 'default' : 'outline'}
                          onClick={() => setCustomMsg(customMsg === preset.body ? '' : preset.body)}
                          title={preset.body}
                        >
                          {preset.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                {!toReseller && <div className="field wide">
                  <button type="button" className="textlink" onClick={() => setShowExtras((v) => !v)}>
                    {showExtras ? 'Hide optional note / instructions / vouch link' : '+ Optional: custom message, instructions, vouch link'}
                  </button>
                </div>}

                {!toReseller && showExtras && (
                  <>
                    <Field label="Instructions (auto-filled)" wide>
                      <textarea rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
                    </Field>
                    <Field label="Custom message (inserted directly in delivery card)" wide>
                      <textarea
                        rows={2}
                        value={customMsg}
                        onChange={(e) => setCustomMsg(e.target.value)}
                        placeholder="Thank you note or reminder for buyer"
                      />
                      <div style={{ display: 'flex', gap: 6, marginTop: 6, alignItems: 'center' }}>
                        <input
                          type="text"
                          value={presetLabel}
                          onChange={(e) => setPresetLabel(e.target.value)}
                          placeholder="Preset name (e.g. Thank you)"
                          style={{ flex: 1, fontSize: 12, padding: '5px 8px' }}
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={savingPreset || !customMsg.trim() || !presetLabel.trim()}
                          onClick={async () => {
                            setSavingPreset(true)
                            try {
                              await act('saveMessagePreset', { label: presetLabel.trim(), body: customMsg.trim() }, 'Message preset saved')
                              setPresetLabel('')
                            } catch (e: any) {
                              toast(e.message || 'Could not save preset')
                            } finally {
                              setSavingPreset(false)
                            }
                          }}
                        >
                          Save as preset
                        </Button>
                      </div>
                    </Field>
                    <Field label="Link for Vouch (optional)" wide>
                      <input type="url" value={vouchUrl} onChange={(e) => setVouchUrl(e.target.value)} placeholder="https://..." />
                    </Field>
                  </>
                )}
              </Form>
          </Dialog>
        )}

        {galleryTarget && <ItemGalleryDialog product={galleryTarget} d={d} act={act} toast={toast} close={() => setGalleryTarget(null)} />}
      </>
    )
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
  const unpaid = isUnpaid(o)
  const step = unpaid ? 2 : o.status === 'Completed' ? 3 : o.status === 'Pending Verification' ? 2 : ['Pending', 'Awaiting Payment'].includes(o.status) ? 1 : 0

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
          {(['Pending Payment', unpaid ? 'Admin checking payment' : 'Waiting for Admin Verification', 'Paid'] as const).map((label, i) => (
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
      {unpaid && (
        <p className="notice buywarning">
          <AlertTriangle size={15} />
          <span>
            {admin
              ? 'The codes were already delivered. Check that the payment arrived, then confirm it.'
              : 'Your codes are delivered. This order stays unpaid until the admin confirms your payment.'}
          </span>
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
                    Replacement: <code style={{ display: 'block', whiteSpace: 'pre-wrap' }}>{formatCodes(r.replacement_code)}</code>
                  </small>
                  <Button
                    size="sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(formatCodes(r.replacement_code))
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
      {extra.recipient?.test_url && pending && (
        <a className="btn primary" href={extra.recipient.test_url} target="_blank" rel="noreferrer">
          Open the test payment page
        </a>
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
        ...(o.buyer_link ? [['Buyer Facebook', o.buyer_link]] : []),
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
          label={d.user.pre_approved && !d.orders.some(isUnpaid) ? "I've paid" : 'Submit for Admin Verification'}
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
      {purchase && !auto && (unpaid || ['Pending', 'Awaiting Payment', 'Pending Verification'].includes(o.status)) && admin && (
        <div className="actionbar">
          <Button variant="default" onClick={() => C(true)}>
            <CheckCircle2 size={14} /> {unpaid ? 'Payment received' : o.status === 'Pending Verification' ? 'Approve & transfer stock' : 'Pre-confirm & transfer stock'}
          </Button>
          {o.status === 'Pending Verification' && <Run run={() => change('reject')}>Reject payment</Run>}
        </div>
      )}
      {confirm && (
        <div className="notice">
          <p>
            Confirm that {php(o.total, true)} reached the receiving account for reference <b>{o.reference || '—'}</b>.{' '}
            {unpaid
              ? 'The order will then be marked PAID - COMPLETED.'
              : `Confirming will immediately transfer ${o.qty} ${o.qty === 1 ? 'unit' : 'units'} into ${o.buyer}'s inventory.`}
          </p>
          <Run primary run={() => change('approve')}>
            {unpaid ? 'Confirm payment' : 'Confirm receipt and transfer stock'}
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
