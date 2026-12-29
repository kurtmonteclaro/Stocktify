'use client'
import {useState} from 'react'
import {ShoppingBag,Store} from 'lucide-react'
import {z} from 'zod'
import {BrandLogo,Field} from './shared'
import {Button} from './ui/button'
import {Form,Run,val} from './forms'
import {ThemeToggle} from './theme'
import {browser} from '@/lib/browser'

export function Account({initial,error}:{initial:string,error:string}){
 const [mode,M]=useState(initial),[email,E]=useState(''),[message,N]=useState(error),[signupRole,setSignupRole]=useState<'RESELLER'|'CUSTOMER'>('RESELLER')
 const title:Record<string,string>={login:'Welcome back',register:'Create an account',otp:'Verify your email',forgot:'Reset your password',reset:'Set a new password'}
 const googleHref=mode==='register'?`/api/auth/google?role=${signupRole}`:'/api/auth/google'
 return <main className="authpage"><section className="panel authcard"><div className="receiptbrand" style={{marginBottom:22}}><BrandLogo href="/" size="md"/><ThemeToggle/></div><h1>{title[mode]}</h1><p>{mode==='login'?'Sign in with your credentials or continue with Google.':mode==='register'?'Choose Customer or Reseller to create your StockPulse account.':mode==='otp'?'Enter the six-digit code sent to '+email+'.':mode==='forgot'?'We’ll email a secure password reset link.':'Manage your StockPulse account.'}</p>{message&&<div className="notice" role="status">{message}</div>}
 {mode==='register'&&<div className="role-toggle" role="tablist" aria-label="Account role">
  <button type="button" role="tab" aria-selected={signupRole==='RESELLER'} className={signupRole==='RESELLER'?'active':''} onClick={()=>setSignupRole('RESELLER')}><Store size={14}/>Reseller</button>
  <button type="button" role="tab" aria-selected={signupRole==='CUSTOMER'} className={signupRole==='CUSTOMER'?'active':''} onClick={()=>setSignupRole('CUSTOMER')}><ShoppingBag size={14}/>Customer</button>
 </div>}
 <Form key={mode+'-'+signupRole} className="authform" label={({login:'Sign in',register:signupRole==='RESELLER'?'Create reseller account':'Create customer account',otp:'Verify code',forgot:'Send reset link',reset:'Update password'})[mode]||'Continue'} run={async f=>{
  if(mode==='login'){
   const res=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:val(f,'email'),password:String(f.get('password')||'')})})
   const data=await res.json()
   if(!res.ok)throw Error(data.error||'Invalid email or password.')
   location.assign(data.redirectTo||'/')
   return
  }
  if(mode==='register'){
   const res=await fetch('/api/auth/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    name:val(f,'name'),
    email:val(f,'email'),
    password:String(f.get('password')||''),
    role:signupRole,
    storeName:signupRole==='RESELLER'?val(f,'storeName'):'',
    paymentQrUrl:signupRole==='RESELLER'?val(f,'paymentQrUrl'):'',
   })})
   const data=await res.json()
   if(!res.ok)throw Error(data.error||'Unable to create account.')
   if(data.needsVerification){E(val(f,'email'));M('otp');return}
   location.assign(data.redirectTo||'/')
   return
  }
  const a=browser().auth,mail=mode==='reset'||mode==='otp'?email:z.email().parse(val(f,'email')),pass=String(f.get('password')||'');let result
  if(mode==='otp')result=await a.verifyOtp({email:mail,token:z.string().regex(/^\d{6}$/).parse(val(f,'code')),type:'email'})
  else if(mode==='forgot'){result=await a.resetPasswordForEmail(mail,{redirectTo:location.origin+'/auth/callback?reset=1'});if(!result.error){N('Check your inbox for the reset link.');return}}
  else result=await a.updateUser({password:z.string().min(10).parse(pass)})
  if(result?.error)throw Error(result.error.message);location.assign('/')
 }}>
 {mode==='register'&&<Field label={signupRole==='RESELLER'?'Full name':'Your name'}><input name="name" required maxLength={100} autoComplete="name" placeholder={signupRole==='RESELLER'?'e.g. Mika Santos':'e.g. Jamie Cruz'}/></Field>}
 {mode==='register'&&signupRole==='RESELLER'&&<>
  <Field label="Store name (optional)"><input name="storeName" maxLength={120} autoComplete="organization" placeholder="e.g. Mika Digital Goods"/></Field>
  <Field label="Payment QR URL (optional)"><input type="url" name="paymentQrUrl" maxLength={500} placeholder="https://... (or upload a QR image later in Settings)"/></Field>
 </>}
 {['login','register','forgot'].includes(mode)&&<Field label="Email"><input type="email" name="email" defaultValue={email} required autoComplete="email"/></Field>}{['login','register','reset'].includes(mode)&&<Field label="Password"><input type="password" name="password" autoComplete={mode==='login'?'current-password':'new-password'} minLength={mode==='login'?1:10} required/></Field>}{mode==='otp'&&<Field label="Verification code"><input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code"/></Field>}</Form>
 {['login','register'].includes(mode)&&<a className="btn outline" style={{width:'100%',marginTop:10}} href={googleHref}>Continue with Google</a>}
 {mode==='otp'&&<Run run={async()=>{const {error}=await browser().auth.resend({type:'signup',email});if(error)throw error;N('A new code was sent.')}}>Resend code</Run>}
 <div className="actionbar">{mode==='login'?<><a className="btn ghost" href="/signup">Create an account</a>{Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL)&&<Button variant="ghost" onClick={()=>{N('');M('forgot')}}>Forgot password?</Button>}</>:<a className="btn ghost" href="/login">Back to sign in</a>}</div></section></main>
}

export function RoleOnboarding({email,name}:{email:string,name:string}){
 const [role,setRole]=useState<'CUSTOMER'|'RESELLER'>('CUSTOMER')
 return <main className="authpage"><section className="panel authcard">
  <div className="receiptbrand" style={{marginBottom:22}}><BrandLogo href="/" size="md"/><ThemeToggle/></div>
  <h1>Choose your account type</h1>
  <p>Signed in as <b>{name}</b> ({email}). Select how you will use StockPulse.</p>
  <div className="role-toggle" role="tablist" aria-label="Account role">
   <button type="button" role="tab" aria-selected={role==='CUSTOMER'} className={role==='CUSTOMER'?'active':''} onClick={()=>setRole('CUSTOMER')}><ShoppingBag size={14}/>Customer</button>
   <button type="button" role="tab" aria-selected={role==='RESELLER'} className={role==='RESELLER'?'active':''} onClick={()=>setRole('RESELLER')}><Store size={14}/>Reseller</button>
  </div>
  <Form key={role} className="authform" label={role==='RESELLER'?'Continue as Reseller':'Continue as Customer'} run={async f=>{
   const res=await fetch('/api/auth/role',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    role,
    storeName:role==='RESELLER'?val(f,'storeName'):'',
    paymentQrUrl:role==='RESELLER'?val(f,'paymentQrUrl'):'',
   })})
   const data=await res.json()
   if(!res.ok)throw Error(data.error||'Unable to save role.')
   location.assign(data.redirectTo||'/')
  }}>
   {role==='RESELLER'&&<>
    <Field label="Store name (optional)"><input name="storeName" maxLength={120} placeholder="e.g. Mika Digital Goods"/></Field>
    <Field label="Payment QR URL (optional)"><input type="url" name="paymentQrUrl" maxLength={500} placeholder="https://..."/></Field>
   </>}
  </Form>
 </section></main>
}

export function Mfa(){const [factor,F]=useState(''),[qr,Q]=useState(''),[msg,M]=useState('')
 return <div className="mfa"><Run run={async()=>{const a=browser().auth.mfa;const {data,error}=await a.listFactors();if(error)throw error
 if(data.totp.length){F(data.totp[0].id);M('Enter the current authenticator code.')}else{const {data:r,error}=await a.enroll({factorType:'totp',friendlyName:'StockPulse '+Date.now()});if(error)throw error;F(r.id);Q(r.totp.qr_code);M('Scan this QR in your authenticator app.')}}}>Verify with authenticator</Run>{msg&&<p>{msg}</p>}{qr&&<img className="paymentqr" src={qr} alt="Authenticator enrollment QR"/>}{factor&&<Form label="Verify code" run={async f=>{const {error}=await browser().auth.mfa.challengeAndVerify({factorId:factor,code:z.string().regex(/^\d{6}$/).parse(val(f,'code'))});if(error)throw error;Q('');F('');M('Identity verified. You can save your payment settings.')}}><Field label="Six-digit authenticator code"><input name="code" inputMode="numeric" pattern="[0-9]{6}" required/></Field></Form>}</div>
}
