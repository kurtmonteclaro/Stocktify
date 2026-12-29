import * as React from 'react'
import {cva,type VariantProps} from 'class-variance-authority'
import {cn} from '@/lib/utils'

const styles=cva('btn',{variants:{variant:{default:'primary',outline:'outline',ghost:'ghost',danger:'danger'},size:{default:'',sm:'small',icon:'iconbtn'}},defaultVariants:{variant:'outline',size:'default'}})
export function Button({className,variant,size,type='button',...props}:React.ButtonHTMLAttributes<HTMLButtonElement>&VariantProps<typeof styles>){return <button type={type} className={cn(styles({variant,size}),className)} {...props}/>} 
