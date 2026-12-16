import type { Db } from "@/db";
import { getItem } from "@/db/dynamo";
import type { AlertRow, UserItem } from "@/db/rows";
import { emitMetric } from "./metrics";

export type SendEmail = (msg: { from: string; to: string; subject: string; text: string }) => Promise<void>;

async function sesSend(msg: Parameters<SendEmail>[0]): Promise<void> {
  const { SESv2Client, SendEmailCommand } = await import("@aws-sdk/client-sesv2");
  const g = globalThis as typeof globalThis & { __tradesageSes?: InstanceType<typeof SESv2Client> };
  g.__tradesageSes ??= new SESv2Client({ region: process.env.AWS_REGION ?? "us-east-1" });
  await g.__tradesageSes.send(
    new SendEmailCommand({
      FromEmailAddress: msg.from,
      Destination: { ToAddresses: [msg.to] },
      Content: { Simple: { Subject: { Data: msg.subject, Charset: "UTF-8" }, Body: { Text: { Data: msg.text, Charset: "UTF-8" } } } },
    }),
    { abortSignal: AbortSignal.timeout(10_000) },
  );
}

/** The email for a fired alert. Plain text, no tracking, nothing but the user's own alert. */
export function alertEmailContent(alert: Pick<AlertRow, "symbol" | "condition" | "price" | "note">, price: number, siteUrl?: string) {
  const subject = `TradeSage alert: ${alert.symbol} is ${alert.condition} ${alert.price}`;
  const lines = [
    `${alert.symbol} reached your alert.`,
    `Target: ${alert.condition} ${alert.price}`,
    `Latest price: ${price}`,
    ...(alert.note ? [`Your note: ${alert.note}`] : []),
    ...(siteUrl ? ["", `Open TradeSage: ${siteUrl}/alerts`] : []),
    "",
    "This is a virtual trading simulator. Educational use only, not financial advice.",
  ];
  return { subject, text: lines.join("\n") };
}

/**
 * Emails the owner of a fired alert. Never throws: a failed email must not undo the alert. With no
 * sender address configured (ALERT_FROM_EMAIL empty) it does nothing, so the in-app alert still works.
 */
export async function emailFiredAlert(db: Db, alert: AlertRow, price: number, send: SendEmail = sesSend): Promise<boolean> {
  const from = process.env.ALERT_FROM_EMAIL?.trim();
  if (!from) {
    emitMetric("AlertEmailSkipped");
    return false;
  }
  try {
    const user = await getItem<UserItem>(db, "users", { id: alert.userId });
    if (!user?.email || user.disabled) {
      emitMetric("AlertEmailSkipped");
      return false;
    }
    const { subject, text } = alertEmailContent(alert, price, process.env.SITE_URL);
    await send({ from, to: user.email, subject, text });
    emitMetric("AlertEmailSent");
    return true;
  } catch (e) {
    emitMetric("AlertEmailFailed");
    console.error("alert email failed", e instanceof Error ? e.name : e);
    return false;
  }
}
