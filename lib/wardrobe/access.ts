import "server-only";

import { auth } from "@clerk/nextjs/server";
import { loadAccountLegalGateState } from "@/lib/account-legal-acceptance";
import { verifyCasterSessionIdentity } from "@/lib/caster/server";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { emptyWardrobe, parseWardrobeOutfit, parseWardrobeSelection, pilotWardrobeItems, type WardrobeSelection, type WardrobeState } from "./catalogue";
import { isReadyWardrobePilotEnabled } from "./environment";

type WardrobeIdentity = { sessionId: string; actor: string; isAdmin: boolean };
type WardrobeAuthority =
  | { access: "locked"; sessionId: string | null }
  | ({ access: "admin" | "caster" } & WardrobeIdentity);

async function loadWardrobeIdentity(): Promise<WardrobeIdentity | { sessionId: string | null }> {
  let sessionId: string | null = null;
  if (!isReadyWardrobePilotEnabled()) return { sessionId };
  try {
    const session = await auth();
    sessionId = session.sessionId;
    if (!session.userId || !sessionId) return { sessionId };
    const [legal, identity] = await Promise.all([
      loadAccountLegalGateState(),
      verifyCasterSessionIdentity(session.userId, sessionId),
    ]);
    if (legal.status !== "satisfied" || identity.status !== "open" || !identity.emailVerified) return { sessionId };
    const role = (session.sessionClaims?.metadata as { role?: unknown } | undefined)?.role;
    return { sessionId, actor: session.userId, isAdmin: identity.administrator && role === "admin" };
  } catch {
    return { sessionId };
  }
}

export async function getWardrobeAuthority(): Promise<WardrobeAuthority> {
  const identity = await loadWardrobeIdentity();
  if ("actor" in identity) {
    try {
      const { data, error } = await createSupabaseAdminClient().rpc("ready_wardrobe_access", {
        p_actor: identity.actor,
        p_is_admin: identity.isAdmin,
      }).abortSignal(AbortSignal.timeout(4000));
      if (!error && (data === "caster" || data === "admin")) return { ...identity, access: data };
    } catch {
      // Keep protected assets inaccessible when the database cannot verify access.
    }
  }
  return { access: "locked", sessionId: identity.sessionId };
}

export async function saveWardrobeOutfit(authority: Exclude<WardrobeAuthority, { access: "locked" }>, outfit: WardrobeSelection) {
  const { data, error } = await createSupabaseAdminClient().rpc("ready_wardrobe_save_outfit", {
    p_actor: authority.actor,
    p_is_admin: authority.isAdmin,
    p_item_ids: pilotWardrobeItems(outfit.itemIds),
    p_catalogue_item_ids: outfit.itemIds,
    p_dynamite_restore: outfit.dynamiteRestore ?? null,
  }).abortSignal(AbortSignal.timeout(4000));
  if (error) throw new Error("Could not save the Ready wardrobe.");
  return data as { status: "ok"; access: "admin" | "caster" } | { status: "locked" | "invalid" } | null;
}

export async function getWardrobeState(): Promise<WardrobeState> {
  const identity = await loadWardrobeIdentity();
  const { sessionId } = identity;
  if (!("actor" in identity)) return { ...emptyWardrobe, sessionId };
  const { data, error } = await createSupabaseAdminClient().rpc("ready_wardrobe_get_outfit", {
    p_actor: identity.actor,
    p_is_admin: identity.isAdmin,
  }).abortSignal(AbortSignal.timeout(4000));
  if (error) throw new Error("Could not load the saved Ready wardrobe.");
  const access = data?.access;
  if (access !== "admin" && access !== "caster") return { ...emptyWardrobe, sessionId };
  const outfit = data.outfit;
  const pilot = parseWardrobeSelection(outfit?.item_ids) ?? [];
  const saved = parseWardrobeOutfit(outfit?.catalogue_item_ids, outfit?.dynamite_restore);
  if (!saved) return { access, sessionId, itemIds: pilot };
  const projected = pilotWardrobeItems(saved.itemIds);
  if (projected.length === pilot.length && projected.every(id => pilot.includes(id))) {
    return { access, sessionId, ...saved };
  }
  // A previous build may have saved its three-item projection after a rollback.
  const replacesEyes = pilot.includes("eyewear_smoked_aviators");
  const replacesMouth = pilot.includes("mouth_cigarette");
  const active = saved.itemIds.filter(id => !projected.includes(id) &&
    (!replacesEyes || !id.startsWith("eyewear_")) &&
    (!replacesMouth || id !== "mouth_sparking_dynamite_stick"));
  return { access, sessionId, itemIds: [...active, ...pilot] };
}
