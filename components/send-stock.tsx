'use client'
import {useState} from 'react'
import {Dialog} from './ui/dialog'
import {Run} from './forms'
import {type Ctx,type Row,Empty,Field,php} from './shared'

/** Admin sends stock from a conversation. It is a normal sale: the codes land in the reseller's inventory and the order is posted in the chat. */
export function SendStockDialog({ r, d, act, close }: { r: Row; d: Ctx['d']; act: Ctx['act']; close: () => void }) {
  const items = (r.is_tester ? d.testProducts || [] : d.products.filter((p) => !p.archived)).filter((p) => p.available > 0)
  const [productId, setProductId] = useState(items[0]?.id || '')
  const [qty, setQty] = useState('')
  const [price, setPrice] = useState<string | null>(null)
  const [method, setMethod] = useState('Cash')
  const [paid, setPaid] = useState(false)
  const [request] = useState(() => crypto.randomUUID())

  const p = items.find((v) => v.id === productId)
  const limits = (d.instructions || []).find((v) => v.product_id === productId)
  const min = Number(limits?.min_qty || 1)
  const max = Math.min(Number(p?.available || 0), Number(limits?.max_qty || Infinity))
  const units = Number(qty === '' ? min : qty)
  const preset = p ? Number(d.pricing.find((v) => v.owner_id === r.id && v.product_id === p.id)?.price ?? p.price) : 0
  const cents = price === null ? preset : Math.round(Number(price) * 100)
  const valid = Boolean(p) && Number.isInteger(units) && units >= min && units <= max && cents >= 100

  return (
    <Dialog title={`Send stock to ${r.name}`} close={close}>
      {!items.length ? (
        <Empty>{r.is_tester ? 'No test stock available.' : 'Nothing is in stock right now.'}</Empty>
      ) : (
        <>
          <div className="formgrid">
            <Field label="Item" wide>
              <select value={productId} onChange={(e) => { setProductId(e.target.value); setQty(''); setPrice(null) }}>
                {!p && <option value={productId}>That item just sold out. Pick another.</option>}
                {items.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.game} · {v.name} ({v.available} left)
                  </option>
                ))}
              </select>
            </Field>
            <Field label={`Quantity (${min} to ${max})`}>
              <input type="number" min={min} max={max} value={qty === '' ? min : qty} onChange={(e) => setQty(e.target.value)} />
            </Field>
            <Field label="Price each (₱)">
              <input type="number" min="1" step=".01" value={price ?? (preset / 100).toFixed(2)} onChange={(e) => setPrice(e.target.value)} />
            </Field>
            <Field label="Payment">
              <select value={paid ? 'paid' : 'unpaid'} onChange={(e) => setPaid(e.target.value === 'paid')}>
                <option value="unpaid">Not paid yet</option>
                <option value="paid">Already paid</option>
              </select>
            </Field>
            <Field label="Method">
              <select value={method} onChange={(e) => setMethod(e.target.value)}>
                {['Cash', 'GCash', 'Maya', 'MariBank', 'Metrobank'].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="kv">
            <span>Total</span>
            <b>{valid ? php(cents * units, true) : '—'}</b>
          </div>
          <div className="actionbar" style={{ marginTop: 14 }}>
            <Run
              primary
              disabled={!valid}
              run={async () => {
                await act('sendStockInChat', { request, reseller: r.id, product: productId, qty: units, price: cents, method, paid }, `Stock sent to ${r.name}`)
                close()
              }}
            >
              Send stock
            </Run>
          </div>
        </>
      )}
    </Dialog>
  )
}
