import { computed, reactive, ref, shallowRef } from 'vue'
import { activateAgentLibrary, createAgentLibrary, fetchAgentLibrary, fetchRoleHistory, restoreRole, retireAgentLibrary, updateAgentLibrary } from '../../api/agent'
import { t } from '../../i18n'
import type { LibraryEntry, LibraryRef, LibraryWrite } from '../../types/agent'
import { describeLibraryError, validateLibraryDraft, upsertLibraryEntry } from './agentLibrary'
import { isAborted } from './agentModel'
const empty = (): LibraryWrite => ({ title: '', summary: '', content: '', source: '', agent: null })
const copy = (entry: LibraryEntry): LibraryWrite => ({ title: entry.title, summary: entry.summary, content: entry.content, source: entry.source, agent: entry.agent ? structuredClone(entry.agent) : null })
export function useAgentRoles(locked: () => boolean) {
  const items = shallowRef<LibraryEntry[] | null>(null), history = shallowRef<LibraryEntry[]>([])
  const draft = reactive(empty()), editing = shallowRef<LibraryEntry | null>(null), selected = shallowRef<LibraryRef | null>(null)
  const busy = ref(false), error = ref(''), notice = ref(''), replace = ref(false)
  let controller: AbortController | null = null, epoch = 0
  const dirty = computed(() => JSON.stringify(draft) !== JSON.stringify(editing.value ? copy(editing.value) : empty()))
  const selectedEntry = computed(() => items.value?.find(x => x.id === selected.value?.id && x.version === selected.value.version) ?? null)
  function edit(entry: LibraryEntry | null): void {
    if (locked() || busy.value) return
    if (dirty.value && !replace.value) { error.value = t('agent.author.unsaved'); return }
    editing.value = entry; Object.assign(draft, entry ? copy(entry) : empty())
    history.value = []; replace.value = false; error.value = ''; notice.value = ''
  }
  async function request(work: (signal: AbortSignal) => Promise<void>, mutation = false): Promise<void> {
    if (locked() || busy.value) return
    const c = new AbortController(), token = ++epoch; controller = c; busy.value = true; error.value = ''; notice.value = ''
    try { await work(c.signal) } catch (e) { if (token === epoch && !isAborted(e)) error.value = describeLibraryError(e, 'agent.author.failed', mutation).message }
    finally { if (token === epoch) { busy.value = false; controller = null } }
  }
  async function load(): Promise<void> {
    await request(async signal => { const result = await fetchAgentLibrary('roles', signal); if (signal.aborted) return; items.value = result.items
      if (selected.value && !result.items.some(x => x.id === selected.value!.id && x.version === selected.value!.version && x.status === 'active')) selected.value = null
      if (editing.value && !dirty.value) { const fresh = result.items.find(x => x.id === editing.value!.id); if (fresh) { editing.value = fresh; Object.assign(draft, copy(fresh)) } }
    })
  }
  function received(entry: LibraryEntry): void {
    items.value = upsertLibraryEntry({items:items.value ?? []},entry).items
    if(selected.value?.id===entry.id) selected.value=null
    editing.value=entry; Object.assign(draft,copy(entry)); history.value=[]; notice.value=t('agent.author.saved')
  }
  async function save(): Promise<void> {
    if (!items.value) return
    const checked=validateLibraryDraft({...draft,scopeMode:'workspace'},'roles'); if(!checked.write){error.value=t('agent.author.validation');return}
    const old=editing.value, write: LibraryWrite = {...checked.write, agent: draft.agent ? JSON.parse(JSON.stringify(draft.agent)) : null}
    await request(async signal=>{const entry=old?await updateAgentLibrary('roles',old.id,old.version,write,signal):await createAgentLibrary('roles',write,{scopeMode:'workspace'},signal);if(!signal.aborted)received(entry)},true)
  }
  async function action(kind:'activate'|'retire'|'history'|'restore', fromVersion?:number): Promise<void> {
    const old=editing.value; if(!old)return
    if(dirty.value){error.value=t('agent.author.unsaved');return}
    await request(async signal=>{
      if(kind==='history'){const result=await fetchRoleHistory(old.id,signal);if(!signal.aborted)history.value=result.items;return}
      const entry=kind==='restore'?await restoreRole(old.id,old.version,fromVersion!,signal):kind==='activate'?await activateAgentLibrary('roles',old.id,old.version,signal):await retireAgentLibrary('roles',old.id,old.version,signal)
      if(!signal.aborted)received(entry)
    },kind!=='history')
  }
  function pick(entry:LibraryEntry|null):void {if(locked()||busy.value)return;selected.value=entry?.status==='active'?{id:entry.id,version:entry.version}:null}
  function dispose():void {epoch++;controller?.abort();controller=null;busy.value=false}
  return {items,history,draft,editing,selected,selectedEntry,busy,error,notice,replace,dirty,edit,load,save,action,pick,dispose}
}
export type AgentRolesState=ReturnType<typeof useAgentRoles>
