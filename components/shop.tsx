'use client'
import {useEffect,useState} from 'react'
import {CreditCard,Download,ShoppingBag,ShoppingCart,Store} from 'lucide-react'
import {Button} from './ui/button'
import {Form,val} from './forms'
import {CollapsiblePanel} from './panels'
import {type Ctx,type Row,Empty,Field,ProductIcon,SearchBox,SectionTitle,Status,php} from './shared'

export function CustomerShop(ctx: Ctx) {
  const { d, act, openOrder } = ctx
  const listings = d.shopListings || []
  const [search, setSearch] = useState('')
  const [resellerFilter, setResellerFilter] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [qty, setQty] = useState(1)
  const [method, setMethod] = useState<'GCash' | 'Bank transfer' | 'Cash'>('GCash')
  const [qrUrl, setQrUrl] = useState('')
  const [request, setRequest] = useState(() => crypto.randomUUID())

  const filtered = listings.filter(
    (item) =>
      (!resellerFilter || item.reseller_id === resellerFilter) &&
      [item.product_name, item.reseller_name, item.game, item.category]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()),
  )

  const keyOf = (item: Row) => `${item.reseller_id}:${item.product_id}`
  const selected = filtered.find((item) => keyOf(item) === selectedKey) || filtered[0]
  const total = selected ? Number(selected.price) * qty : 0
  const qrType = method === 'Bank transfer' ? 'bank' : method === 'GCash' ? 'gcash' : null

  useEffect(() => {
    let live = true
    if (!selected || !qrType) {
      setQrUrl('')
      return
    }
    const canFetch =
      (qrType === 'gcash' && selected.qr_enabled && selected.has_gcash_qr) ||
      (qrType === 'bank' && selected.qr_enabled && selected.has_bank_qr) ||
      Boolean(selected.payment_qr_url)

    if (!canFetch) {
      setQrUrl('')
      return
    }

    fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        op: 'resellerQr',
        input: { reseller: selected.reseller_id, type: qrType },
      }),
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
  }, [selected, qrType])

  const sellers = Array.from(
    new Map(listings.map((item) => [item.reseller_id, item.reseller_name])).entries(),
  )

  return (
    <>
      <SectionTitle
        title="Shop available stock"
        subtitle="Browse verified reseller listings and pay directly using the selected reseller's payment QR."
      />

      <CollapsiblePanel id="shop-items" title="Items for sale" icon={ShoppingBag} summaryBadge={[filtered.length, (search || resellerFilter) && { text: 'Filtered', tone: 'alert' }]}>
        <div className="toolbar">
          <SearchBox value={search} set={setSearch} placeholder="Search products, games, or resellers…" />
          <select
            aria-label="Filter by reseller"
            value={resellerFilter}
            onChange={(e) => setResellerFilter(e.target.value)}
          >
            <option value="">All resellers</option>
            {sellers.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="cataloggrid">
          {filtered.map((item) => {
            const active = selected && keyOf(selected) === keyOf(item)
            return (
              <button
                type="button"
                key={keyOf(item)}
                className={'catalogcard ' + (active ? 'activecard' : '')}
                onClick={() => {
                  setSelectedKey(keyOf(item))
                  setQty(1)
                }}
              >
                <div className="productcell">
                  <ProductIcon name={item.product_name} />
                  <span>
                    <b>{item.product_name}</b>
                    <small>
                      {item.reseller_name} · {item.game}
                    </small>
                  </span>
                </div>
                <div className="catalogfoot">
                  <b className="tabular">{php(item.price, true)}</b>
                  <Status value={`${item.available} available`} />
                </div>
              </button>
            )
          })}
        </div>
        {!filtered.length && <Empty>No reseller products are currently available.</Empty>}
      </CollapsiblePanel>

      <div className="commercegrid">
        <CollapsiblePanel id="shop-order" title="Place order" icon={ShoppingCart} summaryBadge={selected ? `${qty} × ${selected.product_name}` : 'Nothing chosen'}>
          <div className="cpanel-pad">
          <Form
            label="Place order with reseller"
            run={async (f) => {
              if (!selected) throw Error('Select an available reseller product.')
              const result = await act(
                'shopOrder',
                {
                  request,
                  reseller: selected.reseller_id,
                  product: selected.product_id,
                  qty,
                  method,
                  notes: val(f, 'notes'),
                },
                'Order placed with ' + selected.reseller_name,
              )
              setRequest(crypto.randomUUID())
              openOrder(result.id)
            }}
          >
            <Field label="Selected product" wide>
              <input
                readOnly
                value={selected ? `${selected.product_name} — ${selected.reseller_name}` : 'No product selected'}
              />
            </Field>
            <Field label={`Quantity · ${selected?.available || 0} available`}>
              <input
                type="number"
                min={1}
                max={selected?.available || 1}
                value={qty || ''}
                onChange={(e) => setQty(Number(e.target.value))}
                required
              />
            </Field>
            <Field label="Payment channel">
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as 'GCash' | 'Bank transfer' | 'Cash')}
              >
                <option value="GCash">GCash (Reseller QR)</option>
                <option value="Bank transfer">Bank transfer (Reseller QR)</option>
                <option value="Cash">Cash</option>
              </select>
            </Field>
            <Field label="Notes for reseller (optional)" wide>
              <textarea name="notes" rows={2} placeholder="Delivery handle, account ID, or notes" />
            </Field>
          </Form>
          </div>
        </CollapsiblePanel>

        <CollapsiblePanel id="shop-summary" title="Order summary" icon={CreditCard} pinned summaryBadge={php(total, true)}>
          <div className="cpanel-pad summarycard">
          <div className="kv">
            <span>Reseller</span>
            <b>
              <Store size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
              {selected?.reseller_name || '—'}
            </b>
          </div>
          <div className="kv">
            <span>Product</span>
            <b>{selected?.product_name || '—'}</b>
          </div>
          <div className="kv">
            <span>Quantity</span>
            <b>{qty}</b>
          </div>
          <div className="kv total">
            <span>Total</span>
            <b>{php(total, true)}</b>
          </div>

          {selected && qrType && (
            qrUrl ? (
              <div className="qrbox">
                <small>{selected.reseller_name}&apos;s {method} QR</small>
                <img className="paymentqr" src={qrUrl} alt={`${selected.reseller_name} payment QR`} />
                <p>
                  {qrType === 'bank'
                    ? [selected.bank_name, selected.bank_account, selected.bank_number].filter(Boolean).join(' · ')
                    : [selected.gcash_name, selected.gcash_number].filter(Boolean).join(' · ')}
                </p>
                {selected.instructions && <p>{selected.instructions}</p>}
                <div className="actionbar" style={{ justifyContent: 'center' }}>
                  <a className="btn outline" href={qrUrl} download={`${selected.reseller_name}-${qrType}-qr.png`}>
                    <Download size={14} /> Download QR
                  </a>
                </div>
              </div>
            ) : (
              <div className="notice">
                This reseller has not uploaded a {method} QR yet. You can still place the order and coordinate payment directly.
              </div>
            )
          )}
          </div>
        </CollapsiblePanel>
      </div>
    </>
  )
}
