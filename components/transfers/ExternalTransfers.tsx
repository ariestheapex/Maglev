import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView } from 'react-native';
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
      return { network, status: s.status.DownloadPaused ? 'Engine paused' : 'Engine running', speed: number(s.status.DownloadRate), rows: s.queue.map(r => ({ id: String(r.NZBID), name: r.NZBName, state: r.Status, total: number(r.FileSizeMB) * 1048576, done: Math.max(0, number(r.FileSizeMB) - number(r.RemainingSizeMB)) * 1048576 })) };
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
    <Text style={muted}>Live queue overview. Manage individual downloads in their network panels. Engines are not started automatically.</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {(['All', ...networks] as const).map(n => <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: filter === n }} onPress={() => setFilter(n)} style={{ padding: 10, borderWidth: 1, borderColor: filter === n ? '#00D9FF' : '#124B80', backgroundColor: '#101D2B' }}><Text style={{ color: '#F0F8FF' }}>{n}</Text></Pressable>)}
    </View>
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
          </View>;
        })}
      </View>;
    })}
  </ScrollView>;
}
