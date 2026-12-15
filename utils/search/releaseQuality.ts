// Release-name hints, not verified file metadata. No network requests.
export const QUALITY_OPTIONS = ['All','2160p / 4K','1080p','720p','SD','FLAC / ALAC','MP3 / AAC','Unknown'] as const;
export type ReleaseQuality = typeof QUALITY_OPTIONS[number];
export function releaseQuality(name: string): Exclude<ReleaseQuality,'All'>[] {
  const has = (pattern: string) => new RegExp('(?:^|[^a-z0-9])(?:'+pattern+')(?:$|[^a-z0-9])','i').test(name);
  const hints: Exclude<ReleaseQuality,'All'>[] = [];
  if (has('2160p|4k|uhd')) hints.push('2160p / 4K');
  if (has('1080[pi]')) hints.push('1080p');
  if (has('720p')) hints.push('720p');
  if (has('480p|576p|360p|sd')) hints.push('SD');
  if (has('flac|alac')) hints.push('FLAC / ALAC');
  if (has('mp3|aac')) hints.push('MP3 / AAC');
  return hints.length ? hints : ['Unknown'];
}
export function passesTorrentDiscovery(row: {name:string;directUrl?:string;sources:readonly string[]}, quality:ReleaseQuality, corroborated:boolean):boolean {
  if (row.directUrl) return true;
  return (quality==='All'||releaseQuality(row.name).includes(quality)) && (!corroborated||new Set(row.sources).size>=2);
}
