import { requireOptionalNativeModule } from 'expo-modules-core';
export type AriaRow = {gid:string;status:string;totalLength:string;completedLength:string;downloadSpeed:string;files?:{path:string}[]};
export type AriaSnapshot = {active:AriaRow[];waiting:AriaRow[];stopped:AriaRow[]};
type Bridge = {exportCompleted(id:string,destination:string):Promise<number>;available():Promise<boolean>;running():Promise<boolean>;start():Promise<string>;add(url:string):Promise<string>;snapshot():Promise<string>;edit(command:'pause'|'unpause'|'remove',gid:string):Promise<string>;limit(kib:number):Promise<string>;stop():Promise<boolean>};
export const ariaNative = requireOptionalNativeModule<Bridge>('KitsuraAria');
