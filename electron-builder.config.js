// electron-builder config. Name and update URL come from src/brand.json, so a fork only edits that file.
const brand = require('./src/brand.json');

module.exports = {
  appId: brand.appId || 'network.campfire.launcher',
  productName: brand.name,
  copyright: brand.name,
  directories: { output: 'dist', buildResources: 'build' },
  files: ['src/**/*', 'site/servers.json', 'package.json'],
  asar: true,
  // Generates latest.yml / latest-linux.yml for the self-updater. No update URL → no auto-updates.
  publish: brand.updateUrl ? [{ provider: 'generic', url: brand.updateUrl }] : null,
  releaseInfo: { releaseNotesFile: 'build/release-notes.md' },
  win: { target: ['nsis', 'portable'], icon: 'build/icon.png' },
  nsis: {
    oneClick: true, perMachine: false, createDesktopShortcut: 'always', createStartMenuShortcut: true,
    shortcutName: brand.name, runAfterFinish: true, deleteAppDataOnUninstall: false,
    artifactName: `${brand.name}-Setup-\${version}.\${ext}`,
  },
  portable: { artifactName: `${brand.name}-\${version}-Portable.exe` },
  linux: {
    target: ['AppImage', 'deb'], icon: 'build/icon.png', category: 'Game', synopsis: 'Minecraft launcher for friends',
    maintainer: `${brand.name} <noreply@campfire.invalid>`, executableName: brand.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  },
  appImage: { artifactName: `${brand.name}-\${version}.\${ext}` },
  deb: { artifactName: `${brand.name}-\${version}.\${ext}` },
};
