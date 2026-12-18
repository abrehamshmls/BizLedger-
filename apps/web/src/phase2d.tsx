import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { DateField } from './phase3';

const money2=(n:number)=>`ETB ${Number(n||0).toLocaleString('en-ET',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const today2=()=>new Date().toISOString().slice(0,10);
export function Production({organizationId}:{organizationId:string}){const[batches,setBatches]=useState<any[]>([]);const[products,setProducts]=useState<any[]>([]);const[open,setOpen]=useState(false);const[error,setError]=useState('');const[form,setForm]=useState({number:'',date:today2(),input:'',inqty:'',output:'',outqty:'',output2:'',outqty2:'',notes:''});async function load(){const[b,p]=await Promise.all([supabase.from('production_batches').select('*').eq('organization_id',organizationId).order('production_date',{ascending:false}),supabase.from('products').select('*').eq('organization_id',organizationId).eq('active',true).order('name')]);if(b.error||p.error)setError((b.error||p.error)!.message);setBatches(b.data||[]);setProducts(p.data||[])}useEffect(()=>{load()},[organizationId]);async function save(e:React.FormEvent){e.preventDefault();const{data:b,error:be}=await supabase.from('production_batches').insert({organization_id:organizationId,batch_number:form.number,production_date:form.date,status:'DRAFT',notes:form.notes||null}).select().single();if(be)return setError(be.message);const lines=[{product_id:form.input,line_type:'INPUT',quantity:Number(form.inqty)},{product_id:form.output,line_type:'OUTPUT',quantity:Number(form.outqty)}];if(form.output2&&Number(form.outqty2)>0)lines.push({product_id:form.output2,line_type:'OUTPUT',quantity:Number(form.outqty2)});const{error:pe}=await supabase.rpc('post_production_batch',{p_batch_id:b.id,p_lines:lines});if(pe){await supabase.from('production_batches').delete().eq('id',b.id);return setError(pe.message)}setOpen(false);load()}return <><PageTitleX title="Production" subtitle="Convert stocked inputs into one or more finished outputs." action={<button onClick={()=>{setForm(f=>({...f,number:`BATCH-${Date.now().toString().slice(-6)}`}));setOpen(true)}}>+ New batch</button>}/>{error&&<div className="error">{error}</div>}<div className="card table-wrap"><table><thead><tr><th>Batch</th><th>Date</th><th>Status</th><th>Notes</th></tr></thead><tbody>{batches.map(b=><tr key={b.id}><td>{b.batch_number}</td><td>{b.production_date}</td><td><StatusX value={b.status}/></td><td>{b.notes||'—'}</td></tr>)}</tbody></table>{!batches.length&&<EmptyX text="No production batches yet."/>}</div>{open&&<ModalX title="New production batch" onClose={()=>setOpen(false)}><form onSubmit={save}><div className="grid2"><label>Batch number<input value={form.number} onChange={e=>setForm({...form,number:e.target.value})} required/></label><label>Date<DateField value={form.date} onChange={value=>setForm({...form,date:value})} required/></label></div><div className="grid2"><label>Input<select value={form.input} onChange={e=>setForm({...form,input:e.target.value})} required><option value="">Select input</option>{products.filter(p=>p.can_be_production_input&&p.track_inventory).map(p=><option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}</select></label><label>Input quantity<input type="number" min="0.000001" step="0.000001" value={form.inqty} onChange={e=>setForm({...form,inqty:e.target.value})} required/></label></div><div className="grid2"><label>Output<select value={form.output} onChange={e=>setForm({...form,output:e.target.value})} required><option value="">Select output</option>{products.filter(p=>p.can_be_production_output&&p.track_inventory).map(p=><option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}</select></label><label>Output quantity<input type="number" min="0.000001" step="0.000001" value={form.outqty} onChange={e=>setForm({...form,outqty:e.target.value})} required/></label></div><div className="grid2"><label>Second output<select value={form.output2} onChange={e=>setForm({...form,output2:e.target.value})}><option value="">None</option>{products.filter(p=>p.can_be_production_output&&p.track_inventory).map(p=><option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}</select></label><label>Second quantity<input type="number" min="0" step="0.000001" value={form.outqty2} onChange={e=>setForm({...form,outqty2:e.target.value})}/></label></div><label>Notes<textarea value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label><button>Post production</button></form></ModalX>}</>}

export function Loans({organizationId}:{organizationId:string}){
  const[loans,setLoans]=useState<any[]>([]);
  const[accounts,setAccounts]=useState<any[]>([]);
  const[open,setOpen]=useState(false);
  const[disburse,setDisburse]=useState<any|null>(null);
  const[pay,setPay]=useState<any|null>(null);
  const[error,setError]=useState('');
  const[busy,setBusy]=useState(false);
  const[form,setForm]=useState({
    number:'',
    date:today2(),
    principal:'',
    rate:'0',
    notes:'',
    account:'',
    reference:''
  });

  async function load(){
    const[l,a]=await Promise.all([
      supabase.from('loans')
        .select('*,contacts(name)')
        .eq('organization_id',organizationId)
        .order('start_date',{ascending:false}),
      supabase.from('accounts')
        .select('*')
        .eq('organization_id',organizationId)
        .in('type',['CASH','BANK'])
        .eq('active',true)
        .order('code')
    ]);
    if(l.error||a.error)setError((l.error||a.error)!.message);
    setLoans(l.data||[]);
    setAccounts(a.data||[]);
  }

  useEffect(()=>{load()},[organizationId]);

  function resetForm(){
    setForm({
      number:'',
      date:today2(),
      principal:'',
      rate:'0',
      notes:'',
      account:accounts[0]?.id||'',
      reference:''
    });
  }

  async function save(e:React.FormEvent){
    e.preventDefault();
    setError('');
    setBusy(true);

    try{
      const{error}=await supabase.from('loans').insert({
        organization_id:organizationId,
        loan_number:form.number,
        start_date:form.date,
        principal_amount:Number(form.principal),
        interest_rate:Number(form.rate),
        status:'DRAFT',
        notes:form.notes||null
      });

      if(error)throw error;

      setOpen(false);
      resetForm();
      await load();
    }catch(err:any){
      setError(err.message||'Could not create loan.');
    }finally{
      setBusy(false);
    }
  }

  async function recordDisbursement(e:React.FormEvent){
    e.preventDefault();
    if(!disburse)return;
    setError('');
    setBusy(true);

    try{
      const{error}=await supabase.rpc('record_loan_disbursement',{
        p_loan_id:disburse.id,
        p_account_id:form.account,
        p_disbursement_date:form.date,
        p_amount:Number(form.principal),
        p_reference:form.reference||null,
        p_notes:form.notes||null,
        p_operation_key:crypto.randomUUID()
      });

      if(error)throw error;

      setDisburse(null);
      resetForm();
      await load();
    }catch(err:any){
      setError(err.message||'Could not record disbursement.');
    }finally{
      setBusy(false);
    }
  }

  async function record(e:React.FormEvent){
    e.preventDefault();
    if(!pay)return;
    setError('');
    setBusy(true);

    try{
      const{error}=await supabase.rpc('record_loan_payment_idempotent',{
        p_loan_id:pay.id,
        p_account_id:form.account,
        p_date:form.date,
        p_principal:Number(form.principal),
        p_interest:Number(form.rate),
        p_operation_key:crypto.randomUUID(),
        p_reference:form.reference||null,
        p_notes:form.notes||null
      });

      if(error)throw error;

      setPay(null);
      resetForm();
      await load();
    }catch(err:any){
      setError(err.message||'Could not record repayment.');
    }finally{
      setBusy(false);
    }
  }

  return <>
    <PageTitleX
      title="Loans"
      subtitle="Manage loan approvals, disbursements, principal repayments and interest."
      action={<button onClick={()=>{resetForm();setOpen(true)}}>+ New loan</button>}
    />

    {error&&<div className="error">{error}</div>}

    <div className="card table-wrap">
      <table>
        <thead>
          <tr>
            <th>Loan</th>
            <th>Date</th>
            <th>Approved principal</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {loans.map(l=><tr key={l.id}>
            <td>{l.loan_number}</td>
            <td>{l.start_date}</td>
            <td>{money2(l.approved_amount??l.principal_amount)}</td>
            <td><StatusX value={l.status}/></td>
            <td>
              {(l.status==='DRAFT'||l.status==='ACTIVE')&&
                <button className="small" onClick={()=>{
                  resetForm();
                  setDisburse(l);
                }}>Disburse</button>
              }
              {l.status==='ACTIVE'&&
                <button className="small" onClick={()=>{
                  resetForm();
                  setPay(l);
                }}>Repay</button>
              }
            </td>
          </tr>)}
        </tbody>
      </table>
      {!loans.length&&<EmptyX text="No loans yet."/>}
    </div>

    {open&&
      <ModalX title="Create loan" onClose={()=>setOpen(false)}>
        <form onSubmit={save}>
          <label>Loan number
            <input value={form.number}
              onChange={e=>setForm({...form,number:e.target.value})}
              required/>
          </label>
          <label>Start date
            <DateField value={form.date}
              onChange={value=>setForm({...form,date:value})}
              required/>
          </label>
          <label>Approved principal (ETB)
            <input type="number" min="0.01" step="0.01"
              value={form.principal}
              onChange={e=>setForm({...form,principal:e.target.value})}
              required/>
          </label>
          <label>Interest rate %
            <input type="number" min="0" step="0.01"
              value={form.rate}
              onChange={e=>setForm({...form,rate:e.target.value})}/>
          </label>
          <label>Notes
            <input value={form.notes}
              onChange={e=>setForm({...form,notes:e.target.value})}/>
          </label>
          <button disabled={busy}>{busy?'Saving...':'Create loan'}</button>
        </form>
      </ModalX>
    }

    {disburse&&
      <ModalX title={`Disburse loan ${disburse.loan_number}`}
        onClose={()=>setDisburse(null)}>
        <form onSubmit={recordDisbursement}>
          <label>Disbursement date
            <DateField value={form.date}
              onChange={value=>setForm({...form,date:value})}
              required/>
          </label>
          <label>Disbursement amount (ETB)
            <input type="number" min="0.01" step="0.01"
              value={form.principal}
              onChange={e=>setForm({...form,principal:e.target.value})}
              required/>
          </label>
          <label>Receive into
            <select value={form.account}
              onChange={e=>setForm({...form,account:e.target.value})}
              required>
              <option value="">Select account</option>
              {accounts.map(a=><option key={a.id} value={a.id}>
                {a.code} — {a.name}
              </option>)}
            </select>
          </label>
          <label>Reference
            <input value={form.reference}
              onChange={e=>setForm({...form,reference:e.target.value})}/>
          </label>
          <label>Notes
            <input value={form.notes}
              onChange={e=>setForm({...form,notes:e.target.value})}/>
          </label>
          <button disabled={busy}>{busy?'Posting...':'Record disbursement'}</button>
        </form>
      </ModalX>
    }

    {pay&&
      <ModalX title={`Repay loan ${pay.loan_number}`}
        onClose={()=>setPay(null)}>
        <form onSubmit={record}>
          <label>Payment date
            <DateField value={form.date}
              onChange={value=>setForm({...form,date:value})}
              required/>
          </label>
          <label>Principal repayment (ETB)
            <input type="number" min="0" step="0.01"
              value={form.principal}
              onChange={e=>setForm({...form,principal:e.target.value})}
              required/>
          </label>
          <label>Interest expense (ETB)
            <input type="number" min="0" step="0.01"
              value={form.rate}
              onChange={e=>setForm({...form,rate:e.target.value})}
              required/>
          </label>
          <label>Pay from
            <select value={form.account}
              onChange={e=>setForm({...form,account:e.target.value})}
              required>
              <option value="">Select account</option>
              {accounts.map(a=><option key={a.id} value={a.id}>
                {a.code} — {a.name}
              </option>)}
            </select>
          </label>
          <label>Reference
            <input value={form.reference}
              onChange={e=>setForm({...form,reference:e.target.value})}/>
          </label>
          <label>Notes
            <input value={form.notes}
              onChange={e=>setForm({...form,notes:e.target.value})}/>
          </label>
          <button disabled={busy}>{busy?'Posting...':'Record repayment'}</button>
        </form>
      </ModalX>
    }
  </>;
}

export function Withholding({organizationId}:{organizationId:string}){const[received,setReceived]=useState<any[]>([]);const[collected,setCollected]=useState<any[]>([]);const[remit,setRemit]=useState<any[]>([]);const[accounts,setAccounts]=useState<any[]>([]);const[tab,setTab]=useState<'received'|'collected'|'remit'>('received');const[open,setOpen]=useState(false);const[error,setError]=useState('');const[form,setForm]=useState({date:today2(),gross:'',rate:'3',reference:'',certificate:'',amount:'',account:''});async function load(){const[r,c,m,a]=await Promise.all([supabase.from('withholding_received').select('*').eq('organization_id',organizationId).order('receipt_date',{ascending:false}),supabase.from('withholding_collected').select('*').eq('organization_id',organizationId).order('collection_date',{ascending:false}),supabase.from('withholding_remittances').select('*').eq('organization_id',organizationId).order('remittance_date',{ascending:false}),supabase.from('accounts').select('*').eq('organization_id',organizationId).in('type',['CASH','BANK']).eq('active',true)]);if(r.error||c.error||m.error||a.error)setError((r.error||c.error||m.error||a.error)!.message);setReceived(r.data||[]);setCollected(c.data||[]);setRemit(m.data||[]);setAccounts(a.data||[])}useEffect(()=>{load()},[organizationId]);const wh=Number(form.gross||0)*Number(form.rate||0)/100;async function save(e:React.FormEvent){e.preventDefault();if(tab==='received'){const{error}=await supabase.from('withholding_received').insert({organization_id:organizationId,receipt_date:form.date,gross_amount:Number(form.gross),rate:Number(form.rate),withheld_amount:wh,net_amount:Number(form.gross)-wh,reference:form.reference||null,certificate_number:form.certificate||null});if(error)setError(error.message)}else if(tab==='collected'){const{error}=await supabase.from('withholding_collected').insert({organization_id:organizationId,collection_date:form.date,gross_amount:Number(form.gross),rate:Number(form.rate),withheld_amount:wh,reference:form.reference||null});if(error)setError(error.message)}else{const{error}=await supabase.rpc('record_withholding_remittance',{p_org:organizationId,p_date:form.date,p_amount:Number(form.amount),p_account_id:form.account,p_reference:form.reference||null});if(error)setError(error.message)}load();setOpen(false)}return <><PageTitleX title="Withholding" subtitle="Maintain received, collected and remitted withholding records." action={<button onClick={()=>setOpen(true)}>+ New {tab}</button>}/>{error&&<div className="error">{error}</div>}<div className="tabs"><button className={tab==='received'?'active':''} onClick={()=>setTab('received')}>Received</button><button className={tab==='collected'?'active':''} onClick={()=>setTab('collected')}>Collected</button><button className={tab==='remit'?'active':''} onClick={()=>setTab('remit')}>Remittances</button></div><div className="card table-wrap"><table><thead><tr><th>Date</th><th>Gross/Amount</th><th>Rate</th><th>Withheld</th><th>Reference</th></tr></thead><tbody>{(tab==='received'?received:tab==='collected'?collected:remit).map(r=><tr key={r.id}><td>{r.receipt_date||r.collection_date||r.remittance_date}</td><td>{money2(r.gross_amount??r.amount)}</td><td>{r.rate!=null?`${r.rate}%`:'—'}</td><td>{r.withheld_amount!=null?money2(r.withheld_amount):'—'}</td><td>{r.reference||'—'}</td></tr>)}</tbody></table></div>{open&&<ModalX title={`New ${tab}`} onClose={()=>setOpen(false)}><form onSubmit={save}><label>Date<DateField value={form.date} onChange={value=>setForm({...form,date:value})}/></label>{tab==='remit'?<><label>Amount<input type="number" min="0.01" step="0.01" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} required/></label><label>Pay from<select value={form.account} onChange={e=>setForm({...form,account:e.target.value})} required><option value="">Select account</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label></>:<><label>Gross amount<input type="number" min="0.01" step="0.01" value={form.gross} onChange={e=>setForm({...form,gross:e.target.value})} required/></label><label>Rate %<input type="number" min="0" step="0.01" value={form.rate} onChange={e=>setForm({...form,rate:e.target.value})}/></label><div className="total-box"><span>Withheld</span><strong>{money2(wh)}</strong></div>{tab==='received'&&<label>Certificate number<input value={form.certificate} onChange={e=>setForm({...form,certificate:e.target.value})}/></label>}</>}<label>Reference<input value={form.reference} onChange={e=>setForm({...form,reference:e.target.value})}/></label><button>Save</button></form></ModalX>}</>}

export function Reports(){const[rows,setRows]=useState<any[]>([]);const[error,setError]=useState('');useEffect(()=>{supabase.from('v_account_balances').select('*').order('code').then(({data,error})=>{if(error)setError(error.message);setRows(data||[])})},[]);const totals=rows.reduce((a,r)=>({debit:a.debit+Number(r.debits),credit:a.credit+Number(r.credits)}),{debit:0,credit:0});return <><PageTitleX title="Reports" subtitle="Current account balances and trial-balance control."/>{error&&<div className="error">{error}</div>}<div className="cards two"><MetricX label="Total debits" value={money2(totals.debit)} hint="Posted journals"/><MetricX label="Total credits" value={money2(totals.credit)} hint="Posted journals"/></div><div className="card table-wrap"><table><thead><tr><th>Code</th><th>Account</th><th>Type</th><th>Debits</th><th>Credits</th><th>Balance</th></tr></thead><tbody>{rows.map(r=><tr key={r.account_id}><td>{r.code}</td><td>{r.name}</td><td>{r.type}</td><td>{money2(r.debits)}</td><td>{money2(r.credits)}</td><td>{money2(r.balance)}</td></tr>)}</tbody></table></div></>}

export function Settings({organizationId}:{organizationId:string}){
  const [org,setOrg]=useState<any>(null);
  const [accounts,setAccounts]=useState<any[]>([]);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [creating,setCreating]=useState(false);
  const [editingId,setEditingId]=useState('');
  const [editingName,setEditingName]=useState('');

  const [profile,setProfile]=useState({
    name:'',
    legal_name:'',
    tin:'',
    trade_license:'',
    phone:'',
    email:'',
    address:''
  });

  const [newAccount,setNewAccount]=useState({
    code:'',
    name:'',
    type:'EXPENSE'
  });

  const accountTypes=[
    'CASH','BANK','RECEIVABLE','PAYABLE','INCOME',
    'EXPENSE','INVENTORY','ASSET','LIABILITY','EQUITY','OTHER'
  ];

  async function load(){
    setError('');
    const [o,a]=await Promise.all([
      supabase.from('organizations')
        .select('*')
        .eq('id',organizationId)
        .single(),
      supabase.from('accounts')
        .select('*')
        .eq('organization_id',organizationId)
        .order('code')
    ]);

    if(o.error||a.error){
      setError((o.error||a.error)!.message);
      return;
    }

    setOrg(o.data);
    setAccounts(a.data||[]);
    setProfile({
      name:o.data.name||'',
      legal_name:o.data.legal_name||'',
      tin:o.data.tin||'',
      trade_license:o.data.trade_license||'',
      phone:o.data.phone||'',
      email:o.data.email||'',
      address:o.data.address||''
    });
  }

  useEffect(()=>{
    load();
  },[organizationId]);

  async function saveProfile(e:React.FormEvent){
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');

    const {error}=await supabase.rpc(
      'update_organization_profile',
      {
        p_org:organizationId,
        p_name:profile.name,
        p_legal_name:profile.legal_name||null,
        p_tin:profile.tin||null,
        p_trade_license:profile.trade_license||null,
        p_phone:profile.phone||null,
        p_email:profile.email||null,
        p_address:profile.address||null
      }
    );

    setBusy(false);

    if(error){
      setError(error.message);
      return;
    }

    setMessage('Business profile saved successfully.');
    await load();
  }

  async function addAccount(e:React.FormEvent){
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');

    const {error}=await supabase.rpc('create_custom_account',{
      p_org:organizationId,
      p_code:newAccount.code,
      p_name:newAccount.name,
      p_type:newAccount.type
    });

    setBusy(false);

    if(error){
      setError(error.message);
      return;
    }

    setNewAccount({code:'',name:'',type:'EXPENSE'});
    setCreating(false);
    setMessage('New account created successfully.');
    await load();
  }

  async function saveAccountName(id:string){
    setBusy(true);
    setError('');
    setMessage('');

    const {error}=await supabase.rpc('update_account_name',{
      p_org:organizationId,
      p_account:id,
      p_name:editingName
    });

    setBusy(false);

    if(error){
      setError(error.message);
      return;
    }

    setEditingId('');
    setEditingName('');
    setMessage('Account name updated successfully.');
    await load();
  }

  async function toggleAccount(a:any){
    const next=!a.active;
    if(!window.confirm(
      next
        ? `Activate ${a.code} — ${a.name}?`
        : `Deactivate ${a.code} — ${a.name}?`
    )) return;

    setBusy(true);
    setError('');
    setMessage('');

    const {error}=await supabase.rpc('set_account_active',{
      p_org:organizationId,
      p_account:a.id,
      p_active:next
    });

    setBusy(false);

    if(error){
      setError(error.message);
      return;
    }

    setMessage(next?'Account activated.':'Account deactivated.');
    await load();
  }

  return <>
    <PageTitleX
      title="Settings"
      subtitle="Manage your business profile and chart of accounts."
    />

    {error&&<div className="error">{error}</div>}
    {message&&<div className="success">{message}</div>}

    <section className="card panel">
      <h2>Business profile</h2>
      <p className="muted">
        Update your organization's business information.
      </p>

      <form onSubmit={saveProfile}>
        <div className="grid2">
          <label>
            Business name
            <input
              value={profile.name}
              onChange={e=>setProfile({...profile,name:e.target.value})}
              required
            />
          </label>

          <label>
            Legal name
            <input
              value={profile.legal_name}
              onChange={e=>setProfile({...profile,legal_name:e.target.value})}
            />
          </label>

          <label>
            TIN
            <input
              value={profile.tin}
              onChange={e=>setProfile({...profile,tin:e.target.value})}
            />
          </label>

          <label>
            Trade license
            <input
              value={profile.trade_license}
              onChange={e=>setProfile({...profile,trade_license:e.target.value})}
            />
          </label>

          <label>
            Phone
            <input
              value={profile.phone}
              onChange={e=>setProfile({...profile,phone:e.target.value})}
            />
          </label>

          <label>
            Email
            <input
              type="email"
              value={profile.email}
              onChange={e=>setProfile({...profile,email:e.target.value})}
            />
          </label>
        </div>

        <label>
          Business address
          <textarea
            value={profile.address}
            onChange={e=>setProfile({...profile,address:e.target.value})}
          />
        </label>

        <p className="muted">
          Country: {org?.country_code||'ET'} · Currency: {org?.base_currency||'ETB'}
          (managed separately)
        </p>

        <button type="submit" disabled={busy}>
          {busy?'Saving...':'Save business profile'}
        </button>
      </form>
    </section>

    <section className="card table-wrap">
      <div className="page-heading">
        <div>
          <h2>Chart of accounts</h2>
          <p className="muted">
            Manage account names and custom accounts.
          </p>
        </div>
        <button
          onClick={()=>setCreating(!creating)}
          disabled={busy}
        >
          {creating?'Cancel':'+ Add account'}
        </button>
      </div>

      {creating&&<form onSubmit={addAccount} className="panel">
        <h3>New custom account</h3>

        <div className="grid2">
          <label>
            Account code
            <input
              value={newAccount.code}
              onChange={e=>setNewAccount({...newAccount,code:e.target.value})}
              placeholder="e.g. EXP-001"
              required
            />
          </label>

          <label>
            Account name
            <input
              value={newAccount.name}
              onChange={e=>setNewAccount({...newAccount,name:e.target.value})}
              placeholder="Account name"
              required
            />
          </label>

          <label>
            Account type
            <select
              value={newAccount.type}
              onChange={e=>setNewAccount({...newAccount,type:e.target.value})}
            >
              {accountTypes.map(t=>
                <option key={t} value={t}>{t}</option>
              )}
            </select>
          </label>
        </div>

        <p className="muted">
          Four-digit numeric codes are reserved for system accounts.
        </p>

        <button type="submit" disabled={busy}>
          {busy?'Creating...':'Create account'}
        </button>
      </form>}

      <table>
        <thead>
          <tr>
            <th>Code</th>
            <th>Name</th>
            <th>Type</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>

        <tbody>
          {accounts.map(a=><tr key={a.id}>
            <td>{a.code}</td>

            <td>
              {editingId===a.id
                ? <input
                    value={editingName}
                    onChange={e=>setEditingName(e.target.value)}
                  />
                : a.name}
            </td>

            <td>{a.type}</td>

            <td>
              <StatusX value={a.active?'ACTIVE':'INACTIVE'}/>
            </td>

            <td>
              {editingId===a.id
                ? <>
                    <button
                      className="small"
                      disabled={busy}
                      onClick={()=>saveAccountName(a.id)}
                    >Save</button>
                    <button
                      className="small"
                      onClick={()=>setEditingId('')}
                    >Cancel</button>
                  </>
                : <>
                    <button
                      className="small"
                      disabled={busy}
                      onClick={()=>{
                        setEditingId(a.id);
                        setEditingName(a.name);
                      }}
                    >Edit name</button>

                    <button
                      className="small"
                      disabled={busy}
                      onClick={()=>toggleAccount(a)}
                    >
                      {a.active?'Deactivate':'Activate'}
                    </button>
                  </>}
            </td>
          </tr>)}
        </tbody>
      </table>

      {!accounts.length&&<EmptyX text="No accounts found."/>}

      <p className="muted">
        System account codes and types cannot be changed.
        Accounts with accounting history cannot be deleted.
      </p>
    </section>
  </>;
}
function PageTitleX({title,subtitle,action}:{title:string;subtitle?:string;action?:React.ReactNode}){return <div className="page-heading"><div><h1>{title}</h1>{subtitle&&<p className="muted">{subtitle}</p>}</div>{action}</div>}; function MetricX({label,value,hint}:{label:string;value:string;hint:string}){return <div className="metric"><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>}; function StatusX({value}:{value:string}){return <span className={`status ${value.toLowerCase()}`}>{value.replaceAll('_',' ')}</span>}; function EmptyX({text}:{text:string}){return <div className="empty">{text}</div>}; function ModalX({title,onClose,children}:{title:string;onClose:()=>void;children:React.ReactNode}){return <div className="modal-backdrop"><div className="modal card"><div className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose}>×</button></div>{children}</div></div>}
