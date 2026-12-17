export const tone = (n: number) => (n > 0 ? "text-gain" : n < 0 ? "text-loss" : "text-muted");

export function timeAgo(date: Date | string | number): string {
  const ms = Date.now() - new Date(date).getTime();
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function formatDateTime(date: Date | string): string {
  // Rendered on the server (UTC on Lambda), so say which zone the time is in.
  return new Date(date).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" });
}
