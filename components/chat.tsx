'use client'
import {useEffect,useMemo,useRef,useState} from 'react'
import {CheckCircle2,ExternalLink,MessageSquare,PackagePlus,Paperclip,Plus,Search,Send,ShieldCheck,Trash2,UserPlus,Users,X} from 'lucide-react'
import {Button} from './ui/button'
import {Dialog} from './ui/dialog'
import {Run} from './forms'
import {type Ctx,type Row,Field,Status,date,isUnpaid,lastSeen,php,statusLabel} from './shared'
import {SendStockDialog} from './send-stock'

function dmRoomKey(a: string, b: string) {
  return 'dm:' + [a, b].sort().join(':')
}

export function ChatWidget(ctx: Ctx & { to: { id: string; n: number } }) {
  const { d, act, openOrder, toast, go, to } = ctx
  const isAdmin = d.user.role === 'ADMIN'
  const isReseller = d.user.role === 'RESELLER'
  const isCustomer = d.user.role === 'CUSTOMER'

  const groups = d.chatGroups || []
  const savedPeers = d.chatPeers || []
  const allMessages = d.chatMessages || []

  const [open, setOpen] = useState(false)
  const [extraPeers, setExtraPeers] = useState<Row[]>([])
  const [room, setRoom] = useState<{ type: 'group' | 'dm'; key: string; title: string; peer?: Row }>(() => {
    if (!isCustomer) {
      return { type: 'group', key: 'group:general', title: 'General group' }
    }
    if (groups.length > 0) {
      return { type: 'group', key: groups[0].room_key, title: groups[0].name }
    }
    return { type: 'dm', key: '', title: 'Select or search a user' }
  })
  const [draft, setDraft] = useState('')
  const [sendingStock, setSendingStock] = useState(false)
  const [cancelId, setCancelId] = useState('')
  const [sending, setSending] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [approvingId, setApprovingId] = useState('')
  const [seenCount, setSeenCount] = useState(allMessages.length)

  // Live user search popup
  const [searchTerm, setSearchTerm] = useState('')
  const [searchResults, setSearchResults] = useState<Row[]>([])
  const [searching, setSearching] = useState(false)

  // Admin-only create group modal
  const [creatingGroup, setCreatingGroup] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [memberSearch, setMemberSearch] = useState('')
  const [memberResults, setMemberResults] = useState<Row[]>([])
  const [memberSearching, setMemberSearching] = useState(false)
  const [selectedMembers, setSelectedMembers] = useState<Row[]>([])
  const [groupError, setGroupError] = useState('')
  const [groupBusy, setGroupBusy] = useState(false)

  // Admin-only manage members of existing group
  const [managingGroupId, setManagingGroupId] = useState('')
  const [manageSearch, setManageSearch] = useState('')
  const [manageResults, setManageResults] = useState<Row[]>([])
  const [manageSearching, setManageSearching] = useState(false)
  const [manageBusyId, setManageBusyId] = useState('')

  const activeGroup = useMemo(
    () => (room.type === 'group' ? groups.find((g) => g.room_key === room.key) || null : null),
    [room.type, room.key, groups],
  )
  const managedGroup = useMemo(
    () => (managingGroupId ? groups.find((g) => g.id === managingGroupId) || null : null),
    [managingGroupId, groups],
  )

  const feedRef = useRef<HTMLDivElement | null>(null)

  const peers = useMemo(() => {
    const map = new Map<string, Row>()
    for (const p of [...savedPeers, ...extraPeers]) {
      if (!map.has(p.id)) map.set(p.id, p)
    }
    // Admin has every reseller in their own list with an online status.
    return Array.from(map.values()).filter((p) => !isAdmin || p.role !== 'RESELLER')
  }, [savedPeers, extraPeers, isAdmin])

  // Only Admin is sent resellers and their online status; for everyone else this list is empty.
  const resellers = useMemo(
    () => d.resellers.filter((r) => r.approval === 'approved' && !r.suspended).sort((a, b) => Number(b.online) - Number(a.online)),
    [d.resellers],
  )
  const onlineCount = resellers.filter((r) => r.online).length
  const reseller = room.type === 'dm' ? resellers.find((r) => r.id === room.peer?.id) : undefined

  useEffect(() => {
    const peer = to.id && d.resellers.find((r) => r.id === to.id)
    if (!peer) return
    startDm(peer)
    setOpen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to.n])

  const pendingPurchases = useMemo(
    () =>
      d.orders.filter(
        (o) => o.kind === 'Purchase' && ['Pending', 'Awaiting Payment', 'Pending Verification'].includes(o.status),
      ),
    [d.orders],
  )

  const roomMessages = useMemo(
    () => (room.key ? allMessages.filter((m) => m.room_key === room.key) : []),
    [allMessages, room.key],
  )

  const unread = open ? 0 : Math.max(0, allMessages.length - seenCount)

  useEffect(() => {
    if (open) {
      setSeenCount(allMessages.length)
      if (feedRef.current) {
        feedRef.current.scrollTop = feedRef.current.scrollHeight
      }
    }
  }, [open, allMessages.length, room.key])

  useEffect(() => {
    const q = searchTerm.trim()
    if (!q) {
      setSearchResults([])
      return
    }
    let live = true
    const t = setTimeout(async () => {
      setSearching(true)
      try {
        const res = await act('chatSearch', { query: q })
        if (live) setSearchResults(res.users || [])
      } catch {
        if (live) setSearchResults([])
      } finally {
        if (live) setSearching(false)
      }
    }, 200)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [searchTerm])

  useEffect(() => {
    const q = memberSearch.trim()
    if (!q || !creatingGroup) {
      setMemberResults([])
      setMemberSearching(false)
      return
    }
    let live = true
    const t = setTimeout(async () => {
      setMemberSearching(true)
      try {
        const res = await act('chatSearch', { query: q })
        if (live) setMemberResults(res.users || [])
      } catch {
        if (live) setMemberResults([])
      } finally {
        if (live) setMemberSearching(false)
      }
    }, 180)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [memberSearch, creatingGroup])

  useEffect(() => {
    const q = manageSearch.trim()
    if (!q || !managingGroupId) {
      setManageResults([])
      setManageSearching(false)
      return
    }
    let live = true
    const t = setTimeout(async () => {
      setManageSearching(true)
      try {
        const res = await act('chatSearch', { query: q })
        if (live) setManageResults(res.users || [])
      } catch {
        if (live) setManageResults([])
      } finally {
        if (live) setManageSearching(false)
      }
    }, 180)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [manageSearch, managingGroupId])

  function startDm(peer: Row) {
    setExtraPeers((prev) => (prev.some((x) => x.id === peer.id) ? prev : [peer, ...prev]))
    setRoom({
      type: 'dm',
      key: dmRoomKey(d.user.id, peer.id),
      title: peer.display_name || peer.name,
      peer,
    })
    setSearchTerm('')
    setSearchResults([])
  }

  async function send(orderId?: string) {
    const body = draft.trim()
    if ((!body && !orderId) || !room.key) return
    setSending(true)
    try {
      await act(
        'chatSend',
        {
          roomType: room.type,
          roomKey: room.type === 'group' ? room.key : undefined,
          recipientId: room.type === 'dm' ? room.peer?.id || null : null,
          body: body || (orderId ? `Attached order ${orderId} for verification` : ''),
          orderId: orderId || null,
        },
        orderId ? 'Pending order shared in chat' : undefined,
      )
      setDraft('')
      setPickerOpen(false)
    } catch (e: any) {
      toast(e.message || 'Could not send message')
    } finally {
      setSending(false)
    }
  }

  async function approveInChat(orderId: string) {
    setApprovingId(orderId)
    try {
      await act('approve', { id: orderId }, `Order ${orderId} approved`)
    } catch (e: any) {
      toast(e.message || 'Could not approve order')
    } finally {
      setApprovingId('')
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault()
    if (groupBusy) return
    if (groupName.trim().length < 2) {
      setGroupError('Enter a group name (at least 2 characters).')
      return
    }
    if (selectedMembers.length < 2) {
      setGroupError('A group chat must have 2 or more members.')
      return
    }
    setGroupError('')
    setGroupBusy(true)
    try {
      const grp = await act(
        'createChatGroup',
        { name: groupName.trim(), memberIds: selectedMembers.map((m) => m.id) },
        'Group chat created',
      )
      setRoom({ type: 'group', key: grp.room_key, title: grp.name })
      setGroupName('')
      setMemberSearch('')
      setSelectedMembers([])
      setGroupError('')
      setCreatingGroup(false)
    } catch (err: any) {
      setGroupError(err.message || 'Could not create group chat')
    } finally {
      setGroupBusy(false)
    }
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          className="chat-launcher"
          aria-label={unread > 0 ? `Open chat, ${unread} unread` : 'Open chat'}
          aria-expanded={false}
          onClick={() => {
            setOpen(true)
            setSeenCount(allMessages.length)
          }}
        >
          <MessageSquare size={18} />
          <span>Chat</span>
          {isAdmin && (
            <small className="presence">
              <i className={onlineCount ? 'on' : ''} />
              {onlineCount} online
            </small>
          )}
          {unread > 0 && <em className="chat-badge">{unread > 99 ? '99+' : unread}</em>}
        </button>
      )}

      {open && (
        <section id="chat-window" className="chat-drawer" aria-label="Chat messages">
          <aside className="chat-rail">
            <div className="chat-rail-head">
              <b>Messages</b>
            </div>

            <div className="chat-search-wrap">
              <div className="chat-search-input">
                <Search size={13} />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search user…"
                  aria-label="Search existing users to message"
                />
                {searchTerm && (
                  <button type="button" className="iconbtn ghost" onClick={() => setSearchTerm('')} aria-label="Clear search">
                    <X size={12} />
                  </button>
                )}
              </div>
              {searchTerm.trim().length > 0 && (
                <div className="chat-search-popup" role="listbox">
                  {searching ? (
                    <small className="chat-empty-peer">Searching…</small>
                  ) : searchResults.length > 0 ? (
                    searchResults.map((u) => (
                      <button type="button" key={u.id} className="chat-search-hit" onClick={() => startDm(u)}>
                        <span>
                          <b>{u.display_name || u.name}</b>
                          <small>{u.email}</small>
                        </span>
                        <em>{u.role === 'ADMIN' ? 'Admin' : u.role === 'RESELLER' ? 'Reseller' : 'Customer'}</em>
                      </button>
                    ))
                  ) : (
                    <small className="chat-empty-peer">No matching user found.</small>
                  )}
                </div>
              )}
            </div>

            <div className="chat-rail-cap-row">
              <span>Groups</span>
              {isAdmin && (
                <button type="button" className="chat-new-group-btn" onClick={() => setCreatingGroup(true)}>
                  <Plus size={11} /> New
                </button>
              )}
            </div>
            {!isCustomer && (
              <button
                type="button"
                className={'chat-room-btn ' + (room.key === 'group:general' ? 'active' : '')}
                onClick={() => setRoom({ type: 'group', key: 'group:general', title: 'General group' })}
              >
                <Users size={13} />
                <span>General</span>
              </button>
            )}
            {groups.map((g) => (
              <button
                type="button"
                key={g.id}
                className={'chat-room-btn ' + (room.key === g.room_key ? 'active' : '')}
                onClick={() => setRoom({ type: 'group', key: g.room_key, title: g.name })}
              >
                <Users size={13} />
                <span>{g.name}</span>
              </button>
            ))}

            {!isAdmin && <div className="chat-rail-cap">Direct messages</div>}
            <div className="chat-peer-list">
              {isAdmin && (
                <>
                  <div className="chat-rail-cap">Resellers · {onlineCount} online</div>
                  {resellers.map((r) => (
                    <button
                      type="button"
                      key={r.id}
                      title={lastSeen(r)}
                      className={'chat-room-btn ' + (room.key === dmRoomKey(d.user.id, r.id) ? 'active' : '')}
                      onClick={() => startDm(r)}
                    >
                      <em className="presence">
                        <i className={r.online ? 'on' : ''} />
                      </em>
                      <span>{r.name}</span>
                      <small>{r.online ? 'Online' : 'Offline'}</small>
                    </button>
                  ))}
                  {!resellers.length && <small className="chat-empty-peer">No approved resellers yet</small>}
                  {peers.length > 0 && <div className="chat-rail-cap">Direct messages</div>}
                </>
              )}
              {peers.map((peer) => {
                const key = dmRoomKey(d.user.id, peer.id)
                return (
                  <button
                    type="button"
                    key={peer.id}
                    className={'chat-room-btn ' + (room.key === key ? 'active' : '')}
                    onClick={() => startDm(peer)}
                  >
                    {peer.role === 'ADMIN' ? <ShieldCheck size={13} /> : <MessageSquare size={13} />}
                    <span>{peer.display_name || peer.name}</span>
                    {peer.role === 'ADMIN' && <small>Admin</small>}
                  </button>
                )
              })}
              {!isAdmin && !peers.length && <small className="chat-empty-peer">Search a user above to start a DM</small>}
            </div>
          </aside>

          <div className="chat-main">
            <header className="chat-head">
              <div>
                <b>{room.title}</b>
                <small className={reseller ? 'presence' : ''}>
                  {reseller && <i className={reseller.online ? 'on' : ''} />}
                  {reseller ? lastSeen(reseller) : room.type === 'group'
                    ? 'Group chat'
                    : room.peer
                      ? `Direct message · ${room.peer.role === 'ADMIN' ? 'Admin' : room.peer.role === 'RESELLER' ? 'Reseller' : 'Customer'}`
                      : 'Use the search box to find any user'}
                </small>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {reseller && (
                  <Button size="sm" variant="default" onClick={() => setSendingStock(true)}>
                    <PackagePlus size={13} /> Send stock
                  </Button>
                )}
                {isAdmin && activeGroup && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setManagingGroupId(activeGroup.id)
                      setManageSearch('')
                      setManageResults([])
                    }}
                  >
                    <UserPlus size={13} /> Members ({Array.isArray(activeGroup.members) ? activeGroup.members.length : 0})
                  </Button>
                )}
                <button type="button" className="iconbtn ghost" aria-label="Close chat" aria-expanded aria-controls="chat-window" onClick={() => setOpen(false)}>
                  <X size={16} />
                </button>
              </div>
            </header>

            <div className="chat-feed" ref={feedRef}>
              {roomMessages.map((m) => {
                const mine = m.sender_id === d.user.id
                const liveOrder = m.order_id ? d.orders.find((o) => o.id === m.order_id) : null
                const orderStatus = liveOrder?.status || m.order_status
                const canApprove =
                  isAdmin &&
                  m.order_id &&
                  (['Pending', 'Awaiting Payment', 'Pending Verification'].includes(orderStatus) || Boolean(liveOrder && isUnpaid(liveOrder)))

                return (
                  <div key={m.id} className={'chat-msg ' + (mine ? 'mine' : '')}>
                    <div className="chat-meta">
                      <b>{mine ? 'You' : m.sender_name}</b>
                      {m.sender_role === 'ADMIN' && !mine && <span className="chat-role">Admin</span>}
                      <small>{date(m.created_at)}</small>
                    </div>
                    {m.body && <p className="chat-bubble">{m.body}</p>}
                    {m.order_id && (
                      <div className="chat-order-card">
                        <div className="chat-order-top">
                          <b>{m.order_id}</b>
                          <Status
                            value={
                              liveOrder
                                ? statusLabel(liveOrder)
                                : orderStatus === 'Pending Verification'
                                  ? 'Waiting for Verification'
                                  : orderStatus === 'Completed'
                                    ? 'Delivered'
                                    : orderStatus || 'Pending'
                            }
                          />
                        </div>
                        <small>
                          {m.order_qty} × {m.order_product} · <b className="amount">{php(m.order_total, true)}</b> · {m.order_method}
                        </small>
                        {m.order_reference && (
                          <small>
                            Ref: <code>{m.order_reference}</code>
                          </small>
                        )}
                        <div className="actions" style={{ marginTop: 8 }}>
                          {canApprove && (
                            <Button
                              size="sm"
                              variant="default"
                              disabled={approvingId === m.order_id}
                              onClick={() => approveInChat(m.order_id)}
                            >
                              <CheckCircle2 size={12} /> {approvingId === m.order_id ? 'Approving…' : liveOrder && isUnpaid(liveOrder) ? 'Confirm payment' : 'Approve & Transfer'}
                            </Button>
                          )}
                          <Button size="sm" onClick={() => openOrder(m.order_id)}>
                            <ExternalLink size={12} /> Details
                          </Button>
                          {isAdmin && m.sender_role === 'ADMIN' && orderStatus === 'Completed' && cancelId !== m.order_id && (
                            <Button size="sm" onClick={() => setCancelId(m.order_id)}>
                              <X size={12} /> Cancel order
                            </Button>
                          )}
                          {isReseller && orderStatus === 'Completed' && (
                            <Button size="sm" onClick={() => { setOpen(false); go('Manage Inventory') }}>
                              View in inventory
                            </Button>
                          )}
                        </div>
                        {cancelId === m.order_id && orderStatus === 'Completed' && (
                          <div className="paycard-confirm">
                            <p>
                              Cancel this order? The {m.order_qty} × {m.order_product} will leave their inventory and return to your stock. They may have already seen the codes.
                              {liveOrder?.payment_status === 'Paid' && ' It is marked as paid, so return their money yourself.'}
                            </p>
                            <div className="actions" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                              <Run primary run={() => act('cancelSentStock', { id: m.order_id }, 'Order cancelled · stock returned to your inventory').then(() => setCancelId(''))}>
                                Yes, cancel order
                              </Run>
                              <Button onClick={() => setCancelId('')}>Keep order</Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              {!roomMessages.length && (
                <div className="chat-empty">
                  <MessageSquare size={20} />
                  <span>
                    {room.key
                      ? 'No messages yet. Start the conversation below.'
                      : 'Search any username, store name, or email on the left to start messaging.'}
                  </span>
                </div>
              )}
            </div>

            {pickerOpen && isReseller && (
              <div className="chat-order-picker">
                <div className="chat-picker-head">
                  <small>Insert ongoing / pending order for Admin approval</small>
                  <button type="button" className="iconbtn ghost" onClick={() => setPickerOpen(false)}>
                    <X size={13} />
                  </button>
                </div>
                {pendingPurchases.length ? (
                  <div className="chat-picker-list">
                    {pendingPurchases.map((po) => (
                      <button
                        type="button"
                        key={po.id}
                        className="chat-picker-item"
                        disabled={sending}
                        onClick={() => send(po.id)}
                      >
                        <span>
                          <b>{po.id}</b> · {po.qty} × {po.product_name}
                        </span>
                        <b className="amount">{php(po.total, true)}</b>
                      </button>
                    ))}
                  </div>
                ) : (
                  <small style={{ color: 'var(--muted)' }}>No pending stock purchase orders to attach.</small>
                )}
              </div>
            )}

            <form
              className="chat-composer"
              onSubmit={(e) => {
                e.preventDefault()
                void send()
              }}
            >
              {isReseller && room.key && (
                <button
                  type="button"
                  className={'iconbtn ' + (pickerOpen ? 'active' : 'ghost')}
                  title="Attach pending order for Admin approval"
                  aria-label="Attach pending order"
                  onClick={() => setPickerOpen((v) => !v)}
                >
                  <Paperclip size={16} />
                </button>
              )}
              <input
                type="text"
                value={draft}
                disabled={sending || !room.key}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={!room.key ? 'Search and select a user first…' : `Message ${room.title}…`}
              />
              <Button size="sm" variant="default" type="submit" disabled={sending || !draft.trim() || !room.key}>
                <Send size={13} />
              </Button>
            </form>
          </div>
        </section>
      )}

      {sendingStock && reseller && <SendStockDialog key={reseller.id} r={reseller} d={d} act={act} close={() => setSendingStock(false)} />}

      {isAdmin && creatingGroup && (
        <Dialog title="Create group chat" close={() => { setCreatingGroup(false); setGroupError('') }}>
          <form onSubmit={handleCreateGroup} className="formgrid">
            <Field label="Group name" wide>
              <input
                required
                minLength={2}
                maxLength={80}
                value={groupName}
                onChange={(e) => { setGroupName(e.target.value); setGroupError('') }}
                placeholder="e.g. VIP Resellers, POE 2 Restock Alerts"
              />
            </Field>
            <div className="field wide" style={{ position: 'relative' }}>
              <span>Add members (at least 2 users required)</span>
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Search existing users by name or email…"
              />
              {memberSearch.trim().length > 0 && (
                <div className="chat-member-results" role="listbox">
                  {memberSearching ? (
                    <small className="chat-empty-peer">Searching existing users…</small>
                  ) : memberResults.filter((u) => !selectedMembers.some((m) => m.id === u.id)).length > 0 ? (
                    memberResults
                      .filter((u) => !selectedMembers.some((m) => m.id === u.id))
                      .map((u) => (
                        <button
                          type="button"
                          key={u.id}
                          className="chat-search-hit"
                          onClick={() => {
                            setSelectedMembers((prev) => [...prev, u])
                            setMemberSearch('')
                            setMemberResults([])
                            setGroupError('')
                          }}
                        >
                          <span>
                            <b>{u.display_name || u.name}</b>
                            <small>
                              {u.email} · {u.role === 'ADMIN' ? 'Admin' : u.role === 'RESELLER' ? 'Reseller' : 'Customer'}
                            </small>
                          </span>
                          <em>+ Add</em>
                        </button>
                      ))
                  ) : (
                    <small className="chat-empty-peer">No matching existing user found.</small>
                  )}
                </div>
              )}
              {selectedMembers.length > 0 && (
                <div className="actions" style={{ flexWrap: 'wrap', marginTop: 8 }}>
                  {selectedMembers.map((m) => (
                    <span key={m.id} className="notechip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {m.display_name || m.name}
                      <button
                        type="button"
                        onClick={() => setSelectedMembers((prev) => prev.filter((x) => x.id !== m.id))}
                        style={{ background: 'none', border: 0, cursor: 'pointer', color: 'inherit', padding: 0 }}
                        aria-label="Remove member"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
            {groupError && (
              <p className="formerror wide" role="alert">
                {groupError}
              </p>
            )}
            <div className="formend wide">
              <Button type="submit" variant="default" disabled={groupBusy}>
                {groupBusy ? 'Creating…' : `Create group chat${selectedMembers.length ? ` (${selectedMembers.length})` : ''}`}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {isAdmin && managedGroup && (
        <Dialog title={`Manage members · ${managedGroup.name}`} close={() => setManagingGroupId('')}>
          <div className="field wide" style={{ position: 'relative', marginBottom: 14 }}>
            <span>Add member</span>
            <input
              type="text"
              value={manageSearch}
              onChange={(e) => setManageSearch(e.target.value)}
              placeholder="Search existing users by name or email to add…"
            />
            {manageSearch.trim().length > 0 && (
              <div className="chat-member-results" role="listbox">
                {manageSearching ? (
                  <small className="chat-empty-peer">Searching existing users…</small>
                ) : manageResults.filter((u) => !(managedGroup.members || []).some((m: Row) => m.id === u.id)).length > 0 ? (
                  manageResults
                    .filter((u) => !(managedGroup.members || []).some((m: Row) => m.id === u.id))
                    .map((u) => (
                      <button
                        type="button"
                        key={u.id}
                        className="chat-search-hit"
                        disabled={manageBusyId === u.id}
                        onClick={async () => {
                          setManageBusyId(u.id)
                          try {
                            await act('addChatGroupMember', { groupId: managedGroup.id, userId: u.id }, `${u.display_name || u.name} added to group`)
                            setManageSearch('')
                            setManageResults([])
                          } catch (err: any) {
                            toast(err.message || 'Could not add member')
                          } finally {
                            setManageBusyId('')
                          }
                        }}
                      >
                        <span>
                          <b>{u.display_name || u.name}</b>
                          <small>
                            {u.email} · {u.role === 'ADMIN' ? 'Admin' : u.role === 'RESELLER' ? 'Reseller' : 'Customer'}
                          </small>
                        </span>
                        <em>+ Add</em>
                      </button>
                    ))
                ) : (
                  <small className="chat-empty-peer">No matching user to add.</small>
                )}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <small style={{ color: 'var(--muted)', fontWeight: 600 }}>
              Current members ({(managedGroup.members || []).length})
            </small>
            {(managedGroup.members || []).map((m: Row) => {
              const isCreator = m.id === managedGroup.created_by
              return (
                <div
                  key={m.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    background: 'var(--surface-sunken)',
                  }}
                >
                  <div>
                    <b style={{ fontSize: 13 }}>{m.display_name || m.name}</b>
                    <small style={{ display: 'block', color: 'var(--muted)' }}>
                      {m.email} · {m.role === 'ADMIN' ? 'Admin' : m.role === 'RESELLER' ? 'Reseller' : 'Customer'}
                      {isCreator ? ' · Creator' : ''}
                    </small>
                  </div>
                  {!isCreator && (
                    <Button
                      size="sm"
                      disabled={manageBusyId === m.id}
                      onClick={async () => {
                        setManageBusyId(m.id)
                        try {
                          await act('removeChatGroupMember', { groupId: managedGroup.id, userId: m.id }, `${m.display_name || m.name} removed`)
                        } catch (err: any) {
                          toast(err.message || 'Could not remove member')
                        } finally {
                          setManageBusyId('')
                        }
                      }}
                    >
                      <Trash2 size={12} /> Remove
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
        </Dialog>
      )}
    </>
  )
}
