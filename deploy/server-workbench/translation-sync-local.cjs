'use strict';
// Same-host transport. A root-owned, no-argument sudo wrapper exposes only the existing snapshot helper.
// No SSH administrator credential, docker group membership, shell payload, or model request is used.
const fs=require('node:fs'),cp=require('node:child_process');
const helper='/opt/yfn-workbench/bin/translation-sync';
function fail(code){process.stderr.write(JSON.stringify({error:code})+'\n');process.exitCode=1;}
let bytes=0;const chunks=[];
process.stdin.on('data',chunk=>{bytes+=chunk.length;if(bytes>1024*1024){chunks.length=0;process.stdin.destroy();fail('SYNC_INPUT_TOO_LARGE');}else chunks.push(chunk);});
process.stdin.on('error',()=>fail('SYNC_INPUT_UNREADABLE'));
process.stdin.on('end',()=>{
 if(process.exitCode)return;
 let payload,config;
 try{payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!/^rev_[0-9]{1,12}$/.test(payload.revision)||payload.targetLanguage!=='zh-CN'||!Array.isArray(payload.keys)||payload.keys.length>100)throw Error();config=JSON.parse(fs.readFileSync(payload.configPath,'utf8'));if(config.transport!=='local-fixed-helper')throw Error();}catch{return fail('SYNC_INPUT_OR_CONFIG_INVALID');}
 const result=cp.spawnSync('/usr/bin/sudo',['-n','--',helper],{input:JSON.stringify(payload),encoding:'utf8',timeout:110000,maxBuffer:8192});
 if(result.status!==0)return fail('SYNC_REMOTE_FAILED');
 try{const ack=JSON.parse(result.stdout);if(Object.keys(ack).sort().join(',')!=='count,revision'||ack.revision!==payload.revision||ack.count!==payload.keys.length)throw Error();process.stdout.write(JSON.stringify({revision:ack.revision,count:ack.count})+'\n');}catch{fail('SYNC_ACK_MISMATCH');}
});
