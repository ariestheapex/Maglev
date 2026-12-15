import { releaseQuality } from '../../utils/search/releaseQuality';
import React,{useState} from 'react';
import { View,Text,TextInput,Pressable,FlatList,ScrollView } from 'react-native';
import { UsenetEnginePanel } from './UsenetEnginePanel';
import type { useUsenetSearch } from '../../utils/search/useUsenetSearch';
export function UsenetPanel({search,onInteraction}:{search:ReturnType<typeof useUsenetSearch>;onInteraction:()=>void}) {
 const [endpoint,setEndpoint]=useState(''),[key,setKey]=useState(''),[filter,setFilter]=useState('All');
 const [engineRunning,setEngineRunning]=useState(false),[queueBusy,setQueueBusy]=useState(false),[queueMessage,setQueueMessage]=useState('');
 const text={color:'#F0F8FF'}, accent={color:'#00D9FF'}, muted={color:'#83C8FF'};
 const field={backgroundColor:'#101D2B',borderColor:'#124B80',borderWidth:1,padding:12,borderRadius:6,color:'#F0F8FF'};
 if(!search.configured)return <ScrollView contentContainerStyle={{padding:12,gap:10}} onTouchStart={onInteraction}>
 <UsenetEnginePanel onRunning={setEngineRunning}/>
 <Text style={text}>Usenet · Newznab indexer</Text>
 <Text style={muted}>Use your own HTTPS indexer and API key. Credentials stay in this search session. No Kitsura account. Use the local engine for NZB imports and downloads when the binary is packaged.</Text>
 <TextInput style={field} value={endpoint} onChangeText={setEndpoint} autoCapitalize="none" autoCorrect={false} placeholder="https://your-indexer.example" placeholderTextColor="#83C8FF"/>
 <TextInput style={field} value={key} onChangeText={setKey} autoCapitalize="none" secureTextEntry placeholder="Indexer API key" placeholderTextColor="#83C8FF"/>
 <Pressable onPress={()=>{if(search.configure(endpoint,key))setKey('');}}><Text style={accent}>Enable Usenet search</Text></Pressable>
 <Text style={muted}>{search.error}</Text></ScrollView>;
 const formats=['All',...new Set(search.rows.flatMap(r=>releaseQuality(r.title)))];
 return <View style={{flex:1,padding:12}} onTouchStart={onInteraction}>
 <FlatList keyboardShouldPersistTaps="handled" ListHeaderComponent={<View style={{gap:8,paddingBottom:8}}>
 <UsenetEnginePanel onRunning={setEngineRunning}/>
 <Pressable onPress={()=>{search.disconnect();setFilter('All');}}><Text style={accent}>Disconnect indexer</Text></Pressable>
 <Text style={text}>{search.busy?'Searching…':search.ready?search.rows.length+' unique results':'Enter a search query'}</Text>
 <Text style={muted}>{search.error}</Text>
 <Text style={muted}>Quality inferred from release names. Downloads require the running local engine.</Text>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{formats.map(f=><Pressable key={f} onPress={()=>setFilter(f)}><Text style={f===filter?accent:muted}>{f}</Text></Pressable>)}</View>
 {!!queueMessage&&<Text style={muted}>{queueMessage}</Text>}
 </View>} data={search.rows.filter(r=>filter==='All'||!formats.includes(filter)||releaseQuality(r.title).some(q=>q===filter))} keyExtractor={r=>r.id} renderItem={({item})=><View style={{...field,marginBottom:6}}><Text style={text}>{item.title}</Text><Text style={muted}>{releaseQuality(item.title).join(' / ')} (inferred) · {item.bytes===undefined?'Unknown size':(item.bytes/1048576).toFixed(1)+' MiB'}</Text>{engineRunning&&item.nzbLink&&<Pressable disabled={queueBusy} onPress={async()=>{setQueueBusy(true);setQueueMessage('');try{const id=await search.download(item);setQueueMessage('Queued NZB #'+id);}catch{setQueueMessage('Could not queue NZB. Only same-origin HTTPS links are supported.');}finally{setQueueBusy(false);}}}><Text style={accent}>Queue NZB</Text></Pressable>}</View>}/>
 </View>;
}
