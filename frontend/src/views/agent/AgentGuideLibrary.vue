<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef } from 'vue'
import { fetchGuides, readGuide } from '../../api/agentAssets'
import type { GuideChoice, GuideRef } from '../../types/agentAssets'
import { assetError, assetText as a } from './agentAssetUi'
import { downloadAsset } from './agentAssets'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'
const props=defineProps<{locked?:boolean}>(),emit=defineEmits<{editSkill:[id:string,path:string]}>()
const items=shallowRef<GuideChoice[]>([]),selected=shallowRef<GuideChoice|null>(null),text=ref(''),busy=ref(false),error=ref('')
let controller:AbortController|null=null
const reference=(value:GuideRef):GuideRef=>({kind:value.kind,id:value.id,version:value.version,...(value.kind==='resource'?{resourceId:value.resourceId}:{})})
async function work(fn:(signal:AbortSignal)=>Promise<void>):Promise<void>{if(busy.value||props.locked)return;const c=new AbortController();controller=c;busy.value=true;error.value='';try{await fn(c.signal)}catch(e){if(!c.signal.aborted)error.value=assetError(e)}finally{if(controller===c){busy.value=false;controller=null}}}
async function load():Promise<void>{await work(async signal=>{const rows=await fetchGuides(signal);if(!signal.aborted)items.value=rows})}
async function view(item:GuideChoice):Promise<void>{await work(async signal=>{const value=await readGuide(reference(item),signal);if(!signal.aborted){selected.value=item;text.value=typeof value.content==='string'?value.content:JSON.stringify(value,null,2)}})}
onBeforeUnmount(()=>controller?.abort())
</script>
<template>
  <details class="advanced" data-agent="guide-library">
    <summary>{{ a('guides') }}</summary>
    <div class="advanced-body stack">
      <p class="fine">{{ a('guideHint') }}</p><div class="actions"><button type="button" class="btn sm" :disabled="locked || busy" @click="load"><AgentNextIcon name="refresh"/>{{ a('load') }}</button></div><p v-if="error" class="error-text" role="alert">{{ error }}</p>
      <div v-for="item in items" :key="`${item.kind}:${item.id}:${item.version}:${item.resourceId}`" class="card">
        <div class="card-h"><AgentNextIcon name="file"/><b>{{ item.title }}</b><span class="tag r">v{{ item.version }}</span></div><p class="fine">{{ item.path??item.kind }}</p><p class="fine">{{ a('copyRef') }}</p><pre class="raw-text">{{ JSON.stringify(reference(item)) }}</pre>
        <div class="actions"><button type="button" class="btn xs" :disabled="busy || locked" @click="view(item)">{{ a('readGuide') }}</button><button v-if="item.kind==='resource'" type="button" class="btn xs" :disabled="busy || locked" @click="emit('editSkill',item.id,item.path??'SKILL.md')">{{ a('edit') }}</button></div>
      </div>
      <div v-if="selected"><pre class="raw-text">{{ text }}</pre><button type="button" class="btn sm" @click="downloadAsset(selected.path?.split('/').at(-1)??`${selected.id}.json`,text,'text/plain')">{{ a('exportText') }}</button></div>
    </div>
  </details>
</template>
