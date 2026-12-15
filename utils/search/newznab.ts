import { extractBlocks, tagText, tagAttr, torznabAttrs, toInt } from './text';
export type UsenetRow = { id: string; title: string; bytes?: number; quality: string; published?: string; nzbLink?: string };
export type Indexer = { endpoint: string; apiKey: string };
export function normalizeIndexer(endpoint: string): string {
 const url = new URL(endpoint.trim());
 if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('Use an HTTPS indexer endpoint');
 const path = url.pathname.replace(/\/+$/, '');
 url.pathname = path.endsWith('/api') ? path : path + '/api';
 return url.toString();
}
const codes: Record<string, number> = { movies:2000,tv:5000,music:3000,apps:4000,games:4050,books:7000,anime:5070,other:8000 };
export function parseNewznab(xml: string): UsenetRow[] {
 if (/<error\b/i.test(xml) || !/<rss[\s>]/i.test(xml) || !/<channel[\s>]/i.test(xml)) throw new Error('Invalid indexer response');
 const rows = new Map<string,UsenetRow>();
 for (const item of extractBlocks(xml,'item')) {
  const title = tagText(item,'title'); if (!title) continue;
  const attrs = torznabAttrs(item);
  const cats = (attrs.category ?? []).map(Number);
  const category = Number(tagText(item,'category'));
  if (cats.some(n=>n>=6000&&n<7000) || (category>=6000&&category<7000)) continue;
  const size = toInt(attrs.size?.[0] ?? tagAttr(item,'enclosure','length'));
  const bytes = size !== undefined && size>=0 && Number.isSafeInteger(size) ? size : undefined;
  const id = JSON.stringify([title.trim().toLowerCase(),bytes??null]);
  const quality = /\b(2160p|1080p|720p|480p|4K|FLAC|ALAC|MP3|AAC|WAV)\b/i.exec(title)?.[0].toUpperCase() ?? 'Unknown';
  if (!rows.has(id)) rows.set(id,{id,title,bytes,quality,published:tagText(item,'pubDate'),nzbLink:tagAttr(item,'enclosure','url') ?? tagText(item,'link')});
  if (rows.size>=100) break;
 }
 return [...rows.values()];
}
export async function searchNewznab(cfg: Indexer, query: string, category: string, signal: AbortSignal): Promise<UsenetRow[]> {
 const url = new URL(normalizeIndexer(cfg.endpoint));
 url.searchParams.set('t','search'); url.searchParams.set('q',query); url.searchParams.set('apikey',cfg.apiKey); url.searchParams.set('limit','100');
 if (Object.prototype.hasOwnProperty.call(codes,category)) url.searchParams.set('cat',String(codes[category]));
 if (category==='adult') return [];
 const response=await fetch(url.toString(),{signal,credentials:'omit',redirect:'error',headers:{Accept:'application/rss+xml, application/xml, text/xml'}});
 if(!response.ok || response.redirected) throw new Error('Indexer request rejected');
 const body=await response.text();
 if(body.length>2_000_000) throw new Error('Indexer response too large');
 return parseNewznab(body);
}
