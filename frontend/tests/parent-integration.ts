// Parent-owned read-only integration checks. No collection actions or ERP calls.
import * as ads from '../src/api/advertising'
import * as shops from '../src/api/shops'
import * as listings from '../src/api/listings'
import * as data from '../src/api/dataExplorer'
import * as sales from '../src/api/sales'
import * as collection from '../src/api/collection'
import type { AdsScope, SimulationRequest, TermItemsRequest } from '../src/types/advertising'

export async function runIntegration() {
  let signal:AbortSignal = new AbortController().signal
  const results: Array<Record<string,unknown>> = []
  async function check(name:string, fn:()=>Promise<unknown>) {
    signal = AbortSignal.timeout(45000)
    try { const value=await fn(); const r=value as Record<string,unknown>;results.push({name,ok:true,count:r?.count??null,completeness:r?.completeness??null});return value }
    catch(e) { results.push({name,ok:false,error:e instanceof Error?e.message:String(e)});return null }
  }
  await check('shop-options',()=>shops.fetchShopOptions(null,signal))
  await check('shops',()=>shops.fetchShops({text:'',country:'',authorizationState:'',page:1,pageSize:25},signal))
  const listingResponse=await check('listings',()=>listings.fetchListings({text:'',asin:'',sku:'',owner:'',status:'',siteId:'',page:1,pageSize:25,displayCurrency:'original'},signal)) as Awaited<ReturnType<typeof listings.fetchListings>>|null
  if(listingResponse?.rows[0]){
    await check('listing-item',()=>listings.fetchListing({listingId:listingResponse.rows[0]!.listingId,displayCurrency:'original'},signal))
    await check('listing-group',()=>listings.fetchListingGroup({listingId:listingResponse.rows[0]!.listingId,displayCurrency:'original'},signal))
  }
  await check('catalog',()=>data.fetchCatalog({text:'',layer:'all'},signal))
  await check('dataset-meta',()=>data.fetchDataset('mart.shops',signal))
  await check('dataset-schema',()=>data.fetchSchema('mart.shops',signal))
  await check('dataset-preview',()=>data.fetchPreview({datasetId:'mart.shops',page:1,pageSize:1},signal))
  const scope:AdsScope={adType:'SP',campaignState:'all',targetingMode:'all',preset:'custom',startDate:'2026-08-24',endDate:'2026-08-24',shopIds:[],siteIds:[],campaignText:'',asinText:'',skuText:'',campaignIds:[],portfolioIds:[],ownerIds:[],comparisonEnabled:true,displayCurrency:'original'}
  const campaigns=await check('campaign-list',()=>ads.fetchCampaigns({...scope,sort:null,page:1,pageSize:25},signal)) as Awaited<ReturnType<typeof ads.fetchCampaigns>>|null
  await check('ad-options',()=>ads.fetchAdsOptions(null,signal))
  await check('ad-overview',()=>ads.fetchAdsOverview(scope,signal))
  await check('ad-categories',()=>ads.fetchCategorySummaries(scope,signal))
  await check('ad-category-list',()=>ads.fetchCategoryCampaigns({...scope,category:'automatic',sort:null,page:1,pageSize:25},signal))
  const first=campaigns?.rows[0]?.identity
  if(first){
    const address={marketId:first.marketId,campaignId:first.campaignId,startDate:scope.startDate,endDate:scope.endDate,displayCurrency:scope.displayCurrency}
    await check('campaign-detail',()=>ads.fetchCampaignDetail(address,signal))
    for(const subset of ['adGroups','products','keywords','targets','searchTerms','placements'] as const)
      await check('subset-'+subset,()=>ads.fetchDetailSubset(subset,{address,adGroupId:null,targetId:null,sort:null,page:1,pageSize:25},signal))
    await check('usage-evidence',()=>ads.fetchUsageEvidence(address,signal))
    const terms:TermItemsRequest={preset:'custom',startDate:scope.startDate,endDate:scope.endDate,shopIds:[],siteIds:[],marketId:first.marketId,campaignId:null,keywordText:'',kind:'searchTerms',groupKey:null,sort:null,page:1,pageSize:25,displayCurrency:'original'}
    await check('term-groups',()=>ads.fetchTermGroups(terms,signal))
    const items=await check('term-items',()=>ads.fetchTermItems(terms,signal)) as Awaited<ReturnType<typeof ads.fetchTermItems>>|null
    const eligible=items?.rows.find(r=>r.targetId!==null)
    if(eligible){
      const req:SimulationRequest={simulationType:'singleSearchTermRemoval',scope:{startDate:scope.startDate,endDate:scope.endDate,shopIds:[],siteIds:[]},marketId:first.marketId,campaignId:eligible.campaignId,query:null,
        items:[{itemKey:eligible.itemKey,text:eligible.text,targetId:eligible.targetId,campaignId:eligible.campaignId,adGroupId:eligible.adGroupId,sourceFamily:eligible.sourceFamily}]}
      await check('simulation',()=>ads.runSimulation(req,signal))
    }
  }
  for(const source of ['salesAnalysis','productAnalyzeMultiIndex'] as const)
    await check('sales-'+source,()=>sales.fetchSales({source,preset:'custom',startDate:scope.startDate,endDate:scope.endDate,includeToday:false,siteIds:[],shopIds:[],ownerIds:[],categoryIds:[],termField:'asin',asinSkuTerms:[],displayCurrency:'original',comparisonEnabled:true,sort:null,page:1,pageSize:25},signal))
  await check('collection-status',()=>collection.fetchCollectionStatus(null,signal))
  await check('collection-history',()=>collection.fetchRunHistory({page:1,pageSize:25},signal))
  return results
}
