'use client'
import {useMemo,useState} from 'react'
import {Archive,ArrowDownToLine,ArrowRight,ArrowUpFromLine,Boxes,Copy,Eye,EyeOff,FileSpreadsheet,Image as ImageIcon,Layers3,Lock,Package,PackagePlus,Pencil,Plus,RotateCcw,TriangleAlert,Unlock,Wallet,ShoppingBag,TrendingUp,CircleDollarSign,UsersRound} from 'lucide-react'
import {type Ctx,type Row,Empty,Field,ProductIcon,SearchBox,SectionTitle,csv,download,orderNetTotal,orderProfit,php,Status} from './shared'
import {Dialog} from './ui/dialog'
import {Button} from './ui/button'
import {Form,Run,val,cents} from './forms'
import {Metric} from './dashboard'
import {ItemPrices} from './manage'
import {CollapsibleGameGroups} from './collapsible-games'
import {CollapsiblePanel,FilterBar} from './panels'
import {MyBuyers} from './buyers'
import {ItemGalleryDialog} from './gallery'
import {detectStockCodeMode,parseRestockInput,parseStockCodes} from '@/lib/restock'
import {formatCodes,parseAccount} from '@/lib/account-format'

const PRESET_GAMES=['POE 2','AION 2']
const PRESET_CATEGORIES=['Twitch Drop','Currency','Game Key','Digital Voucher']
const PRESET_SUBTYPES=['Twitch Drop','Key','Divines','Full Pack','Standard']

export function Restock(ctx:Ctx&{selected?:string}){
 const {d,go,act}=ctx
 const [sel,set]=useState(ctx.selected||''),[search,S]=useState(''),[resetKey,R]=useState(0),[addOpen,setAddOpen]=useState(()=>Boolean(ctx.selected))
 const activeProducts=d.products.filter(r=>!r.archived)
 const p=activeProducts.find(r=>r.id===sel)
 const totalAvailable=activeProducts.reduce((n,r)=>n+Number(r.available||0),0)
 const totalReserved=activeProducts.reduce((n,r)=>n+Number(r.reserved||0),0)
 const totalCapital=activeProducts.reduce((n,r)=>n+Number(r.capital||0),0)
 const lowStock=activeProducts.filter(r=>r.available<=r.threshold)
 const overviewList=activeProducts.filter(r=>[r.name,r.game,r.category,r.subtype].join(' ').toLowerCase().includes(search.toLowerCase())).sort((a,b)=>(a.available<=a.threshold?0:1)-(b.available<=b.threshold?0:1)||a.available-b.available)
 const openAddModal=(productId='')=>{set(productId);R(k=>k+1);setAddOpen(true)}
 return <>
  <SectionTitle title="Add stock" subtitle="Monitor live inventory levels and launch the focused Add Stock pop-up to paste alphanumeric keys or Twitch Drop accounts.">
   <Button variant="default" onClick={()=>openAddModal('')}><PackagePlus size={15}/>Add stock</Button>
   <Button onClick={()=>go('Inventory')}><Boxes size={15}/>Manage inventory</Button>
   <Button onClick={()=>go('Orders')}>Review orders <ArrowRight size={14}/></Button>
  </SectionTitle>
  <div className="tabs"><button className="selected">Add stock &amp; overview</button><button onClick={()=>go('Inventory')}>Manage inventory</button><button onClick={()=>go('Defective')}>Defective items{(d.defectiveReports||[]).filter((r:Row)=>r.status==='Pending').length>0?` (${(d.defectiveReports||[]).filter((r:Row)=>r.status==='Pending').length})`:''}</button></div>
  <CollapsiblePanel id="stock-numbers" bare defaultCollapsed title="Stock numbers" icon={Layers3} summaryBadge={[totalAvailable.toLocaleString()+' available',lowStock.length>0&&{text:lowStock.length+' low',tone:'alert' as const}]}><div className="metrics">
   <Metric label="Available stock" value={totalAvailable.toLocaleString()} foot={'Across '+activeProducts.length+' active products'} icon={Boxes} color="var(--accent)" index={0} values={activeProducts.map(r=>r.available)}/>
   <Metric label="Reserved stock" value={totalReserved.toLocaleString()} foot="Held for pending orders" icon={Package} color="var(--warn)" index={1} values={activeProducts.map(r=>r.reserved||0)}/>
   <Metric label="Low-stock alerts" value={String(lowStock.length)} foot="At or below threshold" icon={TriangleAlert} color="var(--bad)" index={2} values={[]}/>
   <Metric label="Stock capital" value={php(totalCapital)} foot="Invested in unsold units" icon={Layers3} color="var(--good)" index={3} values={[]}/>
  </div></CollapsiblePanel>
  <CollapsiblePanel id="stock-overview" title="Stock overview" icon={Package} summaryBadge={[activeProducts.length+(activeProducts.length===1?' item':' items'),search&&{text:overviewList.length+' shown',tone:'alert' as const}]}>
   <div className="toolbar"><SearchBox value={search} set={S} placeholder="Filter stock overview…"/></div>
   <CollapsibleGameGroups
    id="restock"
    getBadge={g=>{const low=g.items.filter(r=>r.available<=r.threshold).length;return low>0&&{text:low+' low',tone:'alert'}}}
    items={overviewList}
    getGame={r=>r.game}
    getAvailable={r=>Number(r.available||0)}
    getSubtypeKey={r=>`${r.category}::${r.subtype}`}
    emptyText="No active products yet. Click Add stock above to add your first batch."
    renderBody={group=><div className="tablewrap">
     <table>
      <thead><tr><th>Category → Sub-type</th><th>Available</th><th>Cost</th><th>Sell price</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>
       {group.items.map(r=>{
        const isLow=r.available<=r.threshold,isSelected=r.id===sel
        return <tr key={r.id} className={isSelected?'selectedrow':''} onClick={()=>openAddModal(r.id)}>
         <td><button type="button" className="productcell" onClick={()=>openAddModal(r.id)}><ProductIcon name={r.name}/><span><b>{r.name}</b><small>{r.category} → {r.subtype}</small></span></button></td>
         <td className="amount">{r.available}</td>
         <td>{php(r.cost)}</td>
         <td>{php(r.price)}</td>
         <td><Status value={r.available===0?'Out of stock':isLow?'Low stock':'In Stock'}/></td>
         <td onClick={e=>e.stopPropagation()}><Button size="sm" variant="default" onClick={()=>openAddModal(r.id)}><Plus size={12}/>Restock</Button></td>
        </tr>
       })}
      </tbody>
     </table>
    </div>}
   />
  </CollapsiblePanel>
  {addOpen&&<Dialog wide title={p?`Restock · ${p.name}`:'Add stock to inventory'} close={()=>setAddOpen(false)}>
   <Field label="Existing product (optional — or configure Game → Category → Subtype below)">
    <select value={sel} onChange={e=>set(e.target.value)}>
     <option value="">Create new / match by Game → Category → Subtype</option>
     {activeProducts.map(r=><option key={r.id} value={r.id}>{r.name} · {r.game} → {r.category} → {r.subtype} ({r.available} avail)</option>)}
    </select>
   </Field>
   {p&&<div className="notice" style={{margin:'12px 0 14px'}}>
    <b>{p.name}</b> · <span className="tabular">{p.available}</span> available, <span className="tabular">{p.reserved}</span> reserved · Limits: <span className="tabular">{p.min_units||1}–{p.max_units||5000}</span> units
   </div>}
   <div style={{marginTop:12}}>
    <AddStockForm key={sel+'-'+resetKey} p={p} d={d} submit={async input=>{const res=await act('product',input,'Stock added to inventory');if(res?.id)set(res.id);R(k=>k+1);setAddOpen(false)}}/>
   </div>
  </Dialog>}
 </>
}

function AddStockForm({p,d,submit}:{p?:Row,d:Ctx['d'],submit:(v:Row)=>Promise<void>}){
 const [game,setGame]=useState(p?.game||'')
 const [category,setCategory]=useState(p?.category||'')
 const [subtype,setSubtype]=useState(p?.subtype||'')
 const [name,setName]=useState(p?.name||'')
 const [costLocked,setCostLocked]=useState(Boolean(p))
 const [costValue,setCostValue]=useState(p?String((Number(p.cost)/100).toFixed(2)):'')
 const [priceValue,setPriceValue]=useState(p?String((Number(p.price)/100).toFixed(2)):'')
 const [minUnits,setMinUnits]=useState(String(p?.min_units??1))
 const [maxUnits,setMaxUnits]=useState(String(p?.max_units??100))
 const [rawText,setRawText]=useState('')
 const [manualQty,setManualQty]=useState('1')

 const games=useMemo(()=>[...new Set([...PRESET_GAMES,...d.products.map(r=>r.game)])],[d.products])
 const categories=useMemo(()=>{
  const scoped=d.products.filter(r=>!game||r.game.toLowerCase()===game.toLowerCase()).map(r=>r.category)
  return [...new Set([...scoped,...PRESET_CATEGORIES,...d.products.map(r=>r.category)])]
 },[d.products,game])
 const subtypes=useMemo(()=>{
  const scoped=d.products.filter(r=>(!game||r.game.toLowerCase()===game.toLowerCase())&&(!category||r.category.toLowerCase()===category.toLowerCase())).map(r=>r.subtype)
  return [...new Set([...scoped,...PRESET_SUBTYPES,...d.products.map(r=>r.subtype)])]
 },[d.products,game,category])

 const codeMode=useMemo(()=>detectStockCodeMode(category,subtype),[category,subtype])
 const parsedCreds=useMemo(()=>parseStockCodes(rawText,codeMode),[rawText,codeMode])
 const hasPasted=rawText.trim().length>0

 return <Form label="Add to Inventory" run={async f=>{
  const minN=Number(minUnits),maxN=Number(maxUnits)
  if(!Number.isInteger(minN)||minN<1)throw Error('Minimum units must be at least 1.')
  if(!Number.isInteger(maxN)||maxN<minN)throw Error('Maximum units must be greater than or equal to minimum units.')
  if(hasPasted){
   const expectedLabel=codeMode==='key'?'XXXX-XXXX-XXXX-XXXX alphanumeric key':codeMode==='credential'?'USER : PASS credential':'alphanumeric key or USER : PASS'
   if(parsedCreds.invalid.length>0)throw Error(`Fix or remove ${parsedCreds.invalid.length} malformed line(s). Expected ${expectedLabel} format.`)
   if(parsedCreds.entries.length===0)throw Error(`Paste at least one valid ${expectedLabel} line.`)
   if(parsedCreds.duplicates>0)throw Error(`Remove ${parsedCreds.duplicates} duplicate code(s) before submitting.`)
  }
  const resolvedName=(name.trim()||[game.trim(),subtype.trim()||category.trim()].filter(Boolean).join(' – ')).slice(0,120)
  await submit({
   ...(p?{id:p.id}:{}),
   name:resolvedName,
   game:game.trim(),
   category:category.trim(),
   subtype:subtype.trim(),
   description:val(f,'description'),
   cost:Math.round(Number(costValue)*100),
   price:Math.round(Number(priceValue)*100),
   threshold:Number(val(f,'threshold')||10),
   minUnits:minN,
   maxUnits:maxN,
   qty:hasPasted?parsedCreds.qty:Number(manualQty),
   raw:hasPasted?rawText:'',
   formatCredentials:hasPasted,
  })
 }}>
  {/* 1. Select Game */}
  <Field label="1. Select Game" wide>
   <input required value={game} onChange={e=>setGame(e.target.value)} list="addstock-games" placeholder="Select or type game (e.g. POE 2, AION 2)"/>
   <datalist id="addstock-games">{games.map(g=><option key={g} value={g}/>)}</datalist>
  </Field>

  {/* 2. Category */}
  <Field label="2. Category">
   <input required value={category} onChange={e=>setCategory(e.target.value)} list="addstock-categories" placeholder="e.g. Twitch Drop, Currency, Key"/>
   <datalist id="addstock-categories">{categories.map(c=><option key={c} value={c}/>)}</datalist>
  </Field>

  {/* 3. Subtype */}
  <Field label="3. Subtype">
   <input required value={subtype} onChange={e=>setSubtype(e.target.value)} list="addstock-subtypes" placeholder="e.g. Twitch Drop, Key, Divines"/>
   <datalist id="addstock-subtypes">{subtypes.map(s=><option key={s} value={s}/>)}</datalist>
  </Field>

  <Field label="Product display name (optional — auto-fills from Game & Subtype)" wide>
   <input value={name} onChange={e=>setName(e.target.value)} placeholder={game&&subtype?`${game} – ${subtype}`:'e.g. POE 2 – Twitch Drop'}/>
  </Field>

  {/* 4. Price per Unit: Cost (Locked) + Sell Price */}
  <div className="field">
   <span className="fieldlabel-row">
    <span>4a. Cost (₱){costLocked?' · Locked':''}</span>
    {p&&<button type="button" className="locktoggle" onClick={()=>setCostLocked(v=>!v)}>
     {costLocked?<><Unlock size={11}/>Unlock</>:<><Lock size={11}/>Lock</>}
    </button>}
   </span>
   <input
    type="number"
    step=".01"
    min="0"
    required
    readOnly={costLocked}
    className={costLocked?'locked-input':''}
    value={costValue}
    onChange={e=>setCostValue(e.target.value)}
    placeholder="0.00"
   />
  </div>

  <Field label="4b. Sell Price (₱)">
   <input type="number" step=".01" min="1" required value={priceValue} onChange={e=>setPriceValue(e.target.value)} placeholder="0.00"/>
  </Field>

  {/* 5. Minimum / Maximum Units */}
  <Field label="5a. Minimum Units (per order)">
   <input type="number" min="1" max="5000" required value={minUnits} onChange={e=>setMinUnits(e.target.value)}/>
  </Field>

  <Field label="5b. Maximum Units (per order)">
   <input type="number" min={Math.max(1,Number(minUnits)||1)} max="5000" required value={maxUnits} onChange={e=>setMaxUnits(e.target.value)}/>
  </Field>

  {/* 6. Paste Codes (Alphanumeric Keys or Twitch Drop USER : PASS) */}
  <Field
   label={
    codeMode==='key'
     ?'6. Paste Codes (Alphanumeric Keys · XXXX-XXXX-XXXX-XXXX)'
     :codeMode==='credential'
      ?'6. Paste Codes (Twitch Drop · Keeps only username and password)'
      :'6. Paste Codes (Keys or USER : PASS)'
   }
   wide
  >
   <textarea
    rows={5}
    value={rawText}
    onChange={e=>setRawText(e.target.value)}
    placeholder={
     codeMode==='key'
      ?'Paste 16 or 20-char alphanumeric keys (one per line), e.g.:\nMTES-3LZB-Z66H-9XC6-7BBZ\nABCD-1234-EFGH-5678'
      :codeMode==='credential'
       ?'Paste raw Twitch Drop accounts (only the username and password are kept), e.g.:\n(CODE) player01 : SecretPass123\nUsername: player02 Password: SecretPass456\nplayer03\tSecretPass789'
       :'Paste alphanumeric keys (XXXX-XXXX-XXXX-XXXX) or credentials (USER : PASS), one per line'
    }
   />
   <div className="codeparse-bar">
    <span className="countpill">{hasPasted?`${parsedCreds.qty} ${parsedCreds.qty===1?'unit':'units'} detected`:`${manualQty} qty-based`}</span>
    {parsedCreds.duplicates>0&&<small className="formerror">{parsedCreds.duplicates} duplicate(s) detected</small>}
    {parsedCreds.invalid.length>0&&<small className="formerror">{parsedCreds.invalid.length} invalid line(s) skipped</small>}
    {hasPasted&&parsedCreds.invalid.length===0&&parsedCreds.duplicates===0&&parsedCreds.qty>0&&(
     <small className="positive">
      {parsedCreds.detectedMode==='key'
       ?'Formatted as alphanumeric keys · Ready to add'
       :parsedCreds.detectedMode==='credential'
        ?'Username and password found · Ready to add'
        :'Formatted & validated · Ready to add'}
     </small>
    )}
   </div>
   {hasPasted&&parsedCreds.entries.length>0&&<div className="codepreview" aria-label="Cleaned codes preview">
    <small>Cleaned preview ({parsedCreds.entries.length} {parsedCreds.entries.length===1?'entry':'entries'})</small>
    <ol>
     {parsedCreds.entries.slice(0,50).map((entry,idx)=><li key={idx}><code style={{whiteSpace:'pre-wrap'}}>{formatCodes(entry)}</code></li>)}
     {parsedCreds.entries.length>50&&<li><small>…and {parsedCreds.entries.length-50} more</small></li>}
    </ol>
   </div>}
  </Field>

  {!hasPasted&&<Field label="Quantity to add (when not pasting codes)">
   <input type="number" min="1" max="5000" required value={manualQty} onChange={e=>setManualQty(e.target.value)}/>
  </Field>}

  <Field label="Low-stock alert threshold">
   <input type="number" name="threshold" min="0" defaultValue={p?.threshold??10} required/>
  </Field>

  <Field label="Description (optional)" wide>
   <textarea name="description" defaultValue={p?.description} rows={2}/>
  </Field>
 </Form>
}

function ProductForm({p,d,label,submit}:{p?:Row,d:Ctx['d'],label:string,submit:(v:Row)=>Promise<void>}){
 const [rawText,setRawText]=useState('')
 const [qtyValue,setQtyValue]=useState(label==='Add stock'?'1':'0')
 const parsed=useMemo(()=>parseRestockInput(rawText),[rawText])
 function handleRawChange(next:string){
  setRawText(next)
  const detected=parseRestockInput(next)
  if(detected.qty>0)setQtyValue(String(detected.qty))
 }
 return <Form label={label} run={f=>{
  const finalQty=Number(qtyValue)
  const finalRaw=parsed.mode==='quantity'?'':parsed.mode==='codes'?parsed.codes.join('\n'):val(f,'raw')
  return submit({...(p?{id:p.id}:{}),name:val(f,'name'),game:val(f,'game'),category:val(f,'category'),subtype:val(f,'subtype'),description:val(f,'description'),cost:cents(f,'cost'),price:cents(f,'price'),minUnits:Number(val(f,'minUnits')||1),maxUnits:Number(val(f,'maxUnits')||5000),qty:finalQty,threshold:Number(val(f,'threshold')),raw:finalRaw})
 }}>
 <Field label="Product name" wide><input required name="name" placeholder="e.g. Divine Orb" defaultValue={p?.name}/></Field>
 {['game','category','subtype'].map(k=><Field key={k} label={k[0].toUpperCase()+k.slice(1)}><input name={k} list={'list'+k} required defaultValue={p?.[k]||(k==='subtype'?'Standard':'')} placeholder={'Choose or create '+k}/><datalist id={'list'+k}>{[...new Set(d.products.map(r=>r[k]))].map(t=><option key={t} value={t}/>)}</datalist></Field>)}
 <Field label="Low-stock threshold"><input type="number" name="threshold" min="0" defaultValue={p?.threshold??10} required/></Field>
 <Field label="Minimum units"><input type="number" name="minUnits" min="1" max="5000" defaultValue={p?.min_units??1} required/></Field>
 <Field label="Maximum units"><input type="number" name="maxUnits" min="1" max="5000" defaultValue={p?.max_units??5000} required/></Field>
 <Field label="Capital / cost price (₱)"><input type="number" name="cost" step=".01" min="0" defaultValue={p?p.cost/100:''} required/></Field><Field label="Reseller price (₱)"><input type="number" name="price" step=".01" min="1" defaultValue={p?p.price/100:''} required/></Field>
 <Field label="Quantity to add"><input type="number" min={label==='Add stock'?1:0} max="5000" name="qty" value={qtyValue} onChange={e=>setQtyValue(e.target.value)} required/></Field>
 <Field label="Pasted product input / stock codes" wide>
  <textarea name="raw" rows={4} value={rawText} onChange={e=>handleRawChange(e.target.value)} placeholder="Paste one stock code per line, comma-separated codes, or quantity text."/>
  {parsed.summary&&<small className={parsed.duplicates>0?'formerror':'positive'}>{parsed.summary}</small>}
 </Field>
 <Field label="Description" wide><textarea name="description" defaultValue={p?.description} rows={2}/></Field></Form>
}
export function Inventory(ctx:Ctx){
 const {d,go,act}=ctx,admin=d.user.role==='ADMIN'
 const [search,S]=useState(''),[filter,F]=useState('Active'),[game,G]=useState('All games'),[cat,C]=useState('All categories'),[sub,Sub]=useState('All subtypes')
 const [edit,E]=useState<Row|null>(null),[priceFor,setPriceFor]=useState<Row|null>(null),[instrProd,setInstrProd]=useState<Row|null>(null),[imp,I]=useState(false),[arch,A]=useState<Row|null>(null)
 if(!admin)return <ResellerInventory {...ctx}/>
 const instrMap=new Map<string,string>((d.instructions||[]).map((r:Row)=>[r.product_id,r.instructions||'']))
 const games=['All games',...new Set(d.products.map(p=>p.game))]
 const categories=['All categories',...new Set(d.products.filter(p=>game==='All games'||p.game===game).map(p=>p.category))]
 const subtypes=['All subtypes',...new Set(d.products.filter(p=>(game==='All games'||p.game===game)&&(cat==='All categories'||p.category===cat)).map(p=>p.subtype))]
 const list=d.products.filter(p=>(filter==='Archived'?p.archived:!p.archived)&&(filter!=='Low stock'||p.available<=p.threshold)&&(game==='All games'||p.game===game)&&(cat==='All categories'||p.category===cat)&&(sub==='All subtypes'||p.subtype===sub)&&[p.name,p.game,p.category,p.subtype].join(' ').toLowerCase().includes(search.toLowerCase()))
 function exportCSV(){csv('mk-gaming-supply-inventory.csv',list.map(p=>({id:p.id,name:p.name,game:p.game,category:p.category,subtype:p.subtype,cost:p.cost/100,price:p.price/100,threshold:p.threshold,qty:0,available:p.available,reserved:p.reserved,sold:p.sold,raw:'',description:p.description})))}
 const pendingDefective=(d.defectiveReports||[]).filter((r:Row)=>r.status==='Pending').length
 const activeFilters=[game!=='All games',cat!=='All categories',sub!=='All subtypes',filter!=='Active'].filter(Boolean).length
 return <><SectionTitle title="Manage inventory" subtitle="Filter by Game → Category → Subtype and update selling prices for unsold stock. Unit cost is locked."><Button onClick={()=>I(true)}><ArrowUpFromLine size={15}/>Import CSV</Button><Button disabled={!list.length} onClick={exportCSV}><ArrowDownToLine size={15}/>Export</Button><Button variant="default" onClick={()=>go('Restock')}><Plus size={15}/>Add stock</Button></SectionTitle><div className="tabs"><button onClick={()=>go('Restock')}>Add stock &amp; overview</button><button className="selected">Manage inventory</button><button onClick={()=>go('Defective')}>Defective items{pendingDefective>0?` (${pendingDefective})`:''}</button></div>
 <CollapsiblePanel id="inventory" title="Items" icon={Boxes} summaryBadge={[list.length+(list.length===1?' item':' items'),(activeFilters>0||search)&&{text:'Filtered',tone:'alert' as const}]}><FilterBar id="inventory-filters" active={activeFilters} clear={()=>{G('All games');C('All categories');Sub('All subtypes');F('Active')}} search={<SearchBox value={search} set={S} placeholder="Search products…"/>}>
  <select aria-label="Filter game" value={game} onChange={e=>{G(e.target.value);C('All categories');Sub('All subtypes')}}>{games.map(x=><option key={x}>{x}</option>)}</select>
  <select aria-label="Filter category" value={cat} onChange={e=>{C(e.target.value);Sub('All subtypes')}}>{categories.map(x=><option key={x}>{x}</option>)}</select>
  <select aria-label="Filter subtype" value={sub} onChange={e=>Sub(e.target.value)}>{subtypes.map(x=><option key={x}>{x}</option>)}</select>
  <select aria-label="Inventory filter" value={filter} onChange={e=>F(e.target.value)}><option>Active</option><option>Low stock</option><option>Archived</option></select>
 </FilterBar>
 <CollapsibleGameGroups
  id="inventory"
  getBadge={g=>{const low=g.items.filter(p=>!p.archived&&p.available<=p.threshold).length;return low>0&&{text:low+' low',tone:'alert'}}}
  items={list}
  getGame={p=>p.game}
  getAvailable={p=>Number(p.available||0)}
  getSubtypeKey={p=>`${p.category}::${p.subtype}`}
  emptyText="No matching products."
  renderBody={group=><div className="tablewrap"><table><thead><tr>{['Category → Sub-type','Cost (Locked)','Selling price','Available','Reserved','Sold','Actions'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{group.items.map(p=><tr key={p.id}><td><div className="productcell"><ProductIcon name={p.name}/><span><b>{p.name}</b><small>{p.category} → {p.subtype}</small></span></div></td><td><span style={{display:'inline-flex',alignItems:'center',gap:5}}><Lock size={12} style={{color:'var(--muted)'}}/>{php(p.cost)}</span></td><td className="amount">{php(p.price)}</td><td className="amount">{p.available}</td><td>{p.reserved}</td><td>{p.sold}</td><td><div className="actions"><Button size="sm" onClick={()=>E(p)}><Pencil size={13}/>Edit price</Button><Button size="sm" onClick={()=>setPriceFor(p)}>Reseller prices</Button><Button size="sm" onClick={()=>setInstrProd(p)}>Instructions</Button>{p.available>0&&!p.archived&&<Button size="sm" variant="default" onClick={()=>go('Customer PO#'+p.id)}>Sell</Button>}<button aria-label={p.archived?'Restore product':'Archive product'} className="iconbtn ghost" onClick={()=>A(p)}>{p.archived?<RotateCcw size={15}/>:<Archive size={15}/>}</button></div></td></tr>)}</tbody></table></div>}
 />
 </CollapsiblePanel>
 {edit&&<Dialog title="Update selling price" close={()=>E(null)}>
  <p style={{marginBottom:12}}><b>{edit.name}</b> · {edit.game} → {edit.category} → {edit.subtype}</p>
  <div className="notice" style={{marginBottom:14}}>Price changes apply <b>only to currently unsold/available stock</b> (<span className="tabular">{edit.available}</span> units). Previously sold orders and historical profit records are never altered.</div>
  <Form label="Update selling price" run={async f=>{await act('updatePrice',{id:edit.id,price:cents(f,'price')},'Selling price updated for unsold stock');E(null)}}>
   <Field label="Unit Cost (₱ · Locked)">
    <input type="number" readOnly disabled className="locked-input" value={(Number(edit.cost)/100).toFixed(2)}/>
    <small><Lock size={10} style={{display:'inline',verticalAlign:'-1px',marginRight:4}}/>Locked in Manage Inventory</small>
   </Field>
   <Field label="New Selling Price (₱)">
    <input type="number" name="price" step=".01" min="1" defaultValue={(Number(edit.price)/100).toFixed(2)} required/>
   </Field>
  </Form>
 </Dialog>}
 {priceFor&&<Dialog title={'Reseller prices · '+priceFor.name} close={()=>setPriceFor(null)}><ItemPrices key={priceFor.id} p={priceFor} d={d} act={act}/></Dialog>}
 {instrProd&&<Dialog title={'Default instructions · '+instrProd.name} close={()=>setInstrProd(null)}>
  <p style={{marginBottom:12}}>Saved instructions auto-populate in your Customer PO Stage 1 &amp; Stage 3 Delivery Card.</p>
  <InstructionEditor key={instrProd.id} productId={instrProd.id} initial={instrMap.get(instrProd.id)||''} act={async(op,input,msg)=>{await act(op,input,msg);setInstrProd(null)}}/>
 </Dialog>}
 {arch&&<Dialog title={arch.archived?'Restore product':'Archive product'} close={()=>A(null)}><p>{arch.archived?'Make this product available for purchase?':'Remove this product from the reseller catalog?'} <b>{arch.name}</b></p><Run primary run={async()=>{await act('archive',{id:arch.id,archived:!arch.archived},'Product updated');A(null)}}>Confirm</Run></Dialog>}
 {imp&&<Dialog title="Import inventory CSV" close={()=>I(false)}><p>Use an exported inventory file as the template. Set qty to the number of new units to receive.</p><Form label="Import products" run={async f=>{const file=f.get('file') as File;await act('import',{csv:await file.text()},'Import complete');I(false)}}><Field label="CSV file" wide><input type="file" accept=".csv" name="file" required/></Field></Form></Dialog>}</>
}
function InstructionEditor({productId,initial,act}:{productId:string,initial:string,act:Ctx['act']}){
 const [text,setText]=useState(initial)
 const [busy,setBusy]=useState(false)
 return <div className="instr-editor">
  <textarea rows={2} value={text} onChange={e=>setText(e.target.value)} placeholder="Default instructions (e.g. Twitch Drop – Full Pack: link your account and claim within 24h…)"/>
  <div className="instr-actions">
   <small>Auto-attaches to future Customer POs</small>
   <Button size="sm" variant="default" disabled={busy} onClick={async()=>{setBusy(true);try{await act('saveInstructions',{product:productId,instructions:text},'Instructions saved')}finally{setBusy(false)}}}>Save</Button>
  </div>
 </div>
}
function ResellerInventory(ctx:Ctx){const {d,go,act,openOrder,toast}=ctx,[search,S]=useState(''),[state,set]=useState('Available'),[showStats,setShowStats]=useState(false),[showBuyers,setShowBuyers]=useState(false),[moreId,setMoreId]=useState(''),[revealed,setRevealed]=useState<string[]>([]),[showNotepad,setShowNotepad]=useState(false),[sheet,setSheet]=useState<{id:string,name:string}|null>(null),[sheetMode,setSheetMode]=useState<'sheet'|'notepad'>('sheet'),[busyId,setBusyId]=useState(''),[noteDrafts,setNoteDrafts]=useState<Record<string,string>>({}),[openInstr,setOpenInstr]=useState<string>(''),[galleryTarget,setGalleryTarget]=useState<{id:string,name:string}|null>(null),[priceTarget,setPriceTarget]=useState<{id:string,name:string,avgCost:number,sellPrice:number|null}|null>(null),[draftSellPrice,setDraftSellPrice]=useState('')
 const purchases=d.orders.filter(o=>o.kind==='Purchase'&&o.delivered),sales=d.orders.filter(o=>o.kind==='Customer'&&['Delivering','Completed'].includes(o.status)),pending=d.orders.filter(o=>o.kind==='Customer'&&['Pending','Waiting for Payment','Paid'].includes(o.status))
 const availableStock=d.stock.filter(s=>s.state==='Available')
 const instrMap=new Map<string,string>((d.instructions||[]).map((r:Row)=>[r.product_id,r.instructions||'']))
 const sellPriceMap=new Map<string,number>((d.instructions||[]).filter((r:Row)=>r.sell_price!=null).map((r:Row)=>[r.product_id,Number(r.sell_price)]))

 type ProductGroup={id:string,name:string,game:string,category:string,subtype:string,qty:number,totalCost:number}
 const productMap=new Map<string,ProductGroup>()
 for(const item of availableStock){
  const existing=productMap.get(item.product_id)||{id:item.product_id,name:item.product_name,game:item.game||'Other',category:item.category||'General',subtype:item.subtype||'Standard',qty:0,totalCost:0}
  existing.qty+=1;existing.totalCost+=Number(item.price||0)
  productMap.set(item.product_id,existing)
 }

 const openSheet=(id:string,name:string)=>{S('');set('Available');setRevealed([]);setShowNotepad(false);setSheet({id,name})}
 const sheetStock=d.stock.filter(i=>!sheet?.id||i.product_id===sheet.id)
 const filteredStock=sheetStock.filter(i=>(state==='All'||i.state===state)&&[i.product_name,i.game,i.category,i.subtype,i.secret,i.order_id,i.notes,i.state].join(' ').toLowerCase().includes(search.toLowerCase()))
 const hasAccounts=filteredStock.some(i=>parseAccount(i.secret))
 const notepadText=filteredStock.map(i=>`${i.secret?formatCodes(i.secret):i.product_name}${hasAccounts?'\n':'  |  '}${i.state.toUpperCase()}${i.notes?`  |  ${i.notes}`:''}`).join(hasAccounts?'\n\n':'\n')
 async function updateStockRow(item:Row,nextState:string,nextNotes?:string){
  setBusyId(item.id)
  try{
   const flagged=['Defective','For Replacement','For Refund'].includes(nextState)
   await act('updateResellerStockItem',{itemId:item.id,state:nextState,notes:nextNotes!==undefined?nextNotes:(noteDrafts[item.id]??item.notes??'')},flagged?`Flagged as ${nextState.toUpperCase()} · Admin notified`:'Stock item updated')
  }catch(e:any){
   toast(e.message||'Could not update stock item')
  }finally{
   setBusyId('')
  }
 }

 const metrics=[['Expected profit',php(pending.reduce((n,o)=>n+orderProfit(o),0),true),CircleDollarSign,'From open customer orders'],['Total purchases',php(purchases.reduce((n,o)=>n+o.net_revenue,0)),ShoppingBag,'All time'],['Total sales',php(sales.reduce((n,o)=>n+orderNetTotal(o),0),true),Wallet,'All time'],['Actual profit',php(sales.reduce((n,o)=>n+orderProfit(o),0),true),TrendingUp,'All time']] as const
 return <><SectionTitle title="My inventory" subtitle="Your available stock, grouped by game."><Button onClick={()=>setShowBuyers(true)}><UsersRound size={15}/>Buyers</Button><Button aria-expanded={showStats} onClick={()=>setShowStats(v=>!v)}><TrendingUp size={15}/>{showStats?'Hide analytics':'Analytics'}</Button><Button disabled={!d.stock.length} onClick={()=>openSheet('','All stock')}><FileSpreadsheet size={15}/>All codes</Button><Button variant="default" onClick={()=>go('Buy Stock')}><ShoppingBag size={15}/>Buy stock</Button></SectionTitle>
 {showStats&&<div className="metrics">{metrics.map(([l,v,icon,foot],k)=><Metric key={l} label={l} value={v} foot={foot} icon={icon} color={['var(--accent)','var(--muted)','var(--text-secondary)','var(--good)'][k]} index={k} values={[]}/>)}</div>}
 <section className="panel">
  <CollapsibleGameGroups
   id="my-stock"
   items={Array.from(productMap.values())}
   getGame={g=>g.game}
   getAvailable={g=>g.qty}
   getSubtypeKey={g=>`${g.category}::${g.subtype}`}
   emptyText="You have no available stock. Press Buy stock to get some."
   renderBody={group=>{
    const catMap=new Map<string,Map<string,ProductGroup[]>>()
    for(const prod of group.items){
     if(!catMap.has(prod.category))catMap.set(prod.category,new Map())
     const subMap=catMap.get(prod.category)!
     if(!subMap.has(prod.subtype))subMap.set(prod.subtype,[])
     subMap.get(prod.subtype)!.push(prod)
    }
    return <div style={{padding:'6px 14px 12px'}}>
     {Array.from(catMap.entries()).map(([catName,subMap])=><div className="treecat" key={catName}>
      <div className="treecat-head"><span>{catName}</span></div>
      {Array.from(subMap.entries()).map(([subName,prods])=><div className="treesub" key={subName}>
       <small className="treesub-label">{subName}</small>
       {prods.map(g=>{
        const avgCost=Math.round(g.totalCost/g.qty)
        const savedSell=sellPriceMap.has(g.id)?sellPriceMap.get(g.id)!:null
        const savedText=instrMap.get(g.id)||''
        const isOpen=openInstr===g.id
        const galleryCount=(d.gallery||[]).filter((img:Row)=>img.product_id===g.id).length
        return <div className="treeitem" key={g.id}>
         <div className="treeitem-row">
          <div className="productcell"><ProductIcon name={g.name}/><span><b>{g.name}</b><small>{g.category} → {g.subtype} · Cost <span className="tabular">{php(avgCost,true)}</span> · Sell <b className="tabular">{savedSell!=null?php(savedSell,true):'Not set'}</b></small></span></div>
          <div className="actions">
           <span className="countpill">{g.qty} avail</span>
           <Button size="sm" aria-expanded={moreId===g.id} onClick={()=>setMoreId(moreId===g.id?'':g.id)}>{moreId===g.id?'Less':'More'}</Button>
           <Button size="sm" onClick={()=>openSheet(g.id,g.name)}>View codes</Button>
           <Button size="sm" variant="default" onClick={()=>go('Customer PO#'+g.id)}>Sell <ArrowRight size={12}/></Button>
          </div>
         </div>
         {moreId===g.id&&<div className="actionbar">
           <Button size="sm" onClick={()=>setGalleryTarget({id:g.id,name:g.name})}><ImageIcon size={12}/>Gallery{galleryCount>0?` (${galleryCount})`:''}</Button>
           <Button size="sm" onClick={()=>{setPriceTarget({id:g.id,name:g.name,avgCost,sellPrice:savedSell});setDraftSellPrice(((savedSell??avgCost)/100).toFixed(2))}}><Pencil size={12}/>{savedSell!=null?'Edit sell price':'Set sell price'}</Button>
           <Button size="sm" onClick={()=>setOpenInstr(isOpen?'':g.id)}>{savedText?'Edit instructions':'Add instructions'}</Button>
         </div>}
         {moreId===g.id&&savedText&&!isOpen&&<p className="instr-preview"><b>Saved instructions:</b> {savedText}</p>}
         {moreId===g.id&&isOpen&&<InstructionEditor key={g.id+'-'+savedText} productId={g.id} initial={savedText} act={act}/>}
        </div>
       })}
      </div>)}
     </div>)}
    </div>
   }}
  />
 </section>
 {galleryTarget&&<ItemGalleryDialog product={galleryTarget} d={d} act={act} toast={toast} close={()=>setGalleryTarget(null)}/>}
 {priceTarget&&<Dialog title={'Default selling price · '+priceTarget.name} close={()=>setPriceTarget(null)}>
  <p style={{marginBottom:14}}>This price automatically fills in your Customer POs and your public shop listing for <b>{priceTarget.name}</b>.</p>
  <Form label="Save default selling price" run={async()=>{await act('saveResellerSellPrice',{product:priceTarget.id,sellPrice:Math.round(Number(draftSellPrice)*100)},'Default selling price saved');setPriceTarget(null)}}>
   <Field label="Your avg purchase cost (₱)">
    <input type="number" readOnly disabled className="locked-input" value={(priceTarget.avgCost/100).toFixed(2)}/>
   </Field>
   <Field label="Default selling price (₱)">
    <input type="number" step=".01" min="1" required value={draftSellPrice} onChange={e=>setDraftSellPrice(e.target.value)}/>
   </Field>
   <div className="kv wide" style={{borderTop:'1px solid var(--border-subtle)',paddingTop:10}}>
    <span>Estimated profit / unit</span>
    <b className={Math.round(Number(draftSellPrice||0)*100)>=priceTarget.avgCost?'positive':'negative'}>{php(Math.round(Number(draftSellPrice||0)*100)-priceTarget.avgCost,true)}</b>
   </div>
  </Form>
 </Dialog>}
 {showBuyers&&<Dialog wide title="My buyers" close={()=>setShowBuyers(false)}><MyBuyers {...ctx}/></Dialog>}
 {sheet&&<Dialog wide title={'Codes · '+sheet.name} close={()=>setSheet(null)}>
  <p>Is something wrong with a code? Change its status and the admin is told right away.</p>
  <div className="actionbar" style={{marginBottom:12}}>
    <Button size="sm" variant={sheetMode==='sheet'?'default':'outline'} onClick={()=>setSheetMode('sheet')}>Sheet view</Button>
    <Button size="sm" variant={sheetMode==='notepad'?'default':'outline'} onClick={()=>{setShowNotepad(false);setSheetMode('notepad')}}>Notepad view</Button>
    <Button size="sm" disabled={!filteredStock.length} onClick={()=>csv('mk-gaming-supply-my-inventory.csv',filteredStock.map(i=>({product:i.product_name,game:i.game,category:i.category,subtype:i.subtype,username:parseAccount(i.secret)?.username||'',password:parseAccount(i.secret)?.password||'',code:parseAccount(i.secret)?'':i.secret||'',status:i.state.toUpperCase(),notes:i.notes||'',cost_php:Number(i.price||0)/100,order_id:i.order_id})))}><FileSpreadsheet size={13}/>Export CSV</Button>
    <Button size="sm" disabled={!filteredStock.length} onClick={async()=>{await navigator.clipboard.writeText(notepadText);toast('Stock list copied')}}><Copy size={13}/>Copy list</Button>
  </div>
  <div className="toolbar">
   <SearchBox placeholder="Search code, username, product, order, or notes…" value={search} set={S}/>
   <select value={state} onChange={e=>set(e.target.value)} aria-label="Stock status">
    <option value="All">All statuses ({sheetStock.length})</option>
    <option value="Available">Available</option>
    <option value="Sold">Sold</option>
    <option value="Defective">DEFECTIVE</option>
    <option value="For Replacement">FOR REPLACEMENT</option>
    <option value="For Refund">FOR REFUND</option>
    <option value="Reserved">Reserved</option>
   </select>
  </div>
  {sheetMode==='notepad'&&!showNotepad?(
   <button type="button" className="codecover codecover-all" onClick={()=>setShowNotepad(true)}><Eye size={15}/>Click to reveal {filteredStock.length} {filteredStock.length===1?'code':'codes'}</button>
  ):sheetMode==='notepad'?(
   <div style={{padding:'12px 16px 16px'}}>
    <textarea
     readOnly
     rows={Math.min(18,Math.max(6,filteredStock.length+2))}
     value={notepadText||'No stock items match your filter.'}
     style={{width:'100%',fontFamily:'ui-monospace,SFMono-Regular,Menlo,monospace',fontSize:12.5,lineHeight:1.6,padding:12,borderRadius:8,border:'1px solid var(--border-subtle)',background:'var(--surface-sunken)',color:'var(--text-primary)'}}
    />
    <div className="actionbar" style={{marginTop:10}}>
     <Button size="sm" variant="default" disabled={!filteredStock.length} onClick={async()=>{await navigator.clipboard.writeText(notepadText);toast('Notepad copied')}}><Copy size={13}/>Copy notepad</Button>
     <Button size="sm" disabled={!filteredStock.length} onClick={()=>download('mk-gaming-supply-notepad.txt',notepadText)}><ArrowDownToLine size={13}/>Download .txt</Button>
    </div>
   </div>
  ):(
   <div className="tablewrap">
    <table>
     <thead>
      <tr>
       <th>Status</th>
       <th>Notes</th>
       <th>Cost</th>
       <th>Code</th>
      </tr>
     </thead>
     <tbody>
      {filteredStock.map(i=>{
       const noteVal=noteDrafts[i.id]!==undefined?noteDrafts[i.id]:(i.notes||'')
       const isReserved=i.state==='Reserved',shown=revealed.includes(i.id)
       return <tr key={i.id}>
        <td>
         {isReserved?(
          <Status value="Reserved"/>
         ):(
          <select
           aria-label={`Status for ${i.product_name}`}
           value={i.state}
           disabled={busyId===i.id}
           onChange={e=>updateStockRow(i,e.target.value)}
           style={{minWidth:155,fontSize:12.5,fontWeight:500}}
          >
           <option value="Available">Available</option>
           <option value="Sold">Sold</option>
           <option value="Defective">DEFECTIVE</option>
           <option value="For Replacement">FOR REPLACEMENT</option>
           <option value="For Refund">FOR REFUND</option>
          </select>
         )}
        </td>
        <td>
         <input
          type="text"
          value={noteVal}
          disabled={isReserved||busyId===i.id}
          placeholder="Add note (Enter to save)…"
          onChange={e=>setNoteDrafts(prev=>({...prev,[i.id]:e.target.value}))}
          onBlur={()=>{if(noteVal!==(i.notes||''))updateStockRow(i,i.state,noteVal)}}
          onKeyDown={e=>{if(e.key==='Enter'){e.currentTarget.blur()}}}
          style={{minWidth:160,fontSize:12.5,padding:'5px 8px'}}
         />
        </td>
        <td>
         <span className="amount">{php(i.price)}</span>
         <small style={{display:'block'}}><button className="textlink" onClick={()=>{setSheet(null);openOrder(i.order_id)}}>{i.order_id}</button></small>
        </td>
        <td>
         {i.secret?<div className="codecell">
          <button type="button" className="codecover" aria-label={shown?'Hide code':'Reveal code'} aria-expanded={shown} onClick={()=>setRevealed(v=>shown?v.filter(x=>x!==i.id):[...v,i.id])}>
           {shown?<EyeOff size={13}/>:<Eye size={13}/>}{shown?<code style={{whiteSpace:'pre-wrap',textAlign:'left'}}>{formatCodes(i.secret)}</code>:<span>Click to reveal</span>}
          </button>
          <button type="button" className="iconbtn ghost" aria-label="Copy code" title="Copy code" onClick={async()=>{await navigator.clipboard.writeText(formatCodes(i.secret));toast('Code copied')}}><Copy size={13}/></button>
         </div>:'—'}
         {!sheet.id&&<small>{i.product_name}</small>}
        </td>
       </tr>
      })}
     </tbody>
    </table>
   </div>
  )}
  {!filteredStock.length&&sheetMode==='sheet'&&<Empty>No codes match this filter.</Empty>}
 </Dialog>}</>
}
