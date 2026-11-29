import "server-only";

import previousPrivacy from "@/content/legal-history/production-privacy-v1.3.json";
import publication from "@/content/legal-privacy-v1.4-release.json";
import { getLegalDocument, type LegalDocument } from "@/lib/legal-corpus-publication";
import { loadEffectiveRegistrationDocumentSet } from "@/lib/legal-documents";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

const previous = previousPrivacy as LegalDocument;
const next = publication.finalPrivacy;
const effectiveAt = Date.parse(publication.effectiveAtUtc);
const officialOrigin = "https://www.ironcladtournaments.com";

/** Serving a release asset earlier does not make it the current policy. */
export async function loadPublishedPrivacyDocument(): Promise<LegalDocument> {
  if (Date.now() < effectiveAt) return previous;

  try {
    const documents = await loadEffectiveRegistrationDocumentSet(createSupabaseAdminClient());
    const privacy = documents?.privacy;
    if (privacy?.version === next.version && privacy.sha256 === next.sha256 &&
      privacy.url === officialOrigin + next.publicPath && Date.parse(privacy.effectiveDate) === effectiveAt) {
      return getLegalDocument("privacy");
    }
    const predecessor = publication.immutablePredecessorArtifacts.find(document => document.kind === "privacy");
    if (predecessor && privacy?.version === predecessor.version && privacy.sha256 === predecessor.sha256 &&
      privacy.url === officialOrigin + predecessor.publicPath) {
      return previous;
    }
  } catch {
    // The immutable previous PDF remains accessible during a registry outage.
  }

  return { ...previous, status: "Current version unavailable" };
}
