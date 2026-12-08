import { t } from '../../i18n'
import type { AssetLabel, enAssets } from '../../i18n/agentAssets'
export const assetText = (key: AssetLabel): string => t(`agent.assets.${key}` as keyof typeof enAssets)
export const assetError = (error: unknown): string => error instanceof Error ? error.message : String(error)
export const splitTags = (text: string): string[] => [...new Set(text.split(/[,，\n]/).map(x => x.trim()).filter(Boolean))]
