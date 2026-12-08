'use strict';
// Deployment transport: strict saved host identity; secrets never enter command arguments or receipts.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const receiptDir=path.join(root,'tmp/server-workbench');
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8').replace(/^\uFEFF/,''));
const msys=p=>p.replace(/\\/g,'/').replace(/^([A-Za-z]):/,(_,d)=>'/'+d.toLowerCase());
function identity(){const c=read('private/new-server/ssh.local.json');if(c.host!=='42.194.143.38'||c.port!==22||c.username!=='ubuntu')throw Error('TARGET_IDENTITY_CHANGED');return c;}
function ssh(input,command=['sh','-s'],timeout=180000){
 const c=identity(),known=path.join(root,'private/new-server/known_hosts');
 if(!fs.existsSync(known))throw Error('KNOWN_HOSTS_MISSING');
 const args=['-T','-F','/dev/null','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+msys(known),'-o','GlobalKnownHostsFile=/dev/null','-o','HostKeyAlgorithms=ssh-ed25519','-o','PreferredAuthentications=password','-o','PubkeyAuthentication=no','-o','NumberOfPasswordPrompts=1','-o','ConnectTimeout=15','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3','-o','ClearAllForwardings=yes','-p',String(c.port),'-l',c.username,c.host,...command];
 const result=cp.spawnSync('C:/Program Files/Git/usr/bin/ssh.exe',args,{input,encoding:'utf8',timeout,maxBuffer:8*1024*1024,windowsHide:true,env:{...process.env,SSH_ASKPASS_REQUIRE:'force',SSH_ASKPASS:msys(path.join(__dirname,'ssh-askpass.sh')),DISPLAY:'yfn-deploy',YFN_DEPLOY_NODE:msys(process.execPath),YFN_DEPLOY_RUNNER:msys(__filename)}});
 if(result.status!==0){const code=String(result.stderr||'').trim();throw Error(/^[A-Z][A-Z0-9_]{1,90}$/.test(code)?code:result.error?.code==='ETIMEDOUT'?'SSH_TIMEOUT_RESULT_UNKNOWN':'SSH_STEP_FAILED_DETAILS_REDACTED');}
 return result.stdout;
}
function python(source,timeout){return ssh("set -eu\nsudo -n python3 - <<'YFN_SERVER_DEPLOY_PY'\n"+source+"\nYFN_SERVER_DEPLOY_PY\n",undefined,timeout);}
function save(name,value){fs.mkdirSync(receiptDir,{recursive:true});const out={observedAt:new Date().toISOString(),...value};fs.writeFileSync(path.join(receiptDir,name+'.json'),JSON.stringify(out,null,2));console.log(JSON.stringify(out));return out;}
async function main(){
 const step=process.argv[2];
 if(step==='askpass'){process.stdout.write(identity().password+'\n');return;}
 if(step==='preflight'){const result=JSON.parse(python(fs.readFileSync(path.join(__dirname,'preflight.py'),'utf8')));if(result.database.database!=='yfn_data'||!result.database.shops||!result.database.goals||!result.database.translations)throw Error('DATABASE_IDENTITY_MISMATCH');save('01-preflight',result);return;}
 throw Error('UNKNOWN_STEP');
}
if(require.main===module)main().catch(e=>{console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'DEPLOY_FAILED_DETAILS_REDACTED');process.exitCode=1;});
module.exports={root,receiptDir,read,ssh,python,save};
