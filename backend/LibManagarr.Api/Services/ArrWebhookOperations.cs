using System.Collections.Concurrent;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

/// <summary>Serializes remote mutations; callback confirmation never takes this gate.</summary>
public sealed class ArrWebhookOperations
{
    public SemaphoreSlim Gate { get; } = new(1, 1);
    private readonly ConcurrentDictionary<(ArrApplicationKind Kind, string Id, string Challenge), TaskCompletionSource> pending = new();
    public const string VerificationHeader = "X-LibManagarr-Verification";

    public async Task VerifyAsync(ArrApplicationKind kind, string id, string challenge, Func<Task> send,
        TimeProvider clock, CancellationToken token)
    {
        var key = (kind, id, challenge);
        TaskCompletionSource receipt = new(TaskCreationOptions.RunContinuationsAsynchronously);
        if (!pending.TryAdd(key, receipt)) throw new InvalidOperationException("Verification already pending.");
        try
        {
            await send();
            await receipt.Task.WaitAsync(TimeSpan.FromSeconds(5), clock, token);
        }
        catch (TimeoutException)
        {
            throw new ApiProblemException(502, "Webhook not verified", "No authenticated test callback was received. Check the callback address and token header.", WebhookIssueReason.CallbackNotReceived);
        }
        finally { pending.TryRemove(key, out _); }
    }

    public void Confirm(ArrApplicationKind kind, string id, string? challenge)
    {
        if (challenge is not null && pending.TryGetValue((kind, id, challenge), out TaskCompletionSource? receipt))
            receipt.TrySetResult();
    }
}
