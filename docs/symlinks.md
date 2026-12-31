# Managed symlinks

A movie in Radarr can also be a special in Sonarr. LibManagarr creates a relative
symbolic link in the series folder. The video stays in the movie folder, so both
entries use the same file. You need [Sonarr and Radarr connections](integrations.md#sonarr-and-radarr)
and a filesystem that supports symbolic links.

## Mount the complete media directory

Suppose the host stores movies in `/srv/media/movies` and series in `/srv/media/series`.
Add the following entry to the existing `volumes` list for LibManagarr, Sonarr and
Radarr, keeping each service's configuration mounts.

```yaml
- /srv/media:/media
```

A playback container can mount the same directory read-only with
`/srv/media:/media:ro`. Configure the Radarr root as `/media/movies` and the Sonarr
root as `/media/series`. Adapt these examples to your existing library paths.

For example, a link in `/media/series/Example/Specials/` could point to
`../../../movies/Example Movie/Example Movie.mkv`. Every reader must be able to
follow that path. Mounting only the series folder in a player leaves the target
unreachable even when the link works in LibManagarr.

## Check permissions

Check permissions as the user running each service inside its container. A shared
group or NAS ACL can grant access when the services use different UIDs.

| Service | Location | Required access |
| --- | --- | --- |
| LibManagarr | Media root | Traverse the tree and create and remove the temporary symlink test directory |
| LibManagarr | Movie folders | Traverse directories and read the movie files |
| LibManagarr | Series and specials folders | Traverse directories, create and remove subfolders and links |
| LibManagarr | `/config` and `/app/data` | Read, create, update and delete application files |
| Sonarr | Series and specials folders | Traverse directories and create, move and rename links |

LibManagarr's permission check covers only its own access. If link creation
succeeds but renaming fails, check Sonarr's write access to both the source
and destination directories.

## Create and verify a link

1. Sync both instances and check that the movie and the series special exist in their
   respective libraries. Choose a special without an existing episode file.
2. Open **Settings → Symlinks**, set **Media directory** to the shared root
   (`/media` here) and turn on **Enable symlinks**. LibManagarr discovers the movie
   and series folders from the configured instances.
3. Open **Symlinks** and review a suggestion. Select **Create link**, check the
   movie, episode and paths in the preview, then select **Create it now**.
4. Under **Managed links**, wait for **Setting up** to become **Active**.
   Check the episode in Sonarr and play it from the media player.

When Radarr replaces the movie, sync again and check that the managed link follows
the replacement. To remove the link, use **Delete** under **Managed links**.
The source movie stays in place. Disabling symlinks pauses processing and
suggestions but leaves existing links on disk.

## Troubleshooting

- **Permission denied during setup.** Check the mount's write mode, UID, GID and
  NAS permissions. The capability check creates temporary files under the shared
  root. Restart LibManagarr after correcting permissions if the previous result
  is still cached.
- **No suggestion.** Check the latest sync, special numbering and existing files
  in Sonarr. Check whether the pair was previously declined.
- **Link lost.** Verify that the movie is still accessible and the mount is present.
  Use **Repair** on the managed link when available.
- **Playback fails only in the player.** Check that the player can read the target
  through the relative path from its own container and can traverse every parent folder.
