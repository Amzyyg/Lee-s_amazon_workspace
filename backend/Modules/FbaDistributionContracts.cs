namespace Yfn.Workbench.Api.Modules;

// New FBA tab: confirmed latest daily balances, not balances projected from newer movements.
// Quantity strings preserve decimal precision; null means no reported value, not zero.
public sealed record FbdScope(string SourceAccount, string WarehouseId, string? WarehouseName,
    string? ReportDate, string? LatestMovementDate, string? LatestLedgerPublicationDate,
    string? LatestMovementPublicationDate, string? LedgerPublishedAt, string? MovementPublishedAt,
    string SnapshotVersion);
public sealed record FbdOptions(FbdScope[] Scopes, string GeneratedAt, string[] Warnings);
public sealed record FbdIdentity(string SourceAccount, string WarehouseId, string? Sku, string? Msku,
    string? Asin, string? Fnsku, string? SourceMsku);
public sealed record FbdCountry(string? Country, string? Sellable, string? Other, string? Total,
    decimal? SellableShare, int LedgerRows, bool HasMissingQuantities);
public sealed record FbdProduct(string Key, FbdIdentity Identity, string? ProductName,
    string? Sellable, string? Other, string? Total, FbdCountry[] Countries, bool HasMissingQuantities);
public sealed record FbdTotals(string? Sellable, string? Other, string? Total, int ProductCount, int CountryCount);
public sealed record FbdQueryEcho(string SourceAccount, string WarehouseId, string Text, int Page, int PageSize);
public sealed record FbdList(FbdScope Scope, FbdQueryEcho QueryEcho, FbdProduct[] Rows, int TotalRows,
    FbdTotals Totals, string State, string[] Warnings, string GeneratedAt);
public sealed record FbdDetailEcho(string SourceAccount, string WarehouseId, string Key, string SnapshotVersion);
public sealed record FbdLedgerEvidence(string RowKey, string? Country, string? Disposition,
    string? StartingBalance, string? EndingBalance, string? NetChange,
    Dictionary<string, string?> Flows, string? InTransitBetweenWarehouses);
public sealed record FbdMovementEvidence(string RowKey, string ReportDate, string Period,
    string? Country, string? Disposition, string? EventType, string? Quantity, string? FulfillmentCenter,
    string? ReferenceId, string? Reason, string? ReconciledQuantity, string? UnreconciledQuantity);
public sealed record FbdReconciliation(string? Country, string? Disposition, string? StartingBalance,
    string? EndingBalance, string? LedgerNetChange, string? MovementNetChange, string? Difference, string State);
public sealed record FbdCoverage(string? StartDate, string? EndDate, int ExpectedDays,
    int CoveredDays, string[] MissingDates);
public sealed record FbdDetail(FbdScope Scope, FbdDetailEcho QueryEcho, FbdIdentity Identity,
    FbdLedgerEvidence[] Ledger, FbdMovementEvidence[] Movements, FbdReconciliation[] Reconciliation,
    FbdCoverage MovementCoverage, int TotalMovementRows, bool MovementsTruncated,
    string[] Warnings, string GeneratedAt);
