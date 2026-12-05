// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MatchRoom from "@/components/MatchRoom";
import * as actions from "@/app/tournaments/room-actions";
import { getMatchRoomCopy } from "@/lib/i18n/match-room";
import { MATCH_ROOM_READ_ACKNOWLEDGED_EVENT } from "@/lib/match-room-unread-events";
import type { MatchRoom as Room, MatchRoomHistory, MatchRoomMessage } from "@/lib/match-room";

const authState = vi.hoisted(() => ({ getToken: vi.fn(), userId: "player", sessionId: "session" }));
const realtimeMock = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase-browser", () => ({ createAuthenticatedBrowserSupabaseClient: realtimeMock.createClient }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({
  ...authState, isLoaded: true, isSignedIn: true,
}) }));

vi.mock("@/app/tournaments/room-actions", () => ({
  resolveMatchRoom: vi.fn(),
  getMatchRoomHistory: vi.fn(),
  getMatchRoomEarlierHistory: vi.fn(),
  markMatchRoomRead: vi.fn(),
  sendMatchRoomMessage: vi.fn(),
  sendAdminMatchRoomMessage: vi.fn(),
}));

const id = (n: number) => `d19a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const copy = getMatchRoomCopy("en");
const participants = [{ registrationId: id(1), name: "Alpha" }, { registrationId: id(2), name: "Bravo" }];
const room = (overrides: Partial<Room> = {}): Room => ({
  id: id(100), matchId: id(300), roomRevision: 1, communicationGeneration: 1,
  activationVersionSnapshot: 1, playerOneRegistrationId: id(1), playerTwoRegistrationId: id(2),
  viewerRegistrationId: id(1), createdAt: "2026-09-19T00:00:00Z", closedAt: null,
  closureReason: null, writable: true, lastSequence: 1, lastReadSequence: 0, ...overrides,
});
const message = (sequence = 1, overrides: Partial<MatchRoomMessage> = {}): MatchRoomMessage => ({
  id: id(1000 + sequence), roomId: id(100), sequence, senderKind: "player",
  senderRegistrationId: id(2), body: `Message ${sequence}`, createdAt: "2026-09-19T00:00:00Z", ...overrides,
});
const page = (overrides: Partial<MatchRoomHistory> = {}): MatchRoomHistory => ({
  room: room(), messages: [message()], hasMore: false, nextAfterSequence: 1, ...overrides,
});
const ok = <T,>(data: T) => ({ ok: true as const, data });
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};
function enableRealtime() {
  let broadcast!: (input: { payload: unknown }) => void;
  const subscribed = deferred<void>();
  const channel = {
    teardown: vi.fn(),
    on: vi.fn().mockImplementation((_type, _filter, listener) => { broadcast = listener; return channel; }),
    subscribe: vi.fn().mockImplementation(() => {
      subscribed.resolve();
      return channel;
    }),
  };
  const client = {
    realtime: { setAuth: vi.fn().mockResolvedValue(undefined), disconnect: vi.fn().mockResolvedValue(undefined) },
    channel: vi.fn().mockReturnValue(channel), removeChannel: vi.fn().mockResolvedValue("ok"),
  };
  authState.getToken.mockResolvedValue("test-only-token");
  realtimeMock.createClient.mockReturnValue(client);
  return {
    subscribed: subscribed.promise,
    emit: () => broadcast({ payload: { roomId: id(100), communicationGeneration: 1 } }),
  };
}
const renderRoom = (props: Partial<React.ComponentProps<typeof MatchRoom>> = {}) =>
  render(<MatchRoom matchId={id(300)} participants={participants} {...props} />);
async function ready() { await screen.findByText("Message 1"); }
async function refresh() {
  await waitFor(() => expect(screen.getByRole("button", { name: copy.refresh })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: copy.refresh }));
}

const observedTails = new Map<Element, (visible: boolean) => void>();
let initialIntersection = true;
let outsideViewport = new WeakSet<Element>();
async function waitForTailObserver(log: HTMLElement) {
  // Message rendering can precede the passive observer effect. Dispatch the
  // synthetic intersection only after this specific tail is being observed.
  await waitFor(() => {
    const tail = log.querySelector("[data-match-room-tail]");
    expect(tail).not.toBeNull();
    expect(observedTails.get(tail!)).toEqual(expect.any(Function));
  });
}
function setTailVisible(log: HTMLElement, visible: boolean) {
  const tail = log.querySelector("[data-match-room-tail]")!;
  if (visible) outsideViewport.delete(tail);
  else outsideViewport.add(tail);
  observedTails.get(tail)!(visible);
}

beforeEach(() => {
  authState.getToken.mockResolvedValue(null);
  authState.userId = "player";
  authState.sessionId = "session";
  initialIntersection = true;
  observedTails.clear();
  outsideViewport = new WeakSet();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, outsideViewport.has(this) ? 1000 : 0, 300,
      this.hasAttribute("data-match-room-tail") ? 1 : 200);
  });
  vi.stubGlobal("IntersectionObserver", class {
    private targets: Element[] = [];
    constructor(private callback: IntersectionObserverCallback) {}
    observe(target: Element) {
      this.targets.push(target);
      const update = (visible: boolean) => this.callback([
        { target, isIntersecting: visible, intersectionRatio: visible ? 1 : 0 } as IntersectionObserverEntry,
      ], this as unknown as IntersectionObserver);
      observedTails.set(target, update);
      update(initialIntersection);
    }
    disconnect() { this.targets.forEach((target) => observedTails.delete(target)); }
  });
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  vi.mocked(actions.resolveMatchRoom).mockResolvedValue(ok({ room: room() }));
  vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page()));
  vi.mocked(actions.markMatchRoomRead).mockImplementation(async (input) =>
    ok({ roomId: input.roomId, lastReadSequence: input.throughSequence }));
  vi.mocked(actions.sendMatchRoomMessage).mockResolvedValue(ok({ message: message(2), duplicate: false }));
  vi.mocked(actions.sendAdminMatchRoomMessage).mockResolvedValue(ok({ message: message(2, { senderKind: "admin", senderRegistrationId: null }), duplicate: false }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Match Room", () => {
  it("keeps an invalidation received during an authoritative refresh and deduplicates the resulting messages", async () => {
    vi.useFakeTimers();
    const transport = enableRealtime();
    renderRoom(); await act(async () => {});
    await transport.subscribed;
    const waiting = deferred<Awaited<ReturnType<typeof actions.getMatchRoomHistory>>>();
    vi.mocked(actions.getMatchRoomHistory).mockReturnValueOnce(waiting.promise)
      .mockResolvedValue(ok(page({ room: room({ lastSequence: 3 }), messages: [message(2), message(3)], nextAfterSequence: 3 })));
    act(() => transport.emit());
    await act(async () => { await vi.advanceTimersByTimeAsync(80); });
    expect(actions.getMatchRoomHistory).toHaveBeenCalledTimes(2);
    act(() => { transport.emit(); transport.emit(); transport.emit(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(80); });
    expect(actions.getMatchRoomHistory).toHaveBeenCalledTimes(2);
    await act(async () => waiting.resolve(ok(page({ room: room({ lastSequence: 2 }), messages: [message(2)], nextAfterSequence: 2 }))));
    expect(actions.getMatchRoomHistory).toHaveBeenCalledTimes(3);
    expect(screen.getAllByText("Message 2")).toHaveLength(1);
    expect(screen.getAllByText("Message 3")).toHaveLength(1);
  });

  it("preserves an older-history reader's scroll and unread cursor after Realtime delivery", async () => {
    vi.useFakeTimers();
    const transport = enableRealtime();
    renderRoom(); await act(async () => {});
    await transport.subscribed;
    const log = screen.getByRole("log");
    Object.defineProperties(log, {
      scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 200 },
      scrollTop: { configurable: true, writable: true, value: 100 },
    });
    fireEvent.scroll(log);
    const reads = vi.mocked(actions.markMatchRoomRead).mock.calls.length;
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page({
      room: room({ lastSequence: 2, lastReadSequence: 1 }), messages: [message(2)], nextAfterSequence: 2,
    })));
    act(() => transport.emit());
    await act(async () => { await vi.advanceTimersByTimeAsync(80); });
    expect(screen.getByText("Message 2")).toBeInTheDocument();
    expect(log.scrollTop).toBe(100);
    expect(actions.markMatchRoomRead).toHaveBeenCalledTimes(reads);
    expect(screen.getByRole("button", { name: copy.newMessages })).toBeInTheDocument();
  });

  it("clears private transcript and draft immediately when the Clerk session changes", async () => {
    const view = renderRoom(); await ready();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Previous account draft" } });
    const waiting = deferred<Awaited<ReturnType<typeof actions.resolveMatchRoom>>>();
    vi.mocked(actions.resolveMatchRoom).mockReturnValueOnce(waiting.promise);
    authState.userId = "next-player"; authState.sessionId = "next-session";
    view.rerender(<MatchRoom matchId={id(300)} participants={participants} />);
    expect(screen.queryByText("Message 1")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await act(async () => waiting.resolve(ok({ room: null })));
  });

  it("invalidates private card attention only after a successful genuine read acknowledgment", async () => {
    const acknowledged = vi.fn();
    const pending = deferred<Awaited<ReturnType<typeof actions.markMatchRoomRead>>>();
    vi.mocked(actions.markMatchRoomRead).mockReturnValueOnce(pending.promise);
    window.addEventListener(MATCH_ROOM_READ_ACKNOWLEDGED_EVENT, acknowledged);
    try {
      renderRoom();
      await ready();
      await waitFor(() => expect(actions.markMatchRoomRead).toHaveBeenCalled());
      expect(acknowledged).not.toHaveBeenCalled();
      await act(async () => pending.resolve(ok({ roomId: id(100), lastReadSequence: 1 })));
      expect(acknowledged).toHaveBeenCalledTimes(1);
      expect(acknowledged.mock.calls[0][0].detail).toEqual({ matchId: id(300), roomId: id(100), lastReadSequence: 1 });
    } finally {
      window.removeEventListener(MATCH_ROOM_READ_ACKNOWLEDGED_EVENT, acknowledged);
    }
  });

  it("does not announce a failed room acknowledgment as a private card read", async () => {
    const acknowledged = vi.fn();
    vi.mocked(actions.markMatchRoomRead).mockResolvedValue({ ok: false, code: "unavailable" });
    window.addEventListener(MATCH_ROOM_READ_ACKNOWLEDGED_EVENT, acknowledged);
    try {
      renderRoom();
      await ready();
      await waitFor(() => expect(actions.markMatchRoomRead).toHaveBeenCalled());
      expect(acknowledged).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(MATCH_ROOM_READ_ACKNOWLEDGED_EVENT, acknowledged);
    }
  });

  it("loads the authorized operational log, fixed author label, disclosure and private read cursor", async () => {
    renderRoom();
    await ready();
    expect(screen.getByText("Bravo")).toBeInTheDocument();
    expect(screen.getByText(copy.privateNotice)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: copy.composerLabel })).toBeInTheDocument();
    await waitFor(() => expect(actions.markMatchRoomRead).toHaveBeenCalledWith({ roomId: id(100), throughSequence: 1 }));
    expect(screen.queryByText(id(2))).not.toBeInTheDocument();
  });

  it("renders no-room state without a broken composer or assistance footer", async () => {
    vi.mocked(actions.resolveMatchRoom).mockResolvedValue(ok({ room: null }));
    const footer = vi.fn();
    renderRoom({ footer });
    expect(await screen.findByText(copy.noRoom)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(actions.getMatchRoomHistory).not.toHaveBeenCalled();
    expect(footer).not.toHaveBeenCalled();
  });

  it("denies outsiders without fetching a transcript", async () => {
    vi.mocked(actions.resolveMatchRoom).mockResolvedValue({ ok: false, code: "forbidden" });
    renderRoom();
    expect(await screen.findByRole("alert")).toHaveTextContent(copy.errors.forbidden);
    expect(actions.getMatchRoomHistory).not.toHaveBeenCalled();
  });

  it("pins historical access and never resolves a replacement when denied", async () => {
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue({ ok: false, code: "forbidden" });
    renderRoom({ roomId: id(99) });
    await screen.findByRole("alert");
    expect(actions.resolveMatchRoom).not.toHaveBeenCalled();
    expect(actions.getMatchRoomHistory).toHaveBeenCalledWith({ roomId: id(99), afterSequence: 0, limit: 50 });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows original historical membership read-only without borrowing replacement labels", async () => {
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page({
      room: room({ writable: false, closedAt: "2026-09-19T01:00:00Z", closureReason: "lifecycle_changed" }),
    })));
    renderRoom({ roomId: id(100), participants: [{ registrationId: id(3), name: "Replacement" }] });
    await ready();
    expect(screen.getByText(copy.participant)).toBeInTheDocument();
    expect(screen.queryByText("Replacement")).not.toBeInTheDocument();
    expect(screen.getByText(copy.historical)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(actions.resolveMatchRoom).not.toHaveBeenCalled();
  });

  it("loads newest 50 rather than the oldest page in a current room", async () => {
    vi.mocked(actions.resolveMatchRoom).mockResolvedValue(ok({ room: room({ lastSequence: 120 }) }));
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page({
      room: room({ lastSequence: 120 }), messages: [message(120)], nextAfterSequence: 120,
    })));
    renderRoom();
    await screen.findByText("Message 120");
    expect(actions.getMatchRoomHistory).toHaveBeenCalledWith({ roomId: id(100), afterSequence: 70, limit: 50 });
    expect(screen.getByText(copy.historyNotice)).toBeInTheDocument();
  });

  it("keeps exact Unicode draft on failure and reuses its client ID on retry", async () => {
    vi.mocked(actions.sendMatchRoomMessage)
      .mockResolvedValueOnce({ ok: false, code: "unavailable" })
      .mockResolvedValueOnce(ok({ message: message(2), duplicate: true }));
    renderRoom();
    await ready();
    const draft = "  😀 ready\nsecond line  ";
    const textbox = screen.getByRole("textbox");
    fireEvent.change(textbox, { target: { value: draft } });
    fireEvent.click(screen.getByRole("button", { name: copy.send }));
    await screen.findByRole("button", { name: copy.retry });
    expect(textbox).toHaveValue(draft);
    fireEvent.click(screen.getByRole("button", { name: copy.retry }));
    await waitFor(() => expect(textbox).toHaveValue(""));
    const calls = vi.mocked(actions.sendMatchRoomMessage).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][0]).toEqual(calls[1][0]);
    expect(calls[0][0].body).toBe(draft);
    expect(calls[0][0].expectedRoomId).toBe(id(100));
  });

  it("validates blank and code-point limit without preventing multiline input", async () => {
    renderRoom();
    await ready();
    const textbox = screen.getByRole("textbox");
    const send = screen.getByRole("button", { name: copy.send });
    fireEvent.change(textbox, { target: { value: " \n\t" } });
    expect(send).toBeDisabled();
    fireEvent.change(textbox, { target: { value: "😀".repeat(1000) } });
    expect(send).toBeEnabled();
    fireEvent.keyDown(textbox, { key: "Enter" });
    expect(actions.sendMatchRoomMessage).not.toHaveBeenCalled();
    fireEvent.change(textbox, { target: { value: "😀".repeat(1001) } });
    expect(send).toBeDisabled();
  });

  it("renders message text without interpreting markup and distinguishes admins", async () => {
    const body = "<img src=x onerror=alert(1)>\n<script>bad()</script>";
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page({
      messages: [message(1, { senderKind: "admin", senderRegistrationId: null, body })],
    })));
    const { container } = renderRoom();
    expect(await screen.findByText(copy.adminLabel)).toBeInTheDocument();
    expect(container.querySelector("img, script")).toBeNull();
    expect(screen.getByRole("log").textContent).toContain(body);
  });

  it("uses admin command and reports the active-profile requirement", async () => {
    const { unmount } = renderRoom({ admin: true });
    await ready();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Admin direction" } });
    fireEvent.click(screen.getByRole("button", { name: copy.send }));
    await waitFor(() => expect(actions.sendAdminMatchRoomMessage).toHaveBeenCalledTimes(1));
    expect(actions.sendMatchRoomMessage).not.toHaveBeenCalled();
    unmount();
    vi.mocked(actions.resolveMatchRoom).mockResolvedValue({ ok: false, code: "forbidden" });
    renderRoom({ admin: true });
    expect(await screen.findByRole("alert")).toHaveTextContent(copy.adminProfileRequired);
  });

  it("keeps completed rooms read-only for players and admins", async () => {
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page({
      room: room({ writable: false, closedAt: "2026-09-19T01:00:00Z", closureReason: "match_completed" }),
    })));
    renderRoom({ admin: true });
    await ready();
    expect(screen.getByText(copy.readOnly)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("retains transcript and draft after a failed refresh", async () => {
    renderRoom();
    await ready();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Unsent draft" } });
    vi.mocked(actions.resolveMatchRoom).mockResolvedValue({ ok: false, code: "unavailable" });
    await refresh();
    await screen.findByRole("alert");
    expect(screen.getByText("Message 1")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("Unsent draft");
  });

  it("refreshes and retains localized disabled feedback when the switch closes the composer", async () => {
    renderRoom();
    await ready();
    vi.mocked(actions.sendMatchRoomMessage).mockResolvedValueOnce({ ok: false, code: "disabled" });
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page({ room: room({ writable: false }) })));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Unsent during shutdown" } });
    fireEvent.click(screen.getByRole("button", { name: copy.send }));
    await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(copy.errors.disabled);
    expect(screen.getByText("Message 1")).toBeInTheDocument();
    expect(actions.resolveMatchRoom).toHaveBeenCalledTimes(2);
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page()));
    await refresh();
    expect(await screen.findByRole("textbox")).toHaveValue("Unsent during shutdown");
    expect(screen.getByRole("button", { name: copy.send })).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("polls at 10 seconds, pauses hidden tabs, and refreshes on focus and reconnect", async () => {
    vi.useFakeTimers();
    renderRoom();
    await act(async () => {});
    expect(actions.resolveMatchRoom).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(10_000); });
    expect(actions.resolveMatchRoom).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    await act(async () => { vi.advanceTimersByTime(20_000); });
    expect(actions.resolveMatchRoom).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(actions.resolveMatchRoom).toHaveBeenCalledTimes(3);
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(actions.resolveMatchRoom).toHaveBeenCalledTimes(4);
  });

  it("does not pull a scrolled-up reader to new messages or acknowledge unseen messages", async () => {
    renderRoom();
    await ready();
    await waitFor(() => expect(actions.markMatchRoomRead).toHaveBeenCalledTimes(1));
    const log = screen.getByRole("log");
    Object.defineProperties(log, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 200 },
      scrollTop: { configurable: true, writable: true, value: 100 },
    });
    fireEvent.scroll(log);
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page({
      room: room({ lastSequence: 2, lastReadSequence: 1 }), messages: [message(2)], nextAfterSequence: 2,
    })));
    await refresh();
    await screen.findByText("Message 2");
    expect(log.scrollTop).toBe(100);
    expect(actions.markMatchRoomRead).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: copy.newMessages }));
    await waitFor(() => expect(actions.markMatchRoomRead).toHaveBeenLastCalledWith({ roomId: id(100), throughSequence: 2 }));
    expect(log.scrollTop).toBe(1000);
  });

  it("polls multiple mounted rooms while acknowledging only the room whose latest transcript is visible", async () => {
    vi.useFakeTimers();
    initialIntersection = false;
    const rooms = [room(), room({ id: id(101), matchId: id(301) })];
    vi.mocked(actions.resolveMatchRoom).mockImplementation(async ({ matchId }) =>
      ok({ room: rooms.find((entry) => entry.matchId === matchId)! }));
    vi.mocked(actions.getMatchRoomHistory).mockImplementation(async ({ roomId }) => ok(page({
      room: rooms.find((entry) => entry.id === roomId)!,
      messages: [message(1, { id: roomId, roomId, body: roomId })],
    })));
    render(<><MatchRoom matchId={id(300)} participants={participants} />
      <MatchRoom matchId={id(301)} participants={participants} /></>);
    await act(async () => {});
    const [first, second] = screen.getAllByRole("log");
    expect(actions.markMatchRoomRead).not.toHaveBeenCalled();
    await act(async () => { setTailVisible(first, true); });
    expect(actions.markMatchRoomRead).toHaveBeenCalledExactlyOnceWith({ roomId: id(100), throughSequence: 1 });
    await act(async () => { vi.advanceTimersByTime(10_000); });
    expect(actions.resolveMatchRoom).toHaveBeenCalledTimes(4);
    expect(actions.getMatchRoomHistory).toHaveBeenCalledTimes(4);
    expect(actions.markMatchRoomRead).toHaveBeenCalledTimes(1);
    await act(async () => { setTailVisible(first, false); setTailVisible(second, true); });
    expect(actions.markMatchRoomRead).toHaveBeenLastCalledWith({ roomId: id(101), throughSequence: 1 });
  });

  it.each(["hidden", "offline"])("does not acknowledge a visible tail while %s", async (state) => {
    initialIntersection = false;
    renderRoom();
    await ready();
    const log = screen.getByRole("log");
    await waitForTailObserver(log);
    if (state === "hidden") Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    else Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await act(async () => { setTailVisible(log, true); });
    expect(actions.markMatchRoomRead).not.toHaveBeenCalled();
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(actions.markMatchRoomRead).toHaveBeenCalledExactlyOnceWith({ roomId: id(100), throughSequence: 1 }));
  });

  it("rechecks current bounds when an observer has not yet reported the tail leaving the viewport", async () => {
    renderRoom();
    await ready();
    await waitFor(() => expect(actions.markMatchRoomRead).toHaveBeenCalledTimes(1));
    outsideViewport.add(screen.getByRole("log").querySelector("[data-match-room-tail]")!);
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page({
      room: room({ lastSequence: 2, lastReadSequence: 1 }), messages: [message(2)], nextAfterSequence: 2,
    })));
    await refresh();
    await screen.findByText("Message 2");
    expect(actions.markMatchRoomRead).toHaveBeenCalledTimes(1);
    await act(async () => { setTailVisible(screen.getByRole("log"), true); });
    await waitFor(() => expect(actions.markMatchRoomRead).toHaveBeenLastCalledWith({ roomId: id(100), throughSequence: 2 }));
  });

  it("fails closed for read acknowledgments if viewport observation is unavailable", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    renderRoom();
    await ready();
    await refresh();
    expect(actions.markMatchRoomRead).not.toHaveBeenCalled();
    expect(actions.getMatchRoomHistory).toHaveBeenCalledTimes(2);
  });

  it("ignores old asynchronous history after selecting another match", async () => {
    const waiting = deferred<Awaited<ReturnType<typeof actions.getMatchRoomHistory>>>();
    vi.mocked(actions.getMatchRoomHistory).mockReturnValueOnce(waiting.promise);
    const view = renderRoom();
    await waitFor(() => expect(actions.getMatchRoomHistory).toHaveBeenCalledTimes(1));
    vi.mocked(actions.resolveMatchRoom).mockResolvedValue(ok({ room: null }));
    view.rerender(<MatchRoom matchId={id(301)} participants={participants} />);
    await screen.findByText(copy.noRoom);
    await act(async () => { waiting.resolve(ok(page())); });
    expect(screen.queryByText("Message 1")).not.toBeInTheDocument();
  });

  it("discards the old transcript and draft before a replacement room history loads", async () => {
    renderRoom();
    await ready();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Old private draft" } });
    vi.mocked(actions.resolveMatchRoom).mockResolvedValue(ok({ room: room({ id: id(101), roomRevision: 2 }) }));
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue({ ok: false, code: "unavailable" });
    await refresh();
    await screen.findByRole("alert");
    expect(screen.queryByText("Message 1")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("ignores a stale send response after a lifecycle replacement", async () => {
    const waiting = deferred<Awaited<ReturnType<typeof actions.sendMatchRoomMessage>>>();
    vi.mocked(actions.sendMatchRoomMessage).mockReturnValue(waiting.promise);
    renderRoom();
    await ready();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Old room send" } });
    fireEvent.click(screen.getByRole("button", { name: copy.send }));
    vi.mocked(actions.resolveMatchRoom).mockResolvedValue(ok({ room: room({ id: id(101), roomRevision: 2, lastSequence: 0 }) }));
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValue(ok(page({
      room: room({ id: id(101), roomRevision: 2, lastSequence: 0 }), messages: [], nextAfterSequence: 0,
    })));
    await refresh();
    await screen.findByText(copy.empty);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "New room draft" } });
    await act(async () => { waiting.resolve(ok({ message: message(2), duplicate: false })); });
    expect(screen.getByRole("textbox")).toHaveValue("New room draft");
    expect(screen.queryByText("Message 2")).not.toBeInTheDocument();
  });
});

describe("Match Room earlier history", () => {
  const messages = (first: number, last: number) =>
    Array.from({ length: last - first + 1 }, (_, index) => message(first + index));
  const recent = () => page({
    room: room({ lastSequence: 120, lastReadSequence: 120 }),
    messages: messages(71, 120), nextAfterSequence: 120,
  });
  const earlier = (first = 21, last = 70, hasMore = true) => ({
    room: room({ lastSequence: 120, lastReadSequence: 120 }),
    messages: messages(first, last), hasMore, nextBeforeSequence: first,
  });
  async function openRecent() {
    vi.mocked(actions.resolveMatchRoom).mockResolvedValue(ok({ room: recent().room }));
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValueOnce(ok(recent()));
    const view = renderRoom();
    await screen.findByText("Message 120");
    return view;
  }
  function loadEarlier() {
    fireEvent.click(screen.getByRole("button", { name: copy.loadOlder }));
  }
  function sequences() {
    return Array.from(screen.getByRole("log").querySelectorAll("article p"))
      .map((element) => Number(element.textContent!.split(" ")[1]));
  }

  it("loads bounded chronological unique pages until the beginning without changing read state", async () => {
    await openRecent();
    vi.mocked(actions.getMatchRoomEarlierHistory)
      .mockResolvedValueOnce(ok(earlier()))
      .mockResolvedValueOnce(ok(earlier(1, 20, false)));
    loadEarlier();
    await screen.findByText("Message 21");
    loadEarlier();
    await screen.findByText("Message 1");
    expect(sequences()).toEqual(Array.from({ length: 120 }, (_, index) => index + 1));
    expect(screen.queryByRole("button", { name: copy.loadOlder })).not.toBeInTheDocument();
    expect(actions.getMatchRoomEarlierHistory).toHaveBeenNthCalledWith(1, { roomId: id(100), beforeSequence: 71, limit: 50 });
    expect(actions.getMatchRoomEarlierHistory).toHaveBeenNthCalledWith(2, { roomId: id(100), beforeSequence: 21, limit: 50 });
    expect(actions.markMatchRoomRead).not.toHaveBeenCalled();
  });

  it("preserves the visible message anchor when a page prepends", async () => {
    await openRecent();
    const log = screen.getByRole("log");
    const anchor = log.querySelector<HTMLElement>("article")!;
    Object.defineProperties(log, {
      scrollTop: { configurable: true, writable: true, value: 100 },
      scrollHeight: { configurable: true, value: 2000 },
      clientHeight: { configurable: true, value: 200 },
    });
    vi.spyOn(anchor, "getBoundingClientRect").mockImplementation(() => ({
      ...new DOMRect(), top: Array.from(log.querySelectorAll("article")).indexOf(anchor) * 20 - log.scrollTop,
    }));
    fireEvent.scroll(log);
    vi.mocked(actions.getMatchRoomEarlierHistory).mockResolvedValueOnce(ok(earlier()));
    loadEarlier();
    await screen.findByText("Message 21");
    expect(log.scrollTop).toBe(1100);
    expect(actions.markMatchRoomRead).not.toHaveBeenCalled();
  });

  it.each(["earlier first", "poll first"])("keeps both pages during concurrent refresh: %s", async (order) => {
    await openRecent();
    const older = deferred<Awaited<ReturnType<typeof actions.getMatchRoomEarlierHistory>>>();
    const poll = deferred<Awaited<ReturnType<typeof actions.getMatchRoomHistory>>>();
    vi.mocked(actions.getMatchRoomEarlierHistory).mockReturnValueOnce(older.promise);
    vi.mocked(actions.getMatchRoomHistory).mockReturnValueOnce(poll.promise);
    loadEarlier();
    await refresh();
    const newPage = page({
      room: room({ lastSequence: 121, lastReadSequence: 120 }), messages: [message(121)], nextAfterSequence: 121,
    });
    if (order === "earlier first") {
      await act(async () => { older.resolve(ok(earlier())); });
      await act(async () => { poll.resolve(ok(newPage)); });
    } else {
      await act(async () => { poll.resolve(ok(newPage)); });
      await act(async () => { older.resolve(ok(earlier())); });
    }
    expect(sequences()).toEqual(Array.from({ length: 101 }, (_, index) => index + 21));
    expect(actions.markMatchRoomRead).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: copy.newMessages })).toBeInTheDocument();
  });

  it("retains transcript, draft and earlier cursor on failure and retries the same page", async () => {
    await openRecent();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Unsent current draft" } });
    vi.mocked(actions.getMatchRoomEarlierHistory)
      .mockResolvedValueOnce({ ok: false, code: "unavailable" })
      .mockResolvedValueOnce(ok(earlier()));
    loadEarlier();
    expect(await screen.findByRole("alert")).toHaveTextContent(copy.historyLoadFailed);
    expect(screen.getByText("Message 120")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("Unsent current draft");
    loadEarlier();
    await screen.findByText("Message 21");
    const calls = vi.mocked(actions.getMatchRoomEarlierHistory).mock.calls;
    expect(calls[0][0]).toEqual(calls[1][0]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("ignores an earlier page after a lifecycle replacement", async () => {
    await openRecent();
    const older = deferred<Awaited<ReturnType<typeof actions.getMatchRoomEarlierHistory>>>();
    vi.mocked(actions.getMatchRoomEarlierHistory).mockReturnValueOnce(older.promise);
    loadEarlier();
    const replacement = room({ id: id(101), roomRevision: 2, lastSequence: 0 });
    vi.mocked(actions.resolveMatchRoom).mockResolvedValueOnce(ok({ room: replacement }));
    vi.mocked(actions.getMatchRoomHistory).mockResolvedValueOnce(ok(page({
      room: replacement, messages: [], nextAfterSequence: 0,
    })));
    await refresh();
    await screen.findByText(copy.empty);
    await act(async () => { older.resolve(ok(earlier())); });
    expect(screen.queryByText("Message 21")).not.toBeInTheDocument();
    expect(screen.queryByText("Message 120")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: copy.loadOlder })).not.toBeInTheDocument();
  });

  it("does not restore history from an in-flight poll after earlier-page authorization is denied", async () => {
    await openRecent();
    const older = deferred<Awaited<ReturnType<typeof actions.getMatchRoomEarlierHistory>>>();
    const poll = deferred<Awaited<ReturnType<typeof actions.getMatchRoomHistory>>>();
    vi.mocked(actions.getMatchRoomEarlierHistory).mockReturnValueOnce(older.promise);
    vi.mocked(actions.getMatchRoomHistory).mockReturnValueOnce(poll.promise);
    loadEarlier();
    await refresh();
    await act(async () => { older.resolve({ ok: false, code: "forbidden" }); });
    await act(async () => { poll.resolve(ok(recent())); });
    expect(screen.getByRole("alert")).toHaveTextContent(copy.errors.forbidden);
    expect(screen.queryByRole("log")).not.toBeInTheDocument();
  });

  it("uses only the pinned historical room when loading earlier messages", async () => {
    const closed = room({ lastSequence: 120, lastReadSequence: 120, writable: false,
      closedAt: "2026-09-19T02:00:00Z", closureReason: "lifecycle_changed" });
    vi.mocked(actions.getMatchRoomHistory)
      .mockResolvedValueOnce(ok(page({ room: closed, messages: messages(1, 50), hasMore: true, nextAfterSequence: 50 })))
      .mockResolvedValueOnce(ok({ ...recent(), room: closed }));
    vi.mocked(actions.getMatchRoomEarlierHistory).mockResolvedValueOnce(ok({ ...earlier(), room: closed }));
    renderRoom({ roomId: id(100) });
    await screen.findByText("Message 120");
    loadEarlier();
    await screen.findByText("Message 21");
    expect(actions.resolveMatchRoom).not.toHaveBeenCalled();
    expect(screen.getByText(copy.historical)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
});
