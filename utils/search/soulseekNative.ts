import { requireOptionalNativeModule } from 'expo-modules-core';
export type SoulseekOffer = { peer: string; path: string; bytes: number; format: string | null; bitrateKbps: number | null; sampleRateHz: number | null; bitDepth: number | null; freeSlot: boolean; queueLength: number };
export type SoulseekTransfer = { id: string; name: string; state: "downloading" | "completed" | "failed"; bytes: number; received: number };
type Bridge = { connect(user: string, password: string): Promise<boolean>; search(query: string): Promise<string>; snapshot(id: string): Promise<SoulseekOffer[]>; stopSearch(id: string): Promise<boolean>; startDownload(peer: string, path: string, bytes: number): Promise<string>; transferSnapshot(): Promise<SoulseekTransfer | null>; disconnect(): Promise<boolean> };
export const soulseek = requireOptionalNativeModule<Bridge>('KitsuraSoulseek');
