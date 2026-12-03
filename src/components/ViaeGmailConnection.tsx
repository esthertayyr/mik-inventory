import {useCallback,useEffect,useState} from 'react';
import {Linking,Platform,Pressable,View} from 'react-native';
import {Text} from '@/src/components/AppTypography';
import {supabase} from '@/src/lib/supabase';
type Connection={connected:boolean;google_email?:string;last_error?:string;last_sent_at?:string};
export function ViaeGmailConnection(){
 const [connection,setConnection]=useState<Connection|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const call=async(action:string)=>{const r=await supabase.functions.invoke('viae-gmail-connector',{body:{action}});if(r.error){let detail=r.error.message;try{detail=(await r.error.context?.json())?.error||detail;}catch{}throw new Error(detail);}if(r.data?.error)throw new Error(r.data.error);return r.data;};
 const load=useCallback(async()=>{try{setConnection(await call('status'));}catch(e){setMessage(e instanceof Error?e.message:'Could not check email.');}},[]);
 useEffect(()=>{void load();},[load]);
 async function act(action:'start'|'test'){setBusy(true);setMessage('');try{const r=await call(action);if(action==='start'){if(Platform.OS==='web')window.location.assign(r.authUrl);else await Linking.openURL(r.authUrl);}else{setMessage('Test email sent to viaeph@gmail.com. Check the inbox.');await load();}}catch(e){setMessage(e instanceof Error?e.message:'Gmail request failed.');}finally{setBusy(false);}}
 return <View style={{padding:16,borderWidth:1,borderColor:'#eadde0',borderRadius:10,gap:10}}><Text style={{fontWeight:'700'}}>Order emails</Text><Text>{connection?.connected?'Connected · '+connection.google_email:'Connect viaeph@gmail.com to send order files and enquiry notifications.'}</Text>{connection?.last_error?<Text>{connection.last_error}</Text>:null}<View style={{flexDirection:'row',flexWrap:'wrap',gap:18}}><Pressable disabled={busy} accessibilityRole="button" onPress={()=>void act('start')}><Text style={{fontWeight:'700',color:'#650f1c'}}>{busy?'Please wait…':connection?.connected?'Reconnect Gmail':'Connect Gmail'}</Text></Pressable>{connection?.connected?<Pressable disabled={busy} accessibilityRole="button" onPress={()=>void act('test')}><Text style={{fontWeight:'700',color:'#650f1c'}}>Send test email</Text></Pressable>:null}<Pressable disabled={busy} accessibilityRole="button" onPress={()=>void load()}><Text>Refresh</Text></Pressable></View>{message?<Text accessibilityLiveRegion="polite">{message}</Text>:null}</View>;
}
