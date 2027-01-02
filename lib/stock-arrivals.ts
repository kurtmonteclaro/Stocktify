/** Notifications sent when stock from the admin reaches a reseller. */
const TITLES = ['Payment successful · stock delivered', 'Stock delivered · payment awaiting confirmation', 'Defective item replaced']
const DAYS = 3
export const isStockArrival = (title: string) => TITLES.includes(title)

/** Unread stock arrivals from the last few days, newest first. Cancelled or undone orders drop out. */
export function stockArrivals(notifications: any[], orders: any[], now: number) {
  return notifications
    .filter((n) => !n.seen && isStockArrival(n.title) && now - +new Date(n.created_at) < DAYS * 86400000)
    .map((n) => {
      const id = String(n.body || '').match(/SP-\d{8}-\d+/)?.[0]
      return { id: n.id as string, at: n.created_at, replacement: n.title === 'Defective item replaced', order: orders.find((o) => o.id === id && o.kind === 'Purchase' && o.status === 'Completed') }
    })
    .filter((a) => a.order)
    .sort((a, b) => +new Date(b.at) - +new Date(a.at))
}
