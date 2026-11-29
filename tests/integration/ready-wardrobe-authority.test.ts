import { beforeEach, expect, test, vi } from "vitest";
import { getWardrobeAuthority, getWardrobeState, saveWardrobeOutfit } from "@/lib/wardrobe/access";

const mocks = vi.hoisted(() => ({ enabled: vi.fn(), auth: vi.fn(), legal: vi.fn(), identity: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("@/lib/account-legal-acceptance", () => ({ loadAccountLegalGateState: mocks.legal }));
vi.mock("@/lib/caster/server", () => ({ verifyCasterSessionIdentity: mocks.identity }));
vi.mock("@/lib/wardrobe/environment", () => ({ isReadyWardrobePilotEnabled: mocks.enabled }));
vi.mock("@/lib/supabase-admin", () => ({ createSupabaseAdminClient: () => ({
  rpc: (...args: unknown[]) => ({ abortSignal: () => mocks.rpc(...args) }),
}) }));

const actor = "user_SyntheticCaster";
const sessionId = "session-SyntheticCaster";
const item = "eyewear_smoked_aviators";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.enabled.mockReturnValue(true);
  mocks.auth.mockResolvedValue({ userId: actor, sessionId, sessionClaims: { metadata: { role: "player" } } });
  mocks.legal.mockResolvedValue({ status: "satisfied" });
  mocks.identity.mockResolvedValue({ status: "open", emailVerified: true, administrator: false });
});

test("requires legal acceptance and a fresh verified session before querying asset or outfit access", async () => {
  mocks.legal.mockResolvedValueOnce({ status: "required" });
  expect(await getWardrobeAuthority()).toEqual({ access: "locked", sessionId });
  mocks.identity.mockResolvedValueOnce({ status: "closed" });
  expect(await getWardrobeState()).toEqual({ access: "locked", sessionId, itemIds: [] });
  mocks.identity.mockResolvedValueOnce({ status: "open", emailVerified: false, administrator: true });
  expect(await getWardrobeAuthority()).toEqual({ access: "locked", sessionId });
  expect(mocks.rpc).not.toHaveBeenCalled();
});

test("never elevates a stale admin claim and queries using only the current Clerk account", async () => {
  mocks.auth.mockResolvedValue({ userId: actor, sessionId, sessionClaims: { metadata: { role: "admin" } } });
  mocks.rpc.mockResolvedValueOnce({ data: "locked", error: null });
  expect(await getWardrobeAuthority()).toEqual({ access: "locked", sessionId });
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("ready_wardrobe_access", { p_actor: actor, p_is_admin: false });
  mocks.identity.mockResolvedValueOnce({ status: "open", emailVerified: true, administrator: true });
  mocks.rpc.mockResolvedValueOnce({ data: "admin", error: null });
  expect(await getWardrobeAuthority()).toMatchObject({ access: "admin", actor, sessionId });
  expect(mocks.rpc).toHaveBeenLastCalledWith("ready_wardrobe_access", { p_actor: actor, p_is_admin: true });
});

test("suppresses stored selections when access is lost and submits writes through the rechecking RPC", async () => {
  const owned = { item_ids: [item], catalogue_item_ids: [item], dynamite_restore: null };
  mocks.rpc.mockResolvedValueOnce({ data: { access: "caster", outfit: owned }, error: null });
  expect(await getWardrobeState()).toEqual({ access: "caster", sessionId, itemIds: [item] });
  mocks.rpc.mockResolvedValueOnce({ data: { access: "locked", outfit: owned }, error: null });
  expect(await getWardrobeState()).toEqual({ access: "locked", sessionId, itemIds: [] });
  mocks.rpc.mockResolvedValueOnce({ data: { status: "locked" }, error: null });
  expect(await saveWardrobeOutfit({ access: "caster", sessionId, actor, isAdmin: false }, { itemIds: [item] }))
    .toEqual({ status: "locked" });
  expect(mocks.rpc).toHaveBeenLastCalledWith("ready_wardrobe_save_outfit", {
    p_actor: actor, p_is_admin: false, p_item_ids: [item], p_catalogue_item_ids: [item], p_dynamite_restore: null,
  });
});
