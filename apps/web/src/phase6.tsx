
import React,{useEffect,useState} from 'react';
import {supabase} from './lib/supabase';
import {toast} from './phase3';

function PageTitle({title,subtitle}:{title:string;subtitle?:string}){return <div className="page-heading"><div><h1>{title}</h1>{subtitle&&<p className="muted">{subtitle}</p>}</div></div>}
function Status({value}:{value:string}){return <span className={`status ${value.toLowerCase()}`}>{value.replaceAll('_',' ')}</span>}

type Member={id:string;user_id:string;status:string;role_id:string|null;profiles:{full_name:string|null;phone:string|null}[]|null};
type Role={id:string;name:string;description:string|null;is_system:boolean};

export function Team({organizationId}:{organizationId:string}){
 const [members,setMembers]=useState<Member[]>([]);
 const [roles,setRoles]=useState<Role[]>([]);
 const [org,setOrg]=useState('');
 const [email,setEmail]=useState('');
 const [role,setRole]=useState('');
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);

 async function load(){
  setError('');
  const org=organizationId;
  if(!org)return setError('No active organization found.');
  setOrg(org);
  const [ms,rs]=await Promise.all([
   supabase.from('organization_members').select('id,user_id,status,role_id,profiles(full_name,phone)').eq('organization_id',org).order('joined_at'),
   supabase.from('roles').select('id,name,description,is_system').eq('organization_id',org).order('name')
  ]);
  if(ms.error||rs.error)return setError(ms.error?.message||rs.error?.message||'Could not load team.');
  setMembers(ms.data||[]);
  setRoles((rs.data||[]) as Role[]);
  if(!role&&rs.data?.[0])setRole(rs.data[0].id);
 }

 useEffect(()=>{load()},[organizationId]);

 async function invite(e:React.FormEvent){
  e.preventDefault();
  if(!org||!role||!email.trim())return;

  setBusy(true);
  setError('');

  try{
   const inviteEmail=email.trim().toLowerCase();

   const {data,error:createError}=await supabase.rpc('create_invitation',{
    p_org:org,
    p_email:inviteEmail,
    p_role_id:role,
    p_expires_days:7
   });

   if(createError)throw createError;

   const token=(data as any)?.token;
   if(!token)throw new Error('Invitation created, but no invitation token was returned.');

   const link=`${window.location.origin}/invite/${token}`;

   const {error:emailError}=await supabase.functions.invoke('send-invitation-email',{
    body:{
     organizationId:org,
     email:inviteEmail,
     token,
     invitationUrl:link
    }
   });

   if(emailError){
    try{
     await navigator.clipboard.writeText(link);
     setError(`Invitation created, but email was not sent: ${emailError.message}. Invitation link copied to clipboard.`);
    }catch{
     setError(`Invitation created, but email was not sent: ${emailError.message}. Please contact support for the invitation link.`);
    }
   }else{
    toast('Invitation created and email sent successfully.');
   }

   setEmail('');
   await load();
  }catch(err){
   setError(err instanceof Error?err.message:'Could not create invitation.');
  }finally{
   setBusy(false);
  }
 }

 async function status(id:string,next:'ACTIVE'|'SUSPENDED'|'REMOVED'){
  setBusy(true);
  const {error}=await supabase.rpc('set_member_status',{p_org:org,p_member:id,p_status:next});
  setBusy(false);
  if(error)setError(error.message);
  else{toast(`Member ${next.toLowerCase()}.`);load();}
 }

 async function changeRole(id:string,next:string){
  setBusy(true);
  const {error}=await supabase.rpc('change_member_role',{p_org:org,p_member:id,p_role:next});
  setBusy(false);
  if(error)setError(error.message);
  else{toast('Member role updated.');load();}
 }

 return <>
  <PageTitle title="Team" subtitle="Manage organization members, roles and invitations."/>
  {error&&<div className="error">{error}</div>}
  <section className="card panel">
   <h2>Invite a team member</h2>
   <p className="muted">Invite a team member by email. Invitations expire after seven days.</p>
   <form className="grid2" onSubmit={invite}>
    <label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
    <label>Role<select value={role} onChange={e=>setRole(e.target.value)} required>{roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
    <button disabled={busy}>{busy?'Sending…':'Send invitation'}</button>
   </form>
  </section>

  <section className="card table-wrap">
   <table>
    <thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
    <tbody>
     {members.map(m=><tr key={m.id}>
      <td>{m.profiles?.[0]?.full_name||m.user_id.slice(0,8)+'…'}</td>
      <td><select value={m.role_id||''} disabled={busy} onChange={e=>changeRole(m.id,e.target.value)}>{roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></td>
      <td><Status value={m.status}/></td>
      <td className="actions">{m.status==='ACTIVE'?<button className="danger" disabled={busy} onClick={()=>status(m.id,'SUSPENDED')}>Suspend</button>:<button disabled={busy} onClick={()=>status(m.id,'ACTIVE')}>Activate</button>}</td>
     </tr>)}
    </tbody>
   </table>
  </section>

  <section className="card panel">
   <h2>Roles</h2>
   <div className="two-col">
    {roles.map(r=><div key={r.id} className="notice"><strong>{r.name}</strong><p className="muted">{r.description||'Organization role'}</p>{r.is_system&&<small>System role</small>}</div>)}
   </div>
  </section>
 </>;
}

export function AuditLog({organizationId}:{organizationId:string}){
 const[rows,setRows]=useState<any[]>([]);
 const[error,setError]=useState('');

 useEffect(()=>{
  (async()=>{
   if(!organizationId)return;
   const {data,error}=await supabase.from('audit_logs').select('id,created_at,action,entity_type,entity_id,metadata').eq('organization_id',organizationId).order('created_at',{ascending:false}).limit(100);
   if(error)setError(error.message);
   else setRows(data||[]);
  })();
 },[organizationId]);

 return <>
  <PageTitle title="Audit log" subtitle="Recent organization activity and administrative events."/>
  {error&&<div className="error">{error}</div>}
  <section className="card table-wrap">
   <table>
    <thead><tr><th>Date</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
    <tbody>{rows.map(r=><tr key={r.id}><td>{new Date(r.created_at).toLocaleString()}</td><td>{r.action}</td><td>{r.entity_type}</td><td><code>{JSON.stringify(r.metadata||{})}</code></td></tr>)}</tbody>
   </table>
   {!rows.length&&<div className="empty">No audit events yet.</div>}
  </section>
 </>;
}

export function InvitationAcceptance({token,onAccepted}:{token:string;onAccepted:()=>void}){
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [done,setDone]=useState(false);

 async function accept(){
  setBusy(true);
  setError('');
  const {data,error}=await supabase.rpc('redeem_invitation',{p_token:token});
  setBusy(false);
  if(error)return setError(error.message);
  setDone(true);
  toast('Invitation accepted. Welcome to the organization.');
  setTimeout(onAccepted,300);
 }

 useEffect(()=>{
  supabase.auth.getSession().then(({data})=>{
   if(!data.session)setError('Please sign in with the email address that received this invitation.');
  });
 },[]);

 return <main className="auth-shell">
  <div className="card auth-card">
   <div className="brand">Biz<span>Ledger</span></div>
   <h1>Join organization</h1>
   {done?<><p>Your invitation has been accepted.</p><button onClick={onAccepted}>Continue</button></>:<>
    <p className="muted">Accept this BizLedger organization invitation using the matching account.</p>
    {error&&<div className="error">{error}</div>}
    <button disabled={busy} onClick={accept}>{busy?'Accepting…':'Accept invitation'}</button>
   </>}
  </div>
 </main>;
}
