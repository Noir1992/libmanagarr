# Connect your services

Open **Settings → Connections** after creating the admin account. Add each service
individually. You can start with one Sonarr or Radarr instance and add the others later.

| Service | What it provides | Example base URL |
| --- | --- | --- |
| Sonarr | Series, episodes and downloads | `http://sonarr:8989` |
| Radarr | Movies and downloads | `http://radarr:7878` |
| Seerr | Media requests and approvals | `http://seerr:5055` |
| Jellyfin | Watch history for selected users and libraries | `http://jellyfin:8096` |

These examples assume a shared Docker network and matching service names. Use addresses
reachable **from LibManagarr**. In a container, `localhost` points to that container.
Include any configured URL prefix. Use the service's API key in the key field.

> [!WARNING]
> HTTP sends API keys and webhook tokens in cleartext. Use the HTTP examples only
> on a trusted, isolated network. Use HTTPS for both service URLs and webhook
> addresses whenever traffic crosses an untrusted network.

## Sonarr and Radarr

1. Add an instance, enter a distinct name, its base URL and API key, then select **Test**.
2. Select **Create**. Use **Sync** and check **Library** for a title from this instance.
3. Repeat for each instance. Review **Settings → Tasks** to set the refresh interval.
   See [managed symlinks](symlinks.md) if you want to link movies to series specials.

For faster updates, enable **Webhooks**. LibManagarr creates a connection under
**Settings → Connect** in the Arr instance for events such as grabs, imports and upgrades.
Keep periodic sync enabled to reconcile changes missed during outages.

## Seerr

Enter the Seerr URL and API key, test the connection and save it. Open **Requests**
to check that the list matches Seerr. Without a confirmed webhook, LibManagarr
refreshes the pending count every 60 seconds.

> [!WARNING]
> Seerr has a single webhook configuration. Enabling webhooks and saving in LibManagarr
> replaces the destination under **Settings → Notifications → Webhook** in Seerr.
> Leave webhooks off if another integration needs that destination.

## Jellyfin

First [sync Sonarr or Radarr](#sonarr-and-radarr). Watch Trend includes only
available movies and episodes that match items visible to the selected Jellyfin
users in the selected libraries. If nothing matches, **Watch Data Sync** fails
and keeps the previous watch data.

1. Enter the Jellyfin server URL and API key. Test the connection to load the available
   libraries and users.
2. Select at least one library and one user, then save. Choose only the users whose
   viewing history you want to include.
3. Run **Watch Data Sync** and open **Watch Trend**. Keep the task enabled even with
   webhooks so periodic sync can catch missed updates.

For live playback updates, install and enable the **Webhook** plugin in Jellyfin,
then restart Jellyfin. Enable webhooks on the Jellyfin connection and save the callback
address. LibManagarr adds its own destination and preserves other destinations.
Check delivery with a playback start or stop for a selected user. Saving configures
the plugin without sending a test event. Disable the webhook and save before changing
the server URL.

## Webhook addresses

The webhook travels in the opposite direction from **Test**. Enter the address of
**LibManagarr as seen by the sending service**, for example `https://hooks.example.org`
or `http://libmanagarr:8080` on an isolated, trusted Docker network.
Replace the browser default if the sender cannot reach it. LibManagarr appends the
event path. For a proxy prefix, see [callback routes and headers](reverse-proxy.md#webhooks).

Saving a Sonarr, Radarr or Seerr connection with webhooks enabled also tests delivery.
If the connection saves but delivery fails, check DNS and proxy routing from the
sending container, then use **Retry webhook**.
