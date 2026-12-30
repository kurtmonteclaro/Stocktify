'use client'
import {useEffect,useMemo,useRef,useState} from 'react'
import {CheckCircle2,ExternalLink,MessageSquare,Paperclip,Send,ShieldCheck,Users,X} from 'lucide-react'
import {Button} from './ui/button'
import {type Ctx,type Row,Status,date,php} from './shared'

function dmRoomKey(a: string, b: string) {
  return 'dm:' + [a, b].sort().join(':')
}

export function ChatWidget(ctx: Ctx) {
  const { d, act, openOrder, toast } = ctx
  const isAdmin = d.user.role === 'ADMIN'
  const isReseller = d.user.role === 'RESELLER'
  if (!isAdmin && !isReseller) return null

  const peers = d.chatPeers || []
  const allMessages = d.chatMessages || []

  const [open, setOpen] = useState(false)
  const [room, setRoom] = useState<{ type: 'group' | 'dm'; key: string; peer?: Row }>({
    type: 'group',
    key: 'group:general',
  })
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [approvingId, setApprovingId] = useState('')
  const [seenCount, setSeenCount] = useState(allMessages.length)
  const feedRef = useRef<HTMLDivElement | null>(null)

  const pendingPurchases = useMemo(
    () =>
      d.orders.filter(
        (o) => o.kind === 'Purchase' && ['Pending', 'Awaiting Payment', 'Pending Verification'].includes(o.status),
      ),
    [d.orders],
  )

  const roomMessages = useMemo(
    () => allMessages.filter((m) => m.room_key === room.key),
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

  async function send(orderId?: string) {
    const body = draft.trim()
    if (!body && !orderId) return
    setSending(true)
    try {
      await act(
        'chatSend',
        {
          roomType: room.type,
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
      await act('approve', { id: orderId }, `Order ${orderId} approved & stock transferred`)
    } catch (e: any) {
      toast(e.message || 'Could not approve order')
    } finally {
      setApprovingId('')
    }
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          className="chat-launcher"
          aria-label="Open chat"
          onClick={() => {
            setOpen(true)
            setSeenCount(allMessages.length)
          }}
        >
          <MessageSquare size={18} />
          <span>Chat</span>
          {unread > 0 && <em className="chat-badge">{unread > 99 ? '99+' : unread}</em>}
        </button>
      )}

      {open && (
        <section className="chat-drawer" aria-label="Admin and reseller chat">
          <aside className="chat-rail">
            <div className="chat-rail-head">
              <b>Messages</b>
            </div>
            <button
              type="button"
              className={'chat-room-btn ' + (room.key === 'group:general' ? 'active' : '')}
              onClick={() => setRoom({ type: 'group', key: 'group:general' })}
            >
              <Users size={14} />
              <span>Group chat</span>
            </button>
            <div className="chat-rail-cap">Direct messages</div>
            <div className="chat-peer-list">
              {peers.map((peer) => {
                const key = dmRoomKey(d.user.id, peer.id)
                return (
                  <button
                    type="button"
                    key={peer.id}
                    className={'chat-room-btn ' + (room.key === key ? 'active' : '')}
                    onClick={() => setRoom({ type: 'dm', key, peer })}
                  >
                    {peer.role === 'ADMIN' ? <ShieldCheck size={14} /> : <MessageSquare size={13} />}
                    <span>{peer.display_name || peer.name}</span>
                    {peer.role === 'ADMIN' && <small>Admin</small>}
                  </button>
                )
              })}
              {!peers.length && <small className="chat-empty-peer">No other users yet</small>}
            </div>
          </aside>

          <div className="chat-main">
            <header className="chat-head">
              <div>
                <b>{room.type === 'group' ? 'Group chat (All Admins & Resellers)' : room.peer?.display_name || room.peer?.name}</b>
                <small>{room.type === 'group' ? 'Shared channel' : room.peer?.role === 'ADMIN' ? 'Private DM with Admin' : 'Private DM'}</small>
              </div>
              <button type="button" className="iconbtn ghost" aria-label="Close chat" onClick={() => setOpen(false)}>
                <X size={16} />
              </button>
            </header>

            <div className="chat-feed" ref={feedRef}>
              {roomMessages.map((m) => {
                const mine = m.sender_id === d.user.id
                const liveOrder = m.order_id ? d.orders.find((o) => o.id === m.order_id) : null
                const orderStatus = liveOrder?.status || m.order_status
                const canApprove =
                  isAdmin &&
                  m.order_id &&
                  ['Pending', 'Awaiting Payment', 'Pending Verification'].includes(orderStatus)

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
                          <Status value={orderStatus === 'Pending Verification' ? 'Waiting for Verification' : orderStatus === 'Completed' ? 'Confirmed' : orderStatus || 'Pending'} />
                        </div>
                        <small>
                          {m.order_qty} × {m.order_product} · <b className="amount">{php(m.order_total, true)}</b> · {m.order_method}
                        </small>
                        {m.order_reference && <small>Ref: <code>{m.order_reference}</code></small>}
                        <div className="actions" style={{ marginTop: 8 }}>
                          {canApprove && (
                            <Button
                              size="sm"
                              variant="default"
                              disabled={approvingId === m.order_id}
                              onClick={() => approveInChat(m.order_id)}
                            >
                              <CheckCircle2 size={12} /> {approvingId === m.order_id ? 'Approving…' : 'Approve & Transfer'}
                            </Button>
                          )}
                          <Button size="sm" onClick={() => openOrder(m.order_id)}>
                            <ExternalLink size={12} /> Details
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
              {!roomMessages.length && (
                <div className="chat-empty">
                  <MessageSquare size={20} />
                  <span>No messages yet. Say hello or attach a pending order below.</span>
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
              {isReseller && (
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
                disabled={sending}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={room.type === 'group' ? 'Message group chat…' : `Message ${room.peer?.display_name || 'user'}…`}
              />
              <Button size="sm" variant="default" type="submit" disabled={sending || !draft.trim()}>
                <Send size={13} />
              </Button>
            </form>
          </div>
        </section>
      )}
    </>
  )
}
