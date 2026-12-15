#!/usr/bin/env python3
"""Stage pinned Android aria2 executable and isolated dependency assets."""
import argparse, hashlib, io, json, os, pathlib, re, shutil, stat, subprocess, tempfile, urllib.request, zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1]
BASE='https://repo.maven.apache.org/maven2/io/github/junkfood02/youtubedl-android'
VERSION='0.18.1'
SYSTEM={'libc.so','libm.so','libdl.so','liblog.so','libandroid.so'}
ABIS={'arm64-v8a':('AArch64',16384,'linker64'),'armeabi-v7a':('ARM',4096,'linker')}
NAME=re.compile(r'lib[A-Za-z0-9_+.-]+\.so(?:\.[0-9]+)*\Z')
def sha(data): return hashlib.sha256(data).hexdigest()
def read(z,name):
    entries=[i for i in z.infolist() if i.filename==name]
    if len(entries)!=1 or not 0<entries[0].file_size<=64*1024*1024: raise ValueError('Invalid archive member: '+name)
    return z.read(entries[0])
def read_library(z, name):
    # ZIP symlinks store the link target as text, not the ELF payload.
    # Resolve only sibling library names within usr/lib, never filesystem paths.
    visited=set()
    while True:
        if not NAME.fullmatch(name) or name in visited or len(visited)>=16:
            raise ValueError('Unsafe or cyclic library alias: '+name)
        visited.add(name)
        member='usr/lib/'+name
        data=read(z,member)
        info=z.getinfo(member)
        if stat.S_ISLNK(info.external_attr >> 16):
            name=data.decode('utf-8',errors='strict')
            continue
        if not data.startswith(b'\x7fELF'):
            raise ValueError('Not an ELF library: '+member)
        return data
def elf(path,abi,exe):
    machine,page,linker=ABIS[abi]
    def r(flag): return subprocess.check_output(['readelf','-W',flag,str(path)],text=True,env={**os.environ,'LC_ALL':'C'})
    h,p,d=r('-h'),r('-l'),r('-d')
    if not re.search(r'Machine:\s*'+machine+r'\s*$',h,re.M) or not re.search(r'Type:\s+DYN\b',h): raise ValueError('ELF machine/type: '+path.name)
    if exe and f'Requesting program interpreter: /system/bin/{linker}]' not in p: raise ValueError('Interpreter: '+path.name)
    loads=[l.split() for l in p.splitlines() if l.strip().startswith('LOAD ')]
    if not loads or any(int(l[-1],16)<page or (int(l[1],16)-int(l[2],16))%page for l in loads): raise ValueError('Alignment: '+path.name)
    return re.findall(r'Shared library: \[([^]]+)\]',d)
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--cache',type=pathlib.Path,default=pathlib.Path('/tmp/kitsura-aria2'));ap.add_argument('--stage',action='store_true');a=ap.parse_args()
    pins={line.split()[1]:line.split()[0] for line in (ROOT/'engines/aria2/artifacts.sha256').read_text().splitlines() if line.strip()}
    a.cache.mkdir(parents=True,exist_ok=True)
    for artifact in ('aria2c','library'):
        name=artifact+'.aar';p=a.cache/name
        if not p.exists():
            with urllib.request.urlopen(f'{BASE}/{artifact}/{VERSION}/{artifact}-{VERSION}.aar',timeout=120) as response, tempfile.NamedTemporaryFile(dir=a.cache,delete=False) as out:
                tmp=pathlib.Path(out.name);shutil.copyfileobj(response,out)
            if sha(tmp.read_bytes())!=pins[name]: tmp.unlink();raise ValueError('Archive checksum: '+name)
            tmp.replace(p)
        if sha(p.read_bytes())!=pins[name]: raise ValueError('Archive checksum: '+name)
    manifest={}; staged={}
    with zipfile.ZipFile(a.cache/'aria2c.aar') as az, zipfile.ZipFile(a.cache/'library.aar') as pz, tempfile.TemporaryDirectory() as tmp:
        for abi in ABIS:
            folder=pathlib.Path(tmp)/abi;folder.mkdir()
            exe=read(az,f'jni/{abi}/libaria2c.so');binary=folder/'libkitsura_aria2.so';binary.write_bytes(exe)
            with zipfile.ZipFile(io.BytesIO(read(az,f'jni/{abi}/libaria2c.zip.so'))) as libs, zipfile.ZipFile(io.BytesIO(read(pz,f'jni/{abi}/libpython.zip.so'))) as extra:
                pending=elf(binary,abi,True);seen={};
                while pending:
                    name=pending.pop()
                    if name in SYSTEM or name in seen: continue
                    if not NAME.fullmatch(name): raise ValueError('Unsafe dependency: '+name)
                    if name=='libz.so.1': data=read_library(extra,'libz.so.1.3.1')
                    elif name=='libandroid-support.so': data=read_library(extra,name)
                    else: data=read_library(libs,name)
                    file=folder/name;file.write_bytes(data);pending.extend(elf(file,abi,False));seen[name]=data
                buf=io.BytesIO()
                with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as out:
                    for name,data in sorted(seen.items()): out.writestr(name,data)
                staged[abi]=(exe,buf.getvalue());manifest[abi]={'executable':sha(exe),'libraries':{n:sha(d) for n,d in sorted(seen.items())}}
                print(f'{abi}: PASS {len(seen)+1} ELF entries')
        if a.stage:
            for abi,(exe,archive) in staged.items():
                native=ROOT/f'modules/maglev-engine/android/src/main/jniLibs/{abi}/libkitsura_aria2.so';native.parent.mkdir(parents=True,exist_ok=True);native.write_bytes(exe);native.chmod(0o755)
                asset=ROOT/f'modules/maglev-engine/android/src/main/assets/kitsura-aria2/{abi}.zip';asset.parent.mkdir(parents=True,exist_ok=True);asset.write_bytes(archive)
            (ROOT/'engines/aria2/staged-binaries.json').write_text(json.dumps({'version':VERSION,'archives':pins,'abis':manifest},indent=2)+'\n')
            print('Staged ARM executables and isolated dependency assets; runtime unverified.')
if __name__=='__main__': main()
