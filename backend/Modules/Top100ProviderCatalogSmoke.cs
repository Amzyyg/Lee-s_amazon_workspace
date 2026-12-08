namespace Yfn.Workbench.Api.Modules;

// Executable smoke check of the catalogue's static initialisation order.
//
// OperationsCatalog.Consumers is a lazy property because it reads Providers, Modules and Top100Providers. If it were
// instead a static field initializer placed above Top100Providers, reading it during type initialisation would see
// Top100Providers == null and throw a TypeInitializationException / NullReferenceException at runtime — a build
// succeeds either way, so the ordering must be exercised by running code. Run() touches the real members in the real
// order and returns the failures; the offline checks project calls it, and the endpoint path that would break is the
// first request to /api/operations/options or the Top100 panel.
public static class Top100ProviderCatalogSmoke
{
    public static string[] Check()
    {
        var failures = new List<string>();
        OperationsCatalog.Consumer[] consumers;
        try
        {
            // The order is the defect: Consumers is read before anything else has necessarily touched Top100Providers.
            consumers = OperationsCatalog.Consumers;
        }
        catch (Exception ex)
        {
            failures.Add("OperationsCatalog.Consumers threw " + ex.GetType().Name);
            return [.. failures];
        }

        if (!ReferenceEquals(consumers, OperationsCatalog.Consumers))
            failures.Add("Consumers is not cached (a new array per read would hide the ordering defect only sometimes)");

        var top100 = consumers.Where(consumer => consumer.ModuleKey == OperationsCatalog.Top100Module).ToArray();
        foreach (var provider in OperationsCatalog.Top100Providers)
        {
            if (!top100.Any(consumer => consumer.ProviderId == provider.ProviderId &&
                                        consumer.InterfaceId == provider.InterfaceId))
                failures.Add("Top100 consumer missing for " + provider.ProviderId);
        }

        if (top100.Any(consumer => consumer.InterfaceId.Contains("aba", StringComparison.Ordinal)))
            failures.Add("An ABA interface is attributed to Top100");
        if (top100.Any(consumer => consumer.ProviderId == "xydc"))
            failures.Add("xydc has no category list interface but is attributed to Top100");
        var competitor = consumers.Where(consumer => consumer.ModuleKey == CompetitorMonitoringQueries.ModuleKey).ToArray();
        foreach (var provider in OperationsCatalog.CompetitorProviders)
        {
            if (!competitor.Any(consumer => consumer.ProviderId == provider.ProviderId &&
                                            consumer.InterfaceId == provider.InterfaceId))
                failures.Add("competitorMonitoring consumer missing for " + provider.ProviderId);
        }
        if (competitor.Any(consumer => consumer.InterfaceId.Contains("aba", StringComparison.Ordinal) ||
                                        consumer.InterfaceId.Contains("keyword", StringComparison.Ordinal)))
            failures.Add("An ABA or keyword-rank interface is attributed to competitorMonitoring");
        if (competitor.Any(consumer => consumer.ProviderId == "xydc"))
            failures.Add("xydc has no competitor detail interface but is attributed to competitorMonitoring");
        if (consumers.Any(consumer => consumer.ModuleKey is "ownedAsin"))
            failures.Add("A not-implemented module is listed as a consumer");

        foreach (var provider in OperationsCatalog.Providers)
        {
            if (!OperationsCatalog.ConsumersOf(provider.ProviderId)
                    .Any(consumer => consumer.ModuleKey == OperationsCatalog.MarketTrafficModule &&
                                     consumer.InterfaceId == provider.InterfaceId))
                failures.Add("marketTraffic consumer missing for " + provider.ProviderId);
        }

        foreach (var providerId in OperationsCatalog.ProviderIds)
        {
            if (!OperationsCatalog.IsAnyProvider(providerId))
                failures.Add("Provider id rejected by the run/usage filter: " + providerId);
        }

        return [.. failures];
    }
}
