import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, FlatList } from 'react-native';
import { soulseek, type SoulseekOffer } from '../../utils/search/soulseekNative';
export function SoulseekPanel({ connected, onConnect, onDisconnect, rows, busy, error }: { connected: boolean; onConnect: (u: string,p: string)=>Promise<void>; onDisconnect: ()=>void; rows: SoulseekOffer[]; busy: boolean; error: string }) {
 const [user,setUser]=useState(''); const [password,setPassword]=useState(''); const [format,setFormat]=useState('All');
 const [connecting,setConnecting]=useState(false);
 const text={color:'#F0F8FF'}; const field={color:'#F0F8FF',backgroundColor:'#101D2B',borderColor:'#124B80',borderWidth:1,padding:12,borderRadius:6};
 const formats=['All',...Array.from(new Set(rows.map(r=>r.format??'Other')))];
 const visible=rows.filter(r=>format==='All'||(r.format??'Other')===format);
 if(!soulseek) return <Text style={text}>Soulseek native module unavailable in this build.</Text>;
 if(!connected) return <View style={{padding:12,gap:12}}><Text style={text}>Free Soulseek network login. No Kitsura account. Credentials travel unencrypted on this network; use a unique password. Nothing is shared automatically.</Text>
 <TextInput style={field} placeholder="Network username" placeholderTextColor="#83C8FF" autoCapitalize="none" value={user} onChangeText={setUser}/><TextInput style={field} placeholder="Network password" placeholderTextColor="#83C8FF" secureTextEntry value={password} onChangeText={setPassword}/>
 <Pressable disabled={connecting||!user.trim()||!password} onPress={async()=>{setConnecting(true);try{await onConnect(user.trim(),password);}finally{setPassword('');setConnecting(false);}}}><Text style={{color:'#00D9FF',padding:12}}>{connecting?'Connecting…':'Connect and enable Soulseek search'}</Text></Pressable><Text style={text}>{error}</Text></View>;
 return <View style={{flex:1,padding:12,gap:8}}><Pressable onPress={onDisconnect}><Text style={{color:'#00D9FF'}}>Disconnect Soulseek</Text></Pressable><Text style={text}>{rows.length} offers {busy?'· Searching…':''}</Text><Text style={text}>{error}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{formats.map(f=><Pressable key={f} onPress={()=>setFormat(f)} style={{backgroundColor:f===format?'#124B80':'#101D2B',padding:8}}><Text style={text}>{f.toUpperCase()}</Text></Pressable>)}</View><FlatList data={visible} keyExtractor={r=>JSON.stringify([r.peer,r.path,r.bytes])} renderItem={({item:r})=><View style={{...field,marginBottom:6}}><Text style={text}>{r.path.split(/[\\/]/).pop()}</Text><Text style={{color:'#83C8FF'}}>{r.peer} · {(r.bytes/1048576).toFixed(1)} MiB · {r.format??'Unknown format'} · {r.bitrateKbps??'?'} kbps</Text><Text style={{color:'#83C8FF'}}>{r.sampleRateHz??'?'} Hz · {r.bitDepth??'?'} bit (peer reported)</Text></View>}/></View>;
}
