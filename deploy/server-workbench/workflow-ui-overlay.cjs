'use strict';
// Re-link ONE tested workflow route against an exact cloud build. Never deploy adjacent workspace UI edits.
const fs=require('node:fs'),p=require('node:path'),crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const check=(x,s)=>{if(!x)throw Error(s)};
const stem=s=>s.replace(/-[\w-]{8}(?=\.(?:js|css)$)/,'');
const normalized=s=>s.replace(/-[\w-]{8}(?=\.(?:js|css)\b)/g,'-HASH');
function entry(files,prefix,ext) {const a=files.filter(n=>stem(n)===prefix+'.'+ext);check(a.length===1,'FRONTEND_ENTRY_AMBIGUOUS');return a[0];}
function dependencies(src){return [...src.matchAll(/import\{([^}]+)\}from["']\.\/([^"']+)["']/g)].map(x=>({file:x[2],symbols:x[1].split(',').map(s=>s.trim().split(/\s+as\s+/)[0])}));}
function clipboard(src){const clip=src.match(/async function (\w+)\(e\)\{let t=globalThis\.navigator\?\.clipboard;.*?catch\{return (\w+)\(e\)\}return \2\(e\)\}/s);check(clip,'CLIPBOARD_EXPORT_UNRECOGNIZED');const i=src.indexOf(`function ${clip[2]}(e){let t=globalThis.document`),j=src.indexOf(clip[0]);check(i>=0&&j>i&&src.match(/export\{[^}]+\};/g).at(-1).includes(clip[1]+' as t'),'CLIPBOARD_EXPORT_MISMATCH');return src.slice(i,j).replace('function '+clip[2]+'(','function fallback(')+clip[0].replace('function '+clip[1]+'(','function clip(').replaceAll(`return ${clip[2]}(`,'return fallback(');}
function create(root,batch,id,pre){
 const base=process.env.YFN_WORKFLOW_BASE_FRONTEND;check(base&&p.isAbsolute(base),'SET_VERIFIED_CLOUD_FRONTEND_SNAPSHOT');
 const cloud=Object.fromEntries(Object.entries(pre.publicFiles).filter(([n])=>n.startsWith('frontend/')).map(([n,v])=>[n.slice(9),v]));
 const all={}, graph={};for(const [n,v] of Object.entries(cloud)){const file=p.join(base,n);check(fs.lstatSync(file).isFile()&&!fs.lstatSync(file).isSymbolicLink(),'BASE_FRONTEND_FILE_TYPE');const b=fs.readFileSync(file);check(b.length===v.bytes&&sha(b)===v.sha256,'BASE_FRONTEND_DIFFERS_FROM_LIVE');all[n]=b;if(/\.(?:js|css|html)$/.test(n))graph[n]=b.toString('utf8');}
 const names=Object.keys(cloud).filter(s=>s.startsWith('assets/')).map(n=>n.slice(7));const dist=p.join(root,'frontend/dist/assets'), builds=fs.readdirSync(dist);
 const oldJs=entry(names,'AgentWorkflowView','js'),oldCss=entry(names,'AgentWorkflowView','css'),newJs=entry(builds,'AgentWorkflowView','js'),newCss=entry(builds,'AgentWorkflowView','css');
 const inputFiles=[newJs,newCss].map(n=>'frontend/dist/assets/'+n);const approved=['WorkflowChat.vue','WorkflowTaskWorkspace.vue','workflow.css','workflowModel.ts','workflowText.ts','useFollowScroll.ts'].map(n=>'frontend/src/views/agent/workflow/'+n);
 const builtAt=fs.statSync(p.join(dist,newJs)).mtimeMs;check(approved.every(n=>fs.statSync(p.join(root,n)).mtimeMs<=builtAt),'WORKFLOW_ROUTE_CHANGED_AFTER_BUILD');
 let route=fs.readFileSync(p.join(dist,newJs),'utf8'); const style=fs.readFileSync(p.join(dist,newCss),'utf8');check(route.includes('回到最新')&&route.includes('执行过程') && !graph['assets/'+oldJs].includes('回到最新'),'FOLLOW_FOLD_BUILD_UNCONFIRMED');
 const previous=new Map(dependencies(graph['assets/'+oldJs]).map(x=>[stem(x.file),x]));const deps=dependencies(route);check(deps.length===previous.size && deps.length>=5,'WORKFLOW_IMPORT_GROUNDING_FAILED');
 for(const d of deps){const old=previous.get(stem(d.file));check(old,'UNRESOLVED_ROUTE_IMPORT');
   const a=graph['assets/'+old.file],b=fs.readFileSync(p.join(dist,d.file),'utf8'); const expr=a.match(/export\{([^}]+)\};?\s*$/);check(expr,'DEPENDENCY_EXPORT_LIST_INVALID');const exports=new Set(expr[1].split(',').map(s=>s.trim().split(/\s+as\s+/).at(-1)));check(d.symbols.every(s=>exports.has(s)),'INCOMPATIBLE_CLOUD_EXPORT');
   if(normalized(a)!==normalized(b)) {check(d.symbols.join(',')==='t','UNPROVEN_SHARED_INTERFACE');if(stem(d.file)==='useWordRepeater.js')check(clipboard(a)===clipboard(b),'CLIPBOARD_IMPLEMENTATION_CHANGED');else if(stem(d.file)==='i18n.js'){const tail=s=>s.slice(s.lastIndexOf('function M(e,t){'));check(tail(a)===tail(b)&&tail(a).includes('return t?n.replace'),'TRANSLATION_HELPER_CHANGED');}else throw Error('UNREVIEWED_ROUTE_DEPENDENCY');}
   route=route.replaceAll('"./'+d.file+'"','"./'+old.file+'"');
 }
 const source={...graph,['assets/'+oldJs]:route,['assets/'+oldCss]:style};
 // Rename the inbound module-reference closure, not the business implementations. Retain old URLs for already open tabs.
 const renames=new Map();const assign=n=>{if(!renames.has(n)){const old=p.posix.basename(n), next=old.replace(/-[\w-]{8}(?=\.(?:js|css)$)/,'-wf'+id.slice(9,-1));check(next!==old&&!names.includes(next)&&!Array.from(renames.values()).includes(next),'ASSET_RENAME_COLLISION');renames.set(n,next);}};
 assign('assets/'+oldJs);assign('assets/'+oldCss);
 let size=-1;while(size!==renames.size){size=renames.size;for(const [n,text] of Object.entries(source)){if(n!=='index.html'&&!renames.has(n)&&[...renames.keys()].some(ref=>text.includes(p.posix.basename(ref)))) assign(n);}}
 const replace=(text,map)=>{for(const [a,b] of map)text=text.replaceAll(p.posix.basename(a),b);return text;};
 const outputs={'index.html':replace(source['index.html'],renames)}, reverse=[...renames].map(([a,b])=>[b,p.posix.basename(a)]);
 for(const [old,name] of renames){const rewritten=replace(source[old],renames);check(replace(rewritten,reverse)===source[old],'NON_REFERENCE_CONTENT_CHANGED');outputs['assets/'+name]=rewritten;}
 check(replace(outputs['index.html'],reverse)===graph['index.html']&&outputs['index.html']!==graph['index.html'],'ENTRY_NOT_CONNECTED');
 const main=entry(names,'index','js'),wk=renames.get('assets/'+oldJs),css=renames.get('assets/'+oldCss),entryNew=renames.get('assets/'+main);check(outputs['index.html'].includes('/assets/'+entryNew) && outputs['assets/'+entryNew].includes(`import(\`./${wk}\`)`) && outputs['assets/'+entryNew].includes('assets/'+css),'ROUTE_NOT_REACHABLE');
 const out=p.join(batch,'ui-overlay','frontend');fs.mkdirSync(p.join(out,'assets'),{recursive:true});for(const [n,text] of Object.entries(outputs))fs.writeFileSync(p.join(out,n),text,{flag:'wx'});
 const files=Object.keys(outputs).map(n=>'frontend/'+n);const verify=[entryNew,wk,css].map(n=>'frontend/assets/'+n);verify.push('frontend/assets/'+(renames.get('assets/'+entry(names,'WordRepeaterView','js'))??entry(names,'WordRepeaterView','js')));
 return {files,verify,baseFilesVerified:Object.keys(cloud).length,routeJSAndCSS:2,referenceOnlyModules:renames.size-2,oldURLsRetained:true,inputs:Object.fromEntries([...approved,...inputFiles].map(n=>[n,sha(fs.readFileSync(p.join(root,n)))]))};
}
module.exports={create};
