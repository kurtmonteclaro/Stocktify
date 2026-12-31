'use client'
import {AlertCircle,AlertTriangle,CheckCircle2,Clock,Flame,Hexagon,Diamond,Gamepad2,Layers3,KeyRound,Package,Search} from 'lucide-react'
import type {ReactNode} from 'react'
import {BrandFull,BrandLogo} from './brand'
export {BrandFull,BrandLogo}
export type Row=Record<string,any>
export type Data={user:Row,testTools?:boolean,testProducts?:Row[],autoPay?:''|'test'|'trial'|'live',products:Row[],shopListings?:Row[],orders:Row[],resellers:Row[],stock:Row[],notifications:Row[],settings:Row,merchant:Row,sheet:Row|null,pricing:Row[],qrChannels?:Row[],merchantQrChannels?:Row[],instructions?:Row[],defectiveReports?:Row[],gallery?:Row[],chatGroups?:Row[],chatPeers?:Row[],chatMessages?:Row[],messagePresets?:Row[],merchantName:string}
export type Ctx={d:Data,go:(v:string)=>void,refresh:()=>Promise<void>,act:(op:string,input?:unknown,msg?:string)=>Promise<any>,toast:(m:string)=>void,openOrder:(id:string)=>void,openSale:(id:string)=>void,openChat:(resellerId:string)=>void,reviewReseller:(id:string)=>void,keepDraft:(draft:SaleDraft)=>void}
/** A purchase order that was minimized before it was created. Nothing is saved or reserved yet. */
export type SaleDraft={request:string,label:string,total:number,form:Row}
export const php=(c:number,dec=false)=>new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP',minimumFractionDigits:dec?2:0,maximumFractionDigits:dec?2:2}).format(Number(c||0)/100)
export function orderNetTotal(o:Row):number{
 const discount=Math.max(0,Number(o.discount||0))
 const qty=Number(o.qty||0)
 const price=Number(o.price||0)
 if(o.kind==='Customer'&&qty>0&&price>0)return Math.max(0,price*qty-discount)
 return Math.max(0,Number(o.total||0))
}
export function orderProfit(o:Row):number{
 return orderNetTotal(o)-Number(o.cost||0)
}
export const date=(d:any,year=false)=>new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',month:'short',day:'numeric',...(year?{year:'numeric'}:{})}).format(new Date(d))
export const timestamp=(v:any)=>new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'}).format(new Date(v))+' PHT'
export function lastSeen(r:Row){
 if(r.online)return 'Online now'
 if(!r.last_seen_at)return 'Offline'
 const mins=Math.max(1,Math.round((Date.now()-+new Date(r.last_seen_at))/60000))
 return 'Last seen '+(mins<60?mins+' min ago':mins<1440?Math.round(mins/60)+' hr ago':date(r.last_seen_at))
}
export const day=(d:any)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d))
export function Brand(){return <BrandLogo size="md"/>}
export function ProductIcon({name=''}:{name?:string}){const n=name.toLowerCase();const Icon=(n.includes('orb')?Flame:n.includes('kinah')?Diamond:n.includes('steam')?Gamepad2:n.includes('valorant')?Hexagon:n.includes('key')?KeyRound:Layers3) as typeof Flame;return <span className="producticon"><Icon size={16} strokeWidth={1.75}/></span>}
export const isUnpaid=(o:Row)=>o.kind==='Purchase'&&o.status==='Completed'&&o.payment_status==='Unpaid'
export const needsVerification=(o:Row)=>o.status==='Pending Verification'||isUnpaid(o)
export const isPendingSale=(o:Row)=>o.kind==='Customer'&&o.status==='Waiting for Payment'
export function statusLabel(o:Row):string{
 if(isPendingSale(o)&&o.released_at)return 'DELIVERED - UNPAID'
 if(o.kind==='Purchase'){
  if(isUnpaid(o))return 'DELIVERED - UNPAID'
  if(o.status==='Pending'||o.status==='Awaiting Payment')return 'Pending Payment'
  if(o.status==='Pending Verification')return 'Waiting for Admin Payment Verification'
  if(o.status==='Completed')return 'PAID - COMPLETED'
 }
 return o.status
}
export function Status({value}:{value:string}){
 // Green is reserved for completed orders. Settled states that are not orders stay neutral.
 const good=['Completed','PAID - COMPLETED'].includes(value)
 const neutral=['Confirmed','Pre-approved','Active','Available','In Stock','Replaced'].includes(value)||value.endsWith('available')
 const bad=['Declined','Cancelled','Failed','Suspended','Expired','Refunded','Out of stock','Defective','DEFECTIVE','For Refund','FOR REFUND'].includes(value)
 const tone=good?'good':bad?'bad':neutral?'neutral':'waiting'
 const Icon=good||neutral?CheckCircle2:bad?AlertCircle:value==='DELIVERED - UNPAID'?AlertTriangle:Clock
 return <span className={'badge '+tone}><Icon size={11} strokeWidth={2}/>{value}</span>
}
export function Field({label,children,wide=false}:{label:string,children:ReactNode,wide?:boolean}){return <label className={'field '+(wide?'wide':'')}><span>{label}</span>{children}</label>}
export function Empty({children}:{children:ReactNode}){return <div className="empty"><Package size={22}/><span>{children}</span></div>}
export function SearchBox({value,set,placeholder}:{value:string,set:(s:string)=>void,placeholder:string}){return <div className="search"><Search size={16}/><input aria-label={placeholder} value={value} placeholder={placeholder} onChange={e=>set(e.target.value)}/></div>}
export function download(name:string,body:string,type='text/plain'){const url=URL.createObjectURL(new Blob([body],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),500)}
export function csv(name:string,records:Row[]){if(!records.length)return;const enc=(v:any)=>{let s=String(v??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};const keys=Object.keys(records[0]);download(name,'\ufeff'+[keys.map(enc).join(','),...records.map(r=>keys.map(k=>enc(r[k])).join(','))].join('\r\n'),'text/csv;charset=utf-8')}
export const receipt=(o:Row)=>['MK Gaming Supply · '+(o.payment_status==='Paid'?'Payment receipt':'Order summary'),o.id,timestamp(o.created_at),'Buyer: '+o.buyer,o.qty+' × '+o.product_name+' @ '+php(o.price,true),'Discount: '+php(o.discount,true),'Total: '+php(o.total,true),'Method: '+o.method,'Reference: '+(o.reference||'—'),'Payment: '+o.payment_status,'Order: '+o.status,o.instructions||''].filter(Boolean).join('\n')
export async function upload(file:File,kind:string){const f=new FormData();f.set('file',file);f.set('kind',kind);const r=await fetch('/api/upload',{method:'POST',body:f});const d=await r.json();if(!r.ok)throw Error(d.error);return d.path as string}
export function SectionTitle({title,subtitle,children}:{title:string,subtitle:string,children?:ReactNode}){return <div className="pagehead"><div><h1>{title}</h1><p>{subtitle}</p></div><div className="actions">{children}</div></div>}
