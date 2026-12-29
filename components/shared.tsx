'use client'
import {Activity,Flame,Hexagon,Diamond,Gamepad2,Layers3,KeyRound,Package,Search} from 'lucide-react'
import type {ReactNode} from 'react'
export type Row=Record<string,any>
export type Data={user:Row,sample:boolean,products:Row[],orders:Row[],resellers:Row[],stock:Row[],notifications:Row[],settings:Row,merchant:Row,sheet:Row|null,pricing:Row[],merchantName:string}
export type Ctx={d:Data,go:(v:string)=>void,refresh:()=>Promise<void>,act:(op:string,input?:unknown,msg?:string)=>Promise<any>,toast:(m:string)=>void,openOrder:(id:string)=>void}
export const php=(c:number,dec=false)=>new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP',minimumFractionDigits:dec?2:0,maximumFractionDigits:dec?2:2}).format(Number(c||0)/100)
export const date=(d:any,year=false)=>new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',month:'short',day:'numeric',...(year?{year:'numeric'}:{})}).format(new Date(d))
export const timestamp=(v:any)=>new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'}).format(new Date(v))+' PHT'
export const day=(d:any)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d))
export function Brand(){return <span className="brand"><span className="brandmark"><Activity size={23} strokeWidth={2.8}/></span>Stock<span className="brandpulse">Pulse</span></span>}
export function ProductIcon({name=''}:{name?:string}){const n=name.toLowerCase();const [I,color]=n.includes('orb')?[Flame,'orange']:n.includes('kinah')?[Diamond,'purple']:n.includes('steam')?[Gamepad2,'blue']:n.includes('valorant')?[Hexagon,'red']:n.includes('key')?[KeyRound,'green']:[Layers3,'indigo'];const Icon=I as typeof Flame;return <span className={'producticon '+color}><Icon size={18}/></span>}
export function Status({value}:{value:string}){return <span className={'badge '+(['Completed','Paid','Active','Available'].includes(value)?'good':['Cancelled','Failed','Suspended','Expired','Refunded'].includes(value)?'bad':'waiting')}><i/>{value}</span>}
export function Field({label,children,wide=false}:{label:string,children:ReactNode,wide?:boolean}){return <label className={'field '+(wide?'wide':'')}><span>{label}</span>{children}</label>}
export function Empty({children}:{children:ReactNode}){return <div className="empty"><Package size={22}/><span>{children}</span></div>}
export function SearchBox({value,set,placeholder}:{value:string,set:(s:string)=>void,placeholder:string}){return <div className="search"><Search size={16}/><input aria-label={placeholder} value={value} placeholder={placeholder} onChange={e=>set(e.target.value)}/></div>}
export function download(name:string,body:string,type='text/plain'){const url=URL.createObjectURL(new Blob([body],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),500)}
export function csv(name:string,records:Row[]){if(!records.length)return;const enc=(v:any)=>{let s=String(v??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};const keys=Object.keys(records[0]);download(name,'\ufeff'+[keys.map(enc).join(','),...records.map(r=>keys.map(k=>enc(r[k])).join(','))].join('\r\n'),'text/csv;charset=utf-8')}
export const receipt=(o:Row)=>['StockPulse · '+(o.payment_status==='Paid'?'Payment receipt':'Order summary'),o.id,timestamp(o.created_at),'Buyer: '+o.buyer,o.qty+' × '+o.product_name+' @ '+php(o.price,true),'Discount: '+php(o.discount,true),'Total: '+php(o.total,true),'Method: '+o.method,'Reference: '+(o.reference||'—'),'Payment: '+o.payment_status,'Order: '+o.status,o.instructions||''].filter(Boolean).join('\n')
export async function upload(file:File,kind:string){const f=new FormData();f.set('file',file);f.set('kind',kind);const r=await fetch('/api/upload',{method:'POST',body:f});const d=await r.json();if(!r.ok)throw Error(d.error);return d.path as string}
export function SectionTitle({title,subtitle,children}:{title:string,subtitle:string,children?:ReactNode}){return <div className="pagehead"><div><h1>{title}</h1><p>{subtitle}</p></div><div className="actions">{children}</div></div>}
