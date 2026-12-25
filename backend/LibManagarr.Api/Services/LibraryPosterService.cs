using System.Security.Cryptography;
using System.Text;
using LibManagarr.Api.Models;
using Microsoft.Extensions.Caching.Memory;

namespace LibManagarr.Api.Services;

/// <summary>Keep verified queue posters separate from the last saved library, including during upgrades.</summary>
public sealed class LibraryPosterService(IMemoryCache live, QueueSnapshotCache queue, IPosterCacheService posters)
{
    internal void Remember(Guid connectionId, int mediaId, IInstanceSnapshot snapshot)
    {
        live.Set((connectionId, snapshot.SourceId, mediaId), snapshot.PosterUrls.GetValueOrDefault(mediaId), TimeSpan.FromMinutes(10));
    }

    internal Task<PosterImage?> GetAsync(ArrApplicationKind kind, ArrInstanceSettings instance, IInstanceSnapshot? snapshot,
        int mediaId, Guid? connectionId, int width, CancellationToken token)
    {
        string? url = snapshot?.PosterUrls.GetValueOrDefault(mediaId);
        string key = $"{kind.ToString().ToLowerInvariant()}_{mediaId}";
        if (connectionId is Guid connection)
        {
            if (!queue.MatchesConnection(kind, instance, connection))
                return Task.FromResult<PosterImage?>(null);

            if (url is null || snapshot?.SourceId != instance.SnapshotSourceId)
                url = live.Get<string>((connection, (Guid?)instance.SnapshotSourceId, mediaId));
            if (!TrustedArtwork(url)) return Task.FromResult<PosterImage?>(null);
            string artwork = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(url!)));
            key += $"_{instance.SnapshotSourceId:N}_{artwork}";
        }
        return posters.GetOrDownloadPosterAsync(key, url, width, token);
    }

    private static bool TrustedArtwork(string? url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps
        && uri.IsDefaultPort && uri.UserInfo.Length == 0
        && uri.IdnHost is "image.tmdb.org" or "artworks.thetvdb.com";
}
