// Restores the exact advertising drill named by the URL (adType + campaign, then group + target family + target).
// The campaign list, the campaign's targets and the target's search terms are three INDEPENDENT reads here: each query is
// built only from the URL ids plus the module's own scope, none uses another reply. When every id of the search-term level is
// present, its read therefore starts together with the targets read instead of after it. The targets call is made first and
// synchronously, so its "another campaign" reset (search-term request, selection, old downstream bundles) always happens
// before the search-term selection is set, and a late reply of a replaced scope or campaign is still dropped by the detail
// module (generation / request tickets). A failed targets read does not block the terms read (it never did: loadTargets
// resolves true after a failure and the error stays on its own level). Click-driven chains (loadChain / selectCampaign) are
// NOT affected: they pick their next level from a reply and stay sequential.
import type { DrDetail } from './useDailyReviewDetail'
import type { DrRestore } from './drCodec'

export async function restoreAdDrill(detail: Pick<DrDetail, 'loadCampaigns' | 'loadTargets' | 'loadTerms'>, r: DrRestore): Promise<void> {
  if (r.ad === '' || r.camp === '') return
  void detail.loadCampaigns()
  const targets = detail.loadTargets({ level: 'target', adType: r.ad, campaignId: r.camp, adGroupId: null, targetFamily: null, targetId: null })
  const terms =
    r.grp === '' || r.fam === '' || r.tgt === ''
      ? Promise.resolve(false)
      : detail.loadTerms({ level: 'searchTerm', adType: r.ad, campaignId: r.camp, adGroupId: r.grp, targetFamily: r.fam, targetId: r.tgt })
  await Promise.all([targets, terms])
}
