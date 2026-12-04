// Upload tickets to the user's own Google Sheet with the Sheets API.
// Sign-in uses Google Identity Services (token popup) with the `drive.file` scope:
// the app can only touch the spreadsheet it created, so Google review is not needed.
// Rows are matched by ticket id (last column), so re-uploading updates instead of duplicating.

import { useSyncExternalStore } from 'react';
import { sheetName, formatSavedAt } from './exportXlsx.js';
import { t } from './i18n.js';
import { parseBCBP } from './bcbp.js';
import { ticketsFromParsed } from './tickets.js';
import { groupByFlight } from './groups.js';
import { getMarks, markSynced } from './syncMarks.js';

// OAuth Client IDs are public (Google sends them to every browser); VITE_GOOGLE_CLIENT_ID can override this one.
export const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '45070709097-cdoubncdc977lvbnkanjujmbvt67go70.apps.googleusercontent.com';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPE = `openid email ${DRIVE_SCOPE}`;
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const SHEET_KEY = 'gsheetId';
const COLS = 10; // A..J
const LAST_COL = 'J';
const ID_COL = COLS - 1;

export const isConfigured = () => Boolean(CLIENT_ID);

// ---------- pure helpers (tested) ----------

export function headerRow() {
  return [t('gTime'), t('gFlight'), t('gDate'), t('gFrom'), t('gTo'), t('gName'), t('gSeat'), t('xRaw'), t('xNote'), 'ID'];
}

export function ticketRow(tk) {
  return [
    tk.savedAt ? formatSavedAt(tk.savedAt) : '',
    tk.flight || '',
    tk.flightDate || '',
    tk.from || '',
    tk.to || '',
    tk.name || '',
    tk.seat || '',
    tk.raw || '',
    tk.note || '',
    tk.id,
  ];
}

/** 'VN0213 22-11' → "'VN0213 22-11'" (A1 notation quoting). */
export const quoteTab = (title) => `'${title.replace(/'/g, "''")}'`;

/** Tab name per flight group (stable, so the same flight always lands in the same tab). */
export const tabFor = (group) => sheetName(group);

/**
 * Work out which cells to write.
 * @param groups      [{ flight, flightDate, tickets }]
 * @param existing    Map(tabTitle → rows already in that tab, as returned by values.batchGet)
 * @returns {{ data: {range, values}[], added: number, updated: number }}
 */
export function planUpload(groups, existing = new Map()) {
  const tabs = new Map(); // title → { next, ids }
  const data = [];
  let added = 0;
  let updated = 0;

  for (const g of groups) {
    const title = tabFor(g);
    let tab = tabs.get(title);
    if (!tab) {
      const rows = existing.get(title) || [];
      const ids = new Map();
      rows.forEach((r, i) => {
        if (i > 0 && r?.[ID_COL]) ids.set(r[ID_COL], i + 1);
      });
      if (!rows.length) data.push({ range: `${quoteTab(title)}!A1:${LAST_COL}1`, values: [headerRow()] });
      tab = { next: Math.max(rows.length, 1) + 1, ids };
      tabs.set(title, tab);
    }
    const sorted = [...g.tickets].sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
    for (const tk of sorted) {
      let row = tab.ids.get(tk.id);
      if (row) updated++;
      else {
        row = tab.next++;
        tab.ids.set(tk.id, row);
        added++;
      }
      data.push({ range: `${quoteTab(title)}!A${row}:${LAST_COL}${row}`, values: [ticketRow(tk)] });
    }
  }
  return { data, added, updated };
}

/** "21/11/2026 08:05:09" (as written by formatSavedAt) → ms, or 0. */
function parseSavedAt(text) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(text || '');
  return m ? new Date(m[3], m[2] - 1, m[1], m[4], m[5], m[6]).getTime() : 0;
}

/**
 * Sheet row → ticket, or null when it has no id or no readable barcode.
 * The barcode gives booking ref, cabin etc.; the sheet's own columns win over it.
 */
export function ticketFromRow(row) {
  const [saved, flight, flightDate, from, to, name, seat, raw, note] = row.map((v) => String(v ?? ''));
  const id = String(row[ID_COL] ?? '');
  if (!id || !raw) return null;
  const savedAt = parseSavedAt(saved);
  let legs;
  try {
    legs = ticketsFromParsed(parseBCBP(raw, savedAt ? new Date(savedAt) : new Date()), note || '');
  } catch {
    return null;
  }
  const leg = legs.find((l) => l.flight === flight && l.from === from) || legs[0];
  if (!leg) return null;
  return {
    ...leg,
    id,
    flight: flight || leg.flight,
    flightDate: flightDate || leg.flightDate,
    from: from || leg.from,
    to: to || leg.to,
    name: name || leg.name,
    seat: seat || '',
    note: note || '',
    savedAt,
    createdAt: savedAt,
    updatedAt: savedAt,
  };
}

/**
 * Compare this device with the sheet.
 * @param local  tickets on this device
 * @param tabs   Map(tabTitle → rows); tabs without our header row are ignored
 * @param marks  { deleted, edited, synced } Sets from syncMarks.js
 * @returns toDownload / toUpload tickets, toUpdate [{ id, range, values }] for rows edited here,
 *          toRemove [{ id, title, row }] for tickets deleted here, skipped row count, inSheet ids
 */
export function planSync(local, tabs, marks = {}) {
  const { deleted = new Set(), edited = new Set(), synced = new Set() } = marks;
  const mine = new Map(local.map((tk) => [tk.id, tk]));
  const inSheet = new Set();
  const toDownload = [];
  const toUpdate = [];
  const toRemove = [];
  let skipped = 0;
  for (const [title, rows] of tabs) {
    if (rows[0]?.[ID_COL] !== 'ID') continue;
    rows.forEach((row, i) => {
      if (i === 0 || !row?.some((v) => v !== '')) return;
      const id = row[ID_COL];
      // an id that is back on this device (Undo) is no longer deleted
      if (id && deleted.has(id) && !mine.has(id)) return void toRemove.push({ id, title, row: i + 1 });
      if (id) {
        if (inSheet.has(id)) return;
        inSheet.add(id);
        if (mine.has(id)) {
          if (edited.has(id)) toUpdate.push({ id, range: `${quoteTab(title)}!A${i + 1}:${LAST_COL}${i + 1}`, values: [ticketRow(mine.get(id))] });
          return;
        }
      }
      const tk = ticketFromRow(row);
      if (tk) toDownload.push(tk);
      else skipped++;
    });
  }
  // A ticket that was in the sheet and no longer is was removed on purpose: don't put it back
  const toUpload = local.filter((tk) => !inSheet.has(tk.id) && !synced.has(tk.id));
  return { toDownload, toUpload, toUpdate, toRemove, skipped, inSheet };
}

// ---------- account + stored spreadsheet id ----------
// The signed-in account (email + access token) is kept in localStorage until the token expires,
// so a page reload doesn't sign the user out. Each account remembers its own spreadsheet.

const AUTH_KEY = 'gauth';
const sheetKey = (email) => (email ? `${SHEET_KEY}:${email}` : SHEET_KEY);

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    value == null ? localStorage.removeItem(key) : localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    /* storage blocked: works for this page only */
  }
}

let auth = readJson(AUTH_KEY); // { token, expiresAt, email } | null
const hasToken = () => Boolean(auth?.token && Date.now() < auth.expiresAt);

export function getSheetId(email = auth?.email) {
  try {
    const own = localStorage.getItem(sheetKey(email));
    if (own || !email) return own || '';
    // Sheet created before accounts were tracked: adopt it for the first account that signs in
    const legacy = localStorage.getItem(SHEET_KEY);
    if (legacy) {
      localStorage.setItem(sheetKey(email), legacy);
      localStorage.removeItem(SHEET_KEY);
    }
    return legacy || '';
  } catch {
    return '';
  }
}

function setSheetId(id) {
  write(sheetKey(auth?.email), id || null);
  notify();
}

export const sheetUrl = (id = getSheetId()) => (id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : '');

// Snapshot for React (stable object until something changes)
const listeners = new Set();
let snapshot;
function buildSnapshot() {
  snapshot = { email: auth?.email || '', signedIn: Boolean(auth?.email), sheetUrl: auth?.email ? sheetUrl() : '' };
}
function notify() {
  buildSnapshot();
  listeners.forEach((l) => l());
}
buildSnapshot();

/** { email, signedIn, sheetUrl }, re-rendering when the account or its sheet changes. */
export function useGoogleAccount() {
  return useSyncExternalStore(
    (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    () => snapshot,
    () => snapshot,
  );
}

// ---------- Google sign-in ----------

let gisPromise;
/** Load the Google Identity Services script (call early so the sign-in popup opens straight from the click). */
export function loadGis() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No browser'));
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = undefined;
      reject(new Error(t('gLoadFailed')));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

let tokenClient;

/** Open Google's popup. `chooseAccount` shows the account picker; otherwise the known account is reused. */
function requestToken(chooseAccount) {
  return new Promise((resolve, reject) => {
    const oauth2 = window.google.accounts.oauth2;
    tokenClient ??= oauth2.initTokenClient({ client_id: CLIENT_ID, scope: SCOPE, callback: () => {} });
    tokenClient.callback = (resp) => {
      if (resp.error) return reject(new Error(resp.error_description || resp.error));
      if (!oauth2.hasGrantedAllScopes(resp, DRIVE_SCOPE)) return reject(new Error(t('gNeedDrive')));
      resolve({ token: resp.access_token, expiresAt: Date.now() + (Number(resp.expires_in) - 60) * 1000 });
    };
    tokenClient.error_callback = (err) => reject(new Error(err?.type === 'popup_closed' ? t('gSignInCancelled') : err?.message || t('gSignInFailed')));
    tokenClient.requestAccessToken(chooseAccount || !auth?.email ? { prompt: 'select_account' } : { prompt: '', login_hint: auth.email });
  });
}

async function fetchEmail(accessToken) {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(t('gSignInFailed'));
  return (await res.json()).email || '';
}

async function signInWith(chooseAccount) {
  await loadGis();
  const got = await requestToken(chooseAccount);
  const email = await fetchEmail(got.token);
  auth = { ...got, email };
  write(AUTH_KEY, auth);
  notify();
  return got.token;
}

/** Sign in from a button (always lets the user pick the account). */
export const signIn = () => signInWith(true).then(() => auth.email);

/** Sign out: revoke the token at Google and forget the account on this device (its sheet link is kept for next time). */
export function signOut() {
  const old = auth?.token;
  auth = null;
  write(AUTH_KEY, null);
  notify();
  if (old && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(old, () => {});
}

async function getToken() {
  if (hasToken()) return auth.token;
  return signInWith(false);
}

// ---------- Sheets API ----------

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path.startsWith('https:') ? path : `${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await getToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.ok) return res.json();
  if (res.status === 401 && auth) {
    auth = { ...auth, token: '', expiresAt: 0 }; // expired / revoked: next upload asks Google again
    write(AUTH_KEY, auth);
  }
  let msg = res.statusText;
  try {
    msg = (await res.json()).error?.message || msg;
  } catch {
    /* not JSON */
  }
  throw new ApiError(res.status, msg);
}

async function createSpreadsheet(titles) {
  const ss = await api('', {
    method: 'POST',
    body: { properties: { title: t('gSheetTitle') }, sheets: titles.map((title) => ({ properties: { title } })) },
  });
  setSheetId(ss.spreadsheetId);
  return ss.spreadsheetId;
}

/** Existing tab titles, or null when the stored sheet is gone (deleted, or access removed). */
async function tabTitles(id) {
  try {
    const ss = await api(`/${id}?fields=sheets.properties.title`);
    return (ss.sheets || []).map((s) => s.properties.title);
  } catch (e) {
    if (e.status === 404 || e.status === 403) return null;
    throw e;
  }
}

const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';

/**
 * The spreadsheet this account already uses: the one remembered on this device, otherwise
 * (new phone, cleared browser) the latest one in Drive that this app created. null when there is none.
 */
async function findSheet() {
  const stored = getSheetId();
  const titles = stored ? await tabTitles(stored) : null;
  if (titles) return { id: stored, titles };

  const q = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
  const res = await api(`${DRIVE_FILES}?q=${encodeURIComponent(q)}&orderBy=modifiedTime%20desc&pageSize=1&fields=files(id)`);
  const id = res.files?.[0]?.id;
  const found = id ? await tabTitles(id) : null;
  if (!found) return null;
  setSheetId(id);
  return { id, titles: found };
}

/** Make sure every tab in `titles` exists, and read the ones in `read` that were already there. */
async function prepareTabs(id, present, titles, read) {
  const missing = titles.filter((title) => !present.includes(title));
  if (missing.length) {
    await api(`/${id}:batchUpdate`, { method: 'POST', body: { requests: missing.map((title) => ({ addSheet: { properties: { title } } })) } });
  }
  const existing = new Map();
  const toRead = read.filter((title) => present.includes(title));
  if (toRead.length) {
    const qs = toRead.map((title) => `ranges=${encodeURIComponent(`${quoteTab(title)}!A:${LAST_COL}`)}`).join('&');
    const res = await api(`/${id}/values:batchGet?${qs}`);
    (res.valueRanges || []).forEach((vr, i) => existing.set(toRead[i], vr.values || []));
  }
  return existing;
}

async function writeRows(id, data) {
  if (data.length) await api(`/${id}/values:batchUpdate`, { method: 'POST', body: { valueInputOption: 'RAW', data } });
}

/** Delete whole rows. Bottom rows first, so the row numbers above stay valid. */
async function removeRows(id, rows) {
  const res = await api(`/${id}?fields=sheets.properties(sheetId,title)`);
  const gid = new Map((res.sheets || []).map((s) => [s.properties.title, s.properties.sheetId]));
  const requests = [...rows]
    .sort((a, b) => b.row - a.row)
    .map(({ title, row }) => ({ deleteDimension: { range: { sheetId: gid.get(title), dimension: 'ROWS', startIndex: row - 1, endIndex: row } } }));
  await api(`/${id}:batchUpdate`, { method: 'POST', body: { requests } });
}

/**
 * Make the sheet follow this device: add its new tickets, rewrite the ones edited here and remove
 * the ones deleted here. Tickets only in the sheet are returned for the caller to store.
 * @param confirmRemove  (count) → boolean, asked before any row is removed
 */
export async function syncWithSheets(local, confirmRemove = () => false) {
  if (!isConfigured()) throw new Error(t('gNotConfigured'));
  await getToken();
  let sheet;
  try {
    sheet = await findSheet();
  } catch (e) {
    // Never create a second sheet when we couldn't look for the first one
    throw e.status === 403 ? new Error(t('gFindFailed', { msg: e.message })) : e;
  }

  const titles = [...new Set(groupByFlight(local).map(tabFor))];
  if (!sheet) {
    if (!local.length) return { uploaded: 0, updated: 0, removed: 0, downloaded: [], skipped: 0 };
    sheet = { id: await createSpreadsheet(titles), titles };
  }
  const read = () => prepareTabs(sheet.id, sheet.titles, [], sheet.titles);
  let existing = await read();
  let plan = planSync(local, existing, getMarks(sheet.id));

  let removed = 0;
  const gone = new Set(plan.toRemove.map((r) => r.id)).size;
  if (gone && confirmRemove(gone)) {
    await removeRows(sheet.id, plan.toRemove);
    removed = gone;
    existing = await read(); // rows moved up
    plan = planSync(local, existing, getMarks(sheet.id));
  }

  const { toUpload, toUpdate, toDownload, skipped, inSheet } = plan;
  const groups = groupByFlight(toUpload);
  await prepareTabs(sheet.id, sheet.titles, groups.map(tabFor), []);
  await writeRows(sheet.id, [...toUpdate.map(({ range, values }) => ({ range, values })), ...planUpload(groups, existing).data]);
  markSynced(sheet.id, [...inSheet, ...toUpload.map((tk) => tk.id)], [...toUpdate, ...toUpload].map((x) => x.id));
  return { uploaded: toUpload.length, updated: toUpdate.length, removed, downloaded: toDownload, skipped };
}

/**
 * Upload flight groups. Creates the spreadsheet on first use, adds missing tabs,
 * updates rows whose ticket id is already there and appends the rest.
 */
export async function uploadToSheets(groups) {
  if (!isConfigured()) throw new Error(t('gNotConfigured'));
  const titles = [...new Set(groups.map(tabFor))];
  let existing = new Map();

  await getToken(); // sign in first, so we know which account's sheet to use
  // If Drive can't be searched, uploading still works: it just starts a new sheet
  const sheet = await findSheet().catch((e) => {
    if (e.status === 403) return null;
    throw e;
  });
  let id = sheet?.id;
  if (!sheet) id = await createSpreadsheet(titles); // all brand new and empty
  else existing = await prepareTabs(id, sheet.titles, titles, titles);

  const { data, added, updated } = planUpload(groups, existing);
  await writeRows(id, data);
  markSynced(id, groups.flatMap((g) => g.tickets.map((tk) => tk.id)));
  return { added, updated, url: sheetUrl(id) };
}
