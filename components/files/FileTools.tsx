import React, { useState, type MutableRefObject } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { Directory, File } from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { assertVacant } from '../../utils/fileManager/operations';
import { LanSender } from './LanSender';
import { LanReceivePanel } from './LanReceivePanel';
import { SyncPanel } from './SyncPanel';

const tools = requireOptionalNativeModule<{
  hashCandidates(request:string):Promise<string>;
  shareFiles(request:string):Promise<boolean>;
}>('KitsuraFileTools');
const archive = requireOptionalNativeModule<{
  compressSelection(encoded:string,password:string):Promise<string>;
  cleanup(jobId:string):Promise<boolean>;
}>('KitsuraArchive');
type Row = { uri:string; name:string; directory:boolean; size?:number };
type Props = {current:Directory; selected:File[]; busy:boolean; setBusy:(v:boolean)=>void; lock:MutableRefObject<boolean>};
const muted={color:'#83C8FF'};
function Button({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{padding:10,borderWidth:1,borderColor:'#124B80',opacity:disabled?0.5:1}}><Text style={{color:'#00D9FF'}}>{label}</Text></Pressable>;
}
async function walk(root:Directory, strict:boolean):Promise<{rows:Row[];skipped:number;limited:boolean}> {
  const rows:Row[]=[];
  const pending=[{dir:root,prefix:'',depth:0}];
  const seen=new Set<string>();
  let skipped=0,limited=false;
  while(pending.length) {
    const {dir,prefix,depth}=pending.pop()!;
    if(seen.has(dir.uri)||depth>32){limited=true;continue;}
    seen.add(dir.uri);
    let list:(File|Directory)[];
    try {list=dir.list();} catch {skipped++;continue;}
    for(const item of list) {
      if(rows.length>=9999){limited=true;break;}
      const name=prefix+item.name;
      if(item instanceof Directory){rows.push({uri:item.uri,name,directory:true});pending.push({dir:item,prefix:name+'/',depth:depth+1});}
      else {
        let size:number|undefined;
        try {const n=item.size;if(typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)size=n;}catch{}
        rows.push({uri:item.uri,name,directory:false,size});
      }
    }
    if(rows.length>=9999){if(pending.length)limited=true;break;}
    await new Promise<void>(resolve=>setTimeout(resolve,0));
  }
  if(strict&&(skipped||limited))throw new Error('Folder scan incomplete; choose a smaller accessible folder.');
  return {rows,skipped,limited};
}
export function FileTools({current,selected,busy,setBusy,lock}:Props) {
  const [report,setReport]=useState('');
  const [name,setName]=useState('Kitsura archive');
  const [password,setPassword]=useState('');
  async function run(op:'scan'|'share'|'selected'|'folder') {
    if(lock.current)return;
    lock.current=true;setBusy(true);
    let jobId:string|undefined;
    try {
      if(op==='share') {
        if(!tools||!selected.length)return;
        await tools.shareFiles(JSON.stringify(selected.map(f=>f.uri)));
      } else if(op==='scan') {
        if(!tools)return;
        setReport('Scanning granted folder…');
        const scan=await walk(current,false);
        const files=scan.rows.filter(r=>!r.directory);
        const known=files.filter((r):r is Row & {size:number}=>r.size!==undefined);
        const bySize=new Map<number,typeof known>(),types=new Map<string,number>();
        let total=0;
        for(const f of known){total+=f.size;const group=bySize.get(f.size)??[];group.push(f);bySize.set(f.size,group);const leaf=f.name.split('/').pop()??f.name;const dot=leaf.lastIndexOf('.');const ext=dot>0?leaf.slice(dot+1).toLowerCase():'(none)';types.set(ext,(types.get(ext)??0)+f.size);}
        const candidates=[...bySize.values()].filter(g=>g.length>1).flat();
        const result=JSON.parse(await tools.hashCandidates(JSON.stringify(candidates.slice(0,1000).map(f=>({uri:f.uri,size:f.size,label:f.name}))))) as {groups:string[][];skipped:number};
        const mib=(n:number)=>(n/1048576).toFixed(1)+' MiB';
        const breakdown=[...types].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([ext,n])=>ext+': '+mib(n));
        const groups=result.groups.slice(0,30).map((g,i)=>'Group '+(i+1)+': '+g.slice(0,12).join(' | ')+(g.length>12?' …':''));
        setReport([files.length+' files · '+mib(total)+' reported size','By extension: '+breakdown.join(', '),result.groups.length+' matching SHA-256 groups (review only)',...groups,'Skipped files/folders: '+(scan.skipped+files.length-known.length+result.skipped+Math.max(0,candidates.length-1000)),scan.limited||result.skipped||candidates.length>1000?'Scan limited; not exhaustive.':'',result.groups.length>30?'Only first 30 groups shown.':'','No files modified or deleted.'].filter(Boolean).join('\n'));
      } else {
        if(!archive||!name.trim())return;
        const filename=name.trim()+'.7z';
        let dest:Directory;
        try {dest=await Directory.pickDirectoryAsync();}catch{return;}
        assertVacant(dest.list().map(f=>f.name),[filename]);
        let rows:Row[];
        if(op==='folder') {const scan=await walk(current,true);rows=[{uri:current.uri,name:current.name,directory:true},...scan.rows.map(r=>({...r,name:current.name+'/'+r.name}))];}
        else {rows=selected.map(f=>({uri:f.uri,name:f.name,directory:false}));}
        if(!rows.length)throw new Error('No files selected');
        const ok=await new Promise<boolean>(resolve=>Alert.alert('Create 7z archive?',rows.length+' entries. Original files retained.',[{text:'Cancel',style:'cancel',onPress:()=>resolve(false)},{text:'Create',onPress:()=>resolve(true)}],{cancelable:true,onDismiss:()=>resolve(false)}));
        if(!ok)return;
        const result=JSON.parse(await archive.compressSelection(JSON.stringify(rows),password));
        jobId=result.jobId;
        if(!result.ok||!jobId)throw new Error('Compression failed');
        assertVacant(dest.list().map(f=>f.name),[filename]);
        const output=new File(result.outputUri);
        output.rename(filename);
        await output.copy(dest,{overwrite:false});
        Alert.alert('Archive saved','Original files retained.');
      }
    } catch(e) {if(op==='scan')setReport('Scan failed; check access.');else Alert.alert('Operation failed',e instanceof Error?e.message:'Check storage access');}
    finally {try{if(jobId&&archive)await archive.cleanup(jobId);}catch{}setPassword('');lock.current=false;setBusy(false);}
  }
  return <View style={{gap:8,padding:10,backgroundColor:'#101D2B'}}>
    <Text style={{color:'#F0F8FF',fontWeight:'600'}}>Storage & sharing tools</Text>
    {!!tools&&<><Button label="Analyze folder and find duplicates" disabled={busy} onPress={()=>void run('scan')}/>{!!report&&<Text selectable style={muted}>{report}</Text>}
    {selected.length>0&&<Button label={'Share selected files ('+selected.length+')'} disabled={busy} onPress={()=>void run('share')}/>}</>}
    <LanSender selected={selected} busy={busy} setBusy={setBusy} lock={lock}/>
    <LanReceivePanel busy={busy} setBusy={setBusy} lock={lock}/>
    <SyncPanel selected={selected} busy={busy} setBusy={setBusy} lock={lock}/>
    <Text style={muted}>Cloud or synced folders: choose a folder exposed by your installed Android document provider. Copy files to it using the File Manager. Automatic synchronization requires a separate engine.</Text>
    {!!archive&&<><Text style={muted}>7z archive · original files retained</Text><TextInput editable={!busy} value={name} onChangeText={setName} placeholder="Archive name" placeholderTextColor="#83C8FF" style={{color:'#F0F8FF',padding:10,borderWidth:1,borderColor:'#124B80'}}/><TextInput editable={!busy} secureTextEntry value={password} onChangeText={setPassword} placeholder="Optional 7z password" placeholderTextColor="#83C8FF" style={{color:'#F0F8FF',padding:10,borderWidth:1,borderColor:'#124B80'}}/>
    {selected.length>0&&<Button label="Compress selected files into 7z" disabled={busy||!name.trim()} onPress={()=>void run('selected')}/>}
    <Button label="Compress current folder into 7z" disabled={busy||!name.trim()} onPress={()=>void run('folder')}/></>}
  </View>;
}
