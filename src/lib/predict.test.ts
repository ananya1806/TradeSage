import { describe, expect, it } from "vitest";
import { predict, evaluateOutcome } from "./predict";
import { simulatedCandles, simulatedQuote } from "./market/simulated";
import { parseRss } from "./news";
import { normalizeSymbol } from "./market";
import { inferCurrency, inferType } from "./market/catalog";

const series = (fn: (i: number) => number, n = 120) =>
  Array.from({ length: n }, (_, i) => ({ time: i * 86400, open: fn(i), high: fn(i), low: fn(i), close: fn(i), volume: 0 }));

describe("predict", () => {
  it("calls an uptrend up and a downtrend down", () => {
    expect(predict(series((i) => 100 * 1.004 ** i))?.direction).toBe("up");
    expect(predict(series((i) => 100 * 0.996 ** i))?.direction).toBe("down");
  });
  it("needs enough history", () => {
    expect(predict(series((i) => 100 + i, 30))).toBeNull();
  });
  it("scores outcomes", () => {
    expect(evaluateOutcome("up", 100, 101)).toBe("hit");
    expect(evaluateOutcome("down", 100, 101)).toBe("miss");
    expect(evaluateOutcome("flat", 100, 100.5)).toBe("hit");
  });
});

describe("market helpers", () => {
  it("accepts global symbols and rejects junk", () => {
    for (const s of ["AAPL", "BRK-B", "RELIANCE.NS", "0700.HK", "600519.SS", "^NSEI", "EURUSD=X", "BTC-USD", "GC=F", "NOVO-B.CO", "%5EGSPC"]) {
      expect(normalizeSymbol(s), s).not.toBeNull();
    }
    for (const s of ["DROP TABLE", "<script>", "a/b", "%E0%A4%A"]) expect(normalizeSymbol(s), s).toBeNull();
  });
  it("infers currency and type from the symbol", () => {
    expect(inferCurrency("TCS.NS")).toBe("INR");
    expect(inferCurrency("7203.T")).toBe("JPY");
    expect(inferCurrency("USDJPY=X")).toBe("JPY");
    expect(inferType("^N225")).toBe("INDEX");
    expect(inferType("ETH-USD")).toBe("CRYPTO");
  });
  it("simulated feed is deterministic and well-formed", () => {
    const a = simulatedCandles("AAPL", "1D", 1_700_000_000_000);
    expect(a).toEqual(simulatedCandles("AAPL", "1D", 1_700_000_000_000));
    expect(a.every((c) => c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close) && c.low > 0)).toBe(true);
    expect(simulatedQuote("TCS.NS").currency).toBe("INR");
  });
});

describe("news parser", () => {
  it("parses RSS items and decodes entities", () => {
    const xml = `<rss><channel><item><title><![CDATA[Apple &amp; friends rally]]></title><link>https://x.test/a</link><pubDate>Mon, 1 Jan 2026</pubDate><source url="x">Reuters</source></item></channel></rss>`;
    expect(parseRss(xml, 5)).toEqual([{ title: "Apple & friends rally", url: "https://x.test/a", source: "Reuters", publishedAt: "Mon, 1 Jan 2026" }]);
  });
});
