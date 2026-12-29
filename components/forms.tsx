'use client'
import {useState} from 'react'
import {Button} from './ui/button'
import {LoaderCircle} from 'lucide-react'
export function Form({run,children,label='Save changes',className='formgrid'}:{run:(f:FormData)=>Promise<void>,children:React.ReactNode,label?:string,className?:string}){
 const [busy,B]=useState(false),[error,E]=useState('')
 return <form className={className} onSubmit={async e=>{e.preventDefault();if(busy)return;const f=new FormData(e.currentTarget);B(true);E('');try{await run(f)}catch(err){E((err as Error).message)}finally{B(false)}}}>{children}{error&&<p className="formerror wide" role="alert">{error}</p>}<div className="formend wide"><Button variant="default" type="submit" disabled={busy}>{busy&&<LoaderCircle className="spin" size={16}/>} {label}</Button></div></form>
}
export function Run({run,children,primary=false,disabled=false}:{run:()=>Promise<unknown>,children:React.ReactNode,primary?:boolean,disabled?:boolean}){const [busy,B]=useState(false),[err,E]=useState('');return <><Button variant={primary?'default':'outline'} disabled={busy||disabled} onClick={async()=>{B(true);E('');try{await run()}catch(e){E((e as Error).message)}finally{B(false)}}}>{busy&&<LoaderCircle className="spin" size={14}/>} {children}</Button>{err&&<small role="alert" className="formerror">{err}</small>}</>}
export const val=(f:FormData,k:string)=>String(f.get(k)||'').trim()
export const cents=(f:FormData,k:string)=>Math.round(Number(val(f,k))*100)

