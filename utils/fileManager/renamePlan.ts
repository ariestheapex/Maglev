export type RenamePreview = {from:string;to:string;problem:string|null};
const fold=(s:string)=>s.normalize('NFC').toLowerCase();
function utf8Length(s:string):number { try { return encodeURIComponent(s).replace(/%[0-9A-F]{2}/g, "x").length; } catch { return Infinity; } }
export function renamePlan(selected:readonly string[], existing:readonly string[], prefix:string):RenamePreview[] {
  const used=new Set(existing.map(fold));
  const proposed=new Set<string>();
  return selected.map(from=>{
    const to=prefix+from;
    const key=fold(to);
    let problem:string|null=null;
    if (!prefix) problem='No change';
    else if (/[\\/:*?"<>|\x00-\x1f\x7f]/.test(to)||/[. ]$/.test(to)||to==='.'||to==='..'||utf8Length(to)>255) problem='Invalid filename';
    else if(used.has(key)||proposed.has(key)) problem='Name collision';
    proposed.add(key);
    return {from,to,problem};
  });
}
