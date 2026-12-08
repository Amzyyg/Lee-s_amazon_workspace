using System.Net;
using System.Net.Sockets;

namespace Yfn.Workbench.Api.Infrastructure;

// Outbound AI endpoint rules for the generic OpenAI-compatible transport.
//
// The Base URL is user supplied, so it is validated when a credential is saved, again immediately before a request is
// sent (with DNS resolution), and once more inside the socket connector, which opens the connection only to an address
// it just classified as public. The request carries an API secret, therefore an address that points at this machine or
// at a local/private/link-local network is refused instead of being forwarded to. Redirects are never followed (the
// HttpClient handler sets AllowAutoRedirect = false), so a redirect cannot move the bearer header to an unvalidated host
// either.
//
// No per-provider preset or protocol name is invented here: any HTTPS host with an optional path prefix (for example
// /v1) is accepted, and the caller appends /chat/completions.
public static class AiEndpointRules
{
    public const string CompletionPath = "/chat/completions";
    private static readonly string[] LocalHostSuffixes = [".localhost", ".local", ".internal", ".lan", ".home", ".corp"];

    // Returns the canonical Base URL (no trailing slash) or a safe error code. The path prefix is kept as written.
    public static (string? Value, string? Code) NormalizeBaseUrl(string? value)
    {
        var text = (value ?? "").Trim();
        if (text.Length is < 1 or > 500) return (null, "invalidBaseUrl");
        if (text.Any(char.IsWhiteSpace) || text.Contains('?') || text.Contains('#')) return (null, "invalidBaseUrl");
        if (!Uri.TryCreate(text, UriKind.Absolute, out var uri)) return (null, "invalidBaseUrl");
        if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)) return (null, "invalidBaseUrl");
        if (uri.Host.Length == 0 || uri.UserInfo.Length != 0) return (null, "invalidBaseUrl");
        if (uri.Query.Length != 0 || uri.Fragment.Length != 0) return (null, "invalidBaseUrl");
        if (HostProblem(uri.Host) is { } problem) return (null, problem);
        return (uri.GetLeftPart(UriPartial.Path).TrimEnd('/'), null);
    }

    public static Uri? CompletionUri(string baseUrl) =>
        Uri.TryCreate(baseUrl.TrimEnd('/') + CompletionPath, UriKind.Absolute, out var uri) ? uri : null;

    // Synchronous host check that needs no DNS: an IP literal must be publicly routable, a local host name is refused.
    public static string? HostProblem(string host)
    {
        var name = Unbracket(host).Trim().TrimEnd('.').ToLowerInvariant();
        if (name.Length == 0) return "invalidBaseUrl";
        if (IPAddress.TryParse(name, out var literal)) return IsPublicAddress(literal) ? null : "blockedEndpoint";
        if (name == "localhost" || LocalHostSuffixes.Any(suffix => name.EndsWith(suffix, StringComparison.Ordinal)))
            return "blockedEndpoint";
        // A provider endpoint is a public host name; a bare machine name would resolve inside a local search domain.
        if (!name.Contains('.')) return "invalidBaseUrl";
        return null;
    }

    // Second check, with resolution, immediately before the request. Every resolved address must be public: one private
    // answer is enough to refuse the whole candidate, so a mixed or rebinding answer cannot reach a local service.
    public static async Task<string?> ProblemAsync(Uri uri, Func<string, CancellationToken, Task<IPAddress[]>> resolve,
        CancellationToken ct)
    {
        if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)) return "invalidBaseUrl";
        if (uri.UserInfo.Length != 0 || uri.Query.Length != 0 || uri.Fragment.Length != 0) return "invalidBaseUrl";
        var host = Unbracket(uri.Host);
        if (HostProblem(host) is { } problem) return problem;
        if (IPAddress.TryParse(host, out _)) return null;

        IPAddress[] addresses;
        try
        {
            addresses = await resolve(host, ct);
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception error) when (error is SocketException or ArgumentException or InvalidOperationException)
        {
            return "endpointUnresolvable";
        }
        if (addresses.Length == 0) return "endpointUnresolvable";
        return addresses.Any(address => !IsPublicAddress(address)) ? "blockedEndpoint" : null;
    }

    // The check above validates a name before a request, but the handler resolves it again when it opens the socket, so
    // a DNS answer that changes between the two would escape the check. The production handler therefore uses this
    // connector: it resolves the name itself, applies the same public-address classification to every answer, and opens
    // the socket only to one of those validated addresses. The handler still performs TLS (server name and certificate
    // validation) for the original host name on top of the returned stream, so HTTPS identity is unchanged. A name with
    // any non-public answer is refused before any socket is opened.
    public static async Task<Stream> ConnectValidatedAsync(string host, int port,
        Func<string, CancellationToken, Task<IPAddress[]>> resolve,
        Func<IPAddress, int, CancellationToken, Task<Stream>> open, CancellationToken ct)
    {
        var name = Unbracket(host);
        IPAddress[] addresses;
        if (IPAddress.TryParse(name, out var literal))
        {
            addresses = [literal];
        }
        else
        {
            try
            {
                addresses = await resolve(name, ct);
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception error) when (error is SocketException or ArgumentException or InvalidOperationException)
            {
                throw new IOException("The AI endpoint host name could not be resolved.", error);
            }
        }
        if (addresses.Length == 0) throw new IOException("The AI endpoint host name did not resolve.");
        var validated = addresses.Where(IsPublicAddress).ToArray();
        if (validated.Length != addresses.Length)
            throw new IOException("The AI endpoint resolves to a non-public address.");

        Exception? lastError = null;
        foreach (var address in validated)
        {
            try
            {
                return await open(address, port, ct);
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception error) { lastError = error; }
        }
        throw new IOException("No validated AI endpoint address could be reached.", lastError);
    }

    // Test seam: the same validated path with injectable resolver and socket opener, so an offline check can prove the
    // connector refuses disallowed answers and connects to the validated public address without a real connection.
    public static Func<string, int, CancellationToken, Task<Stream>> CreateValidatedConnector(
        Func<string, CancellationToken, Task<IPAddress[]>> resolve,
        Func<IPAddress, int, CancellationToken, Task<Stream>> open) =>
        (host, port, ct) => ConnectValidatedAsync(host, port, resolve, open, ct);

    // Handler wiring of the validated connector. System proxy use is disabled: a proxy would open its own connection and
    // the validated address would no longer be the real destination.
    public static Func<SocketsHttpConnectionContext, CancellationToken, ValueTask<Stream>> ValidatedConnectCallback(
        Func<string, CancellationToken, Task<IPAddress[]>> resolve,
        Func<IPAddress, int, CancellationToken, Task<Stream>> open) =>
        async (context, ct) => await ConnectValidatedAsync(context.DnsEndPoint.Host, context.DnsEndPoint.Port, resolve,
            open, ct);

    // Opens a TCP connection to exactly this validated address; no name is resolved here.
    public static async Task<Stream> OpenSocketAsync(IPAddress address, int port, CancellationToken ct)
    {
        var socket = new Socket(address.AddressFamily, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
        try
        {
            await socket.ConnectAsync(new IPEndPoint(address, port), ct);
            return new NetworkStream(socket, ownsSocket: true);
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }

    public static bool IsPublicAddress(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) return IsPublicAddress(address.MapToIPv4());
        if (address.AddressFamily == AddressFamily.InterNetwork)
        {
            var bytes = address.GetAddressBytes();
            if (bytes[0] is 0 or 10 or 127 || bytes[0] >= 224) return false;
            if (bytes[0] == 169 && bytes[1] == 254) return false;
            if (bytes[0] == 172 && bytes[1] is >= 16 and <= 31) return false;
            if (bytes[0] == 192 && bytes[1] == 168) return false;
            if (bytes[0] == 192 && bytes[1] == 0 && bytes[2] == 0) return false;
            if (bytes[0] == 198 && bytes[1] is 18 or 19) return false;
            if (bytes[0] == 198 && bytes[1] == 51 && bytes[2] == 100) return false;
            if (bytes[0] == 203 && bytes[1] == 0 && bytes[2] == 113) return false;
            if (bytes[0] == 100 && bytes[1] is >= 64 and <= 127) return false;
            return true;
        }
        if (address.AddressFamily == AddressFamily.InterNetworkV6)
        {
            if (address.Equals(IPAddress.IPv6Any) || IPAddress.IsLoopback(address) || address.IsIPv6LinkLocal ||
                address.IsIPv6Multicast) return false;
            var bytes = address.GetAddressBytes();
            if ((bytes[0] & 0xFE) == 0xFC) return false;                       // fc00::/7 unique local
            if (bytes[0] == 0xFE && (bytes[1] & 0xC0) == 0xC0) return false;   // fec0::/10 site local
            if (bytes[0] == 0x20 && bytes[1] == 0x01 && bytes[2] == 0x0D && bytes[3] == 0xB8) return false;
            return true;
        }
        return false;
    }

    private static string Unbracket(string host) =>
        host.StartsWith('[') && host.EndsWith(']') ? host[1..^1] : host;
}
