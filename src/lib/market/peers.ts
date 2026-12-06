/** Similar companies from Yahoo's free recommendation list, cached for 12 hours. */
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const cache = new Map<string, { value: string[]; expires: number }>();

export function parsePeers(json: unknown, symbol: string): string[] {
  const list = (json as { finance?: { result?: { recommendedSymbols?: { symbol?: string }[] }[] } })?.finance?.result?.[0]?.recommendedSymbols ?? [];
  return list.map((x) => x.symbol).filter((s): s is string => !!s && /^[A-Z0-9^.=-]{1,15}$/.test(s) && s !== symbol).slice(0, 6);
}

export async function getPeers(symbol: string): Promise<string[]> {
  const hit = cache.get(symbol);
  if (hit && hit.expires > Date.now()) return hit.value;
  let value: string[] = [];
  try {
    const res = await fetch(`https://query2.finance.yahoo.com/v6/finance/recommendationsbysymbol/${encodeURIComponent(symbol)}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(5000), cache: "no-store" });
    if (res.ok) value = parsePeers(await res.json(), symbol);
  } catch {
    value = [];
  }
  cache.set(symbol, { value, expires: Date.now() + (value.length ? 12 * 3600_000 : 10 * 60_000) });
  return value;
}
