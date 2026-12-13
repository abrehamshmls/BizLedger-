import { useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { supabase } from './lib/supabase';
import type { Membership } from './types';
import { loadAccountingSummary, type AccountingSummary } from './lib/accounting';
import { loadInventorySummary, type InventorySummary } from './lib/inventory';
import './styles.css';
import { DateField, ToastHost } from './phase3';
import { Production, Loans, Withholding, Settings } from './phase2d';
import { Reports, Documents } from './phase4';
import { Billing } from './phase5';
import { Team, AuditLog, InvitationAcceptance } from './phase6';
import { MigrationCenter } from './phase9';
import { FinancialMigration } from './phase12';
import { MigrationReconciliation } from './phase14';
import { MigrationCutover } from './phase15';
import { Integrity } from './phase16';
import { Reliability } from './phase18';
import { ProductionOps } from './phase19';
import { LaunchReady } from './phase21';
import { AccountingWorkflow } from './phase24';

type Contact = { id:string; name:string; is_customer:boolean; is_supplier:boolean; tin:string|null; trade_license:string|null; phone:string|null; email:string|null; active:boolean };
type Product = { id:string; sku:string|null; name:string; product_type:string; unit:string; purchase_price:number; sales_price:number; track_inventory:boolean; can_purchase:boolean; can_sell:boolean; can_be_production_input:boolean; can_be_production_output:boolean; active:boolean };
type Account = { id:string; code:string|null; name:string; type:string };
type Sale = { id:string; invoice_number:string; sale_date:string; customer_id:string|null; status:string; subtotal:number; tax_amount:number; withholding_amount:number; total_amount:number; due_date:string|null; notes:string|null; customer?:{name:string}|null };
type Purchase = { id:string; invoice_number:string; purchase_date:string; supplier_id:string|null; status:string; subtotal:number; tax_amount:number; withholding_amount:number; total_amount:number; due_date:string|null; notes:string|null; supplier?:{name:string}|null };

const money=(n:number)=>`ETB ${Number(n||0).toLocaleString('en-ET',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const today=()=>new Date().toISOString().slice(0,10);


function Auth({ mode }:{mode:'login'|'signup'}) {
  const nav=useNavigate();
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [fullName,setFullName]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [showPassword,setShowPassword]=useState(false);
  const [forgot,setForgot]=useState(false);

  async function submit(e:React.FormEvent){
    e.preventDefault();
    setError('');
    setBusy(true);

    try {
      if(forgot){
        const {error}=await supabase.auth.resetPasswordForEmail(email,{
          redirectTo:`${window.location.origin}/reset-password`
        });
        if(error) throw error;
        setError('If an account exists for this email, a password reset link will be sent.');
        setBusy(false);
        return;
      }

      if(mode==='signup'){
        if(password.length<8) throw new Error('Password must contain at least 8 characters.');
        if(/\s/.test(password)) throw new Error('Spaces are not allowed in passwords.');
      }

      const r=mode==='login'
        ? await supabase.auth.signInWithPassword({email,password})
        : await supabase.auth.signUp({email,password,options:{data:{full_name:fullName}}});

      if(r.error) throw r.error;

      if(mode==='signup'&&!r.data.session){
        setError('Account created. Check your email to confirm your account.');
        setBusy(false);
        return;
      }

      nav('/');
    } catch(err:any) {
      setError(err.message||'Something went wrong. Please try again.');
    }

    setBusy(false);
  }

  return <main className="auth-shell">
    <div className="card auth-card">
      <div className="brand">Biz<span>Ledger</span></div>
      <h1>{forgot?'Reset your password':mode==='login'?'Sign in':'Create your account'}</h1>
      <p className="muted">Business management built for Ethiopian SMEs.</p>

      <form onSubmit={submit}>
        {mode==='signup'&&!forgot&&
          <label>Full name<input value={fullName} onChange={e=>setFullName(e.target.value)} required/></label>
        }

        <label>Email
          <input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/>
        </label>

        {!forgot&&
          <label>Password
            <input
              type={showPassword?'text':'password'}
              minLength={mode==='signup'?8:undefined}
              value={password}
              onChange={e=>setPassword(e.target.value)}
              required
            />
          </label>
        }

        {!forgot&&!showPassword&&<button type="button" className="link-button" onClick={()=>setShowPassword(true)}>Show password</button>}
        {!forgot&&showPassword&&<button type="button" className="link-button" onClick={()=>setShowPassword(false)}>Hide password</button>}

        {error&&<div className="error">{error}</div>}

        <button disabled={busy}>
          {busy?'Please wait…':forgot?'Send reset link':mode==='login'?'Sign in':'Create account'}
        </button>
      </form>

      {mode==='login'&&!forgot&&
        <button type="button" className="link-button" onClick={()=>{setForgot(true);setError('');}}>
          Forgot password?
        </button>
      }

      {forgot&&
        <button type="button" className="link-button" onClick={()=>{setForgot(false);setError('');}}>
          Back to sign in
        </button>
      }

      {!forgot&&
        <button type="button" className="link-button" onClick={()=>nav(mode==='login'?'/signup':'/login')}>
          {mode==='login'?'Create an account':'Already have an account? Sign in'}
        </button>
      }
    </div>
  </main>;
}

function Onboarding({onCreated}:{onCreated:()=>void}){const[name,setName]=useState('');const[tin,setTin]=useState('');const[license,setLicense]=useState('');const[phone,setPhone]=useState('');const[error,setError]=useState('');const[busy,setBusy]=useState(false);async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');const{error}=await supabase.rpc('create_organization',{p_name:name,p_tin:tin||null,p_trade_license:license||null,p_phone:phone||null});setBusy(false);if(error)return setError(error.message);onCreated()}return <main className="auth-shell"><div className="card auth-card wide"><div className="brand">Biz<span>Ledger</span></div><h1>Set up your business</h1><p className="muted">Create your private workspace and become its Owner.</p><form onSubmit={submit}><label>Business name<input value={name} onChange={e=>setName(e.target.value)} required/></label><div className="grid2"><label>TIN<input value={tin} onChange={e=>setTin(e.target.value)}/></label><label>Trade license<input value={license} onChange={e=>setLicense(e.target.value)}/></label></div><label>Phone<input value={phone} onChange={e=>setPhone(e.target.value)}/></label>{error&&<div className="error">{error}</div>}<button disabled={busy}>{busy?'Creating workspace…':'Create business workspace'}</button></form></div></main>}

function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:React.ReactNode}){return <div className="modal-backdrop"><div className="modal card"><div className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose}>×</button></div>{children}</div></div>}
function OrganizationSwitcher({memberships,current,onChange}:{memberships:Membership[];current:Membership;onChange:(id:string)=>void}){
  if(memberships.length<2)return null;
  return <label className="org-switcher"><span>Business</span><select value={current.organization_id} onChange={e=>onChange(e.target.value)}>{memberships.map(m=><option key={m.organization_id} value={m.organization_id}>{m.organizations.name}</option>)}</select></label>;
}

function Shell({
  membership,
  memberships,
  onOrganizationChange,
  onSignOut,
  children
}: {
  membership: Membership;
  memberships: Membership[];
  onOrganizationChange: (id: string) => void;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  const nav = useNavigate();
  const loc = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const items = [
    ['/', 'Dashboard'],
    ['/contacts', 'Contacts'],
    ['/products', 'Products'],
    ['/sales', 'Sales'],
    ['/purchases', 'Purchases'],
    ['/expenses', 'Expenses'],
    ['/inventory', 'Inventory'],
    ['/production', 'Production'],
    ['/loans', 'Loans'],
    ['/withholding', 'Withholding'],
    ['/reports', 'Reports'],
    ['/documents', 'Documents'],
    ['/billing', 'Subscription'],
    ['/team', 'Team'],
    ['/audit', 'Audit log'],
    ['/migration', 'Migration'],
    ['/migration/financial', 'Financial migration'],
    ['/migration/reconciliation', 'Migration reconciliation'],
    ['/migration/cutover', 'Migration cutover'],
    ['/integrity', 'Operational integrity'],
    ['/reliability', 'Reliability & recovery'],
    ['/accounting-workflow', 'Accounting workflow'],
    ['/settings', 'Settings']
  ];

  return (
    <div className="app-shell">
      <header>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12
        }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation menu"
            style={{ fontSize: 25 }}
          >
            ☰
          </button>

          <div className="brand">
            Biz<span>Ledger</span>
          </div>
        </div>

        <div className="header-right">
          <OrganizationSwitcher
            memberships={memberships}
            current={membership}
            onChange={onOrganizationChange}
          />
          <span>{membership.organizations.name}</span>
          <span className="role">
            {membership.roles?.name ?? 'Member'}
          </span>
        </div>
      </header>

      {menuOpen && (
        <>
          <div
            onClick={() => setMenuOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.5)',
              zIndex: 1000
            }}
          />

          <aside
            style={{
display: 'block',
visibility: 'visible',
opacity: 1,
              position: 'fixed',
              top: 0,
              left: 0,
              bottom: 0,
              width: 'min(320px, 85vw)',
              overflowY: 'auto',
              background: 'var(--surface, #ffffff)',
              color: 'var(--text, #222222)',
              zIndex: 99999,
              padding: 16,
              boxShadow: '4px 0 18px rgba(0,0,0,0.2)'
            }}
          >
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 20
            }}>
              <div className="brand">
                Biz<span>Ledger</span>
              </div>

              <button
                type="button"
                className="icon-btn"
                onClick={() => setMenuOpen(false)}
                aria-label="Close navigation menu"
              >
                ×
              </button>
            </div>

            <div style={{
              marginBottom: 16,
              fontWeight: 600
            }}>
              {membership.organizations.name}
            </div>

            {items.map(([path, label]) => (
              <button
                key={path}
                type="button"
                onClick={() => {
                  nav(path);
                  setMenuOpen(false);
                }}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  padding: '12px 14px',
                  marginBottom: 4,
                  border: 0,
                  borderRadius: 8,
                  background:
                    loc.pathname === path
                      ? 'var(--primary, #e8eefc)'
                      : 'transparent',
                  color: 'inherit',
                  fontSize: 15,
                  cursor: 'pointer'
                }}
              >
                {label}
              </button>
            ))}

            <hr style={{ margin: '16px 0' }} />

            <button
              type="button"
              className="danger"
              onClick={onSignOut}
              style={{
                width: '100%',
                padding: 12
              }}
            >
              Sign out
            </button>
          </aside>
        </>
      )}

      <main className="content">
        {children}
      </main>
    </div>
  );
}


function Dashboard({membership}:{membership:Membership}){const[summary,setSummary]=useState<AccountingSummary|null>(null);const[inventory,setInventory]=useState<InventorySummary|null>(null);const[error,setError]=useState('');useEffect(()=>{loadAccountingSummary(membership.organization_id).then(setSummary).catch(e=>setError(e.message));loadInventorySummary(membership.organization_id).then(setInventory).catch(e=>setError(e.message))},[membership.organization_id]);return <><PageTitle title="Dashboard" subtitle="Live balances from the accounting engine."/><LaunchReady organizationId={membership.organization_id}/>{error&&<div className="error">{error}</div>}<div className="cards five"><Metric label="Sales" value={money(summary?.sales??0)} hint="Posted sales"/><Metric label="Receivables" value={money(summary?.receivables??0)} hint="Outstanding"/><Metric label="Payables" value={money(summary?.payables??0)} hint="Outstanding"/><Metric label="Cash + bank" value={money(summary?.cash??0)} hint="Available balances"/><Metric label="Inventory" value={money(inventory?.total_value??0)} hint={`${inventory?.product_count??0} tracked products`}/></div><div className="two-col"><section className="card panel"><h2>How BizLedger records a sale</h2><p className="muted">Create a draft invoice, add lines, then post it. Posting creates the journal entry and, for stocked products, records COGS and inventory movement.</p></section><section className="card panel"><h2>Next operating steps</h2><ul className="clean"><li>Add customers and suppliers</li><li>Add products and opening stock</li><li>Record sales and purchases</li><li>Record later customer/supplier payments</li></ul></section></div></>}
function PageTitle({title,subtitle,action}:{title:string;subtitle?:string;action?:React.ReactNode}){return <div className="page-heading"><div><h1>{title}</h1>{subtitle&&<p className="muted">{subtitle}</p>}</div>{action}</div>}
function Metric({label,value,hint}:{label:string;value:string;hint:string}){return <div className="metric"><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>}

function Contacts({organizationId}:{organizationId:string}){const[rows,setRows]=useState<Contact[]>([]);const[open,setOpen]=useState(false);const[error,setError]=useState('');const[form,setForm]=useState({name:'',customer:true,supplier:false,tin:'',license:'',phone:'',email:''});async function load(){const{data,error}=await supabase.from('contacts').select('*').eq('organization_id',organizationId).eq('active',true).order('name');if(error)setError(error.message);else setRows(data||[])}useEffect(()=>{load()},[organizationId]);async function save(e:React.FormEvent){e.preventDefault();const{error}=await supabase.from('contacts').insert({organization_id:organizationId,name:form.name,is_customer:form.customer,is_supplier:form.supplier,tin:form.tin||null,trade_license:form.license||null,phone:form.phone||null,email:form.email||null,kind:form.customer&&form.supplier?'OTHER':form.customer?'CUSTOMER':form.supplier?'SUPPLIER':'OTHER'});if(error)setError(error.message);else{setOpen(false);setForm({name:'',customer:true,supplier:false,tin:'',license:'',phone:'',email:''});load()}}return <><PageTitle title="Contacts" subtitle="Shared customer and supplier directory." action={<button onClick={()=>setOpen(true)}>+ Add contact</button>}/>{error&&<div className="error">{error}</div>}<div className="card table-wrap"><table><thead><tr><th>Name</th><th>Role</th><th>TIN</th><th>Trade license</th><th>Phone</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.name}</td><td>{[r.is_customer&&'Customer',r.is_supplier&&'Supplier'].filter(Boolean).join(' / ')||'Other'}</td><td>{r.tin||'—'}</td><td>{r.trade_license||'—'}</td><td>{r.phone||'—'}</td></tr>)}</tbody></table>{!rows.length&&<Empty text="No contacts yet."/>}</div>{open&&<Modal title="Add contact" onClose={()=>setOpen(false)}><form onSubmit={save}><label>Name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required/></label><div className="checks"><label><input type="checkbox" checked={form.customer} onChange={e=>setForm({...form,customer:e.target.checked})}/> Customer</label><label><input type="checkbox" checked={form.supplier} onChange={e=>setForm({...form,supplier:e.target.checked})}/> Supplier</label></div><div className="grid2"><label>TIN<input value={form.tin} onChange={e=>setForm({...form,tin:e.target.value})}/></label><label>Trade license<input value={form.license} onChange={e=>setForm({...form,license:e.target.value})}/></label></div><div className="grid2"><label>Phone<input value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label><label>Email<input value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label></div><button>Save contact</button></form></Modal>}</>}

function Products({organizationId}:{organizationId:string}){const[rows,setRows]=useState<Product[]>([]);const[open,setOpen]=useState(false);const[error,setError]=useState('');const[form,setForm]=useState({name:'',sku:'',unit:'pcs',purchase:'0',sales:'0',track:true,purchaseTag:true,salesTag:true,input:false,output:false});async function load(){const{data,error}=await supabase.from('products').select('*').eq('organization_id',organizationId).eq('active',true).order('name');if(error)setError(error.message);else setRows(data||[])}useEffect(()=>{load()},[organizationId]);async function save(e:React.FormEvent){e.preventDefault();const{error}=await supabase.from('products').insert({organization_id:organizationId,name:form.name,sku:form.sku||null,unit:form.unit,purchase_price:Number(form.purchase),sales_price:Number(form.sales),track_inventory:form.track,can_purchase:form.purchaseTag,can_sell:form.salesTag,can_be_production_input:form.input,can_be_production_output:form.output});if(error)setError(error.message);else{setOpen(false);load()}}return <><PageTitle title="Products" subtitle="Products and services used by sales, purchases and inventory." action={<button onClick={()=>setOpen(true)}>+ Add product</button>}/>{error&&<div className="error">{error}</div>}<div className="card table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Unit</th><th>Purchase</th><th>Sales</th><th>Inventory</th><th>Modules</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.name}</td><td>{r.sku||'—'}</td><td>{r.unit}</td><td>{money(r.purchase_price)}</td><td>{money(r.sales_price)}</td><td>{r.track_inventory?'Tracked':'Not tracked'}</td><td>{[r.can_purchase&&'Buy',r.can_sell&&'Sell',r.can_be_production_input&&'Input',r.can_be_production_output&&'Output'].filter(Boolean).join(' · ')}</td></tr>)}</tbody></table>{!rows.length&&<Empty text="No products yet."/>}</div>{open&&<Modal title="Add product" onClose={()=>setOpen(false)}><form onSubmit={save}><label>Name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required/></label><div className="grid2"><label>SKU<input value={form.sku} onChange={e=>setForm({...form,sku:e.target.value})}/></label><label>Unit<input value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})} required/></label></div><div className="grid2"><label>Purchase price<input type="number" step="0.000001" value={form.purchase} onChange={e=>setForm({...form,purchase:e.target.value})}/></label><label>Sales price<input type="number" step="0.000001" value={form.sales} onChange={e=>setForm({...form,sales:e.target.value})}/></label></div><div className="checks"><Check label="Track inventory" value={form.track} set={v=>setForm({...form,track:v})}/><Check label="Available for purchases" value={form.purchaseTag} set={v=>setForm({...form,purchaseTag:v})}/><Check label="Available for sales" value={form.salesTag} set={v=>setForm({...form,salesTag:v})}/><Check label="Production input" value={form.input} set={v=>setForm({...form,input:v})}/><Check label="Production output" value={form.output} set={v=>setForm({...form,output:v})}/></div><button>Save product</button></form></Modal>}</>}
function Check({label,value,set}:{label:string;value:boolean;set:(v:boolean)=>void}){return <label className="check"><input type="checkbox" checked={value} onChange={e=>set(e.target.checked)}/>{label}</label>}
function Empty({text}:{text:string}){return <div className="empty">{text}</div>}

function Sales({membership}:{membership:Membership}){const[rows,setRows]=useState<Sale[]>([]);const[contacts,setContacts]=useState<Contact[]>([]);const[products,setProducts]=useState<Product[]>([]);const[open,setOpen]=useState(false);const[paySale,setPaySale]=useState<Sale|null>(null);const[error,setError]=useState('');const[form,setForm]=useState({invoice:'',date:today(),customer:'',product:'',qty:'1',price:'0',tax:'0',withholding:'0',due:'',notes:''});async function load(){const[s,c,p]=await Promise.all([supabase.from('sales').select('*,customer:contacts(name)').eq('organization_id',membership.organization_id).order('sale_date',{ascending:false}),supabase.from('contacts').select('*').eq('organization_id',membership.organization_id).eq('is_customer',true).eq('active',true).order('name'),supabase.from('products').select('*').eq('organization_id',membership.organization_id).eq('can_sell',true).eq('active',true).order('name')]);if(s.error||c.error||p.error)setError((s.error||c.error||p.error)!.message);setRows((s.data||[]) as Sale[]);setContacts(c.data||[]);setProducts(p.data||[])}useEffect(()=>{load()},[membership.organization_id]);const total=useMemo(()=>{const q=Number(form.qty)||0,price=Number(form.price)||0,sub=q*price,tax=sub*(Number(form.tax)||0)/100;return{sub,tax,total:sub+tax}},[form]);function newSale(){const p=products[0];setForm({invoice:`INV-${Date.now().toString().slice(-6)}`,date:today(),customer:contacts[0]?.id||'',product:p?.id||'',qty:'1',price:String(p?.sales_price||0),tax:'0',withholding:'0',due:'',notes:''});setOpen(true)}async function save(e:React.FormEvent){e.preventDefault();const subtotal=total.sub,tax=total.tax,withholding=Number(form.withholding)||0;const totalAmount=subtotal+tax;if(withholding>totalAmount)return setError('Withholding cannot exceed the invoice total.');const{data:s,error:se}=await supabase.from('sales').insert({organization_id:membership.organization_id,invoice_number:form.invoice,sale_date:form.date,customer_id:form.customer||null,status:'DRAFT',subtotal,tax_amount:tax,withholding_amount:withholding,total_amount:totalAmount,due_date:form.due||null,notes:form.notes||null}).select().single();if(se)return setError(se.message);const{error:le}=await supabase.from('sale_lines').insert({sale_id:s.id,product_id:form.product||null,quantity:Number(form.qty),unit_price:Number(form.price),tax_rate:Number(form.tax),line_total:subtotal});if(le){await supabase.from('sales').delete().eq('id',s.id);return setError(le.message)}setOpen(false);load()}async function post(id:string){const{error}=await supabase.rpc('post_sale',{p_sale_id:id});if(error)setError(error.message);else load()} async function voidDoc(id:string){if(!confirm('Void this sale? This creates a reversal and cannot be undone.'))return;const{error}=await supabase.rpc('void_source_document',{p_source_type:'SALE',p_source_id:id,p_reason:'User requested void'});if(error)setError(error.message);else load()}return <><PageTitle title="Sales" subtitle="Create invoices, post revenue and receive later payments." action={<button onClick={newSale}>+ New sale</button>}/>{error&&<div className="error">{error}</div>}<div className="card table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.invoice_number}</td><td>{r.sale_date}</td><td>{r.customer?.name||'Walking customer'}</td><td>{money(r.total_amount)}</td><td><Status value={r.status}/></td><td className="actions">{r.status==='DRAFT'&&<button className="small" onClick={()=>post(r.id)}>Post</button>}{['POSTED','PARTIALLY_PAID'].includes(r.status)&&<button className="small ghost-btn" onClick={()=>setPaySale(r)}>Receive</button>}{['POSTED'].includes(r.status)&&<button className="small danger" onClick={()=>voidDoc(r.id)}>Void</button>}</td></tr>)}</tbody></table>{!rows.length&&<Empty text="No sales yet."/>}</div>{open&&<Modal title="New sale" onClose={()=>setOpen(false)}><form onSubmit={save}><div className="grid2"><label>Invoice number<input value={form.invoice} onChange={e=>setForm({...form,invoice:e.target.value})} required/></label><label>Date<DateField value={form.date} onChange={value=>setForm({...form,date:value})} required/></label></div><label>Customer<select value={form.customer} onChange={e=>setForm({...form,customer:e.target.value})}><option value="">Walking customer</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="grid2"><label>Product<select value={form.product} onChange={e=>{const p=products.find(x=>x.id===e.target.value);setForm({...form,product:e.target.value,price:String(p?.sales_price||0)})}}>{products.map(p=><option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}</select></label><label>Quantity<input type="number" min="0.000001" step="0.000001" value={form.qty} onChange={e=>setForm({...form,qty:e.target.value})} required/></label></div><div className="grid2"><label>Unit price<input type="number" min="0" step="0.000001" value={form.price} onChange={e=>setForm({...form,price:e.target.value})}/></label><label>Tax %<input type="number" min="0" step="0.01" value={form.tax} onChange={e=>setForm({...form,tax:e.target.value})}/></label></div><div className="grid2"><label>Withholding<input type="number" min="0" step="0.01" value={form.withholding} onChange={e=>setForm({...form,withholding:e.target.value})}/></label><label>Due date<DateField value={form.due} onChange={value=>setForm({...form,due:value})}/></label></div><div className="total-box"><span>Invoice total</span><strong>{money(total.total)}</strong></div><label>Notes<textarea value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label><button>Save draft</button></form></Modal>}{paySale&&<PaymentModal direction="IN" source="SALE" documentId={paySale.id} contactId={paySale.customer_id} max={paySale.total_amount-paySale.withholding_amount} organizationId={membership.organization_id} onClose={()=>setPaySale(null)} onSaved={()=>{setPaySale(null);load()}}/>}</>}

function Purchases({organizationId}:{organizationId:string}){const[rows,setRows]=useState<Purchase[]>([]);const[contacts,setContacts]=useState<Contact[]>([]);const[products,setProducts]=useState<Product[]>([]);const[open,setOpen]=useState(false);const[pay,setPay]=useState<Purchase|null>(null);const[error,setError]=useState('');const[form,setForm]=useState({invoice:'',date:today(),supplier:'',product:'',qty:'1',price:'0',tax:'0',withholding:'0',due:'',notes:''});async function load(){const[p,c,pr]=await Promise.all([supabase.from('purchases').select('*,supplier:contacts(name)').eq('organization_id',organizationId).order('purchase_date',{ascending:false}),supabase.from('contacts').select('*').eq('organization_id',organizationId).eq('is_supplier',true).eq('active',true).order('name'),supabase.from('products').select('*').eq('organization_id',organizationId).eq('can_purchase',true).eq('active',true).order('name')]);if(p.error||c.error||pr.error)setError((p.error||c.error||pr.error)!.message);setRows((p.data||[]) as Purchase[]);setContacts(c.data||[]);setProducts(pr.data||[])}useEffect(()=>{load()},[organizationId]);const total=useMemo(()=>{const sub=(Number(form.qty)||0)*(Number(form.price)||0);const tax=sub*(Number(form.tax)||0)/100;return{sub,tax,total:sub+tax}},[form]);function newPurchase(){const p=products[0];setForm({invoice:`PUR-${Date.now().toString().slice(-6)}`,date:today(),supplier:contacts[0]?.id||'',product:p?.id||'',qty:'1',price:String(p?.purchase_price||0),tax:'0',withholding:'0',due:'',notes:''});setOpen(true)}async function save(e:React.FormEvent){e.preventDefault();const w=Number(form.withholding)||0,totalAmount=total.total;if(w>totalAmount)return setError('Withholding cannot exceed the purchase total.');const{data:p,error:pe}=await supabase.from('purchases').insert({organization_id:organizationId,invoice_number:form.invoice,purchase_date:form.date,supplier_id:form.supplier||null,status:'DRAFT',subtotal:total.sub,tax_amount:total.tax,withholding_amount:w,total_amount:totalAmount,due_date:form.due||null,notes:form.notes||null}).select().single();if(pe)return setError(pe.message);const{error:le}=await supabase.from('purchase_lines').insert({purchase_id:p.id,product_id:form.product||null,quantity:Number(form.qty),unit_price:Number(form.price),tax_rate:Number(form.tax),line_total:total.sub});if(le){await supabase.from('purchases').delete().eq('id',p.id);return setError(le.message)}setOpen(false);load()}async function post(id:string){const{error}=await supabase.rpc('post_purchase',{p_purchase_id:id});if(error)setError(error.message);else load()} async function voidDoc(id:string){if(!confirm('Void this purchase? This creates a reversal and cannot be undone.'))return;const{error}=await supabase.rpc('void_source_document',{p_source_type:'PURCHASE',p_source_id:id,p_reason:'User requested void'});if(error)setError(error.message);else load()}return <><PageTitle title="Purchases" subtitle="Record supplier invoices and bring stocked goods into inventory." action={<button onClick={newPurchase}>+ New purchase</button>}/>{error&&<div className="error">{error}</div>}<div className="card table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Supplier</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.invoice_number}</td><td>{r.purchase_date}</td><td>{r.supplier?.name||'Other supplier'}</td><td>{money(r.total_amount)}</td><td><Status value={r.status}/></td><td className="actions">{r.status==='DRAFT'&&<button className="small" onClick={()=>post(r.id)}>Post</button>}{['POSTED','PARTIALLY_PAID'].includes(r.status)&&<button className="small ghost-btn" onClick={()=>setPay(r)}>Pay</button>}{r.status==='POSTED'&&<button className="small danger" onClick={()=>voidDoc(r.id)}>Void</button>}</td></tr>)}</tbody></table>{!rows.length&&<Empty text="No purchases yet."/>}</div>{open&&<Modal title="New purchase" onClose={()=>setOpen(false)}><form onSubmit={save}><div className="grid2"><label>Invoice number<input value={form.invoice} onChange={e=>setForm({...form,invoice:e.target.value})} required/></label><label>Date<DateField value={form.date} onChange={value=>setForm({...form,date:value})} required/></label></div><label>Supplier<select value={form.supplier} onChange={e=>setForm({...form,supplier:e.target.value})}><option value="">Other supplier</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="grid2"><label>Product<select value={form.product} onChange={e=>{const p=products.find(x=>x.id===e.target.value);setForm({...form,product:e.target.value,price:String(p?.purchase_price||0)})}}>{products.map(p=><option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}</select></label><label>Quantity<input type="number" min="0.000001" step="0.000001" value={form.qty} onChange={e=>setForm({...form,qty:e.target.value})} required/></label></div><div className="grid2"><label>Unit price<input type="number" min="0" step="0.000001" value={form.price} onChange={e=>setForm({...form,price:e.target.value})}/></label><label>Tax %<input type="number" min="0" step="0.01" value={form.tax} onChange={e=>setForm({...form,tax:e.target.value})}/></label></div><div className="grid2"><label>Withholding<input type="number" min="0" step="0.01" value={form.withholding} onChange={e=>setForm({...form,withholding:e.target.value})}/></label><label>Due date<DateField value={form.due} onChange={value=>setForm({...form,due:value})}/></label></div><div className="total-box"><span>Invoice total</span><strong>{money(total.total)}</strong></div><button>Save draft</button></form></Modal>}{pay&&<PaymentModal direction="OUT" source="PURCHASE" documentId={pay.id} contactId={pay.supplier_id} max={pay.total_amount-pay.withholding_amount} organizationId={organizationId} onClose={()=>setPay(null)} onSaved={()=>{setPay(null);load()}}/>}</>}

function PaymentModal({direction,source,documentId,contactId,max,organizationId,onClose,onSaved}:{direction:'IN'|'OUT';source:'SALE'|'PURCHASE';documentId:string;contactId:string|null;max:number;organizationId:string;onClose:()=>void;onSaved:()=>void}){const[accounts,setAccounts]=useState<Account[]>([]);const[form,setForm]=useState({date:today(),account:'',amount:String(max),reference:'',notes:''});const[error,setError]=useState('');useEffect(()=>{supabase.from('accounts').select('*').eq('organization_id',organizationId).in('type',['CASH','BANK']).eq('active',true).order('code').then(({data,error})=>{if(error)setError(error.message);setAccounts(data||[]);if(data?.[0])setForm(f=>({...f,account:data[0].id}))})},[organizationId]);async function save(e:React.FormEvent){e.preventDefault();const amount=Number(form.amount);if(amount<=0||amount>max)return setError(`Amount must be greater than 0 and no more than ${money(max)}.`);const{error}=await supabase.rpc('record_payment_for_source',{p_source_type:source,p_source_id:documentId,p_direction:direction,p_date:form.date,p_account_id:form.account,p_contact_id:contactId,p_amount:amount,p_reference:form.reference||null,p_notes:form.notes||null});if(error)return setError(error.message);onSaved()}return <Modal title={direction==='IN'?'Receive payment':'Make payment'} onClose={onClose}><form onSubmit={save}>{error&&<div className="error">{error}</div>}<label>Date<DateField value={form.date} onChange={value=>setForm({...form,date:value})} required/></label><label>Cash / bank account<select value={form.account} onChange={e=>setForm({...form,account:e.target.value})} required>{accounts.map(a=><option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label><label>Amount<input type="number" min="0.01" max={max} step="0.01" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} required/></label><label>Reference<input value={form.reference} onChange={e=>setForm({...form,reference:e.target.value})}/></label><button>{direction==='IN'?'Record receipt':'Record payment'}</button></form></Modal>}
function Status({value}:{value:string}){return <span className={`status ${value.toLowerCase()}`}>{value.replaceAll('_',' ')}</span>}

function Expenses({organizationId}:{organizationId:string}){const[rows,setRows]=useState<any[]>([]);const[open,setOpen]=useState(false);const[error,setError]=useState('');const[form,setForm]=useState({date:today(),reference:'',category:'',amount:'',notes:''});async function load(){const{data,error}=await supabase.from('expenses').select('*').eq('organization_id',organizationId).order('expense_date',{ascending:false});if(error)setError(error.message);else setRows(data||[])}useEffect(()=>{load()},[organizationId]);async function save(e:React.FormEvent){e.preventDefault();const{error}=await supabase.from('expenses').insert({organization_id:organizationId,expense_date:form.date,reference:form.reference||null,category:form.category||null,amount:Number(form.amount),status:'DRAFT',notes:form.notes||null});if(error)setError(error.message);else{setOpen(false);load()}}async function post(id:string){const{error}=await supabase.rpc('post_expense',{p_expense_id:id});if(error)setError(error.message);else load()}async function voidDoc(id:string){if(!confirm('Void this expense?'))return;const{error}=await supabase.rpc('void_source_document',{p_source_type:'EXPENSE',p_source_id:id,p_reason:'User requested void'});if(error)setError(error.message);else load()}return <><PageTitle title="Expenses" subtitle="Capture, post and reverse operating costs." action={<button onClick={()=>setOpen(true)}>+ New expense</button>}/>{error&&<div className="error">{error}</div>}<div className="card table-wrap"><table><thead><tr><th>Date</th><th>Reference</th><th>Category</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.expense_date}</td><td>{r.reference||'—'}</td><td>{r.category||'—'}</td><td>{money(r.amount)}</td><td><Status value={r.status}/></td><td className="actions">{r.status==='DRAFT'&&<button className="small" onClick={()=>post(r.id)}>Post</button>}{r.status==='POSTED'&&<button className="small danger" onClick={()=>voidDoc(r.id)}>Void</button>}</td></tr>)}</tbody></table>{!rows.length&&<Empty text="No expenses yet."/>}</div>{open&&<Modal title="New expense" onClose={()=>setOpen(false)}><form onSubmit={save}><label>Date<DateField value={form.date} onChange={value=>setForm({...form,date:value})} required/></label><div className="grid2"><label>Reference<input value={form.reference} onChange={e=>setForm({...form,reference:e.target.value})}/></label><label>Category<input value={form.category} onChange={e=>setForm({...form,category:e.target.value})}/></label></div><label>Amount<input type="number" min="0.01" step="0.01" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} required/></label><label>Notes<textarea value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label><button>Save draft</button></form></Modal>}</>}


function Inventory({membership}:{membership:Membership}) {
  const[summary,setSummary]=useState<InventorySummary|null>(null);
  const[rows,setRows]=useState<any[]>([]);
  const[products,setProducts]=useState<Product[]>([]);
  const[balances,setBalances]=useState<any[]>([]);
  const[open,setOpen]=useState(false);
  const[error,setError]=useState('');
  const[form,setForm]=useState({date:today(),product:'',qty:'',cost:'',reference:''});

  async function load(){
    const[s,m,p,b]=await Promise.all([
      supabase.rpc('inventory_dashboard',{p_org:membership.organization_id}),
      supabase.from('inventory_movements').select('*,products(name,unit)').eq('organization_id',membership.organization_id).order('movement_date',{ascending:false}).limit(100),
      supabase.from('products').select('*').eq('organization_id',membership.organization_id).eq('track_inventory',true).eq('active',true).order('name'),
      supabase.from('inventory_balances').select('*').eq('organization_id',membership.organization_id).order('name')
    ]);

    if(s.error||m.error||p.error||b.error)
      setError((s.error||m.error||p.error||b.error)!.message);

    setSummary(s.data?.[0]||null);
    setRows(m.data||[]);
    setProducts(p.data||[]);
    setBalances(b.data||[]);
  }

  useEffect(()=>{
    load();
  },[membership.organization_id]);

  async function opening(e:React.FormEvent){
    e.preventDefault();
    const{error}=await supabase.rpc('post_inventory_opening',{
      p_org:membership.organization_id,
      p_product:form.product,
      p_date:form.date,
      p_quantity:Number(form.qty),
      p_unit_cost:Number(form.cost),
      p_reference:form.reference||null
    });

    if(error)setError(error.message);
    else{
      setOpen(false);
      load();
    }
  }

  return <>
    <PageTitle title="Inventory" subtitle="Movement ledger and weighted-average valuation." action={<button onClick={()=>setOpen(true)}>+ Opening stock</button>}/>

    {error&&<div className="error">{error}</div>}

    <div className="cards three">
      <Metric label="Tracked products" value={String(summary?.product_count??0)} hint="With inventory enabled"/>
      <Metric label="Units on hand" value={Number(summary?.total_quantity??0).toLocaleString()} hint="Across tracked products"/>
      <Metric label="Stock value" value={money(Number(summary?.total_value??0))} hint="Weighted-average value"/>
    </div>

    <div className="card">
      <h3>Stock balance by product</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>SKU</th>
              <th>Quantity on hand</th>
              <th>Average cost</th>
              <th>Stock value</th>
            </tr>
          </thead>
          <tbody>
            {balances.map(b=><tr key={b.product_id}>
              <td>{b.name}</td>
              <td>{b.sku||'—'}</td>
              <td>{Number(b.quantity_on_hand).toLocaleString()} {b.unit}</td>
              <td>{money(Number(b.average_cost))}</td>
              <td>{money(Number(b.inventory_value))}</td>
            </tr>)}
          </tbody>
        </table>
        {!balances.length&&<Empty text="No stock balances found."/>}
      </div>
    </div>

    <div className="card table-wrap">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Product</th>
            <th>Type</th>
            <th>Qty</th>
            <th>Unit cost</th>
            <th>Source</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r=><tr key={r.id}>
            <td>{r.movement_date}</td>
            <td>{r.products?.name||'—'}</td>
            <td>{r.movement_type}</td>
            <td>{Number(r.quantity).toLocaleString()}</td>
            <td>{money(r.unit_cost)}</td>
            <td>{r.source_type||'—'}</td>
          </tr>)}
        </tbody>
      </table>
      {!rows.length&&<Empty text="No inventory movements yet."/>}
    </div>

    {open&&<Modal title="Opening inventory" onClose={()=>setOpen(false)}>
      <form onSubmit={opening}>
        <label>Product
          <select value={form.product} onChange={e=>setForm({...form,product:e.target.value})} required>
            <option value="">Select product</option>
            {products.map(p=><option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}
          </select>
        </label>
        <div className="grid2">
          <label>Date<DateField value={form.date} onChange={value=>setForm({...form,date:value})} required/></label>
          <label>Quantity<input type="number" min="0.000001" step="0.000001" value={form.qty} onChange={e=>setForm({...form,qty:e.target.value})} required/></label>
        </div>
        <div className="grid2">
          <label>Unit cost<input type="number" min="0" step="0.000001" value={form.cost} onChange={e=>setForm({...form,cost:e.target.value})} required/></label>
          <label>Reference<input value={form.reference} onChange={e=>setForm({...form,reference:e.target.value})}/></label>
        </div>
        <button>Add opening stock</button>
      </form>
    </Modal>}
  </>;
}

function Placeholder({title}:{title:string}){return <><PageTitle title={title} subtitle="This module is reserved for the next implementation step."/><section className="card panel"><h2>Coming next</h2><p className="muted">The database foundation is already in place. The next phase will connect this module to its complete workflow, permissions and reports.</p></section></>}

function InviteRoute({session}:{session:any}){const {token}=useParams();const nav=useNavigate();if(!session)return <Auth mode="login"/>;return <InvitationAcceptance token={token||''} onAccepted={()=>nav('/')}/>;}

function ResetPassword() {
  const nav=useNavigate();
  const [password,setPassword]=useState('');
  const [confirmPassword,setConfirmPassword]=useState('');
  const [showPassword,setShowPassword]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [done,setDone]=useState(false);

  async function submit(e:React.FormEvent) {
    e.preventDefault();
    setError('');

    if(password.length<8)
      return setError('Password must contain at least 8 characters.');

    if(/\s/.test(password))
      return setError('Spaces are not allowed in passwords.');

    if(password!==confirmPassword)
      return setError('Passwords do not match.');

    setBusy(true);

    const {error}=await supabase.auth.updateUser({password});

    setBusy(false);

    if(error) return setError(error.message);

    setDone(true);
  }

  return <main className="auth-shell">
    <div className="card auth-card">
      <div className="brand">Biz<span>Ledger</span></div>
      <h1>Choose a new password</h1>

      {done ? <>
        <p>Your password has been updated successfully.</p>
        <button onClick={()=>nav('/login')}>Continue to sign in</button>
      </> : <>
        <p className="muted">Your password must contain at least 8 characters and no spaces.</p>

        <form onSubmit={submit}>
          <label>New password
            <input
              type={showPassword?'text':'password'}
              value={password}
              onChange={e=>setPassword(e.target.value)}
              required
            />
          </label>

          <label>Confirm new password
            <input
              type={showPassword?'text':'password'}
              value={confirmPassword}
              onChange={e=>setConfirmPassword(e.target.value)}
              required
            />
          </label>

          <button type="button" className="link-button" onClick={()=>setShowPassword(!showPassword)}>
            {showPassword?'Hide passwords':'Show passwords'}
          </button>

          {error&&<div className="error">{error}</div>}

          <button disabled={busy}>
            {busy?'Updating…':'Update password'}
          </button>
        </form>
      </>}
    </div>
  </main>;
}

function App(){
  const[session,setSession]=useState<any>(null);
  const[memberships,setMemberships]=useState<Membership[]>([]);
  const[currentOrgId,setCurrentOrgId]=useState<string>(()=>localStorage.getItem('bizledger_active_org')||'');
  const[loading,setLoading]=useState(true);
  async function load(){
    const{data}=await supabase.auth.getSession(); setSession(data.session);
    if(data.session){
      const{data:rows}=await supabase.from('organization_members').select('*, organizations(*), roles(id,name)').eq('user_id',data.session.user.id).eq('status','ACTIVE');
      const ms=(rows||[]) as Membership[]; setMemberships(ms);
      const stored=localStorage.getItem('bizledger_active_org');
      const valid=ms.some(m=>m.organization_id===stored);
      if(valid)setCurrentOrgId(stored!); else if(ms[0]){setCurrentOrgId(ms[0].organization_id);localStorage.setItem('bizledger_active_org',ms[0].organization_id);}
      else setCurrentOrgId('');
    }else{setMemberships([]);setCurrentOrgId('');localStorage.removeItem('bizledger_active_org');}
    setLoading(false);
  }
  useEffect(()=>{load();const{data}=supabase.auth.onAuthStateChange(()=>load());return()=>data.subscription.unsubscribe()},[]);
  function switchOrganization(id:string){if(!memberships.some(m=>m.organization_id===id))return;setCurrentOrgId(id);localStorage.setItem('bizledger_active_org',id);}
  async function signOut(){await supabase.auth.signOut();setSession(null);setMemberships([]);setCurrentOrgId('');localStorage.removeItem('bizledger_active_org');}
  if(loading)return <div className="loading">Loading BizLedger…</div>;
  const membership=memberships.find(m=>m.organization_id===currentOrgId);
  return <Routes><Route path="/reset-password" element={<ResetPassword/>}/><Route path="/invite/:token" element={<InviteRoute session={session}/>}/><Route path="/login" element={session?<Navigate to="/"/>:<Auth mode="login"/>}/><Route path="/signup" element={session?<Navigate to="/"/>:<Auth mode="signup"/>}/>{session?<Route path="*" element={membership?<Shell membership={membership} memberships={memberships} onOrganizationChange={switchOrganization} onSignOut={signOut}><Routes>
    <Route path="/" element={<Dashboard membership={membership}/>}/>
    <Route path="/contacts" element={<Contacts organizationId={membership.organization_id}/>}/>
    <Route path="/products" element={<Products organizationId={membership.organization_id}/>}/>
    <Route path="/sales" element={<Sales membership={membership}/>}/>
    <Route path="/purchases" element={<Purchases organizationId={membership.organization_id}/>}/>
    <Route path="/expenses" element={<Expenses organizationId={membership.organization_id}/>}/>
    <Route path="/inventory" element={<Inventory membership={membership}/>}/>
    <Route path="/production" element={<Production organizationId={membership.organization_id}/>}/>
    <Route path="/loans" element={<Loans organizationId={membership.organization_id}/>}/>
    <Route path="/withholding" element={<Withholding organizationId={membership.organization_id}/>}/>
    <Route path="/reports" element={<Reports organizationId={membership.organization_id}/>}/>
    <Route path="/documents" element={<Documents organizationId={membership.organization_id}/>}/>
    <Route path="/billing" element={<Billing organizationId={membership.organization_id}/>}/>
    <Route path="/team" element={<Team organizationId={membership.organization_id}/>}/>
    <Route path="/audit" element={<AuditLog organizationId={membership.organization_id}/>}/>
    <Route path="/migration" element={<MigrationCenter membership={membership}/>}/>
    <Route path="/migration/financial" element={<FinancialMigration membership={membership}/>}/>
    <Route path="/migration/reconciliation" element={<MigrationReconciliation membership={membership}/>}/>
    <Route path="/migration/cutover" element={<MigrationCutover membership={membership}/>}/>
    <Route path="/integrity" element={<Integrity membership={membership}/>}/>
    <Route path="/reliability" element={<Reliability membership={membership}/>}/>
    <Route path="/accounting-workflow" element={<AccountingWorkflow membership={membership}/>}/>
    <Route path="/operations" element={<ProductionOps membership={membership}/>}/>
    <Route path="/settings" element={<Settings organizationId={membership.organization_id}/>}/>
    <Route path="*" element={<Navigate to="/"/>}/>
  </Routes></Shell>:<Onboarding onCreated={load}/>} />:<Route path="*" element={<Navigate to="/login" replace/>}/>}</Routes>
}
export default function Root(){return <BrowserRouter><App/><ToastHost/></BrowserRouter>}
