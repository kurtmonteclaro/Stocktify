'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {AlertTriangle,ArrowLeftRight,BarChart3,Bell,Boxes,CalendarDays,Check,CheckCircle2,ChevronRight,ChevronsUpDown,ClipboardList,Contact,FilePlus2,LayoutDashboard,LogOut,Menu,PackagePlus,PanelLeft,Settings as Gear,ShieldCheck,ShoppingBag,Store,UsersRound,X} from 'lucide-react'
import {type Data,type Ctx,type SaleDraft,Brand,Empty,date,isPendingSale,needsVerification} from './shared'
import {Dashboard} from './dashboard'
import {BuyerSheet} from './buyers'
import {Inventory,Restock} from './inventory'
import {CustomerPOFlow,OrderDetail,Orders} from './orders'
import {BuyStockDialog} from './buy-stock'
import {CustomerShop} from './shop'
import {ResellerHome} from './reseller-home'
import {Settings,Resellers,Reports} from './manage'
import {CustomerOrderDialog,PendingOrderTabs} from './customer-order'
import {PaymentPanel} from './payment-panel'
import {DefectiveLog} from './defective'
import {ChatWidget} from './chat'
import {ResellerRequests} from './approval'
import {Dialog} from './ui/dialog'
import {LayoutBar,layout,useLayout} from './panels'
import {Button} from './ui/button'
import {ThemeToggle} from './theme'
import {browser} from '@/lib/browser'
const groups=[['Workspace',[['Restock',PackagePlus],['Inventory',Boxes],['Customer PO',FilePlus2],['Orders',ClipboardList],['Defective',AlertTriangle],['Dashboard',LayoutDashboard]]],['Management',[['Resellers',UsersRound],['Buyers',Contact],['Transactions',ArrowLeftRight],['Reports',BarChart3]]],['Preferences',[['Settings',Gear]]]] as const
const reseller=[['Workspace',[['Overview',LayoutDashboard],['Manage Inventory',Boxes],['Buy Stocks',ShoppingBag],['Purchase Order',FilePlus2],['Transactions',ArrowLeftRight]]],['Preferences',[['Settings',Gear]]]] as const
const customerNav=[['Shop',[['Shop',ShoppingBag],['My Orders',ClipboardList]]],['Preferences',[['Settings',Gear]]]] as const
const VIEW_ALIAS:Record<string,string>={Inventory:'Manage Inventory','Buy Stock':'Buy Stocks','Customer PO':'Purchase Order',Orders:'Transactions'}
export function Workspace({initial}:{initial:Data}){
 const [d,D]=useState(initial),role=d.user.role,admin=role==='ADMIN',isCustomer=role==='CUSTOMER',nav=admin?groups:isCustomer?customerNav:reseller,home=admin?'Restock':isCustomer?'Shop':'Overview',[view,V]=useState(home),[pid,P]=useState(''),[order,O]=useState(''),[drawer,S]=useState(false),[notif,N]=useState(false),[msg,T]=useState(''),[paymentAlert,setPaymentAlert]=useState(0),[saleId,setSaleId]=useState(''),[saleRun,setSaleRun]=useState(0),[verifiedPopup,setVerifiedPopup]=useState<{title:string,body:string,orderId:string}|null>(null),[reviewId,setReviewId]=useState(''),[chatTo,setChatTo]=useState({id:'',n:0}),[drafts,setDrafts]=useState<SaleDraft[]>([]),[draft,setDraft]=useState<SaleDraft|undefined>(),{rail}=useLayout()
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null)
 const seenNotifIds=useRef<Set<string>>(new Set(initial.notifications.map((n:any)=>n.id)))
 const toast=useCallback((message:string)=>{T(message);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>T(''),4200)},[])
 const handleIncomingNotif=useCallback((n:any)=>{
  const title=String(n?.title||''),body=String(n?.body||'')
  const oid=body.match(/SP-\d{8}-\d+/)?.[0]||''
  if(admin&&['New order awaiting verification','Pre-approved order delivered · verify payment','Manual payment awaiting approval','Order shared in chat for approval'].includes(title)){
   setPaymentAlert(n=>n+1);toast(`${title} · ${body}`)
  }else if(role==='RESELLER'&&title==='Payment successful · stock delivered'){
   setVerifiedPopup({title,body,orderId:oid})
  }else{
   toast(`${title}${body?' · '+body:''}`)
  }
 },[admin,role,toast])
 const refresh=useCallback(async()=>{const r=await fetch('/api/workspace',{cache:'no-store'});const result=await r.json();if(!r.ok){if(r.status===401)location.assign('/login');throw Error(result.error)}const fresh=(result.notifications||[]).filter((n:any)=>!n.seen&&!seenNotifIds.current.has(n.id));if(fresh.length){for(const n of result.notifications||[])seenNotifIds.current.add(n.id);handleIncomingNotif(fresh[0])}D(result)},[handleIncomingNotif])
 const go=useCallback((target:string)=>{const [rawV,id]=target.split('#');const v=!admin&&!isCustomer&&VIEW_ALIAS[rawV]?VIEW_ALIAS[rawV]:rawV;V(v);P(id||'');O('');setDraft(undefined);setSaleId('');S(false);N(false);const url=new URL(location.href);url.searchParams.set('view',v);if(id)url.searchParams.set('product',id);else url.searchParams.delete('product');history.pushState({},'',url);window.scrollTo(0,0)},[admin,isCustomer])
 useEffect(()=>{const load=()=>{const params=new URLSearchParams(location.search),rawV=params.get('view');const v=!admin&&!isCustomer&&rawV&&VIEW_ALIAS[rawV]?VIEW_ALIAS[rawV]:rawV;const links=admin?groups:isCustomer?customerNav:reseller;V(links.some(([,items])=>items.some(([name])=>name===v))?v!:home);P(params.get('product')||'');S(false);O('');setDraft(undefined)};load();window.addEventListener('popstate',load);return()=>window.removeEventListener('popstate',load)},[admin,isCustomer,home])
 useEffect(()=>{
  const intervalMs=admin?8000:12000
  const poll=setInterval(()=>{if(!document.hidden)refresh().catch(()=>{})},intervalMs)
  if(!process.env.NEXT_PUBLIC_SUPABASE_URL)return()=>clearInterval(poll)
  const sb=browser(),ch=sb.channel('notifications-'+d.user.id)
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications',filter:'owner_id=eq.'+d.user.id},payload=>{seenNotifIds.current.add(payload.new.id);handleIncomingNotif(payload.new);refresh().catch(()=>{})})
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_messages'},()=>{refresh().catch(()=>{})})
   .subscribe()
  return()=>{void sb.removeChannel(ch);clearInterval(poll)}
 },[admin,d.user.id,refresh,handleIncomingNotif])
 const act=async(op:string,input:unknown={},message?:string)=>{const r=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,input})});const result=await r.json();if(!r.ok)throw Error(result.error);if(!['codes','qr','payment','resellerQr','qrChannelUrl','deliveryCard','galleryImageUrl','chatSearch'].includes(op))await refresh();if(message)toast(message);return result}
 const ctx:Ctx={d,act,go,toast,refresh,openSale:id=>setSaleId(id),openChat:id=>setChatTo(c=>({id,n:c.n+1})),reviewReseller:setReviewId,keepDraft:next=>{setDraft(undefined);setDrafts(list=>[...list,next])},openOrder:id=>{const o=d.orders.find(o=>o.id===id);if(!isCustomer&&o&&isPendingSale(o))setSaleId(id);else O(id)}},sale=isCustomer?undefined:d.orders.find(o=>o.id===saleId&&o.kind==='Customer'),selected=d.orders.find(o=>o.id===order),unread=d.notifications.filter(n=>!n.seen).length,initials=d.user.name.split(' ').slice(0,2).map((n:string)=>n[0]).join('').toUpperCase(),pending=d.orders.filter(needsVerification).length,pendingDefective=(d.defectiveReports||[]).filter(r=>r.status==='Pending').length,requests=d.resellers.filter(r=>r.approval==='pending'),welcome=role==='RESELLER'&&d.notifications.find(n=>!n.seen&&n.title==='Reseller account approved')
 const openDraft=(next:SaleDraft)=>{setDrafts(list=>list.filter(v=>v!==next));go('Customer PO');setDraft(next);setSaleRun(n=>n+1)}
 const roleTitle=admin?'Admin':isCustomer?'Customer':'Reseller'
 return <div className="shell">{drawer&&<button aria-label="Close navigation" className="scrim" onClick={()=>S(false)}/>}<aside id="side-menu" className={'sidebar '+(drawer?'open':'')}><div className="brandrow"><button aria-label="MK Gaming Supply home" onClick={()=>go(home)}><Brand/></button><button aria-label="Close navigation" className="mobileonly ghost" onClick={()=>S(false)}><X size={18}/></button></div><div className="workspaceid"><span className="workspaceicon"><Store size={17}/></span><div><strong>{admin?'Admin workspace':isCustomer?'Customer shop':'Reseller workspace'}</strong><small>{admin?'Merchant console':isCustomer?'Marketplace buyer':(d.user.store_name||'Reseller console')}</small></div></div>
 <nav>{nav.map(([title,links])=><div className="navgroup" key={title}><div className="navcaption">{title}</div>{links.map(([name,Icon])=><button className={'navitem '+(view===name?'current':'')} key={name} title={rail?name:undefined} aria-current={view===name?'page':undefined} onClick={()=>go(name)}><Icon size={17} strokeWidth={1.65}/><span>{name}</span>{name==='Orders'&&pending>0&&<em>{pending}</em>}{name==='Defective'&&pendingDefective>0&&<em>{pendingDefective}</em>}{name==='Resellers'&&requests.length>0&&<em>{requests.length}</em>}</button>)}</div>)}</nav><div className="sidefoot"><div className="environment"><i/>Connected workspace</div><button className="profilebtn" onClick={()=>go('Settings')}><span className="avatar">{initials}</span><span><b>{d.user.name}</b><small>{admin?'Administrator':roleTitle}</small></span><ChevronsUpDown size={14}/></button><button className="navitem" onClick={async()=>{await fetch('/api/auth/logout',{method:'POST'});location.assign('/login')}}><LogOut size={15} strokeWidth={1.7}/><span>Sign out</span></button></div></aside>
 <div className="mainarea"><header className="topbar"><div className="crumb"><button className="mobileonly iconbtn ghost" aria-label="Open menu" onClick={()=>S(true)}><Menu size={20}/></button><button type="button" className="desktoponly iconbtn ghost" aria-expanded={!rail} aria-controls="side-menu" aria-label={rail?'Open side menu':'Minimize side menu'} title={rail?'Open side menu':'Minimize side menu'} onClick={layout.toggleRail}><PanelLeft size={16}/></button><span className="crumbdivider desktoponly"/><span className="desktoponly">{isCustomer?'Shop':'Workspace'}</span><ChevronRight size={13} className="desktoponly"/><b>{view}</b></div><div className="topright">{view!=='Overview'&&view!=='Buy Stocks'&&<LayoutBar toast={toast}/>}<span className="topdate"><CalendarDays size={13}/>{date(Date.now(),true)}</span><span className="rolebadge"><ShieldCheck size={12}/>{roleTitle}</span><span className="crumbdivider"/><ThemeToggle/><button className="bell" aria-label={'Notifications, '+unread+' unread'} onClick={()=>N(true)}><Bell size={16} strokeWidth={1.75}/>{unread>0&&<span className="bellcount">{unread>99?'99+':unread}</span>}</button><button className="avatar topavatar" aria-label="Account settings" onClick={()=>go('Settings')}>{initials}</button></div></header>
 <main id="main" className="content">{d.user.suspended&&<p className="notice">This account is suspended. Contact the administrator to restore transactions.</p>}
 {admin&&(requests.length>0||pending>0&&view!=='Orders'||pendingDefective>0&&view!=='Defective')&&<div className="attention" role="status"><b>Needs you</b>
  {requests.length>0&&<button type="button" onClick={()=>setReviewId(requests[0].id)}><UsersRound size={14}/><b>{requests.length}</b> {requests.length===1?'reseller request':'reseller requests'}</button>}
  {pending>0&&view!=='Orders'&&<button type="button" onClick={()=>go('Orders')}><Bell size={14}/><b>{pending}</b> {pending===1?'payment':'payments'} to verify</button>}
  {pendingDefective>0&&view!=='Defective'&&<button type="button" onClick={()=>go('Defective')}><AlertTriangle size={14}/><b>{pendingDefective}</b> defective {pendingDefective===1?'report':'reports'}</button>}
 </div>}
 {view==='Overview'||view==='Buy Stocks'?<><ResellerHome {...ctx}/>{view==='Buy Stocks'&&<BuyStockDialog key={pid} {...ctx} selected={pid} close={()=>go('Overview')}/>}</>:view==='Shop'?<CustomerShop {...ctx}/>:view==='Dashboard'?<Dashboard {...ctx}/>:view==='Inventory'||view==='Manage Inventory'?<Inventory {...ctx}/>:view==='Restock'?<Restock key={pid} {...ctx} selected={pid}/>:view==='Defective'?<DefectiveLog {...ctx}/>:view==='Orders'||view==='My Orders'||view==='Transactions'?<Orders key={view} {...ctx} view={view}/>:view==='Resellers'?<Resellers {...ctx}/>:view==='Buyers'?<BuyerSheet key={pid} {...ctx} reseller={pid}/>:view==='Reports'?<Reports {...ctx}/>:view==='Settings'?<Settings {...ctx} showSheet={pid==='sheet'}/>:<CustomerPOFlow key={view+pid+saleRun} {...ctx} selected={pid} draft={draft}/>}
 <footer className="footer"><span>MK Gaming Supply</span><span>Asia/Manila <i/> PHP</span></footer></main></div>
 <nav className="bottomnav">{nav[0][1].map(([v,I])=><button className={view===v?'current':''} onClick={()=>go(v)} key={v}><I size={18}/>{v}</button>)}</nav>
 {notif&&<Dialog title="Notifications" close={()=>N(false)}><div className="notificationbar"><span>{unread} unread</span><Button size="sm" disabled={!unread} onClick={()=>act('seen',{},'Notifications marked as read').catch(e=>toast(e.message))}><Check size={13}/>Mark all read</Button></div>{d.notifications.length?d.notifications.map(n=>{const match=String(n.body||'').match(/SP-\d{8}-\d+/);const oid=match?.[0];return <div className="notificationrow" key={n.id}><span className={'ndot '+(n.seen?'read':'')}/><div><b>{n.title}</b><p>{n.body}</p><div style={{display:'flex',alignItems:'center',gap:10,marginTop:3}}><small>{date(n.created_at,true)}</small>{oid&&<button type="button" className="textlink" onClick={()=>{N(false);ctx.openOrder(oid)}}>Open {oid}</button>}</div></div></div>}):<Empty>No notifications yet.</Empty>}</Dialog>}
 {selected&&<OrderDetail key={selected.id} {...ctx} o={selected} close={()=>O('')}/>}
 {sale&&<CustomerOrderDialog key={sale.id} {...ctx} order={sale} close={()=>setSaleId('')} newOrder={()=>{go('Customer PO#'+sale.product_id);setSaleRun(n=>n+1)}}/>}
 {!isCustomer&&<PendingOrderTabs orders={d.orders} openId={saleId} open={setSaleId} more={()=>go('Customer PO')} drafts={drafts} openDraft={openDraft} dropDraft={v=>setDrafts(list=>list.filter(x=>x!==v))}/>}
 {admin&&<PaymentPanel {...ctx} alert={paymentAlert}/>}
 {!admin&&!isCustomer&&verifiedPopup&&<Dialog title="Order verified · Stock added" close={()=>setVerifiedPopup(null)}>
  <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:12,color:'var(--good)'}}>
   <CheckCircle2 size={22}/>
   <b>Your payment has been verified and stock is now in your inventory!</b>
  </div>
  <p style={{marginBottom:16,color:'var(--text-secondary)'}}>
   Order <b>{verifiedPopup.orderId||verifiedPopup.body}</b> is confirmed. You can immediately manage the codes in your inventory or create a customer purchase order.
  </p>
  <div className="actionbar">
   <Button variant="default" onClick={()=>{setVerifiedPopup(null);go('Manage Inventory')}}><Boxes size={14}/>View My Inventory</Button>
   <Button onClick={()=>{setVerifiedPopup(null);go('Purchase Order')}}><FilePlus2 size={14}/>Create Customer PO</Button>
   <Button onClick={()=>setVerifiedPopup(null)}>Close</Button>
  </div>
 </Dialog>}
 {admin&&<ResellerRequests {...ctx} openId={reviewId} setOpenId={setReviewId}/>}
 {welcome&&<Dialog title="You're approved" close={()=>{act('seen',{id:welcome.id}).catch(e=>toast(e.message))}}><p>Your reseller account is ready. You can now buy stock and message the admin.</p><div className="actionbar"><Button variant="default" onClick={()=>{act('seen',{id:welcome.id}).catch(e=>toast(e.message));go('Buy Stocks')}}><ShoppingBag size={14}/>Buy stocks</Button></div></Dialog>}
 <ChatWidget {...ctx} to={chatTo}/>
 {msg&&<div className="toast" role="status"><Check size={16}/>{msg}</div>}</div>
}
