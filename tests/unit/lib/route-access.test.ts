import { describe, expect, it } from "vitest";
import {
  isIndependentWardrobeRequest,
  isPublicPathname,
  isSelfAuthenticatedApiPathname,
} from "@/lib/route-access";

describe("independent Wardrobe access", () => {
  it.each([
    ["/profile/ready", "GET"], ["/profile/ready", "HEAD"],
    ["/api/ready/wardrobe", "GET"], ["/api/ready/wardrobe", "POST"],
    ["/api/ready/wardrobe/assets/eyewear_smoked_aviators/fitted.webp", "HEAD"],
  ])("permits only the implemented %s %s without inheriting the exception for server actions", (path, method) => {
    expect(isIndependentWardrobeRequest(path, method, false)).toBe(true);
    expect(isIndependentWardrobeRequest(path, method, true)).toBe(false);
  });

  it.each([
    ["/dashboard", "GET"], ["/profile/ready", "POST"],
    ["/api/ready/wardrobe", "DELETE"], ["/api/ready/wardrobe/assets/aviators/fitted.webp", "POST"],
    ["/api/ready/wardrobe/assets/aviators/extra/fitted.webp", "GET"],
    ["/api/ready/wardrobe/assets/%2f/fitted.webp", "GET"],
    ["/api/ready/wardrobe-admin", "POST"], ["/api/steam/connect", "GET"],
  ])("keeps %s %s outside the exception", (path, method) => {
    expect(isIndependentWardrobeRequest(path, method, false)).toBe(false);
  });
});

describe("public route access", () => {
  it.each([
    "/",
    "/sign-in",
    "/sign-in/sso-callback",
    "/sign-up",
    "/tournaments",
    "/tournaments/summer-cup",
    "/rules",
    "/terms",
    "/privacy",
    "/documents-rules-ppa/ironclad-official-tournament-rulebook-v3.0.pdf",
    "/rankings",
    "/about",
    "/players",
    "/players/11111111-1111-4111-8111-111111111111",
    "/players/11111111-1111-4111-8111-111111111111/avatar",
    "/announcements",
    "/news",
    "/news/",
  ])("allows the intended public pathname %s", (pathname) => {
    expect(isPublicPathname(pathname)).toBe(true);
  });

  it.each([
    "/dashboard",
    "/profile",
    "/admin",
    "/api",
    "/api/cron/combat-highlights-cleanup",
    "/api/steam/connect",
    "/api/partners/v1/tournaments",
    "/api/partners/v1/tournaments/hold-the-line",
    "/api/partners/v1/players/1234567/tournaments",
    "/api/match-proofs",
    "/api/match-proofs/22222222-2222-4222-8222-222222222222/submission/11111111-1111-4111-8111-111111111111/replay",
    "/unknown",
    "/players-private",
    "/players.example",
    "/aboutness",
    "/tournaments-admin",
    "/rankings-private",
    "/terms-private",
    "/privacy-private",
    "/documents-rules-ppa-private/ironclad-privacy-policy-v1.0.pdf",
    "/announcements-private",
    "/news-private",
    "/news.example",
  ])("keeps the pathname %s protected", (pathname) => {
    expect(isPublicPathname(pathname)).toBe(false);
  });
});

describe("self-authenticated API route access", () => {
  it.each([
    "/api/cron/combat-highlights-cleanup",
    "/api/match-proofs",
    "/api/match-proofs/",
    "/api/match-proofs/22222222-2222-4222-8222-222222222222/submission/11111111-1111-4111-8111-111111111111/replay",
    "/api/match-proofs/22222222-2222-4222-8222-222222222222/report-group/11111111-1111-4111-8111-111111111111/replay",
    "/api/internal/transactional-email",
    "/api/notifications/click",
    "/api/ready/suggestions",
    "/api/partners/v1/tournaments",
    "/api/partners/v1/tournaments/hold-the-line",
    "/api/partners/v1/players/1234567/tournaments",
  ])("matches the intended self-authenticated pathname %s", (pathname) => {
    expect(isSelfAuthenticatedApiPathname(pathname)).toBe(true);
  });

  it("classifies the notification click route by pathname when a query is present", () => {
    const url = new URL(
      "https://example.test/api/notifications/click?notificationId=11111111-1111-4111-8111-111111111111&scope=player",
    );

    expect(isSelfAuthenticatedApiPathname(url.pathname)).toBe(true);
  });

  it.each([
    "/api",
    "/api/cron",
    "/api/cron/combat-highlights-cleanup/",
    "/api/cron/combat-highlights-cleanup/run",
    "/api/cron/combat-highlights-cleanup-private",
    "/api/cron/combat-highlights-cleanups",
    "/api/cron/combat-highlights-cleanup.example",
    "/api/match-proof",
    "/api/match-proofs-private",
    "/api/match-proofs.example",
    "/api/match-proofsx",
    "/api/internal/transactional-email/",
    "/api/internal/transactional-email/run",
    "/api/internal/transactional-email-private",
    "/api/internal/transactional-emails",
    "/api/notifications/click/",
    "/api/notifications/click/private",
    "/api/notifications/click-private",
    "/api/notifications/clicks",
    "/api/ready/suggestions/private",
    "/match-proofs/submission/id/replay",
    "/api/partners",
    "/api/partners/v1",
    "/api/partners/v1/private",
    "/api/partners/v1/tournaments/",
    "/api/partners/v1/tournaments/private/nested",
    "/api/partners/v1/tournaments/%2fadmin",
    "/api/partners/v1/tournaments/%5cadmin",
    "/api/partners/v1/tournaments/%00",
    "/api/partners/v1/tournaments/%",
    "/api/partners/v1/tournaments/..",
    "/api/partners/v1/players",
    "/api/partners/v1/players/1234567",
    "/api/partners/v1/players/1234567/tournaments/",
    "/api/partners/v1/players/1234567/tournaments/private",
    "/api/partners/v1/players/123/456/tournaments",
    "/api/partners/v1/players/%2f/tournaments",
    "/api/partners/v1/players/../tournaments",
    "/api/partners/v2/tournaments",
    "/api/partner/v1/tournaments",
  ])("does not exempt the lookalike pathname %s", (pathname) => {
    expect(isSelfAuthenticatedApiPathname(pathname)).toBe(false);
  });
});
