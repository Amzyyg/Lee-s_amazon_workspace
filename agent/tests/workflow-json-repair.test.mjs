import test from 'node:test';
import assert from 'node:assert/strict';
import { serializeWorkflowChange } from '../src/workflow-json.mjs';
const rows = Array.from({length:54},(_,i)=>({source_id:i<40?`M${String(i+1).padStart(2,'0')}`:`S${String(i-39).padStart(2,'0')}`,complete:true,findings:[]}));
const base=JSON.stringify({title:'unchanged',issue_reviews:rows},null,2);
const change=(data,mode='set',current=base)=>serializeWorkflowChange(current,{path:'analysis.json',data,mode},'report');

test('identity repair: partial set and destructive splice cannot drop source coverage',()=>{
  for(const result of [change({title:'must not apply',issue_reviews:[rows[0]]}),serializeWorkflowChange(base,{path:'analysis.json',data:{issue_reviews:[]},index:0,deleteCount:1},'report',true)]){
    assert.equal(result.ok,false);assert.equal(result.error.code,'workflowFileCoverageLoss');assert.equal(result.error.path,'data.issue_reviews');assert.equal(result.content,undefined);assert.match(result.error.message,/upsert/);
  }
  assert.equal(change({issue_reviews:[...rows].reverse()}).arrays.issue_reviews,54);
});

test('identity repair: explicit upsert preserves all unmentioned values and stable order',()=>{
  const replacement={...rows[37],findings:[{issue_id:'noise',subject:'page',stance:'unknown',evidence:[{source_id:'M38',field:'answer',quote:'quoted "value"\r\n中文😀'}]}]};
  const result=change({issue_reviews:[replacement]},'upsert');assert.equal(result.changed,true);const got=JSON.parse(result.content);assert.equal(got.issue_reviews.length,54);assert.equal(got.title,'unchanged');
  for(let i=0;i<54;i++)assert.deepEqual(got.issue_reviews[i],i===37?replacement:rows[i]);
  assert.equal(change({issue_reviews:[replacement]},'upsert',result.content).changed,false);
  const initial=change({issue_reviews:[rows[0]]},'upsert',null);assert.equal(initial.arrays.issue_reviews,1);
  const added=change({issue_reviews:[rows[1]]},'upsert',initial.content);assert.equal(added.arrays.issue_reviews,2);
});

test('identity repair: ambiguous upsert and unsupported fields fail without candidate content',()=>{
  for(const data of [{issue_reviews:[rows[0],rows[0]]},{title:'not array'},{conclusions:[]}]){const result=change(data,'upsert');assert.equal(result.ok,false);assert.equal(result.content,undefined);}
  const current=JSON.stringify({issue_reviews:[rows[0],rows[0]]});assert.equal(change({issue_reviews:[rows[0]]},'upsert',current).ok,false);
  // Explicit full replacement may remove a duplicate occurrence without losing its source identity.
  assert.equal(change({issue_reviews:[rows[0]]},'set',current).arrays.issue_reviews,1);
});

test('identity repair: all fixed-identity report arrays are protected, catalogs can be replaced',()=>{
  const entries={record_reviews:[{source_id:'M01',status:'used',note_zh:'one'},{source_id:'M02',status:'used',note_zh:'two'}],qa_assignments:[{source_id:'M01',answer_quality:'usable',quality_note_zh:'',topic_reviews:[]},{source_id:'M02',answer_quality:'usable',quality_note_zh:'',topic_reviews:[]}],sections:[{id:'profile',columns:[],rows:[]},{id:'market',columns:[],rows:[]}]};
  for(const [key,value]of Object.entries(entries)){const current=JSON.stringify({[key]:value});assert.equal(change({[key]:value.slice(0,1)},'set',current).error.code,'workflowFileCoverageLoss');assert.equal(change({[key]:value.slice(0,1)},'upsert',current).arrays[key],2);}
  const current=JSON.stringify({issue_catalog:[{id:'old',name_zh:'old',definition_zh:'old'}]});assert.equal(change({issue_catalog:[]},'set',current).arrays.issue_catalog,0);
});
