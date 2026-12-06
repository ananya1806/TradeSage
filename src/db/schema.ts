import {
  pgTable,
  text,
  integer,
  bigint,
  timestamp,
  uuid,
  primaryKey,
  index,
  jsonb,
  boolean,
  doublePrecision,
  numeric,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["user", "admin"] }).notNull().default("user"),
  tier: text("tier", { enum: ["free", "pro", "elite"] }).notNull().default("free"),
  disabled: boolean("disabled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
});

/** One trading wallet per user. Balances are integer minor units to avoid float drift. */
export const accounts = pgTable("accounts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  cashCents: bigint("cash_cents", { mode: "number" }).notNull().default(0),
  /** Account (settlement) currency. Cash, cost basis and P&L are all in this currency. */
  currency: text("currency").notNull().default("USD"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Append-only history of every change to a user's USD cash. */
export const cashLedger = pgTable(
  "cash_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", {
      enum: ["signup_grant", "admin_grant", "admin_refill", "admin_debit", "trade_buy", "trade_sell", "currency_grant", "fx_conversion"],
    }).notNull(),
    /** Signed change to USD cash, in cents. */
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    /** Cash balance after this entry, in cents. */
    balanceAfterCents: bigint("balance_after_cents", { mode: "number" }).notNull(),
    /** Currency of amountCents and balanceAfterCents (the account currency at the time). */
    currency: text("currency").notNull().default("USD"),
    /** For admin grants entered in another currency: that currency and amount (minor units). */
    originalCurrency: text("original_currency"),
    originalAmountCents: bigint("original_amount_cents", { mode: "number" }),
    note: text("note"),
    tradeId: uuid("trade_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cash_ledger_user_idx").on(t.userId, t.createdAt)],
);

export const positions = pgTable(
  "positions",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    quantity: numeric("quantity", { precision: 24, scale: 8, mode: "number" }).notNull(),
    /** Total cost of the open quantity, in account-currency minor units. */
    costBasisCents: bigint("cost_basis_cents", { mode: "number" }).notNull().default(0),
    /** Total cost of the open quantity in the instrument's own currency (major units). */
    costNative: doublePrecision("cost_native").notNull().default(0),
    /** The instrument's trading currency. */
    currency: text("currency").notNull().default("USD"),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.symbol] })],
);

export const trades = pgTable(
  "trades",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    side: text("side", { enum: ["buy", "sell"] }).notNull(),
    quantity: numeric("quantity", { precision: 24, scale: 8, mode: "number" }).notNull(),
    /** Fill price in the instrument's currency (major units). */
    price: doublePrecision("price").notNull().default(0),
    currency: text("currency").notNull().default("USD"),
    /** Account-currency units per 1 unit of the instrument currency at execution. */
    fxRate: doublePrecision("fx_rate").notNull().default(1),
    orderType: text("order_type", { enum: ["market", "limit", "stop"] }).notNull().default("market"),
    /** Total in account-currency minor units. */
    totalCents: bigint("total_cents", { mode: "number" }).notNull(),
    /** Realised profit or loss for sells, in cents. Zero for buys. */
    realizedPnlCents: bigint("realized_pnl_cents", { mode: "number" }).notNull().default(0),
    priceSource: text("price_source").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("trades_user_idx").on(t.userId, t.createdAt)],
);

export const watchlist = pgTable(
  "watchlist",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.symbol] })],
);

/** AI and quant predictions. Each one is resolved after its horizon passes. */
export const predictions = pgTable(
  "predictions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    direction: text("direction", { enum: ["up", "down", "flat"] }).notNull(),
    basePrice: doublePrecision("base_price").notNull().default(0),
    targetPrice: doublePrecision("target_price").notNull().default(0),
    resolvedPrice: doublePrecision("resolved_price"),
    confidence: doublePrecision("confidence").notNull(),
    horizonDays: integer("horizon_days").notNull(),
    rationale: text("rationale").notNull(),
    model: text("model").notNull(),
    resolveAt: timestamp("resolve_at", { withTimezone: true }).notNull(),
    outcome: text("outcome", { enum: ["hit", "miss"] }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("predictions_user_idx").on(t.userId, t.createdAt)],
);

export const activityLog = pgTable(
  "activity_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("activity_user_idx").on(t.userId, t.createdAt)],
);

/** Key-value platform settings editable by admins, e.g. the signup grant. */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Pending limit and stop orders. Filled by the matcher when the trigger price is crossed. */
export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    side: text("side", { enum: ["buy", "sell"] }).notNull(),
    /** "market" = queued market order (AMO) that fills at the next open. */
    type: text("type", { enum: ["market", "limit", "stop"] }).notNull(),
    quantity: numeric("quantity", { precision: 24, scale: 8, mode: "number" }).notNull(),
    /** Trigger price in the instrument's currency. */
    triggerPrice: doublePrecision("trigger_price").notNull(),
    currency: text("currency").notNull(),
    status: text("status", { enum: ["open", "filling", "filled", "cancelled", "rejected"] }).notNull().default("open"),
    /** Orders sharing a group are one-cancels-other (stop-loss + take-profit). */
    ocoGroup: uuid("oco_group"),
    tradeId: uuid("trade_id"),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [index("orders_user_idx").on(t.userId, t.createdAt), index("orders_open_symbol_idx").on(t.status, t.symbol)],
);

export const alerts = pgTable(
  "alerts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    condition: text("condition", { enum: ["above", "below"] }).notNull(),
    price: doublePrecision("price").notNull(),
    note: text("note"),
    status: text("status", { enum: ["active", "triggered", "cancelled"] }).notNull().default("active"),
    triggeredPrice: doublePrecision("triggered_price"),
    triggeredAt: timestamp("triggered_at", { withTimezone: true }),
    seen: boolean("seen").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("alerts_user_idx").on(t.userId, t.createdAt), index("alerts_active_symbol_idx").on(t.status, t.symbol)],
);

/** User-defined indicator formulas (safe expression language, never eval). */
export const customIndicators = pgTable(
  "custom_indicators",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    formula: text("formula").notNull(),
    placement: text("placement", { enum: ["overlay", "pane"] }).notNull().default("pane"),
    color: text("color").notNull().default("#5eead4"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("custom_indicators_user_idx").on(t.userId)],
);

/** Finished Market Time-Travel runs, scored on the server by replaying the submitted trades. */
export const scenarioResults = pgTable(
  "scenario_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scenario: text("scenario").notNull(),
    returnPct: doublePrecision("return_pct").notNull(),
    benchmarkPct: doublePrecision("benchmark_pct").notNull(),
    maxDrawdownPct: doublePrecision("max_drawdown_pct").notNull(),
    trades: integer("trades").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("scenario_results_rank_idx").on(t.scenario, t.returnPct), index("scenario_results_user_idx").on(t.userId)],
);

/** Login attempt log used for rate limiting. */
export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("login_attempts_key_idx").on(t.key, t.createdAt)],
);

export const schema = {
  users,
  accounts,
  cashLedger,
  positions,
  trades,
  watchlist,
  predictions,
  activityLog,
  settings,
  loginAttempts,
  orders,
  alerts,
  customIndicators,
  scenarioResults,
};
