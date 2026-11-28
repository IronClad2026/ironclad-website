// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  closure: vi.fn(),
  locale: vi.fn(),
  state: vi.fn(),
  save: vi.fn(),
  protect: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mocks.auth,
  clerkMiddleware: (callback: (auth: unknown, request: unknown) => unknown) =>
    (request: unknown, event: { auth: unknown }) => callback(event.auth, request),
}));
vi.mock("@clerk/nextjs", () => ({
  SignOutButton: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/lib/i18n/request", () => ({ getRequestLocale: mocks.locale }));
vi.mock("@/lib/public-gaming-profile-notice-server", () => ({
  loadPublicGamingProfileNotice: mocks.state,
  savePublicGamingProfileNotice: mocks.save,
}));
vi.mock("@/app/profile/delete-account-action", () => ({ deleteIronCladAccount: mocks.closure }));

import PublicProfileNoticePage from "@/app/account/public-profile-notice/page";
import { POST as save } from "@/app/api/account/public-profile-notice/route";
import { POST as close } from "@/app/api/account/close/route";
import proxy from "@/proxy";
import { SUPPORTED_LOCALES } from "@/lib/i18n/config";
import { getPublicGamingProfileNoticeCopy } from "@/lib/i18n/public-gaming-profile-notice";
import {
  ACCOUNT_CLOSE_PATH,
  ACCOUNT_CLOSE_SAVE_PATH,
  NOTICE_LAYOUT_HEADER,
  noticeReturnPath,
  PUBLIC_PROFILE_NOTICE_PATH,
  PUBLIC_PROFILE_NOTICE_SAVE_PATH,
  PUBLIC_PROFILE_NOTICE_VERSION,
  PUBLIC_PROFILE_TRANSITION_NOTICE_VERSION,
} from "@/lib/public-gaming-profile-notice";

const origin = "https://test.ironclad.invalid";
const identity = { userId: "user_fixtureOnly" };
const proxyHandler = proxy as unknown as (
  request: NextRequest,
  event: { auth: (() => Promise<typeof identity | { userId: null }>) & { protect: typeof mocks.protect } },
) => Promise<Response | undefined>;

const invokeProxy = (path: string, method = "GET", headers = {}) => proxyHandler(
  new NextRequest(origin + path, { method, headers: { [NOTICE_LAYOUT_HEADER]: "spoofed", ...headers } }),
  { auth: Object.assign(mocks.auth, { protect: mocks.protect }) },
);

function post(path: string, input: string | URLSearchParams, requestOrigin = origin) {
  return new Request(origin + path, {
    method: "POST",
    body: input,
    headers: { origin: requestOrigin, "content-type": "application/x-www-form-urlencoded" },
  });
}

function checked(returnTo = "/admin?section=inbox") {
  return new URLSearchParams({ noticeVersion: PUBLIC_PROFILE_NOTICE_VERSION, acknowledged: "yes", returnTo });
}

beforeEach(() => {
  vi.stubEnv("PATCH2_PUBLIC_PROFILE_NOTICE_ENABLED", "true");
  mocks.auth.mockResolvedValue(identity);
  mocks.locale.mockResolvedValue("en");
  mocks.state.mockResolvedValue({ status: "required", version: PUBLIC_PROFILE_NOTICE_VERSION });
  mocks.save.mockResolvedValue(true);
  mocks.protect.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("public gaming profile acknowledgement UI", () => {
  it.each(SUPPORTED_LOCALES)("renders the unticked required acknowledgement in %s", async (locale) => {
    mocks.locale.mockResolvedValue(locale);
    const copy = getPublicGamingProfileNoticeCopy(locale);
    const page = await PublicProfileNoticePage({ searchParams: Promise.resolve({ returnTo: "/dashboard" }) });
    render(page);
    const dialog = screen.getByRole("dialog", { name: copy.title });
    expect(dialog).toBeVisible();
    expect(screen.getByRole("heading", { name: copy.title })).toHaveFocus();
    expect(screen.getByText(copy.publicFields)).toBeVisible();
    expect(screen.getByText(copy.contact)).toBeVisible();
    expect(screen.getByText(copy.privateFields)).toBeVisible();
    expect(screen.getByRole("checkbox", { name: copy.checkbox })).toBeRequired();
    expect(screen.getByRole("checkbox", { name: copy.checkbox })).not.toBeChecked();
    expect(screen.getByRole("button", { name: copy.submit })).toBeVisible();
    expect(screen.getByRole("link", { name: copy.privacy })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: copy.support })).toHaveAttribute("href", "https://discord.com/channels/1440092095619662105/1440201093110960137");
    expect(screen.getByRole("link", { name: copy.closeAccount })).toHaveAttribute("href", ACCOUNT_CLOSE_PATH);
    expect(screen.getByRole("button", { name: copy.signOut })).toBeVisible();
  });

  it("shows retry and closure controls without offering a write during outage", async () => {
    mocks.state.mockResolvedValue({ status: "unavailable" });
    render(await PublicProfileNoticePage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Try again" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Close account" })).toBeVisible();
  });

  it.each(SUPPORTED_LOCALES)("renders the current transition copy and untouched checkbox in %s", async (locale) => {
    mocks.locale.mockResolvedValue(locale);
    mocks.state.mockResolvedValue({ status: "required", version: PUBLIC_PROFILE_TRANSITION_NOTICE_VERSION });
    const copy = getPublicGamingProfileNoticeCopy(locale, PUBLIC_PROFILE_TRANSITION_NOTICE_VERSION);
    render(await PublicProfileNoticePage({ searchParams: Promise.resolve({ returnTo: "/profile" }) }));
    expect(screen.getByText(copy.legacyVisibility!)).toBeVisible();
    const checkbox = screen.getByRole("checkbox", { name: copy.checkbox });
    expect(checkbox).toBeRequired();
    expect(checkbox).not.toBeChecked();
    expect(new FormData(checkbox.closest("form")!).get("noticeVersion")).toBe(PUBLIC_PROFILE_TRANSITION_NOTICE_VERSION);
  });
});

describe("acknowledgement form and closure escape", () => {
  it("uses the signed-in subject only and returns to the original same-site destination", async () => {
    const form = checked();
    form.set("subject", "user_wrong");
    const response = await save(post(PUBLIC_PROFILE_NOTICE_SAVE_PATH, form));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(origin + "/admin?section=inbox");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.save).toHaveBeenCalledWith(identity.userId, PUBLIC_PROFILE_NOTICE_VERSION);
  });

  it("uses the version acknowledged in the browser so the database can reject stale forms", async () => {
    const form = checked("/profile");
    form.set("noticeVersion", PUBLIC_PROFILE_TRANSITION_NOTICE_VERSION);
    const response = await save(post(PUBLIC_PROFILE_NOTICE_SAVE_PATH, form));
    expect(response.headers.get("location")).toBe(origin + "/profile");
    expect(mocks.save).toHaveBeenLastCalledWith(identity.userId, PUBLIC_PROFILE_TRANSITION_NOTICE_VERSION);

    mocks.save.mockResolvedValueOnce(false);
    const stale = await save(post(PUBLIC_PROFILE_NOTICE_SAVE_PATH, checked("/profile")));
    expect(stale.headers.get("location")).toContain("error=unavailable");
    expect(mocks.save).toHaveBeenLastCalledWith(identity.userId, PUBLIC_PROFILE_NOTICE_VERSION);
  });

  it.each(["unchecked", "duplicate", "stale"] as const)("rejects %s submissions before writing", async (type) => {
    const form = checked();
    if (type === "unchecked") form.delete("acknowledged");
    if (type === "duplicate") form.append("acknowledged", "yes");
    if (type === "stale") form.set("noticeVersion", "old");
    const response = await save(post(PUBLIC_PROFILE_NOTICE_SAVE_PATH, form));
    expect(response.headers.get("location")).toContain("error=required");
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("keeps the original destination after a failed save", async () => {
    mocks.save.mockResolvedValue(false);
    const response = await save(post(PUBLIC_PROFILE_NOTICE_SAVE_PATH, checked("/dashboard")));
    const redirect = new URL(response.headers.get("location")!);
    expect(redirect.pathname).toBe(PUBLIC_PROFILE_NOTICE_PATH);
    expect(redirect.searchParams.get("returnTo")).toBe("/dashboard");
    expect(redirect.searchParams.get("error")).toBe("unavailable");
  });

  it("requires origin and authentication for both submissions", async () => {
    for (const [path, action] of [[PUBLIC_PROFILE_NOTICE_SAVE_PATH, save], [ACCOUNT_CLOSE_SAVE_PATH, close]] as const) {
      expect((await action(post(path, checked(), "https://invalid.example"))).status).toBe(403);
      mocks.auth.mockResolvedValueOnce({ userId: null });
      expect((await action(post(path, checked()))).headers.get("location")).toBe(origin + "/sign-in");
    }
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.closure).not.toHaveBeenCalled();
  });

  it("uses existing closure authority only after one explicit confirmation and keeps safe redirect", async () => {
    mocks.closure.mockResolvedValue({ status: "success" });
    const duplicate = new URLSearchParams([["confirmation", "DELETE"], ["confirmation", "DELETE"]]);
    expect((await close(post(ACCOUNT_CLOSE_SAVE_PATH, duplicate))).headers.get("location")).toContain("confirmation-invalid");
    expect(mocks.closure).not.toHaveBeenCalled();
    const response = await close(post(ACCOUNT_CLOSE_SAVE_PATH, new URLSearchParams({ confirmation: "DELETE" })));
    expect(response.headers.get("location")).toBe(origin + "/");
    expect(mocks.closure).toHaveBeenCalledTimes(1);
  });
});

describe("live-site request boundary using simulated Clerk authority", () => {
  it.each(["/dashboard", "/tournaments?tab=matches", "/api/notifications/click?notificationId=abc"])(
    "preserves the intended route while interrupting %s",
    async (path) => {
      const response = await invokeProxy(path);
      const redirect = new URL(response!.headers.get("location")!);
      expect(response!.status).toBe(303);
      expect(redirect.pathname).toBe(PUBLIC_PROFILE_NOTICE_PATH);
      expect(redirect.searchParams.get("returnTo")).toBe(path);
    },
  );

  it("leaves signed-out public pages accessible without querying the notice", async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    const response = await invokeProxy("/players");
    expect(response?.headers.get("x-middleware-next")).toBe("1");
    expect(response?.headers.get("x-middleware-request-" + NOTICE_LAYOUT_HEADER)).toBeNull();
    expect(mocks.state).not.toHaveBeenCalled();
  });

  it.each(["/privacy", "/rules/public-gaming-profile", "/documents-rules-ppa/ironclad-privacy-policy-v1.2.pdf"])(
    "allows the pending account to read %s without exempting mutations",
    async (path) => {
      const response = await invokeProxy(path);
      expect(response?.headers.get("x-middleware-request-" + NOTICE_LAYOUT_HEADER)).toBe("public-document");
      expect((await invokeProxy(path, "POST"))?.status).toBe(403);
    },
  );

  it("keeps separate account routes available and blocks unrelated private API or action calls", async () => {
    expect((await invokeProxy(ACCOUNT_CLOSE_PATH))?.headers.get("x-middleware-request-" + NOTICE_LAYOUT_HEADER)).toBe("account-access");
    expect((await invokeProxy(PUBLIC_PROFILE_NOTICE_SAVE_PATH, "POST"))?.headers.get("x-middleware-next")).toBe("1");
    expect((await invokeProxy(ACCOUNT_CLOSE_SAVE_PATH, "POST"))?.headers.get("x-middleware-next")).toBe("1");
    expect((await invokeProxy(PUBLIC_PROFILE_NOTICE_PATH, "POST"))?.status).toBe(403);
    expect((await invokeProxy("/api/match-proofs/example"))?.status).toBe(403);
    expect((await invokeProxy("/tournaments", "POST"))?.status).toBe(403);
  });

  it("keeps the independent Wardrobe routes available without extending the competitive notice exception", async () => {
    for (const [key, value] of Object.entries({
      VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "staging",
      NEXT_PUBLIC_SUPABASE_URL: "https://zzbnneprhjicmajpjkdg.supabase.co",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_example", CLERK_SECRET_KEY: "sk_test_example",
    })) vi.stubEnv(key, value);
    for (const [path, method] of [
      ["/profile/ready", "GET"], ["/api/ready/wardrobe", "POST"],
      ["/api/ready/wardrobe/assets/tankers_crown/wearable.glb", "GET"],
    ]) {
      const response = await invokeProxy(path, method);
      expect(response?.headers.get("x-middleware-next")).toBe("1");
      expect(response?.headers.get("cache-control")).toContain("no-store");
    }
    expect((await invokeProxy("/dashboard"))?.status).toBe(303);
    expect((await invokeProxy("/api/match-proofs/example"))?.status).toBe(403);
    expect((await invokeProxy("/api/ready/wardrobe", "POST", { "next-action": "unexpected" }))?.status).toBe(403);
    mocks.state.mockResolvedValueOnce({ status: "unavailable" });
    expect((await invokeProxy("/api/ready/wardrobe", "GET"))?.status).toBe(503);
  });

  it("returns private 404 for disabled Wardrobe routes before Clerk can redirect", async () => {
    vi.stubEnv("READY_WARDROBE_PILOT_DISABLED", "true");
    for (const [path, method] of [
      ["/profile/ready", "GET"], ["/api/ready/wardrobe", "POST"],
      ["/api/ready/wardrobe/assets/tankers_crown/wearable.glb", "HEAD"],
    ]) {
      const response = await invokeProxy(path, method);
      expect(response?.status).toBe(404);
      expect(response?.headers.get("cache-control")).toBe("private, no-store");
    }
    expect((await invokeProxy("/profile/ready", "POST", { "next-action": "unexpected" }))?.status).toBe(403);
  });

  it.each(["satisfied", "inactive"])("keeps protected navigation working when %s", async (state) => {
    mocks.state.mockResolvedValue({ status: state, version: PUBLIC_PROFILE_NOTICE_VERSION });
    const response = await invokeProxy("/dashboard");
    expect(response?.headers.get("x-middleware-next")).toBe("1");
    expect(response?.headers.get("x-middleware-request-" + NOTICE_LAYOUT_HEADER)).toBeNull();
  });

  it("requires a fresh acknowledgement when the transition version is pending", async () => {
    mocks.state.mockResolvedValue({ status: "required", version: PUBLIC_PROFILE_TRANSITION_NOTICE_VERSION });
    expect((await invokeProxy("/profile", "POST"))?.status).toBe(403);
    expect((await invokeProxy("/profile"))?.headers.get("location")).toContain(PUBLIC_PROFILE_NOTICE_PATH);
  });

  it.each(["//evil.invalid", "/\\evil.invalid", "/%2Fevil.invalid", "/account/public-profile-notice", "/api/account/close", "/sign-in"])(
    "rejects unsafe destination %s",
    (target) => expect(noticeReturnPath(target)).toBe("/"),
  );
});
