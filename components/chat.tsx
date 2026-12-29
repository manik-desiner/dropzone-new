"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, MessageSquare, Send, Trash2 } from "lucide-react";
import { listChat, removeChat, sendChat, type ChatRow } from "@/app/actions";

// How often the open chat checks for new messages from the squad.
const POLL_MS = 1500;

// "14:05" style clock time for a timestamp.
function clock(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime())
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "";
}

// Squad chat on Team Discussion (and in the Map Planner opened from a team):
// live messages between the members of the player's team. Hidden entirely
// when the player is logged out or not in a team (listChat returns null then).
export default function TeamChat({
  user,
  compact,
  startClosed,
  toggle = true,
}: {
  user: { id: string; name: string } | null;
  // Smaller message area, for the Map Planner.
  compact?: boolean;
  // Start with the messages collapsed (the header still shows the count and
  // new messages keep arriving while it is closed).
  startClosed?: boolean;
  // Show the Hide / Show pill in the header (off in the fullscreen panel so
  // the message box is always there).
  toggle?: boolean;
}) {
  const [open, setOpen] = useState(!startClosed);
  const uid = user?.id ?? "";
  // undefined = first load, null = no chat (logged out / no team).
  const [rows, setRows] = useState<ChatRow[] | null | undefined>(undefined);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [arm, setArm] = useState("");
  const [busy, setBusy] = useState(false);
  const armTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const listRef = useRef<HTMLDivElement>(null);
  // Stay pinned to the newest message unless the player scrolled up.
  const stick = useRef(true);
  // Messages sent from this screen that the server has not confirmed yet, and
  // whether a poll is already on its way (so slow answers never pile up).
  const outgoing = useRef<ChatRow[]>([]);
  const polling = useRef(false);

  // Server messages plus any still on their way, so a poll that lands before
  // sendChat answers cannot make a just-sent message flicker away.
  const withPending = (list: ChatRow[]) => {
    const extra = outgoing.current.filter((p) => !list.some((r) => r.id === p.id));
    return extra.length ? [...list, ...extra] : list;
  };

  const refresh = useCallback(async () => {
    if (polling.current) return;
    polling.current = true;
    try {
      const res = await listChat();
      setRows((prev) => {
        if (res === null) return null;
        const next = withPending(res);
        if (
          Array.isArray(prev) &&
          prev.length === next.length &&
          prev.every(
            (r, i) =>
              r.id === next[i].id &&
              r.body === next[i].body &&
              r.mine === next[i].mine,
          )
        )
          return prev;
        return next;
      });
    } catch {
      /* keep showing the last loaded messages */
    } finally {
      polling.current = false;
    }
  }, []);

  // Reset and start polling when the account changes. Keyed on the id only:
  // a new `user` object from a parent re-render must not wipe what is being
  // typed or hide the panel while it reloads.
  useEffect(() => {
    setRows(undefined);
    setText("");
    setError("");
    outgoing.current = [];
    stick.current = true;
    if (!uid) {
      setRows(null);
      return;
    }
    refresh();
    // Someone typing in the squad should appear on its own: poll while the
    // screen is visible, and refresh again whenever the tab comes back or
    // the squad changes (created, joined, left).
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, POLL_MS);
    const onFocus = () => refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("dz-team", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      clearTimeout(armTimer.current);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("dz-team", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, uid]);

  // Keep the newest message in view when one arrives.
  const last = rows && rows.length ? rows[rows.length - 1].id : "";
  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [last, rows === null]);

  // The message appears the moment Send is tapped (marked as sending) and is
  // swapped for the server's copy when that answers; if sending fails it is
  // taken back out and the text returns to the box.
  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    const temp: ChatRow = {
      id: "sending-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
      name: user?.name ?? "",
      body,
      at: new Date().toISOString(),
      mine: true,
    };
    outgoing.current = [...outgoing.current, temp];
    setText("");
    setError("");
    setSending(true);
    stick.current = true;
    setRows((prev) => {
      const base = Array.isArray(prev) ? prev : [];
      return [...base, temp];
    });
    try {
      const res = await sendChat(body);
      outgoing.current = outgoing.current.filter((p) => p.id !== temp.id);
      if (!res.ok) {
        setRows((prev) =>
          Array.isArray(prev) ? prev.filter((r) => r.id !== temp.id) : prev,
        );
        setText((cur) => cur || body);
        setError(res.error);
        return;
      }
      setRows((prev) => {
        const base = Array.isArray(prev) ? prev : [];
        return base.some((r) => r.id === res.row.id)
          ? base.filter((r) => r.id !== temp.id)
          : base.map((r) => (r.id === temp.id ? res.row : r));
      });
    } catch {
      outgoing.current = outgoing.current.filter((p) => p.id !== temp.id);
      setRows((prev) =>
        Array.isArray(prev) ? prev.filter((r) => r.id !== temp.id) : prev,
      );
      setText((cur) => cur || body);
      setError("Could not send the message. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  function remove(id: string) {
    // Two taps: the first one asks to confirm, the second deletes.
    if (arm !== id) {
      setArm(id);
      clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => setArm(""), 4000);
      return;
    }
    setArm("");
    setBusy(true);
    removeChat(id)
      .then((res) => {
        if (!res.ok) setError(res.error);
        return refresh();
      })
      .catch(() => setError("Could not delete that message."))
      .finally(() => setBusy(false));
  }

  // Hidden while logged out or when the player is not in a team. While the
  // first load is in flight the chat still renders (header + composer), so a
  // fullscreen chat panel never opens as an empty box.
  if (!uid || rows === null) return null;
  const loading = rows === undefined;
  const list = rows ?? [];

  return (
    <div
      className={"panel chatPanel" + (compact ? " compact" : "")}
      aria-label="Squad chat"
    >
      <div className="discussHead">
        <p className="toolHead">
          <MessageSquare size={16} /> Squad chat
          <span className="chatLive" title="Messages show up live">
            <i aria-hidden="true" /> Live
          </span>
        </p>
        <span className="squadActs">
          {!loading && (
            <span className="teamCount">
              {list.length} {list.length === 1 ? "message" : "messages"}
            </span>
          )}
          {toggle && startClosed !== undefined && (
            <button
              type="button"
              className="squadToggle"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? "Hide" : "Show"}
              <ChevronDown size={15} />
            </button>
          )}
        </span>
      </div>

      {open && !loading && list.length === 0 && (
        <p className="planNote chatEmpty">
          No messages yet. Say hi to your squad — everyone in the team sees
          this chat and new messages appear right away.
        </p>
      )}
      {open && list.length > 0 && (
        <div
          className="chatList"
          ref={listRef}
          role="log"
          aria-live="polite"
          aria-label="Squad messages"
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current =
              el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}
        >
          {list.map((m) => (
            <article
              key={m.id}
              className={"chatMsg" + (m.mine ? " mine" : "")}
            >
              {!m.mine && (
                <span className="postAvatar" aria-hidden="true">
                  {(m.name || "?").trim().charAt(0).toUpperCase() || "?"}
                </span>
              )}
              <div className="chatBubbleWrap">
                <p className="chatMeta">
                  <strong>{m.mine ? "You" : m.name}</strong>
                  <span title={new Date(m.at).toLocaleString()}>
                    {clock(m.at)}
                  </span>
                  {m.mine && !m.id.startsWith("sending-") && (
                    <button
                      type="button"
                      className={"postDel" + (arm === m.id ? " danger" : "")}
                      disabled={busy}
                      aria-label={
                        arm === m.id ? "Confirm delete" : "Delete message"
                      }
                      onClick={() => remove(m.id)}
                    >
                      {arm === m.id ? "Tap again" : <Trash2 size={14} />}
                    </button>
                  )}
                </p>
                <p className="chatBubble">{m.body}</p>
              </div>
            </article>
          ))}
        </div>
      )}

      {open && (
      <form
        className="chatComposer"
        onSubmit={(e) => {
          // The chat also lives inside the Map Planner's outer form: keep
          // Enter / Send from bubbling up and saving the plan instead.
          e.preventDefault();
          e.stopPropagation();
          send();
        }}
      >
        <input
          className="chatInput"
          name="message"
          placeholder="Message your squad…"
          aria-label="Chat message"
          autoComplete="off"
          maxLength={1000}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError("");
          }}
        />
        <button
          type="submit"
          className="primary chatSend"
          disabled={sending || !text.trim()}
        >
          <Send size={16} />
          {sending ? "Sending…" : "Send"}
        </button>
      </form>
      )}
      {open && error && (
        <p className="formError chatError" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
