import { useEffect, useRef, useState } from 'react';
import { soulseek, type SoulseekOffer } from './soulseekNative';
export function useSoulseekSearch(query: string, enabled: boolean) {
 const [connected,setConnected]=useState(false), [rows,setRows]=useState<SoulseekOffer[]>([]), [busy,setBusy]=useState(false), [error,setError]=useState('');
 const [resultQuery,setResultQuery]=useState('');
 const generation=useRef(0);
 async function connect(u:string,p:string){try{setError(''); if(!soulseek)throw Error(); await soulseek.connect(u,p);setConnected(true);}catch{setError('Connection failed. Check network credentials and connectivity.');setConnected(false);}}
 async function disconnect(){try{await soulseek?.disconnect();generation.current++;setConnected(false);setRows([]);setBusy(false);setResultQuery('');}catch{setError('Finish the active download before disconnecting.');}}
 useEffect(()=>{const mine=++generation.current;setRows([]);setResultQuery('');setBusy(false);if(!connected||!enabled||query.length<2||!soulseek)return; const native=soulseek;let id:string|undefined; let timer:ReturnType<typeof setTimeout>|undefined; let cancelled=false;setBusy(true);setResultQuery(query);setError('');
 const valid=()=>!cancelled&&generation.current===mine;
 async function run(){try{id=await native.search(query);if(!valid()){await native.stopSearch(id);return;}for(let i=0;i<10&&valid();i++){await new Promise<void>(resolve=>setTimeout(resolve,750));if(!valid())break;const next=await native.snapshot(id);if(valid())setRows(next);} }catch{if(valid())setError('Soulseek search failed. Reconnect if needed.');}finally{if(id)void native.stopSearch(id).catch(()=>{});if(valid())setBusy(false);}}
 timer=setTimeout(()=>void run(),400);return()=>{cancelled=true;if(timer)clearTimeout(timer);if(id)void native.stopSearch(id).catch(()=>{});};},[query,enabled,connected]);
 return {connected,rows:resultQuery===query?rows:[],busy:connected&&enabled&&query.length>=2&&(resultQuery!==query||busy),error,connect,disconnect};
}
