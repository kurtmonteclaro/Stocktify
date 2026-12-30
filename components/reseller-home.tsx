'use client'
import {ArrowLeftRight,Boxes,FilePlus2,ShoppingBag} from 'lucide-react'
import type {Ctx} from './shared'

const actions = [
  { title: 'Manage Inventory', icon: Boxes },
  { title: 'Buy Stocks', icon: ShoppingBag },
  { title: 'Purchase Order', icon: FilePlus2 },
  { title: 'Transactions', icon: ArrowLeftRight },
] as const

export function ResellerHome({ go }: Ctx) {
  return (
    <section className="resellerhome" aria-labelledby="reseller-home-title">
      <h1 id="reseller-home-title">What would you like to do?</h1>
      <div className="resellerhome-grid">
        {actions.map(({ title, icon: Icon }) => (
          <button type="button" className="panel resellerhome-button" key={title} onClick={() => go(title)}>
            <Icon size={32} strokeWidth={1.6} aria-hidden="true" />
            {title}
          </button>
        ))}
      </div>
    </section>
  )
}
