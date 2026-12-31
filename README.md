# thelounge-plugin-jellyfin

A [The Lounge](https://thelounge.chat) plugin that shares what you're playing on
[Jellyfin](https://jellyfin.org) and looks up movies and TV shows from your server.

## Install

Run this as the user that runs The Lounge, then restart The Lounge:

```sh
thelounge install file:/path/to/thelounge-plugin-jellyfin
```

The machine running The Lounge must be able to reach your Jellyfin server.

## Configure

Create an API key in Jellyfin under **Dashboard → API Keys**, then in The Lounge:

```
/jellyfin-config http://your-server:8096 <api-key> <username>
```

| Command | Description |
| --- | --- |
| `/jellyfin-config <url> <api-key> <username>` | Set up the connection. It is tested before being saved. |
| `/jellyfin-config user <username>` | Change the Jellyfin user. |
| `/jellyfin-config` | Show the current settings (API key masked). |

## Commands

`/np` posts to the current channel. Everything else is only visible to you.

| Command | Description |
| --- | --- |
| `/np` | Tell the channel what you're playing, e.g. `* nick is watching Show - S01E02 - Title [12:03 / 45:00]` |
| `/jellyfin np` | Preview the same line privately. |
| `/jellyfin sessions` | Everything playing on the server, for all users. |
| `/jellyfin latest [movies\|tv]` | Recently added. |
| `/jellyfin nextup` | Next episodes to watch. |
| `/jellyfin upcoming` | Upcoming episodes. |
| `/jellyfin search <text>` | Search movies, shows and episodes. |
| `/jellyfin info <title>` | Rating, genres, seasons and overview. |
| `/jellyfin stats` | Library totals. |
| `/jellyfin help` | List the commands. |

## Security

- The configuration is **shared by every user of your The Lounge instance**. Any of
  them can change it, run `/np` as the configured Jellyfin user, and see all active
  sessions. Only install this on an instance whose users you trust.
- A Jellyfin API key has administrator access. It is stored in plain text, readable
  only by The Lounge's system user, in `jellyfin.json` inside the plugin's storage
  directory.
- With an `http://` URL the key is sent unencrypted. Use `https://` outside a trusted
  network.

## Development

No dependencies are needed (Node.js 18 or newer).

```sh
npm test
```
