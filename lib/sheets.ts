import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {database,rows,one,check} from './db'
import {z} from 'zod'
export function googleConfig(){
 const {GOOGLE_CLIENT_ID:id,GOOGLE_CLIENT_SECRET:secret,APP_ORIGIN:origin,GOOGLE_TOKEN_KEY:key}=process.env
 check(id&&secret&&origin&&key&&Buffer.from(key,'base64').length===32,'Configure Google Sheets OAuth and the token encryption key.',503)
 return {id,secret,redirect:origin+'/api/sheets/callback',key:Buffer.from(key,'base64')}
}
function seal(value:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',googleConfig().key,iv);const enc=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),enc]).toString('base64')}
function open(value:string){const b=Buffer.from(value,'base64');const c=createDecipheriv('aes-256-gcm',googleConfig().key,b.subarray(0,12));c.setAuthTag(b.subarray(12,28));return Buffer.concat([c.update(b.subarray(28)),c.final()]).toString('utf8')}
async function token(params:Record<string,string>){
 const c=googleConfig();const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...params,client_id:c.id,client_secret:c.secret}),signal:AbortSignal.timeout(10000)})
 check(res.ok,'Reconnect your Google account to authorize Sheets.',502);return res.json()
}
async function sheets(path:string,method:string,access:string,data:any){
 const res=await fetch('https://sheets.googleapis.com/v4/spreadsheets'+path,{method,headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},...(method==='GET'?{}:{body:JSON.stringify(data)}),signal:AbortSignal.timeout(12000)})
 check(res.ok,'Google Sheets could not update the spreadsheet.',502);return res.json()
}
const tabs=['Inventory','Purchases','Customer orders','Finances']
export async function connectSheet(u:any,code:string){
 const t=await token({code,grant_type:'authorization_code',redirect_uri:googleConfig().redirect});check(t.refresh_token,'Authorize offline access and reconnect.')
 const info=await fetch('https://www.googleapis.com/oauth2/v2/userinfo',{headers:{Authorization:'Bearer '+t.access_token}});check(info.ok,'Google account unavailable.',502)
 const email=z.email().parse((await info.json()).email)
 const db=await database();const old=await one(db,'select * from google_sheet_connections where owner_id=$1',[u.id])
 const sheet=old?.email===email?old.sheet_id:(await sheets('','POST',t.access_token,{properties:{title:'MK Gaming Supply · '+u.name},sheets:tabs.map(title=>({properties:{title}}))})).spreadsheetId
 await db.query('insert into google_sheet_connections(owner_id,email,sheet_id,refresh_token) values($1,$2,$3,$4) on conflict(owner_id) do update set email=excluded.email,sheet_id=excluded.sheet_id,refresh_token=excluded.refresh_token,synced_at=null',[u.id,email,sheet,seal(t.refresh_token)])
 await syncSheet(u.id)
}
export async function syncSheet(id:string){
 const db=await database()
 return db.tx(async q=>{
 const conn=await one(q,'select * from google_sheet_connections where owner_id=$1 for update',[id]);check(conn,'Connect your Google Sheet first.')
 const access=(await token({grant_type:'refresh_token',refresh_token:open(conn.refresh_token)})).access_token
 const stock=await rows(q,'select p.name,r.state,count(*)::int units,sum(r.price)::float8/100 expenditure from reseller_inventory r join inventory_items i on i.id=r.item_id join products p on p.id=i.product_id where owner_id=$1 group by p.name,r.state order by p.name',[id])
 const purchases=await rows(q,`select o.id,i.product_name,i.qty,o.total::float8/100 total,case when p.status='Unpaid' then 'Delivered - Unpaid' else o.status end status,coalesce(t.revenue,0)::float8/100 net_spend from purchase_orders o join purchase_order_items i on i.order_id=o.id join payments p on p.order_id=o.id left join transactions t on t.purchase_id=o.id where o.owner_id=$1 order by o.created_at`,[id])
 const sales=await rows(q,'select o.id,o.buyer,i.product_name,i.qty,o.total::float8/100 total,i.cost::float8/100 cost,o.status from customer_orders o join customer_order_items i on i.order_id=o.id where owner_id=$1 order by o.created_at',[id])
 const revenue=sales.filter(r=>r.status==='Completed').reduce((n,r)=>n+r.total,0),cost=sales.filter(r=>r.status==='Completed').reduce((n,r)=>n+r.cost,0),spent=purchases.reduce((n,r)=>n+r.net_spend,0)
 const values=[[['Product','Stock status','Quantity','Purchase cost (PHP)'],...stock.map(Object.values)],[['Order','Product','Quantity','Total (PHP)','Status','Net paid (PHP)'],...purchases.map(Object.values)],[['Order','Buyer','Product','Quantity','Revenue (PHP)','Cost (PHP)','Status'],...sales.map(Object.values)],[['Revenue (PHP)','Purchases (PHP)','Cost of sales (PHP)','Actual profit (PHP)'],[revenue,spent,cost,revenue-cost]]]
 const path='/'+conn.sheet_id
 const meta=await sheets(path+'?fields=sheets(properties(sheetId,title,gridProperties))','GET',access,undefined)
 const requests:Record<string,unknown>[]=[]
 for(const [i,title] of tabs.entries()){
 const tab=meta.sheets.find((s:any)=>s.properties.title===title)?.properties;check(tab,'Restore the spreadsheet tab named '+title+' before syncing.')
 if(tab.gridProperties.rowCount<values[i].length)requests.push({appendDimension:{sheetId:tab.sheetId,dimension:'ROWS',length:values[i].length-tab.gridProperties.rowCount}})
 requests.push({updateCells:{range:{sheetId:tab.sheetId},fields:'userEnteredValue',rows:values[i].map(row=>({values:row.map(v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:String(v??'')}}))}))}})
 }
 await sheets(path+':batchUpdate','POST',access,{requests})
 await q.query('update google_sheet_connections set synced_at=now(),next_sync_at=now()+interval \'10 minutes\' where owner_id=$1',[id])
 })
}
