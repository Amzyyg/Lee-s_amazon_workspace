'use strict';
// Explicit JEV-only phases. Never invoke first-install helpers or upload local private data.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),zlib=require('node:zlib');
const h=require('./run.cjs'),root=h.root,batch=path.join(root,'tmp/jev-emrank-20261126'),docs=path.join(root,'docs/release/server-workbench/jev-emrank-20261126');
const scratch=process.env.PI_SCRATCH_DIR, snapshot=path.join(scratch,'jev-cloud-snapshot');
const phases={'02':'snapshot','02b':'snapshot','03':'upload','04':'install','05':'activate','06':'verify'};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex'),need=(x,c)=>{if(!x)throw Error(c)};
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'')),save=(f,x)=>fs.writeFileSync(f,JSON.stringify(x,null,2)+'\n',{flag:'wx'});
const source=()=>['agent-ui-remote.py','jev-emrank-remote.py'].map(n=>fs.readFileSync(path.join(__dirname,n),'utf8')).join('\n');
function txt(n){return `# Step ${n} ONLY - JEV Emrank ${phases[n]}\nnode .\\deploy\\server-workbench\\jev-emrank-release.cjs run ${n}\nStrict saved SSH identity ubuntu@42.194.143.38:22; verify host/current/configuration and service baseline.\n${({'02b':'Read-only public frontend snapshot reconciliation after Agent data changed. Keep strict protected settings/service/container checks; do not lock, copy or restore Agent business files. Retain failed 02 receipt.', '03':'Transfer public-only archive to a new incoming directory, no install/restart.', '04':'Install independent candidate using current cloud files and dependencies; do not switch.', '05':'Verify API has no active connections, atomically switch current and restart ONLY API. Code-only rollback on startup failure; never restore private data.', '06':'Read-only verify exact original JEV scope/options, settings preservation, formal-Host index/assets, access gates, service/container identities.'})[n]}\nNo inference/judge/collection/configuration/database writes, no Agent/Web/data service restart, no private upload.\nRemote code SHA256: ${sha(source())}\n`;}
function stage(n){fs.writeFileSync(path.join(docs,n+'-'+phases[n]+'.txt'),txt(n),{flag:'wx'});}
function sourceState(){
 const baseline=read(path.join(root,'tmp/purchase-api-20261120T094202Z/sources.json'));
 const allowed=new Set(['backend/Infrastructure/JevProviderTransport.cs','backend/Modules/JevJudgementQueries.cs']);
 const current={};
 for(const [n,v] of Object.entries(baseline)){current[n]=sha(fs.readFileSync(path.join(root,n)));need(current[n]===v||allowed.has(n),'UNRELATED_BACKEND_SOURCE_CHANGED');}
 for(const folder of ['backend/Modules','backend/Infrastructure'])for(const name of fs.readdirSync(path.join(root,folder)))if(name.endsWith('.cs'))need(Object.hasOwn(baseline,folder+'/'+name),'NEW_BACKEND_SOURCE_NOT_IN_BASELINE');
 for(const n of ['frontend/src/i18n/zh-CN.jev.ts','frontend/src/i18n/en.jev.ts'])current[n]=sha(fs.readFileSync(path.join(root,n)));
 return current;
}
function tar(n,b){need(Buffer.byteLength(n)<100&&!n.includes('..'),'INVALID_TAR_NAME');const a=Buffer.alloc(512);a.write(n,0,100);a.write('0000644\0',100,8);a.write('0000000\0',108,8);a.write('0000000\0',116,8);a.write(b.length.toString(8).padStart(11,'0')+'\0',124,12);a.write('00000000000\0',136,12);a.fill(32,148,156);a.write('0',156);a.write('ustar\0',257);a.write('00',263);a.write(a.reduce((x,y)=>x+y,0).toString(8).padStart(6,'0')+'\0 ',148);return Buffer.concat([a,b,Buffer.alloc((512-b.length%512)%512)]);}
function prepare(){
 const pre=read(path.join(batch,'01b-preflight.json'));need(pre.ok&&read(path.join(batch,'02b-snapshot.json')).ok,'PREFLIGHT_REQUIRED');
 const sources=sourceState(),id='jev-emrank-'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
 const cloud=Object.fromEntries(Object.entries(pre.publicFiles).filter(([n])=>n.startsWith('frontend/'))),graph={};
 for(const [n,v] of Object.entries(cloud)){const b=fs.readFileSync(path.join(snapshot,n));need(b.length===v.bytes&&sha(b)===v.sha256,'SNAPSHOT_FILE_MISMATCH');if(/\.(js|css|html)$/.test(n))graph[n]=b.toString('utf8');}
 const i18n=Object.keys(cloud).filter(n=>/\/i18n-[A-Za-z0-9_-]+\.js$/.test(n));need(i18n.length===1,'I18N_ENTRY_AMBIGUOUS');
 const old={
  'zh-CN':{'jev.model.none':'没有已启用且受支持的 Emrank JEV 凭证，请到设置页添加 Emrank 配置。','jev.model.unsupported':'不参与本次 Emrank 判断（非 Emrank 或基址/模型不匹配）：{items}'},
 };
 let locale=graph[i18n[0]],replacements=[];
 for(const [lang,keys] of Object.entries(old)){
  const input=fs.readFileSync(path.join(root,'frontend/src/i18n/'+lang+'.jev.ts'),'utf8');
  for(const [key,value] of Object.entries(keys)){
   const row=input.split(/\r?\n/).find(s=>s.includes("'"+key+"':"));need(row,'MISSING_SOURCE_TEXT');const m=row.match(/:\s*'([^']*)',?\s*$/);need(m,'SOURCE_LITERAL_NOT_RECOGNIZED');
   const from=JSON.stringify(key)+':`'+value+'`',to=JSON.stringify(key)+':'+JSON.stringify(m[1]);
   need(locale.split(from).length===2,'CLOUD_TEXT_NOT_EXACTLY_ONCE');locale=locale.replace(from,to);replacements.push({lang,key,from,to});
  }
 }
 // Prove the compiled online locale differs ONLY in the two approved Chinese text literals. English source stays local.
 let restored=locale;for(const x of replacements)restored=restored.replace(x.to,x.from);need(restored===graph[i18n[0]],'UNRELATED_I18N_CHANGE');
 const texts={...graph,[i18n[0]]:locale},renames=new Map(),suffix='-jev'+id.slice(11,-1).replace('T','');
 const rename=n=>{if(!renames.has(n)){const next=path.posix.basename(n).replace(/\.(js|css)$/,(ext)=>suffix+ext);need(next!==path.posix.basename(n)&&!Object.hasOwn(cloud,'frontend/assets/'+next),'ASSET_RENAME_COLLISION');renames.set(n,next);}};
 rename(i18n[0]);let size=-1;
 while(size!==renames.size){size=renames.size;for(const [n,text]of Object.entries(texts))if(n!=='frontend/index.html'&&!renames.has(n)&&[...renames.keys()].some(ref=>text.includes(path.posix.basename(ref))))rename(n);}
 const replace=(s,map)=>{for(const [a,b]of map)s=s.replaceAll(path.posix.basename(a),b);return s;};
 const reversed=[...renames].map(([a,b])=>[b,path.posix.basename(a)]),outputs={'frontend/index.html':replace(texts['frontend/index.html'],renames)};
 for(const [n,next]of renames){const text=replace(texts[n],renames);need(replace(text,reversed)===texts[n],'NON_REFERENCE_CHANGE');outputs['frontend/assets/'+next]=text;}
 need(outputs['frontend/index.html']!==texts['frontend/index.html']&&replace(outputs['frontend/index.html'],reversed)===texts['frontend/index.html'],'ENTRY_NOT_LINKED');
 const data={};const staged=path.join(batch,'stage');fs.mkdirSync(staged,{recursive:true});
 for(const [n,text]of Object.entries(outputs)){
  const file=path.join(staged,n);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text,{flag:'wx'});
  if(n.endsWith('.js'))need(cp.spawnSync(process.execPath,['--check',file],{encoding:'utf8'}).status===0,'OVERLAY_JS_SYNTAX_ERROR');data[n]=Buffer.from(text);
 }
 const api=process.env.YFN_JEV_API_BUILD;need(api&&path.isAbsolute(api),'API_BUILD_REQUIRED');const deps=read(path.join(api,'Yfn.Workbench.Api.deps.json'));
 const names=[...new Set(['Yfn.Workbench.Api.dll','Yfn.Workbench.Api.deps.json','Yfn.Workbench.Api.runtimeconfig.json',...Object.values(deps.targets[deps.runtimeTarget.name]).flatMap(x=>Object.keys(x.runtime||{}).map(n=>path.basename(n)))])].sort();
 need(names.every(n=>/^[A-Za-z0-9_.-]+\.(dll|json)$/.test(n)),'BAD_RUNTIME_NAME');
 for(const name of names)data['backend/'+name]=fs.readFileSync(path.join(api,name));
 const secrets=new Set();function collect(v){if(!v||typeof v!=='object')return;for(const[k,x]of Object.entries(v))if(typeof x==='string'&&x.length>=8&&/secret|key|password|token/i.test(k))secrets.add(x);else if(x&&typeof x==='object')collect(x);}
 for(const n of ['private/backend.local.json','private/ai-models.json','private/agent/models.json','private/agent/runtime.json','private/new-server/ssh.local.json'])if(fs.existsSync(path.join(root,n)))collect(read(path.join(root,n)));
 const files={};for(const[n,b]of Object.entries(data)){need(n.startsWith('backend/')||/^frontend\/(index\.html|assets\/[A-Za-z0-9_.-]+\.js)$/.test(n),'NONPUBLIC_FILE_IN_PACKAGE');for(const s of secrets)need(!b.includes(Buffer.from(s)),'LOCAL_SECRET_IN_PACKAGE');need(!b.includes(Buffer.from('-----BEGIN PRIVATE KEY-----')),'PRIVATE_KEY_IN_PACKAGE');files[n]={bytes:b.length,sha256:sha(b)};}
 const manifest={schema:1,releaseId:id,scope:['emrank-commandcode-jev','jev-credential-diagnostics','two-online-frontend-texts-only'],files},mb=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
 const archive=zlib.gzipSync(Buffer.concat([...Object.entries(data).map(([n,b])=>tar(n,b)),tar('release-manifest.json',mb),Buffer.alloc(1024)]),{level:9});
 const archivePath=path.join(batch,'release.tar.gz');fs.writeFileSync(archivePath,archive,{flag:'wx'});
 const listed=cp.spawnSync('tar.exe',['-tzf',archivePath],{encoding:'utf8'});need(listed.status===0&&JSON.stringify(listed.stdout.trim().split(/\r?\n/).sort())===JSON.stringify([...Object.keys(files),'release-manifest.json'].sort()),'ARCHIVE_MEMBER_LIST_MISMATCH');
 const unpack=path.join(scratch,id+'-archive');fs.mkdirSync(unpack);need(cp.spawnSync('tar.exe',['-xzf',archivePath,'-C',unpack]).status===0,'ARCHIVE_EXTRACT_FAILED');
 for(const[n,v]of Object.entries(files))need(sha(fs.readFileSync(path.join(unpack,n)))===v.sha256,'ARCHIVE_MEMBER_HASH_MISMATCH');
 const {publicFiles,beforeOptions,...baseline}=pre;
 const plan={...baseline,releaseId:id,manifest,manifestBytes:mb.length,manifestSha256:sha(mb),archiveBytes:archive.length,archiveSha256:sha(archive),previousPublic:publicFiles,preservedPublic:Object.fromEntries(Object.entries(publicFiles).filter(([n])=>n!=='release-manifest.json'&&!Object.hasOwn(files,n))),verifyAssets:['frontend/assets/'+renames.get(i18n[0]),...Object.keys(files).filter(n=>/frontend\/assets\/index-.*\.js$/.test(n))],sources,frontendOverlay:{textsChanged:2,referenceOnlyModules:renames.size-1,oldUrlsRetained:true,baseFilesVerified:Object.keys(cloud).length,englishNotPresentInCloud:true},apiFileCount:names.length};
 save(path.join(batch,'plan.json'),plan);save(path.join(batch,'manifest.json'),manifest);for(const n of ['03','04','05','06'])stage(n);
 console.log(JSON.stringify({ok:true,releaseId:id,apiFiles:names.length,frontendFiles:Object.keys(outputs).length,frontendOverlay:plan.frontendOverlay,archiveBytes:archive.length,archiveSha256:sha(archive),privateFiles:0,checksFilesInPackage:0},null,2));
}
function run(n){
 need(phases[n],'BAD_STEP');const phase=phases[n],out=path.join(batch,n+'-'+phase+'.json');need(!fs.existsSync(out)&&fs.readFileSync(path.join(docs,n+'-'+phase+'.txt'),'utf8')===txt(n),'RECEIPT_EXISTS_OR_COMMAND_CHANGED');
 const p=read(path.join(batch,['02','02b'].includes(n)?'01b-preflight.json':'plan.json'));let script=source()+'\njev_main('+JSON.stringify(phase)+',json.loads('+JSON.stringify(JSON.stringify(p))+'))\n';
 if(n==='03'){need(JSON.stringify(sourceState())===JSON.stringify(p.sources),'SOURCES_CHANGED_AFTER_PACKAGE');const b=fs.readFileSync(path.join(batch,'release.tar.gz'));need(sha(b)===p.archiveSha256,'ARCHIVE_CHANGED');script="import base64,io,sys\nsys.stdin=io.TextIOWrapper(io.BytesIO(base64.b64decode('"+b.toString('base64')+"')))\n"+script;}
 if(['03','04','05'].includes(n))save(path.join(batch,n+'-issued.json'),{phase,at:new Date().toISOString()});
 const r=JSON.parse(h.python(script,600000));
 if(r.archiveBase64){const b=Buffer.from(r.archiveBase64,'base64');delete r.archiveBase64;need(b.length===r.archiveBytes&&sha(b)===r.archiveSha256,'SNAPSHOT_ARCHIVE_MISMATCH');fs.mkdirSync(snapshot,{recursive:true});const f=path.join(scratch,'jev-cloud-snapshot.tar.gz');fs.writeFileSync(f,b,{flag:'wx'});need(cp.spawnSync('tar.exe',['-xzf',f,'-C',snapshot]).status===0,'SNAPSHOT_EXTRACT_FAILED');}
 save(out,r);const {jevOptions,...safe}=r;console.log(JSON.stringify({...safe,...(jevOptions?{jevOptions:{available:jevOptions.available,models:jevOptions.models,unsupported:jevOptions.unsupported}}:{})},null,2));if(!r.ok)process.exitCode=1;
}
try{const[op,n]=process.argv.slice(2);if(op==='stage'){need(n==='02b','ONLY_SNAPSHOT_STAGED_SEPARATELY');stage(n);console.log(path.join(docs,n+'-'+phases[n]+'.txt'));}else if(op==='prepare')prepare();else if(op==='run')run(n);else throw Error('UNKNOWN_OPERATION');}
catch(e){console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'RELEASE_RESULT_UNKNOWN_RECONCILE_NO_RETRY');process.exitCode=1;}
