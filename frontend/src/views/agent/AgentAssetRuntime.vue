<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { fetchPackages } from '../../api/agentAssets'
import type { LibraryEntry, Selection } from '../../types/agent'
import type { AssetRuntimeOptions, SkillPackage } from '../../types/agentAssets'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentFormField from './AgentFormField.vue'
import { assetError, assetText as a } from './agentAssetUi'
import './agentPrototype.css'
const props=defineProps<{modelValue:AssetRuntimeOptions;role:LibraryEntry|null;roles:LibraryEntry[];selection:Selection;locked:boolean}>(),emit=defineEmits<{'update:modelValue':[value:AssetRuntimeOptions]}>()
const packages=shallowRef<SkillPackage[]>([]),busy=ref(false),error=ref('');let controller:AbortController|null=null
const panelOpen=ref(false)
const available=computed(()=>packages.value.filter(x=>x.enabled&&x.publishedVersion&&(!props.role?.agent||props.role.agent.skills.some(ref=>ref.id===x.id))))
const effective=computed(()=>props.role?.agent?.selection??props.selection)
const delegates=computed(()=>(props.role?.agent?.delegates??[]).map(key=>props.roles.find(role=>role.id===key)).filter((x):x is LibraryEntry=>Boolean(x)))
const MODES=['auto','manual','off'] as const
function update<K extends keyof AssetRuntimeOptions>(key:K,value:AssetRuntimeOptions[K]):void{if(!props.locked)emit('update:modelValue',{...props.modelValue,[key]:value})}
function choose(key:string):void{const item=available.value.find(x=>x.id===key),version=props.role?.agent?.skills.find(x=>x.id===key)?.version??item?.publishedVersion;update('skillRef',item&&version?{id:item.id,version}:null)}
async function load():Promise<void>{if(props.locked||busy.value)return;const c=new AbortController();controller=c;busy.value=true;error.value='';try{const rows=await fetchPackages(c.signal);if(!c.signal.aborted)packages.value=rows}catch(e){if(!c.signal.aborted)error.value=assetError(e)}finally{if(controller===c){busy.value=false;controller=null}}}
function close():void{panelOpen.value=false}
onBeforeUnmount(()=>controller?.abort())
</script>
<template>
  <div data-agent="asset-runtime">
    <button type="button" class="btn sm" :aria-label="a('mode')" :aria-expanded="panelOpen" @click="panelOpen=true"><AgentNextIcon name="folder"/>{{ a('mode') }} · {{ a(modelValue.mode==='auto'?'auto':modelValue.mode==='manual'?'manual':'off') }}<span v-if="modelValue.allowDelegation" class="tag warn">{{ a('delegation') }}</span></button>
    <AgentAssetDialog :open="panelOpen" :title="a('mode')" @close="close">
      <div class="stack">
        <section class="card">
          <div class="card-h"><AgentNextIcon name="model"/><b>{{ a('model') }}</b><span v-if="role?.agent?.selection" class="tag accent r">{{ role.title }} v{{ role.version }}</span><span v-else class="tag r">{{ a('inherit') }}</span></div>
          <div class="kv"><span>{{ a('model') }}</span><b>{{ effective.channelId || '—' }} / {{ effective.modelId || '—' }} / {{ effective.thinkingLevel }}</b></div>
          <p class="fine">{{ a('actualModel') }}</p>
        </section>
        <section>
          <div role="radiogroup" :aria-label="a('mode')"><label v-for="value in MODES" :key="value" class="check-row"><input type="radio" name="asset-runtime-mode" :value="value" :checked="modelValue.mode === value" :disabled="locked" @change="update('mode', value)"/>{{ a(value) }}</label></div>
          <template v-if="modelValue.mode==='manual'">
            <AgentFormField v-slot="{id}" :label="a('manual')"><select :id="id" :value="modelValue.skillRef?.id??''" class="select" :disabled="locked" @change="choose(($event.target as HTMLSelectElement).value)"><option value="">—</option><option v-for="item in available" :key="item.id" :value="item.id">{{ item.title }} @ v{{ role?.agent?.skills.find(x=>x.id===item.id)?.version??item.publishedVersion }}</option></select></AgentFormField>
            <div class="actions"><button type="button" class="btn sm" :disabled="locked || busy" :aria-busy="busy" @click="load">{{ a('load') }}</button><code v-if="modelValue.skillRef" class="fine">{{ modelValue.skillRef.id }} @ v{{ modelValue.skillRef.version }}</code></div>
          </template>
          <p v-if="error" class="error-text" role="alert">{{ error }}</p>
          <label class="check-row"><input type="checkbox" :checked="modelValue.useGuides" :disabled="locked" @change="update('useGuides',($event.target as HTMLInputElement).checked)"/>{{ a('useGuides') }}</label>
          <label class="check-row"><input type="checkbox" :checked="modelValue.newTask" :disabled="locked" @change="update('newTask',($event.target as HTMLInputElement).checked)"/>{{ a('newTask') }}</label>
        </section>
        <section class="card" data-agent="runtime-delegation">
          <div class="card-h"><AgentNextIcon name="branch"/><b>{{ a('delegation') }}</b></div>
          <p class="fine">{{ a('childHint') }}</p>
          <div v-if="delegates.length" class="stack"><div v-for="child in delegates" :key="child.id"><div class="kv"><span>{{ child.title }}</span><b>v{{ child.version }}</b></div><div class="fine">{{ (child.agent?.selection??selection).channelId }} / {{ (child.agent?.selection??selection).modelId }}</div></div></div>
          <p v-else class="fine">{{ a('noDelegates') }}</p>
          <label class="check-row"><input type="checkbox" :checked="modelValue.allowDelegation" :disabled="locked || !delegates.length || !role?.agent?.maxDelegations" @change="update('allowDelegation',($event.target as HTMLInputElement).checked)"/>{{ a('allowDelegation') }}</label>
        </section>
      </div>
      <template #footer><button type="button" class="btn" @click="close">{{ a('closePanel') }}</button></template>
    </AgentAssetDialog>
  </div>
</template>