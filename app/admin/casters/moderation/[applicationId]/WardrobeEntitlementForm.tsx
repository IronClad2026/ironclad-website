"use client";

import { useActionState } from "react";
import type { CasterAdminResult } from "../../admin-application-contracts";
import { casterAdminPanel, casterAdminPrimary } from "../../admin-application-styles";
import { setCasterWardrobeAccess } from "../../moderation-actions";
import type { CasterWardrobeEntitlement } from "../../moderation-contracts";

const initialState: CasterAdminResult = { kind: "idle" };

export default function WardrobeEntitlementForm({ applicationId, entitlement }: {
  applicationId: string;
  entitlement: CasterWardrobeEntitlement;
}) {
  const [state, action, pending] = useActionState(setCasterWardrobeAccess, initialState);
  const { granted, eligible } = entitlement;
  return (
    <section className={casterAdminPanel} aria-labelledby="caster-wardrobe-access">
      <h2 id="caster-wardrobe-access" className="text-xl font-bold">Ready Wardrobe access</h2>
      <p className="mt-2 text-sm text-zinc-300">
        {granted ? "This caster has an individual Wardrobe grant." : "This caster has no individual Wardrobe grant."}
        {" "}An active membership, an open account and current legal acceptance are required to use the grant.
      </p>
      {granted || eligible ? (
        <form action={action} className="mt-4 space-y-3">
          <input type="hidden" name="application" value={applicationId} />
          <input type="hidden" name="wardrobe" value={granted ? "revoke" : "grant"} />
          <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
            <input type="checkbox" name="confirm" value="yes" className="size-5 shrink-0 accent-orange-500" required />
            Confirm this Wardrobe decision for this caster.
          </label>
          <button type="submit" className={casterAdminPrimary} disabled={pending}>
            {pending ? "Saving…" : granted ? "Revoke Wardrobe access" : "Grant Wardrobe access"}
          </button>
        </form>
      ) : null}
      {state.message ? <p role={state.kind === "error" ? "alert" : "status"} className="mt-3 text-sm text-orange-200">{state.message}</p> : null}
    </section>
  );
}
