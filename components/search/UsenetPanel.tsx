import React,{useState} from 'react';
import { View,Text,TextInput,Pressable,FlatList } from 'react-native';
import type { useUsenetSearch } from '../../utils/search/useUsenetSearch';
export function UsenetPanel({search,onInteraction}:{search:ReturnType<typeof useUsenetSearch>;onInteraction:()=>void}) {
 const [endpoint,setEndpoint]=useState(''),[key,setKey]=useState(''),[filter,setFilter]=useState('All');
 const text={color:'#F0F8FF'}, accent={color:'#00D9FF'}, muted={color:'#83C8FF'};
 const field={backgroundColor:'#101D2B',borderColor:'#124B80',borderWidth:1,padding:12,borderRadius:6,color:'#F0F8FF'};
 if(!search.configured)return <View style={{padding:12,gap:10}} onTouchStart={onInteraction}>
 <Text style={text}>Usenet · Newznab indexer</Text>
 <Text style={muted}>Use your own HTTPS indexer and API key. Credentials stay in this search session. No Kitsura account. Downloads require the future native NZBGet integration.</Text>
 <TextInput style={field} value={endpoint} onChangeText={setEndpoint} autoCapitalize="none" autoCorrect={false} placeholder="https://your-indexer.example" placeholderTextColor="#83C8FF"/>
 <TextInput style={field} value={key} onChangeText={setKey} autoCapitalize="none" secureTextEntry placeholder="Indexer API key" placeholderTextColor="#83C8FF"/>
 <Pressable onPress={()=>{if(search.configure(endpoint,key))setKey('');}}><Text style={accent}>Enable Usenet search</Text></Pressable>
 <Text style={muted}>{search.error}</Text></View>;
 const formats=['All',...new Set(search.rows.map(r=>r.quality))];
 return <View style={{flex:1,padding:12,gap:8}} onTouchStart={onInteraction}>
 <Pressable onPress={()=>{search.disconnect();setFilter('All');}}><Text style={accent}>Disconnect indexer</Text></Pressable>
 <Text style={text}>{search.busy?'Searching…':search.ready?search.rows.length+' unique results':'Enter a search query'}</Text>
 <Text style={muted}>{search.error}</Text>
 <Text style={muted}>Quality inferred from release names. Downloads not yet available.</Text>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{formats.map(f=><Pressable key={f} onPress={()=>setFilter(f)}><Text style={f===filter?accent:muted}>{f}</Text></Pressable>)}</View>
 <FlatList data={search.rows.filter(r=>filter==='All'||!formats.includes(filter)||r.quality===filter)} keyExtractor={r=>r.id} renderItem={({item})=><View style={{...field,marginBottom:6}}><Text style={text}>{item.title}</Text><Text style={muted}>{item.quality} · {item.bytes===undefined?'Unknown size':(item.bytes/1048576).toFixed(1)+' MiB'}</Text></View>}/>
 </View>;
}
