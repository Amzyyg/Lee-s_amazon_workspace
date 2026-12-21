// Coordinator runs this in the normal authenticated workbench page. Downloads only aggregates.
(async () => {
  const run = prompt('Release run ID (AD_RELEASE_RUN)');
  const stage = prompt('Sample: S0, S4-local, S4-shadow or S5-live');
  if (!/^[\w-]{1,49}$/.test(run || '') || !['S0','S4-local','S4-shadow','S5-live'].includes(stage)) throw Error('Invalid run/sample');
  if (location.protocol !== 'https:' && !['127.0.0.1','localhost','[::1]'].includes(location.hostname)) throw Error('Use HTTPS or the authorized loopback gateway tunnel');
  const opts={credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store'};
  const identity=await fetch('/api/auth/session',opts);
  if (!identity.ok || !(await identity.json()).authenticated) throw Error('HTTP blocked: normal session required');
  const ad={siteIds:['49'],startDate:'2026-11-09',endDate:'2026-12-08',adType:'all',campaignState:'all',targetingMode:'all',comparisonEnabled:false,displayCurrency:'CNY',sort:{field:'cost',direction:'desc'},page:1,pageSize:50};
  const routes={campaigns:'/api/ads/campaigns/query',overview:'/api/ads/overview/query',anomalies:'/api/overview/anomalies?section=advertising&region=all&rule=all&page=1&pageSize=50',asin:'/api/business-diagnostics/asin?sourceAccount=jijia-main&marketId=49&asin=B0FJRML9W6&endDate=2026-12-08&displayCurrency=original'};
  const proof=stage==='S4-local'?await (await fetch('/benchmark/proof',opts)).json():null;
  const receipt={run,stage,origin:location.origin,proof,start:Date.now()/1000,results:{}};
  for(const [name,path] of Object.entries(routes)) {
    const post=name==='campaigns'||name==='overview'; const start=performance.now();
    const item={path,method:post?'POST':'GET'}; receipt.results[name]=item;
    try {
      const response=await fetch(path,{...opts,...(post?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(ad)}:{}),signal:AbortSignal.timeout(120000)});
      item.candidateReads=Number(response.headers.get('X-Candidate-Reads')); item.status=response.status; const bytes=await response.arrayBuffer(); item.ms=performance.now()-start;
      if(!response.ok) continue;
      const v=JSON.parse(new TextDecoder().decode(bytes)); item.bytes=bytes.byteLength;
      if (post) {
        item.valid=v.queryEcho?.siteIds?.join(',')==='49' && v.queryEcho.startDate===ad.startDate && v.queryEcho.endDate===ad.endDate && v.queryEcho.comparisonEnabled===false;
        item.rows=name==='campaigns'?v.rows.length:v.item.trend.reduce((n,g)=>n+g.points.length,0);
        item.valid &&= item.rows>0 && (name!=='overview'||v.item.trend.every(g=>g.points.length===30));
      } else if(name==='anomalies') {
        const yesterday=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short'}).format(Date.now()-86400000);
        item.valid=v.queryEcho?.section==='advertising'&&v.queryEcho.region==='all'&&v.endDate===yesterday&&v.windows?.d14?.end===yesterday&&(Date.parse(v.windows.d14.end)-Date.parse(v.windows.d14.start))===13*86400000&&Array.isArray(v.rows)&&(v.quality.assessedCount+v.quality.unassessableCount)>0;
        item.rows=v.rows?.length; item.endDate=v.endDate;
      } else {
        item.campaignIds=[...new Set(v.advertising.campaignRoots.map(r=>r.campaignId))].sort();
        item.valid=v.identity?.sourceAccount==='jijia-main'&&v.identity.marketId==='49'&&v.identity.asin==='B0FJRML9W6'&&v.endDate===ad.endDate&&v.trend30.length===30&&item.campaignIds.length>0;
        item.rows=v.trend30.length;
      }
    } catch(error) {item.error=error.name; item.ms=performance.now()-start;}
  }
  receipt.finish=Date.now()/1000;
  const url=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}));
  const link=document.createElement('a'); link.href=url; link.download=stage+'-http.json'; link.click(); setTimeout(()=>URL.revokeObjectURL(url),2000);
})();
