import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import release from "@/content/legal-privacy-v1.4-release.json";
import { loadPublishedPrivacyDocument } from "@/lib/published-privacy-document";

const { loadRegistry } = vi.hoisted(() => ({ loadRegistry: vi.fn() }));
vi.mock("@/lib/legal-documents", () => ({ loadEffectiveRegistrationDocumentSet: loadRegistry }));
vi.mock("@/lib/supabase-admin", () => ({ createSupabaseAdminClient: () => ({}) }));

const exactSuccessor = {
  version: "1.4", sha256: release.finalPrivacy.sha256,
  url: "https://www.ironcladtournaments.com" + release.finalPrivacy.publicPath,
  effectiveDate: release.effectiveAtUtc,
};
const prior = release.immutablePredecessorArtifacts.find(document => document.kind === "privacy")!;

describe("effective public Privacy Policy", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(release.effectiveAtUtc));
    loadRegistry.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("keeps Privacy 1.3 current before the exact approved instant", async () => {
    vi.setSystemTime(Date.parse(release.effectiveAtUtc) - 1);
    loadRegistry.mockResolvedValue({ privacy: exactSuccessor });
    await expect(loadPublishedPrivacyDocument()).resolves.toMatchObject({version:"1.3", status:"Effective"});
    expect(loadRegistry).not.toHaveBeenCalled();
  });

  it("switches only when the effective registry matches the exact approved identity", async () => {
    loadRegistry.mockResolvedValueOnce({privacy: {...prior, url:`https://www.ironcladtournaments.com${prior.publicPath}`}})
      .mockResolvedValueOnce({privacy: exactSuccessor});
    await expect(loadPublishedPrivacyDocument()).resolves.toMatchObject({version:"1.3", status:"Effective"});
    await expect(loadPublishedPrivacyDocument()).resolves.toMatchObject({version:"1.4", status:"Effective"});
  });

  it.each([
    {effectiveDate:"2026-12-01T22:00:00.000Z"}, {sha256:"0".repeat(64)}, {url:"https://example.com/other.pdf"},
  ])("does not treat a mismatched successor as effective (%j)", async mismatch => {
    loadRegistry.mockResolvedValue({privacy: {...exactSuccessor, ...mismatch}});
    await expect(loadPublishedPrivacyDocument()).resolves.toMatchObject({version:"1.3", status:"Current version unavailable"});
  });

  it("retains a historical download during registry failure without claiming current status", async () => {
    loadRegistry.mockRejectedValue(new Error("registry unavailable"));
    await expect(loadPublishedPrivacyDocument()).resolves.toMatchObject({
      publicPath: prior.publicPath, status:"Current version unavailable",
    });
  });
});
