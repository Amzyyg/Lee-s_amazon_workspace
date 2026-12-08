// Skill-centric package helpers (docs/agent/SKILL-CENTRIC-API.md §1). Pure functions only: nothing here fetches, saves, publishes,
// enables or executes anything. The host's `validation` stays authoritative; `localChecks` only previews UNSAVED edits.
import { parseFiles } from '../../api/agentAssetParsers'
import { SKILL_DIRECTORIES, type PackageFiles, type SkillIssue } from '../../types/agentAssets'

export const SKILL_SECTIONS = ['能力目标', '适用与不适用场景', '所需输入与前置条件', '执行方法', '资源导航', '输出要求', '限制与缺数处理'] as const
export const SKILL_ENTRY_LIMIT = 60000
export const ROOT_FILES = ['SKILL.md', 'skill.json'] as const
export const SKILL_ID = /^[a-z0-9][a-z0-9-]{0,79}$/

/** Schema 2 starter: H1 + the seven fixed H2 sections, and a skill.json that lets the host derive the description (no duplicate metadata). */
export function skillTemplate(title: string): Record<string, string> {
  const name = title.trim() || '新 Skill'
  const body = `# ${name}\n\n` + SKILL_SECTIONS.map((section) => `## ${section}\n\n`).join('')
  const config = { triggers: [], access: 'none', collaborators: [], guides: [], requiresExecution: false }
  return { 'SKILL.md': body, 'skill.json': JSON.stringify(config, null, 2) + '\n' }
}

export type FileKind = 'markdown' | 'mermaid' | 'script' | 'config' | 'text'
export function fileKind(path: string): FileKind {
  if (path === 'skill.json') return 'config'
  if (path.startsWith('scripts/') || /\.(py|js|mjs)$/.test(path)) return 'script'
  if (path.endsWith('.mmd')) return 'mermaid'
  if (path.endsWith('.md')) return 'markdown'
  return 'text'
}

export interface TreeRow { key: string; name: string; depth: number; dir: boolean; path: string; empty: boolean; fixed: boolean; legacy: boolean }
/**
 * Navigator rows. Schema 2 always shows the four fixed directories (an empty one is marked `empty`, never filled with a fake file);
 * schema 1 shows only the real paths, and any top-level folder that is not a fixed directory is marked `legacy` (never moved).
 */
export function treeRows(files: Record<string, string>, schemaVersion: 1 | 2, directories: readonly string[]): TreeRow[] {
  const paths = Object.keys(files).sort((a, b) => (a === 'SKILL.md' ? -1 : b === 'SKILL.md' ? 1 : a.localeCompare(b)))
  const fixed = new Set<string>(SKILL_DIRECTORIES)
  const tops = new Set<string>([...(schemaVersion === 2 ? SKILL_DIRECTORIES : []), ...directories, ...paths.filter((path) => path.includes('/')).map((path) => path.split('/')[0]!)])
  const rows: TreeRow[] = []
  for (const path of paths.filter((item) => !item.includes('/'))) rows.push({ key: `f:${path}`, name: path, depth: 0, dir: false, path, empty: false, fixed: (ROOT_FILES as readonly string[]).includes(path), legacy: schemaVersion === 2 && !(ROOT_FILES as readonly string[]).includes(path) })
  const ordered = [...tops].sort((a, b) => (fixed.has(a) === fixed.has(b) ? (fixed.has(a) ? SKILL_DIRECTORIES.indexOf(a as never) - SKILL_DIRECTORIES.indexOf(b as never) : a.localeCompare(b)) : fixed.has(a) ? -1 : 1))
  for (const top of ordered) {
    const inside = paths.filter((path) => path.startsWith(top + '/'))
    rows.push({ key: `d:${top}`, name: top, depth: 0, dir: true, path: top, empty: inside.length === 0, fixed: fixed.has(top), legacy: !fixed.has(top) })
    const seen = new Set<string>()
    for (const path of inside) {
      const parts = path.split('/')
      for (let i = 2; i < parts.length; i++) {
        const dir = parts.slice(0, i).join('/')
        if (!seen.has(dir)) { seen.add(dir); rows.push({ key: `d:${dir}`, name: parts[i - 1]!, depth: i - 1, dir: true, path: dir, empty: false, fixed: false, legacy: !fixed.has(top) }) }
      }
      rows.push({ key: `f:${path}`, name: parts.at(-1)!, depth: parts.length - 1, dir: false, path, empty: false, fixed: false, legacy: !fixed.has(top) })
    }
  }
  return rows
}

/** Headings outside fenced code, mirroring the host rule (H1 present; each of the seven H2 sections exactly once). */
function headings(source: string): { title: boolean; sections: string[] } {
  let fence: string | null = null, title = false
  const sections: string[] = []
  for (const line of source.split(/\r?\n/)) {
    const f = /^\s*(`{3,}|~{3,})/.exec(line)
    if (f) { if (!fence) fence = f[1]![0]!; else if (f[1]![0] === fence) fence = null; continue }
    if (fence) continue
    if (/^#\s+\S/.test(line)) title = true
    const h = /^##\s+(.+?)\s*$/.exec(line)
    if (h) sections.push(h[1]!)
  }
  return { title, sections }
}

/** Relative Markdown links that do not resolve inside the package (external links and anchors are ignored). */
function brokenLinks(files: Record<string, string>): SkillIssue[] {
  const out: SkillIssue[] = []
  for (const [path, content] of Object.entries(files)) {
    if (!path.endsWith('.md')) continue
    for (const match of content.matchAll(/\[[^\]\n]*\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g)) {
      const target = match[1]!
      if (target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue
      let decoded: string
      try { decoded = decodeURIComponent(target.split('#')[0]!) } catch { out.push({ code: 'assetReferenceMissing', path, message: `引用编码无效：${target}` }); continue }
      const parts: string[] = path.split('/').slice(0, -1)
      for (const part of decoded.split('/')) { if (part === '..') parts.pop(); else if (part !== '.' && part !== '') parts.push(part) }
      if (decoded.startsWith('/') || !(parts.join('/') in files)) out.push({ code: 'assetReferenceMissing', path, message: `引用不存在：${target}` })
    }
  }
  return out
}

/**
 * Local preview of the host format rules for the CURRENT (possibly unsaved) editor content. Advisory only: it never blocks saving a
 * draft and never rewrites, reorders or trims the text. The saved draft's `validation` remains the authoritative result.
 */
export function localChecks(files: Record<string, string>, schemaVersion: 1 | 2): SkillIssue[] {
  const out: SkillIssue[] = []
  const entry = files['SKILL.md'] ?? ''
  if (!entry.trim()) out.push({ code: 'skillEntry', path: 'SKILL.md', message: 'SKILL.md 不能为空。' })
  if (entry.length > SKILL_ENTRY_LIMIT) out.push({ code: 'skillEntry', path: 'SKILL.md', message: `SKILL.md 最多 ${SKILL_ENTRY_LIMIT} 字符（当前 ${entry.length}），不会被截断。` })
  if ('skill.json' in files) {
    try {
      const value = JSON.parse(files['skill.json']!) as unknown
      if (value === null || typeof value !== 'object' || Array.isArray(value)) out.push({ code: 'skillConfig', path: 'skill.json', message: 'skill.json 必须是 JSON 对象。' })
      else {
        const allowed = ['description', 'triggers', 'access', 'collaborators', 'guides', 'requiresExecution']
        const extra = Object.keys(value).filter((key) => !allowed.includes(key))
        if (extra.length) out.push({ code: 'skillConfig', path: 'skill.json', message: `skill.json 只接受 ${allowed.join(' / ')}；多余字段：${extra.join(', ')}。` })
      }
    } catch { out.push({ code: 'skillConfig', path: 'skill.json', message: 'skill.json 不是有效 JSON。' }) }
  }
  if (schemaVersion === 2) {
    for (const path of Object.keys(files)) {
      if (!(ROOT_FILES as readonly string[]).includes(path) && !(SKILL_DIRECTORIES as readonly string[]).includes(path.split('/')[0]!)) out.push({ code: 'skillDirectory', path, message: '请放入固定资源目录（references / sops / diagrams / scripts）；不会自动移动。' })
    }
    const found = headings(entry)
    if (!found.title) out.push({ code: 'skillTitle', path: 'SKILL.md', message: '入口需要一级标题（# 名称）。' })
    for (const section of SKILL_SECTIONS) {
      const n = found.sections.filter((value) => value === section).length
      if (n !== 1) out.push({ code: 'skillSection', path: 'SKILL.md', message: n === 0 ? `缺少章节：## ${section}` : `章节重复：## ${section}` })
    }
  }
  return [...out, ...brokenLinks(files)]
}

export interface ImportPlan {
  /** Paths only in the import. */
  added: string[]
  /** Same path, different content: replaced ONLY when the user explicitly ticks them. */
  conflicts: string[]
  unchanged: string[]
  /** Paths in the current draft that the import does not contain: always kept (an import never deletes). */
  kept: string[]
  /** Schema 2 only: imported paths outside SKILL.md / skill.json / fixed directories (kept as-is and reported, never moved). */
  outside: string[]
}
/** Folder/JSON import compared with the current draft. Relative paths are preserved exactly; nothing is flattened or deleted. */
export function planImport(current: Record<string, string>, incoming: Record<string, string>, schemaVersion: 1 | 2): ImportPlan {
  const plan: ImportPlan = { added: [], conflicts: [], unchanged: [], kept: [], outside: [] }
  for (const [path, text] of Object.entries(incoming)) {
    if (!(path in current)) plan.added.push(path)
    else if (current[path] === text) plan.unchanged.push(path)
    else plan.conflicts.push(path)
    if (schemaVersion === 2 && !(ROOT_FILES as readonly string[]).includes(path) && !(SKILL_DIRECTORIES as readonly string[]).includes(path.split('/')[0]!)) plan.outside.push(path)
  }
  for (const path of Object.keys(current)) if (!(path in incoming)) plan.kept.push(path)
  for (const list of Object.values(plan)) (list as string[]).sort()
  return plan
}
/** Applies a plan: adds new files, replaces only the explicitly approved conflicts, keeps everything else. Validates the result. */
export function applyImport(current: Record<string, string>, incoming: Record<string, string>, replace: readonly string[]): Record<string, string> {
  const next = { ...current }
  for (const [path, text] of Object.entries(incoming)) if (!(path in current) || replace.includes(path)) next[path] = text
  const checked = parseFiles(next)
  if (!checked['SKILL.md']?.trim()) throw new Error('SKILL.md 不能为空')
  return checked
}

/**
 * Files from a browser folder pick. `webkitRelativePath` starts with the chosen folder name: that ONE leading segment is dropped
 * (the package root), everything below is kept as the exact relative path. Case-insensitive duplicates are refused.
 */
export async function readFolderFiles(list: readonly File[]): Promise<Record<string, string>> {
  if (list.length > 100) throw new Error('最多 100 个文件。')
  if (list.reduce((sum, file) => sum + file.size, 0) > 1_500_000) throw new Error('导入总量最多 1.5MB。')
  const files: Record<string, string> = {}, names = new Set<string>()
  for (const file of list) {
    if (file.size > 300_000) throw new Error(`${file.name} 超过单文件 300KB 上限。`)
    const relative = file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name
    if (!relative) continue
    if (names.has(relative.toLowerCase())) throw new Error(`重复路径：${relative}`)
    names.add(relative.toLowerCase())
    files[relative] = await file.text()
  }
  return parseFiles(files)
}

/** Export of the current draft as the same file-list package the import accepts (schema, fixed directories and provenance kept). */
export function exportPackage(value: { id: string; title: string; source: string; files: Record<string, string>; schemaVersion: 1 | 2; directories: readonly string[]; provenance?: PackageFiles['provenance'] }): PackageFiles {
  return { id: value.id, title: value.title, source: value.source, files: { ...value.files }, schemaVersion: value.schemaVersion, directories: [...value.directories], provenance: value.provenance ?? null }
}

export const provenanceLabel = (kind: string | undefined | null): string =>
  kind === 'manual' ? '网页手动' : kind === 'development' ? '开发协作导入' : kind === 'web-ai' ? '网页 AI 候选' : kind === 'conversation' ? '对话沉淀' : kind === 'legacy' ? '旧文字 Skill 转换' : '未记录'
