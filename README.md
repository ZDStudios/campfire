<div align="center">

<img src="build/icon.png" width="96" alt="Campfire">

# Campfire

**Your crew's Minecraft, one click away.**

A free, open-source Minecraft launcher for a group of friends. Press **Install**, then **Play**:
Campfire sets up Minecraft, Java, the mod loader, the mods and the server, and keeps it all in sync.

[**Website & downloads**](https://zdstudios.github.io/campfire/) · [Make your own](#make-your-own-campfire) · [Server feed format](docs/SERVER-FEED.md) · [For AI agents](AGENTS.md)

<img src="site/assets/shot-home.jpg" alt="Campfire home screen" width="860">

</div>

## Features

- **One-click servers.** Your servers live in a JSON file you host anywhere. Friends see them on Home with live player counts. Install downloads the whole client (mods, configs, shaders) and adds the server; Play joins it directly.
- **Always in sync.** Packs re-sync on Play: new files in, removed files out, the player's own additions kept. Works alongside server-side sync mods (restarts the game after they update mods) and pre-trusts AutoModpack fingerprints.
- **A page per server.** Overview, live players, mods, logs, and an **Advanced** tab: add your own mods (with a warning), reset to the server pack, repair, memory.
- **A full launcher too.** Instances for any version with Vanilla, Fabric, Quilt, Forge or NeoForge. Modrinth and CurseForge browsing with dependency install and one-click mod updates. Imports `.mrpack`, CurseForge and Prism packs.
- **Microsoft sign-in.** Several accounts, tokens encrypted on the device. Java comes from Mojang automatically.
- **Updates itself.** It asks when there's a new version, downloads in the background and installs on restart. Settings has a manual check.
- **Windows and Linux.** Installer, portable exe, AppImage and `.deb`.
- **Six themes** and smooth animations everywhere.

<table><tr>
<td><img src="site/assets/shot-server.jpg" alt="Server page"></td>
<td><img src="site/assets/shot-browse.jpg" alt="Browse Modrinth"></td>
</tr><tr>
<td><img src="site/assets/shot-advanced.jpg" alt="Advanced tab"></td>
<td><img src="site/assets/shot-themes.jpg" alt="Theme picker"></td>
</tr></table>

## Make your own Campfire

1. **Fork** this repo, or better, make your own repo with this one as a submodule (`git submodule add https://github.com/ZDStudios/campfire launcher`) and keep your config next to it, so you can pull upstream updates cleanly.
2. **Brand it** in `src/brand.json`: `name`, `tagline`, `feedUrls` (where your `servers.json` will live) and `updateUrl` (where releases will live). Swap `build/icon.png` (or edit `scripts/make-icon.js` and run `npm run icon`).
3. **List your servers** in `site/servers.json` ([format](docs/SERVER-FEED.md)).
4. **Host `site/`** anywhere that serves static files: GitHub Pages, or the included `site/Dockerfile` (nginx) on Coolify, Railway, Fly or a VPS. Set `site/site.json` to `{"mode":"server"}` so it lists your servers.
5. **Build:**
   ```powershell
   npm install
   npm run dist
   ```
   `dist/` gets `<Name>-Setup-<version>.exe` and `<Name>-<version>-Portable.exe`. For Linux run `scripts/build-linux.sh` (WSL or Linux).
6. **Release updates:** set `release.json` to `{"github":"you/your-repo"}` (GitHub Releases; point `updateUrl` at `https://github.com/you/your-repo/releases/latest/download`) or to your own server (see `release.example.json`). Bump `version`, write `build/release-notes.md`, then `npm run release`.

Changing the server list never needs a rebuild: edit `servers.json`, redeploy `site/`, done.

## Develop

```powershell
npm install
npm run dev          # DevTools, console logging, offline test accounts
```

- `CAMPFIRE_HOME=<folder>` keeps test data separate.
- `scripts/smoke-*.js` exercise installs, packs and APIs from plain Node.
- `scripts/shot.sh` renders the app off-screen and saves a screenshot.
- `node scripts/serve-site.js` previews the website.

See [AGENTS.md](AGENTS.md) for the architecture, how each part fits, and the gotchas.

## Tech

Electron, [@xmcl](https://github.com/Voxelum/minecraft-launcher-core-node) for installing and launching the game,
electron-updater, and plain HTML/CSS/JS for the UI (no framework, no build step).

## License

MIT. Campfire is not affiliated with Mojang Studios or Microsoft. Minecraft is a trademark of Mojang Studios.
