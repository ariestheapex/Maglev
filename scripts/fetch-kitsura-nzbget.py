#!/usr/bin/env python3
"""Stage pinned official Android NZBGet assets; never execute downloaded code."""
import hashlib, json, pathlib, re, subprocess, tempfile, urllib.request, tarfile, shutil, sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
TAG='v26.3'
API=f'https://api.github.com/repos/nzbgetcom/nzbget/releases/tags/{TAG}'
ARCH={'arm64-v8a':'aarch64','armeabi-v7a':'armhf','x86_64':'x86_64'}
def request(url):
    return urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Kitsura-build','Accept':'application/vnd.github+json'}),timeout=90)
def main():
    abis=sys.argv[1:] or ['arm64-v8a']
    if len(set(abis))!=len(abis) or any(a not in ARCH for a in abis): raise ValueError('Unsupported ABI')
    with request(API) as r: release=json.load(r)
    if release['tag_name']!=TAG or release['draft'] or release['prerelease']: raise ValueError('Unexpected release')
    with tempfile.TemporaryDirectory() as tmp:
        tmp=pathlib.Path(tmp); manifest=[]
        for abi in abis:
            name=f'nzbget-{TAG[1:]}-bin-android-{ARCH[abi]}.tar.gz'
            asset=next((a for a in release['assets'] if a['name']==name),None)
            if asset is None: raise ValueError(f'Official asset unavailable: {name}')
            digest=asset.get('digest') or ''
            if not re.fullmatch(r'sha256:[a-f0-9]{64}',digest): raise ValueError('No upstream SHA256 metadata; refusing unverified download')
            url=asset['browser_download_url']; expected=f'https://github.com/nzbgetcom/nzbget/releases/download/{TAG}/{name}'
            if url!=expected: raise ValueError('Unexpected asset URL')
            archive=tmp/name; h=hashlib.sha256(); count=0
            with request(url) as r,archive.open('wb') as f:
                while chunk:=r.read(1024*1024):
                    count+=len(chunk)
                    if count>128*1024*1024: raise ValueError('Archive exceeds limit')
                    h.update(chunk); f.write(chunk)
            if h.hexdigest()!=digest[7:] or count!=asset['size']: raise ValueError('Archive verification failed')
            with tarfile.open(archive,'r:gz') as tar:
                candidates=[m for m in tar if m.isfile() and pathlib.PurePosixPath(m.name).name=='nzbget']
                if len(candidates)!=1 or not 0<candidates[0].size<=64*1024*1024: raise ValueError('Unexpected binary layout')
                binary=tmp/abi; binary.write_bytes(tar.extractfile(candidates[0]).read())
            sha=hashlib.sha256(binary.read_bytes()).hexdigest()
            subprocess.run(['bash',str(ROOT/'scripts/stage-kitsura-nzbget.sh'),abi,str(binary),sha],cwd=ROOT,check=True)
            manifest.append({'abi':abi,'asset':url,'archive_sha256':digest[7:],'binary_sha256':sha,'source':f'https://github.com/nzbgetcom/nzbget/tree/{TAG}'})
        dest=ROOT/'engines/usenet/staged-binaries.json'; dest.write_text(json.dumps(manifest,indent=2)+'\n')
    print('Staged native executable(s); device and redistribution checks remain mandatory.')
if __name__=='__main__': main()
