// Analytics group entry: exactly the five existing nav ids owned by this migration batch.
import { createAnomalies } from './anomalies.js'
import { createOperations } from './operations.js'
import { createDailyReview } from './daily-review.js'
import { createDiagnostics } from './diagnostics.js'
import { createSales } from './sales.js'

/** Returns { anomalies, operations, 'daily-review': ..., diagnostics, sales }; each entry is { enter(), stop() }. */
export function createPages(main, read) {
  return {
    anomalies: createAnomalies(main, read),
    operations: createOperations(main, read),
    'daily-review': createDailyReview(main, read),
    diagnostics: createDiagnostics(main, read),
    sales: createSales(main, read),
  }
}
