// The DM's Perspective — the party's stronghold record sheet (a Table Rule, off unless the DM turns it on).
//
// Kept with the table (tables/<id>/lore/stronghold): everyone at the table reads it; only the DM's apps write it.
// The stronghold's Lord (a character the DM chooses) can change it too: their sheet asks, and the DM's request box
// makes the change, under their character's own key. This is only the sheet: the stronghold rules themselves are
// the DM's, and every number on it is theirs to fill in.
//   { name, type, location, lordId, lordName, steward, partyLevel, tier, slots, defense, defenders, upkeep,
//     treasury, edict, charter, notes, rooms: [{ name, order, damaged, notes }], followers: [{ name, role, notes }], at, by }

export const FIELDS = [
  ['name', 'Stronghold name'], ['type', 'Building type'], ['location', 'Location'],
  ['lordName', 'Lord'], ['steward', 'Steward'], ['partyLevel', 'Party level'],
  ['tier', 'Tier'], ['slots', 'Room slots'], ['defense', 'Defense'], ['defenders', 'Defenders'], ['upkeep', 'Upkeep / week'],
  ['treasury', 'Treasury'], ['edict', 'Edict'], ['charter', 'Charter progress'],
];
const TEXT = new Set(FIELDS.map(f => f[0]).filter(k => k !== 'lordName').concat(['notes']));
const s = (x, n = 200) => String(x ?? '').slice(0, n);

/** The sheet as it's kept: every field a short text, rooms and followers as lists */
export function clean(v) {
  const out = {};
  for (const k of TEXT) out[k] = s(v?.[k], k === 'notes' ? 4000 : 200);
  out.lordId = s(v?.lordId, 60); out.lordName = s(v?.lordName, 60);
  out.rooms = (Array.isArray(v?.rooms) ? v.rooms : Object.values(v?.rooms || {})).slice(0, 40)
    .map(r => ({ name: s(r?.name, 80), order: s(r?.order, 80), damaged: !!r?.damaged, notes: s(r?.notes, 400) })).filter(r => r.name || r.order || r.notes || r.damaged);
  out.followers = (Array.isArray(v?.followers) ? v.followers : Object.values(v?.followers || {})).slice(0, 40)
    .map(f => ({ name: s(f?.name, 80), role: s(f?.role, 80), notes: s(f?.notes, 400) })).filter(f => f.name || f.role || f.notes);
  return out;
}

/** Make one change: set is the fields that changed. Only the DM picks the Lord; the Lord can change everything else. */
export function apply(cur, { id, set, ch = null, dm = false, t = Date.now() }) {
  if (cur?.seen?.[id]) return { next: cur, why: '' };
  const was = clean(cur || {});
  if (!dm && (!was.lordId || was.lordId !== ch?.id)) return { next: null, why: "only the stronghold's Lord can change it" };
  const want = { ...was };
  for (const [k, v] of Object.entries(set || {})) {
    if (k === 'lordId' || k === 'lordName') { if (dm) want[k] = v; continue; }
    if (k === 'rooms' || k === 'followers' || TEXT.has(k)) want[k] = v;
  }
  // which changes were made (the latest 50), so the same one is never made twice
  const seen = Object.fromEntries(Object.entries({ ...(cur?.seen || {}), [id]: t }).sort((a, b) => a[1] - b[1]).slice(-50));
  return { next: { ...clean(want), at: t, by: dm ? 'Your DM' : s(ch?.name || 'The Lord', 60), seen }, why: '' };
}

/** Make a change on the table (DM's apps only). T is the core tables module. Returns { ok, why, sh }. */
export async function change(T, token, tableId, req, cid = '') {
  let why = '';
  const after = await T.changeLorePart(token, tableId, 'stronghold', cur => { const r = apply(cur, req); why = r.why; return r.next || cur; }, cid);
  const ok = !!after?.seen?.[req.id];
  return { ok, why: ok ? '' : why || "it couldn't be saved", sh: after };
}
