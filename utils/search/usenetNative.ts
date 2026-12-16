import { requireOptionalNativeModule } from 'expo-modules-core';
export type NzbGroup = { NZBID: number; NZBName: string; Status: string; FileSizeMB: number; RemainingSizeMB: number };
export type NzbSnapshot = { queue: NzbGroup[]; status: { DownloadRate: number; DownloadPaused: boolean } };
type Bridge = {
 history():Promise<string>; exportCompleted(id:number,destination:string):Promise<number>;
 available():Promise<boolean>; running():Promise<boolean>;
 start(host:string,port:number,user:string,password:string,connections:number):Promise<string>;
 stop():Promise<boolean>; importNzb(uri:string,name:string):Promise<number>;
 downloadNzb(name:string,endpoint:string,link:string):Promise<number>;
 snapshot():Promise<string>; edit(command:'GroupPause'|'GroupResume'|'GroupDelete',id:number):Promise<boolean>;
};
export const usenetNative = requireOptionalNativeModule<Bridge>('KitsuraUsenet');
