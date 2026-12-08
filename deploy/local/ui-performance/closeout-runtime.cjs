'use strict';
// Local-only API activation. Fresh exact process guards, public runtime whitelist and private byte preservation.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../../..'),dir=path.join(root,'tmp/performance-quality-20261116');
const stateFile=path.join(dir,'local-runtime.json'),sha=d=>crypto.createHash('sha256').update(d).digest('hex');
const need=(v,c)=>{if(!v)throw Error(c);},read=n=>JSON.parse(fs.readFileSync(path.join(dir,n),'utf8'));
const save=(n,v)=>fs.writeFileSync(path.join(dir,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const ps=s=>{const r=cp.spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); '+s],{encoding:'utf8',windowsHide:true});need(r.status===0,'LOCAL_PROCESS_GUARD_FAILED');return r.stdout.trim();};
function owner(port){const raw=ps(`$ErrorActionPreference='Stop'; $ids=@(Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique); if($ids.Count -gt 1){exit 2}; if($ids.Count -eq 1){$p=Get-CimInstance Win32_Process -Filter "ProcessId=$($ids[0])"; [PSCustomObject]@{pid=$p.ProcessId;created=$p.CreationDate.ToUniversalTime().ToString('o');executable=$p.ExecutablePath;command=$p.CommandLine}|ConvertTo-Json -Compress}`);return raw?JSON.parse(raw):null;}
function safe(p){return p?{pid:p.pid,created:p.created,executable:p.executable,commandSha256:sha(p.command)}:null;}
function same(p,q){return JSON.stringify(safe(p))===JSON.stringify(safe(q));}
function protect(){const names=['private/backend.local.json','private/admin-login.json','private/agent/runtime.json','private/agent/models.json'];return names.map(name=>({name,sha256:sha(fs.readFileSync(path.join(root,name)))}));}
function kept(){return [5174,5091,15433,15701,15434].map(port=>({port,...safe(owner(port))}));}
function prepare(){
 need(!fs.existsSync(stateFile),'LOCAL_RUNTIME_ALREADY_PREPARED');
 for(const n of ['02-parity.json','04-diagnostic-parity.json']){const p=read(n);need(p.ok&&p.rows.every(r=>r.oldOnly===0&&r.newOnly===0),'SQL_PARITY_REQUIRED');}
 need(read('03-plans.json').ok&&read('05-local-http.json').ok,'PLAN_AND_HTTP_REQUIRED');
 const old=owner(5080);need(old&&old.executable===path.join(root,'private/tools/dotnet/dotnet.exe'),'OLD_PROCESS_INVALID');
 need(!/password|secret|api.?key|token\s*[:=]/i.test(old.command),'COMMAND_SECRET_SHAPE');
 const args=old.command.match(/(?:"([^"]+)"|(\S+))/g).map(x=>x.replace(/^"|"$/g,''));
 need(args.length===6&&args[0]===old.executable&&path.basename(args[1])==='Yfn.Workbench.Api.dll'&&args[2]==='--urls'&&args[3]==='http://127.0.0.1:5080'&&args[4]==='--contentRoot'&&args[5]===path.join(root,'backend'),'OLD_COMMAND_UNSUPPORTED');
 const build=path.join(process.env.PI_SCRATCH_DIR,'build-tests/bin/Yfn.Workbench.Api/debug');
 const deps=JSON.parse(fs.readFileSync(path.join(build,'Yfn.Workbench.Api.deps.json'),'utf8'));
 const files=new Set(['Yfn.Workbench.Api.dll','Yfn.Workbench.Api.deps.json','Yfn.Workbench.Api.runtimeconfig.json','appsettings.json']);
 for(const t of Object.values(deps.targets))for(const library of Object.values(t))for(const name of Object.keys(library.runtime||{}))files.add(path.basename(name));
 const stage=path.join(dir,'api-20261116');fs.mkdirSync(stage);
 const manifest=[];
 for(const name of [...files].sort()){need(!/checks|\.pdb$|private|\.exe$/i.test(name),'RUNTIME_MEMBER_INVALID');const data=fs.readFileSync(path.join(build,name));fs.writeFileSync(path.join(stage,name),data,{flag:'wx'});need(sha(fs.readFileSync(path.join(stage,name)))===sha(data),'RUNTIME_COPY_MISMATCH');manifest.push({name,bytes:data.length,sha256:sha(data)});}
 const state={observedAt:new Date().toISOString(),old:safe(old),oldDll:args[1],dotnet:old.executable,stage,files:manifest,kept:kept(),protected:protect()};save('local-runtime.json',state);console.log(JSON.stringify({ok:true,phase:'local-prepared',oldPid:old.pid,stage,runtimeFiles:manifest.length,privateFilesCopied:0}));
}
function guard(s){need(JSON.stringify(protect())===JSON.stringify(s.protected),'LOCAL_PRIVATE_CHANGED');need(JSON.stringify(kept())===JSON.stringify(s.kept),'KEPT_PROCESS_CHANGED');}
function stop(){const s=read('local-runtime.json');guard(s);need(JSON.stringify(safe(owner(5080)))===JSON.stringify(s.old),'LOCAL_API_IDENTITY_CHANGED');need(!fs.existsSync(path.join(dir,'local-stopped.json')),'LOCAL_STOP_ALREADY_RECORDED');
 ps(`$ErrorActionPreference='Stop'; $p=Get-CimInstance Win32_Process -Filter 'ProcessId=${s.old.pid}'; if(-not $p){exit 2}; if($p.CreationDate.ToUniversalTime().ToString('o') -ne '${s.old.created}'){exit 3}; Stop-Process -Id ${s.old.pid}; Wait-Process -Id ${s.old.pid} -Timeout 15 -ErrorAction SilentlyContinue`);
 need(!owner(5080),'LOCAL_API_PORT_NOT_FREE');guard(s);save('local-stopped.json',{ok:true,oldPid:s.old.pid,observedAt:new Date().toISOString()});console.log(JSON.stringify({ok:true,phase:'local-stopped',oldPid:s.old.pid,keptPreserved:true}));}
function start(){const s=read('local-runtime.json');need(read('local-stopped.json').ok&&!owner(5080),'LOCAL_START_NOT_SAFE');guard(s);
 const fd=fs.openSync(path.join(process.env.PI_SCRATCH_DIR,'performance-local-api.log'),'a');
 const child=cp.spawn(s.dotnet,[path.join(s.stage,'Yfn.Workbench.Api.dll'),'--urls','http://127.0.0.1:5080','--contentRoot',path.join(root,'backend')],{cwd:path.join(root,'backend'),env:{...process.env,ASPNETCORE_ENVIRONMENT:'Development',DOTNET_CLI_TELEMETRY_OPTOUT:'1'},stdio:['ignore',fd,fd],windowsHide:true});
 child.on('exit',code=>{fs.closeSync(fd);process.exitCode=code??1;});child.on('error',()=>{console.error('LOCAL_API_START_FAILED');process.exitCode=1;});
 console.log(JSON.stringify({phase:'local-starting',pid:child.pid,loopbackOnly:true}));}
async function verify(){const s=read('local-runtime.json');guard(s);const live=owner(5080);need(live&&live.command.includes(path.join(s.stage,'Yfn.Workbench.Api.dll')),'CANDIDATE_NOT_RUNNING');
 const response=await fetch('http://127.0.0.1:5080/api/health',{signal:AbortSignal.timeout(15000)});need(response.status===200&&(await response.json()).status==='ok','LOCAL_HEALTH_FAILED');
 const runtime=path.join(root,'private/local-runtime.json');let registryUpdated=false;
 if(fs.existsSync(runtime)){const data=JSON.parse(fs.readFileSync(runtime,'utf8').replace(/^\uFEFF/,''));const entry=Array.isArray(data.processes)?data.processes.find(item=>item.name==='local-api'):null;need(entry,'RUNTIME_REGISTRY_SHAPE_INVALID');entry.pid=live.pid;data.apiUpdatedAt=new Date().toISOString();fs.writeFileSync(runtime,JSON.stringify(data,null,2)+'\n');registryUpdated=true;}
 const result={ok:true,phase:'local-enabled',observedAt:new Date().toISOString(),oldPid:s.old.pid,newPid:live.pid,stage:s.stage,health200:true,keptPreserved:true,protectedBytesPreserved:true,registryUpdated,cloudApiChanged:false};save('local-enabled.json',result);console.log(JSON.stringify(result));}
(async()=>{const step=process.argv[2];if(step==='prepare')prepare();else if(step==='stop')stop();else if(step==='start')start();else if(step==='verify')await verify();else throw Error('LOCAL_STEP_UNKNOWN');})().catch(e=>{console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'LOCAL_ACTIVATION_FAILED_DETAILS_REDACTED');process.exitCode=1;});
