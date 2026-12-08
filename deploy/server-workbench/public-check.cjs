'use strict';
const {save}=require('./run.cjs');
(async()=>{const url='http://42.194.143.38:18080/';try{const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000)});save('09-public-access',{url,reachable:true,status:r.status,passwordChallenge:r.status===401&&String(r.headers.get('www-authenticate')).includes('YFN Workbench'),credentialsSent:false});await r.body?.cancel();}catch{save('09-public-access',{url,reachable:false,status:null,reason:'NETWORK_UNREACHABLE_OR_TIMEOUT',credentialsSent:false});}})().catch(()=>{console.error('PUBLIC_CHECK_FAILED');process.exitCode=1;});
