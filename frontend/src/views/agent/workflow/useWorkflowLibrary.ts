// Workflow Library state: backend templates + runtime capability and the task list. Creating a task is one explicit POST that is
// never retried; after an uncertain outcome only a list reload reconciles it (the typed title stays in the form).
import { computed, ref, shallowRef } from 'vue'
import { createWorkflowTask, fetchWorkflowTasks, fetchWorkflowTemplates } from '../../../api/agentWorkflow'
import type { WorkflowTask, WorkflowTaskStatus, WorkflowTaskSummary, WorkflowTemplateList, WorkflowTemplate } from '../../../types/agentWorkflow'
import { describeWorkflowError, isAbort, isUncertain } from './workflowText'

export function useWorkflowLibrary() {
  const templates = shallowRef<WorkflowTemplateList | null>(null)
  const tasks = shallowRef<WorkflowTaskSummary[] | null>(null)
  const templatesError = ref('')
  const tasksError = ref('')
  const loading = ref(false)
  const creating = ref(false)
  const createError = ref('')
  const filter = ref<WorkflowTaskStatus | 'all'>('all')
  let readController: AbortController | null = null
  let writeController: AbortController | null = null

  const counts = computed(() => {
    const out: Record<WorkflowTaskStatus | 'all', number> = { all: 0, active: 0, waiting: 0, completed: 0, archived: 0 }
    for (const task of tasks.value ?? []) { out[task.status] += 1; if (task.status !== 'archived') out.all += 1 }
    return out
  })
  /** "All" lists every non-archived task; archived tasks are only shown under their own filter. */
  const visibleTasks = computed(() => [...(tasks.value ?? [])]
    .filter((task) => (filter.value === 'all' ? task.status !== 'archived' : task.status === filter.value))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))

  const templateOf = (task: Pick<WorkflowTaskSummary, 'templateId' | 'templateVersion'>): WorkflowTemplate | null =>
    templates.value?.items.find((item) => item.id === task.templateId && item.version === task.templateVersion) ?? null

  async function load(): Promise<void> {
    readController?.abort()
    const own = new AbortController()
    readController = own
    loading.value = true
    templatesError.value = ''
    tasksError.value = ''
    await Promise.all([
      fetchWorkflowTemplates(own.signal).then((value) => { templates.value = value }, (caught: unknown) => { if (!isAbort(caught)) templatesError.value = describeWorkflowError(caught) }),
      fetchWorkflowTasks(own.signal).then((value) => { tasks.value = value }, (caught: unknown) => { if (!isAbort(caught)) tasksError.value = describeWorkflowError(caught) }),
    ])
    if (readController === own) { loading.value = false; readController = null }
  }

  /** Returns the created task, or null (the error is shown and the caller keeps the typed title). */
  async function create(template: WorkflowTemplate, title: string): Promise<WorkflowTask | null> {
    if (creating.value) return null
    const own = new AbortController()
    writeController = own
    creating.value = true
    createError.value = ''
    try {
      return await createWorkflowTask({ templateId: template.id, templateVersion: template.version, title: title.trim() }, own.signal)
    } catch (caught) {
      if (isAbort(caught)) return null
      createError.value = isUncertain(caught) ? `${describeWorkflowError(caught)} 结果未知，未自动重试；请刷新任务列表核对。` : describeWorkflowError(caught)
      return null
    } finally {
      if (writeController === own) { creating.value = false; writeController = null }
    }
  }

  function dispose(): void {
    readController?.abort()
    writeController?.abort()
  }

  return { templates, tasks, templatesError, tasksError, loading, creating, createError, filter, counts, visibleTasks, templateOf, load, create, dispose }
}

export type WorkflowLibraryState = ReturnType<typeof useWorkflowLibrary>
