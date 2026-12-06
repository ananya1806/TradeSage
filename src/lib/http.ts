/**
 * Cache headers for public market endpoints. `Cache-Control` s-maxage is honoured by Vercel's CDN;
 * `CDN-Cache-Control` states the same explicitly for any CDN. Browsers never cache (max-age=0).
 */
export function edgeCache(seconds: number, swr = seconds * 2): Record<string, string> {
  return {
    "Cache-Control": `public, max-age=0, s-maxage=${seconds}, stale-while-revalidate=${swr}`,
    "CDN-Cache-Control": `public, s-maxage=${seconds}, stale-while-revalidate=${swr}`,
  };
}
