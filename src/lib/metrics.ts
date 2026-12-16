/**
 * Custom CloudWatch metrics through the Embedded Metric Format: on Lambda, one JSON line on
 * stdout becomes a metric, with no SDK call and no extra latency. Everywhere else (tests, local
 * development) this does nothing, so callers never need to check where they are running.
 */
const NAMESPACE = "TradeSage";

const enabled = () => !!process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.EMF_METRICS === "on";

export function emitMetric(name: string, value = 1, dimensions: Record<string, string> = {}): void {
  if (!enabled()) return;
  try {
    console.log(
      JSON.stringify({
        _aws: {
          Timestamp: Date.now(),
          CloudWatchMetrics: [{ Namespace: NAMESPACE, Dimensions: [Object.keys(dimensions)], Metrics: [{ Name: name, Unit: "Count" }] }],
        },
        ...dimensions,
        [name]: value,
      }),
    );
  } catch {
    // A metric must never break a request.
  }
}
