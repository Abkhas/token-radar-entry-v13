// Token Radar v35 — snapshot types and the age helpers.

export interface Proto {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snap {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Proto[];
  watchlist: string[];
}

export const AGE_UNKNOWN = 365;
export const MIN_CAT_N = 4;

export const asOfMs = (s: Snap): number => Date.parse(s.as_of + 'T00:00:00Z');

export function ageDays(p: Proto, at: number): number | null {
  if (!p.listed_at) return null;
  const t = Date.parse(p.listed_at + 'T00:00:00Z');
  if (!Number.isFinite(t)) return null;
  return Math.round((at - t) / 86400000);
}
