'use client'
import {useEffect,useId,useSyncExternalStore,type ReactNode} from 'react'
import {ChevronDown,ChevronsDownUp,ChevronsUpDown,Link2,ListFilter,Pin,Rows3,Rows4,type LucideIcon} from 'lucide-react'
import {EMPTY_LAYOUT,LAYOUT_KEY,parseLayout,type LayoutState} from '@/lib/layout-state'
import {Button} from './ui/button'

/* ---------- Saved layout, shared by every panel ---------- */
let state: LayoutState = EMPTY_LAYOUT
let loaded = false
const listeners = new Set<() => void>()
/** Panels on screen right now, so Collapse all and Expand all know what to change. */
const mounted = new Map<string, { pinned: boolean }>()
/** Panels that asked not to be remembered. They work normally but are left out when saving. */
const temporary = new Set<string>()

function paint() {
  const root = document.documentElement
  if (state.density === 'ultra') root.dataset.density = 'ultra'
  else delete root.dataset.density
  if (state.rail) root.dataset.rail = 'on'
  else delete root.dataset.rail
}

function read() {
  if (!loaded) {
    loaded = true
    let saved: string | null = null
    try {
      saved = localStorage.getItem(LAYOUT_KEY)
    } catch {}
    state = parseLayout(new URLSearchParams(location.search).get('layout')) || parseLayout(saved) || EMPTY_LAYOUT
  }
  return state
}

const serialize = () => {
  const keep = (values: Record<string, boolean>) => Object.fromEntries(Object.entries(values).filter(([key]) => !temporary.has(key)))
  return JSON.stringify({ ...state, panels: keep(state.panels), pins: keep(state.pins) })
}

function update(change: Partial<LayoutState>) {
  state = { ...read(), ...change }
  paint()
  try {
    localStorage.setItem(LAYOUT_KEY, serialize())
  } catch {}
  listeners.forEach((notify) => notify())
}

function onOtherTab(e: StorageEvent) {
  if (e.key !== LAYOUT_KEY) return
  state = parseLayout(e.newValue) || EMPTY_LAYOUT
  paint()
  listeners.forEach((notify) => notify())
}

function subscribe(notify: () => void) {
  if (!listeners.size) window.addEventListener('storage', onOtherTab)
  // React has the saved layout now, so the first-paint styles are no longer needed.
  requestAnimationFrame(() => document.getElementById('layout-boot')?.remove())
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
    if (!listeners.size) window.removeEventListener('storage', onOtherTab)
  }
}

export const useLayout = () => useSyncExternalStore(subscribe, read, () => EMPTY_LAYOUT)

export const layout = {
  setOpen: (keys: string[], open: boolean) => update({ panels: { ...read().panels, ...Object.fromEntries(keys.map((key) => [key, open])) } }),
  /** Pinned panels keep whatever state they are in. */
  setAll(open: boolean) {
    const { pins } = read()
    layout.setOpen(
      [...mounted].filter(([key, panel]) => !(pins[key] ?? panel.pinned)).map(([key]) => key),
      open,
    )
  },
  setPinned: (key: string, pinned: boolean) => update({ pins: { ...read().pins, [key]: pinned } }),
  toggleDensity: () => update({ density: read().density === 'ultra' ? 'dense' : 'ultra' }),
  toggleRail: () => update({ rail: !read().rail }),
}

/** One collapsible region. Its state survives page changes, reloads and the background refresh. */
export function usePanel(key: string, { defaultOpen = true, pinned = false, persist = true } = {}) {
  const saved = useLayout()
  useEffect(() => {
    mounted.set(key, { pinned })
    if (!persist) temporary.add(key)
    return () => {
      mounted.delete(key)
    }
  }, [key, pinned, persist])
  const open = saved.panels[key] ?? defaultOpen
  return { open, pinned: saved.pins[key] ?? pinned, toggle: () => layout.setOpen([key], !open) }
}

/* ---------- Collapsible panel ---------- */
export type Badge = { text: ReactNode; tone?: 'alert' } | string | number | false | null | undefined

export function PanelBadges({ items }: { items: Badge[] }) {
  return (
    <>
      {items.map((item, i) => {
        if (item === false || item === null || item === undefined || item === '') return null
        const badge = typeof item === 'object' ? item : { text: item, tone: undefined }
        return (
          <span key={i} className={'countpill ' + (badge.tone === 'alert' ? 'alertpill' : '')}>
            {badge.text}
          </span>
        )
      })}
    </>
  )
}

export function CollapsiblePanel({
  id,
  title,
  icon: Icon,
  summaryBadge,
  defaultCollapsed = false,
  pinned = false,
  persistKey,
  actions,
  className = '',
  bare = false,
  children,
}: {
  id: string
  title: ReactNode
  icon?: LucideIcon
  /** One or two live figures. They stay visible when the panel is closed, so nothing urgent is hidden. */
  summaryBadge?: Badge | Badge[]
  defaultCollapsed?: boolean
  pinned?: boolean
  /** Name used to remember this panel. Defaults to `id`. Pass false to forget it after a reload. */
  persistKey?: string | false
  actions?: ReactNode
  className?: string
  /** No frame around the contents, for groups of cards that already have their own. */
  bare?: boolean
  children: ReactNode
}) {
  const key = persistKey || id
  const panel = usePanel(key, { defaultOpen: !defaultCollapsed, pinned, persist: persistKey !== false })
  const bodyId = useId()
  return (
    <section className={`cpanel ${bare ? 'cpanel-bare' : 'panel'} ${className}`} data-panel={key} data-open={panel.open}>
      <div className="cpanel-head">
        <h2>
          <button type="button" className="cpanel-toggle" aria-expanded={panel.open} aria-controls={bodyId} onClick={panel.toggle}>
            <ChevronDown size={14} className="cpanel-chev" />
            {Icon && <Icon size={15} />}
            <span>{title}</span>
          </button>
        </h2>
        <div className="cpanel-badges">
          <PanelBadges items={Array.isArray(summaryBadge) ? summaryBadge : [summaryBadge]} />
        </div>
        {actions && (
          <div className="actions cpanel-actions" data-closed={!panel.open || undefined}>
            {actions}
          </div>
        )}
        <button
          type="button"
          className="iconbtn ghost cpanel-pin"
          aria-pressed={panel.pinned}
          aria-label={typeof title === 'string' ? `Pin ${title}` : 'Pin panel'}
          title={panel.pinned ? 'Unpin' : 'Pin: Collapse all and Expand all will skip this'}
          onClick={() => layout.setPinned(key, !panel.pinned)}
        >
          <Pin size={13} />
        </button>
      </div>
      {/* Hidden, not removed, so anything typed inside is still there when it opens again.
          Uses data-closed because Tailwind's rule for the hidden attribute cannot be overridden before React loads. */}
      <div id={bodyId} className="cpanel-body" data-closed={!panel.open || undefined}>
        {children}
      </div>
    </section>
  )
}

/** Search stays visible. The rest folds behind a Filters button that always says how many are active. */
export function FilterBar({ id, search, active, clear, children }: { id: string; search: ReactNode; active: number; clear: () => void; children: ReactNode }) {
  const { open, toggle } = usePanel(id, { defaultOpen: false })
  const bodyId = useId()
  return (
    <div className="filterbar" data-panel={id}>
      <div className="toolbar">
        {search}
        <Button aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
          <ListFilter size={14} /> Filters{active > 0 ? ` (${active})` : ''}
        </Button>
        {active > 0 && (
          <Button variant="ghost" onClick={clear}>
            Clear
          </Button>
        )}
      </div>
      <div id={bodyId} className="cpanel-body" data-closed={!open || undefined}>
        <div className="toolbar filterrow">{children}</div>
      </div>
    </div>
  )
}

/* ---------- Collapse all, Expand all and spacing ---------- */
const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

export function LayoutBar({ toast }: { toast: (m: string) => void }) {
  const { density } = useLayout()
  const ultra = density === 'ultra'

  useEffect(() => {
    const url = new URL(location.href)
    if (url.searchParams.has('layout')) {
      // Keep the shared layout as this device's own, then tidy the address.
      update({})
      url.searchParams.delete('layout')
      history.replaceState(history.state, '', url)
    } else paint()

    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.repeat || typing(e.target)) return
      if (document.querySelector('[role="dialog"]')) return
      const run = { KeyC: () => layout.setAll(false), KeyE: () => layout.setAll(true), KeyD: layout.toggleDensity }[e.code]
      if (!run) return
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  async function copyLink() {
    const url = new URL(location.href)
    url.searchParams.set('layout', serialize())
    try {
      await navigator.clipboard.writeText(url.href)
      toast('Layout link copied. Open it on another device to use the same layout.')
    } catch {
      toast('Could not copy the link')
    }
  }

  return (
    <div className="layoutbar" role="group" aria-label="Page layout">
      <button type="button" aria-keyshortcuts="Alt+Shift+C" title="Collapse all (Alt+Shift+C)" aria-label="Collapse all" onClick={() => layout.setAll(false)}>
        <ChevronsDownUp size={14} /> <span>Collapse all</span>
      </button>
      <button type="button" aria-keyshortcuts="Alt+Shift+E" title="Expand all (Alt+Shift+E)" aria-label="Expand all" onClick={() => layout.setAll(true)}>
        <ChevronsUpDown size={14} /> <span>Expand all</span>
      </button>
      <button type="button" aria-pressed={ultra} aria-keyshortcuts="Alt+Shift+D" title="Tighter spacing (Alt+Shift+D)" aria-label="Ultra compact" onClick={layout.toggleDensity}>
        {ultra ? <Rows4 size={14} /> : <Rows3 size={14} />} <span>{ultra ? 'Ultra' : 'Dense'}</span>
      </button>
      <button type="button" className="layoutbar-link" title="Copy a link with this layout" aria-label="Copy layout link" onClick={copyLink}>
        <Link2 size={14} />
      </button>
    </div>
  )
}
