'use client'
import {useMemo,useState,type ReactNode} from 'react'
import {ChevronDown,ChevronsDownUp,ChevronsUpDown,Gamepad2} from 'lucide-react'
import {Button} from './ui/button'
import {Empty} from './shared'

export type GameGroup<T> = {
  game: string
  items: T[]
  totalAvailable: number
  subtypeCount: number
}

export function CollapsibleGameGroups<T>({
  items,
  getGame,
  getAvailable,
  getSubtypeKey,
  renderBody,
  defaultExpanded = true,
  emptyText = 'No available items.',
}: {
  items: T[]
  getGame: (item: T) => string
  getAvailable: (item: T) => number
  getSubtypeKey: (item: T) => string
  renderBody: (group: GameGroup<T>) => ReactNode
  defaultExpanded?: boolean
  emptyText?: string
}) {
  const groups = useMemo<GameGroup<T>[]>(() => {
    const map = new Map<string, { items: T[]; totalAvailable: number; subtypes: Set<string> }>()
    for (const item of items) {
      const game = getGame(item) || 'Other'
      let entry = map.get(game)
      if (!entry) {
        entry = { items: [], totalAvailable: 0, subtypes: new Set() }
        map.set(game, entry)
      }
      entry.items.push(item)
      entry.totalAvailable += Number(getAvailable(item) || 0)
      entry.subtypes.add(getSubtypeKey(item))
    }
    return Array.from(map.entries())
      .map(([game, entry]) => ({
        game,
        items: entry.items,
        totalAvailable: entry.totalAvailable,
        subtypeCount: entry.subtypes.size,
      }))
      .sort((a, b) => a.game.localeCompare(b.game))
  }, [items, getGame, getAvailable, getSubtypeKey])

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    if (defaultExpanded) return {}
    const init: Record<string, boolean> = {}
    for (const g of groups) init[g.game] = true
    return init
  })

  const isExpanded = (game: string) => (defaultExpanded ? !collapsed[game] : collapsed[game] === false)

  const toggle = (game: string) => {
    setCollapsed((prev) => ({ ...prev, [game]: isExpanded(game) }))
  }

  const expandAll = () => {
    const next: Record<string, boolean> = {}
    for (const g of groups) next[g.game] = false
    setCollapsed(next)
  }

  const collapseAll = () => {
    const next: Record<string, boolean> = {}
    for (const g of groups) next[g.game] = true
    setCollapsed(next)
  }

  if (!groups.length) return <Empty>{emptyText}</Empty>

  const allExpanded = groups.every((g) => isExpanded(g.game))

  return (
    <div className="gameacc-wrap">
      <div className="gameacc-controls">
        <small>
          {groups.length} {groups.length === 1 ? 'game' : 'games'} ·{' '}
          <span className="tabular">{groups.reduce((n, g) => n + g.totalAvailable, 0).toLocaleString()}</span> total available
        </small>
        <div className="actions">
          <Button size="sm" variant="ghost" onClick={allExpanded ? collapseAll : expandAll}>
            {allExpanded ? (
              <>
                <ChevronsDownUp size={13} /> Collapse all
              </>
            ) : (
              <>
                <ChevronsUpDown size={13} /> Expand all
              </>
            )}
          </Button>
        </div>
      </div>

      <div className="gameacc-list">
        {groups.map((group) => {
          const open = isExpanded(group.game)
          return (
            <div className="gameacc-card" key={group.game}>
              <button
                type="button"
                className="gameacc-head"
                aria-expanded={open}
                onClick={() => toggle(group.game)}
              >
                <span className="gameacc-title">
                  <span className="gameacc-icon">
                    <Gamepad2 size={15} strokeWidth={1.75} />
                  </span>
                  <b>{group.game}</b>
                  <small>
                    {group.subtypeCount} {group.subtypeCount === 1 ? 'subtype' : 'subtypes'}
                  </small>
                </span>
                <span className="gameacc-meta">
                  <span className="countpill">{group.totalAvailable.toLocaleString()} avail</span>
                  <ChevronDown size={16} className={'gameacc-chev ' + (open ? 'open' : '')} />
                </span>
              </button>
              {open && <div className="gameacc-body">{renderBody(group)}</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
