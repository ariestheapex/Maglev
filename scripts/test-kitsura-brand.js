const fs=require('fs'), assert=require('assert/strict');
const app=JSON.parse(fs.readFileSync('app.json')).expo;
assert.equal(app.name,'Kitsura');assert.equal(app.android.package,'com.aetheraesthetics.kitsura');
const plugin=require('../plugins/withAppIcons.js');
assert.equal(plugin.ICON_IDS.length,20);assert.equal(new Set(plugin.ICON_IDS).size,20);
for(const id of plugin.ICON_IDS){const base='ic_launcher_alt_'+id.replaceAll('-','_');for(const folder of ['mipmap-anydpi','mipmap-anydpi-v26'])assert.ok(fs.existsSync(`assets/app-icons/${folder}/${base}.xml`));}
for(const f of ['kitsura-mark.png','kitsura-launcher.png','kitsura-adaptive.png','kitsura-adaptive-mono.png']) assert.ok(fs.statSync('assets/'+f).size>1000);
assert.ok(fs.readFileSync('components/HeaderBar.tsx','utf8').includes('KITSURA'));
assert.ok(fs.readFileSync('app/(tabs)/_layout.tsx','utf8').includes("fontStyle === 'retro'"));
assert.ok(fs.readFileSync('.github/workflows/kitsura-personal.yml','utf8').includes("MAGLEV_ABIS: 'arm64-v8a'"));
assert.ok(!/^  apk-set:/m.test(fs.readFileSync('.github/workflows/kitsura-personal.yml','utf8')));
console.log('Kitsura branding, icon resources and personal APK workflow passed');
