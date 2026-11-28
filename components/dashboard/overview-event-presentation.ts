import type { DashboardNotification } from "@/lib/player-dashboard";
import type { MessageValues } from "@/lib/i18n/types";
import { getTournamentRegistrationAvailability, type TournamentStatus } from "@/lib/tournaments";
import type { PlayerRegistration } from "./registration-presentation";

export const DASHBOARD_RESULT_REVIEW_EVENT = "ironclad:review-dashboard-result";

export type DashboardOverviewTournament = {
  id: string;
  slug: string;
  title: string;
  bannerImageUrl: string | null;
  status: TournamentStatus;
  registrationEnabled: boolean;
  registrationOpenAt: string | null;
  registrationCloseAt: string | null;
  startDate: string | null;
  brackets: { id: string; launchedAt: string | null; notHeld: boolean }[];
};

export type DashboardOverviewEventModel = {
  kind: "result" | "registration" | "entry" | "spectate";
  title: string;
  eyebrow: string;
  description: string;
  bannerImageUrl: string | null;
  deadline: string | null;
  deadlineLabel: string;
  action: { label: string } & (
    | { kind: "review"; notificationId: string }
    | { kind: "link"; href: string }
  );
};

type ReviewableResult = Pick<DashboardNotification,
  "canConfirm" | "canDispute" | "status" | "confirmationDeadlineAt" | "finalizedAt">;

/** Presentation only: the existing authenticated actions re-check all permissions. */
export function isDashboardResultReviewable(notification: ReviewableResult, now = Date.now()) {
  return (notification.canConfirm || notification.canDispute) &&
    notification.status === "pending_confirmation" && notification.finalizedAt === null &&
    Date.parse(notification.confirmationDeadlineAt ?? "") > now;
}

function eventHref(event: DashboardOverviewTournament, params: Record<string, string> = {}) {
  return "/tournaments?" + new URLSearchParams({ tournament: event.slug, ...params }).toString();
}

function activeEvent(event: DashboardOverviewTournament) {
  return event.status !== "completed" && event.status !== "cancelled" && event.status !== "voided";
}

function futureDeadline(value: string | null, now: number) {
  const timestamp = Date.parse(value ?? "");
  return timestamp > now ? timestamp : Infinity;
}

function registrationWindowOpen(event: DashboardOverviewTournament, now: number) {
  return activeEvent(event) && getTournamentRegistrationAvailability({
    statusValue: event.status, registrationEnabled: event.registrationEnabled,
    registrationOpenAt: event.registrationOpenAt, registrationCloseAt: event.registrationCloseAt,
  }, now) === "open";
}

function hasLiveOffer(registration: PlayerRegistration, now: number) {
  return registration.waitlist_offer_status === "offered" && !registration.launched_at &&
    futureDeadline(registration.waitlist_offer_expires_at, now) !== Infinity;
}

export function buildDashboardOverviewEvent({
  notifications,
  registrations,
  events,
  profileCompleted,
  t,
  now = Date.now(),
}: {
  notifications: readonly DashboardNotification[];
  registrations: readonly PlayerRegistration[];
  events: readonly DashboardOverviewTournament[];
  profileCompleted: boolean;
  t: (path: string, values?: MessageValues) => string;
  now?: number;
}): DashboardOverviewEventModel | null {
  const copy = (key: string, values?: MessageValues) => t(`dashboard.redesign.spotlight.${key}`, values);
  const review = notifications.filter(notification => isDashboardResultReviewable(notification, now))
    .sort((left, right) => Date.parse(left.confirmationDeadlineAt!) - Date.parse(right.confirmationDeadlineAt!))[0];
  if (review) {
    // Legacy notification records lack an event ID. Only use artwork on an unambiguous exact title match.
    const matchingEvents = events.filter(event => event.title === review.tournamentName && activeEvent(event));
    return {
      kind: "result",
      title: review.tournamentName,
      eyebrow: copy("matchAction"),
      description: copy(review.resultType === "no_show" ? "noShowAwaiting" : "resultAwaiting"),
      bannerImageUrl: matchingEvents.length === 1 ? matchingEvents[0].bannerImageUrl : null,
      deadline: review.confirmationDeadlineAt,
      deadlineLabel: copy("reviewBy"),
      action: {
        kind: "review", notificationId: review.id,
        label: copy(review.resultType === "no_show" ? "reviewNoShow" : "reviewResult"),
      },
    };
  }

  const current = registrations.filter(registration => {
    if (["completed", "cancelled", "voided"].includes(registration.tournament_status) ||
      registration.registration_status === "withdrawn" || registration.registration_status === "rejected") return false;
    if (hasLiveOffer(registration, now)) return true;
    const event = events.find(event => event.brackets.some(bracket => bracket.id === registration.tournament_bracket_id));
    return event ? activeEvent(event) && (event.status === "in_progress" || registrationWindowOpen(event, now)) :
      registration.tournament_status === "in_progress";
  }).sort((left, right) => {
    const leftOffer = hasLiveOffer(left, now);
    const rightOffer = hasLiveOffer(right, now);
    if (leftOffer !== rightOffer) return Number(rightOffer) - Number(leftOffer);
    if (leftOffer && rightOffer) return futureDeadline(left.waitlist_offer_expires_at, now) -
      futureDeadline(right.waitlist_offer_expires_at, now);
    return Number(right.tournament_status === "in_progress") - Number(left.tournament_status === "in_progress");
  });
  if (current.length) {
    const registration = current[0];
    const event = events.find(event => event.brackets.some(bracket => bracket.id === registration.tournament_bracket_id));
    const offer = hasLiveOffer(registration, now);
    return {
      kind: "registration", title: registration.tournament_title,
      eyebrow: copy(registration.tournament_status === "in_progress" ? "liveDivision" : "yourDivision", { division: registration.bracket_name }),
      description: offer ? copy("offerReady") :
        registration.waitlist_offer_status === "accepted" &&
          (registration.registration_status === "pending" || registration.registration_status === "manual_review") ?
          copy("offerAccepted") : copy(registration.registration_status),
      bannerImageUrl: event?.bannerImageUrl ?? null,
      deadline: offer ? registration.waitlist_offer_expires_at : event && registrationWindowOpen(event, now) &&
        futureDeadline(event.registrationCloseAt, now) !== Infinity ? event.registrationCloseAt : null,
      deadlineLabel: copy(offer ? "offerExpires" : "registrationCloses"),
      action: !offer && event
        ? { kind: "link", label: copy("viewTournament"), href: eventHref(event) }
        : { kind: "link", label: copy(offer ? "reviewOffer" : "viewRegistration"), href: `#registration-${registration.id}` },
    };
  }

  const available = events.filter(activeEvent);
  const open = available.find(event => registrationWindowOpen(event, now) &&
    event.brackets.some(bracket => !bracket.launchedAt && !bracket.notHeld));
  if (open) return {
    kind: "entry", title: open.title, eyebrow: copy("registrationOpen"),
    description: copy(profileCompleted ? "entryRequirements" : "completeBeforeEntry"),
    bannerImageUrl: open.bannerImageUrl,
    deadline: Number.isFinite(Date.parse(open.registrationCloseAt ?? "")) ? open.registrationCloseAt : null,
    deadlineLabel: copy("registrationCloses"),
    action: { kind: "link", label: copy(profileCompleted ? "eligibility" : "profile"), href: profileCompleted ? eventHref(open, { register: "1" }) : "/profile" },
  };

  const live = available.find(event => event.status === "in_progress" && event.brackets.some(bracket => bracket.launchedAt));
  if (live) return {
    kind: "spectate", title: live.title, eyebrow: copy("liveTournament"),
    description: copy("spectate"),
    bannerImageUrl: live.bannerImageUrl, deadline: null, deadlineLabel: "",
    action: { kind: "link", label: copy("viewTournament"), href: eventHref(live, { tab: "brackets" }) },
  };
  return null;
}
