// What this device changed, so Sync can copy it to the sheet. A ticket this device merely
// doesn't have is never treated as deleted, so a new or cleared phone can't empty the sheet.
//   deleted: ids deleted here            → their rows are removed from the sheet
//   edited:  ids edited here             → their rows are rewritten
//   synced:  ids seen in sheet `sheetId` → if the row is gone later, don't upload it again

const KEY = 'syncMarks';
let memory = null; // used when storage is blocked

function read() {
  let v = memory;
  try {
    v = JSON.parse(localStorage.getItem(KEY)) || memory;
  } catch {
    /* storage blocked */
  }
  return { deleted: [], edited: [], synced: [], sheetId: '', ...v };
}

function write(v) {
  memory = v;
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* remembered for this page only */
  }
}

const add = (list, ids) => [...new Set([...list, ...ids])];
const drop = (list, ids) => {
  const gone = new Set(ids);
  return list.filter((id) => !gone.has(id));
};

export function markDeleted(ids) {
  const m = read();
  write({ ...m, deleted: add(m.deleted, ids) });
}

export function markEdited(id) {
  const m = read();
  write({ ...m, edited: add(m.edited, [id]) });
}

/** Undo: the ticket is wanted again, and goes back to the sheet if its row was already removed. */
export function markRestored(ids) {
  const m = read();
  write({ ...m, deleted: drop(m.deleted, ids), synced: drop(m.synced, ids) });
}

/** Marks as Sets, for the sheet `sheetId`. "synced" only counts for the sheet it was recorded on. */
export function getMarks(sheetId) {
  const m = read();
  return { deleted: new Set(m.deleted), edited: new Set(m.edited), synced: new Set(m.sheetId === sheetId ? m.synced : []) };
}

/** After a successful write: `ids` are in the sheet with this device's latest version of its edits. */
export function markSynced(sheetId, ids, written = ids) {
  const m = read();
  write({ ...m, sheetId, synced: add(m.sheetId === sheetId ? m.synced : [], ids), edited: drop(m.edited, written) });
}
