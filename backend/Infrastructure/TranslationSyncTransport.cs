using System.ComponentModel;
using System.Diagnostics;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace Yfn.Workbench.Api.Infrastructure;

// One translation credential as the synchronization channel sees it. This is NOT an API DTO: it is only ever written to
// the stdin of the fixed local Node transport, which forwards it to the Qinglong helper, so the secret never appears in
// an argument vector, a URL, a log line or an HTTP response.
public sealed record TranslationSyncKey(string Id, string Channel, string BaseUrl, string Model, string Secret,
    bool Enabled, int Priority);

public sealed record TranslationSyncSnapshot(string Revision, TranslationSyncKey[] Keys);

// The only reply the helper may produce: the revision it stored and the number of keys it stored.
public sealed record TranslationSyncAck(string Revision, int Count);

public interface ITranslationSyncTransport
{
    Task<TranslationSyncAck> SyncAsync(TranslationSyncSnapshot snapshot, CancellationToken ct);
}

// A synchronization attempt failed. Only the fixed code and a safe Chinese reason leave this class; no stdout/stderr of
// the transport, no URL and no key material is ever included.
public sealed class TranslationSyncException(string code, string reason) : Exception(reason)
{
    public string Code { get; } = code;
    public string Reason { get; } = reason;
}

// Fixed local transport: the API process starts `node deploy/translation-sync.cjs`, hands it the exact translation-only
// snapshot on stdin and reads ONLY the bounded JSON acknowledgement from stdout. Node owns the SSH invocation (strict
// known_hosts + ed25519, askpass, no redirects, no insecure fallback) and passes the same JSON to the fixed deployed
// helper through `docker exec -i`, so key material travels over stdin only. Neither side retries: an unknown outcome is
// reported as a failure and the durable revision stays pending, which pauses the remote worker.
public sealed class NodeTranslationSyncTransport(TranslationAutomationOptions options,
    ILogger<NodeTranslationSyncTransport>? logger = null) : ITranslationSyncTransport
{
    private const int MaxStdoutBytes = 64 * 1024;

    // The helper reports every failure as exactly one fixed `{"error":"SYNC_..."}` line on stderr. ONLY these codes are
    // ever mapped, and the stderr text itself is never logged, returned or copied into a reason: an unexpected or
    // malformed line stays the blanket transport failure. The codes are safe identifiers, never values.
    private static readonly Dictionary<string, (string Code, string Reason)> NodeFailures = new(StringComparer.Ordinal)
    {
        ["SYNC_INPUT_INVALID"] = ("syncInputInvalid", "同步进程拒绝了本次快照内容。"),
        ["SYNC_INPUT_TOO_LARGE"] = ("syncInputInvalid", "同步进程拒绝了本次快照内容。"),
        ["SYNC_INPUT_UNREADABLE"] = ("syncInputUnreadable", "同步进程无法读取本次快照。"),
        ["SYNC_CONFIG_INVALID"] = ("syncConfigInvalid", "同步进程的连接配置不可用。"),
        ["SYNC_CONFIG_UNREADABLE"] = ("syncConfigUnreadable", "同步进程无法读取连接配置。"),
        ["SYNC_SSH_UNAVAILABLE"] = ("syncSshUnavailable", "无法启动 SSH 同步通道。"),
        ["SYNC_REMOTE_FAILED"] = ("syncRemoteFailed", "远端未成功写入同步快照。"),
        ["SYNC_ACK_INVALID"] = ("syncAckInvalid", "同步进程返回的确认不可用。"),
        ["SYNC_ACK_MISMATCH"] = ("syncAckMismatch", "同步确认与本次推送不一致。"),
        ["SYNC_STDOUT_TOO_LARGE"] = ("syncTransportFailed", "同步进程输出超出允许范围。"),
        ["SYNC_TIMEOUT"] = ("syncTimeout", "同步进程超过允许时间，已终止；未自动重试。"),
    };

    private static readonly JsonSerializerOptions PayloadJson = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public async Task<TranslationSyncAck> SyncAsync(TranslationSyncSnapshot snapshot, CancellationToken ct)
    {
        if (snapshot.Keys.Length > 0 && snapshot.Keys.Any(key =>
                key.Secret.Length < ModelCredentialRules.MinSecretLength ||
                key.Secret.Length > ModelCredentialRules.MaxSecretLength))
            throw new TranslationSyncException("syncInvalidSnapshot", "同步快照包含不可用的密钥长度。");

        var payload = JsonSerializer.Serialize(new
        {
            revision = snapshot.Revision,
            targetLanguage = SearchTermTranslationCache.TargetLanguage,
            configPath = options.SyncConfigPath,
            keys = snapshot.Keys,
        }, PayloadJson);

        var startInfo = new ProcessStartInfo(options.NodePath)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            // Explicit BOM-free UTF-8 for ALL three pipes. Without this the stdin StreamWriter falls back to the
            // console input code page (e.g. GB2312 on this host), so a Chinese configPath/key value reached Node as
            // invalid UTF-8 and every sync failed with SYNC_INPUT_INVALID.
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = new UTF8Encoding(false),
            StandardErrorEncoding = new UTF8Encoding(false),
        };
        startInfo.ArgumentList.Add(options.SyncScriptPath);

        Process process;
        try
        {
            process = Process.Start(startInfo)
                      ?? throw new TranslationSyncException("syncTransportUnavailable", "无法启动本地同步进程。");
        }
        catch (Exception error) when (error is Win32Exception or InvalidOperationException or IOException)
        {
            throw new TranslationSyncException("syncTransportUnavailable", "无法启动本地同步进程。");
        }

        using (process)
        using (var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct))
        {
            timeout.CancelAfter(TimeSpan.FromSeconds(options.SyncTimeoutSeconds));
            // Both streams are drained concurrently and WITHOUT the timeout token: after a kill they must be drained to
            // EOF instead of abandoned, otherwise an old helper could keep the pipe and the snapshot open.
            var stdoutTask = ReadBoundedAsync(process.StandardOutput);
            var stderrTask = ReadBoundedAsync(process.StandardError);
            try
            {
                await process.StandardInput.WriteAsync(payload.AsMemory(), timeout.Token);
                await process.StandardInput.FlushAsync(timeout.Token);
                process.StandardInput.Close();
                await process.WaitForExitAsync(timeout.Token);
                var stdout = await stdoutTask.WaitAsync(TimeSpan.FromSeconds(5));
                var stderr = await stderrTask.WaitAsync(TimeSpan.FromSeconds(5)); // mapped to a fixed code only
                if (process.ExitCode != 0)
                    throw TransportFailure(stderr);
                return ParseAck(stdout, snapshot);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                // Own timeout: our error, reported only after the whole process tree is dead and drained, so a late
                // helper can never overwrite a newer snapshot.
                await TerminateAsync(process, stdoutTask, stderrTask);
                throw new TranslationSyncException("syncTimeout", "同步进程超过允许时间，已终止；未自动重试。");
            }
            catch (OperationCanceledException)
            {
                // Caller cancellation: kill and drain FIRST, then propagate the cancellation truthfully. Disposing the
                // process alone would leave the old SSH/helper chain running against the fixed snapshot path.
                await TerminateAsync(process, stdoutTask, stderrTask);
                throw;
            }
            catch (TimeoutException)
            {
                await TerminateAsync(process, stdoutTask, stderrTask);
                throw new TranslationSyncException("syncTimeout", "同步进程超过允许时间，已终止；未自动重试。");
            }
            catch (IOException)
            {
                await TerminateAsync(process, stdoutTask, stderrTask);
                throw new TranslationSyncException("syncTransportFailed", "同步进程通信失败；未自动重试。");
            }
        }
    }

    // Strict acknowledgement parsing: exactly one object with exactly `revision` and `count`, matching this attempt. A
    // different revision means a newer local edit superseded this push, so it must not be reported as synced.
    private static TranslationSyncAck ParseAck(string stdout, TranslationSyncSnapshot snapshot)
    {
        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(stdout);
        }
        catch (JsonException)
        {
            throw new TranslationSyncException("syncAckInvalid", "同步进程返回的确认不是有效 JSON。");
        }

        using (document)
        {
            if (document.RootElement.ValueKind != JsonValueKind.Object)
                throw new TranslationSyncException("syncAckInvalid", "同步进程返回的确认不是对象。");
            var properties = document.RootElement.EnumerateObject().ToArray();
            if (properties.Length != 2 || properties.Any(property => property.Name is not ("revision" or "count")))
                throw new TranslationSyncException("syncAckInvalid", "同步进程返回了预期之外的确认字段。");
            if (!document.RootElement.TryGetProperty("revision", out var revision) ||
                revision.ValueKind != JsonValueKind.String ||
                !document.RootElement.TryGetProperty("count", out var count) ||
                count.ValueKind != JsonValueKind.Number || !count.TryGetInt32(out var countValue) || countValue < 0)
                throw new TranslationSyncException("syncAckInvalid", "同步进程返回的确认字段类型不正确。");
            var acknowledged = revision.GetString() ?? "";
            if (!string.Equals(acknowledged, snapshot.Revision, StringComparison.Ordinal))
                throw new TranslationSyncException("syncRevisionMismatch", "同步确认的版本与本次推送不一致。");
            if (countValue != snapshot.Keys.Length)
                throw new TranslationSyncException("syncCountMismatch", "同步确认的条目数与本次推送不一致。");
            return new TranslationSyncAck(acknowledged, countValue);
        }
    }

    // Maps a failing child to a specific safe code. The helper's stderr can carry diagnostics that must never leave the
    // process, so only a line that is exactly {"error":"<allowlisted SYNC_* code>"} is honoured; anything else keeps the
    // blanket failure. The reported reason is one of our own fixed strings, never the received text.
    private static TranslationSyncException TransportFailure(string stderr)
    {
        foreach (var line in stderr.Split('\n', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
        {
            if (line.Length > 128 || !line.StartsWith("{\"error\":", StringComparison.Ordinal)) continue;
            JsonDocument document;
            try
            {
                document = JsonDocument.Parse(line);
            }
            catch (JsonException)
            {
                continue;
            }
            using (document)
            {
                if (document.RootElement.ValueKind != JsonValueKind.Object) continue;
                var properties = document.RootElement.EnumerateObject().ToArray();
                if (properties.Length != 1 || properties[0].Name != "error" ||
                    properties[0].Value.ValueKind != JsonValueKind.String) continue;
                if (NodeFailures.TryGetValue(properties[0].Value.GetString() ?? "", out var mapped))
                    return new TranslationSyncException(mapped.Code, mapped.Reason);
            }
        }
        return new TranslationSyncException("syncTransportFailed", "同步进程未成功完成。");
    }

    private static async Task<string> ReadBoundedAsync(StreamReader reader)
    {
        var buffer = new char[4096];
        var collected = new StringBuilder();
        while (collected.Length < MaxStdoutBytes)
        {
            var read = await reader.ReadAsync(buffer.AsMemory(0, Math.Min(buffer.Length, MaxStdoutBytes - collected.Length)));
            if (read == 0) break;
            collected.Append(buffer, 0, read);
        }
        return collected.ToString();
    }

    // Kills the whole child tree and drains both pipes: whatever the cancellation cause, this attempt is over before the
    // caller sees an error, so no old helper can still write the fixed snapshot after a newer revision was installed.
    private async Task TerminateAsync(Process process, Task<string> stdout, Task<string> stderr)
    {
        Kill(process);
        await WaitBoundedAsync(process.WaitForExitAsync()).ConfigureAwait(false);
        await WaitBoundedAsync(Task.WhenAll(stdout, stderr)).ConfigureAwait(false);
    }

    private static async Task WaitBoundedAsync(Task task)
    {
        using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        try
        {
            await task.WaitAsync(limit.Token).ConfigureAwait(false);
        }
        catch
        {
            // A killed process always ends; if the platform is slow the caller is not blocked, and a later fault of the
            // abandoned drain is observed here instead of surfacing as an unobserved task exception.
            _ = task.ContinueWith(static pending => _ = pending.Exception, TaskContinuationOptions.OnlyOnFaulted);
        }
    }

    private void Kill(Process process)
    {
        try
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
        }
        catch (Exception error) when (error is InvalidOperationException or Win32Exception or NotSupportedException)
        {
            logger?.LogWarning("Killing the translation sync process failed: {Type}.", error.GetType().Name);
        }
    }
}
