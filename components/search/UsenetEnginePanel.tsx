import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as DocumentPicker from 'expo-document-picker';
import { usenetNative, type NzbSnapshot } from '../../utils/search/usenetNative';
export function UsenetEnginePanel({onRunning}:{onRunning:(value:boolean)=>void}) {
 const [available,setAvailable]=useState(false),[checked,setChecked]=useState(false),[running,setRunning]=useState(false),[busy,setBusy]=useState(false);
 const [host,setHost]=useState(''),[port,setPort]=useState('563'),[user,setUser]=useState(''),[password,setPassword]=useState(''),[connections,setConnections]=useState('4');
 const [message,setMessage]=useState(''),[snapshot,setSnapshot]=useState<NzbSnapshot|null>(null),[expanded,setExpanded]=useState(false);
 const working=useRef(false);
 const [remember,setRemember]=useState(false),[saved,setSaved]=useState(false);
 const profileKey='kitsura.usenet.provider.v1';
 useEffect(()=>{let live=true;void SecureStore.getItemAsync(profileKey).then(v=>{if(live)setSaved(!!v);}).catch(()=>{});return()=>{live=false;};},[]);
 async function loadProfile(){const raw=await SecureStore.getItemAsync(profileKey);if(!raw)throw Error();const p=JSON.parse(raw);if(typeof p.host!=='string'||typeof p.port!=='string'||typeof p.user!=='string'||typeof p.password!=='string'||typeof p.connections!=='string')throw Error();setHost(p.host);setPort(p.port);setUser(p.user);setPassword(p.password);setConnections(p.connections);setRemember(true);}

 useEffect(()=>{let live=true;let timer:ReturnType<typeof setTimeout>; const poll=async()=>{
  try {const exists=await usenetNative?.available()??false; if(!live)return; setAvailable(exists);setChecked(true);
   const active=exists&&(await usenetNative?.running()??false); if(!live)return; setRunning(active);onRunning(active);
   if(active&&usenetNative&&!working.current){const next=JSON.parse(await usenetNative.snapshot()) as NzbSnapshot;if(live)setSnapshot(next);}
   else if(!active&&live)setSnapshot(null);
  }catch{if(live){setMessage('Unable to read local engine state.');setChecked(true);}}
  if(live)timer=setTimeout(()=>void poll(),2000);
 };void poll();return()=>{live=false;clearTimeout(timer);};},[onRunning]);
 async function action(task:()=>Promise<void>){if(working.current)return;working.current=true;setBusy(true);setMessage('');try{await task();}catch{setMessage('Usenet operation failed. Check engine packaging, provider settings and network.');}finally{working.current=false;setBusy(false);}}
 const text={color:'#F0F8FF'}, accent={color:'#00D9FF',paddingVertical:5}, muted={color:'#83C8FF'}, field={color:'#F0F8FF',backgroundColor:'#07121F',padding:8,borderColor:'#124B80',borderWidth:1,borderRadius:4};
 return <View style={{backgroundColor:'#101D2B',padding:10,gap:7,borderColor:'#124B80',borderWidth:1,borderRadius:6}}>
 <Pressable onPress={()=>setExpanded(!expanded)}><Text style={accent}>Local NZBGet · {running?'Running':checked?(available?'Stopped':'Binary not bundled'):'Checking…'} {expanded?'▴':'▾'}</Text></Pressable>
 {expanded&&(!available?<Text style={muted}>This source checkpoint requires a verified NZBGet Android executable packaged at build time. No remote server is required.</Text>:running?<>
 <Text style={text}>{((snapshot?.status.DownloadRate??0)/1024).toFixed(0)} KiB/s · {snapshot?.queue.length??0} queued</Text>
 <Pressable disabled={busy} onPress={()=>void action(async()=>{if(!usenetNative)return;const file=await DocumentPicker.getDocumentAsync({type:'*/*',copyToCacheDirectory:true,multiple:false});if(!file.canceled){const item=file.assets[0];if(!item.name.toLowerCase().endsWith('.nzb'))throw Error();await usenetNative.importNzb(item.uri,item.name);setMessage('NZB queued.');}})}><Text style={accent}>Import NZB file</Text></Pressable>
 <Pressable disabled={busy} onPress={()=>void action(async()=>{await usenetNative?.stop();setRunning(false);onRunning(false);})}><Text style={accent}>Stop engine</Text></Pressable>
 {snapshot?.queue.slice(0,20).map(g=><View key={g.NZBID} style={{gap:4,borderTopWidth:1,borderColor:'#124B80',paddingTop:5}}><Text style={text}>{g.NZBName} · {g.Status}</Text><Text style={muted}>{Math.max(0,g.FileSizeMB-g.RemainingSizeMB)} / {g.FileSizeMB} MiB</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:14}}>{(['GroupPause','GroupResume','GroupDelete'] as const).map(c=><Pressable key={c} disabled={busy} onPress={()=>{const run=()=>void action(async()=>{if(!await usenetNative?.edit(c,g.NZBID))throw Error();});if(c==='GroupDelete')Alert.alert('Remove download?','This may remove partial files.',[{text:'Keep',style:'cancel'},{text:'Remove',style:'destructive',onPress:run}]);else run();}}><Text style={accent}>{c.replace('Group','')}</Text></Pressable>)}</View></View>)}
 </>:<>
 <Text style={muted}>Single NNTP provider · TLS required · credentials stored in a private session configuration, removed after startup when possible. Optionally remember one provider profile in encrypted device storage.</Text>
 {saved&&<View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}><Pressable disabled={busy} onPress={()=>void action(loadProfile)}><Text style={accent}>Load saved provider</Text></Pressable><Pressable disabled={busy} onPress={()=>void action(async()=>{await SecureStore.deleteItemAsync(profileKey);setSaved(false);setRemember(false);setPassword('');})}><Text style={accent}>Forget provider</Text></Pressable></View>}
 <Pressable disabled={busy} accessibilityRole="checkbox" accessibilityState={{checked:remember}} onPress={()=>setRemember(v=>!v)}><Text style={accent}>{remember?'✓':'○'} Remember provider securely</Text></Pressable>
 <TextInput style={field} value={host} onChangeText={setHost} autoCapitalize="none" autoCorrect={false} placeholder="NNTP hostname" placeholderTextColor="#83C8FF"/>
 <TextInput style={field} value={port} onChangeText={setPort} keyboardType="number-pad" placeholder="TLS port" placeholderTextColor="#83C8FF"/>
 <TextInput style={field} value={user} onChangeText={setUser} autoCapitalize="none" autoCorrect={false} placeholder="Provider username" placeholderTextColor="#83C8FF"/>
 <TextInput style={field} value={password} onChangeText={setPassword} secureTextEntry placeholder="Provider password" placeholderTextColor="#83C8FF"/>
 <TextInput style={field} value={connections} onChangeText={setConnections} keyboardType="number-pad" placeholder="Connections (1–32)" placeholderTextColor="#83C8FF"/>
 <Pressable disabled={busy||!host.trim()} onPress={()=>void action(async()=>{try{if(!usenetNative)throw Error();const version=await usenetNative.start(host.trim(),Number(port),user,password,Number(connections));setRunning(true);onRunning(true);setMessage('Local engine '+version+' started. Provider login will be checked during transfers.');if(remember){try{await SecureStore.setItemAsync(profileKey,JSON.stringify({host:host.trim(),port,user,password,connections}));setSaved(true);}catch{setMessage('Engine started, but encrypted profile could not be saved.');}}else if(saved){try{await SecureStore.deleteItemAsync(profileKey);setSaved(false);}catch{setMessage('Engine started, but saved profile could not be removed. Use Forget provider after stopping.');}}}finally{setPassword('');}})}><Text style={accent}>Start local engine</Text></Pressable>
 </>)}{!!message&&<Text style={muted}>{message}</Text>}
 </View>;
}
