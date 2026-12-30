'use client'
import {useMemo,useState} from 'react'
import {ArrowLeftRight,ArrowRight,Boxes,FilePlus2,Lock,Package,ShoppingBag,StickyNote,TrendingUp,Wallet} from 'lucide-react'
import {Button} from './ui/button'
import {Dialog} from './ui/dialog'
import {Form,val} from './forms'
import {Metric} from './dashboard'
import {type Ctx,type Row,Empty,Field,ProductIcon,SectionTitle,Status,date,orderProfit,php} from './shared'

function txStatusLabel(o: Row) {
  if (o.kind === 'Purchase') {
    if (o.status === 'Pending' || o.status === 'Awaiting Payment') return 'Waiting for Payment'
    if (o.status === 'Pending Verification') return 'Waiting for Admin Verification'
    if (o.status === 'Completed') return 'Completed'
  }
  return o.status
}

export function ResellerHome(ctx: Ctx) {
  const { d, go, act, openOrder } = ctx
  const [noteTarget, setNoteTarget] = useState<Row | null>(null)
  const sellPriceMap = useMemo(() => new Map<string, number>((d.instructions || []).filter((r) => r.sell_price != null).map((r) => [r.product_id, Number(r.sell_price)])), [d.instructions])

  const availableStock = d.stock.filter((s) => s.state === 'Available')
  const ownedByProduct = useMemo(() => {
    const map = new Map<string, { id: string; name: string; game: string; category: string; subtype: string; qty: number; totalCost: number }>()
    for (const item of availableStock) {
      const cur = map.get(item.product_id) || {
        id: item.product_id,
        name: item.product_name,
        game: item.game || 'Other',
        category: item.category || 'General',
        subtype: item.subtype || 'Standard',
        qty: 0,
        totalCost: 0,
      }
      cur.qty += 1
      cur.totalCost += Number(item.price || 0)
      map.set(item.product_id, cur)
    }
    return Array.from(map.values())
  }, [availableStock])

  const adminCatalog = d.products.filter((p) => Number(p.available) > 0)
  const completedSales = d.orders.filter((o) => o.kind === 'Customer' && ['Delivering', 'Completed'].includes(o.status))
  const pendingOrders = d.orders.filter((o) => ['Pending', 'Awaiting Payment', 'Waiting for Payment', 'Pending Verification'].includes(o.status))
  const totalDiscounts = completedSales.reduce((sum, o) => sum + Math.max(0, Number(o.discount || 0)), 0)
  const realizedProfit = completedSales.reduce((sum, o) => sum + orderProfit(o), 0)

  const modules = [
    {
      title: 'Manage Inventory',
      desc: 'View owned stock by Game → Category → Sub-type and edit saved delivery instructions.',
      icon: Boxes,
      target: 'Manage Inventory',
      stat: `${availableStock.length.toLocaleString()} units`,
    },
    {
      title: 'Buy Stocks',
      desc: 'Purchase wholesale stock from Admin using GCash, Maya, MariBank, or Metrobank QR.',
      icon: ShoppingBag,
      target: 'Buy Stocks',
      stat: `${adminCatalog.length} items available`,
    },
    {
      title: 'Purchase Order',
      desc: 'Create 3-stage customer orders with your labeled QRs, confirm PAID, and release codes.',
      icon: FilePlus2,
      target: 'Purchase Order',
      stat: '3-stage PO flow',
    },
    {
      title: 'Transactions',
      desc: 'Track order statuses across stock purchases and customer sales, and attach notes.',
      icon: ArrowLeftRight,
      target: 'Transactions',
      stat: `${d.orders.length} records`,
    },
  ] as const

  return (
    <>
      <SectionTitle
        title="Reseller overview"
        subtitle="Check your current inventory, view live Admin wholesale prices, and jump straight into your daily workflows."
      >
        <Button onClick={() => go('Purchase Order')}>
          <FilePlus2 size={15} /> New Purchase Order
        </Button>
        <Button variant="default" onClick={() => go('Buy Stocks')}>
          <ShoppingBag size={15} /> Buy Stocks
        </Button>
      </SectionTitle>

      {/* Primary Action / Navigation Modules */}
      <div className="modulegrid" aria-label="Reseller workflows">
        {modules.map(({ title, desc, icon: Icon, target, stat }) => (
          <button type="button" className="panel modulecard" key={title} onClick={() => go(target)}>
            <div className="modulecard-head">
              <span className="metricicon" style={{ color: 'var(--accent)' }}>
                <Icon size={16} strokeWidth={1.75} />
              </span>
              <span className="countpill">{stat}</span>
            </div>
            <b>{title}</b>
            <p>{desc}</p>
            <span className="textlink">
              Open {title} <ArrowRight size={13} />
            </span>
          </button>
        ))}
      </div>

      {/* Overview KPIs */}
      <div className="metrics">
        <Metric
          label="Current owned stock"
          value={availableStock.length.toLocaleString()}
          foot={`Across ${ownedByProduct.length} ${ownedByProduct.length === 1 ? 'product' : 'products'}`}
          icon={Boxes}
          color="var(--accent)"
          index={0}
          values={[]}
        />
        <Metric
          label="Admin catalog items"
          value={String(adminCatalog.length)}
          foot="Currently available to buy"
          icon={Package}
          color="var(--muted)"
          index={1}
          values={[]}
        />
        <Metric
          label="Open transactions"
          value={String(pendingOrders.length)}
          foot="Awaiting payment or verification"
          icon={Wallet}
          color="var(--warn)"
          index={2}
          values={[]}
        />
        <Metric
          label="Realized profit"
          value={php(realizedProfit, true)}
          foot={totalDiscounts > 0 ? `Net of ${php(totalDiscounts, true)} discounts` : 'From delivered customer POs'}
          icon={TrendingUp}
          color={realizedProfit >= 0 ? 'var(--good)' : 'var(--bad)'}
          index={3}
          values={[]}
        />
      </div>

      {/* 1. Current Stock of Inventory & 2. Price of Current Stock (By Admin) */}
      <div className="resellergrid">
        <section className="panel">
          <div className="panelheader">
            <div>
              <h2>
                <Boxes /> Current stock of inventory
              </h2>
              <p>Your confirmed available stock ready to sell</p>
            </div>
            <button type="button" className="textlink" onClick={() => go('Manage Inventory')}>
              Manage <ArrowRight size={13} />
            </button>
          </div>
          <div className="tablewrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Owned qty</th>
                  <th>Avg cost</th>
                  <th>Sell price</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {ownedByProduct.slice(0, 8).map((item) => {
                  const savedSell = sellPriceMap.has(item.id) ? sellPriceMap.get(item.id)! : null
                  return (
                    <tr key={item.id}>
                      <td>
                        <div className="productcell">
                          <ProductIcon name={item.name} />
                          <span>
                            <b>{item.name}</b>
                            <small>
                              {item.game} → {item.category} → {item.subtype}
                            </small>
                          </span>
                        </div>
                      </td>
                      <td className="amount">{item.qty}</td>
                      <td>{php(Math.round(item.totalCost / item.qty), true)}</td>
                      <td className="amount">{savedSell != null ? php(savedSell, true) : <small>Not set</small>}</td>
                      <td>
                        <Button size="sm" variant="default" onClick={() => go('Purchase Order#' + item.id)}>
                          Sell
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!ownedByProduct.length && <Empty>No owned stock yet. Buy stock from Admin to populate your inventory.</Empty>}
          </div>
        </section>

        <section className="panel">
          <div className="panelheader">
            <div>
              <h2>
                <Lock /> Price of current stock (By Admin)
              </h2>
              <p>Live wholesale unit prices set by Admin (read-only)</p>
            </div>
            <button type="button" className="textlink" onClick={() => go('Buy Stocks')}>
              Buy stocks <ArrowRight size={13} />
            </button>
          </div>
          <div className="tablewrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Admin price</th>
                  <th>Available</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {adminCatalog.slice(0, 8).map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="productcell">
                        <ProductIcon name={p.name} />
                        <span>
                          <b>{p.name}</b>
                          <small>
                            {p.game} → {p.category} → {p.subtype}
                          </small>
                        </span>
                      </div>
                    </td>
                    <td className="amount">{php(p.price, true)}</td>
                    <td>{p.available}</td>
                    <td>
                      <Button size="sm" onClick={() => go('Buy Stocks#' + p.id)}>
                        Buy
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!adminCatalog.length && <Empty>No Admin stock is currently available.</Empty>}
          </div>
        </section>
      </div>

      {/* 4. Transactions Section with Status Badges & Add Notes */}
      <section className="panel" style={{ marginTop: 18 }}>
        <div className="panelheader" style={{ paddingBottom: 14 }}>
          <div>
            <h2>
              <ArrowLeftRight /> Recent transactions
            </h2>
            <p>Your latest stock purchases and customer orders with status tracking and custom notes</p>
          </div>
          <button type="button" className="textlink" onClick={() => go('Transactions')}>
            View all transactions <ArrowRight size={13} />
          </button>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Product / Order</th>
                <th>Type</th>
                <th>Date</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {d.orders.slice(0, 8).map((o) => (
                <tr key={o.id} onClick={() => openOrder(o.id)}>
                  <td>
                    <button type="button" className="productcell" onClick={() => openOrder(o.id)}>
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
                  <td>{o.kind === 'Purchase' ? 'Buy Stock' : 'Customer PO'}</td>
                  <td>{date(o.created_at)}</td>
                  <td className="amount">{php(o.total, true)}</td>
                  <td>
                    <Status value={txStatusLabel(o)} />
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="actions">
                      {o.notes && <span className="notechip" title={o.notes}>{o.notes}</span>}
                      <Button size="sm" onClick={() => setNoteTarget(o)}>
                        <StickyNote size={13} /> {o.notes ? 'Edit Notes' : 'Add Notes'}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!d.orders.length && <Empty>No transactions yet. Buy stocks or create a Purchase Order to get started.</Empty>}
        </div>
      </section>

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
              await act(
                'orderNotes',
                { id: noteTarget.id, kind: noteTarget.kind, notes: val(f, 'notes') },
                'Transaction notes saved',
              )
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
