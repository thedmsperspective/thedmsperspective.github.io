// The DM's Perspective — the party treasury: one purse the whole party shares.
//
// It's kept with the table (tables/<id>/lore/treasury), where every player at the table can read it and only the
// DM's apps can change it:
//   { coins: { cp, sp, ep, gp, pp }, treasurer: <character id>, treasurerName, at,
//     log: { <id>: { t, who, op, coins, note, toName } } }        the latest 200 changes
// Players ask (under their character's own key, like giving an item); the DM's request box makes the change:
//   in     anyone puts their own coins in
//   add    the treasurer adds coins found or earned
//   spend  the treasurer spends from it
//   give   the treasurer hands coins to a character (theirs, or someone else's)
// The DM can do any of these, set the coins outright (fix) and choose the treasurer.
// Each change has its own id, so it's made once however many of the DM's apps see it.

export const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'];
export const COIN_NAMES = { cp: 'Copper', sp: 'Silver', ep: 'Electrum', gp: 'Gold', pp: 'Platinum' };
const CP = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };
export const OPS = ['in', 'add', 'spend', 'give', 'fix', 'treasurer'];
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
export function apply(cur, { id, op, coins, note = '', ch = null, dm = false, to = null, treasurer = null, t = Date.now() }) {
  if (cur?.log?.[id]) return { next: cur, why: '', done: true };
  const tr = { coins: coinsOf(cur?.coins), log: { ...(cur?.log || {}) }, treasurer: cur?.treasurer || '', treasurerName: cur?.treasurerName || '' };
  const amount = coinsOf(coins), who = String((op === 'in' && ch?.name) || (dm ? 'Your DM' : ch?.name || 'A player')).slice(0, 60);
  if (!OPS.includes(op)) return { next: null, why: "the app didn't know what to do" };
  if (op === 'treasurer') {
    if (!dm) return { next: null, why: 'only the DM chooses the treasurer' };
    tr.treasurer = String(treasurer?.id || ''); tr.treasurerName = String(treasurer?.name || '').slice(0, 60);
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
  tr.log[id] = { t, who, op, coins: op === 'treasurer' ? coinsOf({}) : amount, note: String(note || '').slice(0, 200),
    ...(op === 'give' ? { toName: String(to.name || '').slice(0, 60) } : {}), ...(op === 'treasurer' ? { toName: tr.treasurerName } : {}) };
  const ids = Object.keys(tr.log).sort((a, b) => (tr.log[a].t || 0) - (tr.log[b].t || 0));
  for (const k of ids.slice(0, Math.max(0, ids.length - KEEP))) delete tr.log[k];
  return { next: { ...tr, at: t }, why: '' };
}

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
    default: return `${x.who} changed the treasury`;
  }
}

/**
 * Make a change on the table (DM's apps only: players ask instead). T is the core tables module.
 * Returns { ok, why, tr }.
 */
export async function change(T, token, tableId, req) {
  let why = '';
  const after = await T.changeTreasury(token, tableId, cur => {
    const r = apply(cur, req); why = r.why;
    return r.next || cur; // unchanged: Firebase tries again with the real value if it only had a guess
  });
  const ok = !!after?.log?.[req.id];
  return { ok, why: ok ? '' : why || "it couldn't be saved", tr: after };
}
