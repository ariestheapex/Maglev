import React, { useRef, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { Stack } from 'expo-router';
import { Directory, File } from 'expo-file-system';
import { SafeAreaView } from 'react-native-safe-area-context';
import { renamePlan } from '../utils/fileManager/renamePlan';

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
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const current = trail[trail.length-1];
  function open(next:Directory[]) {
    try {
      const list = next[next.length-1].list();
      list.sort((a,b)=>Number(b instanceof Directory)-Number(a instanceof Directory)||a.name.localeCompare(b.name));
      setEntries(list);setTrail(next);setSelected([]);setQuery('');setError('');
    } catch {setError('Cannot read this folder. Choose it again or check access.');}
  }
  async function pick() {
    if(lock.current)return;
    lock.current=true;setBusy(true);
    try {open([await Directory.pickDirectoryAsync()]);}
    catch { /* User may cancel the system picker. */ }
    finally {lock.current=false;setBusy(false);}
  }
  const chosen=entries.filter(e=>e instanceof File&&selected.includes(e.uri));
  const plan=renamePlan(chosen.map(e=>e.name),entries.map(e=>e.name),prefix);
  return <SafeAreaView style={{flex:1,backgroundColor:'#07121F'}} edges={['top','bottom','left','right']}>
    <Stack.Screen options={{title:'Files',headerShown:true}} />
    <FlatList data={entries.filter(e=>e.name.toLowerCase().includes(query.toLowerCase()))} keyExtractor={e=>e.uri} keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:12,gap:8}} ListHeaderComponent={<View style={{gap:10,paddingBottom:12}}>
      <Text style={{...text,fontSize:22,fontWeight:'600'}}>Kitsura Files</Text>
      <Text style={muted}>Browse folders you explicitly grant access to. Batch rename is preview-only in this build.</Text>
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}><Action label="Choose folder" disabled={busy} onPress={()=>void pick()}/><Action label="Up" disabled={busy||trail.length<2} onPress={()=>open(trail.slice(0,-1))}/><Action label="Refresh" disabled={busy||!current} onPress={()=>open(trail)}/></View>
      <Text style={text}>{trail.map(d=>d.name).join(' / ')||'No folder selected'}</Text>
      {!!error&&<Text accessibilityRole="alert" style={{color:'#FF8080'}}>{error}</Text>}
      {!!current&&<TextInput value={query} onChangeText={setQuery} placeholder="Filter by filename" placeholderTextColor="#83C8FF" style={{...text,padding:10,backgroundColor:'#101D2B'}}/>}
      {chosen.length>0&&<View style={{gap:8,padding:10,backgroundColor:'#101D2B'}}><Text style={text}>Batch rename preview · {chosen.length} files</Text><TextInput value={prefix} onChangeText={setPrefix} placeholder="Prefix, e.g. Album-" placeholderTextColor="#83C8FF" style={{...text,borderWidth:1,borderColor:'#124B80',padding:10}}/><Action label="Clear selection" onPress={()=>setSelected([])}/>{plan.slice(0,100).map((r,i)=><Text key={i} style={r.problem?{color:'#FF8080'}:muted}>{r.from} → {r.to}{r.problem?' · '+r.problem:''}</Text>)}</View>}
    </View>} ListEmptyComponent={<Text style={muted}>{current?'No matching files':'Select a folder to begin.'}</Text>} renderItem={({item})=>{
      const folder=item instanceof Directory;
      const checked=selected.includes(item.uri);
      return <Pressable accessibilityRole="button" accessibilityState={{selected:checked,disabled:busy}} disabled={busy} onPress={()=>folder?open([...trail,item]):setSelected(old=>checked?old.filter(id=>id!==item.uri):old.length<100?[...old,item.uri]:old)} style={{padding:12,backgroundColor:'#101D2B',borderWidth:1,borderColor:checked?'#00D9FF':'#124B80',gap:4}}><Text style={text}>{folder?'Folder · ':checked?'✓ ':''}{item.name}</Text><Text style={muted}>{folder?'Open folder':'Select for batch preview'}</Text></Pressable>;
    }}/>
  </SafeAreaView>;
}
