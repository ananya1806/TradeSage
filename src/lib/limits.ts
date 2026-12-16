/** Platform limits. There are no paid plans: every account gets the same generous limits. */
export const LIMITS = {
  maxOpenPositions: 500,
  maxOpenOrders: 200,
  maxActiveAlerts: 200,
  maxWatchlist: 300,
  maxCustomIndicators: 50,
  /** Daily per-user caps on model calls, which keep Bedrock cost bounded. */
  aiPredictionsPerDay: 40,
  aiDraftsPerDay: 30,
  aiAnalysesPerDay: 30,
  aiChatPerDay: 120,
  maxTradeQuantity: 10_000_000,
} as const;
