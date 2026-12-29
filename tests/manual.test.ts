import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {embedded,one} from '../lib/db'
import {active,deliver,reserve,release,saveProduct} from '../lib/commerce'
test('manual review holds units, enforces recipient and reference ownership, and delivers once',async()=>{
 const db=await embedded(),admin=randomUUID(),buyer=randomUUID()
 await db.query("insert into profiles(id,name,email,role) values($1,'Admin','admin@example.test','ADMIN'),($2,'Reseller','reseller@example.test','RESELLER')",[admin,buyer])
 const p=await db.tx(q=>saveProduct(q,{name:'Voucher',game:'Game',category:'Voucher',subtype:'Standard',description:'',qty:3,raw:'code1\ncode2\ncode3',cost:1200,price:1800,threshold:1}))
 const buy=()=>db.tx(q=>reserve(q,buyer,{product:p.id,qty:1,method:'Manual Bank',request:randomUUID()}))
 await assert.rejects(buy());await assert.rejects(db.tx(q=>active(q,buyer,'ADMIN')))
 await db.query("insert into payment_settings(owner_id,enabled,bank_qr) values($1,true,'official.png')",[admin])
 await db.query('insert into reseller_pricing values($1,$2,1500)',[p.id,buyer])
 const {order:o}=await buy();assert.equal(Number(o.total),1500);assert.equal(o.recipient.owner_id,admin)
 await db.query("update purchase_orders set status='Pending Verification' where id=$1",[o.id])
 await db.query("update payments set reference='BANK-1234' where order_id=$1",[o.id])
 const second=(await buy()).order
 await assert.rejects(db.query("update payments set reference=' bank-1234 ' where order_id=$1",[second.id]))
 assert.equal((await db.query('select * from reseller_inventory')).rows.length,0)
 await db.tx(async q=>release(q,await one(q,'select * from purchase_orders where id=$1 for update',[second.id]),'Failed'))
 for(let i=0;i<2;i++)await db.tx(async q=>deliver(q,await one(q,'select * from purchase_orders where id=$1 for update',[o.id]),null))
 assert.equal((await db.query('select * from reseller_inventory')).rows.length,1)
 assert.equal((await one(db,'select revenue-cost profit from transactions')).profit,300)
 await db.query('update profiles set suspended=true where id=$1',[buyer]);await assert.rejects(buy())
})
test('duplicate digital codes roll back the entire stock batch',async()=>{
 const db=await embedded(),batch={name:'Key',game:'Game',category:'Code',subtype:'Standard',description:'',qty:2,raw:'key-A\nkey-B',cost:100,price:200,threshold:1}
 await db.tx(q=>saveProduct(q,batch));await assert.rejects(db.tx(q=>saveProduct(q,{...batch,raw:'key-C\nkey-A'})))
 assert.equal((await db.query('select * from inventory_items')).rows.length,2);assert.equal((await db.query('select * from products')).rows.length,1)
})
