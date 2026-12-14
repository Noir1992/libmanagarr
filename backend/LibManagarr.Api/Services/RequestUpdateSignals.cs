using System.Threading.Channels;

namespace LibManagarr.Api.Services;

/// <summary>Coalesces updates without losing signals arriving during an upstream read.</summary>
public sealed class RequestUpdateSignals
{
    private readonly Channel<bool> changes = Channel.CreateBounded<bool>(new BoundedChannelOptions(1)
    { FullMode = BoundedChannelFullMode.DropOldest });
    private long settingsRevision;
    private long changeRevision;
    private int checkConfiguration;
    public long SettingsRevision => Interlocked.Read(ref settingsRevision);
    public long ChangeRevision => Interlocked.Read(ref changeRevision);
    public ChannelReader<bool> Reader => changes.Reader;
    public bool NeedsConfigurationCheck => Volatile.Read(ref checkConfiguration) != 0;
    public void Request()
    {
        Interlocked.Increment(ref changeRevision);
        changes.Writer.TryWrite(true);
    }
    public void SettingsChanged()
    {
        Interlocked.Increment(ref settingsRevision);
        Interlocked.Exchange(ref checkConfiguration, 1);
        Request();
    }
    public bool TakeConfigurationCheck() => Interlocked.Exchange(ref checkConfiguration, 0) != 0;
}
