#!/usr/bin/env python3
"""Verify the pinned upstream installer and inspect its payload without executing it."""
import argparse, hashlib, json, pathlib, re, subprocess, tempfile, urllib.request, tarfile, shutil
ROOT=pathlib.Path(__file__).resolve().parents[1]
TAG='v26.3'
NAME='nzbget-26.3-bin-android.run'
URL=f'https://github.com/nzbgetcom/nzbget/releases/download/{TAG}/{NAME}'
SHA='a9b6b58f74a0411a75aa2a285a002583b7db6d1f2344b596910411927f0a9b9e'
SIZE=27599837
ARCH={'arm64-v8a':'aarch64','armeabi-v7a':'armhf','x86_64':'x86_64'}
def verify(p):
    if p.stat().st_size!=SIZE or hashlib.sha256(p.read_bytes()).hexdigest()!=SHA: raise ValueError('Pinned installer size or SHA256 mismatch')
def payload_offset(p):
    with p.open('rb') as f: head=f.read(1024*1024)
    m=re.search(rb'^HEADER=[\x22\x27]?([0-9]+)[\x22\x27]?\s*$',head,re.M)
    if not m: raise ValueError('Missing numeric installer HEADER')
    n=int(m[1]);
    if not 0<n<len(head) or head[n:n+2]!=b'\x1f\x8b': raise ValueError('Unexpected gzip payload offset')
    return n

def extract_selected(p,out,abis):
    wanted={f'{tool}-{ARCH[a]}' for a in abis for tool in ('nzbget','7za','unrar','unrar7')}
    found={}
    with p.open('rb') as f:
        f.seek(payload_offset(p))
        with tarfile.open(fileobj=f,mode='r|gz') as tar:
            for m in tar:
                name=pathlib.PurePosixPath(m.name).name
                if name not in wanted: continue
                if name in found or not m.isfile() or not 0<m.size<=64*1024*1024: raise ValueError('Unexpected member: '+name)
                dst=out/name
                with tar.extractfile(m) as src,dst.open('wb') as target: shutil.copyfileobj(src,target)
                found[name]=dst
    return found

def main():
    ap=argparse.ArgumentParser();ap.add_argument('abis',nargs='*',default=['arm64-v8a']);ap.add_argument('--installer',type=pathlib.Path);ap.add_argument('--stage',action='store_true');args=ap.parse_args()
    abis=args.abis or ['arm64-v8a']
    if len(set(abis))!=len(abis) or any(a not in ARCH for a in abis): raise ValueError('Unsupported or duplicate ABI')
    with tempfile.TemporaryDirectory() as tmp:
        tmp=pathlib.Path(tmp); p=args.installer or tmp/NAME
        if not args.installer:
            with urllib.request.urlopen(urllib.request.Request(URL,headers={'User-Agent':'Kitsura-build'}),timeout=90) as r,p.open('wb') as f:
                count=0
                while chunk:=r.read(1024*1024):
                    count+=len(chunk)
                    if count>SIZE: raise ValueError('Installer exceeds pinned size')
                    f.write(chunk)
        verify(p);print('PASS pinned installer SHA256 and size',flush=True)
        files=extract_selected(p,tmp,abis); manifest=[]; failures=[]
        for abi in abis:
            for tool in ('nzbget','7za','unrar','unrar7'):
                name=f'{tool}-{ARCH[abi]}'
                if name not in files: failures.append(name+': missing');continue
                binary=files[name];sha=hashlib.sha256(binary.read_bytes()).hexdigest()
                proc=subprocess.run(['bash',str(ROOT/'scripts/stage-kitsura-nzbget.sh'),abi,str(binary),sha,'--check-only'],cwd=ROOT)
                print(('PASS ' if proc.returncode==0 else 'FAIL ')+name+' '+sha,flush=True)
                if proc.returncode: failures.append(name+': ELF gate failed')
                manifest.append({'abi':abi,'tool':tool,'sha256':sha,'elf_pass':proc.returncode==0})
        print(json.dumps({'release':TAG,'installer_sha256':SHA,'files':manifest,'failures':failures},indent=2),flush=True)
        if failures: raise SystemExit('Validation failed: '+', '.join(failures))
        if args.stage:
            for abi in abis:
                binary=files[f'nzbget-{ARCH[abi]}'];sha=hashlib.sha256(binary.read_bytes()).hexdigest()
                subprocess.run(['bash',str(ROOT/'scripts/stage-kitsura-nzbget.sh'),abi,str(binary),sha],cwd=ROOT,check=True)
            (ROOT/'engines/usenet').mkdir(parents=True,exist_ok=True)
            (ROOT/'engines/usenet/staged-binaries.json').write_text(json.dumps({'asset':URL,'archive_sha256':SHA,'source':f'https://github.com/nzbgetcom/nzbget/tree/{TAG}','files':manifest},indent=2)+'\n')
        print('All requested ELF checks passed. Helpers inspected only; Android runtime and licensing checks pending.')
if __name__=='__main__': main()
