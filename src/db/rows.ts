/**
 * Row shapes the app works with. They match the old Postgres rows, so pages and components did
 * not change when the data moved to DynamoDB. Timestamps are Dates here and ISO strings in storage.
 */

export type UserRow = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: "user" | "admin";
  tier: "free" | "pro" | "elite";
  disabled: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
  /** Wallet, stored on the same item. Absent until the wallet is created. */
  cashCents?: number;
  currency?: string;
};

/** Raw user item, including the wallet bookkeeping that the app never shows. */
export type UserItem = Omit<UserRow, "createdAt" | "lastLoginAt"> & {
  createdAt: string;
  lastLoginAt: string | null;
  cashCents?: number;
  currency?: string;
  /** Bumped by every wallet change; writes are conditional on it (optimistic locking). */
  version?: number;
  positionCount?: number;
  tradeCount?: number;
  /** When the current currency period began (last conversion). */
  currencyEpoch?: string | null;
  updatedAt?: string;
};

export type LedgerKind = "signup_grant" | "admin_grant" | "admin_refill" | "admin_debit" | "trade_buy" | "trade_sell" | "currency_grant" | "fx_conversion";

export type LedgerRow = {
  id: string;
  userId: string;
  kind: LedgerKind;
  amountCents: number;
  balanceAfterCents: number;
  currency: string;
  originalCurrency: string | null;
  originalAmountCents: number | null;
  note: string | null;
  tradeId: string | null;
  createdAt: Date;
};

export type PositionRow = {
  userId: string;
  symbol: string;
  quantity: number;
  costBasisCents: number;
  costNative: number;
  currency: string;
  openedAt: Date;
};

export type TradeRow = {
  id: string;
  userId: string;
  symbol: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  currency: string;
  fxRate: number;
  orderType: "market" | "limit" | "stop";
  totalCents: number;
  realizedPnlCents: number;
  priceSource: string;
  createdAt: Date;
};

export type WatchRow = { userId: string; symbol: string; createdAt: Date };

export type PredictionRow = {
  id: string;
  userId: string;
  symbol: string;
  direction: "up" | "down" | "flat";
  basePrice: number;
  targetPrice: number;
  resolvedPrice: number | null;
  confidence: number;
  horizonDays: number;
  rationale: string;
  model: string;
  resolveAt: Date;
  outcome: "hit" | "miss" | null;
  createdAt: Date;
};

export type ActivityRow = {
  id: string;
  userId: string | null;
  actorId: string | null;
  action: string;
  detail: Record<string, unknown>;
  createdAt: Date;
};

export type OrderRow = {
  id: string;
  userId: string;
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit" | "stop";
  quantity: number;
  triggerPrice: number;
  currency: string;
  status: "open" | "filling" | "filled" | "cancelled" | "rejected";
  ocoGroup: string | null;
  tradeId: string | null;
  reason: string | null;
  createdAt: Date;
  closedAt: Date | null;
};

export type AlertRow = {
  id: string;
  userId: string;
  symbol: string;
  condition: "above" | "below";
  price: number;
  note: string | null;
  status: "active" | "triggered" | "cancelled";
  triggeredPrice: number | null;
  triggeredAt: Date | null;
  seen: boolean;
  createdAt: Date;
};

export type IndicatorRow = {
  id: string;
  userId: string;
  name: string;
  formula: string;
  placement: "overlay" | "pane";
  color: string;
  createdAt: Date;
};

export type ScenarioResultRow = {
  id: string;
  userId: string;
  scenario: string;
  returnPct: number;
  benchmarkPct: number;
  maxDrawdownPct: number;
  trades: number;
  createdAt: Date;
};
