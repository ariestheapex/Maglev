import { useEffect, useState } from 'react';
import { normalizeIndexer, searchNewznab, type Indexer, type UsenetRow } from './newznab';
export function useUsenetSearch(query:string, enabled:boolean, category:string) {
 const [cfg,setCfg]=useState<Indexer|null>(null);
 const [result,setResult]=useState<{query:string;category:string;cfg:Indexer;rows:UsenetRow[]}|null>(null);
 const [error,setError]=useState('');
 const [finished,setFinished]=useState<{query:string;category:string;cfg:Indexer}|null>(null);
 function configure(endpoint:string,apiKey:string) {
  try { const normalized=normalizeIndexer(endpoint); if(!apiKey.trim()) throw new Error(); setCfg({endpoint:normalized,apiKey:apiKey.trim()});setError('');setResult(null);setFinished(null); return true; }
  catch {setError('Enter a valid HTTPS indexer URL and API key.');return false;}
 }
 function disconnect(){setCfg(null);setResult(null);setFinished(null);setError('');}
 useEffect(()=>{
  setResult(null);setFinished(null);
  if(!cfg||!enabled||query.length<2)return;
  let live=true; const ctl=new AbortController();setError('');
  const timeout=setTimeout(()=>ctl.abort(),15000);
  const debounce=setTimeout(()=>{void searchNewznab(cfg,query,category,ctl.signal).then(rows=>{if(live)setResult({query,category,cfg,rows});}).catch(()=>{if(live)setError('Indexer search failed. Check HTTPS URL, API key and network.');}).finally(()=>{if(live)setFinished({query,category,cfg});clearTimeout(timeout);});},400);
  return()=>{live=false;clearTimeout(debounce);clearTimeout(timeout);ctl.abort();};
 },[query,enabled,category,cfg]);
 const matches=(x:{query:string;category:string;cfg:Indexer}|null)=>!!x&&x.query===query&&x.category===category&&x.cfg===cfg;
 return {configured:!!cfg,ready:enabled&&matches(result),rows:enabled&&matches(result)?result!.rows:[],busy:!!cfg&&enabled&&query.length>=2&&!matches(finished),error,configure,disconnect};
}
