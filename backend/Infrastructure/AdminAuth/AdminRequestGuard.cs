namespace Yfn.Workbench.Api.Infrastructure;

public static class AdminRequestGuard
{
    // POST /api/auth/login and POST /api/auth/logout accept only a same-origin caller.
    //
    // The rule (docs/admin-login.md states it verbatim for the gateway author):
    //   * Sec-Fetch-Site, when present, must be "same-origin" or "none"; "cross-site" and "same-site" are refused.
    //   * Origin, when present, must be exactly "<request scheme>://<exact Host header>" (case-insensitive). A different
    //     host, port, scheme, an opaque "null" origin or an unparsable value is refused.
    //   * Origin absent is accepted only together with absent or same-origin/none fetch metadata, which a browser never
    //     produces for a cross-site POST; this is what lets the local checks and the gateway's own HTTP probes call in.
    // The scheme comes from the request itself (honouring X-Forwarded-Proto only from the loopback proxy), so a plain HTTP
    // preview cannot borrow an HTTPS origin and vice versa.
    public static bool SameOriginAllowed(string? origin, string? secFetchSite, string? host, bool isHttps)
    {
        if (!string.IsNullOrEmpty(secFetchSite) &&
            !string.Equals(secFetchSite, "same-origin", StringComparison.OrdinalIgnoreCase) &&
            !string.Equals(secFetchSite, "none", StringComparison.OrdinalIgnoreCase))
            return false;
        if (string.IsNullOrEmpty(origin)) return true;
        if (string.IsNullOrEmpty(host)) return false;
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var parsed)) return false;
        if (parsed.Scheme != Uri.UriSchemeHttp && parsed.Scheme != Uri.UriSchemeHttps) return false;
        var expected = (isHttps ? "https://" : "http://") + host;
        return string.Equals(origin, expected, StringComparison.OrdinalIgnoreCase);
    }
}
