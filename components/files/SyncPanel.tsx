import React, {useState,type MutableRefObject} from 'react';
import {Alert,Linking,Pressable,Text,TextInput,View} from 'react-native';
import {Directory,File} from 'expo-file-system';
import * as Picker from 'expo-document-picker';
import {requireOptionalNativeModule} from 'expo-modules-core';
import {assertVacant} from '../../utils/fileManager/operations';
const bridge=requireOptionalNativeModule<{
 status():Promise<{syncthing:boolean;rclone:boolean;running:boolean;configured:boolean}>;
 startSync(password:string):Promise<string>;stopSync():Promise<boolean>;workspace():Promise<string>;
 stageSync(uri:string,name:string):Promise<boolean>;importConfig(uri:string):Promise<boolean>;forgetConfig():Promise<boolean>;
 upload(uri:string,destination:string):Promise<boolean>;download(source:string):Promise<string>;cleanupDownload(uri:string):Promise<boolean>;
}>('KitsuraSync');
const text={color:'#F0F8FF'},muted={color:'#83C8FF'},field={...text,padding:10,borderWidth:1,borderColor:'#124B80'};
export function SyncPanel({selected,busy,setBusy,lock}:{selected:File[];busy:boolean;setBusy:(v:boolean)=>void;lock:MutableRefObject<boolean>}) {
 const [expanded,setExpanded]=useState(false),[status,setStatus]=useState(''),[password,setPassword]=useState(''),[remote,setRemote]=useState(''),[workspace,setWorkspace]=useState('');
 async function run(op:string) {
  if(!bridge||lock.current)return;lock.current=true;setBusy(true);let temp:string|undefined;
  try {
   if(op==='status'){const s=await bridge.status();setStatus('Syncthing: '+(s.syncthing?(s.running?'running':'stopped'):'not packaged')+' · rclone: '+(s.rclone?(s.configured?'configured':'needs config'):'not packaged'));}
   if(op==='start'){const url=await bridge.startSync(password);setPassword('');setWorkspace(await bridge.workspace());await Linking.openURL(url);}
   if(op==='stop'){await bridge.stopSync();Alert.alert('Syncthing stopped');}
   if(op==='stage'){for(const f of selected)await bridge.stageSync(f.uri,f.name);setWorkspace(await bridge.workspace());Alert.alert('Copied into sync workspace','Original files retained. Configure sharing in Syncthing.');}
   if(op==='export'){const dir=new Directory(await bridge.workspace());let dest:Directory;try{dest=await Directory.pickDirectoryAsync();}catch{return;}const files=dir.list().filter((f):f is File=>f instanceof File&&!f.name.startsWith('.'));assertVacant(dest.list().map(f=>f.name),files.map(f=>f.name));for(const f of files){assertVacant(dest.list().map(e=>e.name),[f.name]);await f.copy(dest,{overwrite:false});}Alert.alert('Workspace files copied');}
   if(op==='config'){const chosen=await Picker.getDocumentAsync({copyToCacheDirectory:false});if(chosen.canceled)return;await bridge.importConfig(chosen.assets[0].uri);Alert.alert('Configuration imported','Use only a configuration you created and trust.');}
   if(op==='forget'){await bridge.forgetConfig();Alert.alert('Local configuration removed');}
   if(op==='upload'){if(selected.length!==1)return;await bridge.upload(selected[0].uri,remote.trim());Alert.alert('Cloud copy completed');}
   if(op==='download'){let dest:Directory;try{dest=await Directory.pickDirectoryAsync();}catch{return;}temp=await bridge.download(remote.trim());const f=new File(temp);assertVacant(dest.list().map(e=>e.name),[f.name]);await f.copy(dest,{overwrite:false});Alert.alert('Cloud file copied');}
  }catch{Alert.alert('Operation failed','Check engine availability, configuration, storage permissions and connection. A batch may have partially completed.');}
  finally{try{if(temp)await bridge.cleanupDownload(temp);}catch{}setPassword('');lock.current=false;setBusy(false);}
 }
 const action=(label:string,op:string,disabled=false)=><Pressable accessibilityRole="button" disabled={busy||disabled||!bridge} onPress={()=>void run(op)} style={{padding:10,borderWidth:1,borderColor:'#124B80',opacity:busy||disabled||!bridge?0.45:1}}><Text style={{color:'#00D9FF'}}>{label}</Text></Pressable>;
 return <View style={{gap:8}}><Pressable disabled={busy} onPress={()=>setExpanded(v=>!v)} style={{padding:10,borderWidth:1,borderColor:'#124B80'}}><Text style={text}>{expanded?'Hide':'Show'} sync & cloud tools</Text></Pressable>{expanded&&<>
 <Text style={muted}>Experimental native engines. Manual operations only. No automatic sync of your original folders.</Text>{action('Check engine status','status')}{!!status&&<Text style={text}>{status}</Text>}
 <Text style={text}>Syncthing · isolated workspace</Text><Text style={muted}>GUI username: kitsura. Set a password, then configure trusted peers in the local web interface. First-run folder is paused and send-only. Remote changes/deletions can propagate if you change sync mode.</Text>
 <TextInput style={field} secureTextEntry autoCapitalize="none" autoCorrect={false} editable={!busy} value={password} onChangeText={setPassword} placeholder="GUI password (12+ characters)" placeholderTextColor="#83C8FF"/>
 {action('Start / open Syncthing','start',password.length<12)}{action('Stop Syncthing','stop')}{action('Copy selected files into workspace','stage',!selected.length)}{action('Export workspace files','export')}{!!workspace&&<Text selectable style={muted}>{workspace}</Text>}
 <Text style={text}>rclone · manual cloud copy</Text><Text style={muted}>Import your own trusted rclone.conf. It can contain access tokens; it is kept in private app storage, not separately encrypted. No cloud deletions or mirroring. Use a complete remote file path.</Text>
 {action('Import trusted rclone configuration','config')}{action('Remove local configuration','forget')}<TextInput editable={!busy} value={remote} onChangeText={setRemote} autoCapitalize="none" autoCorrect={false} placeholder="remote:folder/file.ext" placeholderTextColor="#83C8FF" style={field}/>
 {action('Upload selected file','upload',selected.length!==1||!remote.trim())}{action('Download remote file to chosen folder','download',!remote.trim())}
 </>}</View>;
}
