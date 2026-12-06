import type { InstrumentType } from "./types";

export type MarketId = "US" | "IN" | "CN" | "HK" | "JP" | "UK" | "EU" | "CA" | "AU" | "KR" | "CRYPTO" | "FX" | "COMMODITY";

export type Instrument = {
  symbol: string;
  name: string;
  market: MarketId;
  sector: string;
  type: InstrumentType;
  /** Approximate price, used only by the simulated fallback feed. */
  basePrice: number;
};

export const MARKETS: { id: MarketId; label: string; short: string; currency: string; indices: { symbol: string; name: string }[] }[] = [
  { id: "US", label: "United States", short: "US", currency: "USD", indices: [{ symbol: "^GSPC", name: "S&P 500" }, { symbol: "^IXIC", name: "Nasdaq" }, { symbol: "^DJI", name: "Dow Jones" }, { symbol: "^RUT", name: "Russell 2000" }, { symbol: "^VIX", name: "VIX" }] },
  { id: "IN", label: "India", short: "India", currency: "INR", indices: [{ symbol: "^NSEI", name: "Nifty 50" }, { symbol: "^BSESN", name: "Sensex" }, { symbol: "^NSEBANK", name: "Bank Nifty" }] },
  { id: "CN", label: "China", short: "China", currency: "CNY", indices: [{ symbol: "000001.SS", name: "SSE Composite" }, { symbol: "399001.SZ", name: "SZSE Component" }] },
  { id: "HK", label: "Hong Kong", short: "HK", currency: "HKD", indices: [{ symbol: "^HSI", name: "Hang Seng" }] },
  { id: "JP", label: "Japan", short: "Japan", currency: "JPY", indices: [{ symbol: "^N225", name: "Nikkei 225" }] },
  { id: "UK", label: "United Kingdom", short: "UK", currency: "GBP", indices: [{ symbol: "^FTSE", name: "FTSE 100" }] },
  { id: "EU", label: "Europe", short: "Europe", currency: "EUR", indices: [{ symbol: "^GDAXI", name: "DAX" }, { symbol: "^FCHI", name: "CAC 40" }, { symbol: "^STOXX50E", name: "Euro Stoxx 50" }] },
  { id: "CA", label: "Canada", short: "Canada", currency: "CAD", indices: [{ symbol: "^GSPTSE", name: "S&P/TSX" }] },
  { id: "AU", label: "Australia", short: "Australia", currency: "AUD", indices: [{ symbol: "^AXJO", name: "ASX 200" }] },
  { id: "KR", label: "South Korea", short: "Korea", currency: "KRW", indices: [{ symbol: "^KS11", name: "KOSPI" }] },
  { id: "CRYPTO", label: "Crypto", short: "Crypto", currency: "USD", indices: [] },
  { id: "FX", label: "Forex", short: "Forex", currency: "USD", indices: [] },
  { id: "COMMODITY", label: "Commodities", short: "Commodities", currency: "USD", indices: [] },
];

const I = (symbol: string, name: string, market: MarketId, sector: string, basePrice: number, type: InstrumentType = "EQUITY"): Instrument => ({ symbol, name, market, sector, type, basePrice });

export const INSTRUMENTS: Instrument[] = [
  // United States
  I("AAPL", "Apple Inc.", "US", "Technology", 225), I("MSFT", "Microsoft Corp.", "US", "Technology", 430), I("NVDA", "NVIDIA Corp.", "US", "Technology", 180),
  I("GOOGL", "Alphabet Inc. Class A", "US", "Communication", 175), I("AMZN", "Amazon.com Inc.", "US", "Consumer", 205), I("META", "Meta Platforms Inc.", "US", "Communication", 600),
  I("TSLA", "Tesla Inc.", "US", "Consumer", 250), I("AVGO", "Broadcom Inc.", "US", "Technology", 215), I("AMD", "Advanced Micro Devices", "US", "Technology", 160),
  I("NFLX", "Netflix Inc.", "US", "Communication", 900), I("ORCL", "Oracle Corp.", "US", "Technology", 170), I("CRM", "Salesforce Inc.", "US", "Technology", 290),
  I("JPM", "JPMorgan Chase & Co.", "US", "Financials", 245), I("V", "Visa Inc.", "US", "Financials", 310), I("MA", "Mastercard Inc.", "US", "Financials", 510),
  I("BAC", "Bank of America Corp.", "US", "Financials", 42), I("WMT", "Walmart Inc.", "US", "Consumer", 95), I("COST", "Costco Wholesale Corp.", "US", "Consumer", 920),
  I("KO", "Coca-Cola Co.", "US", "Consumer", 63), I("PEP", "PepsiCo Inc.", "US", "Consumer", 150), I("DIS", "Walt Disney Co.", "US", "Communication", 110),
  I("NKE", "Nike Inc.", "US", "Consumer", 75), I("XOM", "Exxon Mobil Corp.", "US", "Energy", 115), I("CVX", "Chevron Corp.", "US", "Energy", 150),
  I("JNJ", "Johnson & Johnson", "US", "Healthcare", 155), I("UNH", "UnitedHealth Group", "US", "Healthcare", 510), I("LLY", "Eli Lilly and Co.", "US", "Healthcare", 790),
  I("PFE", "Pfizer Inc.", "US", "Healthcare", 27), I("BA", "Boeing Co.", "US", "Industrials", 180), I("CAT", "Caterpillar Inc.", "US", "Industrials", 380),
  I("GE", "GE Aerospace", "US", "Industrials", 200), I("UBER", "Uber Technologies", "US", "Industrials", 80), I("COIN", "Coinbase Global", "US", "Financials", 260),
  I("PLTR", "Palantir Technologies", "US", "Technology", 130), I("INTC", "Intel Corp.", "US", "Technology", 25),
  I("SPY", "SPDR S&P 500 ETF", "US", "ETF", 590, "ETF"), I("QQQ", "Invesco QQQ Trust", "US", "ETF", 520, "ETF"), I("GLD", "SPDR Gold Shares", "US", "ETF", 240, "ETF"),
  I("VOO", "Vanguard S&P 500 ETF", "US", "ETF", 540, "ETF"), I("VTI", "Vanguard Total Stock Market ETF", "US", "ETF", 290, "ETF"), I("IWM", "iShares Russell 2000 ETF", "US", "ETF", 225, "ETF"),
  I("EEM", "iShares MSCI Emerging Markets ETF", "US", "ETF", 45, "ETF"), I("TLT", "iShares 20+ Year Treasury Bond ETF", "US", "ETF", 90, "ETF"), I("XLE", "Energy Select Sector SPDR", "US", "ETF", 90, "ETF"),
  I("XLF", "Financial Select Sector SPDR", "US", "ETF", 48, "ETF"), I("SMH", "VanEck Semiconductor ETF", "US", "ETF", 250, "ETF"),
  // India (NSE)
  I("RELIANCE.NS", "Reliance Industries", "IN", "Energy", 1400), I("TCS.NS", "Tata Consultancy Services", "IN", "Technology", 3500), I("HDFCBANK.NS", "HDFC Bank", "IN", "Financials", 950),
  I("INFY.NS", "Infosys", "IN", "Technology", 1550), I("ICICIBANK.NS", "ICICI Bank", "IN", "Financials", 1400), I("HINDUNILVR.NS", "Hindustan Unilever", "IN", "Consumer", 2400),
  I("ITC.NS", "ITC Ltd.", "IN", "Consumer", 410), I("SBIN.NS", "State Bank of India", "IN", "Financials", 820), I("BHARTIARTL.NS", "Bharti Airtel", "IN", "Communication", 1900),
  I("LT.NS", "Larsen & Toubro", "IN", "Industrials", 3600), I("KOTAKBANK.NS", "Kotak Mahindra Bank", "IN", "Financials", 2100), I("AXISBANK.NS", "Axis Bank", "IN", "Financials", 1150),
  I("BAJFINANCE.NS", "Bajaj Finance", "IN", "Financials", 950), I("MARUTI.NS", "Maruti Suzuki", "IN", "Consumer", 12500), I("SUNPHARMA.NS", "Sun Pharmaceutical", "IN", "Healthcare", 1650),
  I("WIPRO.NS", "Wipro", "IN", "Technology", 250), I("TITAN.NS", "Titan Company", "IN", "Consumer", 3400), I("ADANIENT.NS", "Adani Enterprises", "IN", "Industrials", 2400),
  I("NIFTYBEES.NS", "Nippon India Nifty 50 BeES", "IN", "ETF", 280, "ETF"),
  // China A-shares
  I("600519.SS", "Kweichow Moutai", "CN", "Consumer", 1500), I("601398.SS", "ICBC", "CN", "Financials", 7), I("600036.SS", "China Merchants Bank", "CN", "Financials", 44),
  I("601318.SS", "Ping An Insurance", "CN", "Financials", 55), I("000858.SZ", "Wuliangye Yibin", "CN", "Consumer", 130), I("300750.SZ", "CATL", "CN", "Industrials", 260),
  I("002594.SZ", "BYD Co. (A)", "CN", "Consumer", 350), I("000333.SZ", "Midea Group", "CN", "Consumer", 75),
  // Hong Kong
  I("0700.HK", "Tencent Holdings", "HK", "Communication", 480), I("9988.HK", "Alibaba Group", "HK", "Consumer", 120), I("3690.HK", "Meituan", "HK", "Consumer", 130),
  I("1299.HK", "AIA Group", "HK", "Financials", 70), I("0005.HK", "HSBC Holdings", "HK", "Financials", 95), I("1810.HK", "Xiaomi", "HK", "Technology", 50),
  I("0941.HK", "China Mobile", "HK", "Communication", 85), I("9618.HK", "JD.com", "HK", "Consumer", 130),
  // Japan
  I("7203.T", "Toyota Motor", "JP", "Consumer", 2800), I("6758.T", "Sony Group", "JP", "Technology", 3500), I("9984.T", "SoftBank Group", "JP", "Communication", 12000),
  I("6861.T", "Keyence", "JP", "Technology", 60000), I("8306.T", "Mitsubishi UFJ", "JP", "Financials", 2000), I("7974.T", "Nintendo", "JP", "Communication", 11000),
  // United Kingdom
  I("SHEL.L", "Shell plc", "UK", "Energy", 26), I("AZN.L", "AstraZeneca", "UK", "Healthcare", 115), I("HSBA.L", "HSBC Holdings", "UK", "Financials", 9),
  I("ULVR.L", "Unilever", "UK", "Consumer", 47), I("BP.L", "BP plc", "UK", "Energy", 4), I("RIO.L", "Rio Tinto", "UK", "Materials", 48),
  // Europe
  I("ASML.AS", "ASML Holding", "EU", "Technology", 700), I("SAP.DE", "SAP SE", "EU", "Technology", 250), I("SIE.DE", "Siemens", "EU", "Industrials", 220),
  I("MC.PA", "LVMH", "EU", "Consumer", 600), I("OR.PA", "L'Oréal", "EU", "Consumer", 380), I("TTE.PA", "TotalEnergies", "EU", "Energy", 55),
  I("NESN.SW", "Nestlé", "EU", "Consumer", 80), I("NOVO-B.CO", "Novo Nordisk", "EU", "Healthcare", 400),
  // Canada, Australia, Korea
  I("SHOP.TO", "Shopify Inc.", "CA", "Technology", 160), I("RY.TO", "Royal Bank of Canada", "CA", "Financials", 180), I("TD.TO", "Toronto-Dominion Bank", "CA", "Financials", 90),
  I("ENB.TO", "Enbridge", "CA", "Energy", 60), I("BHP.AX", "BHP Group", "AU", "Materials", 42), I("CBA.AX", "Commonwealth Bank", "AU", "Financials", 170),
  I("CSL.AX", "CSL Ltd.", "AU", "Healthcare", 250), I("005930.KS", "Samsung Electronics", "KR", "Technology", 60000), I("000660.KS", "SK Hynix", "KR", "Technology", 200000),
  // Crypto
  I("BTC-USD", "Bitcoin", "CRYPTO", "Crypto", 100000, "CRYPTO"), I("ETH-USD", "Ethereum", "CRYPTO", "Crypto", 3500, "CRYPTO"), I("SOL-USD", "Solana", "CRYPTO", "Crypto", 180, "CRYPTO"),
  I("BNB-USD", "BNB", "CRYPTO", "Crypto", 650, "CRYPTO"), I("XRP-USD", "XRP", "CRYPTO", "Crypto", 2.4, "CRYPTO"), I("ADA-USD", "Cardano", "CRYPTO", "Crypto", 0.75, "CRYPTO"),
  I("DOGE-USD", "Dogecoin", "CRYPTO", "Crypto", 0.2, "CRYPTO"),
  // Forex
  I("EURUSD=X", "EUR / USD", "FX", "Forex", 1.08, "FX"), I("GBPUSD=X", "GBP / USD", "FX", "Forex", 1.3, "FX"), I("USDJPY=X", "USD / JPY", "FX", "Forex", 150, "FX"),
  I("USDINR=X", "USD / INR", "FX", "Forex", 88, "FX"), I("USDCNY=X", "USD / CNY", "FX", "Forex", 7.1, "FX"), I("AUDUSD=X", "AUD / USD", "FX", "Forex", 0.66, "FX"),
  I("USDCAD=X", "USD / CAD", "FX", "Forex", 1.38, "FX"),
  // Commodities (futures)
  I("GC=F", "Gold", "COMMODITY", "Metals", 2600, "FUTURE"), I("SI=F", "Silver", "COMMODITY", "Metals", 31, "FUTURE"), I("CL=F", "Crude Oil WTI", "COMMODITY", "Energy", 70, "FUTURE"),
  I("NG=F", "Natural Gas", "COMMODITY", "Energy", 3.2, "FUTURE"), I("HG=F", "Copper", "COMMODITY", "Metals", 4.5, "FUTURE"),
];

/** Approximate index levels, used only by the simulated fallback feed. */
const INDEX_LEVEL: Record<string, number> = {
  "^GSPC": 6500, "^IXIC": 21500, "^DJI": 45000, "^RUT": 2400, "^VIX": 16, "^NSEI": 25000, "^BSESN": 82000, "^NSEBANK": 56000,
  "000001.SS": 3800, "399001.SZ": 12500, "^HSI": 26000, "^N225": 45000, "^FTSE": 9300, "^GDAXI": 24000, "^FCHI": 7900,
  "^STOXX50E": 5500, "^GSPTSE": 29000, "^AXJO": 8800, "^KS11": 3500,
};

export const INDEX_INSTRUMENTS: Instrument[] = MARKETS.flatMap((m) =>
  m.indices.map((ix) => ({ symbol: ix.symbol, name: ix.name, market: m.id, sector: "Index", type: "INDEX" as const, basePrice: INDEX_LEVEL[ix.symbol] ?? 1000 })),
);

const BY_SYMBOL = new Map([...INSTRUMENTS, ...INDEX_INSTRUMENTS].map((i) => [i.symbol, i]));

export function findInstrument(symbol: string): Instrument | undefined {
  return BY_SYMBOL.get(symbol);
}

const SUFFIX_CURRENCY: [RegExp, string][] = [
  [/\.(NS|BO)$/, "INR"], [/\.(SS|SZ)$/, "CNY"], [/\.HK$/, "HKD"], [/\.T$/, "JPY"], [/\.L$/, "GBP"],
  [/\.(DE|PA|AS|MI|MC|BR|LS|HE|VI|F)$/, "EUR"], [/\.SW$/, "CHF"], [/\.CO$/, "DKK"], [/\.ST$/, "SEK"], [/\.OL$/, "NOK"],
  [/\.TO$/, "CAD"], [/\.AX$/, "AUD"], [/\.(KS|KQ)$/, "KRW"], [/\.SI$/, "SGD"],
];

const INDEX_CURRENCY: Record<string, string> = {
  "^NSEI": "INR", "^BSESN": "INR", "^NSEBANK": "INR", "^HSI": "HKD", "^N225": "JPY", "^FTSE": "GBP", "^GDAXI": "EUR", "^FCHI": "EUR",
  "^STOXX50E": "EUR", "^GSPTSE": "CAD", "^AXJO": "AUD", "^KS11": "KRW",
};

/** Best guess of an instrument's trading currency from its symbol, before live data confirms it. */
export function inferCurrency(symbol: string): string {
  if (INDEX_CURRENCY[symbol]) return INDEX_CURRENCY[symbol];
  const fx = symbol.match(/^([A-Z]{3})([A-Z]{3})=X$/);
  if (fx) return fx[2];
  for (const [re, cur] of SUFFIX_CURRENCY) if (re.test(symbol)) return cur;
  return "USD";
}

export function inferType(symbol: string): InstrumentType {
  const known = findInstrument(symbol);
  if (known) return known.type;
  if (symbol.startsWith("^")) return "INDEX";
  if (/=X$/.test(symbol)) return "FX";
  if (/=F$/.test(symbol)) return "FUTURE";
  if (/-USD$|-USDT$/.test(symbol)) return "CRYPTO";
  return "EQUITY";
}

export function inferMarket(symbol: string): MarketId {
  const known = findInstrument(symbol);
  if (known) return known.market;
  const type = inferType(symbol);
  if (type === "CRYPTO") return "CRYPTO";
  if (type === "FX") return "FX";
  if (type === "FUTURE") return "COMMODITY";
  const cur = inferCurrency(symbol);
  const byCur: Record<string, MarketId> = { INR: "IN", CNY: "CN", HKD: "HK", JPY: "JP", GBP: "UK", EUR: "EU", CAD: "CA", AUD: "AU", KRW: "KR" };
  return byCur[cur] ?? "US";
}

/** Fractional quantities are allowed for crypto, forex and commodities. Shares trade in whole units. */
export function allowsFractional(type: InstrumentType): boolean {
  return type === "CRYPTO" || type === "FX" || type === "FUTURE";
}

export function isTradable(type: InstrumentType): boolean {
  return type !== "INDEX";
}

/**
 * How late the free Yahoo feed is for this symbol, in minutes, per Yahoo's published exchange data
 * delays. US stocks, crypto and most forex are real-time; many other exchanges and CME futures
 * (gold, oil) are delayed. Used to label prices honestly rather than implying they are live.
 */
export function dataDelayMinutes(symbol: string): number {
  const s = symbol.toUpperCase();
  if (/=X$|-USD$|-USDT$/.test(s)) return 0;
  if (/=F$/.test(s)) return 10;
  if (s.startsWith("^")) {
    if (["^GSPC", "^IXIC", "^DJI", "^RUT", "^VIX"].includes(s)) return 0;
    return s === "^N225" ? 20 : 15;
  }
  const suffix = s.match(/\.([A-Z]{1,2})$/)?.[1];
  if (!suffix) return 0;
  if (["T", "AX", "KS", "KQ", "TW", "TWO"].includes(suffix)) return 20;
  return 15;
}
