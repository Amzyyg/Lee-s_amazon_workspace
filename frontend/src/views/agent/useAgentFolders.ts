// Conversation folders: list, create, rename, and manual session rename / move. Every call is an explicit click against the local agent service; none
// is a model call and none touches model selection, scope or content. Answers are bound to an epoch so a late answer after unmount is dropped.
import { reactive, ref, shallowRef } from 'vue'
import { createAgentFolder, fetchAgentFolders, renameAgentFolder, updateAgentSessionMetadata, type SessionMetadataPatch } from '../../api/agent'
import { t } from '../../i18n'
import type { Conversation, ConversationSummary, Folder } from '../../types/agent'
import { FILTER_ALL, FOLDER_NAME_MAX, nameIssue, SESSION_TITLE_MAX } from './agentFolders'
import { describeAgentError, isAborted } from './agentModel'

export interface SessionEdit {
  id: string
  title: string
  folderId: string | null
  /** The values the form started from: only changed fields are sent. */
  originalTitle: string
  originalFolderId: string | null
}
export type FolderForm = { mode: 'create' } | { mode: 'rename'; id: string }

export function useAgentFolders() {
  const folders = shallowRef<Folder[]>([])
  const loading = ref(false)
  const error = ref('')
  const filter = ref<string>(FILTER_ALL)
  const collapsed = reactive<Record<string, boolean>>({})
  const form = shallowRef<FolderForm | null>(null)
  const formName = ref('')
  const formError = ref('')
  const edit = ref<SessionEdit | null>(null)
  const editError = ref('')
  const busy = ref(false)
  let epoch = 0
  let listController: AbortController | null = null
  let writeController: AbortController | null = null

  async function load(): Promise<void> {
    listController?.abort()
    const active = new AbortController()
    listController = active
    const token = epoch
    loading.value = true
    try {
      const result = await fetchAgentFolders(active.signal)
      if (active.signal.aborted || token !== epoch) return
      folders.value = result
      error.value = ''
    } catch (caught) {
      if (active.signal.aborted || token !== epoch || isAborted(caught)) return
      error.value = describeAgentError(caught, 'agent.folders.loadFailed')
    } finally {
      if (listController === active) loading.value = false
    }
  }

  function toggle(id: string): void { collapsed[id] = !collapsed[id] }

  function openCreate(): void { form.value = { mode: 'create' }; formName.value = ''; formError.value = '' }
  function openRename(folder: Folder): void { form.value = { mode: 'rename', id: folder.id }; formName.value = folder.name; formError.value = '' }
  function closeForm(): void { form.value = null; formName.value = ''; formError.value = '' }

  /** Creates or renames a folder. Returns the saved folder, or null when nothing was saved (the reason stays in `formError`). */
  async function submitForm(): Promise<Folder | null> {
    const current = form.value
    if (!current || busy.value) return null
    const issue = nameIssue(formName.value, FOLDER_NAME_MAX)
    if (issue) { formError.value = t(issue === 'empty' ? 'agent.folders.nameEmpty' : 'agent.folders.nameLong', { max: FOLDER_NAME_MAX }); return null }
    const name = formName.value.trim()
    const active = new AbortController()
    writeController = active
    const token = epoch
    busy.value = true
    formError.value = ''
    try {
      const saved = current.mode === 'create' ? await createAgentFolder(name, active.signal) : await renameAgentFolder(current.id, name, active.signal)
      if (active.signal.aborted || token !== epoch) return null
      folders.value = current.mode === 'create' ? [...folders.value, saved] : folders.value.map((item) => (item.id === saved.id ? saved : item))
      closeForm()
      return saved
    } catch (caught) {
      if (active.signal.aborted || token !== epoch || isAborted(caught)) return null
      formError.value = describeAgentError(caught, 'agent.folders.saveFailed')
      return null
    } finally {
      if (writeController === active) { writeController = null; busy.value = false }
    }
  }

  function openEdit(item: ConversationSummary): void {
    edit.value = { id: item.id, title: item.title, folderId: item.folderId ?? null, originalTitle: item.title, originalFolderId: item.folderId ?? null }
    editError.value = ''
  }
  function closeEdit(): void { edit.value = null; editError.value = '' }

  /** Manual rename and/or move through the dedicated metadata call. Returns the updated conversation, or null (the reason stays in `editError`). */
  async function saveEdit(): Promise<Conversation | null> {
    const current = edit.value
    if (!current || busy.value) return null
    const patch: SessionMetadataPatch = {}
    const title = current.title.trim()
    if (title !== current.originalTitle.trim()) {
      const issue = nameIssue(title, SESSION_TITLE_MAX)
      if (issue) { editError.value = t(issue === 'empty' ? 'agent.folders.titleEmpty' : 'agent.folders.titleLong', { max: SESSION_TITLE_MAX }); return null }
      patch.title = title
    }
    if (current.folderId !== current.originalFolderId) patch.folderId = current.folderId
    if (patch.title === undefined && patch.folderId === undefined) { closeEdit(); return null }
    const active = new AbortController()
    writeController = active
    const token = epoch
    busy.value = true
    editError.value = ''
    try {
      const result = await updateAgentSessionMetadata(current.id, patch, active.signal)
      if (active.signal.aborted || token !== epoch) return null
      closeEdit()
      return result
    } catch (caught) {
      if (active.signal.aborted || token !== epoch || isAborted(caught)) return null
      editError.value = describeAgentError(caught, 'agent.folders.moveFailed')
      return null
    } finally {
      if (writeController === active) { writeController = null; busy.value = false }
    }
  }

  function dispose(): void {
    epoch += 1
    listController?.abort()
    writeController?.abort()
    listController = null
    writeController = null
    loading.value = false
    busy.value = false
  }

  return { folders, loading, error, filter, collapsed, form, formName, formError, edit, editError, busy, load, toggle, openCreate, openRename, closeForm, submitForm, openEdit, closeEdit, saveEdit, dispose }
}
export type AgentFoldersState = ReturnType<typeof useAgentFolders>
