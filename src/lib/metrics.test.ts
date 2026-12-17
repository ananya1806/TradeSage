import { afterEach, describe, expect, it, vi } from "vitest";
import { emitMetric } from "./metrics";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("emitMetric", () => {
  it("writes a CloudWatch Embedded Metric Format line on Lambda", () => {
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "tradesage-dev-web");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    emitMetric("QuoteSharedHit", 2, { Route: "trade" });
    expect(log).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(log.mock.calls[0][0]));
    expect(line.QuoteSharedHit).toBe(2);
    expect(line.Route).toBe("trade");
    expect(line._aws.CloudWatchMetrics[0]).toEqual({
      Namespace: "TradeSage",
      Dimensions: [["Route"]],
      Metrics: [{ Name: "QuoteSharedHit", Unit: "Count" }],
    });
    expect(typeof line._aws.Timestamp).toBe("number");
  });

  it("counts one by default and allows no dimensions", () => {
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "tradesage-dev-web");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    emitMetric("QuoteLocalHit");
    const line = JSON.parse(String(log.mock.calls[0][0]));
    expect(line.QuoteLocalHit).toBe(1);
    expect(line._aws.CloudWatchMetrics[0].Dimensions).toEqual([[]]);
  });

  it("labels timings as milliseconds", () => {
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "tradesage-dev-trade");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    emitMetric("TradeLatencyMs", 190, {}, "Milliseconds");
    const line = JSON.parse(String(log.mock.calls[0][0]));
    expect(line._aws.CloudWatchMetrics[0].Metrics).toEqual([{ Name: "TradeLatencyMs", Unit: "Milliseconds" }]);
    expect(line.TradeLatencyMs).toBe(190);
  });

  it("does nothing outside Lambda", () => {
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "");
    vi.stubEnv("EMF_METRICS", "");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    emitMetric("QuoteSharedHit");
    expect(log).not.toHaveBeenCalled();
  });
});
