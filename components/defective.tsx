'use client'
import {useMemo,useState} from 'react'
import {AlertTriangle,CheckCircle2,Copy,Download,RefreshCw,StickyNote,Wallet} from 'lucide-react'
import {Button} from './ui/button'
import {Dialog} from './ui/dialog'
import {CollapsiblePanel} from './panels'
import {Form,val} from './forms'
import {Metric} from './dashboard'
import {type Ctx,type Row,Empty,Field,ProductIcon,SearchBox,SectionTitle,Status,csv,date,php} from './shared'
import {formatCodes} from '@/lib/account-format'

export function DefectiveLog(ctx: Ctx) {
  const { d, act, openOrder, toast } = ctx
  const reports = d.defectiveReports || []
  const [tab, setTab] = useState<'all' | 'Pending' | 'Replaced' | 'Refunded'>('all')
  const [search, setSearch] = useState('')
  const [replaceTarget, setReplaceTarget] = useState<Row | null>(null)
  const [refundTarget, setRefundTarget] = useState<Row | null>(null)
  const [noteTarget, setNoteTarget] = useState<Row | null>(null)

  const pendingReports = useMemo(() => reports.filter((r) => r.status === 'Pending'), [reports])
  const replacedReports = useMemo(() => reports.filter((r) => r.status === 'Replaced'), [reports])
  const refundedReports = useMemo(() => reports.filter((r) => r.status === 'Refunded'), [reports])

  const pendingRefundDue = useMemo(
    () => pendingReports.reduce((sum, r) => sum + Number(r.refund_due || 0), 0),
    [pendingReports],
  )
  const refundedTotal = useMemo(
    () => refundedReports.reduce((sum, r) => sum + Number(r.refund_due || 0), 0),
    [refundedReports],
  )

  const list = useMemo(() => {
    const q = search.trim().toLowerCase()
    return reports.filter((r) => {
      if (tab !== 'all' && r.status !== tab) return false
      if (!q) return true
      return [r.order_id, r.product_name, r.reseller_name, r.reseller_store, r.defective_code, r.replacement_code, r.reseller_notes, r.admin_notes]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [reports, tab, search])

  return (
    <>
      <SectionTitle
        title="Defective items & supplier refunds"
        subtitle="Track defective stock reported by resellers, issue stock replacements, and monitor total supplier refunds due."
      >
        <Button
          disabled={!list.length}
          onClick={() =>
            csv(
              'mk-gaming-supply-defective-log.csv',
              list.map((r) => ({
                date: r.created_at,
                order_id: r.order_id,
                order_kind: r.order_kind,
                reseller: r.reseller_store || r.reseller_name,
                product: r.product_name,
                qty: r.qty,
                refund_due_php: Number(r.refund_due || 0) / 100,
                defective_code: formatCodes(r.defective_code),
                replacement_code: formatCodes(r.replacement_code),
                reseller_notes: r.reseller_notes,
                admin_notes: r.admin_notes,
                status: r.status,
              })),
            )
          }
        >
          <Download size={15} /> Export CSV
        </Button>
      </SectionTitle>

      <CollapsiblePanel
        id="defective-numbers"
        bare
        defaultCollapsed
        title="Totals"
        icon={Wallet}
        summaryBadge={[pendingReports.length > 0 && { text: `${pendingReports.length} pending`, tone: 'alert' }, `${php(pendingRefundDue, true)} refund due`]}
      >
      <div className="metrics">
        <Metric
          label="Pending defective"
          value={String(pendingReports.length)}
          foot="Awaiting replacement or refund"
          icon={AlertTriangle}
          color="var(--warn)"
          index={0}
          values={[]}
        />
        <Metric
          label="Supplier refund due"
          value={php(pendingRefundDue, true)}
          foot="Open balance owed to resellers"
          icon={Wallet}
          color="var(--bad)"
          index={1}
          values={[]}
        />
        <Metric
          label="Replaced with stock"
          value={String(replacedReports.length)}
          foot="Fulfilled from admin inventory"
          icon={RefreshCw}
          color="var(--good)"
          index={2}
          values={[]}
        />
        <Metric
          label="Refunded to resellers"
          value={php(refundedTotal, true)}
          foot={`${refundedReports.length} ${refundedReports.length === 1 ? 'report' : 'reports'} settled`}
          icon={CheckCircle2}
          color="var(--accent)"
          index={3}
          values={[]}
        />
      </div>
      </CollapsiblePanel>

      <div className="tabs">
        {(
          [
            ['all', 'All reports', reports.length],
            ['Pending', 'Pending', pendingReports.length],
            ['Replaced', 'Replaced', replacedReports.length],
            ['Refunded', 'Refunded', refundedReports.length],
          ] as const
        ).map(([k, label, count]) => (
          <button key={k} className={tab === k ? 'selected' : ''} onClick={() => setTab(k)}>
            {label} ({count})
          </button>
        ))}
      </div>

      <CollapsiblePanel id="defective-reports" title="Reports" icon={AlertTriangle} summaryBadge={[list.length, pendingReports.length > 0 && { text: `${pendingReports.length} pending`, tone: 'alert' }]}>
        <div className="toolbar">
          <SearchBox value={search} set={setSearch} placeholder="Search order ID, reseller, product, code, or notes…" />
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Order / product</th>
                <th>Reseller</th>
                <th>Defective code</th>
                <th>Request</th>
                <th>Refund due</th>
                <th>Notes</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td>
                    <button
                      type="button"
                      className="productcell"
                      onClick={() => openOrder(r.order_id)}
                      title="View order details"
                    >
                      <ProductIcon name={r.product_name} />
                      <span>
                        <b>{r.product_name}</b>
                        <small>
                          {r.order_id} ({r.order_kind}) · {r.qty} {Number(r.qty) === 1 ? 'unit' : 'units'} · {date(r.created_at)}
                        </small>
                      </span>
                    </button>
                  </td>
                  <td>
                    <b>{r.reseller_store || r.reseller_name}</b>
                    {r.reseller_store && r.reseller_store !== r.reseller_name && (
                      <small style={{ display: 'block', color: 'var(--muted)' }}>{r.reseller_name}</small>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 220 }}>
                      <code style={{ fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{formatCodes(r.defective_code) || '—'}</code>
                      {r.replacement_code && (
                        <small style={{ color: 'var(--good)', display: 'flex', alignItems: 'center', gap: 4 }}>
                          Replaced: <code style={{ fontSize: 11, whiteSpace: 'pre-wrap' }}>{formatCodes(r.replacement_code)}</code>
                          <button
                            type="button"
                            className="iconbtn ghost"
                            aria-label="Copy replacement code"
                            onClick={async () => {
                              await navigator.clipboard.writeText(formatCodes(r.replacement_code))
                              toast('Replacement code copied')
                            }}
                          >
                            <Copy size={11} />
                          </button>
                        </small>
                      )}
                    </div>
                  </td>
                  <td>
                    <Status value={r.request_type || 'DEFECTIVE'} />
                  </td>
                  <td className="amount">{php(r.refund_due, true)}</td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 240 }}>
                      <span style={{ fontSize: 12.5 }}>{r.reseller_notes}</span>
                      {r.admin_notes && (
                        <small style={{ color: 'var(--muted)' }}>
                          <b>Admin:</b> {r.admin_notes}
                        </small>
                      )}
                    </div>
                  </td>
                  <td>
                    <Status value={r.status} />
                  </td>
                  <td>
                    <div className="actions">
                      {r.status === 'Pending' && (
                        <>
                          <Button size="sm" variant="default" onClick={() => setReplaceTarget(r)}>
                            <RefreshCw size={13} /> Replace ({r.admin_available ?? 0})
                          </Button>
                          <Button size="sm" onClick={() => setRefundTarget(r)}>
                            <Wallet size={13} /> Refund
                          </Button>
                        </>
                      )}
                      <Button size="sm" onClick={() => setNoteTarget(r)}>
                        <StickyNote size={13} /> Notes
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && <Empty>No defective items logged.</Empty>}
        </div>
      </CollapsiblePanel>

      {replaceTarget && (
        <Dialog title={`Replace defective stock · ${replaceTarget.order_id}`} close={() => setReplaceTarget(null)}>
          <div className="kv">
            <span>Reseller</span>
            <b>{replaceTarget.reseller_store || replaceTarget.reseller_name}</b>
          </div>
          <div className="kv">
            <span>Product</span>
            <b>
              {replaceTarget.product_name} ({replaceTarget.qty} {Number(replaceTarget.qty) === 1 ? 'unit' : 'units'})
            </b>
          </div>
          <div className="kv">
            <span>Admin stock available</span>
            <b>{replaceTarget.admin_available ?? 0} units</b>
          </div>
          <div className="kv">
            <span>Defective code</span>
            <b style={{ fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap' }}>{formatCodes(replaceTarget.defective_code) || '—'}</b>
          </div>
          <div className="kv">
            <span>Reseller note</span>
            <b>{replaceTarget.reseller_notes}</b>
          </div>
          {Number(replaceTarget.admin_available || 0) < Number(replaceTarget.qty || 1) && (
            <p className="notice" style={{ marginTop: 12 }}>
              Not enough available admin stock for <b>{replaceTarget.product_name}</b>. Restock first or mark this report as refunded instead.
            </p>
          )}
          <Form
            label="Replace with fresh stock"
            run={async (f) => {
              await act(
                'replaceDefective',
                { id: replaceTarget.id, adminNotes: val(f, 'adminNotes') },
                'Replacement stock transferred to reseller',
              )
              setReplaceTarget(null)
            }}
          >
            <Field label="Admin / supplier note (optional)" wide>
              <textarea
                name="adminNotes"
                rows={3}
                defaultValue={replaceTarget.admin_notes || ''}
                placeholder="e.g., Replaced from fresh batch #12; claim logged with upstream supplier"
              />
            </Field>
          </Form>
        </Dialog>
      )}

      {refundTarget && (
        <Dialog title={`Mark supplier refund · ${refundTarget.order_id}`} close={() => setRefundTarget(null)}>
          <div className="kv">
            <span>Reseller</span>
            <b>{refundTarget.reseller_store || refundTarget.reseller_name}</b>
          </div>
          <div className="kv">
            <span>Product</span>
            <b>
              {refundTarget.product_name} ({refundTarget.qty} {Number(refundTarget.qty) === 1 ? 'unit' : 'units'})
            </b>
          </div>
          <div className="kv">
            <span>Refund amount due</span>
            <b className="amount">{php(refundTarget.refund_due, true)}</b>
          </div>
          <Form
            label="Confirm refunded"
            run={async (f) => {
              await act(
                'refundDefective',
                { id: refundTarget.id, adminNotes: val(f, 'adminNotes') },
                'Defective report marked as refunded',
              )
              setRefundTarget(null)
            }}
          >
            <Field label="Refund reference / admin note" wide>
              <textarea
                name="adminNotes"
                rows={3}
                defaultValue={refundTarget.admin_notes || ''}
                placeholder="e.g., Refunded via GCash ref #123456"
              />
            </Field>
          </Form>
        </Dialog>
      )}

      {noteTarget && (
        <Dialog title={`Supplier notes · ${noteTarget.order_id}`} close={() => setNoteTarget(null)}>
          <p style={{ marginBottom: 12 }}>
            <b>{noteTarget.product_name}</b> · {noteTarget.reseller_store || noteTarget.reseller_name}
          </p>
          <Form
            label="Save notes"
            run={async (f) => {
              await act('defectiveNotes', { id: noteTarget.id, adminNotes: val(f, 'adminNotes') }, 'Admin notes saved')
              setNoteTarget(null)
            }}
          >
            <Field label="Admin / supplier refund notes" wide>
              <textarea
                name="adminNotes"
                rows={4}
                defaultValue={noteTarget.admin_notes || ''}
                placeholder="Track supplier warranty claim, refund status, or replacement batch notes…"
              />
            </Field>
          </Form>
        </Dialog>
      )}
    </>
  )
}
