'use client'
import {useEffect,useState} from 'react'
import {CheckCircle2,Minus,ShieldCheck,Undo2} from 'lucide-react'
import {Button} from './ui/button'
import {Run} from './forms'
import {type Ctx,type Row,Status,needsVerification,php,statusLabel,timestamp} from './shared'

type Step = '' | 'approve' | 'reject' | 'undoOrder'

/** Admin-only side window for checking payments. `alert` changes whenever a new payment arrives, which reopens it. */
export function PaymentPanel({ d, act, openOrder, alert }: Ctx & { alert: number }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'verify' | 'undo'>('verify')
  const manual = d.orders.filter((o) => o.kind === 'Purchase' && o.method !== 'QR Ph')
  const waiting = manual.filter(needsVerification)
  const undoable = manual.filter((o) => o.status === 'Completed').slice(0, 10)
  const undoing = Boolean(d.testTools) && tab === 'undo'
  const list = undoing ? undoable : waiting

  // Start open on wide screens when there is something to check; on phones it would cover the page.
  useEffect(() => {
    if (waiting.length && window.innerWidth > 960) setOpen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!alert) return
    setTab('verify')
    setOpen(true)
  }, [alert])

  if (!open) {
    return (
      <button type="button" className="paypanel-tab" aria-expanded={false} onClick={() => setOpen(true)}>
        <ShieldCheck size={16} /> Verify payments
        {waiting.length > 0 && <em className="chat-badge">{waiting.length}</em>}
      </button>
    )
  }

  return (
    <section id="verify-payments" className="paypanel" aria-label="Verify payments">
      <header>
        <b>
          <ShieldCheck size={16} /> Verify payments
        </b>
        <button type="button" className="iconbtn ghost" aria-label="Minimize" aria-expanded aria-controls="verify-payments" title="Minimize" onClick={() => setOpen(false)}>
          <Minus size={16} />
        </button>
      </header>
      {d.testTools && (
        <div className="tabs">
          <button type="button" className={undoing ? '' : 'selected'} onClick={() => setTab('verify')}>
            To verify ({waiting.length})
          </button>
          <button type="button" className={undoing ? 'selected' : ''} onClick={() => setTab('undo')}>
            Undo (testing)
          </button>
        </div>
      )}
      <div className="paypanel-list">
        {undoing && <p>Returns the stock to your inventory as available. Shows your 10 latest delivered orders.</p>}
        {list.map((o) => (
          <PaymentCard key={o.id + undoing} o={o} act={act} openOrder={openOrder} undoing={undoing} canUndo={Boolean(d.testTools)} />
        ))}
        {!list.length && <p className="paypanel-empty">{undoing ? 'No delivered orders to undo.' : 'All payments are verified.'}</p>}
      </div>
    </section>
  )
}

function PaymentCard({ o, act, openOrder, undoing, canUndo }: { o: Row; act: Ctx['act']; openOrder: Ctx['openOrder']; undoing: boolean; canUndo: boolean }) {
  const [step, setStep] = useState<Step>('')
  const delivered = o.status === 'Completed'
  const units = `${o.qty} ${o.qty === 1 ? 'unit' : 'units'}`
  const prompts = {
    approve: {
      text: delivered
        ? `Did ${php(o.total, true)} arrive in your ${o.method} account?`
        : `Did ${php(o.total, true)} arrive in your ${o.method} account? This releases ${units} to ${o.buyer}.`,
      yes: 'Yes, confirm payment',
      done: 'Payment confirmed',
    },
    reject: { text: `Reject this payment? The ${units} go back to your available stock.`, yes: 'Yes, reject', done: 'Payment rejected' },
    undoOrder: {
      text: `Undo this order? ${units} will leave ${o.buyer}'s inventory and be available again. The reseller has already seen these codes.`,
      yes: 'Yes, undo order',
      done: 'Order undone · stock returned to your inventory',
    },
  }

  return (
    <article className="paycard">
      <div className="paycard-top">
        <b>{o.buyer}</b>
        <b>{php(o.total, true)}</b>
      </div>
      <p>
        {o.qty} × {o.product_name}
      </p>
      <p>
        {o.method} · Ref: {o.reference || 'none given'}
      </p>
      <small>{timestamp(o.created_at)}</small>
      <Status value={statusLabel(o)} />
      {step ? (
        <div className="paycard-confirm">
          <p>{prompts[step].text}</p>
          <div className="actions">
            <Run primary run={() => act(step, { id: o.id }, prompts[step].done).then(() => setStep(''))}>
              {prompts[step].yes}
            </Run>
            <Button onClick={() => setStep('')}>Back</Button>
          </div>
        </div>
      ) : (
        <div className="actions">
          {!undoing && (
            <Button size="sm" variant="default" onClick={() => setStep('approve')}>
              <CheckCircle2 size={13} /> Payment received
            </Button>
          )}
          {!delivered && (
            <Button size="sm" onClick={() => setStep('reject')}>
              Reject
            </Button>
          )}
          {delivered && canUndo && (
            <Button size="sm" onClick={() => setStep('undoOrder')}>
              <Undo2 size={13} /> Undo
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => openOrder(o.id)}>
            {o.has_proof ? 'View screenshot' : 'Details'}
          </Button>
        </div>
      )}
    </article>
  )
}
