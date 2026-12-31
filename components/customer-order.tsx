'use client'
import {useEffect,useState} from 'react'
import {AlertTriangle,CheckCircle2,Clock,Copy,Download,FilePen,KeyRound,X} from 'lucide-react'
import {Button} from './ui/button'
import {Dialog} from './ui/dialog'
import {Run} from './forms'
import {copyImageToClipboard} from './gallery'
import {DeliveryCard,PriceBreakdown} from './orders'
import {type Ctx,type Row,type SaleDraft,Field,isPendingSale,orderNetTotal,orderProfit,php,statusLabel} from './shared'

async function post(op: string, input: Row) {
  const r = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, input }) })
  const data = await r.json()
  if (!r.ok) throw Error(data.error)
  return data
}

/** Payment and code steps of a customer order. Closing it while payment is pending leaves a tab (see PendingOrderTabs). */
export function CustomerOrderDialog({ order, act, toast, close, newOrder }: Ctx & { order: Row; close: () => void; newOrder: () => void }) {
  const pending = isPendingSale(order)
  const codeGiven = Boolean(order.released_at) || !pending
  const [card, setCard] = useState<Row | null>(null)
  const [qr, setQr] = useState('')
  const [reference, setReference] = useState('')
  const [asking, setAsking] = useState<'' | 'early' | 'cancel'>('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!codeGiven) return
    let live = true
    post('deliveryCard', { id: order.id })
      .then((data) => live && setCard(data))
      .catch((e) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [order.id, codeGiven])

  useEffect(() => {
    if (!order.qr_channel_id || !pending) return
    let live = true
    post('qrChannelUrl', { id: order.qr_channel_id })
      .then((data) => live && setQr(data.url || ''))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [order.id, order.qr_channel_id, pending])

  const number = order.order_number ? `Order #${order.order_number}` : order.id
  const markPaid = async () => {
    await act('releaseCustomerOrder', { id: order.id, reference }, 'Order marked as paid')
  }

  return (
    <Dialog title={pending ? `Waiting for payment · ${number}` : number} close={close}>
      <div className="stepper postepper" aria-label="Customer PO stages">
        <span className="done">
          <b>1</b> Order
        </span>
        <span className={pending ? 'active' : 'done'}>
          <b>2</b> Payment
        </span>
        <span className={pending ? (codeGiven ? 'done' : '') : 'active'}>
          <b>3</b> Code
        </span>
      </div>
      {error && (
        <p role="alert" className="formerror">
          {error}
        </p>
      )}

      {pending && codeGiven && (
        <p className="notice buywarning">
          <AlertTriangle size={15} />
          <span>The code is out, but {order.buyer} has not paid {php(orderNetTotal(order), true)} yet.</span>
        </p>
      )}
      {codeGiven && (card ? <DeliveryCard card={{ ...card, status: statusLabel(order) }} toast={toast} /> : !error && <p>Loading code…</p>)}

      {pending && (
        <>
          {!codeGiven && (
            <>
              <p style={{ marginBottom: 8 }}>
                {order.buyer} · {order.qty} × {order.product_name}
              </p>
              <PriceBreakdown
                subtotal={Number(order.price) * Number(order.qty)}
                discount={Number(order.discount || 0)}
                total={orderNetTotal(order)}
                cost={Number(order.cost || 0)}
                profit={orderProfit(order)}
              />
            </>
          )}
          {qr && (
            <div className="qrbox">
              <small>{order.method}</small>
              <img className="paymentqr" src={qr} alt="Your payment QR" />
              <div className="actionbar" style={{ justifyContent: 'center' }}>
                <Button size="sm" onClick={() => copyImageToClipboard(qr, toast, 'Payment QR')}>
                  <Copy size={13} /> Copy QR image
                </Button>
                <a className="btn outline sm" href={qr} download={`order-${order.order_number || order.id}-qr.png`}>
                  <Download size={13} /> Download
                </a>
              </div>
            </div>
          )}
          {asking ? (
            <div className="notice" style={{ marginTop: 12 }}>
              <p>
                {asking === 'early'
                  ? 'Open the code before payment? The order stays unpaid until you mark it as paid.'
                  : codeGiven
                    ? 'Close this order as unpaid? The code was already opened, so it will be marked as sold and not offered again.'
                    : 'Cancel this order? The stock goes back to your available items.'}
              </p>
              <div className="actionbar">
                <Run
                  primary
                  run={async () => {
                    if (asking === 'early') {
                      setCard(await act('releaseUnpaid', { id: order.id }, 'Code opened · Payment still pending'))
                      setAsking('')
                    } else {
                      await act('customerStatus', { id: order.id, status: 'Cancelled', reference: '' }, codeGiven ? 'Order closed as unpaid' : 'Order cancelled')
                      close()
                    }
                  }}
                >
                  {asking === 'early' ? 'Yes, open the code' : codeGiven ? 'Yes, close as unpaid' : 'Yes, cancel order'}
                </Run>
                <Button onClick={() => setAsking('')}>Back</Button>
              </div>
            </div>
          ) : (
            <>
              <div style={{ marginTop: 12 }}>
                <Field label="Payment reference (optional)" wide>
                  <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Customer payment reference" />
                </Field>
              </div>
              <div className="actionbar salebar">
                <Run primary run={markPaid}>
                  <CheckCircle2 size={15} /> {codeGiven ? 'Mark as paid' : 'Paid, release code'}
                </Run>
                {!codeGiven && (
                  <Button onClick={() => setAsking('early')}>
                    <KeyRound size={14} /> Give code first
                  </Button>
                )}
                <Button variant="ghost" onClick={() => setAsking('cancel')}>
                  {codeGiven ? "Buyer didn't pay" : 'Cancel order'}
                </Button>
              </div>
            </>
          )}
        </>
      )}

      {!pending && (
        <div className="actionbar">
          {order.status === 'Delivering' && (
            <Run primary run={() => act('customerStatus', { id: order.id, status: 'Completed', reference: '' }, 'Order marked completed')}>
              Mark completed
            </Run>
          )}
          <Button onClick={newOrder}>New order</Button>
          <Button onClick={close}>Done</Button>
        </div>
      )}
    </Dialog>
  )
}

/** Minimized customer orders that still wait for payment. Built from saved orders, so they survive a page refresh. */
export function PendingOrderTabs({ orders, openId, open, more, drafts, openDraft, dropDraft }: { orders: Row[]; openId: string; open: (id: string) => void; more: () => void; drafts: SaleDraft[]; openDraft: (draft: SaleDraft) => void; dropDraft: (draft: SaleDraft) => void }) {
  const list = orders.filter((o) => isPendingSale(o) && o.id !== openId)
  if (!list.length && !drafts.length) return null
  return (
    <div className="pendingtabs" role="group" aria-label="Minimized orders">
      {drafts.map((draft) => (
        <div className="draftpill" key={draft.request}>
          <button type="button" onClick={() => openDraft(draft)} title="Open this draft again">
            <FilePen size={15} />
            <span>
              <b>{draft.label}</b>
              <small>Draft, not created</small>
            </span>
            <b>{php(draft.total, true)}</b>
          </button>
          <button type="button" className="iconbtn ghost" aria-label={`Discard draft ${draft.label}`} title="Discard draft" onClick={() => dropDraft(draft)}>
            <X size={14} />
          </button>
        </div>
      ))}
      {list.slice(0, 3).map((o) => (
        <button type="button" key={o.id} onClick={() => open(o.id)} title={`${o.buyer} · ${o.product_name}`}>
          <Clock size={15} />
          <span>
            <b>{o.buyer}</b>
            <small>{o.released_at ? 'Code given, unpaid' : 'Waiting for payment'}</small>
          </span>
          <b>{php(orderNetTotal(o), true)}</b>
        </button>
      ))}
      {list.length > 3 && (
        <button type="button" onClick={more}>
          <span>+{list.length - 3} more pending</span>
        </button>
      )}
    </div>
  )
}
