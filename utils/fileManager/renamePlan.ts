export type RenamePreview = {from:string;to:string;problem:string|null};
const fold=(s:string)=>s.normalize('NFC').toLowerCase();
function utf8Length(s:string):number { try { return encodeURIComponent(s).replace(/%[0-9A-F]{2}/g, "x").length; } catch { return Infinity; } }
export function renamePlan(selected:readonly string[], existing:readonly string[], prefix:string, opts:{suffix?:string;find?:string;replacement?:string;numbering?:boolean;casing?:string;extension?:string;template?:string}={}):RenamePreview[] {
  const used=new Set(existing.map(fold));
  const proposed=new Set<string>();
  return selected.map((from,i)=>{
    const dot=from.lastIndexOf('.');
    let stem=dot>0?from.slice(0,dot):from;
    let ext=dot>0?from.slice(dot):'';
    if(opts.find) stem=stem.split(opts.find).join(opts.replacement??'');
    if(opts.casing==='Uppercase') stem=stem.toUpperCase();
    if(opts.casing==='Lowercase') stem=stem.toLowerCase();
    if(opts.extension?.trim()) ext='.'+opts.extension.trim().replace(/^\.+/,'');
    if(opts.template) stem=opts.template.replace(/\{name\}|\{number\}/g,k=>k==='{name}'?stem:String(i+1).padStart(3,'0'));
    const to=prefix+(opts.numbering?String(i+1).padStart(3,'0')+'-':'')+stem+(opts.suffix??'')+ext;
    const key=fold(to);
    let problem:string|null=null;
    if (to===from) problem='No change';
    else if (/[\\/:*?"<>|\x00-\x1f\x7f]/.test(to)||/[. ]$/.test(to)||to==='.'||to==='..'||utf8Length(to)>255) problem='Invalid filename';
    else if(used.has(key)||proposed.has(key)) problem='Name collision';
    proposed.add(key);
    return {from,to,problem};
  });
}
