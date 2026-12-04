// Ticket storage in the browser's IndexedDB (stays on this device).
import { openDB } from 'idb';
import { markDeleted, markEdited, markRestored } from './syncMarks.js';

let dbPromise;
function db() {
  dbPromise ??= openDB('boarding-passes', 1, {
    upgrade(d) {
      d.createObjectStore('tickets', { keyPath: 'id' });
    },
  });
  return dbPromise;
}

/** Every scan gets its own id, so the same seat / name scanned twice is kept as two tickets. */
function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Tickets with the same flight number on the same day belong to one group. */
export function flightKey(t) {
  return `${t.flight || ''}|${t.flightDate || ''}`;
}

/** Normalise older records (saved before `savedAt` / `note` existed). */
function normalise(t) {
  return {
    ...t,
    savedAt: t.savedAt ?? t.createdAt ?? t.updatedAt ?? 0,
    note: t.note ?? t.notes ?? '',
  };
}

/**
 * Save a scanned ticket as a new record (never merged with an earlier scan).
 * Duplicates (same seat / name on a flight) are flagged in the UI and removed by hand.
 * Returns the new id.
 */
export async function saveTicket(ticket) {
  const id = newId();
  const now = Date.now();
  await (await db()).add('tickets', { ...ticket, id, note: ticket.note || '', savedAt: now, createdAt: now, updatedAt: now });
  return id;
}

export async function listTickets() {
  return (await (await db()).getAll('tickets')).map(normalise);
}

/** Edit fields of a saved ticket (e.g. note, name, seat). The id and saved time stay the same. */
export async function updateTicket(id, patch) {
  const tx = (await db()).transaction('tickets', 'readwrite');
  const current = await tx.store.get(id);
  if (!current) throw new Error('Ticket not found');
  // Remember which fields were corrected by hand so a re-scan of the same pass keeps them
  const edited = [...new Set([...(current.editedFields || []), ...Object.keys(patch).filter((k) => k !== 'note' && patch[k] !== current[k])])];
  await tx.store.put({
    ...current,
    ...patch,
    id,
    editedFields: edited,
    savedAt: current.savedAt ?? current.createdAt,
    updatedAt: Date.now(),
  });
  await tx.done;
  markEdited(id);
}

export async function deleteTicket(id) {
  await (await db()).delete('tickets', id);
  markDeleted([id]);
}

/** Delete several tickets in one transaction. */
export async function deleteTickets(ids) {
  const tx = (await db()).transaction('tickets', 'readwrite');
  await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
  markDeleted(ids);
}

/** Delete every ticket of one flight (flight number + date). */
export async function deleteFlight(key) {
  const all = await listTickets();
  await deleteTickets(all.filter((t) => flightKey(t) === key).map((t) => t.id));
}

/** Put deleted tickets back exactly as they were (same id and times) — used by Undo. */
export async function restoreTickets(tickets) {
  const tx = (await db()).transaction('tickets', 'readwrite');
  await Promise.all([...tickets.map((t) => tx.store.put(t)), tx.done]);
  markRestored(tickets.map((t) => t.id));
}

export async function clearAll() {
  const d = await db();
  const ids = await d.getAllKeys('tickets');
  await d.clear('tickets');
  markDeleted(ids);
}
