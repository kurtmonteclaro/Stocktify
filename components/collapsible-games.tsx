'use client'
import {useId,useMemo,type ReactNode} from 'react'
import {ChevronDown,ChevronsDownUp,ChevronsUpDown,Gamepad2} from 'lucide-react'
import {Button} from './ui/button'
import {PanelBadges,layout,useLayout,usePanel,type Badge} from './panels'
import {Empty} from './shared'

export type GameGroup<T> = {
  game: string
  items: T[]
  totalAvailable: number
  subtypeCount: number
}

function GameCard({ panelKey, defaultOpen, title, count, badge, children }: { panelKey: string; defaultOpen: boolean; title: ReactNode; count: number; badge?: Badge; children: ReactNode }) {
  const { open, toggle } = usePanel(panelKey, { defaultOpen })
  const bodyId = useId()
  return (
    <div className="gameacc-card" data-panel={panelKey}>
      <button type="button" className="gameacc-head" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
        <span className="gameacc-title">
          <span className="gameacc-icon">
            <Gamepad2 size={15} strokeWidth={1.75} />
          </span>
          {title}
        </span>
        <span className="gameacc-meta">
          <PanelBadges items={[badge, `${count.toLocaleString()} avail`]} />
          <ChevronDown size={16} className="gameacc-chev" />
        </span>
      </button>
      <div id={bodyId} className="gameacc-body cpanel-body" data-closed={!open || undefined}>
        {children}
      </div>
    </div>
  )
}

export function CollapsibleGameGroups<T>({
  id,
  getBadge,
  items,
  getGame,
  getAvailable,
  getSubtypeKey,
  renderBody,
  defaultExpanded = true,
  emptyText = 'No available items.',
}: {
  /** Name used to remember which games are open. */
  id: string
  /** Shown on the game row even when it is closed, for example "2 low". */
  getBadge?: (group: GameGroup<T>) => Badge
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

  const saved = useLayout()
  const keyOf = (game: string) => `${id}/${game}`
  const setEvery = (open: boolean) => layout.setOpen(groups.map((g) => keyOf(g.game)), open)

  if (!groups.length) return <Empty>{emptyText}</Empty>

  const allExpanded = groups.every((g) => saved.panels[keyOf(g.game)] ?? defaultExpanded)

  return (
    <div className="gameacc-wrap">
      <div className="gameacc-controls">
        <small>
          {groups.length} {groups.length === 1 ? 'game' : 'games'} ·{' '}
          <span className="tabular">{groups.reduce((n, g) => n + g.totalAvailable, 0).toLocaleString()}</span> total available
        </small>
        <div className="actions">
          <Button size="sm" variant="ghost" onClick={() => setEvery(!allExpanded)}>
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
        {groups.map((group) => (
          <GameCard
            key={group.game}
            panelKey={keyOf(group.game)}
            defaultOpen={defaultExpanded}
            count={group.totalAvailable}
            badge={getBadge?.(group)}
            title={
              <>
                <b>{group.game}</b>
                <small>
                  {group.subtypeCount} {group.subtypeCount === 1 ? 'subtype' : 'subtypes'}
                </small>
              </>
            }
          >
            {renderBody(group)}
          </GameCard>
        ))}
      </div>
    </div>
  )
}
