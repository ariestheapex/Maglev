import React, {useState,useEffect,useRef,type MutableRefObject} from 'react';
import {Alert,AppState,Text,Pressable,View} from 'react-native';
import {Directory,File} from 'expo-file-system';
import {requireOptionalNativeModule} from 'expo-modules-core';
import {assertVacant} from '../../utils/fileManager/operations';
type Status={state:string;address?:string;port?:number;fingerprint?:string;pin?:string;received?:number;outputUri?:string};
const lan=requireOptionalNativeModule<{localAddresses():Promise<string[]>;receiveStart(host:string):Promise<string>;receiveStatus():Promise<string>;receiveStop():Promise<boolean>;receiveClear():Promise<boolean>}>('KitsuraLan');
export function LanReceivePanel({busy,setBusy,lock}:{busy:boolean;setBusy:(v:boolean)=>void;lock:MutableRefObject<boolean>}) {
 const [hosts,setHosts]=useState<string[]>([]),[status,setStatus]=useState<Status>({state:'idle'}),[open,setOpen]=useState(false);
 const local=useRef(false);
 useEffect(()=>{if(!open||!lan)return;let live=true;const poll=async()=>{try{const next=JSON.parse(await lan.receiveStatus()) as Status;if(live)setStatus(next);}catch{}};void poll();const timer=setInterval(()=>void poll(),1500);const sub=AppState.addEventListener('change',state=>{if(state!=='active')void lan.receiveStop().catch(()=>{});});return()=>{live=false;clearInterval(timer);sub.remove();void lan.receiveStop().catch(()=>{});};},[open]);
 async function run(op:string,host?:string){if(!lan||lock.current||local.current)return;local.current=true;lock.current=true;setBusy(true);try{
  if(op==='addresses')setHosts(await lan.localAddresses());
  if(op==='start'&&host){setStatus(JSON.parse(await lan.receiveStart(host)));}
  if(op==='stop'){await lan.receiveStop();setStatus(JSON.parse(await lan.receiveStatus()));}
  if(op==='clear'){await lan.receiveClear();setStatus(JSON.parse(await lan.receiveStatus()));}
  if(op==='export'){const result=JSON.parse(await lan.receiveStatus()) as Status;if(result.state!=='complete'||!result.outputUri)throw new Error('No completed transfer');const files=new Directory(result.outputUri).list().filter((f):f is File=>f instanceof File);let dest:Directory;try{dest=await Directory.pickDirectoryAsync();}catch{return;}assertVacant(dest.list().map(f=>f.name),files.map(f=>f.name));for(const file of files){assertVacant(dest.list().map(f=>f.name),[file.name]);await file.copy(dest,{overwrite:false});}Alert.alert('Received files copied','Private received copies retained until you clear them.');}
 }catch(e){Alert.alert('LAN operation failed',e instanceof Error?e.message:'Check network and permissions.');}finally{local.current=false;lock.current=false;setBusy(false);}}
 const button=(label:string,fn:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={busy||disabled} onPress={fn} style={{padding:10,borderWidth:1,borderColor:'#124B80',opacity:busy||disabled?0.45:1}}><Text style={{color:'#00D9FF'}}>{label}</Text></Pressable>;
 if(!lan)return null;const active=status.state==='listening'||status.state==='receiving';
 return <View style={{gap:8}}>{button(open?'Hide LAN receiver':'Receive files over LAN (experimental)',()=>setOpen(v=>!v))}{open&&<>
 <Text style={{color:'#83C8FF'}}>Five-minute HTTPS receiving session. Share the one-time PIN and verify the fingerprint on the sending device. Keep this panel open. Only fixed-length LocalSend v2 uploads are supported; interoperability is untested.</Text>
 {button('Find my private network addresses',()=>void run('addresses'),active||status.state==='complete')}
 {hosts.map(host=><View key={host}>{button('Listen on '+host,()=>void run('start',host),active||status.state==='complete')}</View>)}
 <Text selectable style={{color:'#F0F8FF'}}>{status.state}{status.address?' · '+status.address+':'+status.port:''}{status.pin?'\nPIN: '+status.pin:''}{status.fingerprint?'\nCertificate SHA-256: '+status.fingerprint:''}{'\nFiles received: '+(status.received??0)}</Text>
 {button('Stop listening',()=>void run('stop'),!active)}
 {button('Export received files',()=>void run('export'),status.state!=='complete')}
 {button('Clear private received copies',()=>Alert.alert('Delete private received copies?','Export them first if you want to keep them.',[{text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:()=>void run('clear')}]),status.state!=='complete')}
 </>}</View>;
}
