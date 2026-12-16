import React, { useState, type MutableRefObject } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { File } from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo-modules-core';

const lan = requireOptionalNativeModule<{
  send(address:string,port:number,fingerprint:string,pin:string,files:string):Promise<string>;
  discover():Promise<string>;
}>('KitsuraLan');
const muted={color:'#83C8FF'};
const field={color:'#F0F8FF',padding:10,borderColor:'#124B80',borderWidth:1};
export function LanSender({selected,busy,setBusy,lock}:{selected:File[];busy:boolean;setBusy:(v:boolean)=>void;lock:MutableRefObject<boolean>}) {
  const [open,setOpen]=useState(false);
  const [address,setAddress]=useState('');
  const [port,setPort]=useState('53317');
  const [fingerprint,setFingerprint]=useState('');
  const [pin,setPin]=useState('');
  const [peers,setPeers]=useState<{address:string;port:number;alias:string;fingerprint:string}[]>([]);
  async function discover(){
    if(!lan||lock.current)return;lock.current=true;setBusy(true);
    try{const found=JSON.parse(await lan.discover());setPeers(found);if(!found.length)Alert.alert('No announcement heard','Refresh discovery or reopen LocalSend on the other device, then try again. Manual entry is still available.');}
    catch{Alert.alert('Discovery unavailable','Check Wi-Fi and local network permissions.');}
    finally{lock.current=false;setBusy(false);}
  }
  async function send() {
    if(!lan||lock.current||!selected.length)return;
    const number=Number(port);
    if(!Number.isInteger(number)||number<1||number>65535||!address.trim()||! /^[0-9a-f]{64}$/i.test(fingerprint.trim().replace(/:/g,''))){Alert.alert('Receiver details required','Enter its private IPv4 address, port and independently verified certificate fingerprint.');return;}
    lock.current=true;setBusy(true);
    try {
      const files=selected.map(f=>({uri:f.uri,name:f.name}));
      const confirmed=await new Promise<boolean>(resolve=>Alert.alert('Send files over LAN?',`${files.length} file(s) to ${address}:${number}. Only continue if you verified this receiver certificate on a trusted device.`,[{text:'Cancel',style:'cancel',onPress:()=>resolve(false)},{text:'Send',onPress:()=>resolve(true)}],{cancelable:true,onDismiss:()=>resolve(false)}));
      if(!confirmed)return;
      const result=JSON.parse(await lan.send(address,number,fingerprint,pin,JSON.stringify(files))) as {sent:number;requested:number};
      Alert.alert('LAN transfer finished',`${result.sent} of ${result.requested} files accepted and uploaded. Originals retained.`);
    } catch(e) {Alert.alert('LAN transfer unsuccessful',e instanceof Error?e.message:'Check receiver and connection.');}
    finally {setPin('');lock.current=false;setBusy(false);}
  }
  if(!lan||!selected.length)return null;
  return <View style={{gap:8}}>
    <Pressable accessibilityRole="button" disabled={busy} onPress={()=>setOpen(v=>!v)} style={{padding:10,borderColor:'#124B80',borderWidth:1}}><Text style={{color:'#00D9FF'}}>{open?'Close direct LAN sender':'Direct LAN sender (experimental)'}</Text></Pressable>
    {open&&<>
      <Text style={muted}>Send to a LocalSend v2 HTTPS receiver on your private network. Keep Kitsura open and accept on the receiver. Verify the receiver certificate separately. Discovery listens for announcements; it does not authenticate peers.</Text>
      <Pressable disabled={busy} accessibilityRole="button" onPress={()=>void discover()} style={{padding:10,borderColor:'#124B80',borderWidth:1}}><Text style={{color:'#00D9FF'}}>Listen for nearby LocalSend devices</Text></Pressable>
      {peers.map(peer=><View key={peer.address+':'+peer.port} style={{gap:4}}><Pressable disabled={busy} onPress={()=>{setAddress(peer.address);setPort(String(peer.port));setFingerprint('');}} style={{padding:8,borderWidth:1,borderColor:'#124B80'}}><Text style={{color:'#F0F8FF'}}>{peer.alias} · {peer.address}:{peer.port}</Text></Pressable><Text selectable style={muted}>Unverified announced fingerprint: {peer.fingerprint}</Text></View>)}
      <TextInput editable={!busy} value={address} onChangeText={setAddress} autoCorrect={false} autoCapitalize="none" placeholder="Receiver IPv4 address" placeholderTextColor="#83C8FF" style={field}/>
      <TextInput editable={!busy} value={port} onChangeText={setPort} keyboardType="number-pad" placeholder="Receiver port" placeholderTextColor="#83C8FF" style={field}/>
      <TextInput editable={!busy} value={fingerprint} onChangeText={setFingerprint} autoCorrect={false} autoCapitalize="none" placeholder="Verified SHA-256 certificate fingerprint" placeholderTextColor="#83C8FF" style={field}/>
      <TextInput editable={!busy} value={pin} onChangeText={setPin} secureTextEntry keyboardType="number-pad" placeholder="Receiver PIN (optional)" placeholderTextColor="#83C8FF" style={field}/>
      <Pressable accessibilityRole="button" disabled={busy} onPress={()=>void send()} style={{padding:10,borderColor:'#124B80',borderWidth:1,opacity:busy?0.5:1}}><Text style={{color:'#00D9FF'}}>Send {selected.length} selected file(s)</Text></Pressable>
    </>}
  </View>;
}
