export const VIAE_BUSINESS='3fe4c82d-a659-406b-b290-32d8a49f2bdf';
export const VIAE_EMAIL='viaeph@gmail.com';
export const enc=(bytes:Uint8Array)=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');};
const decode=(s:string)=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
export async function seal(value:string,keyText:string){const key=await crypto.subtle.importKey('raw',decode(keyText),'AES-GCM',false,['encrypt']);const iv=crypto.getRandomValues(new Uint8Array(12));return enc(iv)+'.'+enc(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(value))));}
async function unseal(value:string,keyText:string){const [iv,cipher]=value.split('.');const key=await crypto.subtle.importKey('raw',decode(keyText),'AES-GCM',false,['decrypt']);return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv)},key,decode(cipher)));}
export async function gmailAccess(admin:any){
 const connection=await admin.from('viae_gmail_connections').select('encrypted_refresh_token').eq('business_id',VIAE_BUSINESS).maybeSingle();
 if(connection.error||!connection.data)throw new Error('Connect VIAE Gmail in MIK first.');
 const key=await admin.rpc('viae_google_drive_encryption_key');if(key.error||!key.data)throw new Error('Private email token storage is unavailable.');
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:Deno.env.get('GOOGLE_CLIENT_ID')!,client_secret:Deno.env.get('GOOGLE_CLIENT_SECRET')!,refresh_token:await unseal(connection.data.encrypted_refresh_token,key.data),grant_type:'refresh_token'})});
 const result=await response.json();if(!response.ok||!result.access_token){await admin.from('viae_gmail_connections').update({last_error:'Google access expired or was revoked. Reconnect Gmail.'}).eq('business_id',VIAE_BUSINESS);throw new Error('Google access expired or was revoked. Reconnect Gmail in MIK.');}return result.access_token;
}
type Mail={to:string[];subject:string;text:string;attachments?:Array<{filename:string;content:string}>};
export async function sendViaeGmail(admin:any,mail:Mail){
 if(!mail.to.length||mail.to.some(x=>!/^\S+@[^\s@]+\.[^\s@]+$/.test(x)||/[\r\n<>]/.test(x)))throw new Error('Invalid delivery email.');
 const token=await gmailAccess(admin),boundary='viae_'+crypto.randomUUID();
 const base64=(s:string)=>{let v='';for(const b of new TextEncoder().encode(s))v+=String.fromCharCode(b);return btoa(v);};
 const folded=(s:string)=>s.match(/.{1,76}/g)?.join('\r\n')||'';
 const lines=['From: VIAE <'+VIAE_EMAIL+'>','To: '+mail.to.join(', '),'Subject: =?UTF-8?B?'+base64(mail.subject)+'?=','MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="'+boundary+'"','','--'+boundary,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',folded(base64(mail.text))];
 for(const a of mail.attachments||[]){const name=a.filename.replace(/[\r\n"\\]/g,'_');lines.push('--'+boundary,'Content-Type: application/octet-stream; name="'+name+'"','Content-Disposition: attachment; filename="'+name+'"','Content-Transfer-Encoding: base64','',folded(a.content));}
 lines.push('--'+boundary+'--','');
 const response=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({raw:enc(new TextEncoder().encode(lines.join('\r\n')))})});
 const result=await response.json();
 if(!response.ok){const message=String(result.error?.message||'Gmail could not send this message');await admin.from('viae_gmail_connections').update({last_error:message.slice(0,300)}).eq('business_id',VIAE_BUSINESS);throw new Error(message);}
 await admin.from('viae_gmail_connections').update({last_error:null,last_sent_at:new Date().toISOString()}).eq('business_id',VIAE_BUSINESS);
 return {id:result.id};
}
