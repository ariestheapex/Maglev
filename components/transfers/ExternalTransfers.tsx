import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView, Alert } from 'react-native';
import { Directory } from 'expo-file-system';
import { ariaNative, type AriaSnapshot } from '../../utils/search/ariaNative';
import { soulseek, type SoulseekTransfer } from '../../utils/search/soulseekNative';
import { usenetNative, type NzbSnapshot } from '../../utils/search/usenetNative';

type Network = 'Soulseek' | 'Usenet' | 'aria2';
type Row = { id: string; name: string; state: string; total: number; done: number; speed?: number };
type Result = { network: Network; rows: Row[]; status: string; speed?: number };
const networks: Network[] = ['Soulseek', 'Usenet', 'aria2'];
const number = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; };
const leaf = (s: string) => s.split(/[\\/]/).pop() || 'Download';
const mib = (n: number) => `${(n / 1048576).toFixed(1)} MiB`;
async function read(network: Network): Promise<Result> {
  const empty = (status: string): Result => ({ network, rows: [], status });
  try {
    if (network === 'Soulseek') {
      if (!soulseek) return empty('Native module unavailable');
      const entries: SoulseekTransfer[] = await soulseek.queueSnapshot();
      return { network, status: 'Queue available', rows: entries.map(r => ({ id: r.id, name: r.name, state: r.state, total: number(r.bytes), done: number(r.received) })) };
    }
    if (network === 'Usenet') {
      if (!usenetNative || !await usenetNative.available()) return empty('Native engine unavailable');
      if (!await usenetNative.running()) return empty('Engine stopped');
      const s = JSON.parse(await usenetNative.snapshot()) as NzbSnapshot;
      const rows: Row[] = s.queue.map(r => ({ id: String(r.NZBID), name: r.NZBName, state: r.Status, total: number(r.FileSizeMB) * 1048576, done: Math.max(0, number(r.FileSizeMB) - number(r.RemainingSizeMB)) * 1048576 }));
      try {
        const history = JSON.parse(await usenetNative.history()) as {NZBID:number;NZBName:string;Status:string;FileSizeMB:number}[];
        for (const r of history.slice(0,100)) if (!rows.some(x=>x.id===String(r.NZBID))) rows.push({id:String(r.NZBID),name:r.NZBName,state:r.Status,total:number(r.FileSizeMB)*1048576,done:r.Status==='SUCCESS/ALL'?number(r.FileSizeMB)*1048576:0});
      } catch { /* Queue remains usable if history is unavailable. */ }
      return { network, status: s.status.DownloadPaused ? 'Engine paused' : 'Engine running', speed: number(s.status.DownloadRate), rows };
    }
    if (!ariaNative || !await ariaNative.available()) return empty('Native engine unavailable');
    if (!await ariaNative.running()) return empty('Engine stopped');
    const s = JSON.parse(await ariaNative.snapshot()) as AriaSnapshot;
    const rows = new Map<string, Row>();
    for (const r of [...s.stopped, ...s.waiting, ...s.active]) rows.set(r.gid, { id: r.gid, name: leaf(r.files?.[0]?.path || r.gid), state: r.status, total: number(r.totalLength), done: number(r.completedLength), speed: number(r.downloadSpeed) });
    return { network, status: 'Engine running', rows: [...rows.values()] };
  } catch { return empty('Queue temporarily unavailable'); }
}

export function ExternalTransfers({ focused }: { focused: boolean }) {
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const lock = React.useRef(false);
  const [error, setError] = useState('');
  type Action = 'Pause' | 'Resume' | 'Cancel' | 'Export';

  function actions(n: Network, r: Row): Action[] {
    const state = r.state.toLowerCase();
    if (n === 'Soulseek') {
      if (state === 'downloading') return ['Cancel'];
      if (state === 'completed') return ['Export'];
    } else if (n === 'aria2') {
      if (state === 'complete') return ['Export'];
      if (state === 'active' || state === 'waiting') return ['Pause', 'Cancel'];
      if (state === 'paused') return ['Resume', 'Cancel'];
    } else if (n === 'Usenet') {
      if (state === 'success/all') return ['Export'];
      if (state === 'downloading' || state === 'queued') return ['Pause', 'Cancel'];
      if (state === 'paused') return ['Resume', 'Cancel'];
    }
    return [];
  }

  async function execute(n: Network, r: Row, a: Action) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const latest = await read(n);
      const row = latest.rows.find(item => item.id === r.id);
      if (!row || !actions(n, row).includes(a)) throw new Error('Transfer changed');
      if (a === 'Export') {
        let destination: Directory;
        try { destination = await Directory.pickDirectoryAsync(); } catch { return; }
        const count = n === 'Soulseek' && soulseek ? await soulseek.exportToFolder(r.id,destination.uri)
          : n === 'aria2' && ariaNative ? await ariaNative.exportCompleted(r.id,destination.uri)
          : n === 'Usenet' && usenetNative ? await usenetNative.exportCompleted(Number(r.id),destination.uri)
          : 0;
        if (!count) throw new Error('No files exported');
        Alert.alert('Export complete',count+' file(s) copied. Originals retained.');
        return;
      }
      if (n === 'Soulseek' && soulseek) {
        const ok = await soulseek.cancelActive(r.id);
        if (!ok) throw new Error('Action rejected');
      } else if (n === 'aria2' && ariaNative) {
        await ariaNative.edit(a === 'Pause' ? 'pause' : a === 'Resume' ? 'unpause' : 'remove', r.id);
      } else if (n === 'Usenet' && usenetNative) {
        const ok = await usenetNative.edit(a === 'Pause' ? 'GroupPause' : a === 'Resume' ? 'GroupResume' : 'GroupDelete', Number(r.id));
        if (!ok) throw new Error('Action rejected');
      } else {
        throw new Error('Engine unavailable');
      }
    } catch {
      setError('Transfer action failed. Check its status, destination access, free space and filename conflicts. An interrupted export may leave partial files.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function request(n: Network, r: Row, a: Action) {
    if (a === 'Cancel') {
      Alert.alert('Cancel transfer?', r.name, [
        { text: 'Keep', style: 'cancel' },
        { text: 'Cancel transfer', style: 'destructive', onPress: () => void execute(n, r, a) },
      ]);
    } else {
      void execute(n, r, a);
    }
  }
  const [filter, setFilter] = useState<Network | 'All'>('All');
  useEffect(() => {
    if (!focused) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      await Promise.all(networks.map(async network => {
        const result = await read(network);
        if (live) setResults(old => [...old.filter(r => r.network !== network), result]);
      }));
      if (live) timer = setTimeout(() => { void poll(); }, 2500);
    };
    void poll();
    return () => { live = false; if (timer !== undefined) clearTimeout(timer); };
  }, [focused]);
  const muted = { color: '#83C8FF' };
  return <ScrollView style={{ flex: 1, backgroundColor: '#07121F' }} contentContainerStyle={{ padding: 12, gap: 12 }}>
    <Text style={{ color: '#F0F8FF', fontSize: 18, fontWeight: '600' }}>Network transfers</Text>
    <Text style={muted}>Manage supported network transfers here. Engines are not started automatically.</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {(['All', ...networks] as const).map(n => <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: filter === n }} onPress={() => setFilter(n)} style={{ padding: 10, borderWidth: 1, borderColor: filter === n ? '#00D9FF' : '#124B80', backgroundColor: '#101D2B' }}><Text style={{ color: '#F0F8FF' }}>{n}</Text></Pressable>)}
    </View>
    {error ? <Text accessibilityRole="alert" style={{ color: '#FF8080' }}>{error}</Text> : null}
    {networks.filter(n => filter === 'All' || filter === n).map(n => {
      const result = results.find(r => r.network === n);
      return <View key={n} style={{ gap: 8 }}>
        <Text style={{ color: '#00D9FF', fontWeight: '600' }}>{n} · {result?.rows.length ?? '—'}</Text>
        <Text style={muted}>{result?.status ?? 'Checking…'}{result?.speed !== undefined ? ` · ${mib(result.speed)}/s` : ''}</Text>
        {result?.rows.map(r => {
          const percent = r.total > 0 ? Math.min(100, Math.floor(r.done / r.total * 100)) : null;
          return <View key={r.id} style={{ padding: 12, gap: 6, backgroundColor: '#101D2B', borderColor: '#124B80', borderWidth: 1 }}>
            <Text style={{ color: '#F0F8FF' }} numberOfLines={2}>{r.name}</Text>
            <Text style={muted}>{r.state} · {mib(r.done)} / {r.total > 0 ? mib(r.total) : 'Unknown'}{r.speed !== undefined ? ` · ${mib(r.speed)}/s` : ''}</Text>
            {percent !== null && <View accessibilityLabel={`${percent}% downloaded`} style={{ height: 5, backgroundColor: '#124B80' }}><View style={{ height: 5, width: `${percent}%`, backgroundColor: '#00D9FF' }} /></View>}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {actions(n, r).map(a => (
                <Pressable key={a} disabled={busy} accessibilityRole="button"
                  onPress={() => request(n, r, a)}
                  style={{ padding: 10, borderWidth: 1, borderColor: '#124B80', opacity: busy ? 0.5 : 1 }}>
                  <Text style={{ color: a === 'Cancel' ? '#FF8080' : '#00D9FF' }}>{a}</Text>
                </Pressable>
              ))}
            </View>
          </View>;
        })}
      </View>;
    })}
  </ScrollView>;
}
