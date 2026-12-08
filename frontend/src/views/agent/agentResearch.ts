// M5: explicitly selected stored competitor research (docs/agent/M5-SAVED-RESEARCH.md). Pure helpers only: nothing here fetches,
// collects or touches the model. Project/site is the EXTERNAL competitor project and is never derived from, or matched to, the
// internal businessScope (shop/ASIN).
import { ApiError } from '../../api/http'
import { t, type MessageKey } from '../../i18n'
import {
  RESEARCH_MAX_SAVED,
  RESEARCH_MAX_SELECTED,
  type ResearchOptions,
  type ResearchProject,
  type ResearchRef,
  type ResearchRequest,
  type ResearchSiteCode,
} from '../../types/agent'
import { EVIDENCE_DISPLAY_LIMIT, formatEvidenceData, isRealDate } from './agentModel'

export { RESEARCH_MAX_SAVED, RESEARCH_MAX_SELECTED }
export const RESEARCH_DISPLAY_LIMIT = EVIDENCE_DISPLAY_LIMIT

/** The explicit project/site/date choice. '' = nothing chosen: neither project nor site is ever auto-selected. */
export interface ResearchDraft {
  projectId: string
  siteCode: '' | ResearchSiteCode
  date: string
}

export interface ResearchDraftIssue {
  key: MessageKey
  params?: Record<string, string | number>
}

/** Only the date is prefilled (with the service's business day, like the scope end date); project and site always start empty. */
export const emptyResearchDraft = (options: ResearchOptions | null = null): ResearchDraft => ({ projectId: '', siteCode: '', date: options?.businessDate ?? '' })

export const projectOf = (options: ResearchOptions | null, projectId: string): ResearchProject | null => options?.projects.find((project) => project.projectId === projectId) ?? null

export const sitesOf = (options: ResearchOptions | null, projectId: string): ResearchProject['sites'] => projectOf(options, projectId)?.sites ?? []

/** Changing the project clears the site: a site is never carried over or auto-picked (even when the project has just one). */
export const draftWithProject = (draft: ResearchDraft, projectId: string): ResearchDraft => ({ ...draft, projectId, siteCode: '' })

/** Builds the request only from an explicit, listed project + site and one real, non-future date. Nothing is guessed. */
export function validateResearchDraft(draft: ResearchDraft, options: ResearchOptions | null): { request: ResearchRequest | null; issues: ResearchDraftIssue[] } {
  const issues: ResearchDraftIssue[] = []
  const project = projectOf(options, draft.projectId)
  if (!project) issues.push({ key: 'agent.research.err.project' })
  const site = project?.sites.find((item) => item.siteCode === draft.siteCode)
  if (project && !site) issues.push({ key: 'agent.research.err.site' })
  if (!isRealDate(draft.date)) issues.push({ key: 'agent.research.err.date' })
  else if (options && draft.date > options.businessDate) issues.push({ key: 'agent.research.err.dateLate', params: { date: options.businessDate } })
  if (issues.length > 0 || !project || !site) return { request: null, issues }
  return { request: { projectId: project.projectId, siteCode: site.siteCode, date: draft.date }, issues }
}

/** Selected refs in selection order; ids that are not saved in THIS conversation are dropped (never sent). */
export function selectedResearchRefs(selected: readonly string[], refs: readonly ResearchRef[]): ResearchRef[] {
  const out: ResearchRef[] = []
  for (const id of selected) {
    const ref = refs.find((item) => item.id === id)
    if (ref && !out.includes(ref)) out.push(ref)
  }
  return out
}

/** Ids to send with the next message: only saved refs of this conversation, unique, at most RESEARCH_MAX_SELECTED. */
export const researchIdsToSend = (selected: readonly string[], refs: readonly ResearchRef[]): string[] =>
  selectedResearchRefs(selected, refs)
    .slice(0, RESEARCH_MAX_SELECTED)
    .map((ref) => ref.id)

/** Check/uncheck one saved ref. A third selection is refused (`limited`), never replaces an existing one. */
export function toggleResearchSelection(
  selected: readonly string[],
  id: string,
  refs: readonly ResearchRef[],
): { selected: string[]; limited: boolean } {
  if (selected.includes(id)) return { selected: selected.filter((item) => item !== id), limited: false }
  if (!refs.some((ref) => ref.id === id)) return { selected: selected.slice(), limited: false }
  if (selected.length >= RESEARCH_MAX_SELECTED) return { selected: selected.slice(), limited: true }
  return { selected: [...selected, id], limited: false }
}

/** Select a newly added ref, or the only matching saved ref. Multiple existing versions are ambiguous: require manual choice. */
export function findAttachedRef(previous: readonly ResearchRef[], next: readonly ResearchRef[], request: ResearchRequest): ResearchRef | null {
  const known = new Set(previous.map((ref) => ref.id))
  const matches = next.filter((ref) => ref.projectId === request.projectId && ref.siteCode === request.siteCode && ref.date === request.date)
  const fresh = matches.filter((ref) => !known.has(ref.id))
  if (fresh.length === 1) return fresh[0]!
  return fresh.length === 0 && matches.length === 1 ? matches[0]! : null
}

export const canSaveMoreResearch = (refs: readonly ResearchRef[]): boolean => refs.length < RESEARCH_MAX_SAVED

/** "Project · SITE · date" (collection day). Text only. */
export const researchTitle = (ref: Pick<ResearchRef, 'projectName' | 'siteCode' | 'date'>): string => `${ref.projectName} · ${ref.siteCode} · ${ref.date}`

/** History/strip label of a sent id: the saved ref's title when this conversation still lists it, otherwise the raw id (never invented). */
export const researchLabel = (id: string, refs: readonly ResearchRef[]): string => {
  const ref = refs.find((item) => item.id === id)
  return ref ? researchTitle(ref) : id
}

export const researchStateKey = (state: ResearchRef['state']): MessageKey => `agent.research.state.${state}` as MessageKey

/** Raw saved JSON as plain text (null stays null, 0 stays 0, noData/disabled stay as saved). Text interpolation only. */
export const formatResearchData = (data: unknown): { text: string; cut: boolean } => formatEvidenceData(data)

/** Failure text inside the research area only; the service's already-sanitized `detail` is appended when present. */
export function describeResearchError(caught: unknown, fallback: MessageKey): string {
  if (!(caught instanceof ApiError)) return t(fallback)
  switch (caught.kind) {
    case 'timeout':
      return t('agent.research.err.timeout')
    case 'network':
      return t('agent.error.network')
    case 'invalid':
      return t('agent.error.invalid')
    case 'aborted':
      return t('agent.error.aborted')
    case 'unavailable':
      return caught.detail ? `${t('agent.research.err.unavailable')} ${caught.detail}` : t('agent.research.err.unavailable')
    case 'http':
      if (caught.status === 409) return caught.detail ? `${t('agent.research.err.conflict')} ${caught.detail}` : t('agent.research.err.conflict')
      if (caught.status === 404) return t('agent.research.err.notFound')
      return caught.detail ? `${t(fallback)} ${caught.detail}` : t(fallback)
  }
}
