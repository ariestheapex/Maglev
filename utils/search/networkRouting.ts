// Kitsura network routing. Only connected adapters may provide counts.
export const NETWORKS = ['torrents', 'soulseek', 'usenet', 'web'] as const;
export type Network = typeof NETWORKS[number];
export type NetworkSelection = Network | 'auto';
export type NetworkCounts = Partial<Record<Network, number>>;
export function leadingNetwork(counts: NetworkCounts): Network | undefined {
  let winner: Network | undefined;
  let max = 0;
  for (const network of NETWORKS) {
    const n = counts[network];
    if (typeof n === 'number' && Number.isFinite(n) && n > max) {
      winner = network;
      max = n;
    }
  }
  return winner;
}
export function existingNetwork(row: { directUrl?: string }): 'web' | 'torrents' {
  return row.directUrl ? 'web' : 'torrents';
}
export function existingCounts(rows: readonly { infoHash: string; directUrl?: string }[]): NetworkCounts {
  const ids = { torrents: new Set<string>(), web: new Set<string>() };
  for (const row of rows) ids[existingNetwork(row)].add(row.infoHash);
  return { torrents: ids.torrents.size, web: ids.web.size };
}
