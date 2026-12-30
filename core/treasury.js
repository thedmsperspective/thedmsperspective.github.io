// The DM's Perspective — the party treasury: one purse the whole party shares, and its stash: the things the party
// owns that nobody's carrying, kept in places of their choosing (a vault at their base, the wagon).
//
// It's kept with the table (tables/<id>/lore/treasury), where every player at the table can read it and only the
// DM's apps can change it:
//   { coins: { cp, sp, ep, gp, pp }, treasurer: <character id>, treasurerName, at,
//     places: { <id>: { name, t, items: { <id>: { name, qty, wt, desc, sec, eqId, by, t } } } },
//     log: { <id>: { t, who, op, coins, note, toName, item, place } } }        the latest 200 changes
// Players ask (under their character's own key, like giving an item); the DM's request box makes the change:
//   in     anyone puts their own coins in
//   add    the treasurer adds coins found or earned
//   spend  the treasurer spends from it
//   give   the treasurer hands coins to a character (theirs, or someone else's)
//   store  anyone puts an item in a place (from their own sheet)
//   take   the treasurer takes an item (or some of it) out and hands it to a character
//   move   the treasurer moves an item to another place;  discard  takes it off the list (sold, lost, used up)
//   place  the treasurer adds or renames a place;  unplace  removes an empty one
//   appraise  the DM sets the value the party sees for an item (or for everything from one find of loot)
// The DM can do any of these, set the coins outright (fix) and choose the treasurer.
// Each change has its own id, so it's made once however many of the DM's apps see it.

export const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'];
export const COIN_NAMES = { cp: 'Copper', sp: 'Silver', ep: 'Electrum', gp: 'Gold', pp: 'Platinum' };
const CP = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };
export const OPS = ['in', 'add', 'spend', 'give', 'fix', 'treasurer', 'store', 'take', 'move', 'discard', 'place', 'unplace', 'appraise'];
const ITEM_OPS = ['store', 'take', 'move', 'discard', 'place', 'unplace', 'appraise'];
const SECS = ['armor', 'weapons', 'treasure', 'gear', 'consumables'];
const safeId = x => String(x || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
/** An item as the stash keeps it */
export function itemOf(it, by = '') {
  const wt = Number(it?.wt);
  return { name: String(it?.name || '').slice(0, 120), qty: Math.max(1, Math.min(9999, Math.floor(Number(it?.qty)) || 1)), wt: Number.isFinite(wt) && it?.wt !== '' ? wt : '',
    desc: String(it?.desc || '').slice(0, 2000), sec: SECS.includes(it?.sec) ? it.sec : 'gear', ...(it?.eqId ? { eqId: String(it.eqId).slice(0, 80) } : {}), by: String(by || it?.by || '').slice(0, 60),
    // what it's worth as the party knows it (the DM's appraisal, or a player's guess), and the loot it came from (only the DM's apps know its real value)
    ...(it?.appr ? { appr: String(it.appr).slice(0, 40) } : {}), ...(it?.val ? { val: String(it.val).slice(0, 40) } : {}), ...(it?.lootId ? { lootId: String(it.lootId).slice(0, 60) } : {}),
    ...(it?.ref ? { ref: String(it.ref).slice(0, 80) } : {}) };
}
/** The places, in the order they were made, each with its items */
export function placeList(tr) {
  return Object.entries(tr?.places || {}).map(([id, p]) => ({ id, name: p.name || 'Somewhere', t: p.t || 0, items: Object.entries(p.items || {}).map(([iid, x]) => ({ id: iid, ...x })).sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' })) })).sort((a, b) => a.t - b.t);
}
const KEEP = 200;

/** Whole, non-negative coin counts */
export const coinsOf = o => Object.fromEntries(COINS.map(k => [k, Math.max(0, Math.min(1e7, Math.floor(Number(o?.[k])) || 0))]));
export const anyCoins = o => COINS.some(k => (Number(o?.[k]) || 0) > 0);
export const coinText = o => COINS.filter(k => Number(o?.[k]) > 0).reverse().map(k => `${Number(o[k]).toLocaleString()} ${k}`).join(', ') || 'no coins';
/** What it's all worth, in gold (to two places) */
export const worthGp = o => Math.round(COINS.reduce((t, k) => t + (Number(o?.[k]) || 0) * CP[k], 0)) / 100;

/**
 * Make one change. cur is the treasury as it is (or null); returns { next, why }: next is the new treasury, or null
 * when nothing should change (why says why). A change already made (its id is in the log) comes back as it is.
 * ch: { id, name } of the character asking, or dm: true for the DM. to: { id, name } for "give".
 */
export function apply(cur, { id, op, coins, note = '', ch = null, dm = false, to = null, treasurer = null, place = '', item = null, itemId = '', qty = 0, toPlace = '', name = '', t = Date.now() }) {
  if (cur?.log?.[id]) return { next: cur, why: '', done: true };
  const tr = { coins: coinsOf(cur?.coins), log: { ...(cur?.log || {}) }, treasurer: cur?.treasurer || '', treasurerName: cur?.treasurerName || '', places: structuredClone(cur?.places || {}) };
  let entry = null;
  const amount = coinsOf(coins), who = String((op === 'in' && ch?.name) || (dm ? 'Your DM' : ch?.name || 'A player')).slice(0, 60);
  if (!OPS.includes(op)) return { next: null, why: "the app didn't know what to do" };
  if (op === 'treasurer') {
    if (!dm) return { next: null, why: 'only the DM chooses the treasurer' };
    tr.treasurer = String(treasurer?.id || ''); tr.treasurerName = String(treasurer?.name || '').slice(0, 60);
  } else if (ITEM_OPS.includes(op)) {
    const boss = dm || (!!tr.treasurer && tr.treasurer === ch?.id), pid = safeId(place), P = tr.places[pid];
    if (op !== 'store' && !boss) return { next: null, why: "only the party's treasurer can do that" };
    if (op === 'appraise' && !dm) return { next: null, why: 'only the DM sets what things are worth' };
    if (op === 'appraise') {
      // one item (place + itemId), or every item from one find of loot (lootId), wherever it is
      const v = String(item?.appr ?? '').trim().slice(0, 40), hits = [];
      for (const [qid, Q] of Object.entries(tr.places)) for (const [iid, x] of Object.entries(Q.items || {}))
        if (item?.lootId ? x.lootId === item.lootId : qid === pid && iid === safeId(itemId)) {
          if (v) x.appr = v; else delete x.appr;
          // an item stashed before items remembered their loot: the DM's app links it (only the loot id, never a value)
          if (!item?.lootId && item?.linkLoot) x.lootId = String(item.linkLoot).slice(0, 60);
          hits.push(x);
        }
      if (!hits.length) return { next: null, why: item?.lootId ? 'nothing from that loot is in the stash' : "that item isn't there any more" };
      entry = { place: P?.name || '', item: { ...itemOf(hits[0]), qty: Number(hits[0].qty) || 1 }, appr: v };
    } else if (op === 'place') {
      const nm = String(name || '').trim().slice(0, 60); if (!nm || !pid) return { next: null, why: 'the place needs a name' };
      tr.places[pid] = { ...(P || { t, items: {} }), name: nm };
      entry = { place: nm, was: P?.name || '' };
    } else {
      if (!P) return { next: null, why: "that place isn't there any more" };
      if (op === 'unplace') {
        if (Object.keys(P.items || {}).length) return { next: null, why: `${P.name} still has things in it` };
        delete tr.places[pid]; entry = { place: P.name };
      } else if (op === 'store') {
        const it = itemOf(item, who);
        if (!it.name) return { next: null, why: 'the item has no name' };
        // the same thing again joins its stack
        const same = Object.entries(P.items || {}).find(([, x]) => String(x.name).toLowerCase() === it.name.toLowerCase() && (x.desc || '') === it.desc && (x.sec || '') === it.sec && (x.appr || '') === (it.appr || ''));
        P.items = P.items || {};
        if (same) P.items[same[0]].qty = Math.min(9999, (Number(same[1].qty) || 1) + it.qty); else P.items[safeId(itemId) || `i${id}`] = { ...it, ref: it.ref || it.lootId || `r${id}`, t };
        entry = { place: P.name, item: it };
      } else {
        const iid = safeId(itemId), x = P.items?.[iid];
        if (!x) return { next: null, why: "that item isn't there any more" };
        const n = Math.max(1, Math.min(Number(x.qty) || 1, Math.floor(Number(qty)) || Number(x.qty) || 1));
        if (op === 'take' && !to?.id) return { next: null, why: "that character isn't in the party" };
        const Q = op === 'move' ? tr.places[safeId(toPlace)] : null;
        if (op === 'move' && (!Q || safeId(toPlace) === pid)) return { next: null, why: 'pick another place to move it to' };
        if (n >= (Number(x.qty) || 1)) delete P.items[iid]; else P.items[iid] = { ...x, qty: (Number(x.qty) || 1) - n };
        const moved = { ...itemOf(x), qty: n, ...(x.ref ? { ref: x.ref } : {}) };
        if (Q) {
          Q.items = Q.items || {};
          const same = Object.entries(Q.items).find(([, y]) => String(y.name).toLowerCase() === moved.name.toLowerCase() && (y.desc || '') === moved.desc);
          if (same) Q.items[same[0]].qty = Math.min(9999, (Number(same[1].qty) || 1) + n); else Q.items[Q.items[iid] ? `i${id}` : iid] = { ...moved, by: x.by || '', t };
        }
        entry = { place: P.name, item: moved, ...(Q ? { toPlace: Q.name } : {}) };
      }
    }
  } else if (op === 'fix') {
    if (!dm) return { next: null, why: 'only the DM can set the treasury' };
    tr.coins = amount;
  } else {
    if (!anyCoins(amount)) return { next: null, why: 'no coins were given' };
    if (op !== 'in' && !dm && (!tr.treasurer || tr.treasurer !== ch?.id)) return { next: null, why: "only the party's treasurer can do that" };
    if (op === 'give' && !to?.id) return { next: null, why: "that character isn't in the party" };
    const sign = op === 'in' || op === 'add' ? 1 : -1, next = {};
    for (const k of COINS) next[k] = tr.coins[k] + sign * amount[k];
    if (COINS.some(k => next[k] < 0)) return { next: null, why: `the treasury doesn't have ${coinText(amount)}` };
    tr.coins = next;
  }
  tr.log[id] = { t, who, op, coins: op === 'treasurer' || ITEM_OPS.includes(op) ? coinsOf({}) : amount, note: String(note || '').slice(0, 200),
    ...((op === 'give' || op === 'take') ? { toName: String(to.name || '').slice(0, 60) } : {}), ...(op === 'treasurer' ? { toName: tr.treasurerName } : {}),
    ...(entry || {}) };
  const ids = Object.keys(tr.log).sort((a, b) => (tr.log[a].t || 0) - (tr.log[b].t || 0));
  for (const k of ids.slice(0, Math.max(0, ids.length - KEEP))) delete tr.log[k];
  return { next: { ...tr, at: t }, why: '' };
}

export const itemText = it => (it ? `${Number(it.qty) > 1 ? `${it.qty} × ` : ''}${it.name}` : 'something');
/** The log, newest first, as lines */
export function history(tr) {
  return Object.entries(tr?.log || {}).map(([id, x]) => ({ id, ...x })).sort((a, b) => (b.t || 0) - (a.t || 0));
}
export function logText(x) {
  const c = coinText(x.coins);
  switch (x.op) {
    case 'in': return `${x.who} put in ${c}`;
    case 'add': return `${x.who} added ${c}`;
    case 'spend': return `${x.who} spent ${c}`;
    case 'give': return `${x.who} gave ${c} to ${x.toName || 'someone'}`;
    case 'fix': return `${x.who} set the treasury to ${c}`;
    case 'treasurer': return x.toName ? `${x.who} made ${x.toName} the treasurer` : `${x.who} took away the treasurer`;
    case 'store': return `${x.who} put ${itemText(x.item)} in ${x.place}`;
    case 'take': return `${x.who} took ${itemText(x.item)} from ${x.place} for ${x.toName || 'someone'}`;
    case 'move': return `${x.who} moved ${itemText(x.item)} from ${x.place} to ${x.toPlace}`;
    case 'discard': return `${x.who} took ${itemText(x.item)} off ${x.place}'s list`;
    case 'place': return x.was ? `${x.who} renamed ${x.was} to ${x.place}` : `${x.who} added a place: ${x.place}`;
    case 'unplace': return `${x.who} removed ${x.place}`;
    case 'appraise': return x.appr ? `${x.who} said ${itemText(x.item)} is worth ${x.appr}` : `${x.who} took the value off ${itemText(x.item)}`;
    default: return `${x.who} changed the treasury`;
  }
}

/**
 * Make a change on the table (DM's apps only: players ask instead). T is the core tables module.
 * Returns { ok, why, tr }.
 */
export async function change(T, token, tableId, req, cid = '') {
  let why = '';
  const after = await T.changeTreasury(token, tableId, cur => {
    const r = apply(cur, req); why = r.why;
    return r.next || cur; // unchanged: Firebase tries again with the real value if it only had a guess
  }, cid);
  const ok = !!after?.log?.[req.id];
  return { ok, why: ok ? '' : why || "it couldn't be saved", tr: after };
}

/** For tables.moveOldParts: the campaign a treasury or stronghold from before campaigns had their own belongs to —
 * the campaign of its treasurer (or Lord), else of the characters in its history. party: every character, with campaignId. */
export function oldOwner(party) {
  const camp = id => party.find(c => c.id === id)?.campaignId || '';
  return (part, v) => {
    const first = part === 'stronghold' ? camp(v?.lordId) : camp(v?.treasurer);
    if (first) return first;
    const seen = Object.values(v?.log || {}).map(e => camp(e?.ch?.id)).filter(Boolean);
    return seen.length && seen.every(x => x === seen[0]) ? seen[0] : '';
  };
}
