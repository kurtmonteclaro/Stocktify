'use client'
import {useEffect,useState} from 'react'
import {ChartNoAxesColumnIncreasing,Download,ExternalLink,FileSpreadsheet,Link2,LogOut,MessageSquare,MessageSquareText,PackagePlus,Plus,QrCode,Settings2,ShieldCheck,Tag,Trash2,UserRound,UsersRound} from 'lucide-react'
import {type Ctx,type Row,Field,SearchBox,SectionTitle,Status,Empty,csv,date,lastSeen,php,upload} from './shared'
import {Dialog} from './ui/dialog'
import {Button} from './ui/button'
import {Form,Run,val,cents} from './forms'
import {Orders} from './orders'
import {CollapsiblePanel} from './panels'
import {browser} from '@/lib/browser'

const ADMIN_PRESET_CHANNELS=['GCash','Maya','MariBank','Metrobank'] as const
const RESELLER_PRESET_CHANNELS=['GCash','Maya','MariBank','Metrobank','BDO','BPI','GoTyme','SeaBank','UnionBank','PayPal'] as const

function QrChannelsManager({d,act,admin}:{d:Ctx['d'],act:Ctx['act'],admin:boolean}){
 const channels=d.qrChannels||[]
 const [urls,setUrls]=useState<Record<string,string>>({})
 const [adding,setAdding]=useState(false)
 const [editing,setEditing]=useState<Row|null>(null)

 useEffect(()=>{
  let live=true
  async function load(){
   const next:Record<string,string>={}
   for(const ch of channels){
    if(ch.qr_path){
     const r=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'qrChannelUrl',input:{id:ch.id}})})
     if(r.ok){const data=await r.json();next[ch.id]=data.url}
    }
   }
   if(live)setUrls(next)
  }
  load().catch(()=>{})
  return()=>{live=false}
 },[channels])

 const maxChannels=admin?20:10
 const nextSlot=Math.min(maxChannels,channels.length+1)
 const atLimit=!admin&&channels.length>=10

 return <CollapsiblePanel id="settings-qr" className="cpanel-full" title={admin?'Payment QR codes':'My payment QR codes'} icon={QrCode} summaryBadge={[admin?channels.length:`${channels.length} / 10`,!channels.some(c=>c.enabled)&&{text:'None active',tone:'alert'}]} actions={<Button variant="default" size="sm" disabled={atLimit} onClick={()=>{setEditing(null);setAdding(true)}}><Plus size={14}/>{atLimit?'Limit reached (10/10)':'Add QR channel'}</Button>}><div className="cpanel-pad">

  <div className="actionbar" style={{margin:'0 0 14px'}}>
   {(admin?ADMIN_PRESET_CHANNELS:RESELLER_PRESET_CHANNELS).map((preset,idx)=>{
    const exists=channels.find(c=>c.label.toLowerCase()===preset.toLowerCase())
    return <Button key={preset} size="sm" variant={exists?'outline':'default'} disabled={!exists&&atLimit} onClick={()=>{setEditing(exists||{slot:Math.min(maxChannels,idx+1),label:preset,account_name:'',account_number:'',qr_path:'',instructions:'',enabled:true});setAdding(true)}}>{exists?'Edit ':'Set up '}{preset}</Button>
   })}
  </div>

  {channels.length>0?<div className="cataloggrid" style={{padding:'6px 0 0'}}>
   {channels.map((ch,idx)=><div className="catalogcard" key={ch.id}>
    <div className="receiptbrand">
     <div>
      <small>{admin?ch.label:`QR ${ch.slot||idx+1}`}</small>
      <b style={{display:'block',fontSize:14}}>{ch.label}</b>
     </div>
     <Status value={ch.enabled?'Active':'Inactive'}/>
    </div>
    {urls[ch.id]?<img className="qrpreview" style={{margin:'4px auto'}} src={urls[ch.id]} alt={ch.label+' QR'}/>:<div className="notice" style={{margin:0}}>No QR image uploaded yet.</div>}
    <small>{[ch.account_name,ch.account_number].filter(Boolean).join(' · ')||'No account details'}</small>
    <div className="actionbar" style={{marginTop:'auto'}}>
     <Button size="sm" onClick={()=>{setEditing(ch);setAdding(true)}}>Edit</Button>
     <Run run={()=>act('deleteQrChannel',{id:ch.id},'QR channel removed')}><Trash2 size={13}/>Remove</Run>
    </div>
   </div>)}
  </div>:<Empty>{admin?'Configure GCash, Maya, MariBank, or Metrobank QR codes above so resellers can pay during stock checkout.':'No saved QR codes yet. Add QR 1, QR 2, or QR 3 with your preferred labels.'}</Empty>}

  {adding&&<Dialog title={editing?.id?`Edit ${editing.label} QR`:'Add payment QR channel'} close={()=>{setAdding(false);setEditing(null)}}>
   <Form label="Save QR channel" run={async f=>{
    const file=f.get('qr_file') as File
    const qr_path=file?.size?await upload(file,'qr'):(editing?.qr_path||'')
    await act('saveQrChannel',{
     ...(editing?.id?{id:editing.id}:{}),
     slot:Number(val(f,'slot')||nextSlot),
     label:val(f,'label'),
     account_name:val(f,'account_name'),
     account_number:val(f,'account_number'),
     qr_path,
     instructions:val(f,'instructions'),
     enabled:f.get('enabled')==='on',
    },'QR channel saved')
    setAdding(false);setEditing(null)
   }}>
    <Field label={admin?'Channel label (GCash, Maya, MariBank, Metrobank)':'Payment method label (up to 10 saved)'}><input name="label" required defaultValue={editing?.label||''} list="qr-label-presets" placeholder="e.g. GCash"/><datalist id="qr-label-presets">{(admin?ADMIN_PRESET_CHANNELS:RESELLER_PRESET_CHANNELS).map(p=><option key={p} value={p}/>)}</datalist></Field>
    <Field label={`Slot number (1–${maxChannels})`}><input type="number" name="slot" min="1" max={maxChannels} defaultValue={editing?.slot||nextSlot} required/></Field>
    <Field label="Account name"><input name="account_name" defaultValue={editing?.account_name||''} placeholder="Account holder name"/></Field>
    <Field label="Account / mobile number"><input name="account_number" defaultValue={editing?.account_number||''} placeholder="09xx / account number"/></Field>
    <Field label={'QR code image'+(editing?.qr_path?' · uploaded':'')} wide><input type="file" name="qr_file" accept="image/png,image/jpeg,image/webp"/></Field>
    <Field label="Payment note / instructions" wide><textarea name="instructions" rows={2} defaultValue={editing?.instructions||''}/></Field>
    <label className="check wide"><input type="checkbox" name="enabled" defaultChecked={editing?.enabled??true}/>Active for checkout</label>
   </Form>
  </Dialog>}
 </div></CollapsiblePanel>
}

function MessagePresetsManager({d,act}:{d:Ctx['d'],act:Ctx['act']}){
 const presets=d.messagePresets||[]
 const [adding,setAdding]=useState(false)
 const [editing,setEditing]=useState<Row|null>(null)

 return <CollapsiblePanel id="settings-messages" className="cpanel-full" defaultCollapsed title="Saved messages" icon={MessageSquareText} summaryBadge={presets.length} actions={<Button variant="default" size="sm" onClick={()=>{setEditing(null);setAdding(true)}}><Plus size={14}/>Add preset</Button>}><div className="cpanel-pad">
  {presets.length>0?<div className="cataloggrid" style={{padding:'6px 0 0'}}>
   {presets.map(p=><div className="catalogcard" key={p.id}>
    <b style={{fontSize:14}}>{p.label}</b>
    <p style={{fontSize:12.5,color:'var(--text-secondary)',whiteSpace:'pre-wrap',margin:'6px 0 10px'}}>{p.body}</p>
    <div className="actionbar" style={{marginTop:'auto'}}>
     <Button size="sm" onClick={()=>{setEditing(p);setAdding(true)}}>Edit</Button>
     <Run run={()=>act('deleteMessagePreset',{id:p.id},'Message preset deleted')}><Trash2 size={13}/>Remove</Run>
    </div>
   </div>)}
  </div>:<Empty>No saved message presets yet. Add your go-to thank-you or warranty message above.</Empty>}
  {adding&&<Dialog title={editing?'Edit message preset':'Add custom message preset'} close={()=>{setAdding(false);setEditing(null)}}>
   <Form label="Save preset" run={async f=>{
    await act('saveMessagePreset',{...(editing?.id?{id:editing.id}:{}),label:val(f,'label'),body:val(f,'body')},'Message preset saved')
    setAdding(false);setEditing(null)
   }}>
    <Field label="Preset label" wide><input name="label" required maxLength={80} defaultValue={editing?.label||''} placeholder="e.g. Thank you, Warranty note, Fast vouch"/></Field>
    <Field label="Message text" wide><textarea name="body" required rows={4} maxLength={2000} defaultValue={editing?.body||''} placeholder="Inserted directly into your delivery card…"/></Field>
   </Form>
  </Dialog>}
 </div></CollapsiblePanel>
}

export function Settings(ctx:Ctx&{showSheet?:boolean}){
 const {d,act}=ctx,[sheet,S]=useState(!!ctx.showSheet),[savingProfile,setSavingProfile]=useState(false),[profileErr,setProfileErr]=useState(''),[signingOut,setSigningOut]=useState(false)
 const admin=d.user.role==='ADMIN',isReseller=d.user.role==='RESELLER',isCustomer=d.user.role==='CUSTOMER',s=d.settings,[previews,setPreviews]=useState<{gcash?:string,bank?:string}>({})
 useEffect(()=>{
  if(isCustomer)return
  let live=true
  async function load(){
   const next:{gcash?:string,bank?:string}={}
   for(const t of ['gcash','bank'] as const){
    if(s[t+'_qr']){
     const r=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'qr',input:{recipient:'self',type:t}})})
     if(r.ok){const data=await r.json();next[t]=data.url}
    }
   }
   if(live)setPreviews(next)
  }
  load().catch(()=>{})
  return()=>{live=false}
 },[isCustomer,s.gcash_qr,s.bank_qr])

 async function onSaveProfile(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(savingProfile)return
  const f=new FormData(e.currentTarget)
  setSavingProfile(true);setProfileErr('')
  try{
   await act('name',{name:val(f,'name'),...(!isCustomer?{vouchUrl:val(f,'vouchUrl')}:{}),...(isReseller?{storeName:val(f,'storeName'),paymentQrUrl:val(f,'paymentQrUrl')}:{})},'Profile updated')
  }catch(err){setProfileErr((err as Error).message)}
  finally{setSavingProfile(false)}
 }

 async function onSignOut(){
  setSigningOut(true)
  try{await fetch('/api/auth/logout',{method:'POST'});location.assign('/login')}
  finally{setSigningOut(false)}
 }

 const accountStack=<div className="settings-stack">
  {/* Account Details Card */}
  <CollapsiblePanel id="settings-account" title="Account details" icon={UserRound} summaryBadge={d.user.name}><form onSubmit={onSaveProfile}>
   <div className="settings-card-body">
    <div className="kv"><span>Role</span><span className="rolebadge"><ShieldCheck size={12}/>{admin?'Administrator':isCustomer?'Customer':'Reseller'}</span></div>
    <div className="kv" style={{marginBottom:18}}><span>Email</span><b>{d.user.email}</b></div>
    <div className="formgrid">
     <Field label="Display name" wide><input name="name" required defaultValue={d.user.name}/></Field>
     {isReseller&&<Field label="Store name" wide><input name="storeName" maxLength={120} defaultValue={d.user.store_name||''} placeholder="Your public reseller store name"/></Field>}
     {!isCustomer&&<Field label="Default Link for Vouch (auto-fills Customer PO)" wide><input type="url" name="vouchUrl" maxLength={500} defaultValue={d.user.vouch_url||''} placeholder="https://..."/></Field>}
     {isReseller&&<Field label="Fallback payment QR URL (optional)" wide><input type="url" name="paymentQrUrl" maxLength={500} defaultValue={d.user.payment_qr_url||''} placeholder="https://..."/></Field>}
    </div>
    {profileErr&&<p className="formerror" role="alert" style={{marginTop:12}}>{profileErr}</p>}
   </div>
   <div className="settings-card-foot">
    <Button type="submit" variant="default" className="settings-btn" disabled={savingProfile}>{savingProfile?'Saving…':'Save profile'}</Button>
   </div>
  </form></CollapsiblePanel>

  {/* Google Sheet Integration (Reseller only) */}
  {isReseller&&<section className="panel settings-card">
   <div className="settings-card-body">
    <div className="settings-row">
     <div>
      <h3>Google Sheet sync</h3>
      <p>Export inventory, customer orders, and profit to a private Google Sheet.</p>
     </div>
     <Button className="settings-btn" onClick={()=>S(true)}><FileSpreadsheet size={15}/>My Google Sheet</Button>
    </div>
   </div>
  </section>}

  {/* Session / Sign Out Card */}
  <section className="panel settings-card">
   <div className="settings-card-body">
    <div className="settings-row">
     <div>
      <h3>Session</h3>
      <p>Sign out of your MK Gaming Supply account on this device.</p>
     </div>
     <button type="button" className="btn-danger-outline settings-btn" disabled={signingOut} onClick={onSignOut}><LogOut size={14}/>{signingOut?'Signing out…':'Sign out'}</button>
    </div>
   </div>
  </section>
 </div>

 return <>
  <SectionTitle title="Settings" subtitle={isCustomer?'Manage your account details, security, and active session.':'Manage your account, security, labeled QR channels, and integrations.'}/>
  {isCustomer?<div className="settings-narrow">{accountStack}</div>:<div className="settingsgrid">
   {accountStack}
   <CollapsiblePanel id="settings-legacy" defaultCollapsed title={admin?'Older payment settings':'Older payment channels'} icon={Settings2} summaryBadge={s.enabled?'On':'Off'}><div className="cpanel-pad"><Form run={async f=>{const input:Row={enabled:f.get('enabled')==='on'};for(const k of ['gcash_name','gcash_number','bank_name','bank_account','bank_number','instructions'])input[k]=val(f,k)
    for(const k of ['gcash_qr','bank_qr']){const file=f.get(k) as File;input[k]=file?.size?await upload(file,'qr'):s[k]||''}await act('settings',input,'Payment settings saved')}}>
    <label className="check wide"><input name="enabled" type="checkbox" defaultChecked={s.enabled}/>Enable {admin?'manual QR payments for resellers':'my customer payment QR at checkout'}</label>
    {([['gcash_name','GCash account name'],['gcash_number','GCash mobile number'],['gcash_qr','Official GCash QR'],['bank_name','Bank name'],['bank_account','Bank account name'],['bank_number','Bank account number'],['bank_qr','Official bank QR']] as const).map(([k,l])=><Field key={k} label={l+(k.endsWith('qr')&&s[k]?' · uploaded':'')} wide={k.endsWith('qr')}>{k.endsWith('qr')?<><input type="file" name={k} accept="image/png,image/jpeg,image/webp"/>{previews[k==='gcash_qr'?'gcash':'bank']&&<img className="qrpreview" src={previews[k==='gcash_qr'?'gcash':'bank']} alt={l+' preview'}/>}</>:<input name={k} defaultValue={s[k]||''}/>}</Field>)}<Field label="Payment instructions" wide><textarea name="instructions" defaultValue={s.instructions}/></Field></Form></div></CollapsiblePanel>
   <QrChannelsManager d={d} act={act} admin={admin}/>
   <MessagePresetsManager d={d} act={act}/>
  </div>}
  {sheet&&<Dialog title="My Google Sheet & account" close={()=>S(false)}><div className="kv"><span>Reseller</span><b>{d.user.name}</b></div><div className="kv"><span>Google email</span><b>{d.sheet?.email||'Awaiting connection'}</b></div><p>Sync inventory, orders, revenue, expenses, and profit to a private spreadsheet.</p><div className="actionbar"><a className="btn outline" href="/api/sheets/connect"><Link2 size={14}/>{d.sheet?'Reconnect Google account':'Continue with Google · Connect sheet'}</a>{d.sheet&&<><a className="btn outline" href={'https://docs.google.com/spreadsheets/d/'+d.sheet.sheet_id} target="_blank" rel="noreferrer">Open my sheet <ExternalLink size={14}/></a><Run primary run={()=>act('sync',{},'Spreadsheet synced')}>Sync now</Run></>}</div></Dialog>}
 </>
}
function TesterSection({r,d,act}:{r:Row,d:Ctx['d'],act:Ctx['act']}){
 const products=d.products.filter(p=>!p.archived)
 return <CollapsiblePanel id="reseller-tester" defaultCollapsed title="Tester account" icon={ShieldCheck} summaryBadge={r.is_tester?{text:'On',tone:'alert'}:'Off'}><div className="cpanel-pad">
  <p>{r.is_tester?'This account only sees and buys test stock. It cannot take anything from your real inventory, and its orders do not count in your sales.':'Turn this on to give the account a separate test inventory with fake codes instead of your real stock.'}</p>
  <div className="actionbar"><Run primary={!r.is_tester} run={()=>act('setTester',{id:r.id,tester:!r.is_tester},r.is_tester?'Account now buys real stock':'Account now uses test stock only')}>{r.is_tester?'Switch to real stock':'Make tester account'}</Run></div>
  {r.is_tester&&<>
   {(d.testProducts||[]).map(p=><div className="kv" key={p.id}><span>{p.name}</span><b>{p.available} available</b></div>)}
   {products.length?<Form label="Add test stock" run={async f=>{await act('addTestStock',{product:val(f,'product'),qty:Number(val(f,'qty'))},'Test stock added')}}>
    <Field label="Copy from product"><select name="product">{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
    <Field label="Fake codes to add"><input type="number" name="qty" min="1" max="100" defaultValue={5} required/></Field>
   </Form>:<p>Add a real product first, then you can make a test copy of it.</p>}
  </>}
 </div></CollapsiblePanel>
}
function PriceRow({r,p,saved,act,label}:{r:Row,p:Row,saved?:number,act:Ctx['act'],label?:string}){
 const [draft,setDraft]=useState(((saved??Number(p.price))/100).toFixed(2)),value=Math.round(Number(draft)*100),current=saved??Number(p.price)
 return <div className="pricerow"><span><b>{label||p.name}</b><small>{saved===undefined?'Standard price':'Saved price · standard is '+php(p.price,true)}</small></span>
  <input type="number" min="1" step=".01" aria-label={'Price for '+(label||p.name)} value={draft} onChange={e=>setDraft(e.target.value)}/>
  <Run primary={value!==current} disabled={!(value>=100)||value===current} run={()=>act('pricing',{id:r.id,product:p.id,price:value},'Price saved for '+r.name)}>Save</Run>
  {saved!==undefined&&<Run run={async()=>{await act('pricing',{id:r.id,product:p.id,price:null},'Back to the standard price');setDraft((Number(p.price)/100).toFixed(2))}}>Reset</Run>}
 </div>
}
function PriceList({r,d,act}:{r:Row,d:Ctx['d'],act:Ctx['act']}){
 const items=r.is_tester?(d.testProducts||[]):d.products.filter(p=>!p.archived)
 const custom=items.filter(p=>d.pricing.some(v=>v.owner_id===r.id&&v.product_id===p.id)).length
 return <CollapsiblePanel id="reseller-prices" title="Preset prices" icon={Tag} summaryBadge={custom+' of '+items.length+' set'}><div className="cpanel-pad"><p>What {r.name} pays per item, both when you deliver stock and when they buy it themselves.</p>
  {items.map(p=>{const v=d.pricing.find(v=>v.owner_id===r.id&&v.product_id===p.id);return <PriceRow key={p.id} r={r} p={p} saved={v?Number(v.price):undefined} act={act}/>})}
  {!items.length&&<p>{r.is_tester?'Add test stock first.':'Add a product first.'}</p>}
 </div></CollapsiblePanel>
}
/** The same preset prices seen from one item: every reseller who can buy it, with what they pay. */
export function ItemPrices({p,d,act}:{p:Row,d:Ctx['d'],act:Ctx['act']}){
 const list=d.resellers.filter(r=>!r.is_tester&&r.approval==='approved')
 return <><p>Each reseller only sees their own price for this item. Anyone without a saved price sees the standard {php(p.price,true)}.</p>
  {list.map(r=>{const v=d.pricing.find(v=>v.owner_id===r.id&&v.product_id===p.id);return <PriceRow key={r.id} r={r} p={p} label={r.name} saved={v?Number(v.price):undefined} act={act}/>})}
  {!list.length&&<p>No registered resellers yet.</p>}
 </>
}
export function Resellers(ctx:Ctx){const {d,act}=ctx,[search,S]=useState(''),[id,I]=useState('');const list=d.resellers.map(r=>({...r,spend:d.orders.filter(o=>o.owner_id===r.id&&o.delivered).reduce((n,o)=>n+o.net_revenue,0)} as Row)).sort((a,b)=>b.spend-a.spend),r=list.find(v=>v.id===id),waiting=list.filter(v=>v.approval==='pending').length
 return <><SectionTitle title="Resellers" subtitle="Review reseller rankings, pre-approval permissions, custom pricing, and account access."/><CollapsiblePanel id="resellers" title="Reseller list" icon={UsersRound} summaryBadge={[list.length,waiting>0&&{text:waiting+' waiting',tone:'alert'}]}><div className="toolbar"><SearchBox placeholder="Search resellers…" value={search} set={S}/></div><div className="tablewrap"><table><thead><tr>{['Rank','Reseller','Joined','Total spending','Approval','Status',''].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{list.map((v,i)=>({...v,rank:i+1}) as Row).filter(v=>(v.name+' '+v.email).toLowerCase().includes(search.toLowerCase())).map(v=><tr key={v.id}><td>#{v.rank}</td><td><b>{v.name}{v.is_tester?' · Tester':''}</b><small>{v.email}</small>{v.approval==='approved'&&<small className="presence"><i className={v.online?'on':''}/>{lastSeen(v)}</small>}</td><td>{date(v.created_at,true)}</td><td>{php(v.spend)}</td><td><Status value={v.pre_approved?'Pre-approved':'Manual'}/></td><td><Status value={v.approval==='pending'?'Waiting for approval':v.approval==='declined'?'Declined':v.suspended?'Suspended':'Active'}/></td><td><div className="actions">{v.approval!=='approved'?<Button size="sm" variant="default" onClick={()=>ctx.reviewReseller(v.id)}>Review request</Button>:<><Button size="sm" disabled={v.suspended} onClick={()=>ctx.openChat(v.id)}><MessageSquare size={13}/>Message</Button><Button size="sm" variant="default" disabled={v.suspended} onClick={()=>ctx.go('Customer PO#to:'+v.id)}><PackagePlus size={13}/>Deliver stock</Button><Button size="sm" onClick={()=>I(v.id)}>Manage</Button></>}</div></td></tr>)}</tbody></table></div>{!list.length&&<Empty>No registered resellers yet.</Empty>}</CollapsiblePanel>
 {r&&<Dialog wide title={r.name} close={()=>I('')}><p>{r.email} · Joined {date(r.created_at,true)}</p><div className="kv"><span>Total spending</span><b>{php(r.spend,true)}</b></div><div className="kv"><span>Order pre-approval</span><Status value={r.pre_approved?'Pre-approved':'Manual'}/></div><p style={{marginTop:10}}>Pre-approved resellers get their codes as soon as they submit payment. Each order stays DELIVERED - UNPAID until you confirm the money arrived, and instant delivery is paused while any order is unpaid.</p><div className="actionbar"><Button variant="default" disabled={r.suspended} onClick={()=>ctx.go('Customer PO#to:'+r.id)}><PackagePlus size={14}/>Deliver stock</Button><Button onClick={()=>ctx.go('Buyers#'+r.id)}><UsersRound size={14}/>View buyers</Button><Run run={()=>act('preApprove',{id:r.id,preApproved:!r.pre_approved},r.pre_approved?'Pre-approval removed':'Reseller pre-approved for instant delivery')}>{r.pre_approved?'Disable pre-approval':'Pre-approve orders'}</Run><Run run={()=>act('suspend',{id:r.id,suspended:!r.suspended},'Account access updated')}>{r.suspended?'Reactivate':'Suspend'} account</Run></div><PriceList key={r.id} r={r} d={d} act={act}/><TesterSection key={r.id+"-test"} r={r} d={d} act={act}/><Orders {...ctx} view="Orders" owner={id}/></Dialog>}</>
}
export function Reports({d}:Ctx){const [period,P]=useState('Last 30 days');const cutoff=Date.now()-(period==='Last 7 days'?7:period==='Last 30 days'?30:365)*86400000
 const list=d.products.map(p=>{const o=d.orders.filter(o=>o.product_id===p.id&&o.delivered&&+new Date(o.paid_at||o.created_at)>=cutoff);return {product:p.name,units:o.reduce((n,r)=>n+r.qty,0),revenue:o.reduce((n,r)=>n+r.net_revenue,0),cost:o.reduce((n,r)=>n+r.cost,0)}}).sort((a,b)=>b.revenue-a.revenue)
 return <><SectionTitle title="Reports" subtitle="Review product sales, cost of goods, and realized profit."><select value={period} aria-label="Report period" onChange={e=>P(e.target.value)}><option>Last 7 days</option><option>Last 30 days</option><option>Last 365 days</option></select><Button onClick={()=>csv('sales-report.csv',list.map(r=>({product:r.product,units:r.units,revenue_php:r.revenue/100,cost_php:r.cost/100,profit_php:(r.revenue-r.cost)/100})))} disabled={!list.length}><Download size={15}/>Export report</Button></SectionTitle><CollapsiblePanel id="report-products" title="Product performance" icon={ChartNoAxesColumnIncreasing} summaryBadge={[php(list.reduce((n,r)=>n+r.revenue,0))+' sales',php(list.reduce((n,r)=>n+r.revenue-r.cost,0))+' profit']}><div className="tablewrap"><table><thead><tr>{['Product','Units sold','Revenue','Cost of goods','Profit'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{list.map(r=><tr key={r.product}><td>{r.product}</td><td>{r.units}</td><td>{php(r.revenue)}</td><td>{php(r.cost)}</td><td className="positive">{php(r.revenue-r.cost)}</td></tr>)}</tbody></table></div></CollapsiblePanel></>
}
