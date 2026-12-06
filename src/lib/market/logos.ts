/**
 * Where to find a company logo. Logos come from each company's own web domain through Google's
 * free favicon service (no key). Set NEXT_PUBLIC_LOGO_DEV_TOKEN to use logo.dev's sharper logos
 * instead (free tier, needs an attribution link). Anything without a logo falls back to a letter badge.
 */
export const LOGO_DOMAINS: Record<string, string> = {
  AAPL: "apple.com", MSFT: "microsoft.com", NVDA: "nvidia.com", GOOGL: "abc.xyz", AMZN: "amazon.com", META: "meta.com", TSLA: "tesla.com", AVGO: "broadcom.com", AMD: "amd.com", NFLX: "netflix.com",
  ORCL: "oracle.com", CRM: "salesforce.com", JPM: "jpmorganchase.com", V: "visa.com", MA: "mastercard.com", BAC: "bankofamerica.com", WMT: "walmart.com", COST: "costco.com", KO: "coca-colacompany.com",
  PEP: "pepsico.com", DIS: "thewaltdisneycompany.com", NKE: "nike.com", XOM: "exxonmobil.com", CVX: "chevron.com", JNJ: "jnj.com", UNH: "unitedhealthgroup.com", LLY: "lilly.com", PFE: "pfizer.com",
  BA: "boeing.com", CAT: "caterpillar.com", GE: "geaerospace.com", UBER: "uber.com", COIN: "coinbase.com", PLTR: "palantir.com", INTC: "intel.com",
  SPY: "ssga.com", QQQ: "invesco.com", GLD: "spdrgoldshares.com", VOO: "vanguard.com", VTI: "vanguard.com", IWM: "ishares.com", EEM: "ishares.com", TLT: "ishares.com", XLE: "ssga.com", XLF: "ssga.com", SMH: "vaneck.com",
  "RELIANCE.NS": "ril.com", "TCS.NS": "tcs.com", "HDFCBANK.NS": "hdfcbank.com", "INFY.NS": "infosys.com", "ICICIBANK.NS": "icicibank.com", "HINDUNILVR.NS": "hul.co.in", "ITC.NS": "itcportal.com",
  "SBIN.NS": "sbi.co.in", "BHARTIARTL.NS": "airtel.in", "LT.NS": "larsentoubro.com", "KOTAKBANK.NS": "kotak.com", "AXISBANK.NS": "axisbank.com", "BAJFINANCE.NS": "bajajfinserv.in", "MARUTI.NS": "marutisuzuki.com",
  "SUNPHARMA.NS": "sunpharma.com", "WIPRO.NS": "wipro.com", "TITAN.NS": "titancompany.in", "ADANIENT.NS": "adani.com", "NIFTYBEES.NS": "mf.nipponindiaim.com",
  "600519.SS": "moutaichina.com", "601398.SS": "icbc.com.cn", "600036.SS": "cmbchina.com", "601318.SS": "pingan.com", "000858.SZ": "wuliangye.com.cn", "300750.SZ": "catl.com", "002594.SZ": "byd.com", "000333.SZ": "midea.com",
  "0700.HK": "tencent.com", "9988.HK": "alibabagroup.com", "3690.HK": "meituan.com", "1299.HK": "aia.com", "0005.HK": "hsbc.com", "1810.HK": "mi.com", "0941.HK": "chinamobileltd.com", "9618.HK": "jd.com",
  "7203.T": "toyota.co.jp", "6758.T": "sony.com", "9984.T": "group.softbank", "6861.T": "keyence.com", "8306.T": "mufg.jp", "7974.T": "nintendo.com",
  "SHEL.L": "shell.com", "AZN.L": "astrazeneca.com", "HSBA.L": "hsbc.com", "ULVR.L": "unilever.com", "BP.L": "bp.com", "RIO.L": "riotinto.com", "ASML.AS": "asml.com", "SAP.DE": "sap.com", "SIE.DE": "siemens.com",
  "MC.PA": "lvmh.com", "OR.PA": "loreal.com", "TTE.PA": "totalenergies.com", "NESN.SW": "nestle.com", "NOVO-B.CO": "novonordisk.com", "SHOP.TO": "shopify.com", "RY.TO": "rbc.com", "TD.TO": "td.com", "ENB.TO": "enbridge.com",
  "BHP.AX": "bhp.com", "CBA.AX": "commbank.com.au", "CSL.AX": "csl.com", "005930.KS": "samsung.com", "000660.KS": "skhynix.com",
};

/** CoinCap hosts free coin icons by lower-case ticker, e.g. btc. */
const COIN = /^([A-Z0-9]{2,8})-(USD|USDT)$/;

export type LogoSource = { url: string; domain?: string } | null;

export function logoUrlFor(symbol: string, domain?: string | null): LogoSource {
  const s = symbol.toUpperCase();
  const coin = COIN.exec(s);
  if (coin) return { url: `https://assets.coincap.io/assets/icons/${coin[1].toLowerCase()}@2x.png` };
  const d = domain ?? LOGO_DOMAINS[s];
  if (!d || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d)) return null;
  const token = process.env.NEXT_PUBLIC_LOGO_DEV_TOKEN;
  return { domain: d, url: token ? `https://img.logo.dev/${d}?token=${encodeURIComponent(token)}&size=96&format=png` : `https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=128` };
}
