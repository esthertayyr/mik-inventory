import {useCallback,useEffect,useState} from 'react';
import {Linking,Platform,Pressable,View} from 'react-native';
import {Text} from '@/src/components/AppTypography';
import {supabase} from '@/src/lib/supabase';

type TestOrder={id:string;paypal_order_id:string;amount:number;currency:string;status:string;email_id:string|null;email_error:string|null;created_at:string;items:Array<{code:string;title:string}>};
export function ViaeSandboxOrders({businessId}:{businessId:string}){
 const [orders,setOrders]=useState<TestOrder[]>([]),[open,setOpen]=useState(false),[error,setError]=useState('');
 const load=useCallback(async()=>{const r=await supabase.from('viae_sandbox_orders').select('id,paypal_order_id,amount,currency,status,email_id,email_error,created_at,items').eq('business_id',businessId).order('created_at',{ascending:false}).limit(20);if(r.error)setError(r.error.message);else{setOrders((r.data||[]) as TestOrder[]);setError('');}},[businessId]);
 useEffect(()=>{void load();},[load]);
 async function openTest(){setError('');const r=await supabase.functions.invoke('viae-sandbox-checkout',{body:{action:'session'}});if(r.error||!r.data?.access){setError(r.error?.message||r.data?.error||'Could not open payment test');return;}const url='https://viaeph.com/viae/studio/payment-test#test='+encodeURIComponent(r.data.access);if(Platform.OS==='web')window.location.assign(url);else await Linking.openURL(url);}
 return <View style={{padding:16,borderWidth:1,borderColor:'#eadde0',borderRadius:10,gap:10}}>
  <Pressable onPress={()=>{setOpen(!open);void load();}} accessibilityRole="button"><Text style={{fontWeight:'700'}}>Payment tests · {orders.length} {open?'−':'+'}</Text><Text style={{fontSize:13,color:'#71646a'}}>Sandbox only. Excluded from sales and reports.</Text></Pressable>
  <Pressable onPress={()=>void openTest()} accessibilityRole="button"><Text style={{fontWeight:'700',color:'#650f1c'}}>Open website payment test →</Text></Pressable>
  {error?<Text>{error}</Text>:null}
  {open&&<>{orders.length===0?<Text>No test orders yet.</Text>:orders.map(o=><View key={o.id} style={{borderTopWidth:1,borderColor:'#eadde0',paddingTop:10,gap:4}}><Text style={{fontWeight:'700'}}>{o.items.map(i=>i.code+' / '+i.title).join(', ')}</Text><Text>{o.currency} {Number(o.amount).toFixed(2)} · {o.status}</Text><Text selectable>PayPal {o.paypal_order_id}</Text><Text>{o.email_id?'Email accepted by provider':o.email_error||'No delivery email yet'}</Text><Text style={{fontSize:12}}>{new Date(o.created_at).toLocaleString()}</Text></View>)}</>}
 </View>;
}
