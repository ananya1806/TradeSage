export type NewsItem = {
  title: string;
  url: string;
  source: string;
  publishedAt: string;
};

/**
 * Headlines from Google News RSS (free, keyless). Returns an empty list on failure;
 * the UI states that news is unavailable rather than showing invented headlines.
 */
const TTL_MS = 10 * 60_000;
const cache = new Map<string, { value: NewsItem[]; expires: number }>();

function decode(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .trim();
}

function tag(block: string, name: string): string {
  const match = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return match ? decode(match[1]) : "";
}

export function parseRss(xml: string, limit: number): NewsItem[] {
  const items: NewsItem[] = [];
  const itemPattern = /<item>([\s\S]*?)<\/item>/g;
  let m: RegExpExecArray | null;
  while ((m = itemPattern.exec(xml)) && items.length < limit) {
    const block = m[1];
    const title = tag(block, "title");
    const url = tag(block, "link");
    if (!title || !url) continue;
    items.push({
      title,
      url,
      source: tag(block, "source") || "News",
      publishedAt: tag(block, "pubDate"),
    });
  }
  return items;
}

export async function getHeadlines(symbol: string, companyName: string, limit = 6): Promise<NewsItem[]> {
  const cached = cache.get(symbol);
  if (cached && cached.expires > Date.now()) return cached.value;

  let items: NewsItem[] = [];
  try {
    const q = encodeURIComponent(`${symbol} ${companyName} stock`);
    const res = await fetch(`https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; TradeSage/1.0)" },
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });
    if (res.ok) items = parseRss(await res.text(), limit);
  } catch {
    items = [];
  }
  cache.set(symbol, { value: items, expires: Date.now() + TTL_MS });
  return items;
}
