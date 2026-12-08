import type { ModelCredential, ModelPurpose } from '../../api/modelSettings'

/**
 * Known JEV configuration defaults. Judgement requests use the Emrank relay only;
 * the official preset remains available for existing configuration management.
 * Opening a form never sends a request or rewrites a stored credential.
 */
export const JEV_OFFICIAL_PRESET = {
  channel: 'TypeSafe',
  baseUrl: 'https://api.typesafe.ai/v1',
  model: 'jev-1.14.0',
} as const

export const JEV_RELAY_PRESET = {
  channel: 'Emrank',
  baseUrl: 'https://emrank.tech/v1',
  model: 'typesafe/jev-1.13.0[slow]',
} as const

export type JevPreset = 'official' | 'relay'

export const JEV_PRESETS = { official: JEV_OFFICIAL_PRESET, relay: JEV_RELAY_PRESET } as const

export interface CredentialFormState {
  editingId: string | null
  purpose: ModelPurpose
  channel: string
  baseUrl: string
  model: string
  secret: string
  enabled: boolean
}

/**
 * Initializes the credential dialog. A new JEV entry gets the requested preset
 * (relay by default); editing or copying an existing row always keeps that row's
 * fields whatever preset is passed. The secret is always blank, so opening a form
 * never reads, retains or rewrites a stored Key.
 */
export function beginCredentialEdit(purpose: ModelPurpose, item: ModelCredential | null = null, copy = false, preset: JevPreset = 'relay'): CredentialFormState {
  const editingId = item && !copy ? item.id : null
  const fields = item
    ? { channel: item.channel, baseUrl: item.baseUrl, model: item.model, enabled: item.enabled }
    : purpose === 'jev'
      ? { ...JEV_PRESETS[preset], enabled: true }
      : { channel: '', baseUrl: '', model: '', enabled: true }
  return { editingId, purpose, ...fields, secret: '' }
}
