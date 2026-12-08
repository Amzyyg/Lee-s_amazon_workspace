<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import type { Conversation, LibraryEntry, Selection } from '../../types/agent'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentFormField from './AgentFormField.vue'
import { assetText as a } from './agentAssetUi'
const props=defineProps<{role:LibraryEntry;session:Conversation|null;selection:Selection;locked:boolean}>()
const emit=defineEmits<{invoke:[value:{role:LibraryEntry;task:string;evidenceIds:string[]}]}>()
const task=ref(''),ids=ref<string[]>([]),confirmed=ref(false)
const taskId=useId()
const selection=computed(()=>props.role.agent?.selection??props.selection)
watch(()=>JSON.stringify([props.role.id,props.role.version,props.session?.id,selection.value]),()=>{ids.value=[];confirmed.value=false})
function invoke():void{if(props.locked||!confirmed.value||!props.role.agent||!props.session||!task.value.trim())return;emit('invoke',{role:props.role,task:task.value.trim(),evidenceIds:[...ids.value]});confirmed.value=false}
</script>
<template>
<details v-if="role.agent && role.status==='active'" class="advanced" data-agent="role-direct-invoke">
  <summary>{{a('invoke')}} · {{role.agent.selection ? a('bound') : a('inherit')}}</summary>
  <div class="advanced-body"><p class="fine">{{a('childHint')}}</p><div class="kv"><span>{{a('model')}}</span><b class="mono">{{selection.channelId || '—'}} / {{selection.modelId || '—'}} / {{selection.thinkingLevel}}</b></div><div class="kv"><span>{{a('dataMode')}}</span><b>{{a(role.agent.dataMode==='inherit'?'readOnly':'evidenceOnly')}}</b></div>
    <p v-if="!session" class="banner">{{a('noSession')}}</p>
    <AgentFormField :for="taskId" :label="a('childTask')"><textarea :id="taskId" v-model="task" class="textarea" maxlength="6000" rows="4" :disabled="locked"/></AgentFormField>
    <fieldset class="form-fields" :disabled="locked"><legend class="sub-h">{{a('evidence')}} · {{ids.length}}</legend><label v-for="evidence in session?.evidence??[]" :key="evidence.id" class="check-row"><input v-model="ids" type="checkbox" :value="evidence.id"/><span><code>{{evidence.id.slice(0,8)}}</code> {{evidence.endpoint}} <span class="fine">· {{evidence.retrievedAt}}</span></span></label><p v-if="session && !(session.evidence?.length)" class="fine">{{a('none')}}</p><p v-if="ids.length>20" class="error-text">≤ 20</p></fieldset>
    <label class="check-row"><input v-model="confirmed" type="checkbox" :disabled="locked || !session"/>{{a('confirmChild')}}</label><div class="actions"><button type="button" class="btn primary sm" :disabled="locked || !session || !confirmed || !task.trim() || ids.length>20" @click="invoke"><AgentNextIcon name="send" class="sm"/>{{a('invoke')}}</button></div>
  </div>
</details>
</template>