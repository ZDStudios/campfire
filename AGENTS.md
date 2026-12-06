# AGENTS.md: how Campfire works

Read this before changing anything. This repo is the public, reusable launcher. A real deployment (one group's
servers, branding, hosting) lives in its **own repo** that pulls this one in as a git submodule; that repo has its own
AGENTS.md for its servers and hosting.

## What it is

Campfire is an Electron Minecraft launcher for a group of friends. A **server feed** (`servers.json`, hosted
anywhere) lists servers. Each server has a version, loader, address and optional **pack**. In the app,
**Install** creates an instance with the game, Java, loader and pack, and adds the server to `servers.dat`.
**Play** re-reads the feed, syncs the pack if it changed, then launches straight into the server.
Beyond that it's a normal launcher: instances, Modrinth/CurseForge, imports, Microsoft accounts, themes, self-update.

No build step for the UI: the renderer is plain HTML/CSS/JS loaded from `src/renderer/`.

## Repos

| Repo | Holds |
|---|---|
| this repo (`ZDStudios/campfire`) | The launcher, the project website (`site/`, deployed to GitHub Pages) and public releases (GitHub Releases). `site/servers.json` is only an example. **Code changes go here.** |
| a deployment repo (e.g. a group's own) | `launcher/` = this repo as a submodule, plus its `brand.json`, `servers.json`, logos, website config, release target and docs. Its build script overlays those onto the submodule and builds. |

Never commit one group's servers, URLs or release hosts to this repo. Never commit secrets anywhere: no tokens,
passwords, API keys, or AutoModpack `.private` files.

## Map

```
src/brand.json            name, tagline, feedUrls[], updateUrl (GitHub Releases here), bundledFeed (offline fallback)
src/main/                 Electron main process (Node)
  main.js                 window, IPC API table (`api` object), play pipeline, sync-mod auto-restart
  paths.js                data dirs (CAMPFIRE_HOME overrides), forces IPv4-first DNS app-wide
  store.js                settings.json + accounts.dat (DPAPI/safeStorage encrypted)
  auth.js                 Microsoft → Xbox → XSTS → Minecraft (client 00000000402b5328, live.com desktop redirect)
  game.js                 version/loader lists, Mojang Java runtimes, loader install, launch, log4j-XML log parsing
  instances.js            instance CRUD, content lists + Modrinth metadata, mod updates, managed-file lookup
  packs.js                .mrpack / CurseForge / Prism / plain-folder zip readers; applyDesired() sync; server packs
  servers.js              install/resync/reset a feed server; servers.dat; AutoModpack fingerprint trust
  feed.js                 load + merge + cache feeds; server status (SLP ping) cache; favicon fallback
  content.js              Modrinth + CurseForge search/versions/install (deps resolved for Modrinth)
  updater.js              self-update: electron-updater (NSIS/AppImage) or campfire.json downloads (portable/deb)
  net.js                  fetch helpers, verified downloads (sha1/sha256, idle timeout, progress)
  ping.js nbt.js tasks.js status ping, NBT writer for servers.dat, progress tasks → renderer dock
src/renderer/             UI: index.html, styles.css (6 themes via CSS vars), js/*.js (one file per page)
  js/core.js              state S, api(), navigate() (View Transitions), modal/toast/confirm, task dock
  js/home.js server.js library.js instance.js browse.js settings.js setup.js update.js app.js
site/                     the website + an example feed (GitHub Pages via .github/workflows/pages.yml)
  index.html              one page, two modes from site.json: "project" (this repo: downloads from GitHub
                          Releases) or "server" (a deployment: live servers.json, video, downloads from /updates)
  servers.json            example server feed (also bundled into the app as offline fallback)
  nginx.conf Dockerfile   for deployments that self-host site/ (no-cache for feeds and update manifests)
docs/SERVER-FEED.md       feed format reference
scripts/                  release, Linux build (WSL), screenshot + smoke-test harnesses, site preview
electron-builder.config.js  packaging (reads brand.json); release.json = where `npm run release` publishes
scripts/demo/             fictional "Ember Valley SMP" server used for public screenshots
```

## Run, test, look

- `npm install`, then `npm run dev` (`--dev`: DevTools, renderer console → stdout, offline test accounts).
- `CAMPFIRE_HOME=<dir>` isolates all data (and the single-instance lock). Tests use `.test-home/`.
- Smoke tests (plain Node, real network): `scripts/smoke-api.js` (lists, ping, Modrinth),
  `smoke-install.js <mc> <loader> [--launch]`, `smoke-servers.js`, `smoke-pack.js`, `smoke-content.js`.
- Screenshots without touching the user's screen: `scripts/shot.sh out.png "<js to run>" [delayMs]`.
  It sets `CAMPFIRE_CAPTURE`, and the window is shown **off-screen** (a never-shown window freezes CSS animations).
  `CAMPFIRE_CAPTURE_JS` runs in the page; its return value is printed as `capture js => …`.
  Pages are globals, e.g. `navigate('server',{id:'ember-valley'})`.
- Website/README screenshots: `node scripts/make-showcase.js` builds a tidy `.showcase-home` with the demo server,
  then `scripts/shot-showcase.sh` (sets `CAMPFIRE_DEMO_STATUS` so the server shows players online).
- Setup video: `node scripts/record-video.js` (packaged copy in recording mode + `scripts/video/director.js`;
  env vars at the top of the script choose the server, outro text, music and output).
- Website preview: `node scripts/serve-site.js` → http://localhost:5178 (proxies `/updates/` to the live host).
- Linux: `wsl -e bash scripts/wsl-setup.sh` once, then `scripts/build-linux.sh` (AppImage + deb into `dist/`).
  `scripts/wsl-test-game.sh` installs and launches Minecraft on Linux through WSLg.

## Add a server (in a deployment repo)

1. Edit the deployment's `servers.json`. Minimal entry:
   ```json
   { "id": "skyblock", "name": "Skyblock", "tagline": "One island. Good luck.",
     "address": "skyblock.example.com", "minecraft": "1.21.1", "loader": { "type": "fabric", "version": "0.16.10" },
     "pack": { "url": "https://…/Skyblock-Client.zip", "sha256": "<sha256 of the file>" },
     "icon": "https://<feed host>/skyblock.png", "tags": ["Modded"], "memoryMB": 6144 }
   ```
   - `id` is permanent (the instance is `server-<id>`). Vanilla: `"loader": null` and no pack.
   - `pack` can be a `.mrpack`, a CurseForge zip, a Prism export or a plain zip of a game folder.
     Compute `sha256` with `sha256sum` / `Get-FileHash`. Always pin it for HTTP links.
   - Optional: `featured`, `banner`, `website`, `mods` (Modrinth `slug` or `slug@versionId`), `files`,
     `sync: { name, stateFile }`, `automodpack: { fingerprint }`, `hidden: true`.
   A full example: `docs/examples/servers.json` (the fictional Ember Valley SMP).
2. Put the logo (512×512 PNG) next to it.
3. Validate (`node -e "JSON.parse(require('fs').readFileSync('site/servers.json'))"`), commit, push. The host
   redeploys; launchers pick it up next time Home opens. No app release needed.

**Update a pack:** upload the new file, paste its new `sha256` (and `url` if it changed), push. On the next
Play, every client downloads it and syncs: new files added, files the old pack had and the new one doesn't removed,
the player's own additions kept, `options.txt` only written on first install, `servers.dat` never.

## Release a new app version

1. Bump `version` in `package.json`. Write `build/release-notes.md` (Markdown bullets, shown in the update prompt and on the site).
2. `npm run dist` (Windows). Optionally `scripts/build-linux.sh` in WSL.
3. `npm run release` publishes according to `release.json`: here a **GitHub Release** `v<version>` with the
   binaries plus `latest.yml`, `latest-linux.yml` and `campfire.json` (the updater reads them through
   `releases/latest/download/`). Self-hosted deployments use `{host, key, dir}` instead (scp, binaries first,
   manifests last, keeps two versions). Check `<updateUrl>/campfire.json` shows the new version.
4. Running apps check on start and every 4 h.

Test the update flow without touching a real install: build a fake older copy with
`npx electron-builder --win dir -c.extraMetadata.version=1.0.0 -c.directories.output=dist-test`, run it with
`CAMPFIRE_CAPTURE` set (capture mode never installs on quit), and call `ACTIONS['upd-check']()`.

## How the moving parts fit

- **Managed files:** everything a pack installs is listed in `<instance>/.campfire/managed.json`. Sync removes
  managed files that disappeared, never anything else. `servers.userAddedFiles()` = mods/resourcepacks/shaders
  that are neither Campfire-managed nor managed by the server's sync mod.
- **Server sync mods:** a feed entry can declare `sync: { name, stateFile }` for a server-side mod that updates
  client mods on join, rewrites a state file (`stateFile`, relative to the game folder, with a `managed` list of
  mod file names) and closes the game. The declaration is stored on the instance (`instance.sync`). Campfire sees
  that file change near exit and relaunches (max 2 per 5 min), and shows those mods as "Server" mods.
- **AutoModpack** (other servers): `automodpack.fingerprint` in the feed is pre-written to
  `automodpack/.private/automodpack-known-hosts.json`.
- **Status ping** uses SLP. Servers without a feed `icon` get their ping favicon.
- **Updater modes:** `nsis` and `appimage` use electron-updater; `portable` downloads the new exe next to itself
  and launches it; `.deb` downloads and opens it. `dev` when unpackaged or no `updateUrl`.

## Gotchas (learned the hard way)

- `@xmcl/*` is pinned (`core 2.15.1`, `installer 6.1.2`, `undici 7.2.3`): newer npm releases ship
  `workspace:` deps and won't install.
- `@xmcl`'s `fetchJavaRuntimeManifest` passes `throwOnError`, which undici 7 rejects, so `game.js` fetches Mojang's runtime index itself.
- The custom undici `Agent` in `game.js` **must** `.compose(interceptors.retry(), interceptors.redirect())`,
  or @xmcl downloads crash with `'history' in undefined`.
- Mojang's CDN drops connections: every install step goes through `withRetry` with shrinking concurrency.
  Broken-IPv6 networks (and WSL) hang Node connects, hence `dns.setDefaultResultOrder('ipv4first')` + `autoSelectFamily`.
- Linux: Mojang's runtime files need `chmod +x` (done from the manifest's `executable` flags). Ubuntu 24.04 AppImage works without `--no-sandbox`.
- Spawn errors must be handled at spawn time (`launchOpts.spawn`), or a missing/unexecutable Java crashes the launcher.
- Never install a pack's `servers.dat` or `automodpack/.private/*` (per-player secrets). See `SKIP` in `packs.js`.
- Coolify rolling deploys serve old and new containers for a few seconds; re-check before declaring a deploy broken.
- When editing JS with Python, use raw strings: escape sequences in regexes get mangled otherwise.
