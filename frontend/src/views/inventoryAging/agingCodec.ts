// FBA inventory aging URL codec. Keys: shop, region. Defaults (all / all) never appear in the URL. The filters are
// the closed sets of the contract (shop AZ01 / AZ12, region UK / EU); an unknown URL value falls back to "all" and is
// never sent to the server.
import type { QueryCodec } from '../../composables/useQueryState'
import { AGING_REGIONS, AGING_SHOPS, type AgingQuery } from '../../types/inventoryAging'
import { readEnum, writeString } from '../../utils/queryCodec'

export const agingCodec: QueryCodec<AgingQuery> = {
  keys: ['shop', 'region'],
  defaults: () => ({ shop: 'all', region: 'all' }),
  decode: (query) => ({
    shop: readEnum(query, 'shop', AGING_SHOPS, 'all'),
    region: readEnum(query, 'region', AGING_REGIONS, 'all'),
  }),
  encode: (value) => ({
    shop: writeString(value.shop, 'all'),
    region: writeString(value.region, 'all'),
  }),
  validate: () => [],
}
