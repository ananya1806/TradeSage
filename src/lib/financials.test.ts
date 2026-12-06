import { describe, expect, it } from "vitest";
import { computeRatios, parseTimeseries, type StatementPeriod } from "./market/financials";
import { parsePeers } from "./market/peers";
import { parseFilings } from "./market/sec";

const row = (asOfDate: string, raw: number) => ({ asOfDate, periodType: "12M", currencyCode: "USD", reportedValue: { raw, fmt: String(raw) } });

describe("parseTimeseries", () => {
  it("builds one row per date from Yahoo's per-item series", () => {
    const json = {
      timeseries: {
        result: [
          { meta: { type: ["annualTotalRevenue"] }, annualTotalRevenue: [row("2023-09-30", 383), row("2024-09-30", 391)] },
          { meta: { type: ["annualNetIncome"] }, annualNetIncome: [row("2023-09-30", 97), row("2024-09-30", 94), null] },
          { meta: { type: ["quarterlyTotalRevenue"] }, quarterlyTotalRevenue: [row("2024-12-31", 120)] },
          { meta: { type: ["annualEBITDA"] } },
        ],
      },
    };
    const { periods, currency } = parseTimeseries(json, "annual");
    expect(currency).toBe("USD");
    expect(periods.map((p) => p.date)).toEqual(["2023-09-30", "2024-09-30"]);
    expect(periods[1].values).toEqual({ TotalRevenue: 391, NetIncome: 94 });
    expect(parseTimeseries(json, "quarterly").periods).toHaveLength(1);
    expect(parseTimeseries({}, "annual").periods).toEqual([]);
  });
});

describe("computeRatios", () => {
  const p = (date: string, values: Record<string, number>): StatementPeriod => ({ date, values });
  const periods = [
    p("2022", { TotalRevenue: 100, GrossProfit: 40, OperatingIncome: 20, NetIncome: 10, StockholdersEquity: 50, TotalAssets: 200, TotalDebt: 25, CurrentAssets: 80, CurrentLiabilities: 40, InterestExpense: -5, FreeCashFlow: 12 }),
    p("2023", { TotalRevenue: 120, GrossProfit: 54, OperatingIncome: 30, NetIncome: 15, StockholdersEquity: 60, TotalAssets: 220, TotalDebt: 30, CurrentAssets: 90, CurrentLiabilities: 30, InterestExpense: -6, FreeCashFlow: 18 }),
  ];
  const get = (label: string) => computeRatios(periods).find((r) => r.label === label)!.values;
  it("computes growth, margins and balance-sheet ratios", () => {
    expect(get("Revenue growth")).toEqual([null, 0.2]);
    expect(get("Net income growth")[1]).toBeCloseTo(0.5);
    expect(get("Gross margin")[1]).toBeCloseTo(0.45);
    expect(get("Return on equity")[0]).toBeCloseTo(0.2);
    expect(get("Debt to equity")[1]).toBeCloseTo(0.5);
    expect(get("Current ratio")[1]).toBeCloseTo(3);
    expect(get("Interest cover")[1]).toBeCloseTo(5);
  });
  it("drops ratios it has no data for", () => {
    expect(computeRatios([p("2024", { TotalRevenue: 10 })]).map((r) => r.label)).toEqual([]);
  });
});

describe("peers and filings parsers", () => {
  it("keeps clean symbols and drops the company itself", () => {
    const json = { finance: { result: [{ recommendedSymbols: [{ symbol: "MSFT" }, { symbol: "AAPL" }, { symbol: "bad symbol!" }, { symbol: "GOOGL" }] }] } };
    expect(parsePeers(json, "AAPL")).toEqual(["MSFT", "GOOGL"]);
    expect(parsePeers({}, "AAPL")).toEqual([]);
  });
  it("builds SEC document links and skips noise forms", () => {
    const json = { filings: { recent: { form: ["10-K", "4", "8-K"], filingDate: ["2024-11-01", "2024-10-30", "2024-10-20"], accessionNumber: ["0000320193-24-000123", "x", "0000320193-24-000100"], primaryDocument: ["aapl-20240928.htm", "f4.xml", "a8k.htm"], primaryDocDescription: ["10-K", "", "Results"] } } };
    const f = parseFilings(json, 320193);
    expect(f).toHaveLength(2);
    expect(f[0].url).toBe("https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl-20240928.htm");
    expect(f[1].description).toBe("Results");
  });
});
