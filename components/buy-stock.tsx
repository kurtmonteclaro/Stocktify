'use client'
import {useEffect,useMemo,useState} from 'react'
import {AlertTriangle,CheckCircle2,Clock,Copy,Download} from 'lucide-react'
import {Button} from './ui/button'
import {Dialog} from './ui/dialog'
import {Form,Run,val} from './forms'
import {type Ctx,type Row,Empty,Field,ProductIcon,Status,isUnpaid,php,statusLabel,upload} from './shared'
import {formatCodes} from '@/lib/account-format'

const STEPS = ['Item', 'Quantity', 'Payment'] as const

function Steps({ current }: { current: number }) {
  return (
    <div className="stepper" aria-label="Buying stock steps">
      {STEPS.map((label, i) => (
        <span key={label} className={current > i ? 'done' : current === i ? 'active' : ''} aria-current={current === i ? 'step' : undefined}>
          <b>{i + 1}</b>
          {label}
        </span>
      ))}
    </div>
  )
}

/** Payment methods the Admin has actually uploaded a QR for. */
function paymentMethods(d: Ctx['d']): string[] {
  const channels = d.merchantQrChannels || []
  const manual = ['GCash', 'Maya', 'MariBank', 'Metrobank'].filter((m) => {
    const channel = channels.find((c) => c.label.toLowerCase() === m.toLowerCase())
    if (channel) return Boolean(channel.qr_path)
    return d.merchant.enabled && ((m === 'GCash' && d.merchant.gcash_qr) || (m === 'Metrobank' && d.merchant.bank_qr))
  })
  return d.autoPay ? [...manual, 'QR Ph'] : manual
}

export function BuyStockDialog({ d, act, toast, refresh, selected, close }: Ctx & { selected?: string; close: () => void }) {
  const canBuy = (p: Row) => p.available > 0 && p.available >= Number(p.min_units || 1)
  const products = d.products.filter(canBuy)
  const games = useMemo(() => {
    const map = new Map<string, Row[]>()
    for (const p of d.products.filter(canBuy)) map.set(p.game, [...(map.get(p.game) || []), p])
    return [...map].sort(([a], [b]) => a.localeCompare(b))
  }, [d.products])
  const methods = paymentMethods(d)

  const [productId, setProductId] = useState(selected || '')
  const [confirmed, setConfirmed] = useState(false)
  const [qty, setQty] = useState(1)
  const [method, setMethod] = useState(methods[0] || '')
  const [request, setRequest] = useState(() => crypto.randomUUID())
  const [orderId, setOrderId] = useState('')

  const product = products.find((p) => p.id === productId)
  const order = d.orders.find((o) => o.id === orderId)
  const paused = Boolean(d.user.pre_approved) && d.orders.some(isUnpaid)
  const paying = Boolean(order && ['Pending', 'Awaiting Payment'].includes(order.status))
  // A changed choice is a new purchase; retrying the same choice stays the same purchase.
  const renew = () => setRequest(crypto.randomUUID())

  function leave() {
    if (paying) toast('Order saved. Finish paying from Transactions before the hold ends.')
    close()
  }

  if (orderId) {
    return (
      <Dialog title={paying ? 'Scan to pay' : 'Buy stocks'} close={leave}>
        <div className="buyflow">
          {!order ? (
            <Empty>Loading your order…</Empty>
          ) : paying ? (
            <PayStep
              key={order.id}
              order={order}
              paused={paused}
              autoPay={d.autoPay}
              refresh={refresh}
              act={act}
              back={async () => {
                await act('cancel', { id: order.id })
                setOrderId('')
                renew()
              }}
            />
          ) : (
            <ResultStep order={order} codes={d.stock.filter((s) => s.order_id === order.id).map((s) => s.secret)} toast={toast} close={close} />
          )}
        </div>
      </Dialog>
    )
  }

  if (!confirmed || !product) {
    return (
      <Dialog title="Buy stocks" close={leave}>
        <div className="buyflow">
          <Steps current={0} />
          {confirmed && !product && <p className="notice" role="alert">That item just sold out. Please pick another one.</p>}
          {games.map(([game, items]) => (
            <section key={game} className="buygame" aria-label={game}>
              <h3>{game}</h3>
              {items.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  className={'buyitem ' + (productId === p.id ? 'selected' : '')}
                  aria-pressed={productId === p.id}
                  onClick={() => {
                    setProductId(p.id)
                    setQty(Number(p.min_units || 1))
                    setConfirmed(false)
                    renew()
                  }}
                >
                  <ProductIcon name={p.name} />
                  <span>
                    <b>{p.name}</b>
                    <small>{p.available} available</small>
                  </span>
                  <b>{php(p.price, true)}</b>
                </button>
              ))}
            </section>
          ))}
          {!games.length && <Empty>No stock is available right now.</Empty>}
          <div className="buyactions">
            <Button
              variant="default"
              disabled={!product}
              onClick={() => {
                setQty((q) => Math.max(q, Number(product?.min_units || 1)))
                setConfirmed(true)
              }}
            >
              Confirm item
            </Button>
          </div>
        </div>
      </Dialog>
    )
  }

  const min = Number(product.min_units || 1)
  const max = Math.min(product.available, Number(product.max_units || 5000))
  return (
    <Dialog title={product.name} close={leave}>
      <div className="buyflow">
        <Steps current={1} />
        {methods.length ? (
          <Form
            label="Confirm"
            run={async () => {
              const result = await act('buy', { product: product.id, qty, method, request })
              setOrderId(result.id)
            }}
          >
            <Field label={`Quantity (${min} to ${max})`}>
              <input
                type="number"
                min={min}
                max={max}
                required
                autoFocus
                value={qty || ''}
                onChange={(e) => {
                  setQty(Number(e.target.value))
                  renew()
                }}
              />
            </Field>
            <Field label="Price per quantity">
              <input readOnly value={php(product.price, true)} />
            </Field>
            <div className="field wide">
              <span id="buy-method">Payment method</span>
              <div className="method-pills" role="group" aria-labelledby="buy-method">
                {methods.map((m) => (
                  <button
                    type="button"
                    key={m}
                    aria-pressed={method === m}
                    className={method === m ? 'active' : ''}
                    onClick={() => {
                      setMethod(m)
                      renew()
                    }}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <div className="kv total wide">
              <span>Total</span>
              <b>{php(product.price * qty, true)}</b>
            </div>
          </Form>
        ) : (
          <p className="notice">The admin has not uploaded a payment QR yet. Please message them in chat.</p>
        )}
        <button type="button" className="textlink" onClick={() => setConfirmed(false)}>
          Back to items
        </button>
      </div>
    </Dialog>
  )
}

function PayStep({ order, paused, act, back, autoPay, refresh }: { order: Row; paused: boolean; act: Ctx['act']; back: () => Promise<void>; autoPay: Ctx['d']['autoPay']; refresh: Ctx['refresh'] }) {
  const [payment, setPayment] = useState<Row | null>(null)
  const [error, setError] = useState('')
  const auto = order.method === 'QR Ph'

  useEffect(() => {
    let live = true
    fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'payment', input: { id: order.id } }),
    })
      .then(async (r) => {
        const data = await r.json()
        if (!r.ok) throw Error(data.error)
        if (live) setPayment(data)
      })
      .catch((e) => {
        if (live) setError(e.message)
      })
    return () => {
      live = false
    }
  }, [order.id])

  // Ask every few seconds, so the codes appear soon after paying even if PayMongo's message is late.
  useEffect(() => {
    if (!auto) return
    const timer = setInterval(async () => {
      if (document.hidden) return
      try {
        const r = await fetch('/api/orders/' + encodeURIComponent(order.id) + '/status', { cache: 'no-store' })
        if (r.ok && (await r.json()).status !== order.status) await refresh()
      } catch {}
    }, 5000)
    return () => clearInterval(timer)
  }, [auto, order.id, order.status, refresh])

  const to = payment?.recipient
  const account = to ? [to.account_name, to.account_number].filter(Boolean).join(' · ') : ''
  const until = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', timeStyle: 'short' }).format(new Date(order.expires_at))

  return (
    <>
      <Steps current={2} />
      <div className="qrbox">
        <small>{order.method}</small>
        <b className="buytotal">{php(order.total, true)}</b>
        {payment?.qr ? (
          <>
            <img className="paymentqr" src={payment.qr} alt={`${order.method} payment QR code`} />
            {account && <p>{account}</p>}
            {to?.instructions && <p>{to.instructions}</p>}
            <a className="textlink" href={payment.qr} download={order.id + '-qr.png'}>
              <Download size={13} /> Download QR
            </a>
          </>
        ) : to?.test_url ? (
          <a className="btn primary" href={to.test_url} target="_blank" rel="noreferrer">
            Open the test payment page
          </a>
        ) : (
          <p role={error ? 'alert' : 'status'}>{error || (payment ? 'The QR image is missing. Please message the admin in chat.' : 'Loading QR code…')}</p>
        )}
      </div>
      <p className="buyhint">
        {order.qty} × {order.product_name}, held for you until {until}.
      </p>
      {order.test && (
        <p className="notice buywarning">
          <AlertTriangle size={15} />
          <span>
            {!auto
              ? 'This is a test order. Do not send real money. Just press I\'ve paid.'
              : autoPay === 'trial'
                ? 'This is a trial. Paying this code sends real money, and you get fake codes.'
                : 'This is a test order. No real money moves. Choose what happens on the test page, then come back here.'}
          </span>
        </p>
      )}
      {paused && !auto && (
        <p className="notice buywarning">
          <AlertTriangle size={15} />
          <span>You have an unpaid order, so instant delivery is paused. The admin will check this payment before your codes are released.</span>
        </p>
      )}
      {auto ? (
        <p className="notice" role="status">Waiting for your payment. This updates by itself once it arrives.</p>
      ) : (
        <Form
          label="I've paid"
          run={async (f) => {
            const file = f.get('proof') as File
            const path = file?.size ? await upload(file, 'proof') : ''
            await act('proof', { id: order.id, path, reference: val(f, 'reference') })
          }}
        >
          <details className="wide buyproof">
            <summary>Add a reference number or screenshot (optional)</summary>
            <Field label="Reference number" wide>
              <input name="reference" minLength={4} maxLength={100} />
            </Field>
            <Field label="Screenshot" wide>
              <input type="file" name="proof" accept="image/png,image/jpeg,image/webp" />
            </Field>
          </details>
        </Form>
      )}
      <Run run={back}>Cancel and go back</Run>
    </>
  )
}

function ResultStep({ order, codes, toast, close }: { order: Row; codes: string[]; toast: Ctx['toast']; close: () => void }) {
  const delivered = order.status === 'Completed'
  const waiting = order.status === 'Pending Verification'
  const unpaid = isUnpaid(order)
  const Icon = delivered ? CheckCircle2 : waiting ? Clock : AlertTriangle
  return (
    <>
      <div className="buyresult">
        <Icon size={32} strokeWidth={1.6} color={delivered && !unpaid ? 'var(--good)' : 'var(--warn)'} />
        <h3>{delivered ? 'Here is your stock' : waiting ? 'Waiting for the admin' : 'This order was not completed'}</h3>
        <Status value={statusLabel(order)} />
      </div>
      {delivered && <pre className="deliverycode buycodes">{formatCodes(codes, order.product_name)}</pre>}
      {unpaid && (
        <p className="notice buywarning">
          <AlertTriangle size={15} />
          <span>The admin still needs to check that your payment went through. This order stays unpaid until they confirm it.</span>
        </p>
      )}
      {waiting && <p className="notice">Your codes will appear here and in Manage Inventory once the admin confirms your payment.</p>}
      {!delivered && !waiting && <p className="notice">If you already paid, message the admin in chat with order {order.id}.</p>}
      <div className="buyactions">
        {delivered && (
          <Button
            onClick={async () => {
              await navigator.clipboard.writeText(formatCodes(codes, order.product_name))
              toast('Codes copied')
            }}
          >
            <Copy size={14} /> Copy {codes.length === 1 ? 'code' : 'codes'}
          </Button>
        )}
        <Button variant="default" onClick={close}>
          Done
        </Button>
      </div>
    </>
  )
}
