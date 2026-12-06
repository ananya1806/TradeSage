"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Loader2, MessageCircle, RotateCcw, Send, Sparkles, X } from "lucide-react";

type Msg = { role: "user" | "assistant"; content: string };


/** Inline formatting: **bold** and [label](/internal-path). Nothing else, so no HTML ever reaches the page. */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\((\/[^)\s]*)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<strong key={i++} className="font-semibold text-ink">{m[1]}</strong>);
    else out.push(<Link key={i++} prefetch={false} href={m[3]} className="text-brand underline-offset-2 hover:underline">{m[2]}</Link>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  let ordered = false;
  const flush = () => {
    if (!list.length) return;
    const items = list.map((l, i) => <li key={i}>{inline(l)}</li>);
    blocks.push(ordered ? <ol key={blocks.length} className="ml-4 list-decimal space-y-1">{items}</ol> : <ul key={blocks.length} className="ml-4 list-disc space-y-1">{items}</ul>);
    list = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)/);
    const number = line.match(/^\s*\d+[.)]\s+(.*)/);
    if (bullet || number) {
      const isOrdered = !!number;
      if (list.length && ordered !== isOrdered) flush();
      ordered = isOrdered;
      list.push((bullet ?? number)![1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    const heading = line.match(/^#{1,4}\s+(.*)/);
    blocks.push(heading ? <p key={blocks.length} className="pt-1 font-semibold text-ink">{inline(heading[1])}</p> : <p key={blocks.length}>{inline(line)}</p>);
  }
  flush();
  return <div className="space-y-2 break-words">{blocks.map((b, i) => <Fragment key={i}>{b}</Fragment>)}</div>;
}

function suggestions(path: string): string[] {
  const sym = path.match(/^\/(?:stocks|chart|analyze)\/([^/?#]+)/)?.[1];
  const s = sym ? decodeURIComponent(sym).toUpperCase() : null;
  return [
    ...(s ? [`Is it a good time to buy ${s}?`, `What are the main risks for ${s}?`] : []),
    "How is my portfolio doing?",
    "A friend says invest in tech or fuel. Would hardware be better?",
    "Which sectors look strongest today?",
  ].slice(0, 4);
}

export function ChatBot({ userId }: { userId: string }) {
  const STORE = `ts.chat.v1.${userId}`;
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORE) ?? "[]") as Msg[];
      if (Array.isArray(saved)) setMsgs(saved.filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-30));
    } catch {
      /* start empty */
    }
  }, [STORE]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORE, JSON.stringify(msgs.slice(-30)));
    } catch {
      /* ignore */
    }
  }, [msgs, STORE]);

  useEffect(() => {
    if (open) bottom.current?.scrollIntoView({ block: "end" });
  }, [msgs, busy, open]);

  useEffect(() => {
    if (open) field.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    if (open) window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    const history = msgs.slice(-8);
    setMsgs((m) => [...m, { role: "user", content: message }]);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, page: path, history }) });
      const data = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
      setMsgs((m) => [...m, { role: "assistant", content: data.reply ?? data.error ?? "Something went wrong. Please try again." }]);
    } catch {
      setMsgs((m) => [...m, { role: "assistant", content: "I couldn't reach the server. Check your connection and try again." }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open TradeSage assistant"
          title="Ask TradeSage"
          className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 z-40 grid size-12 cursor-pointer place-items-center rounded-full bg-ink text-bg shadow-xl shadow-black/50 transition-transform hover:scale-105 active:scale-95 xl:bottom-6 xl:right-6"
        >
          <MessageCircle className="size-5" aria-hidden />
        </button>
      )}
      {open && (
        <section
          role="dialog"
          aria-label="TradeSage assistant"
          className="fixed inset-x-2 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-50 flex h-[min(620px,calc(100dvh-8rem))] flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-2xl shadow-black/70 sm:inset-x-auto sm:right-4 sm:w-[400px] xl:bottom-6 xl:right-6"
        >
          <header className="flex items-center gap-2 border-b border-line px-4 py-3">
            <span className="grid size-8 place-items-center rounded-lg bg-brand/15 text-brand"><Sparkles className="size-4" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-tight">TradeSage Assistant</p>
              <p className="text-[11px] leading-tight text-faint">Markets and your portfolio · not a financial advisor</p>
            </div>
            {msgs.length > 0 && (
              <button type="button" onClick={() => setMsgs([])} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Clear conversation" title="New conversation"><RotateCcw className="size-4" aria-hidden /></button>
            )}
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close assistant"><X className="size-4" aria-hidden /></button>
          </header>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm" aria-live="polite">
            {msgs.length === 0 && (
              <div className="space-y-3">
                <p className="text-muted">Ask about any stock, sector, crypto or forex pair, your portfolio, or how to use TradeSage. I can see live prices, charts, your holdings and the latest news.</p>
                <div className="flex flex-col gap-1.5">
                  {suggestions(path).map((q) => (
                    <button key={q} type="button" onClick={() => void send(q)} className="cursor-pointer rounded-xl border border-line px-3 py-2 text-left text-[13px] text-muted transition-colors hover:border-brand/40 hover:text-ink">{q}</button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={m.role === "user" ? "flex justify-end" : "flex"}>
                <div className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${m.role === "user" ? "bg-ink text-bg" : "bg-surface-2 text-muted"}`}>
                  {m.role === "user" ? m.content : <Markdown text={m.content} />}
                </div>
              </div>
            ))}
            {busy && <div className="flex"><div className="inline-flex items-center gap-2 rounded-2xl bg-surface-2 px-3.5 py-2.5 text-muted"><Loader2 className="size-4 animate-spin" aria-hidden /> Checking the market…</div></div>}
            <div ref={bottom} />
          </div>

          <form onSubmit={(e) => { e.preventDefault(); void send(input); }} className="border-t border-line p-3">
            <div className="flex items-end gap-2">
              <label className="sr-only" htmlFor="chat-input">Message</label>
              <textarea
                id="chat-input"
                ref={field}
                value={input}
                rows={1}
                maxLength={800}
                placeholder="Ask about a stock, sector or your portfolio"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                className="max-h-28 min-h-10 flex-1 resize-none rounded-xl border border-line-strong bg-surface-2 px-3 py-2 text-sm outline-none focus:border-brand/60"
              />
              <button disabled={busy || !input.trim()} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl bg-ink text-bg transition-opacity disabled:opacity-40" aria-label="Send message"><Send className="size-4" aria-hidden /></button>
            </div>
            <p className="mt-2 text-[10px] leading-snug text-faint">TradeSage is a simulator using virtual money. The assistant is not a financial advisor and can be wrong; you take your own risk.</p>
          </form>
        </section>
      )}
    </>
  );
}
