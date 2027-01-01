import {useCallback,useEffect,useState,createElement} from 'react';
import {ActivityIndicator,Image,Linking,Modal,Platform,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import {Text,TextInput} from './AppTypography';
import {supabase} from '@/src/lib/supabase';

import {useViaeCatalogueFiles} from '@/src/lib/viaeCatalogueFiles';
import {useViaeGoogleDrive} from '@/src/lib/viaeGoogleDrive';

type DownloadAsset={label:string;file:string;drivePath?:string};
type ProductMedia={url:string;path:string;type:'image'|'video';title?:string;sort_order:number};
type Design={source_metadata:{variant_parent_code?:string;variant_label?:string;private_master_ready?:boolean;serial:string;subsection?:string;zip?:string;generator?:string;generator_url?:string;generator_slug?:string;purchase_fulfilment?:string;shop_url?:string;generator_family?:string;note?:string;downloads?:DownloadAsset[]};display_title:string|null;internal_only:boolean;reference_price_php:number|null;delivery_asset_metadata:Record<string,unknown>;id:string;catalogue_code:string;title:string;category:string;design_count:number|null;preview_url:string|null;media_assets:ProductMedia[];source_present:boolean;digital_enabled:boolean;printed_enabled:boolean;digital_price_php:number|null;printed_price_php:number|null;preparation_days:number|null;website_status:string;synced_at:string};
const isSoldGenerator=(row:Design)=>row.category==='Generator'&&['G002','G003','G004','G005','G006','G007'].includes(row.catalogue_code)&&row.source_metadata.purchase_fulfilment==='member_licence_activation';
const labels:Record<string,string>={Charm:'Charms',Font:'Fonts & Letters',Keycaps:'Keycaps',Keychains:'Keychains',Clickers:'Clicker and Bases',Clicker:'Clicker and Bases','Custom File':'Custom Files','Custom Design':'Custom Files','Full Set':'Complete Sets',Generator:'Generators'};
const detailFields=[['digitalIncludes','Digital purchase includes'],['printedIncludes','Printed by VIAE · What the customer receives'],['includedDesigns','Included designs · One per line'],['fileFormats','Verified file formats'],['dimensions','Dimensions'],['printingNotes','Printing and assembly notes']] as const;
const baseParent=(code:string)=>{const n=/^BAS\d{3}$/.test(code)?Number(code.slice(3)):0;return n>=2&&n<=8?'BAS001':n>=9&&n<=15?'BAS023':n>=16&&n<=22?'BAS024':undefined;};
const price=(value:number|null)=>value?`₱${value.toLocaleString()}`:'Set price';
export function ViaeCatalogueScreen({businessId,onBack,canEdit}:{businessId:string;onBack:()=>void;canEdit:boolean}){
 const [rows,setRows]=useState<Design[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[query,setQuery]=useState(''),[category,setCategory]=useState('All'),[subcategory,setSubcategory]=useState('All'),[selected,setSelected]=useState<Design|null>(null),[removedMedia,setRemovedMedia]=useState<string[]>([]),[showSyncDetails,setShowSyncDetails]=useState(false),[showFileManagement,setShowFileManagement]=useState(false);
 const [digital,setDigital]=useState(''),[printed,setPrinted]=useState(''),[days,setDays]=useState('');
 const load=useCallback(async()=>{setLoading(true);const result=await supabase.from('viae_design_catalogue').select('source_metadata,display_title,internal_only,reference_price_php,delivery_asset_metadata,id,catalogue_code,title,category,design_count,preview_url,media_assets,source_present,digital_enabled,printed_enabled,digital_price_php,printed_price_php,preparation_days,website_status,synced_at').eq('business_id',businessId).eq('internal_only',false).eq('source_present',true).neq('website_status','archived').order('catalogue_code');if(result.error)setMessage(result.error.message);else setRows((result.data??[]).map(row=>({...row,source_metadata:{...row.source_metadata,...(baseParent(row.catalogue_code)?{variant_parent_code:baseParent(row.catalogue_code),variant_label:row.title.split(' - ').pop()}: {})},title:row.display_title||row.title,media_assets:Array.isArray(row.media_assets)?row.media_assets:[]})));setLoading(false);},[businessId]);
 useEffect(()=>{void load();},[load]);
 const files=useViaeCatalogueFiles(canEdit,load,setMessage);
 const drive=useViaeGoogleDrive(canEdit,setMessage);
 async function handleCatalogueFile(asset:DownloadAsset,index:number,saveCopy=false){
  if(!selected)return;
  setBusy(true);
  setMessage('');
  try {
   if(!saveCopy && selected.source_metadata.private_master_ready){
    const url=await files.download(selected.catalogue_code,selected.source_metadata,asset.file,index);
    if(url){if(Platform.OS==='web')window.location.assign(url);else await Linking.openURL(url);}
    return;
   }
   const isMulti=Boolean(selected.source_metadata.downloads?.length);
   const extension=asset.file.split('.').pop()?.toLowerCase()??'';
   const parts=asset.file.split(/[\\/]/);const filename=parts.pop()??'';
   const expectedDrivePath=extension&&['zip','html','3mf','stl'].includes(extension)&&!parts.some(part=>!part||part==='.'||part==='..'||part.includes(':'))
    ?(isMulti?`${selected.catalogue_code}/parts/${index+1}-${filename}`:`${selected.catalogue_code}/download.${extension}`):'';
   const normalizedName=(value:string)=>value.replace(/^\d+-/,'').toLocaleLowerCase();
   const codeFiles=drive.files.filter(file=>file.relative_path.startsWith(`${selected.catalogue_code}/`));
   const exactName=codeFiles.find(file=>normalizedName(file.file_name)===normalizedName(filename));
   const drivePath=asset.drivePath||(drive.fileMap.has(expectedDrivePath)?expectedDrivePath:exactName?.relative_path||(codeFiles.length===1?codeFiles[0].relative_path:''));
   if(!saveCopy&&drivePath&&drive.fileMap.has(drivePath)){
    await drive.download(drivePath);
    setMessage(`${asset.label} downloaded from the VIAE Drive library.`);
    return;
   }
   if(saveCopy){
    await files.savePrivateCopy(selected.catalogue_code,selected.source_metadata,asset.file,index);
    setMessage(`${asset.label} saved privately for the VIAE team.`);
   }else{
    const url=await files.download(selected.catalogue_code,selected.source_metadata,asset.file,index);
    if(url){
     if(Platform.OS==='web'){
      // Linking.openURL can open a new tab and be blocked after the async lookup.
      // Navigate in the current tab so Supabase's signed download response starts reliably.
      window.location.assign(url);
     }else await Linking.openURL(url);
    }
   }
  }catch(error){setMessage((error as Error).message);}finally{setBusy(false);}
 }

 function openDriveFile(asset:DownloadAsset){
  const drivePath=asset.drivePath;
  const file=drivePath?drive.fileMap.get(drivePath):undefined;
  if(!file?.drive_file_id){setMessage('This file is not currently linked in Google Drive.');return;}
  const url=`https://drive.google.com/file/d/${encodeURIComponent(file.drive_file_id)}/view`;
  if(Platform.OS==='web')window.open(url,'_blank','noopener,noreferrer');
  else void Linking.openURL(url);
 }

 function uploadPrivateCatalogueFile(asset:DownloadAsset,index:number){
  if(!selected||!canEdit||Platform.OS!=='web')return;
  const extension=asset.file.split('.').pop()?.toLowerCase()??'';
  const input=document.createElement('input');
  input.type='file';
  input.accept=`.${extension}`;
  input.onchange=async()=>{
   const file=input.files?.[0];
   if(!file)return;
   setBusy(true);setMessage('');
   try{
    await files.saveUploadedCopy(selected.catalogue_code,selected.source_metadata,asset.file,index,file);
    setMessage(`${asset.label} saved as a private MIK copy.`);
   }catch(error){setMessage((error as Error).message);}
   finally{setBusy(false);}
  };
  input.click();
 }

 const open=(row:Design)=>{setSelected({...row,media_assets:row.media_assets?.length?row.media_assets:(row.preview_url?[{url:row.preview_url,path:'',type:'image',sort_order:0}]:[])});setRemovedMedia([]);setDigital((row.internal_only||(row.category==='Generator'&&!isSoldGenerator(row)&&!['G001','C103'].includes(row.catalogue_code))?row.reference_price_php:row.digital_price_php)?.toString()??'');setPrinted(row.printed_price_php?.toString()??'');setDays(row.preparation_days?.toString()??'');setMessage('');};
 async function save(){if(!selected||!canEdit)return;setBusy(true);try{
  const parse=(value:string)=>value.trim()?Number(value):null;
  const d=parse(digital),p=parse(printed),lead=parse(days);
  if((d!==null&&(!Number.isFinite(d)||d<=0))||(p!==null&&(!Number.isFinite(p)||p<=0)))throw new Error('Prices must be positive PHP amounts. Leave blank until ready.');
  if(lead!==null&&(!Number.isInteger(lead)||lead<1||lead>90))throw new Error('Preparation time must be 1–90 days.');
  if(selected.website_status==='published'&&(!selected.preview_url||!selected.source_present||(selected.category!=='Generator'&&!selected.digital_enabled&&!selected.printed_enabled)))throw new Error('Before publishing, add a public preview image and enable a purchase format. Unpriced items are quote-only.');
  const publishedMedia=selected.media_assets??[];
  const nextPreview=publishedMedia.find(media=>media.type==='image')?.url??publishedMedia[0]?.url??null;
  const result=await supabase.from('viae_design_catalogue').update({display_title:selected.title.trim(),digital_enabled:selected.digital_enabled,printed_enabled:selected.printed_enabled,digital_price_php:isSoldGenerator(selected)?d:selected.internal_only||(selected.category==='Generator'&&!isSoldGenerator(selected)&&!['G001','C103'].includes(selected.catalogue_code))?selected.digital_price_php:d,reference_price_php:isSoldGenerator(selected)?d:selected.internal_only||(selected.category==='Generator'&&!isSoldGenerator(selected)&&!['G001','C103'].includes(selected.catalogue_code))?d:selected.reference_price_php,printed_price_php:p,preparation_days:lead,website_status:selected.website_status,preview_url:nextPreview,media_assets:publishedMedia,delivery_asset_metadata:selected.delivery_asset_metadata,updated_at:new Date().toISOString()}).eq('id',selected.id).eq('business_id',businessId).select('id').single();if(result.error)throw result.error;
  if(removedMedia.length)await supabase.storage.from('viae-product-media').remove(removedMedia);
  setSelected(null);setRemovedMedia([]);await load();setMessage('Catalogue item saved.');
 }catch(error){setMessage(error instanceof Error?error.message:String(error));}finally{setBusy(false);}}
 async function importFile(){if(!canEdit||Platform.OS!=='web')return;const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.onchange=async()=>{const file=input.files?.[0];if(!file)return;setBusy(true);try{const data=JSON.parse(await file.text());if(!Array.isArray(data.sets))throw new Error('Choose Catalogue_Data.json from your VIAE folder.');const result=await supabase.rpc('import_viae_design_catalogue',{p_items:data.sets});if(result.error)throw result.error;await load();setMessage(`${result.data} catalogue entries synced. Existing prices and purchase options were kept. No files were made public.`);}catch(error){setMessage(error instanceof Error?error.message:String(error));}finally{setBusy(false);}};input.click();}
 async function uploadMedia(type:'image'|'video'){
  if(!selected||!canEdit)return;
  if((selected.media_assets?.length??0)>=6){setMessage('A product can have up to six images or videos.');return;}
  const result=await ImagePicker.launchImageLibraryAsync({mediaTypes:type==='image'?['images']:['videos'],quality:type==='image'?1:undefined,videoMaxDuration:60});
  if(result.canceled)return;
  const asset=result.assets[0];
  if(type==='video'&&asset.fileSize&&asset.fileSize>50*1024*1024){setMessage('Choose a video smaller than 50 MB.');return;}
  setBusy(true);
  try{
   let body:ArrayBuffer,contentType:string,extension:string;
   if(type==='image'){
    const image=await ImageManipulator.manipulateAsync(asset.uri,[{resize:{width:1600}}],{compress:.86,format:ImageManipulator.SaveFormat.JPEG});
    body=await(await fetch(image.uri)).arrayBuffer();contentType='image/jpeg';extension='jpg';
   }else{
    body=await(await fetch(asset.uri)).arrayBuffer();
    contentType=asset.mimeType==='video/webm'?'video/webm':'video/mp4';extension=contentType==='video/webm'?'webm':'mp4';
   }
   if(body.byteLength>50*1024*1024)throw new Error('This file is larger than 50 MB. Choose a smaller file.');
   const path=`${businessId}/catalogue/${selected.catalogue_code}/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${extension}`;
   const uploaded=await supabase.storage.from('viae-product-media').upload(path,body,{contentType,upsert:false});if(uploaded.error)throw uploaded.error;
   const url=supabase.storage.from('viae-product-media').getPublicUrl(path).data.publicUrl;
   const media:ProductMedia={url,path,type,title:asset.fileName??undefined,sort_order:selected.media_assets.length};
   setSelected({...selected,media_assets:[...selected.media_assets,media],preview_url:selected.preview_url??url});
   setMessage(`${type==='video'?'Video':'Image'} uploaded. Save this item to publish it on the website.`);
  }catch(error){setMessage(error instanceof Error?error.message:'The media could not be uploaded.');}
  finally{setBusy(false);}
 }
 function moveMedia(index:number,direction:number){setSelected(current=>{if(!current)return current;const media=[...current.media_assets];const target=index+direction;if(target<0||target>=media.length)return current;[media[index],media[target]]=[media[target],media[index]];return {...current,media_assets:media.map((asset,sort_order)=>({...asset,sort_order}))};});}
 function removeMedia(media:ProductMedia){setSelected(current=>current?{...current,media_assets:current.media_assets.filter(item=>item.path!==media.path)}:current);setRemovedMedia(current=>media.path?[...current,media.path]:current);}
 const activeRows=rows.filter(row=>row.website_status!=='archived');
 const categoryRows=category==='Archived'?rows.filter(row=>row.website_status==='archived'):activeRows.filter(row=>category==='All'||row.category===category);
 const subsections=[...new Set(categoryRows.filter(row=>row.source_metadata.subsection).map(row=>row.source_metadata.subsection!))].sort();
 const visible=categoryRows.filter(row=>(!row.source_metadata.variant_parent_code||Boolean(query.trim()))&&(subcategory==='All'||row.source_metadata.subsection===subcategory)&&`${row.title} ${row.catalogue_code}`.toLowerCase().includes(query.toLowerCase()));
 const selectedParent=selected?.source_metadata.variant_parent_code||selected?.catalogue_code;
 const baseOptions=rows.filter(row=>row.website_status!=='archived'&&(row.catalogue_code===selectedParent||row.source_metadata.variant_parent_code===selectedParent));
 const selectedDownloads=selected?(()=>{
  const source=selected.source_metadata.downloads?.length?selected.source_metadata.downloads:[{label:'Print files',file:selected.source_metadata.zip||selected.source_metadata.generator||''}].filter(asset=>Boolean(asset.file));
  if(selected.source_metadata.private_master_ready)return source as DownloadAsset[];
  const codeFiles=drive.files.filter(file=>file.relative_path.startsWith(`${selected.catalogue_code}/`));
  const normalizedName=(value:string)=>value.replace(/^\d+-/,'').toLocaleLowerCase();
  const matched=new Set<string>();
  const linked=source.map((asset,index)=>{
   const filename=asset.file.split(/[\\/]/).pop()?.toLocaleLowerCase()??'';
   const expected=selected.source_metadata.downloads?.length?`${selected.catalogue_code}/parts/${index+1}-${asset.file.split(/[\\/]/).pop()}`:'';
   const file=codeFiles.find(item=>item.relative_path===expected)||codeFiles.find(item=>normalizedName(item.file_name)===normalizedName(filename))||(codeFiles.length===1?codeFiles[0]:undefined);
   if(file)matched.add(file.relative_path);
   return {...asset,drivePath:file?.relative_path};
  });
  const extra=codeFiles.filter(file=>!matched.has(file.relative_path)).map(file=>({label:'File in MIK library',file:file.file_name,drivePath:file.relative_path}));
  return [...linked,...extra];
 })():[];
  return <ScrollView contentContainerStyle={s.page}><View style={s.row}><Pressable onPress={onBack}><Text style={s.link}>Back</Text></Pressable><Text style={s.heading}>Website catalogue</Text></View>
 <View style={s.panel}><Text style={s.strong}>{activeRows.length} catalogue entries · {activeRows.filter(r=>r.website_status==='published').length} published</Text><Text style={s.help}>Last sync · {rows[0]?.synced_at?new Date(rows.reduce((latest,row)=>row.synced_at>latest?row.synced_at:latest,rows[0].synced_at)).toLocaleString():'Not synced'}</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.actionRow}><Pressable disabled={busy||!canEdit} style={s.button} onPress={importFile}><Text style={s.white}>Sync catalogue JSON</Text></Pressable>{canEdit&&files.supported&&<Pressable disabled={files.syncing||busy} style={[s.button,files.connected&&s.secondaryButton]} onPress={files.connected?files.sync:files.connect}><Text style={files.connected?s.strong:s.white}>{files.syncing?'Syncing…':files.connected?'Sync VIAE folder':'Connect VIAE folder'}</Text></Pressable>}<View style={s.actionSpacer}/><Pressable onPress={()=>Linking.openURL('https://ecommerce-ai-store.vercel.app/')}><Text style={s.link}>Open website</Text></Pressable></ScrollView>
  {canEdit&&<Pressable style={s.fileManagementLink} onPress={()=>setShowFileManagement(true)}><Text style={s.link}>File library and uploads</Text><Text style={s.help}>{drive.connected?`Connected · ${drive.email} · ${drive.files.length} files`:'Manage shared files and storage'}</Text></Pressable>}
  {files.uploadProgress?<Text accessibilityRole="alert" style={s.message}>{files.uploadProgress}</Text>:null}</View>
 {!!message&&<Text accessibilityRole="alert" style={s.message}>{message}</Text>}<TextInput style={s.input} placeholder="Search title or catalogue code" value={query} onChangeText={setQuery}/><View style={s.row}>{['All',...new Set(activeRows.map(r=>r.category)).values()].sort((a,b)=>a==='All'?-1:b==='All'?1:(labels[a]??a).localeCompare(labels[b]??b)).concat(rows.some(r=>r.website_status==='archived')?['Archived']:[]).map(value=><Pressable key={value} onPress={()=>{setCategory(value);setSubcategory('All');}} style={[s.chip,category===value&&s.active]}><Text style={category===value?s.white:s.strong}>{labels[value]??value}</Text></Pressable>)}</View>{category!=='All'&&category!=='Archived'&&subsections.length>0&&<View style={s.row}>{['All',...subsections].map(value=><Pressable key={value} onPress={()=>setSubcategory(value)} style={[s.chip,subcategory===value&&s.active]}><Text style={subcategory===value?s.white:s.strong}>{value==='All'?'All '+(labels[category]??category):value}</Text></Pressable>)}</View>}
  {loading?<ActivityIndicator/>:visible.map(row=><Pressable key={row.id} onPress={()=>open(row)} style={s.item}>{row.media_assets?.[0]?.type==='video'&&Platform.OS==='web'?createElement('video',{src:row.media_assets[0].url,muted:true,preload:'metadata',style:{width:78,height:78,objectFit:'contain',backgroundColor:'#222',borderRadius:6}}):row.preview_url?<Image source={{uri:row.preview_url}} style={s.image}/>:<View style={[s.image,s.placeholder]}><Text style={s.help}>Add preview</Text></View>}<View style={s.flex}><Text style={s.strong}>{row.title}</Text><Text style={s.help}>{row.catalogue_code} · {labels[row.category]??row.category}{row.source_metadata.subsection?` · ${row.source_metadata.subsection}`:''} · {row.design_count??'Set'} designs · {row.media_assets?.length??0} media</Text><Text style={s.help}>{row.internal_only?`Default price ${price(row.reference_price_php)}`:(row.category==='Generator'&&['C104','C105'].includes(row.catalogue_code))?`Price ${price(row.reference_price_php)}`:(row.category==='Generator'&&!isSoldGenerator(row)&&!['G001','C103'].includes(row.catalogue_code))?`Reference ${price(row.reference_price_php)}`:row.digital_enabled?`Digital ${price(row.digital_price_php)}`:'Digital off'} · {row.printed_enabled?`Printed ${price(row.printed_price_php)}`:'Printed off'}</Text><Text style={s.link}>{row.internal_only?'Internal only':row.source_present?row.website_status:'Missing from source'} · {canEdit?'Edit':'View'}</Text></View></Pressable>)}{!loading&&!visible.length&&<Text style={s.help}>No matching catalogue entries.</Text>}
  <Modal visible={showFileManagement} transparent animationType="fade" onRequestClose={()=>setShowFileManagement(false)}><View style={s.overlay}><Pressable accessibilityRole="button" accessibilityLabel="Close file library" style={s.closeFloat} onPress={()=>setShowFileManagement(false)}><Text style={s.closeText}>×</Text></Pressable><ScrollView contentContainerStyle={s.dialog}><View style={s.row}><Text style={s.heading}>VIAE File Library</Text><View style={s.actionSpacer}/><Pressable onPress={()=>setShowFileManagement(false)}><Text style={s.link}>Close</Text></Pressable></View><Text style={s.help}>Shared file storage and source-folder tools.</Text>
   <View style={s.drivePanel}><View style={s.row}><View style={s.flex}><Text style={s.strong}>Google Drive</Text><Text style={s.help}>{drive.connected?`Connected · ${drive.email} · ${drive.files.length} files`:'Not connected'}</Text></View><Pressable disabled={drive.busy} onPress={()=>void(drive.connected?drive.refresh():drive.connect())}><Text style={s.link}>{drive.busy?'Working…':drive.connected?'Refresh status':'Connect Google Drive'}</Text></Pressable>{drive.connected&&<Pressable disabled={drive.busy} onPress={()=>void drive.connect()}><Text style={s.link}>{drive.busy?'Working…':'Reconnect'}</Text></Pressable>}</View>{drive.connected&&<View style={s.row}>{drive.pickerSupported&&<Pressable disabled={drive.busy} style={s.button} onPress={()=>void drive.chooseFolder()}><Text style={s.white}>{drive.hasFolder?'VIAE folder selected':'Choose VIAE folder'}</Text></Pressable>}<Pressable disabled={drive.busy||!drive.hasFolder} style={[s.button,!drive.hasFolder&&s.disabled]} onPress={()=>void drive.uploadAll()}><Text style={s.white}>{drive.busy?'Syncing…':'Sync new and changed files'}</Text></Pressable></View>}{!!drive.progress&&<Text accessibilityRole="alert" style={s.message}>{drive.progress}</Text>}</View>
   {canEdit&&files.supported&&<View style={s.advanced}><Text style={s.strong}>Local source folder</Text><Text style={s.help}>Use a computer with the VIAE source folder to sync catalogue changes or save linked files.</Text><View style={s.row}><Pressable disabled={files.syncing||busy} style={s.button} onPress={files.connected?files.sync:files.connect}><Text style={s.white}>{files.syncing?'Syncing…':files.connected?'Sync source folder':files.reconnect?'Reconnect source folder':'Connect source folder'}</Text></Pressable>{files.connected&&<Pressable disabled={files.syncing||busy} style={s.button} onPress={()=>void files.uploadAll()}><Text style={s.white}>{files.syncing?'Saving…':'Save files to MIK'}</Text></Pressable>}</View>{files.uploadProgress?<Text accessibilityRole="alert" style={s.message}>{files.uploadProgress}</Text>:null}</View>}
   <View style={s.advanced}><Pressable onPress={()=>setShowSyncDetails(value=>!value)}><Text style={s.link}>{showSyncDetails?'Hide sync details':'Show sync details'}</Text></Pressable>{showSyncDetails&&<Text style={s.help}>Drive sync checks linked files in Catalogue_Data.json and uploads only new or changed files. It compares file size and last-modified time, and leaves unchanged Drive files untouched. It skips _history, workbench and customer-delivery folders. Missing source files and files over 50 MB need follow-up. The local folder sync checks for updates while this catalogue stays open. Published catalogue details appear on the website after refresh; unpriced items are quote-only, and private files stay private.</Text>}</View>
  </ScrollView></View></Modal>
  <Modal visible={!!selected} transparent animationType="fade" onRequestClose={()=>setSelected(null)}><View style={s.overlay}><Pressable accessibilityRole="button" accessibilityLabel="Close catalogue item preview" style={s.closeFloat} onPress={()=>setSelected(null)}><Text style={s.closeText}>×</Text></Pressable><ScrollView contentContainerStyle={s.dialog}>{selected&&<><Text style={s.heading}>{selected.catalogue_code}</Text><Text style={s.help}>Changes apply to the catalogue. Existing sales keep their recorded amounts.</Text>{baseOptions.length>1&&<View style={s.panel}><Text style={s.strong}>Base Options</Text><View style={s.row}>{baseOptions.map(option=><Pressable key={option.id} disabled={busy} style={[s.chip,selected.id===option.id&&s.active]} onPress={()=>open(option)}><Text style={selected.id===option.id?s.white:s.strong}>{option.source_metadata.variant_label||'Full Set — 1–7 Slots'}</Text></Pressable>)}</View></View>}{selectedDownloads.length>0&&<View style={s.panel}>
 <Text style={s.strong}>{selectedDownloads.length>1?'Download files':'Catalogue file'}</Text>
 {selectedDownloads.map((asset,index)=><View key={`${asset.file}-${index}`} style={s.downloadRow}>
  <View style={s.flex}><Text style={s.strong}>{asset.label}</Text><Text style={s.help}>{asset.file.split(/[\\/]/).pop()}</Text></View>
  <Pressable disabled={busy} style={s.button} onPress={()=>void handleCatalogueFile(asset,index)}><Text style={s.white}>Download</Text></Pressable>
   {asset.drivePath&&drive.fileMap.has(asset.drivePath)&&<Pressable disabled={busy} style={[s.button,s.secondaryButton]} onPress={()=>openDriveFile(asset)}><Text style={s.strong}>Open in Google Drive</Text></Pressable>}
  {canEdit&&!selected.source_metadata.private_master_ready&&Platform.OS==='web'&&<Pressable disabled={busy} onPress={()=>uploadPrivateCatalogueFile(asset,index)}><Text style={s.link}>Upload private copy</Text></Pressable>}
  {canEdit&&files.connected&&<Pressable disabled={busy} onPress={()=>void handleCatalogueFile(asset,index,true)}><Text style={s.link}>Save private copy</Text></Pressable>}
 </View>)}
 <Text style={s.help}>Download the complete master files included in this item.</Text>
 </View>}
 <Text>Title</Text><TextInput editable={canEdit} value={selected.title} onChangeText={title=>setSelected({...selected,title})} style={s.input}/>
   <View style={s.panel}><Text style={s.strong}>Website images and videos</Text><Text style={s.help}>Add up to six product images or short videos. These show in the product gallery once you save and publish the item. Videos must be MP4 or WebM and under 50 MB.</Text><View style={s.row}><Pressable disabled={busy||!canEdit} style={s.button} onPress={()=>void uploadMedia('image')}><Text style={s.white}>Add image</Text></Pressable><Pressable disabled={busy||!canEdit} style={s.button} onPress={()=>void uploadMedia('video')}><Text style={s.white}>Add video</Text></Pressable></View><View style={s.mediaGrid}>{(selected.media_assets??[]).map((media,index)=><View key={media.path||media.url} style={s.mediaCard}>{media.type==='image'?<Image source={{uri:media.url}} style={s.mediaPreview}/>:Platform.OS==='web'?createElement('video',{src:media.url,controls:true,muted:true,preload:'metadata',style:{width:'100%',height:120,objectFit:'contain',backgroundColor:'#111'}}):<View style={[s.mediaPreview,s.videoPlaceholder]}><Text style={s.white}>VIDEO</Text></View>}<Text numberOfLines={1} style={s.help}>{String(index+1).padStart(2,'0')} · {media.type==='video'?'Video':'Image'}</Text>{canEdit&&<View style={s.row}><Pressable accessibilityLabel={`Move image ${index+1} earlier`} disabled={busy||index===0} onPress={()=>moveMedia(index,-1)}><Text style={s.link}>Earlier</Text></Pressable><Pressable accessibilityLabel={`Move image ${index+1} later`} disabled={busy||index===selected.media_assets.length-1} onPress={()=>moveMedia(index,1)}><Text style={s.link}>Later</Text></Pressable></View>}{canEdit&&<Pressable disabled={busy} onPress={()=>removeMedia(media)}><Text style={s.link}>Remove</Text></Pressable>}</View>)}</View>{!selected.media_assets?.length&&selected.preview_url&&<Text style={s.help}>Current preview image will stay visible until you add replacement media.</Text>}</View>
   {selected.internal_only?<View style={s.panel}><Text style={s.strong}>Internal Custom Order</Text><Text style={s.help}>Available only in MIK. Set the actual price on each sale. Never shown on the website.</Text><Text>Default selling price · PHP · Optional</Text><TextInput accessibilityLabel="Default custom order price in PHP" editable={canEdit} style={s.input} keyboardType="decimal-pad" placeholder="Leave blank to enter a price each sale" value={digital} onChangeText={setDigital}/></View>:(selected.category==='Generator'&&['C098','C104','C105'].includes(selected.catalogue_code))?<View style={s.panel}><Text style={s.strong}>Standalone Offline Generator File</Text><Text style={s.help}>This is a self-contained HTML generator file, not a hosted generator. Customers edit text in the generator and export a fixed 3MF model. For individual V1 phone grip and Katinko listings, set a default sale price here; after full payment, send the generator file manually because automatic secure delivery is not connected yet.</Text><Text>{['C104','C105'].includes(selected.catalogue_code)?'Default sale price · PHP':'Reference price · PHP'} · Optional</Text><TextInput accessibilityLabel="Standalone generator price in PHP" editable={canEdit} style={s.input} keyboardType="decimal-pad" placeholder="Price · PHP" value={digital} onChangeText={setDigital}/></View>:isSoldGenerator(selected)?<View style={s.panel}><Text style={s.strong}>Hosted generator · individual licence</Text><Pressable disabled={!canEdit} onPress={()=>setSelected({...selected,digital_enabled:!selected.digital_enabled})}><Text style={s.strong}>{selected.digital_enabled?'✓':'○'} Available for purchase in the shop</Text></Pressable><Text>Generator shop price · PHP</Text><TextInput accessibilityLabel="Generator shop price in PHP" editable={canEdit} style={s.input} keyboardType="decimal-pad" placeholder="Shop price · PHP" value={digital} onChangeText={setDigital}/><Text style={s.help}>Members can try marked test prints in the shared 3D Prints Maker. Each purchase covers only this generator. Licensed access follows verified payment; a discreet VIAE maker mark remains on licensed files.</Text><Pressable onPress={()=>void Linking.openURL(selected.source_metadata.generator_url||'https://viaeph.com/generator/3d-prints-maker')}><Text style={s.link}>Open 3D Prints Maker ↗</Text></Pressable><Pressable onPress={()=>void Linking.openURL(selected.source_metadata.shop_url||'https://viaeph.com/shop/generator/'+selected.catalogue_code)}><Text style={s.link}>View this generator in the shop ↗</Text></Pressable></View>:(selected.category==='Generator'&&!isSoldGenerator(selected)&&!['G001','C103'].includes(selected.catalogue_code))?<View style={s.panel}><Text style={s.strong}>Hosted VIAE Generator</Text><Text>Reference price · PHP · Optional</Text><TextInput accessibilityLabel="Generator reference price in PHP" editable={canEdit} style={s.input} keyboardType="decimal-pad" placeholder="Reference price · PHP" value={digital} onChangeText={setDigital}/><Text style={s.help}>For internal planning only. This does not change the shared commercial licence price.</Text><Text style={s.help}>Personal use is free with marked exports. One account-based commercial licence unlocks unmarked exports across all generators. Manage its price and terms in Customers &amp; licences. The generator itself is not a downloadable product.</Text></View>:<><View style={s.panel}><Pressable disabled={!canEdit} onPress={()=>setSelected({...selected,digital_enabled:!selected.digital_enabled})}><Text style={s.strong}>{selected.digital_enabled?'✓':'○'} Digital file</Text></Pressable><Text style={s.help}>No physical stock or shipping. Delivery must wait for confirmed full payment.</Text><TextInput editable={canEdit} style={s.input} keyboardType="decimal-pad" accessibilityLabel="Digital selling price in PHP" placeholder="Digital price · PHP" value={digital} onChangeText={setDigital}/></View>
   <View style={s.panel}><Pressable disabled={!canEdit} onPress={()=>setSelected({...selected,printed_enabled:!selected.printed_enabled})}><Text style={s.strong}>{selected.printed_enabled?'✓':'○'} Printed by VIAE</Text></Pressable><Text style={s.help}>A physical item printed by VIAE and shipped to the customer. Price is per piece. No digital files are delivered.</Text><TextInput editable={canEdit} style={s.input} keyboardType="decimal-pad" accessibilityLabel="Printed selling price in PHP" placeholder="Printed by VIAE price · PHP" value={printed} onChangeText={setPrinted}/><TextInput editable={canEdit} style={s.input} keyboardType="number-pad" placeholder="Preparation days" value={days} onChangeText={setDays}/></View></>}<View style={s.panel}><Text style={s.strong}>Customer Product Details</Text><Text style={s.help}>Describe exactly what the customer receives. Enter only verified file formats, dimensions and compatibility. Published customer details appear on the website when refreshed.</Text>{detailFields.map(([key,label])=>{const details=(selected.delivery_asset_metadata?.customer_details||{}) as Record<string,string>;return <View key={key}><Text>{label}</Text><TextInput accessibilityLabel={label} editable={canEdit&&!busy} multiline style={[s.input,{minHeight:75,textAlignVertical:'top'}]} value={typeof details[key]==='string'?details[key]:''} onChangeText={value=>setSelected({...selected,delivery_asset_metadata:{...selected.delivery_asset_metadata,customer_details:{...details,[key]:value}}})}/></View>;})}</View><Text style={s.help}>{selected.delivery_asset_metadata?.file?'Local source archive checked. Secure automatic delivery is not connected.':''}{selected.delivery_asset_metadata?.scope_review_needed?' File contents need separation before delivery.':''}</Text><Text style={s.strong}>{selected.internal_only?'Internal visibility':'Website readiness'}</Text><View style={s.row}>{(selected.internal_only?['draft','archived']:['draft','published','archived']).map(value=><Pressable key={value} disabled={!canEdit} style={[s.chip,selected.website_status===value&&s.active]} onPress={()=>setSelected({...selected,website_status:value})}><Text style={selected.website_status===value?s.white:s.strong}>{value}</Text></Pressable>)}</View>{!!message&&<Text accessibilityRole="alert" style={s.message}>{message}</Text>}<View style={s.row}>{canEdit&&<Pressable disabled={busy} style={s.button} onPress={save}><Text style={s.white}>{busy?'Saving…':'Save item'}</Text></Pressable>}<Pressable disabled={busy} onPress={()=>setSelected(null)}><Text style={s.link}>Close</Text></Pressable></View></>}</ScrollView></View></Modal>
 </ScrollView>;
}
const s=StyleSheet.create({page:{padding:20,gap:16,paddingBottom:90},row:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:14},actionRow:{flexDirection:'row',alignItems:'center',gap:10,minWidth:'100%'},actionSpacer:{flex:1,minWidth:16},fileManagementLink:{paddingTop:10,borderTopWidth:1,borderColor:'#eadde0',gap:3},downloadRow:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:10,paddingVertical:8,borderBottomWidth:1,borderColor:'#eadde0'},heading:{fontSize:25,fontWeight:'700',color:'#650f1c'},help:{fontSize:13,color:'#666',lineHeight:20},strong:{fontSize:15,fontWeight:'600',color:'#222'},link:{color:'#650f1c',fontWeight:'600',fontSize:13},panel:{padding:18,gap:13,backgroundColor:'#f3e9ec',borderWidth:1,borderColor:'#d9bdc5',borderRadius:12},drivePanel:{paddingTop:12,gap:12,borderTopWidth:1,borderColor:'#eadde0'},advanced:{paddingTop:10,gap:10,borderTopWidth:1,borderColor:'#eadde0'},button:{backgroundColor:'#650f1c',padding:13,borderRadius:7},secondaryButton:{backgroundColor:'#e8d4db',borderWidth:1,borderColor:'#eadde0'},disabled:{opacity:.5},white:{color:'#fff',fontWeight:'600'},input:{borderWidth:1,borderColor:'#ddd',padding:13,borderRadius:7,backgroundColor:'#fff',fontSize:15},chip:{padding:10,borderRadius:7,backgroundColor:'#eee4e7',borderWidth:1,borderColor:'#d3bbc2'},active:{backgroundColor:'#650f1c'},message:{color:'#650f1c',fontSize:14,padding:12,backgroundColor:'#fff0f2'},item:{flexDirection:'row',gap:15,padding:14,borderBottomWidth:1,borderColor:'#eee',alignItems:'center'},image:{width:78,height:78,resizeMode:'contain',borderRadius:6},placeholder:{backgroundColor:'#f4f4f4',alignItems:'center',justifyContent:'center'},flex:{flex:1,gap:5},overlay:{flex:1,backgroundColor:'#0008',justifyContent:'center',padding:18},closeFloat:{position:'absolute',zIndex:5,right:14,top:14,width:42,height:42,alignItems:'center',justifyContent:'center',borderRadius:21,backgroundColor:'#fff'},closeText:{fontSize:30,lineHeight:34,color:'#222'},dialog:{padding:24,gap:17,backgroundColor:'#fff',borderRadius:12,maxWidth:750,width:'100%',alignSelf:'center'},mediaGrid:{flexDirection:'row',flexWrap:'wrap',gap:12},mediaCard:{width:170,gap:6,padding:8,backgroundColor:'#fff',borderRadius:8,borderWidth:1,borderColor:'#eadde0'},mediaPreview:{width:'100%',height:120,resizeMode:'contain',backgroundColor:'#fff'},videoPlaceholder:{backgroundColor:'#222',alignItems:'center',justifyContent:'center'}});

