import { clerkMiddleware } from "@clerk/nextjs/server";
import { type NextFetchEvent, type NextRequest, NextResponse } from "next/server";
import {
  casterRouteAccess,
  isIndependentWardrobeRequest,
  isPublicPathname,
  isSelfAuthenticatedApiPathname,
} from "@/lib/route-access";
import { getCasterInvitationOrigin } from "@/lib/caster/environment";
import { canReadCasterPublicHome } from "@/lib/caster/public-home-access";
import { loadPublicCasterProfile } from "@/lib/caster/public-directory";
import {
  CASTER_CHROME_HEADER,
  CASTER_PREPARE_PATH,
  CASTER_PUBLIC_HOME_CHROME,
  CASTER_SIGN_IN_PATH,
  casterProfileDocumentSegment,
  isCasterInvitationRead,
  isCasterPublicHomeRead,
} from "@/lib/caster/routes";
import { unavailableCasterProfileResponse } from "@/lib/caster/unavailable-profile-response";
import { isReadyEnabled } from "@/lib/ready/review-access";
import { isReadyWardrobePilotEnabled } from "@/lib/wardrobe/environment";
import {
  buildPublicProfileNoticeUrl,
  isNoticeAccessDocument,
  isNoticeAccessPage,
  isNoticeAccessPost,
  isPublicProfileNoticeInstalled,
  NOTICE_LAYOUT_HEADER,
} from "@/lib/public-gaming-profile-notice";
import { loadPublicGamingProfileNotice } from "@/lib/public-gaming-profile-notice-server";

const authenticatedProxy = clerkMiddleware(async (auth, request) => {
  const pathname = request.nextUrl.pathname;
  const isPageRead = request.method === "GET" || request.method === "HEAD";
  const casterOrigin = getCasterInvitationOrigin();
  const requestHeaders = new Headers(request.headers);
  const hasSuppliedCasterHeader = requestHeaders.has(CASTER_CHROME_HEADER);
  const casterAccess = requestHeaders.has("next-action") ? null : casterRouteAccess(
    pathname, request.method, casterOrigin !== null,
  );
  requestHeaders.delete(NOTICE_LAYOUT_HEADER);
  requestHeaders.delete(CASTER_CHROME_HEADER);

  if (casterAccess) {
    if (casterAccess === "studio" || casterAccess === "protected-api") {
      const { userId } = await auth();
      if (!userId) {
        const headers = { "Cache-Control": "private, no-store" };
        if (casterAccess === "protected-api") {
          return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
        }
        return NextResponse.redirect(new URL(CASTER_SIGN_IN_PATH, casterOrigin!), { status: 303, headers });
      }
    }
    if (casterAccess === "auth" || casterAccess === "studio") {
      requestHeaders.set(CASTER_CHROME_HEADER, "bare");
    }
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    if (casterAccess === "studio" || casterAccess === "public-page" || casterAccess === "public-media") {
      response.headers.set("Cache-Control", "private, no-store");
    }
    return response;
  }

  const isReadyAssetRead = isPageRead &&
    (pathname === "/mascot-v6/assets/interaction.json" || pathname === "/mascot-v6/assets/ironclad.glb") &&
    isReadyEnabled();
  const isWardrobePilotRoute = isReadyWardrobePilotEnabled() &&
    isIndependentWardrobeRequest(pathname, request.method, requestHeaders.has("next-action"));
  if (
    !isPublicPathname(pathname) &&
    !isSelfAuthenticatedApiPathname(pathname) &&
    !isReadyAssetRead &&
    !isWardrobePilotRoute
  ) {
    await auth.protect();
  }
  if (!isPublicProfileNoticeInstalled()) {
    if (hasSuppliedCasterHeader) {
      return NextResponse.next({ request: { headers: requestHeaders } });
    }
    return;
  }
  if (isPageRead && isNoticeAccessPage(pathname)) {
    requestHeaders.set(NOTICE_LAYOUT_HEADER, "account-access");
    return NextResponse.next({ request: { headers: requestHeaders } });
  }
  // Only the two dedicated, independently authenticated handlers can POST
  // while the notice is pending. A Server Action posted to an exempt URL
  // must never inherit this exception.
  if (isNoticeAccessPost(pathname) && request.method === "POST") {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }
  const { userId, sessionId, sessionClaims } = await auth();
  if (!userId) return NextResponse.next({ request: { headers: requestHeaders } });

  const notice = await loadPublicGamingProfileNotice(userId);
  if (notice.status === "required" || notice.status === "unavailable") {
    // Wardrobe handlers check the Clerk session, legal state and their own
    // database entitlement. The document uses the normal account legal gate.
    if (notice.status === "required" && isWardrobePilotRoute) {
      const response = NextResponse.next({ request: { headers: requestHeaders } });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    // This marker only selects the read-only homepage. The existing notice
    // remains required for other pages, APIs and every Server Action.
    if (notice.status === "required" && casterOrigin && sessionId &&
      isCasterPublicHomeRead(pathname, request.method) && !requestHeaders.has("next-action") &&
      (sessionClaims?.metadata as { role?: unknown } | undefined)?.role !== "admin" &&
      await canReadCasterPublicHome(userId, sessionId)) {
      requestHeaders.set(CASTER_CHROME_HEADER, CASTER_PUBLIC_HOME_CHROME);
      const response = NextResponse.next({ request: { headers: requestHeaders } });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    if (isPageRead && isNoticeAccessDocument(pathname)) {
      requestHeaders.set(NOTICE_LAYOUT_HEADER, "public-document");
      return NextResponse.next({ request: { headers: requestHeaders } });
    }
    if (isPageRead && (!pathname.startsWith("/api/") || pathname === "/api/notifications/click")) {
      return NextResponse.redirect(buildPublicProfileNoticeUrl(request.nextUrl), {
        status: 303,
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    return NextResponse.json({ error: "Public gaming profile acknowledgement required." }, {
      status: notice.status === "required" ? 403 : 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  return NextResponse.next({ request: { headers: requestHeaders } });
});

function continueStandalone(request: NextRequest) {
  if (!request.headers.has(CASTER_CHROME_HEADER)) return NextResponse.next();
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete(CASTER_CHROME_HEADER);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export default async function proxy(request: NextRequest, event: NextFetchEvent) {
  if (isIndependentWardrobeRequest(request.nextUrl.pathname, request.method, request.headers?.has("next-action") ?? false) &&
    !isReadyWardrobePilotEnabled()) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }
  // Clerk can redirect from its session handshake before the callback runs.
  // Serve the standalone invitation shell first so the browser clears the
  // fragment before any redirect can carry it to the identity provider.
  if (isCasterInvitationRead(request.nextUrl.pathname, request.method)) return continueStandalone(request);
  // This handler validates its own origin and needs no Clerk identity. Keep the
  // raw secret POST out of the session-handshake redirect path as well.
  if (request.nextUrl.pathname === CASTER_PREPARE_PATH && request.method === "POST") {
    if (request.headers.has("next-action")) return new NextResponse(null, { status: 403 });
    return continueStandalone(request);
  }
  // The root loading boundary can start streaming before a page calls
  // notFound(). Reject unavailable profile document reads before that point.
  const profile = casterProfileDocumentSegment(request.nextUrl.pathname, request.method);
  if (profile && !request.headers.has("next-action") && !(await loadPublicCasterProfile(profile))) {
    return unavailableCasterProfileResponse(request);
  }
  return authenticatedProxy(request, event);
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|mp3|webm|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    // The App Router accepts file-like profile segments too.
    "/casters/:slug",
    // A dynamic document can have a file-like URL excluded by the first
    // matcher. Strip supplied chrome markers even on those requests.
    { source: "/:path*", has: [{ type: "header", key: "x-ironclad-caster-chrome" }] },
  ],
};
