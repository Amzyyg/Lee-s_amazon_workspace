'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const {root,read,save}=require('./run.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function walk(dir,prefix=''){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name),prefix+e.name+'/'):[prefix+e.name]);}
try{
 const pre=read('tmp/server-workbench/01-preflight.json');if(!pre.ok||pre.arch!=='x86_64'||pre.appRootExists)throw Error('FIRST_DEPLOY_PREFLIGHT_REQUIRED');
 if(/:18080\s|:5080\s/.test(pre.listenSockets))throw Error('APPLICATION_PORT_OCCUPIED');
 const out=path.join(root,'tmp/server-workbench'),stage=path.join(out,'stage');
 if(fs.existsSync(stage))throw Error('STAGE_ALREADY_EXISTS');
 const releaseId='dev-'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
 fs.mkdirSync(path.join(stage,'backend'),{recursive:true});fs.mkdirSync(path.join(stage,'deploy'),{recursive:true});
 const build=path.join(out,'build-api');
 const backendFiles=fs.readdirSync(build).filter(n=>n.endsWith('.dll')||n.endsWith('.deps.json')||n.endsWith('.runtimeconfig.json'));
 if(!backendFiles.includes('Yfn.Workbench.Api.dll')||!backendFiles.includes('Yfn.Workbench.Api.runtimeconfig.json'))throw Error('BACKEND_ARTIFACT_MISSING');
 for(const name of backendFiles)fs.copyFileSync(path.join(build,name),path.join(stage,'backend',name));
 fs.cpSync(path.join(root,'frontend/dist'),path.join(stage,'frontend'),{recursive:true});
 fs.copyFileSync(path.join(__dirname,'translation-sync-local.cjs'),path.join(stage,'deploy/translation-sync-local.cjs'));
 const pdir=path.join(root,'private/server-workbench');fs.mkdirSync(pdir,{recursive:true});
 const source=read('private/backend.local.json'),config=structuredClone(source);
 for(const [name,value] of Object.entries(config.ConnectionStrings)){if(!/Host=127\.0\.0\.1\s*;/i.test(value)||!/Port=15433\s*;/i.test(value))throw Error('DB_ENDPOINT_UNEXPECTED');config.ConnectionStrings[name]=value.replace(/Port=15433\s*;/i,'Port=5432;');}
 if(config.Collection.Target.BaseUri!=='http://127.0.0.1:15701/')throw Error('QL_ENDPOINT_UNEXPECTED');
 config.Collection.Target.BaseUri='http://127.0.0.1:15700/';
 config.Collection.Target.StatePath='/opt/yfn-workbench/shared/private/api/collection-accepted-runs.json';
 if(!config.Cache.Redis.Connection.startsWith('127.0.0.1:15434,'))throw Error('CACHE_ENDPOINT_UNEXPECTED');
 config.Cache.Redis.Connection=config.Cache.Redis.Connection.replace('127.0.0.1:15434,','127.0.0.1:6379,');
 config.TranslationAutomation.NodePath='/usr/bin/node';
 config.TranslationAutomation.SyncScriptPath='/opt/yfn-workbench/current/deploy/translation-sync-local.cjs';
 config.TranslationAutomation.SyncConfigPath='/opt/yfn-workbench/shared/private/api/translation-sync.json';
 fs.writeFileSync(path.join(pdir,'backend.local.json'),JSON.stringify(config,null,2),{mode:0o600});
 fs.copyFileSync(path.join(root,'private/ai-models.json'),path.join(pdir,'ai-models.json'));
 if(!fs.existsSync(source.Collection.Target.StatePath))throw Error('COLLECTION_STATE_MISSING');
 fs.copyFileSync(source.Collection.Target.StatePath,path.join(pdir,'collection-accepted-runs.json'));
 fs.writeFileSync(path.join(pdir,'translation-sync.json'),JSON.stringify({transport:'local-fixed-helper'}),{mode:0o600});
 const accessFile=path.join(pdir,'access.json');if(!fs.existsSync(accessFile))fs.writeFileSync(accessFile,JSON.stringify({url:'http://42.194.143.38:18080',username:'yfnadmin',password:crypto.randomBytes(24).toString('base64url')},null,2),{mode:0o600});
 const model=read('private/ai-models.json');
 const secrets=[source.LocalPreview.Key,source.Collection.Target.ClientSecret,...[...model.translation,...model.jev].map(x=>x.secret),...Object.values(source.ConnectionStrings).map(x=>/Password=([^;]+)/i.exec(x)?.[1]),/password=([^,]+)/i.exec(source.Cache.Redis.Connection)?.[1]].filter(x=>typeof x==='string'&&x.length>=8);
 const files=walk(stage).map(name=>{if(/(^|\/)(private|node_modules|\.git)(\/|$)|\.map$|\.pdb$|\.exe$/i.test(name))throw Error('FORBIDDEN_ARTIFACT');const data=fs.readFileSync(path.join(stage,name));for(const secret of secrets)if(data.includes(Buffer.from(secret)))throw Error('SECRET_FOUND_IN_ARTIFACT');return {name,bytes:data.length,sha256:hash(data)};});
 const manifest={releaseId,files};fs.writeFileSync(path.join(stage,'release-manifest.json'),JSON.stringify(manifest,null,2));
 const archive=path.join(out,'release.tar.gz');const r=cp.spawnSync('tar.exe',['-czf',archive,'-C',stage,'.'],{encoding:'utf8'});if(r.status!==0)throw Error('ARCHIVE_FAILED');
 save('02-prepared',{ok:true,releaseId,publicPort:18080,apiPort:5080,machineFingerprint:pre.machineFingerprint,artifactCount:files.length,backendFileCount:backendFiles.length,archiveSha256:hash(fs.readFileSync(archive)),archiveBytes:fs.statSync(archive).size,privateFileNames:['backend.local.json','ai-models.json','collection-accepted-runs.json','translation-sync.json'],modelCounts:{translation:model.translation.length,jev:model.jev.length},modelFileSha256:hash(fs.readFileSync(path.join(pdir,'ai-models.json'))),secretScanPassed:true,accessFile:'private/server-workbench/access.json'});
}catch(e){console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PREPARE_FAILED_DETAILS_REDACTED');process.exitCode=1;}
