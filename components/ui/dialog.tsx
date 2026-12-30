'use client'
import * as D from '@radix-ui/react-dialog'
import {X} from 'lucide-react'
export function Dialog({title,children,close,wide=false}:{title:string,children:React.ReactNode,close:()=>void,wide?:boolean}){return <D.Root open onOpenChange={o=>{if(!o)close()}}><D.Portal><D.Overlay className="overlay"/><D.Content className={wide?'modal modal-wide':'modal'} aria-describedby={undefined}><div className="modalhead"><D.Title>{title}</D.Title><D.Close aria-label="Close dialog" className="iconbtn ghost"><X size={18}/></D.Close></div>{children}</D.Content></D.Portal></D.Root>}
