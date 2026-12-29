'use client'
import {useState} from 'react'
import {z} from 'zod'
import {Brand,Field} from './shared'
import {Button} from './ui/button'
import {Form,Run,val} from './forms'
import {browser} from '@/lib/browser'
export function Account({initial,error}:{initial:string,error:string}){const [mode,M]=useState(initial),[email,E]=useState(''),[message,N]=useState(error)
 const title:Record<string,string>={login:'Welcome back',register:'Create a reseller account',otp:'Verify your email',forgot:'Reset your password',reset:'Set a new password'}
 const google=async()=>{const {error}=await browser().auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+'/auth/callback'}});if(error)throw error}
 return <main className="authpage"><section className="panel authcard"><Brand/><h1>{title[mode]}</h1><p>{mode==='login'?'Sign in to your StockPulse workspace.':mode==='otp'?'Enter the six-digit code sent to '+email+'.':mode==='forgot'?'We’ll email a secure password reset link.':'Manage your StockPulse account.'}</p>{message&&<div className="notice" role="status">{message}</div>}
 <Form key={mode} className="authform" label={({login:'Sign in',register:'Create account',otp:'Verify code',forgot:'Send reset link',reset:'Update password'})[mode]||'Continue'} run={async f=>{
 const a=browser().auth,mail=mode==='reset'||mode==='otp'?email:z.email().parse(val(f,'email')),pass=String(f.get('password')||'');let result
 if(mode==='login')result=await a.signInWithPassword({email:mail,password:pass})
 else if(mode==='register'){z.string().min(10).parse(pass);result=await a.signUp({email:mail,password:pass,options:{data:{name:z.string().min(1).max(100).parse(val(f,'name'))},emailRedirectTo:location.origin+'/auth/callback'}});if(!result.error&&!result.data.session){E(mail);M('otp');return}}
 else if(mode==='otp')result=await a.verifyOtp({email:mail,token:z.string().regex(/^\d{6}$/).parse(val(f,'code')),type:'email'})
 else if(mode==='forgot'){result=await a.resetPasswordForEmail(mail,{redirectTo:location.origin+'/auth/callback?reset=1'});if(!result.error){N('Check your inbox for the reset link.');return}}
 else result=await a.updateUser({password:z.string().min(10).parse(pass)})
 if(result?.error)throw Error(result.error.message);location.assign('/')
 }}>
 {mode==='register'&&<Field label="Reseller name"><input name="name" required maxLength={100} autoComplete="organization"/></Field>}
 {['login','register','forgot'].includes(mode)&&<Field label="Email"><input type="email" name="email" defaultValue={email} required autoComplete="email"/></Field>}{['login','register','reset'].includes(mode)&&<Field label="Password"><input type="password" name="password" autoComplete={mode==='login'?'current-password':'new-password'} minLength={mode==='login'?1:10} required/></Field>}{mode==='otp'&&<Field label="Verification code"><input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code"/></Field>}</Form>
 {['login','register'].includes(mode)&&<Run run={google}>Continue with Google</Run>}{mode==='otp'&&<Run run={async()=>{const {error}=await browser().auth.resend({type:'signup',email});if(error)throw error;N('A new code was sent.')}}>Resend code</Run>}<div className="actionbar">{mode==='login'?<><Button variant="ghost" onClick={()=>{N('');M('register')}}>Register as reseller</Button><Button variant="ghost" onClick={()=>{N('');M('forgot')}}>Forgot password?</Button></>:<Button variant="ghost" onClick={()=>{N('');M('login')}}>Back to sign in</Button>}</div></section></main>
}
export function Mfa(){const [factor,F]=useState(''),[qr,Q]=useState(''),[msg,M]=useState('')
 return <div className="mfa"><Run run={async()=>{const a=browser().auth.mfa;const {data,error}=await a.listFactors();if(error)throw error
 if(data.totp.length){F(data.totp[0].id);M('Enter the current authenticator code.')}else{const {data:r,error}=await a.enroll({factorType:'totp',friendlyName:'StockPulse '+Date.now()});if(error)throw error;F(r.id);Q(r.totp.qr_code);M('Scan this QR in your authenticator app.')}}}>Verify with authenticator</Run>{msg&&<p>{msg}</p>}{qr&&<img className="paymentqr" src={qr} alt="Authenticator enrollment QR"/>}{factor&&<Form label="Verify code" run={async f=>{const {error}=await browser().auth.mfa.challengeAndVerify({factorId:factor,code:z.string().regex(/^\d{6}$/).parse(val(f,'code'))});if(error)throw error;Q('');F('');M('Identity verified. You can save your payment settings.')}}><Field label="Six-digit authenticator code"><input name="code" inputMode="numeric" pattern="[0-9]{6}" required/></Field></Form>}</div>
}
