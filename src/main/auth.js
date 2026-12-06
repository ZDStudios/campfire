// Microsoft account login for Minecraft: Microsoft OAuth -> Xbox Live -> XSTS -> Minecraft services.
//
// Uses the public live.com desktop flow (client id of the official launcher family, redirect to
// oauth20_desktop.srf) in an embedded window, so no Azure app registration or Mojang approval is
// needed. The refresh token is stored encrypted (DPAPI) via store.saveAccounts.
const { fetchJson } = require('./net');
const store = require('./store');

const CLIENT_ID = '00000000402b5328';
const REDIRECT = 'https://login.live.com/oauth20_desktop.srf';
const SCOPE = 'service::user.auth.xboxlive.com::MBI_SSL';
const AUTHORIZE = `https://login.live.com/oauth20_authorize.srf?client_id=${CLIENT_ID}&response_type=code` +
  `&scope=${encodeURIComponent(SCOPE)}&redirect_uri=${encodeURIComponent(REDIRECT)}&prompt=select_account`;

const XERR = {
  2148916227: 'This account is banned from Xbox.',
  2148916233: 'This Microsoft account has no Xbox profile yet. Sign in once at minecraft.net or xbox.com, then try again.',
  2148916235: 'Xbox Live is not available in your country.',
  2148916236: 'This account needs adult verification (South Korea).',
  2148916237: 'This account needs adult verification (South Korea).',
  2148916238: 'This is a child account. An adult must add it to a Microsoft Family before it can play.',
};

function form(obj) {
  return new URLSearchParams(obj).toString();
}

/** Open the Microsoft sign-in window and resolve with the auth code. */
function promptForCode(parent) {
  const { BrowserWindow, session } = require('electron');
  return new Promise((resolve, reject) => {
    const part = 'msa-' + Date.now();
    const win = new BrowserWindow({
      width: 520, height: 680, parent, modal: !!parent, autoHideMenuBar: true,
      title: 'Sign in with Microsoft', backgroundColor: '#ffffff',
      webPreferences: { partition: part, sandbox: true, contextIsolation: true },
    });
    let settled = false;
    const check = (url) => {
      if (!url || !url.startsWith(REDIRECT)) return false;
      const u = new URL(url);
      const code = u.searchParams.get('code');
      const err = u.searchParams.get('error');
      settled = true;
      setImmediate(() => { try { win.destroy(); } catch { } session.fromPartition(part).clearStorageData().catch(() => { }); });
      if (code) resolve(code);
      else reject(new Error(u.searchParams.get('error_description') || err || 'Sign-in was cancelled'));
      return true;
    };
    win.webContents.on('will-redirect', (e, url) => { if (check(url)) e.preventDefault(); });
    win.webContents.on('will-navigate', (e, url) => { if (check(url)) e.preventDefault(); });
    win.webContents.on('did-navigate', (e, url) => check(url));
    win.on('closed', () => { if (!settled) reject(new Error('Sign-in window was closed')); });
    win.loadURL(AUTHORIZE);
  });
}

async function msaToken(params) {
  return fetchJson('https://login.live.com/oauth20_token.srf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ client_id: CLIENT_ID, redirect_uri: REDIRECT, scope: SCOPE, ...params }),
  });
}

async function xboxChain(msAccessToken) {
  const xbl = await fetchJson('https://user.auth.xboxlive.com/user/authenticate', {
    json: {
      Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: msAccessToken },
      RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT',
    },
  });
  const uhs = xbl.DisplayClaims.xui[0].uhs;
  let xsts;
  try {
    xsts = await fetchJson('https://xsts.auth.xboxlive.com/xsts/authorize', {
      json: {
        Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.Token] },
        RelyingParty: 'rp://api.minecraftservices.com/', TokenType: 'JWT',
      },
    });
  } catch (e) {
    const m = /"XErr"\s*:\s*(\d+)/.exec(e.body || '');
    if (m && XERR[m[1]]) throw new Error(XERR[m[1]]);
    throw e;
  }
  const mc = await fetchJson('https://api.minecraftservices.com/authentication/login_with_xbox', {
    json: { identityToken: `XBL3.0 x=${uhs};${xsts.Token}` },
  });
  return mc; // { access_token, expires_in }
}

async function minecraftProfile(mcToken) {
  try {
    return await fetchJson('https://api.minecraftservices.com/minecraft/profile', {
      headers: { Authorization: `Bearer ${mcToken}` },
    });
  } catch (e) {
    if (e.status === 404) throw new Error("This Microsoft account doesn't own Minecraft: Java Edition (or hasn't picked a username yet at minecraft.net).");
    throw e;
  }
}

function toAccount(ms, mc, profile) {
  const skin = (profile.skins || []).find(s => s.state === 'ACTIVE');
  return {
    id: profile.id,
    name: profile.name,
    type: 'msa',
    refreshToken: ms.refresh_token,
    mcToken: mc.access_token,
    mcExpires: Date.now() + (mc.expires_in - 120) * 1000,
    skin: skin ? skin.url : null,
    addedAt: Date.now(),
  };
}

function upsert(acc) {
  const list = store.getAccounts().filter(a => a.id !== acc.id);
  list.push(acc);
  store.saveAccounts(list);
  store.setSettings({ selectedAccount: acc.id });
  return acc;
}

async function login(parentWindow) {
  const code = await promptForCode(parentWindow);
  const ms = await msaToken({ code, grant_type: 'authorization_code' });
  const mc = await xboxChain(ms.access_token);
  const profile = await minecraftProfile(mc.access_token);
  return publicAccount(upsert(toAccount(ms, mc, profile)));
}

/** Return a valid account with a fresh Minecraft token, refreshing if needed. */
async function ensureFresh(id) {
  const acc = store.getAccounts().find(a => a.id === id);
  if (!acc) throw new Error('Account not found. Sign in again in Settings → Accounts.');
  if (acc.type === 'offline') return acc;
  if (acc.mcToken && acc.mcExpires > Date.now()) return acc;
  let ms;
  try {
    ms = await msaToken({ refresh_token: acc.refreshToken, grant_type: 'refresh_token' });
  } catch (e) {
    throw new Error(`Your Microsoft sign-in for ${acc.name} expired. Remove the account and sign in again. (${e.message})`);
  }
  const mc = await xboxChain(ms.access_token);
  const profile = await minecraftProfile(mc.access_token);
  return upsert({ ...toAccount(ms, mc, profile), addedAt: acc.addedAt });
}

function publicAccount(a) {
  return { id: a.id, name: a.name, type: a.type, skin: a.skin || null };
}

function listAccounts() {
  return store.getAccounts().map(publicAccount);
}

function removeAccount(id) {
  store.saveAccounts(store.getAccounts().filter(a => a.id !== id));
  const s = store.getSettings();
  if (s.selectedAccount === id) {
    const next = store.getAccounts()[0];
    store.setSettings({ selectedAccount: next ? next.id : null });
  }
}

/** Offline accounts exist only for local testing (CAMPFIRE_DEV=1). */
function addOffline(name) {
  const crypto = require('crypto');
  const md5 = crypto.createHash('md5').update('OfflinePlayer:' + name).digest();
  md5[6] = (md5[6] & 0x0f) | 0x30; md5[8] = (md5[8] & 0x3f) | 0x80;
  const id = md5.toString('hex');
  return publicAccount(upsert({ id, name, type: 'offline', addedAt: Date.now() }));
}

module.exports = { login, ensureFresh, listAccounts, removeAccount, addOffline };
