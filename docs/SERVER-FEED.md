# The server feed

Campfire's Home page lists the servers in a **feed**: one JSON file you host anywhere
(a GitHub repo, a gist, your VPS, a Coolify static site). Every copy of Campfire downloads it
whenever Home opens and every time someone presses **Play**. To change what your friends see,
edit the file. Nobody needs to reinstall anything.

`site/servers.json` is built into the app too: Campfire uses it when it can't reach any feed, or when no feed URL is set.

## Format

```json
{
  "title": "Campfire Servers",
  "announcement": "Optional banner text shown at the top of Home.",
  "servers": [
    {
      "id": "ember-valley",
      "name": "Ember Valley SMP",
      "featured": true,
      "tagline": "One line shown on the card.",
      "description": "Markdown, shown in the Details window.",
      "address": "play.example.com:25565",
      "minecraft": "1.21.1",
      "loader": { "type": "neoforge", "version": "21.1.268" },
      "mods": ["sodium"],
      "sync": { "name": "Valley Sync", "stateFile": "config/valleysync-state.json" },
      "pack": { "url": "https://example.com/EmberValley-Client.zip", "sha256": "<sha256 of the zip>" },
      "files": [{ "path": "config/example.toml", "url": "https://example.com/example.toml", "sha1": "…" }],
      "memoryMB": 6144,
      "icon": "https://example.com/icon.png",
      "banner": "https://example.com/banner.jpg",
      "website": "https://example.com",
      "faces": { "GuideBot": "https://example.com/guidebot.png" },
      "tags": ["Modded", "Create"],
      "hidden": false
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `id` | Stable id. The instance is stored as `server-<id>`; changing it creates a new instance. |
| `address` | `host:port`. Written into the in-game server list, and Play joins it directly. |
| `minecraft` / `loader` | Game version and mod loader: `fabric`, `quilt`, `forge`, `neoforge`, or `null` for vanilla. Pin `version` to match the server; `"latest"` picks the newest build on first install and then keeps it. |
| `faces` | Face image per player name for the "Online now" list, for characters without a Mojang account. Other players' faces are looked up by account id. |
| `mods` | Modrinth slugs or ids (`"sodium"`, `"automodpack"`, `"slug@versionId"`). The newest release for this game version and loader is installed. |
| `pack` | The full client, downloaded on Install: a Modrinth `.mrpack`, a CurseForge zip, a Prism export, or a plain zip of a game folder (`mods/`, `config/`, `shaderpacks/`, `options.txt` …, optionally inside one top folder). **Pinned** (`sha256`, `sha1` or `version`): it only changes when you edit the feed. **Living** (just `url`): the file behind the link can be replaced at any time; Campfire checks it (ETag / Last-Modified) every time someone presses Play and syncs before launching. Use an `.mrpack` for living packs so updates only download what changed. |
| `files` | Any extra file, put at `path` inside the instance. |
| `sync` | For servers running a mod that syncs client mods on join: `{ "name": "…", "stateFile": "config/…-state.json" }`. The state file (relative to the game folder) must list the mods it manages under `"managed"`. Campfire restarts the game after the mod updates and closes it, and shows those mods as server mods. |
| `automodpack` | `{ "fingerprint": "…" }` for servers running AutoModpack: pre-trusts the server so players don't have to paste it. |
| `memoryMB` | Suggested RAM for this server's instance. |
| `icon` | Optional. Without it, Campfire uses the server's own icon from its status ping. |

## Updating a pack

1. Upload the new zip (e.g. `EmberValley-Client.zip`) to your file host (same link or a new one).
2. In `servers.json`, paste the new SHA-256 into `pack.sha256` (and the new `url` if it changed). Commit.
3. Coolify redeploys in seconds. The next time a friend presses **Play**, Campfire downloads the new zip,
   adds and replaces files, and deletes the mods and configs the old zip had but the new one doesn't.

A pack never installs `servers.dat` (Campfire manages the server list) or AutoModpack's private folder.
`options.txt` is only written the first time, so players keep their own settings.

## Living packs (recommended for modded servers)

Host the pack at a link that never changes and replace the file whenever the server's mods change
(ideally generated from the server's own `mods/` folder by a script). Point the feed at it with no hash:

```json
"pack": { "url": "https://files.example.com/f/my-pack/MyServer.mrpack" }
```

Every Play does a quick HEAD request. If the file changed, Campfire downloads the new `.mrpack` and only the mods that
are new or different, removes the ones that left, and launches with exactly the server's mod set. Players
never join with missing mods, so there are no "channel missing on the client side" errors.
The host must send an `ETag` or `Last-Modified` header (almost all do).

## How updates work

Every file a server entry installs is recorded in the instance (`.campfire/managed.json`).
When someone presses **Play**, Campfire re-reads the feed. If the entry changed
(new `pack.version`, a different mod list, a new loader), it syncs first: it downloads what's new
and deletes managed files the entry no longer lists. Mods a player added by hand stay where they are.
`options.txt` and `servers.dat` are never overwritten.

**Sync mods:** a server-side sync mod can keep clients matched with the server on join. Ship the mod inside the pack and set `sync` / `automodpack` as above; the pack gives friends everything up front, and the mod catches anything that changed since.

## Hosting it

- **GitHub:** commit `servers.json` to a public repo and use the raw URL:
  `https://raw.githubusercontent.com/<you>/<repo>/main/servers.json` (GitHub caches raw files for up to 5 minutes).
- **Your VPS:** serve it as a static file, e.g. `https://campfire.yourdomain/servers.json`.

Then either:
1. put the URL in `src/brand.json` → `"feedUrls": ["https://…/servers.json"]` and rebuild, so every new install finds it automatically, or
2. have each friend paste it in **Settings → Server feed**.

Several feed URLs are fine. Their servers are merged, and the first feed wins if two use the same `id`.
