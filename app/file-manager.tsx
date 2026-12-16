import React, { useRef, useState } from 'react';
import { Alert, Image, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { Stack } from 'expo-router';
import { Directory, File } from 'expo-file-system';
import * as ArtworkPicker from 'expo-document-picker';
import { requireOptionalNativeModule } from 'expo-modules-core';

const archive = requireOptionalNativeModule<{
  execute(uri:string,name:string,format:string,operation:string,password:string):Promise<string>;
  cleanup(jobId:string):Promise<boolean>;
}>('KitsuraArchive');

const media = requireOptionalNativeModule<{
  inspect(uri:string):Promise<Record<string,string|null>>;
  readArtwork(uri:string):Promise<string|null>;
  editMp3Copy(uri:string,tags:Record<string,string>):Promise<string>;
  editFlacCopy(uri:string,tags:Record<string,string>):Promise<string>;
}>('KitsuraMedia');

import { SafeAreaView } from 'react-native-safe-area-context';
import { renamePlan } from '../utils/fileManager/renamePlan';
import { assertVacant } from '../utils/fileManager/operations';
import { FileTools } from '../components/files/FileTools';

type Entry = Directory | File;
const text = { color: '#F0F8FF' };
const muted = { color: '#83C8FF' };
function Action({label, onPress, disabled = false}: {label:string;onPress:()=>void;disabled?:boolean}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{padding:10,borderWidth:1,borderColor:'#124B80',opacity:disabled?0.45:1}}><Text style={{color:'#00D9FF'}}>{label}</Text></Pressable>;
}
export default function FileManager() {
  const [trail,setTrail] = useState<Directory[]>([]);
  const [entries,setEntries] = useState<Entry[]>([]);
  const [selected,setSelected] = useState<string[]>([]);
  const [query,setQuery] = useState('');
  const [prefix,setPrefix] = useState('');
  const [suffix,setSuffix]=useState('');
  const [find,setFind]=useState('');
  const [replacement,setReplacement]=useState('');
  const [numbering,setNumbering]=useState(false);
  const [casing,setCasing]=useState('Original');
  const [extension,setExtension]=useState('');
  const [template,setTemplate]=useState('');
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [newName,setNewName] = useState('');
  const [folderName,setFolderName] = useState('');
  const [busy,setBusy] = useState(false);
  async function inspectMedia(uri:string) {
    if(lock.current)return;
    if(!media){Alert.alert('Metadata reader unavailable');return;}
    lock.current=true;
    setBusy(true);
    try {
      const tags=await media.inspect(uri);
      const details=Object.entries(tags)
        .filter(([,v])=>v!==null&&v!=='')
        .map(([k,v])=>k+': '+v).join('\n');
      Alert.alert('Embedded media metadata',details||'No metadata found.');
    } catch {
      Alert.alert('Unable to inspect this file');
    } finally {
      lock.current=false;
      setBusy(false);
    }
  }

  const [tags,setTags]=useState<Record<string,string>>({});
  const originalTags=useRef<Record<string,string>>({});
  const [editing,setEditing]=useState<string|null>(null);
  const tagFields=['title','artist','album','albumArtist','year','track','disc','genre','genreCode'];
  const lock = useRef(false);

  const [archivePassword,setArchivePassword]=useState('');
  const [archiveFormat,setArchiveFormat]=useState<'7z'|'zip'>('7z');

  async function archiveOperation(file:File,operation:string) {
    if(lock.current||!archive)return;
    lock.current=true;setBusy(true);
    let jobId:string|undefined;

    try {
      const format=operation==='compress'
        ? archiveFormat
        : file.name.toLowerCase().endsWith('.7z')?'7z':'zip';

      if(format==='zip'&&archivePassword)
        throw new Error('Encrypted ZIP is not supported yet');

      let dest:Directory|undefined;
      if(operation!=='inspect') {
        try {dest=await Directory.pickDirectoryAsync();}
        catch {return;}
      }

      const result=JSON.parse(await archive.execute(
        file.uri,file.name,format,operation,archivePassword));

      jobId=result.jobId;

      if(!result.ok)throw new Error('Archive operation failed');

      if(operation==='inspect') {
        const entries=result.data.entries as {
          name:string;size:number;directory:boolean
        }[];

        Alert.alert('Archive contents',
          entries.length+' entries: '+result.data.totalSize+' bytes'+
          '\n'+entries.slice(0,40).map(e=>
            (e.directory?'Folder: ':'')+e.name+
            ' ('+e.size+' bytes)').join('\n')+
          (entries.length>40?'\nMore entries omitted':''));

      } else if(dest) {
        const name=operation==='compress'
          ? file.name+'.'+format
          : file.name+'-extracted';

        assertVacant(dest.list().map(e=>e.name),[name]);

        if(operation==='compress') {
          const output=new File(result.outputUri);
          output.rename(name);
          await output.copy(dest,{overwrite:false});
        } else {
          const output=new Directory(result.outputUri);

          async function copyFolder(src:Directory,target:Directory) {
            for(const entry of src.list()) {
              assertVacant(target.list().map(e=>e.name),[entry.name]);
              if(entry instanceof Directory) {
                await copyFolder(entry,target.createDirectory(entry.name));
              } else {
                await entry.copy(target,{overwrite:false});
              }
            }
          }

          await copyFolder(output,dest.createDirectory(name));
        }

        Alert.alert('Archive operation completed','Original file preserved.');
      }
    } catch(e) {
      Alert.alert('Archive operation failed',
        (e instanceof Error?e.message:'Check archive and storage access')+
        '\nAn interrupted export may leave partial output.');
    } finally {
      try {if(jobId)await archive.cleanup(jobId);}catch{}
      setArchivePassword('');
      lock.current=false;setBusy(false);
    }
  }


  async function pickArtwork() {
    if(lock.current)return;
    lock.current=true;setBusy(true);
    try {
      const result=await ArtworkPicker.getDocumentAsync({
        type:['image/jpeg','image/png'],
        copyToCacheDirectory:false
      });
      if(!result.canceled&&result.assets?.length)
        setTags(old=>({...old,artworkAction:'replace',
          artworkUri:result.assets[0].uri,
          artworkName:result.assets[0].name}));
    } catch {Alert.alert('Unable to select artwork');}
    finally {lock.current=false;setBusy(false);}
  }

  async function loadTags(uri:string) {
    if(lock.current||!media)return;
    lock.current=true;setBusy(true);
    try {
      const data=await media.inspect(uri);
      const values:Record<string,string>={};
      for(const key of tagFields)values[key]=data[key]??'';
      try {
        values.originalArtwork=(await media.readArtwork(uri))??'';
      } catch {}
      originalTags.current={...values};setTags(values);setEditing(uri);
    } catch {Alert.alert('Unable to read media tags');}
    finally {lock.current=false;setBusy(false);}
  }

  async function saveTags(file:File) {
    if(lock.current||!media||editing!==file.uri)return;
    lock.current=true;setBusy(true);
    let temp:File|null=null;
    try {
      let dest:Directory;
      try {dest=await Directory.pickDirectoryAsync();}catch{return;}
      const flac=file.name.toLowerCase().endsWith('.flac');
      const ext=flac?'flac':'mp3';
      const name=file.name.slice(0,-(ext.length+1))+'-edited.'+ext;
      assertVacant(dest.list().map(f=>f.name),[name]);
      const fields=Object.fromEntries(tagFields.filter(key=>(tags[key]??'')!==(originalTags.current[key]??'')).map(key=>[key,tags[key]??'']));
      temp=new File(flac
        ? await media.editFlacCopy(file.uri,{
            ...fields,
            artworkAction:tags.artworkAction??'keep',
            artworkUri:tags.artworkUri??''
          })
        : await media.editMp3Copy(file.uri,{...fields,artworkAction:tags.artworkAction??'keep',artworkUri:tags.artworkUri??''}));
      assertVacant(dest.list().map(f=>f.name),[name]);
      temp.rename(name);
      await temp.copy(dest,{overwrite:false});
      setEditing(null);
      Alert.alert('Edited copy saved','Original file preserved.');
    } catch {Alert.alert('Unable to save edited copy');}
    finally {
      try {if(temp?.exists)temp.delete();}catch{}
      lock.current=false;setBusy(false);
    }
  }
  const current = trail[trail.length-1];
  function open(next:Directory[]) {
    try {
      const list = next[next.length-1].list();
      list.sort((a,b)=>Number(b instanceof Directory)-Number(a instanceof Directory)||a.name.localeCompare(b.name));
      setEntries(list);setTrail(next);setSelected([]);setQuery('');setError('');setNewName('');
    } catch {setError('Cannot read this folder. Choose it again or check access.');}
  }
  async function pick() {
    if(lock.current)return;
    lock.current=true;setBusy(true);
    try {open([await Directory.pickDirectoryAsync()]);}
    catch { /* User may cancel the system picker. */ }
    finally {lock.current=false;setBusy(false);}
  }
  const chosen=entries.filter((e): e is File=>e instanceof File&&selected.includes(e.uri));
  const plan=renamePlan(chosen.map(e=>e.name),entries.map(e=>e.name),prefix,{suffix,find,replacement,numbering,casing,extension,template});
  type Operation = 'rename' | 'batch' | 'copy' | 'move' | 'delete' | 'folder';
  function confirm(title: string, message: string, destructive: boolean): Promise<boolean> {
    return new Promise(resolve => Alert.alert(title, message, [
      {text:'Cancel',style:'cancel',onPress:()=>resolve(false)},
      {text:'Continue',style:destructive?'destructive':'default',onPress:()=>resolve(true)},
    ],{cancelable:true,onDismiss:()=>resolve(false)}));
  }

  async function organizeMusic() {
    if(lock.current||!media||!current||!chosen.length)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    let done=0, skipped=0;
    try {
      const clean=(v:string|null,fallback:string)=>
        (v||fallback).replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_')
          .trim().slice(0,60).replace(/[. ]+$/,'')||fallback;
      const items:{uri:string;name:string;artist:string;album:string}[]=[];
      for(const f of chosen) {
        try {
          const tags=await media.inspect(f.uri);
          if(!tags.mimeType?.startsWith('audio/')){skipped++;continue;}
          items.push({uri:f.uri,name:f.name,
            artist:clean(tags.albumArtist||tags.artist,'Unknown Artist'),
            album:clean(tags.album,'Unknown Album')});
        } catch {skipped++;}
      }
      if(!items.length)throw new Error('No readable audio files selected');
      let dest:Directory;
      try {dest=await Directory.pickDirectoryAsync();}catch{return;}
      const preview=items.map(f=>f.artist+'/'+f.album+'/'+f.name).join('\n');
      if(!await confirm('Organize music?',
        'Copy '+items.length+' files to '+dest.name+
        '. Originals retained. Skipped: '+skipped+'\n'+preview.slice(0,1400),false))return;
      function folder(parent:Directory,name:string):Directory {
        const existing=parent.list().find(e=>e.name.normalize('NFC').toLowerCase()===name.normalize('NFC').toLowerCase());
        if(existing instanceof Directory)return existing;
        if(existing)throw new Error('Folder name collision: '+name);
        assertVacant(parent.list().map(e=>e.name),[name]);
        return parent.createDirectory(name);
      }
      for(const item of items) {
        const file=current.list().find((f):f is File=>f instanceof File&&f.uri===item.uri&&f.name===item.name);
        if(!file)throw new Error('Source changed');
        const target=folder(folder(dest,item.artist),item.album);
        assertVacant(target.list().map(f=>f.name),[item.name]);
        await file.copy(target,{overwrite:false});
        done++;
      }
      setNotice(done+' files organized. '+skipped+' skipped.');
    } catch(e) {
      setNotice(done+' files copied before stopping.');
      setError(e instanceof Error?e.message:'Organization failed');
    } finally {lock.current=false;setBusy(false);}
  }

  async function run(op: Operation) {
    if(lock.current || !current || (op!=='folder' && !chosen.length)) return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    let done=0, attempted=false;
    try {
      const snapshot=chosen.map(f=>({uri:f.uri,name:f.name}));
      let destination=current;
      if(op==='copy'||op==='move') {
        try { destination=await Directory.pickDirectoryAsync(); } catch { return; }
        if(destination.uri===current.uri) throw new Error('Choose a different destination folder');
      }
      const targets=op==='batch'?plan.map(r=>r.to):op==='rename'?[newName]:op==='folder'?[folderName]:snapshot.map(f=>f.name);
      if(op==='batch'&&plan.some(r=>r.problem)) throw new Error('Resolve all preview errors first');
      if(op==='rename'&&snapshot.length!==1) throw new Error('Select exactly one file');
      if(op!=='delete') assertVacant(destination.list().map(f=>f.name),targets);
      const names=op==='folder'?folderName:snapshot.map(f=>f.name).join('\n');
      const details=(op==='copy'||op==='move')?`Destination: ${destination.name}\n${names}`:op==='batch'?plan.map(r=>`${r.from} → ${r.to}`).join('\n'):op==='rename'?`${names} → ${newName}`:names;
      if(!await confirm(op==='delete'?'Permanently delete files?':`Confirm ${op}`,details.slice(0,1800)+(details.length>1800?'\n…':''),op==='delete')) return;
      if(op!=='delete') assertVacant(destination.list().map(f=>f.name),targets);
      if(op==='folder') { attempted=true; current.createDirectory(folderName); done=1; }
      else {
        for(let i=0;i<snapshot.length;i++) {
          const wanted=snapshot[i];
          const file=current.list().find((f): f is File=>f instanceof File&&f.uri===wanted.uri&&f.name===wanted.name);
          if(!file) throw new Error('Source changed: '+wanted.name);
          if(op!=='delete') assertVacant(destination.list().map(f=>f.name),[targets[i]]);
          attempted=true;
          if(op==='delete') file.delete();
          else if(op==='rename'||op==='batch') file.rename(targets[i]);
          else if(op==='copy') await file.copy(destination,{overwrite:false});
          else if(op==='move') await file.move(destination,{overwrite:false});
          done++;
        }
      }
      setNotice(`${done} operation(s) completed.`);setFolderName('');
    } catch(e) {
      setNotice(`${done} operation(s) completed before stopping.`);
      setError(e instanceof Error?e.message:'Storage operation failed. Check permissions and available space.');
    } finally {
      if(attempted) {
        try {const list=current.list();list.sort((a,b)=>Number(b instanceof Directory)-Number(a instanceof Directory)||a.name.localeCompare(b.name));setEntries(list);}
        catch {setEntries([]);setError('Cannot refresh folder. Choose it again.');}
        setSelected([]);setNewName('');
      }
      lock.current=false;setBusy(false);
    }
  }
  return <SafeAreaView style={{flex:1,backgroundColor:'#07121F'}} edges={['top','bottom','left','right']}>
    <Stack.Screen options={{title:'Files',headerShown:true}} />
    <FlatList data={entries.filter(e=>e.name.toLowerCase().includes(query.toLowerCase()))} keyExtractor={e=>e.uri} keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:12,gap:8}} ListHeaderComponent={<View style={{gap:10,paddingBottom:12}}>
      <Text style={{...text,fontSize:22,fontWeight:'600'}}>Kitsura Files</Text>
      <Text style={muted}>Browse folders you explicitly grant access to. Only modify files that are not in active transfers. Deletion is permanent; batches stop on the first error.</Text>
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}><Action label="Choose folder" disabled={busy} onPress={()=>void pick()}/><Action label="Up" disabled={busy||trail.length<2} onPress={()=>open(trail.slice(0,-1))}/><Action label="Refresh" disabled={busy||!current} onPress={()=>open(trail)}/></View>
      <Text style={text}>{trail.map(d=>d.name).join(' / ')||'No folder selected'}</Text>
      {!!notice&&<Text style={muted}>{notice}</Text>}{!!error&&<Text accessibilityRole="alert" style={{color:'#FF8080'}}>{error}</Text>}
      {!!current&&<View style={{gap:8}}><TextInput editable={!busy} value={folderName} onChangeText={setFolderName} placeholder="New folder name" placeholderTextColor="#83C8FF" style={{...text,padding:10,backgroundColor:'#101D2B'}}/><Action label="Create folder" disabled={busy||!folderName.trim()} onPress={()=>void run('folder')}/></View>}
      {!!current&&<TextInput editable={!busy} value={query} onChangeText={setQuery} placeholder="Filter by filename" placeholderTextColor="#83C8FF" style={{...text,padding:10,backgroundColor:'#101D2B'}}/>}
      {!!current&&<FileTools key={current.uri} current={current} selected={chosen} busy={busy} setBusy={setBusy} lock={lock}/>}
      {chosen.length>0&&<View style={{gap:8,padding:10,backgroundColor:'#101D2B'}}><Text style={text}>Batch rename preview · {chosen.length} files</Text><TextInput editable={!busy} value={prefix} onChangeText={setPrefix} placeholder="Prefix, e.g. Album-" placeholderTextColor="#83C8FF" style={{...text,borderWidth:1,borderColor:'#124B80',padding:10}}/>
      {([['Suffix',suffix,setSuffix],['Find text',find,setFind],['Replace with',replacement,setReplacement],['Extension',extension,setExtension],['Template: {name} - {number}',template,setTemplate]] as const).map(([label,value,change])=><TextInput key={label} editable={!busy} value={value} onChangeText={change} placeholder={label} placeholderTextColor="#83C8FF" style={{...text,padding:10,borderWidth:1,borderColor:'#124B80'}}/>)}
      <Action label={numbering?'Numbering: On':'Numbering: Off'} disabled={busy} onPress={()=>setNumbering(v=>!v)}/>
      <Action label={'Case: '+casing} disabled={busy} onPress={()=>setCasing(v=>v==='Original'?'Uppercase':v==='Uppercase'?'Lowercase':'Original')}/>
      <Text style={muted}>Changing extensions does not convert file formats.</Text>
      {chosen.length===1&&<><TextInput editable={!busy} value={newName} onChangeText={setNewName} placeholder="Full new filename (include extension)" placeholderTextColor="#83C8FF" style={{...text,padding:10,backgroundColor:'#07121F'}}/>{['mp3','flac'].some(ext=>chosen[0].name.toLowerCase().endsWith('.'+ext))&&<>
      <Action label="Edit media tags" disabled={busy||!media} onPress={()=>void loadTags(chosen[0].uri)}/>
      {editing===chosen[0].uri&&<View style={{gap:8}}>
        {tagFields.map(key=><TextInput key={key} editable={!busy} value={tags[key]??''} onChangeText={v=>setTags(old=>({...old,[key]:v}))} placeholder={key} placeholderTextColor="#83C8FF" style={{...text,padding:10,backgroundColor:'#07121F'}}/>)}
        <Text style={muted}>Album artwork</Text>
        <Text style={text}>{tags.artworkAction==='replace'
          ? tags.artworkName : tags.artworkAction==='remove'
          ? 'Remove artwork from edited copy' : 'Keep original artwork'}</Text>
        {tags.artworkAction==='replace'&&!!tags.artworkUri&&
          <Image source={{uri:tags.artworkUri}}
            resizeMode="contain"
            accessibilityLabel="Selected album artwork"
            style={{width:160,height:160,alignSelf:'center',borderRadius:8,backgroundColor:'#07121F'}}/>
        }
        {(!tags.artworkAction||tags.artworkAction==='keep')&&!!tags.originalArtwork&&
          <Image source={{uri:tags.originalArtwork}}
            resizeMode="contain"
            accessibilityLabel="Original album artwork"
            style={{width:160,height:160,alignSelf:'center'}}/>
        }
        <>
        <Action label="Choose artwork"  disabled={busy} onPress={()=>void pickArtwork()}/>
        <Action label="Remove artwork" disabled={busy} onPress={()=>setTags(old=>({...old,artworkAction:'remove'}))}/>
        <Action label="Keep original artwork" disabled={busy} onPress={()=>setTags(old=>({...old,artworkAction:'keep'}))}/>
        <Text style={muted}>Disc: 1 or 1/2. Genre description takes precedence over numeric genre code.</Text></>
        <Action label="Save edited copy" disabled={busy} onPress={()=>void saveTags(chosen[0])}/>
        <Action label="Close editor" disabled={busy} onPress={()=>setEditing(null)}/>
      </View>}
      </>}
      {!!archive&&<View style={{gap:8,padding:10,backgroundColor:'#07121F'}}>
        <Text style={text}>Archive manager</Text>
        <TextInput secureTextEntry editable={!busy}
          value={archivePassword} onChangeText={setArchivePassword}
          placeholder="7z password (optional)"
          placeholderTextColor="#83C8FF"
          autoCapitalize="none" autoCorrect={false}
          style={{...text,padding:10,borderWidth:1,borderColor:'#124B80'}}/>
        <Action label={'Compression format: '+archiveFormat}
          disabled={busy} onPress={()=>setArchiveFormat(v=>v==='7z'?'zip':'7z')}/>
        <Action label="Compress selected file"
          disabled={busy} onPress={()=>void archiveOperation(chosen[0],'compress')}/>
        {/\.(7z|zip)$/i.test(chosen[0].name)&&<>
          <Action label="Inspect archive" disabled={busy}
            onPress={()=>void archiveOperation(chosen[0],'inspect')}/>
          <Action label="Extract archive" disabled={busy}
            onPress={()=>void archiveOperation(chosen[0],'extract')}/>
        </>}
      </View>}
      <Action label="Inspect media metadata" disabled={busy} onPress={()=>void inspectMedia(chosen[0].uri)}/><Action label="Rename file" disabled={busy||!newName.trim()} onPress={()=>void run('rename')}/></>}
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}><Action label="Apply batch rename" disabled={busy||plan.some(r=>!!r.problem)} onPress={()=>void run('batch')}/><Action label="Organize music" disabled={busy||!media} onPress={()=>void organizeMusic()}/><Action label="Copy to folder" disabled={busy} onPress={()=>void run('copy')}/><Action label="Move to folder" disabled={busy} onPress={()=>void run('move')}/><Action label="Delete files" disabled={busy} onPress={()=>void run('delete')}/></View><Action label="Clear selection" disabled={busy} onPress={()=>setSelected([])}/>{plan.slice(0,100).map((r,i)=><Text key={i} style={r.problem?{color:'#FF8080'}:muted}>{r.from} → {r.to}{r.problem?' · '+r.problem:''}</Text>)}</View>}
    </View>} ListEmptyComponent={<Text style={muted}>{current?'No matching files':'Select a folder to begin.'}</Text>} renderItem={({item})=>{
      const folder=item instanceof Directory;
      const checked=selected.includes(item.uri);
      return <Pressable accessibilityRole="button" accessibilityState={{selected:checked,disabled:busy}} disabled={busy} onPress={()=>folder?open([...trail,item]):setSelected(old=>checked?old.filter(id=>id!==item.uri):old.length<100?[...old,item.uri]:old)} style={{padding:12,backgroundColor:'#101D2B',borderWidth:1,borderColor:checked?'#00D9FF':'#124B80',gap:4}}><Text style={text}>{folder?'Folder · ':checked?'✓ ':''}{item.name}</Text><Text style={muted}>{folder?'Open folder':'Select file for operations'}</Text></Pressable>;
    }}/>
  </SafeAreaView>;
}
