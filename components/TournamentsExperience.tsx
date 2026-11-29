"use client";

import { getDivisionForElo, requireDivisionModelVersion } from "@/lib/division-model";
import type { CasterCoverageAssignment } from "@/lib/caster/coverage";
import { getCasterCoverageCopy } from "@/lib/caster/coverage-copy";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  startTransition,
} from "react";
import type { ReactNode, ElementType, ComponentProps } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { navigateTournamentPresentation } from "@/lib/tournament-presentation-navigation";
import {
  submitTournamentRegistration,
  type TournamentRegistrationResult,
} from "@/app/tournaments/actions";
import { setLocalePreference } from "@/app/locale-actions";
import { getMatchDiceHistory, rollMatchDice } from "@/app/tournaments/dice-actions";
import MatchDiceRollOff, {
  type MatchDiceLoadResult,
} from "@/components/MatchDiceRollOff";
import PollsAndDecisions from "@/components/PollsAndDecisions";
import type { PollListSnapshot } from "@/lib/poll-loading";
import RegistrationGuidanceDisclosure from "@/components/RegistrationGuidanceDisclosure";
import { MatchRoomSupportFooter } from "@/components/RequestAdminAssistanceButton";
import MatchRoom from "@/components/MatchRoom";
import MatchResultControls from "@/components/MatchResultControls";
import AdminMatchManagementDialog from "@/components/AdminMatchManagementDialog";
import HydrationSafeLocalDateTime from "@/components/HydrationSafeLocalDateTime";
import useHydrationSafeNow from "@/components/useHydrationSafeNow";
import PublishedTournamentGallery from "@/components/tournaments/PublishedTournamentGallery";
import TournamentMapPoolViewer from "@/components/tournaments/TournamentMapPoolViewer";
import { DivisionCasterCoverage, MatchCasterCoverage } from "@/components/caster/CasterCoverage";
import useBracketLayout from "@/components/tournaments/useBracketLayout";
import useMatchRoomUnread from "@/components/tournaments/useMatchRoomUnread";
import MatchRoomAttentionAction, { matchRoomAttentionClass } from "@/components/tournaments/MatchRoomAttentionAction";
import type { MatchRoomUnreadItem } from "@/lib/match-room-unread";
import type { BracketCardPosition } from "@/components/tournaments/bracket-layout";
import TournamentArchive, { type ArchiveEvent } from "@/components/tournaments/TournamentArchive";
import ReferenceDialog from "@/components/ui/ReferenceDialog";
import TournamentMedia from "@/components/TournamentMedia";
import TournamentRulesEssentials from "@/components/TournamentRulesEssentials";
import {
  useOptionalLocale,
  useOptionalTranslations,
} from "@/components/i18n/LocaleProvider";
import competitionEnglish from "@/lib/i18n/dictionaries/en/competition";
import {
  formatDateTime as formatLocalizedDateTime,
  formatNumber,
  selectPlural,
} from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/config";
import { localizeBracketRoundName } from "@/lib/i18n/round-display";
import { translate } from "@/lib/i18n/translate";
import type { MessageValues } from "@/lib/i18n/types";
import {
  getEffectiveTournamentDivisionState,
  getTournamentEventSection,
  TOURNAMENT_EVENT_SECTIONS,
  type TournamentEventSection,
} from "@/lib/tournament-division-state";
import { createAuthenticatedBrowserSupabaseClient } from "@/lib/supabase-browser";
import type { RegistrationDocumentSet } from "@/lib/legal-document-types";
import type { PlayerProfile } from "@/lib/player-profile";
import type { PollViewerProjection } from "@/lib/polls";
import {
  getPublicTournamentNavigation,
  getTournamentBracketDisplayName,
  isTournamentTerminalStatus,
  isTournamentRegistrationOpen,
  tournamentParticipantMatchesQuery,
} from "@/lib/tournaments";
import type {
  GeneratedTournamentBracket,
  GeneratedTournamentMatch,
  MatchResultReportGroup,
  MatchResultSubmission,
  TournamentCard,
  TournamentParticipant,
} from "@/lib/tournaments";
import {
  CheckCircle2,
  ChevronDown,
  Clock3,
  Crown,
  Info,
  LayoutDashboard,
  PlayCircle,
  Radio,
  Search,
  Swords,
  Trophy,
  Users,
  Vote,
  X,
} from "lucide-react";

/**
 * app/tournaments/page.tsx
 * ------------------------------------------------------------
 * IronClad tournament page built as a single editable TSX page.
 * The visual structure is preserved: sidebar, hero, tabs, overview,
 * participants, brackets, media, announcements, and mobile menu.
 */

type MatchRoomUnreadMap = ReadonlyMap<string, MatchRoomUnreadItem>;

type TabKey =
  | "overview"
  | "participants"
  | "brackets"
  | "decisions"
  | "media"
  | "announcements";
type OverviewPanelKey = "details" | "rules" | "prizes" | "schedule" | "contact";


type MatchTeam = {
  seed: number;
  name: string;
  score?: number;
  winner?: boolean;
};

type Match = {
  id: string;
  round: string;
  status: "complete" | "live" | "pending_review" | "upcoming";
  teamA: MatchTeam;
  teamB: MatchTeam;
};

const archiveEvents: ArchiveEvent[] = [
  {
    title: "Beta Blitz Tournament",
    image: "/images/tournaments/1v1-beta-blitz-tournament.png",
    descriptionKey: "tournaments.archive.betaBlitz",
    battlefy: "https://battlefy.com/ironclad-tournaments/beta-blitz-tournament/695bc9ee265bc4002fd64e4d/info?infoTab=details",
  },
  {
    title: "Council of War",
    image: "/images/tournaments/1v1-council-of-war.jpeg",
    descriptionKey: "tournaments.archive.councilOfWar",
    battlefy: "https://battlefy.com/ironclad-tournaments/council-of-war/69839d804b1a19002fe7533f/info?infoTab=details",
  },
  {
    title: "Shadow War",
    image: "/images/tournaments/1v1-shadow-war.jpeg",
    descriptionKey: "tournaments.archive.shadowWar",
    battlefy: "https://battlefy.com/ironclad-tournaments/shadow-war/69a8514962c9f7002f97d606/info?infoTab=details",
  },
  {
    title: "The Art of War",
    image: "/images/tournaments/1v1-the-art-of-war.jpeg",
    descriptionKey: "tournaments.archive.artOfWar",
    battlefy: "https://battlefy.com/ironclad-tournaments/the-art-of-war/69cbf56ac45e5100728854a9/info?infoTab=details",
  },
  {
    title: "Operation Skyfall",
    image: "/images/tournaments/1v1-operation-skyfall.jpeg",
    descriptionKey: "tournaments.archive.operationSkyfall",
    battlefy: "https://battlefy.com/ironclad-tournaments/operation-skyfall/69ebc7641259b1002120aeb0/info?infoTab=details",
  },
  {
    title: "4v4 Beta Tournament",
    image: "/images/tournaments/4v4-beta-tournament.jpeg",
    descriptionKey: "tournaments.archive.teamBeta",
    battlefy: "https://battlefy.com/ironclad-tournaments/4-vs-4-beta-tournament/69fba46252cae7002ffb6701/info?infoTab=details",
  },
];

const tabs: { key: TabKey; label: string; icon: ElementType }[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "participants", label: "Participants", icon: Users },
  { key: "brackets", label: "Brackets", icon: Swords },
  { key: "decisions", label: "Polls & Decisions", icon: Vote },
  { key: "media", label: "Media", icon: PlayCircle },
  { key: "announcements", label: "Announcements", icon: Radio },
];

const overviewPanels: { key: OverviewPanelKey; label: string }[] = [
  { key: "details", label: "Details" },
  { key: "rules", label: "Rules" },
  { key: "prizes", label: "Prizes" },
  { key: "schedule", label: "Schedule" },
  { key: "contact", label: "Contact" },
];

function getValidTab(value: string | null): TabKey {
  return tabs.some((tab) => tab.key === value) ? (value as TabKey) : "overview";
}

function getValidOverviewPanel(value: string | null): OverviewPanelKey {
  return overviewPanels.some((panel) => panel.key === value)
    ? (value as OverviewPanelKey)
    : "details";
}

function findTournamentFromUrl(
  tournaments: TournamentCard[],
  value: string | null
) {
  if (!value) return null;

  return (
    tournaments.find(
      (tournament) => tournament.slug === value || tournament.id === value
    ) ?? null
  );
}

function getTournamentUrlValue(tournament: TournamentCard) {
  return tournament.slug || tournament.id;
}

function classNames(...classes: Array<string | false | undefined | null>) {
  return classes.filter(Boolean).join(" ");
}

function localizeTournamentStatus(
  status: string,
  t: ReturnType<typeof useOptionalTranslations>
) {
  const normalized = status.trim().toLowerCase().replaceAll("_", " ");
  const keys: Record<string, string> = {
    open: "tournaments.status.open",
    "in progress": "tournaments.status.inProgress",
    completed: "tournaments.status.completed",
    cancelled: "tournaments.status.cancelled",
    closed: "tournaments.status.closed",
    "not held": "tournaments.status.notHeld",
    generated: "tournaments.status.generated",
    "awaiting generation": "tournaments.status.awaitingGeneration",
    "pending review": "tournaments.status.pendingReview",
    upcoming: "tournaments.status.upcoming",
  };

  return keys[normalized] ? t(keys[normalized]) : status;
}

type CompetitionTranslator = ReturnType<typeof useOptionalTranslations>;

const translateCompetitionEnglish: CompetitionTranslator = (
  path: string,
  values?: MessageValues
) => translate(competitionEnglish, path, values);

const tournamentCardClass =
  "group relative overflow-hidden border border-white/12 bg-[linear-gradient(145deg,rgba(255,255,255,0.06),rgba(8,8,8,0.86))] shadow-2xl shadow-black/30 backdrop-blur transition hover:-translate-y-1 hover:border-orange-400/35 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-orange-300/55 before:opacity-0 before:transition before:content-[''] hover:before:opacity-100";
const tournamentInsetCardClass =
  "border border-white/12 bg-black/45 shadow-xl shadow-black/10 transition hover:border-orange-400/35";
const tournamentTableClass =
  "overflow-hidden border border-white/12 shadow-2xl shadow-black/25 transition hover:border-orange-400/35";

function StatusPill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "green" | "red" | "amber" | "gray" }) {
  const tones = {
    neutral: "border-white/12 bg-black/45 text-zinc-300",
    green: "border-emerald-400/40 bg-emerald-500/10 text-emerald-200",
    red: "border-orange-400/40 bg-orange-500/10 text-orange-200",
    amber: "border-amber-400/40 bg-amber-500/10 text-amber-200",
    gray: "border-slate-500/50 bg-slate-700/30 text-zinc-300",
  };

  return <span className={classNames("inline-flex items-center rounded border px-2 py-1 text-xs font-semibold uppercase tracking-wide", tones[tone])}>{children}</span>;
}

type TournamentDivisionResolution = TournamentCard["divisionStates"][number];

function getTournamentDivisionStateTone(
  resolution: TournamentDivisionResolution
): "neutral" | "green" | "red" | "amber" | "gray" {
  switch (getEffectiveTournamentDivisionState(resolution)) {
    case "completed":
    case "ready":
      return "green";
    case "in_progress":
      return "neutral";
    case "filling":
      return "amber";
    case "not_held":
    case "disabled":
      return "gray";
    case "cancelled":
    case "voided":
      return "red";
  }
}

function localizeTournamentDivisionState(
  resolution: TournamentDivisionResolution,
  t: CompetitionTranslator
) {
  const readinessValues = () => {
    if (
      resolution.approvedCount === null ||
      resolution.requiredCount === null
    ) {
      throw new Error(
        "An enabled tournament division is missing readiness counts."
      );
    }

    return {
      approved: resolution.approvedCount,
      required: resolution.requiredCount,
    };
  };

  switch (getEffectiveTournamentDivisionState(resolution)) {
    case "disabled":
      return t("tournaments.divisionState.disabled");
    case "filling":
      return t("tournaments.divisionState.filling", readinessValues());
    case "ready":
      return t("tournaments.divisionState.ready", readinessValues());
    case "in_progress":
      return t("tournaments.divisionState.inProgress");
    case "completed":
      return t("tournaments.divisionState.completed");
    case "not_held":
      return t("tournaments.divisionState.notHeld");
    case "cancelled":
      return t("tournaments.divisionState.cancelled");
    case "voided":
      return t("tournaments.divisionState.voided");
  }
}

function localizeTournamentEventSection(
  section: TournamentEventSection,
  t: CompetitionTranslator
) {
  return t(`tournaments.eventSections.${section}`);
}

function groupTournamentsByLifecycle(
  tournaments: readonly TournamentCard[],
  t: CompetitionTranslator
) {
  return TOURNAMENT_EVENT_SECTIONS.map((section) => ({
    section,
    label: localizeTournamentEventSection(section, t),
    events: tournaments.filter(
      (tournament) =>
        getTournamentEventSection(tournament.divisionStates) === section
    ),
  })).filter((group) => group.events.length > 0);
}

function TournamentDivisionStatePill({
  resolution,
}: {
  resolution: TournamentDivisionResolution;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);

  return (
    <span
      data-division-name={resolution.canonicalName}
      data-division-state={resolution.state}
      data-division-effective-state={getEffectiveTournamentDivisionState(
        resolution
      )}
      data-division-terminal-overlay={resolution.terminalOverlay ?? undefined}
    >
      <StatusPill tone={getTournamentDivisionStateTone(resolution)}>
        {resolution.displayName}: {localizeTournamentDivisionState(resolution, t)}
      </StatusPill>
    </span>
  );
}

function TournamentDivisionStateSummary({
  tournament,
  className,
}: {
  tournament: TournamentCard;
  className?: string;
}) {
  if (tournament.divisionStates.length === 0) {
    return null;
  }

  return (
    <div
      className={classNames("flex flex-wrap gap-2", className)}
      data-tournament-division-state-summary={tournament.id}
    >
      {tournament.divisionStates.map((resolution) => (
        <TournamentDivisionStatePill
          key={resolution.canonicalName}
          resolution={resolution}
        />
      ))}
    </div>
  );
}

function getTournamentDivisionStateForBracket(
  tournament: TournamentCard,
  bracketId: string
) {
  const resolution = tournament.divisionStates.find(
    (candidate) => candidate.bracketId === bracketId
  );

  if (!resolution) {
    throw new Error("Tournament division state was missing for an enabled bracket.");
  }

  return resolution;
}

function isTournamentBracketNotHeld(
  tournament: TournamentCard,
  bracketId: string
) {
  return tournament.divisionStates.some(
    (resolution) =>
      resolution.bracketId === bracketId && resolution.state === "not_held"
  );
}

function MobileTournamentDrawer({ open, selectedTournament, tournaments, onClose, onSelectTournament }: {
  open: boolean; selectedTournament: TournamentCard; tournaments: TournamentCard[];
  onClose: () => void; onSelectTournament: (tournament: TournamentCard) => void;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const eventGroups = groupTournamentsByLifecycle(tournaments, t);
  if (!open) return null;
  return <ReferenceDialog title={t("tournaments.redesign.chooseEvent")} closeLabel={t("tournaments.closeMenu")} onClose={onClose} size="compact">
    <nav aria-label={t("tournaments.tournamentNavigation")} className="space-y-6">
      {eventGroups.map((group) => <section key={group.section}>
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-orange-300">{group.label}</h3>
        <div className="divide-y divide-white/10">{group.events.map((event) => <button key={event.id} data-event-id={event.id} type="button" aria-pressed={event.id === selectedTournament.id} onClick={() => { onSelectTournament(event); onClose(); }} className={classNames("flex min-h-16 w-full min-w-0 items-center justify-between gap-4 px-3 py-4 text-left focus-visible:outline-2 focus-visible:outline-orange-300", event.id === selectedTournament.id ? "bg-orange-500/10 text-white" : "text-zinc-300 hover:bg-white/5")}>
          <span className="min-w-0"><span className="block break-words text-base font-bold">{event.title}</span><span className="mt-1 block text-xs text-zinc-400">{event.format} · {localizeTournamentStatus(getPublicTournamentStatus(event), t)}</span></span>
          <ChevronDown size={16} className="-rotate-90 shrink-0 text-orange-300" aria-hidden="true" />
        </button>)}</div>
      </section>)}
    </nav>
  </ReferenceDialog>;
}

function Hero({
  tournament,
  viewerRegistration,
  verifiedDivision,
  onRegisterClick,
}: {
  tournament: TournamentCard;
  viewerRegistration: TournamentViewerRegistration | null;
  verifiedDivision: RelicVerifiedDivision | null;
  onRegisterClick: () => void;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const registrationAvailability = getRegistrationDivisionAvailability(
    tournament,
    verifiedDivision
  );
  const registrationOpen =
    registrationAvailability === "open" ||
    registrationAvailability === "waitlist";
  const divisionLaunched = registrationAvailability === "launched";
  const divisionNotHeld = registrationAvailability === "not_held";
  const publicStatus = getPublicTournamentStatus(tournament);
  const registrationIsWaitlistOnly = registrationAvailability === "waitlist";
  const actionLabel = divisionNotHeld
    ? t("tournaments.divisionState.notHeld")
    : divisionLaunched
      ? t("tournaments.actions.registrationClosed")
      : registrationOpen
        ? registrationIsWaitlistOnly
          ? t("tournaments.actions.joinWaitlist")
          : t("tournaments.actions.register")
        : localizeTournamentStatus(publicStatus, t);
  const registrationState = viewerRegistration
    ? getViewerRegistrationDisplay(tournament, viewerRegistration, t, locale)
    : null;
  const terminalTournament = isTournamentTerminalStatus(
    tournament.statusValue
  ) || tournament.statusValue === "completed";

  return (
    <section className="min-w-0">
      <TournamentTerminalBanner tournament={tournament} />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <StatusPill tone={!divisionNotHeld && (tournament.statusValue === "registration_open" || tournament.statusValue === "in_progress") ? "green" : "gray"}>{localizeTournamentStatus(publicStatus, t)}</StatusPill>
        <span className="text-zinc-400">{tournament.format} · {tournament.ruleFormatLabel} · {tournament.region}</span>
      </div>
      <h1 className="mt-3 break-words text-2xl font-black leading-tight tracking-tight text-white sm:text-3xl">{tournament.title}</h1>
      <p className="mt-2 text-xs leading-5 text-zinc-400">{tournament.game} · {t("heroMetadata.approvedSlots", { players: formatNumber(tournament.players, locale), maximum: formatNumber(tournament.maxPlayers, locale) })}</p>
      <TournamentDivisionStateSummary tournament={tournament} className="mt-3" />
          <div className="mt-4 w-full min-w-0">
            {terminalTournament ? (
              <TournamentReadOnlyCard />
            ) : registrationState ? (
              <RegistrationStateCard state={registrationState} />
            ) : (
              <>
                <ActionCard
                  label={actionLabel}
                  description={
                    divisionNotHeld
                      ? t("tournaments.hero.divisionNotHeld")
                      : divisionLaunched
                        ? t("tournaments.hero.divisionInProgress")
                      : registrationOpen
                        ? registrationIsWaitlistOnly
                          ? t("tournaments.hero.waitlistOpen")
                          : t("tournaments.hero.openEvents")
                        : t("tournaments.hero.scheduleHint")
                  }
                  icon={registrationOpen ? CheckCircle2 : Clock3}
                  onClick={onRegisterClick}
                  disabled={divisionLaunched || divisionNotHeld}
                />
                {registrationOpen && <RegistrationGuidanceDisclosure />}
              </>
            )}
          </div>
    </section>
  );
}

function TournamentTerminalBanner({
  tournament,
}: {
  tournament: TournamentCard;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const message =
    tournament.statusValue === "cancelled"
      ? t("tournaments.terminal.cancelledMessage")
      : tournament.statusValue === "voided"
        ? t("tournaments.terminal.voidedMessage")
        : null;

  if (!message) {
    return null;
  }

  return (
    <div
      role="status"
      className="mb-6 border border-amber-300/45 bg-amber-500/10 p-4 shadow-xl shadow-black/20"
    >
      <p className="text-xs font-black uppercase tracking-[0.22em] text-amber-200">
        {tournament.statusValue === "cancelled"
          ? t("tournaments.terminal.cancelled")
          : t("tournaments.terminal.voided")}
      </p>
      <p className="mt-2 max-w-4xl text-sm leading-6 text-zinc-100">
        {message}
      </p>
      <p className="mt-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
        {t("tournaments.terminal.historical")}
      </p>
    </div>
  );
}

function TournamentReadOnlyCard() {
  const t = useOptionalTranslations("competition", competitionEnglish);

  return (
    <div className="w-full min-w-0 border-l-2 border-amber-300/35 bg-white/3 p-3 text-left">
      <Info size={18} className="text-amber-200" />
      <p className="mt-3 break-words text-sm font-black uppercase leading-5 tracking-wider text-white">
        {t("tournaments.terminal.historicalTitle")}
      </p>
      <p className="mt-1 break-words text-xs font-semibold leading-5 text-zinc-300">
        {t("tournaments.terminal.unavailable")}
      </p>
    </div>
  );
}

export type ViewerRegistrationDisplay = {
  title: string;
  description: string;
  tone: "green" | "amber" | "red" | "neutral";
  icon: ElementType;
  details: ReactNode[];
};

function RegistrationStateCard({ state }: { state: ViewerRegistrationDisplay }) {
  const tones = {
    green: "border-emerald-400/45 bg-emerald-500/10 text-emerald-100",
    amber: "border-amber-400/45 bg-amber-500/10 text-amber-100",
    red: "border-red-400/45 bg-red-500/10 text-red-100",
    neutral: "border-white/12 bg-black/45 text-zinc-200",
  };
  const Icon = state.icon;

  return (
    <div
      className={classNames(
        "w-full min-w-0 overflow-hidden border-l-2 p-3 text-left",
        tones[state.tone]
      )}
    >
      <Icon size={18} className="shrink-0" />
      <p className="mt-3 break-words text-sm font-black uppercase leading-5 tracking-wider text-white">
        {state.title}
      </p>
      <p className="mt-1 break-words text-xs font-semibold leading-5 opacity-90">
        {state.description}
      </p>
      {state.details.length > 0 && (
        <div className="mt-3 space-y-1 text-xs leading-5 opacity-90">
          {state.details.map((detail, index) => (
            <p key={`registration-detail-${index}`}>{detail}</p>
          ))}
        </div>
      )}
    </div>
  );
}

export function getViewerRegistrationDisplay(
  tournament: TournamentCard,
  registration: TournamentViewerRegistration,
  t: CompetitionTranslator = translateCompetitionEnglish,
  locale: Locale = "en"
): ViewerRegistrationDisplay {
  const statusKeys: Record<TournamentViewerRegistration["status"], string> = {
    approved: "approved",
    waitlisted: "waitlisted",
    rejected: "rejected",
    withdrawn: "withdrawn",
    manual_review: "manualReview",
    pending: "pending",
  };
  const details = [
    t("tournaments.registrationState.statusDetail", {
      status: t(
        `tournaments.registrationState.statuses.${statusKeys[registration.status]}`
      ),
    }),
    registration.bracketName
      ? t("tournaments.registrationState.bracketDetail", {
          bracket: registration.bracketName,
        })
      : null,
    registration.createdAt
      ? <HydrationSafeLocalDateTime
          value={registration.createdAt}
          fallback={t("tournaments.registrationState.dateDetail", {
            date: t("deadlines.unavailable"),
          })}
          locale={locale}
          options={{ dateStyle: "medium" }}
          render={(date) =>
            t("tournaments.registrationState.dateDetail", { date })
          }
        />
      : null,
  ].filter((detail) => detail !== null);

  if (
    isTournamentBracketNotHeld(
      tournament,
      registration.tournamentBracketId
    )
  ) {
    return {
      title: t("tournaments.registrationState.notHeldTitle"),
      description: t(
        "tournaments.registrationState.notHeldDescription"
      ),
      tone: "neutral",
      icon: X,
      details,
    };
  }

  if (registration.status === "approved") {
    return {
      title: t("tournaments.registrationState.registeredTitle", {
        tournament: tournament.title,
      }),
      description: t("tournaments.registrationState.registeredDescription", {
        tournament: tournament.title,
      }),
      tone: "green",
      icon: CheckCircle2,
      details,
    };
  }

  if (registration.status === "waitlisted") {
    const divisionLaunched = tournament.brackets.some(
      (bracket) =>
        bracket.id === registration.tournamentBracketId &&
        Boolean(bracket.launchedAt)
    );

    if (divisionLaunched) {
      return {
        title: t("tournaments.registrationState.waitlistClosed"),
        description: t("tournaments.registrationState.waitlistClosedDescription"),
        tone: "neutral",
        icon: X,
        details,
      };
    }

    if (
      registration.waitlistOfferStatus === "declined" ||
      registration.waitlistOfferStatus === "expired" ||
      registration.waitlistOfferStatus === "cancelled"
    ) {
      const terminalOfferCopy = {
        declined: {
          title: t("tournaments.registrationState.offerDeclined"),
          description: t("tournaments.registrationState.offerDeclinedDescription"),
        },
        expired: {
          title: t("tournaments.registrationState.offerExpired"),
          description: t("tournaments.registrationState.offerExpiredDescription"),
        },
        cancelled: {
          title: t("tournaments.registrationState.offerCancelled"),
          description: t("tournaments.registrationState.offerCancelledDescription"),
        },
      }[registration.waitlistOfferStatus];

      return {
        ...terminalOfferCopy,
        tone: "neutral",
        icon: X,
        details,
      };
    }

    if (registration.waitlistOfferStatus === "accepted") {
      return {
        title: t("tournaments.registrationState.offerAccepted"),
        description: t("tournaments.registrationState.offerAcceptedDescription"),
        tone: "neutral",
        icon: Info,
        details,
      };
    }

    const offerAvailable = registration.waitlistOfferStatus === "offered";
    return {
      title: offerAvailable
        ? t("tournaments.registrationState.spotAvailableTitle", {
            tournament: tournament.title,
          })
        : t("tournaments.registrationState.waitlistedTitle", {
            tournament: tournament.title,
          }),
      description: offerAvailable
        ? t("tournaments.registrationState.offerAvailable")
        : t("tournaments.registrationState.waitlistedDescription", {
            tournament: tournament.title,
          }),
      tone: "amber",
      icon: Clock3,
      details: [
        ...details,
        registration.waitlistPosition !== null
          ? t("tournaments.registrationState.waitlistPosition", {
              position: registration.waitlistPosition,
            })
          : null,
      ].filter((detail) => detail !== null),
    };
  }

  if (registration.status === "rejected") {
    return {
      title: t("tournaments.registrationState.notApproved"),
      description: t("tournaments.registrationState.notApprovedDescription"),
      tone: "red",
      icon: X,
      details,
    };
  }

  if (registration.status === "withdrawn") {
    return {
      title: t("tournaments.registrationState.withdrawn"),
      description: t("tournaments.registrationState.withdrawnDescription"),
      tone: "neutral",
      icon: X,
      details,
    };
  }

  if (registration.status === "manual_review") {
    return {
      title: t("tournaments.registrationState.manualReview"),
      description: t("tournaments.registrationState.manualReviewDescription"),
      tone: "neutral",
      icon: Info,
      details,
    };
  }

  return {
    title: t("tournaments.registrationState.submitted"),
    description: t("tournaments.registrationState.submittedDescription"),
    tone: "neutral",
    icon: Clock3,
    details,
  };
}

function ActionCard({ label, description, icon: Icon, onClick, disabled = false }: { label: string; description: string; icon: ElementType; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-disabled={disabled} className={classNames("flex min-h-16 w-full min-w-0 items-center gap-3 overflow-hidden border px-3 py-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300", disabled ? "cursor-not-allowed border-zinc-700 bg-zinc-900/80 text-zinc-500" : "border-orange-400/25 bg-orange-500/8 hover:border-orange-400/60 hover:bg-orange-500/15")}>
      <Icon size={20} className={classNames("shrink-0", disabled ? "text-zinc-500" : "text-orange-300")} />
      <span className="min-w-0">
        <span className={classNames("block break-words text-sm font-bold leading-5", disabled ? "text-zinc-400" : "text-white")}>{label}</span>
        <span className="mt-1 block break-words text-xs leading-5 text-zinc-400">{description}</span>
      </span>
    </button>
  );
}

function TopTabs({ activeTab, setActiveTab }: { activeTab: TabKey; setActiveTab: (tab: TabKey) => void }) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  return <nav aria-label={t("tournaments.tournamentNavigation")} className="border-y border-white/10">
    <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-3 lg:grid-cols-6">
      {tabs.map((tab) => <button key={tab.key} type="button" aria-pressed={activeTab === tab.key} onClick={() => setActiveTab(tab.key)} className={classNames("min-h-11 min-w-0 border-b-2 px-2 py-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-orange-300", activeTab === tab.key ? "border-orange-400 text-white" : "border-transparent text-zinc-400 hover:text-white")}>{t(`tournaments.tabs.${tab.key}`)}</button>)}
    </div>
  </nav>;
}

function Overview({ tournament, tournaments, activePanel, setActivePanel, selectedContext, onSelectTournament }: {
  tournament: TournamentCard; tournaments: TournamentCard[]; activePanel: OverviewPanelKey;
  setActivePanel: (panel: OverviewPanelKey) => void; selectedContext: ReactNode;
  onSelectTournament: (tournament: TournamentCard) => void;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const panelId = useId();
  const panels = overviewPanels.filter((item) => item.key !== "prizes" || hasPrize(tournament));
  const visiblePanel = activePanel === "prizes" && !hasPrize(tournament) ? "details" : activePanel;
  // Keep the existing selection/order, but leave resolved peers in the event
  // browser so historical records cannot crowd current competition artwork.
  const currentEvents = tournaments.filter((item) =>
    item.id === tournament.id || getTournamentEventSection(item.divisionStates) !== "resolved"
  );
  const events = currentEvents.some((item) => item.id === tournament.id) ? currentEvents : [tournament, ...currentEvents];
  const castingTab = tournament.casterCoverage?.some((record) => record.scope === "tournament") ? "media" : "brackets";
  const castingHref = `/tournaments?${new URLSearchParams({ tournament: tournament.slug, tab: castingTab })}`;
  return <div className="space-y-6">
    <PublishedTournamentGallery
      key={tournament.id}
      entries={events.map((item) => ({ tournament: item, status: localizeTournamentStatus(getPublicTournamentStatus(item), t), section: localizeTournamentEventSection(getTournamentEventSection(item.divisionStates), t) }))}
      selectedId={tournament.id}
      selectedContext={selectedContext}
      onSelect={onSelectTournament}
    />
    {tournament.casterCoverage?.length ? (
      <Link href={castingHref} prefetch={false}
        className="inline-flex min-h-11 max-w-full items-center gap-2 border border-orange-400/30 bg-black/60 px-4 py-2 text-sm font-bold text-orange-300 hover:text-orange-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300">
        <Radio size={16} aria-hidden="true" className="shrink-0" />{getCasterCoverageCopy(locale).coverage}
      </Link>
    ) : null}
    <section aria-label={t("tournaments.redesign.panelNavigation")} className="min-w-0 border border-white/12 bg-zinc-950/80 p-4 sm:p-5">
      <p className="mb-3 break-words text-xs font-semibold text-zinc-400">{t("tournaments.redesign.selectedEvent")} · {tournament.title}</p>
      <div role="tablist" aria-label={t("tournaments.redesign.panelNavigation")} className="flex flex-wrap gap-1 border-b border-white/10" onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (index < 0) return;
        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
        event.preventDefault();
        buttons[next]?.focus();
        setActivePanel(panels[next].key);
      }}>
        {panels.map((item) => <button key={item.key} type="button" role="tab" id={`${panelId}-${item.key}`} aria-controls={`${panelId}-content`} aria-selected={visiblePanel === item.key} tabIndex={visiblePanel === item.key ? 0 : -1} onClick={() => setActivePanel(item.key)} className={classNames("min-h-11 min-w-0 border-b-2 px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-orange-300", visiblePanel === item.key ? "border-orange-400 text-white" : "border-transparent text-zinc-400 hover:text-white")}>{t(`tournaments.panels.${item.key}`)}</button>)}
      </div>
      <div role="tabpanel" id={`${panelId}-content`} aria-labelledby={`${panelId}-${visiblePanel}`} tabIndex={0} className="mt-5 min-w-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-orange-300">{renderOverviewPanel(visiblePanel, tournament, t, locale)}</div>
    </section>
    <TournamentMapPoolViewer key={`maps-${tournament.id}`} tournamentTitle={tournament.title} pools={tournament.mapPools} />
    <TournamentArchive events={archiveEvents} />
  </div>;
}

function renderOverviewPanel(
  panel: OverviewPanelKey,
  tournament: TournamentCard,
  t: CompetitionTranslator,
  locale: Locale
) {
  const shared = "leading-7 text-zinc-300";
  if (panel === "rules") {
    return <TournamentRulesEssentials tournament={tournament} />;
  }
  if (panel === "prizes") {
    return (
      <div className={classNames("p-5", tournamentInsetCardClass)}>
        <Trophy className="text-amber-300" size={24} />
        <p className="mt-4 text-sm font-black uppercase tracking-wider text-amber-200">
          {t("tournaments.overview.prizes")}
        </p>
        <p className="mt-3 whitespace-pre-line break-words text-lg font-bold leading-8 text-white">
          {tournament.prizePool}
        </p>
      </div>
    );
  }
  if (panel === "schedule") {
    return <Timeline tournament={tournament} />;
  }
  if (panel === "contact") {
    return <div className={shared}>{tournament.contact}</div>;
  }
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Detail label={t("tournaments.overview.event")} value={tournament.title} />
      <Detail label={t("tournaments.overview.format")} value={tournament.format} />
      <Detail label={t("tournaments.overview.ruleFormat")} value={tournament.ruleFormatLabel} />
      <Detail label={t("tournaments.overview.registrationStatus")} value={localizeTournamentStatus(getPublicTournamentStatus(tournament), t)} />
      <Detail label={t("tournaments.overview.registrationOpens")} value={formatOptionalDateTime(tournament.registrationOpenAt, t("tournaments.overview.registrationOpenStatus"), locale)} />
      <Detail label={t("tournaments.overview.registrationCloses")} value={formatOptionalDateTime(tournament.registrationCloseAt, t("tournaments.overview.registrationCloseAdmin"), locale)} />
      <Detail label={t("tournaments.panels.schedule")} value={tournament.schedule[0]} />
      {hasPrize(tournament) && <Detail label={t("tournaments.overview.prizePool")} value={tournament.prizePool} />}
      <Detail label={t("tournaments.overview.approvedParticipants")} value={`${tournament.players} / ${tournament.maxPlayers}`} />
      {tournament.divisionStates.map((resolution) => (
        <Detail
          key={resolution.canonicalName}
          label={resolution.displayName}
          value={localizeTournamentDivisionState(resolution, t)}
        />
      ))}
      {tournament.brackets.map((bracket) => (
        <Detail key={bracket.name} label={bracket.name} value={t("tournaments.overview.cohortSummary", { requirement: bracket.requirement, active: bracket.activeCohortPlayers, capacity: bracket.activeCohortSize, approved: bracket.registeredPlayers, waitlisted: bracket.waitlistedPlayers })} />
      ))}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
return <div className="min-w-0 border-b border-white/8 py-2.5"><p className="text-xs font-semibold text-zinc-400">{label}</p><p className="mt-1 break-words text-sm leading-6 text-zinc-100">{value}</p></div>;
}

function Timeline({ tournament }: { tournament: TournamentCard }) {
  return <div className="space-y-3">{tournament.schedule.map((item, index) => <div key={item} className={classNames("flex items-center gap-3 p-4", tournamentInsetCardClass)}><div className="grid h-8 w-8 shrink-0 place-items-center border border-orange-400/25 bg-orange-500/10 text-xs font-black text-orange-200">{index + 1}</div><span className="break-words font-semibold text-zinc-200">{item}</span></div>)}</div>;
}

function Participants({ tournament }: { tournament: TournamentCard }) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const [query, setQuery] = useState("");
  const participantSections = useMemo(
    () =>
      tournament.brackets.map((bracket) => ({
        bracket,
        participants: tournament.participants.filter(
          (participant) => participant.bracketId === bracket.id
        ),
      })).map((section) => ({
        ...section,
        totalCount: section.participants.length,
      })),
    [tournament.brackets, tournament.participants]
  );
  const filteredByBracket = useMemo(() => {
      return participantSections.map((section) => ({
        ...section,
        participants: section.participants.filter((participant) =>
          tournamentParticipantMatchesQuery(participant, query)
        ),
      }));
    },
    [participantSections, query]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-xl font-black text-white">{t("tournaments.participants.title", { tournament: tournament.title })}</h2>
          <p className="mt-1 text-sm text-zinc-400">{t("tournaments.participants.description")}</p>
        </div>
        <div className="relative w-full md:w-80">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("tournaments.participants.search")} className="w-full rounded border border-white/12 bg-black/55 py-2 pl-10 pr-3 text-sm text-white outline-none transition focus:border-orange-400" />
        </div>
      </div>
      {filteredByBracket.map((section) => (
        <ParticipantSection
          key={section.bracket.id}
          title={t("tournaments.participants.bracketTitle", { bracket: section.bracket.name })}
          requirement={section.bracket.requirement}
          participants={section.participants}
          totalCount={section.totalCount}
        />
      ))}
    </div>
  );
}

function ParticipantSection({
  title,
  requirement,
  participants,
  totalCount,
}: {
  title: string;
  requirement: string;
  participants: TournamentParticipant[];
  totalCount: number;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-black text-white">{title}</h3>
          <p className="mt-1 text-sm text-zinc-500">{requirement}</p>
        </div>
        <StatusPill tone="neutral">
          {t("tournaments.participants.approvedCount", { count: totalCount })}
        </StatusPill>
      </div>
      <div className={classNames("mt-5", tournamentTableClass)}>
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-black/72 text-xs uppercase tracking-wider text-zinc-500">
            <tr><th className="px-4 py-3">#</th><th className="px-4 py-3">{t("tournaments.participants.player")}</th><th className="px-4 py-3">{t("tournaments.participants.country")}</th><th className="px-4 py-3">ELO</th><th className="px-4 py-3">{t("tournaments.participants.status")}</th></tr>
          </thead>
          <tbody className="divide-y divide-white/10 bg-black/30">
            {participants.map((participant, index) => <tr key={participant.registrationId} className="transition hover:bg-orange-500/12"><td className="px-4 py-3 font-mono text-zinc-400">#{formatNumber(index + 1, locale)}</td><td className="px-4 py-3"><ParticipantIdentity participant={participant} className="font-bold text-white" /></td><td className="px-4 py-3 text-zinc-300">{formatParticipantFact(participant.country, locale)}</td><td className="px-4 py-3 text-zinc-300">{formatParticipantFact(participant.elo, locale)}</td><td className="px-4 py-3"><StatusPill tone="green">{t("tournaments.participants.approved")}</StatusPill></td></tr>)}
            {participants.length === 0 && <tr><td colSpan={5} className="px-4 py-10 text-center text-zinc-500">{t("tournaments.participants.empty")}</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function ParticipantIdentity({
  participant,
  className,
}: {
  participant: TournamentParticipant;
  className: string;
}) {
  if (!participant.profileHref) {
    return <span className={className}>{participant.name}</span>;
  }

  return (
    <Link
      href={participant.profileHref}
      className={classNames(
        className,
        "rounded-sm underline decoration-orange-400/45 underline-offset-4 transition hover:text-orange-200 hover:decoration-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
      )}
    >
      {participant.name}
    </Link>
  );
}

function AuthenticatedMatchDiceRollOff({
  matchId,
  forceReadOnly = false,
}: {
  matchId: string;
  forceReadOnly?: boolean;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const { isSignedIn } = useAuth();
  const loadSnapshot = useCallback(
    async (
      requestedMatchId: string,
      signal?: AbortSignal
    ): Promise<MatchDiceLoadResult> => {
      if (!isSignedIn) {
        return {
          ok: false,
          message: t("tournaments.brackets.signInWorkspace"),
        };
      }

      try {
        signal?.throwIfAborted();
        const result = await getMatchDiceHistory(requestedMatchId);
        signal?.throwIfAborted();
        return result.ok ? result : { ok: false, message: t("dice.historyUnavailable") };
      } catch {
        return {
          ok: false,
          message: signal?.aborted
            ? t("dice.loadError")
            : t("dice.historyUnavailable"),
        };
      }
    },
    [isSignedIn, t]
  );

  return (
    <MatchDiceRollOff
      matchId={matchId}
      loadSnapshot={loadSnapshot}
      rollDice={rollMatchDice}
      forceReadOnly={forceReadOnly}
    />
  );
}

function Brackets({
  tournament,
  viewer,
  matchResultSubmissions,
  matchResultReportGroups,
  focusedMatchId,
  unreadByMatchId,
}: {
  tournament: TournamentCard;
  viewer: TournamentViewer;
  matchResultSubmissions: MatchResultSubmission[];
  matchResultReportGroups: MatchResultReportGroup[];
  focusedMatchId: string | null;
  unreadByMatchId: MatchRoomUnreadMap;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const pinnedRoomId = useSearchParams()?.get("room") ?? null;
  const participantsById = new Map(
    tournament.bracketParticipants.map((participant) => [
      participant.registrationId,
      participant,
    ])
  );
  const [selectedAdminMatchId, setSelectedAdminMatchId] =
    useState<string | null>(null);
  const [selectedPlayerMatchId, setSelectedPlayerMatchId] =
    useState<string | null>(null);
  const terminalTournament = isTournamentTerminalStatus(
    tournament.statusValue
  ) || tournament.statusValue === "completed";
  const selectedAdminBracket =
    selectedAdminMatchId === null
      ? null
      : tournament.generatedBrackets.find((generated) =>
          generated.matches.some((match) => match.id === selectedAdminMatchId)
        ) ?? null;
  const selectedAdminMatch =
    selectedAdminBracket === null
      ? null
      : selectedAdminBracket.matches.find(
          (match) => match.id === selectedAdminMatchId
        ) ?? null;

  useEffect(() => {
    if (!focusedMatchId || !window.matchMedia("(min-width: 1024px)").matches) {
      return;
    }

    window.requestAnimationFrame(() => {
      const focusedBracket = tournament.generatedBrackets.find((generated) =>
        generated.matches.some((match) => match.id === focusedMatchId)
      );
      const focusedMatch = focusedBracket?.matches.find(
        (match) => match.id === focusedMatchId
      );
      const viewerOwnsMatch = Boolean(
        focusedMatch &&
          viewer.registrationIds.some(
            (registrationId) =>
              registrationId === focusedMatch.playerOneRegistrationId ||
              registrationId === focusedMatch.playerTwoRegistrationId
          )
      );

      if (
        focusedMatch &&
        (viewerOwnsMatch || Boolean(pinnedRoomId && !viewer.isAdmin && viewer.registrationIds.length))
      ) {
        setSelectedPlayerMatchId(focusedMatchId);
      } else if (viewer.isAdmin) {
        setSelectedAdminMatchId(focusedMatchId);
      }
      document
        .getElementById(`match-desktop-${focusedMatchId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [focusedMatchId, pinnedRoomId, tournament.generatedBrackets, viewer]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-black text-white">{tournament.title} — {t("tournaments.brackets.title")}</h2>
          <p className="mt-1 text-sm text-zinc-400">{tournament.brackets.map((bracket) => `${bracket.name}: ${bracket.requirement}`).join(" - ")}</p>
        </div>
        <StatusPill tone={tournament.generatedBrackets.length > 0 ? "green" : "amber"}>
          {tournament.generatedBrackets.length > 0
            ? t("tournaments.brackets.generated")
            : t("tournaments.brackets.awaitingGeneration")}
        </StatusPill>
      </div>
      {tournament.brackets.map((bracket) => {
        const coverage = tournament.casterCoverage?.filter((record) => record.scope === "tournament" || record.division_id === bracket.id);
        const divisionState = getTournamentDivisionStateForBracket(
          tournament,
          bracket.id
        );
        const generated = tournament.generatedBrackets.find(
          (item) => item.tournamentBracketId === bracket.id
        );
        const approvedCount = tournament.participants.filter(
          (participant) => participant.bracketId === bracket.id
        ).length;
        const champion = generated
          ? getBracketChampion(generated, participantsById)
          : null;
        const completedWithoutChampion = generated
          ? isBracketCompletedWithoutChampion(generated)
          : false;
        const hasVisibleResultHistory = Boolean(
          generated &&
            (matchResultSubmissions.some((submission) =>
              generated.matches.some(
                (match) => match.id === submission.matchId
              )
            ) ||
              matchResultReportGroups.some((reportGroup) =>
                generated.matches.some(
                  (match) => match.id === reportGroup.matchId
                )
              ))
        );
        const hasOwnedMatch = Boolean(
          generated?.matches.some(
            (match) =>
              viewer.registrationIds.includes(
                match.playerOneRegistrationId ?? ""
              ) ||
              viewer.registrationIds.includes(
                match.playerTwoRegistrationId ?? ""
              )
          )
        );
        const canOpenResults = Boolean(
          generated &&
            (hasOwnedMatch || (!viewer.isAdmin && hasVisibleResultHistory) || Boolean(pinnedRoomId && generated.matches.some((match) => match.id === focusedMatchId)))
        );
        return (
          <Card key={bracket.id} className="overflow-visible">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-4">
                  <h3 className="text-lg font-black text-white">
                    {bracket.name}
                  </h3>
                  <TournamentDivisionStatePill resolution={divisionState} />
                  {generated && canOpenResults && (
                    <BracketMatchResultsWorkspace
                      bracketName={bracket.name}
                      bracketFormat={generated.format}
                      matches={generated.matches}
                      participantsById={participantsById}
                      viewer={viewer}
                      matchResultSubmissions={matchResultSubmissions}
                      matchResultReportGroups={matchResultReportGroups}
                      readOnly={terminalTournament}
                      selectedMatchId={
                        generated.matches.some(
                          (match) => match.id === selectedPlayerMatchId
                        )
                          ? selectedPlayerMatchId
                          : null
                      }
                      onSelectedMatchChange={setSelectedPlayerMatchId}
                    />
                  )}
                </div>
                <p className="mt-1 text-sm text-zinc-400">
                  {generated
                    ? t("bracketSummary.playerSlots", {
                        format: formatCompetitionFormat(generated.format, t),
                        count: formatNumber(generated.slotCount, locale),
                      })
                    : t("bracketSummary.approvedMinimum", {
                        count: formatNumber(approvedCount, locale),
                      })}
                </p>
              </div>
              {generated && (
                <span className="text-xs uppercase tracking-wider text-zinc-500">
                  {t("tournaments.brackets.generated")} {formatDateTime(generated.generatedAt, locale)}
                </span>
              )}
            </div>
            {champion && (
              <ChampionPresentation
                bracketName={bracket.name}
                champion={champion}
              />
            )}
            {completedWithoutChampion && (
              <NoChampionPresentation bracketName={bracket.name} />
            )}
            {coverage?.length ? <DivisionCasterCoverage divisionId={bracket.id} records={coverage} locale={locale} /> : null}
            {!generated ? (
              <p className="mt-6 border border-white/12 p-8 text-center text-zinc-500">
                {t("tournaments.brackets.empty")}
              </p>
            ) : generated.format === "round_robin" ? (
              <RoundRobinBracket
                coverage={coverage?.length ? { divisionId: bracket.id, records: coverage } : undefined}
                matches={generated.matches}
                unreadByMatchId={unreadByMatchId}
                viewerRegistrationIds={viewer.registrationIds}
                onPlayerMatchSelect={(match) => setSelectedPlayerMatchId(match.id)}
                standings={generated.standings}
                participantsById={participantsById}
                adminReadOnly={terminalTournament}
                onAdminMatchSelect={
                  viewer.isAdmin
                    ? (match) => setSelectedAdminMatchId(match.id)
                    : undefined
                }
              />
            ) : (
              <SingleEliminationBracket
                coverage={coverage?.length ? { divisionId: bracket.id, records: coverage } : undefined}
                matches={generated.matches}
                participantsById={participantsById}
                adminReadOnly={terminalTournament}
                focusedMatchId={focusedMatchId}
                anchorPrefix="match-desktop"
                unreadByMatchId={unreadByMatchId}
                viewerRegistrationIds={viewer.registrationIds}
                onPlayerMatchSelect={(match) =>
                  setSelectedPlayerMatchId(match.id)
                }
                onAdminMatchSelect={
                  viewer.isAdmin
                    ? (match) => setSelectedAdminMatchId(match.id)
                    : undefined
                }
              />
            )}
          </Card>
        );
      })}
      {viewer.isAdmin && selectedAdminMatch && (
        <AdminMatchManagementModal
          tournament={tournament}
          match={selectedAdminMatch}
          bracketFormat={selectedAdminBracket?.format ?? "single_elimination"}
          participantsById={participantsById}
          viewer={viewer}
          submissions={matchResultSubmissions.filter(
            (submission) => submission.matchId === selectedAdminMatch.id
          )}
          reportGroups={matchResultReportGroups.filter(
            (reportGroup) => reportGroup.matchId === selectedAdminMatch.id
          )}
          readOnly={terminalTournament}
          onClose={() => setSelectedAdminMatchId(null)}
        />
      )}
    </div>
  );
}

export function BracketMatchResultsWorkspace({
  bracketName,
  bracketFormat,
  matches,
  participantsById,
  viewer,
  matchResultSubmissions,
  matchResultReportGroups,
  readOnly = false,
  selectedMatchId = null,
  onSelectedMatchChange,
}: {
  bracketName: string;
  bracketFormat: GeneratedTournamentBracket["format"];
  matches: GeneratedTournamentMatch[];
  participantsById: Map<string, TournamentParticipant>;
  viewer: TournamentViewer;
  matchResultSubmissions: MatchResultSubmission[];
  matchResultReportGroups: MatchResultReportGroup[];
  readOnly?: boolean;
  selectedMatchId?: string | null;
  onSelectedMatchChange?: (matchId: string | null) => void;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const roomSearchParams = useSearchParams();
  const pinnedRoomId = roomSearchParams?.get("match") === selectedMatchId ? roomSearchParams?.get("room") ?? null : null;
  const [manualOpen, setManualOpen] = useState(false);
  const dialogTitleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const portalRoot =
    typeof document === "undefined" ? null : document.body;
  const visibleMatches = matches.filter((match) => {
    const canSubmit = viewer.registrationIds.some(
      (registrationId) =>
        registrationId === match.playerOneRegistrationId ||
        registrationId === match.playerTwoRegistrationId
    );
    const hasVisibleSubmission = matchResultSubmissions.some(
      (submission) => submission.matchId === match.id
    );
    const hasVisibleReportGroup = matchResultReportGroups.some(
      (reportGroup) => reportGroup.matchId === match.id
    );
    return (
      canSubmit ||
      hasVisibleSubmission ||
      hasVisibleReportGroup ||
      Boolean(pinnedRoomId && match.id === selectedMatchId)
    );
  });
  const workspaceMatches = selectedMatchId
    ? visibleMatches.filter((match) => match.id === selectedMatchId)
    : visibleMatches;
  const open =
    manualOpen || Boolean(selectedMatchId && workspaceMatches.length === 1);
  const pendingCount = workspaceMatches.reduce(
    (total, match) =>
      total +
      matchResultSubmissions.filter(
        (submission) =>
          submission.matchId === match.id &&
          submission.status === "pending"
      ).length +
      matchResultReportGroups.filter(
        (reportGroup) =>
          reportGroup.matchId === match.id &&
          ["pending_confirmation", "disputed", "under_review"].includes(
            reportGroup.status
          ) &&
          reportGroup.finalizedAt === null
      ).length,
    0
  );

  const closeWorkspace = useCallback(() => {
    setManualOpen(false);
    onSelectedMatchChange?.(null);
  }, [onSelectedMatchChange]);

  useEffect(() => {
    if (!open) return;

    const opener =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleDialogKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        closeWorkspace();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          "button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]"
        ) ?? []
      ).filter((element) => element.tabIndex >= 0);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleDialogKeyDown);
    closeButtonRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleDialogKeyDown);
      if (opener?.isConnected) opener.focus();
    };
  }, [closeWorkspace, open]);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          onSelectedMatchChange?.(null);
          setManualOpen(true);
        }}
        className="inline-flex items-center gap-2 rounded-xl border border-orange-400/40 bg-orange-500/10 px-4 py-2 text-xs font-black uppercase tracking-wider text-orange-100 transition hover:border-orange-300 hover:bg-orange-500/20 hover:shadow-[0_0_24px_rgba(249,115,22,0.15)]"
      >
        <Swords size={15} />
        {t("tournaments.brackets.matchResults")}
        {pendingCount > 0 && (
          <span className="grid h-5 min-w-5 place-items-center rounded-full bg-amber-400 px-1 text-[10px] text-black">
            {pendingCount}
          </span>
        )}
      </button>

      {portalRoot &&
        createPortal(
          <AnimatePresence>
            {open && (
              <div className="fixed inset-x-0 top-0 z-[9999] grid h-[100dvh] place-items-center p-2 [padding-bottom:max(0.5rem,env(safe-area-inset-bottom))] [padding-left:max(0.5rem,env(safe-area-inset-left))] [padding-right:max(0.5rem,env(safe-area-inset-right))] [padding-top:max(0.5rem,env(safe-area-inset-top))] sm:p-6">
                <motion.button
                  type="button"
                  aria-label={t("tournaments.brackets.closeMatchWorkspace")}
                  onClick={closeWorkspace}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 h-full w-full cursor-default bg-black/85 backdrop-blur-md"
                />
                <motion.section
                  ref={dialogRef}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={dialogTitleId}
                  initial={{ opacity: 0, scale: 0.96, y: 20 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97, y: 12 }}
                  transition={{ duration: 0.22 }}
                  className="relative flex h-full max-h-full w-full max-w-5xl flex-col overflow-hidden border border-orange-400/30 bg-[radial-gradient(circle_at_top_right,rgba(249,115,22,0.14),transparent_32%),linear-gradient(145deg,rgba(12,12,12,0.98),rgba(0,0,0,0.99))] shadow-[0_0_90px_rgba(0,0,0,0.68)] sm:h-[90dvh]"
                >
                  <header className="relative shrink-0 border-b border-white/10 px-6 py-5 sm:px-8 sm:py-6">
                    <div className="absolute inset-y-0 left-0 w-1 bg-orange-500 shadow-[0_0_24px_rgba(249,115,22,0.9)]" />
                    <div className="flex items-start justify-between gap-5">
                      <div>
                        <p className="text-xs font-black uppercase tracking-[0.3em] text-orange-300">
                          {readOnly
                            ? t("tournaments.brackets.matchHistory")
                            : t("tournaments.brackets.matchWorkspace")}
                        </p>
                        <h2
                          id={dialogTitleId}
                          className="mt-2 text-2xl font-black text-white sm:text-3xl"
                        >
                          {bracketName} — {t("tournaments.brackets.matchWorkspace")}
                        </h2>
                        <p className="mt-2 text-sm text-zinc-400">
                          {readOnly
                            ? t("tournaments.brackets.matchWorkspaceDescription")
                            : bracketFormat === "single_elimination"
                              ? t("tournaments.brackets.matchWorkspacePlayer")
                              : t("tournaments.brackets.matchWorkspaceRoundRobin")}
                        </p>
                      </div>
                      <button
                        ref={closeButtonRef}
                        type="button"
                        onClick={closeWorkspace}
                        className="shrink-0 rounded-xl border border-white/10 bg-white/5 p-3 text-zinc-300 transition hover:border-orange-400/50 hover:bg-orange-500/10 hover:text-white"
                        aria-label={t("tournaments.brackets.closeMatchWorkspace")}
                      >
                        <X size={20} />
                      </button>
                    </div>
                    <div className="mt-5 flex flex-wrap gap-3 text-xs font-bold uppercase tracking-wider text-zinc-400">
                      <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5">
                        {t(
                          selectPlural(workspaceMatches.length, locale) === "one"
                            ? "tournaments.workspace.matchCount"
                            : "tournaments.workspace.matchCountPlural",
                          { count: workspaceMatches.length }
                        )}
                      </span>
                      <span className="rounded-full border border-amber-400/20 bg-amber-500/10 px-3 py-1.5 text-amber-200">
                        {t(
                          selectPlural(pendingCount, locale) === "one"
                            ? "tournaments.workspace.pendingCount"
                            : "tournaments.workspace.pendingCountPlural",
                          { count: pendingCount }
                        )}
                      </span>
                    </div>
                  </header>

                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 sm:py-8">
                    <div className="space-y-7">
                      {workspaceMatches.map((match) => {
                        const playerOne = match.playerOneRegistrationId
                          ? participantsById.get(
                              match.playerOneRegistrationId
                            )
                          : null;
                        const playerTwo = match.playerTwoRegistrationId
                          ? participantsById.get(
                              match.playerTwoRegistrationId
                            )
                          : null;
                        return (
                          <article
                            key={match.id}
                            className="min-w-0 border border-white/12 bg-black/45 p-3 shadow-xl shadow-black/20 sm:p-7"
                          >
                            <div className="mb-6 flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-black uppercase tracking-[0.24em] text-orange-300">
                                  {t("tournaments.workspace.matchup", {
                                    round: localizeBracketRoundName(
                                      match.roundName,
                                      t
                                    ),
                                    number: match.matchNumber,
                                  })}
                                  {" · "}
                                  {t("resultUx.bestOf", { count: match.seriesBestOf })}
                                </p>
                                <h3 className="mt-2 break-words text-xl font-black text-white">
                                  {playerOne?.name ?? t("tournaments.workspace.tbd")}{" "}
                                  <span className="px-2 text-orange-300">
                                    {t("tournaments.workspace.versus")}
                                  </span>{" "}
                                  {playerTwo?.name ?? t("tournaments.workspace.tbd")}
                                </h3>
                              </div>
                              <MatchStatus
                                status={
                                  toDisplayMatch(match, participantsById)
                                    .status
                                }
                              />
                            </div>
                            {bracketFormat === "single_elimination" && (
                              <div className="mb-5">
                                <MatchDeadlinePresentation match={match} />
                              </div>
                            )}
                            {bracketFormat === "single_elimination" &&
                              selectedMatchId === match.id &&
                              match.activationVersion > 0 && (
                                <div className="mb-6">
                                  <AuthenticatedMatchDiceRollOff
                                    matchId={match.id}
                                    forceReadOnly={readOnly}
                                  />
                                </div>
                              )}
                            <MatchRoom
                              matchId={match.id}
                              roomId={match.id === selectedMatchId ? pinnedRoomId : null}
                              participants={Array.from(participantsById.values(), (participant) => ({
                                registrationId: participant.registrationId,
                                name: participant.name,
                              }))}
                              footer={(room) => room?.viewerRegistrationId ? (
                                <MatchRoomSupportFooter
                                  key={room.id}
                                  matchId={match.id}
                                  roomId={room.id}
                                  roomRevision={room.roomRevision}
                                />
                              ) : null}
                            />
                            <MatchResultControls
                              match={match}
                              viewerRegistrationId={
                                viewer.registrationIds.find(
                                  (registrationId) =>
                                    registrationId === match.playerOneRegistrationId ||
                                    registrationId === match.playerTwoRegistrationId
                                ) ?? null
                              }
                              deadlineManaged={
                                bracketFormat === "single_elimination"
                              }
                              participantsById={participantsById}
                              isAdmin={false}
                              canSubmit={
                                !readOnly &&
                                viewer.registrationIds.some(
                                  (registrationId) =>
                                    registrationId ===
                                      match.playerOneRegistrationId ||
                                    registrationId ===
                                      match.playerTwoRegistrationId
                                )
                              }
                              submissions={matchResultSubmissions.filter(
                                (submission) =>
                                  submission.matchId === match.id
                              )}
                              reportGroups={matchResultReportGroups.filter(
                                (reportGroup) =>
                                  reportGroup.matchId === match.id
                              )}
                              presentation="workspace"
                            />
                          </article>
                        );
                      })}
                    </div>
                  </div>
                </motion.section>
              </div>
            )}
          </AnimatePresence>,
          portalRoot
        )}
    </>
  );
}

export function AdminMatchManagementModal(props: ComponentProps<typeof AdminMatchManagementDialog>) {
  const roomSearchParams = useSearchParams();
  const pinnedRoomId = roomSearchParams?.get("match") === props.match.id ? roomSearchParams?.get("room") ?? null : null;
  return <AdminMatchManagementDialog {...props} roomId={props.roomId ?? pinnedRoomId} diceHistory={
    props.bracketFormat === "single_elimination" && props.match.activationVersion > 0
      ? <AuthenticatedMatchDiceRollOff matchId={props.match.id} forceReadOnly />
      : null
  } />;
}

function ChampionPresentation({
  bracketName,
  champion,
}: {
  bracketName: string;
  champion: TournamentParticipant;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const sparks = Array.from({ length: 18 }, (_, index) => ({
    left: `${6 + ((index * 17) % 88)}%`,
    delay: (index % 6) * 0.18,
    duration: 2.4 + (index % 4) * 0.35,
  }));

  return (
    <motion.section
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      className="relative isolate mt-6 overflow-visible border border-white/12 bg-[radial-gradient(circle_at_50%_0%,rgba(251,146,60,0.28),transparent_42%),linear-gradient(135deg,rgba(28,15,8,0.98),rgba(2,6,23,0.98)_62%,rgba(67,20,7,0.92))] px-6 py-9 text-center shadow-[0_0_55px_rgba(249,115,22,0.24),inset_0_1px_0_rgba(255,255,255,0.12)]"
    >
      <div className="pointer-events-none absolute -inset-8 -z-10 bg-[radial-gradient(circle,rgba(249,115,22,0.18),transparent_62%)] blur-xl" />
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {sparks.map((spark, index) => (
          <motion.span
            key={index}
            aria-hidden="true"
            className="absolute bottom-0 h-1.5 w-1.5 rounded-full bg-orange-300 shadow-[0_0_10px_rgba(251,146,60,0.95)]"
            style={{ left: spark.left }}
            animate={{
              y: [10, -150 - (index % 5) * 18],
              x: [0, ((index % 3) - 1) * 34],
              opacity: [0, 1, 0],
              scale: [0.5, 1.2, 0.2],
            }}
            transition={{
              duration: spark.duration,
              delay: spark.delay,
              repeat: Infinity,
              ease: "easeOut",
            }}
          />
        ))}
      </div>

      <motion.div
        animate={{
          filter: [
            "drop-shadow(0 0 8px rgba(251,146,60,0.45))",
            "drop-shadow(0 0 20px rgba(251,146,60,0.9))",
            "drop-shadow(0 0 8px rgba(251,146,60,0.45))",
          ],
        }}
        transition={{ duration: 2.4, repeat: Infinity }}
        className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-orange-300/60 bg-orange-500/15"
      >
        <Crown size={34} className="text-orange-200" />
      </motion.div>

      <p className="mt-5 text-xs font-black uppercase tracking-[0.42em] text-orange-300">
        {t("bracketPresentation.tournamentWinner")}
      </p>
      <h3 className="mt-3 break-words text-4xl font-black uppercase tracking-tight text-white drop-shadow-[0_0_18px_rgba(251,146,60,0.5)] sm:text-5xl">
        {champion.name}
      </h3>
      <p className="mt-3 text-sm font-black uppercase tracking-[0.28em] text-orange-100">
        {t("bracketPresentation.victoriousCommander")}
      </p>
      <div className="mx-auto mt-5 h-px max-w-md bg-gradient-to-r from-transparent via-orange-300/80 to-transparent" />
      <p className="mt-4 text-xs font-bold uppercase tracking-wider text-zinc-400">
        {t("bracketPresentation.champion", { bracket: bracketName })}
      </p>
    </motion.section>
  );
}

function getBracketChampion(
  bracket: GeneratedTournamentBracket,
  participantsById: Map<string, TournamentParticipant>
) {
  if (bracket.matches.length === 0) {
    return null;
  }

  let winnerRegistrationId: string | null = null;

  if (bracket.format === "single_elimination") {
    const finalMatch = bracket.matches
      .slice()
      .sort(
        (left, right) =>
          right.roundNumber - left.roundNumber ||
          right.matchNumber - left.matchNumber
      )[0];

    if (finalMatch?.status !== "completed") {
      return null;
    }

    winnerRegistrationId = finalMatch.winnerRegistrationId;
  } else {
    if (bracket.matches.some((match) => match.status !== "completed")) {
      return null;
    }

    const leader = bracket.standings
      .slice()
      .sort(
        (left, right) =>
          (left.rank ?? Number.MAX_SAFE_INTEGER) -
            (right.rank ?? Number.MAX_SAFE_INTEGER) ||
          right.points - left.points ||
          right.wins - left.wins
      )[0];
    winnerRegistrationId = leader?.registrationId ?? null;
  }

  return winnerRegistrationId
    ? participantsById.get(winnerRegistrationId) ?? null
    : null;
}

function isBracketCompletedWithoutChampion(
  bracket: GeneratedTournamentBracket
) {
  if (bracket.format !== "single_elimination" || bracket.matches.length === 0) {
    return false;
  }

  const finalMatch = bracket.matches
    .slice()
    .sort(
      (left, right) =>
        right.roundNumber - left.roundNumber ||
        right.matchNumber - left.matchNumber
    )[0];

  return (
    finalMatch?.status === "completed" &&
    !finalMatch.winnerRegistrationId &&
    ["deadline_double_forfeit", "empty_feeder"].includes(
      finalMatch.outcomeType ?? ""
    )
  );
}

function NoChampionPresentation({ bracketName }: { bracketName: string }) {
  const t = useOptionalTranslations("competition", competitionEnglish);

  return (
    <section className="mt-6 border border-zinc-500/30 bg-zinc-500/[0.06] px-5 py-6 text-center">
      <p className="text-xs font-black uppercase tracking-[0.3em] text-zinc-400">
        {t("bracketPresentation.divisionComplete")}
      </p>
      <h3 className="mt-2 text-xl font-black text-white">
        {t("bracketPresentation.noChampion")}
      </h3>
      <p className="mt-2 text-sm leading-6 text-zinc-400">
        {t("bracketPresentation.noChampionDescription", {
          bracket: bracketName,
        })}
      </p>
    </section>
  );
}

type BracketCoverage = { divisionId: string; records: readonly CasterCoverageAssignment[] };

export function SingleEliminationBracket({
  matches,
  participantsById,
  adminReadOnly,
  onAdminMatchSelect,
  onPlayerMatchSelect,
  viewerRegistrationIds,
  focusedMatchId,
  anchorPrefix,
  unreadByMatchId,
  coverage,
}: {
  matches: GeneratedTournamentMatch[];
  participantsById: Map<string, TournamentParticipant>;
  adminReadOnly: boolean;
  onAdminMatchSelect?: (match: GeneratedTournamentMatch) => void;
  onPlayerMatchSelect?: (match: GeneratedTournamentMatch) => void;
  viewerRegistrationIds: string[];
  focusedMatchId: string | null;
  anchorPrefix: "match-desktop" | "match-mobile";
  unreadByMatchId?: MatchRoomUnreadMap;
  coverage?: BracketCoverage;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const rounds = Array.from(
    matches.reduce((groups, match) => {
      const group = groups.get(match.roundName) ?? [];
      group.push(match);
      groups.set(match.roundName, group);
      return groups;
    }, new Map<string, GeneratedTournamentMatch[]>())
  )
    .map(([name, roundMatches]) => ({
      name,
      number: roundMatches[0]?.roundNumber ?? 0,
      matches: roundMatches
        .slice()
        .sort((left, right) => left.matchNumber - right.matchNumber),
    }))
    .sort((left, right) => left.number - right.number);
  const liveRound = rounds.find((round) =>
    round.matches.some((match) => match.status === "in_progress")
  );
  const activeRound =
    liveRound ??
    rounds.find((round) =>
      round.matches.some((match) => match.status !== "completed")
    ) ??
    rounds.at(-1);
  const { boardRef, layout } = useBracketLayout(
    rounds.map((round) => round.matches.map((match) => match.id))
  );

  return (
    <div data-bracket-scroll className={classNames("relative mt-6 overflow-x-auto p-5", tournamentInsetCardClass)}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-4">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.24em] text-orange-300">
            {t("bracketPresentation.liveBracket")}
          </p>
          <p className="mt-1 text-sm text-zinc-400">
            {t("bracketPresentation.liveBracketDescription")}
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs font-bold uppercase tracking-wider text-zinc-500">
          <span className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-orange-400 shadow-[0_0_10px_rgba(251,146,60,0.8)]" />
            {t("bracketPresentation.activeRound")}
          </span>
          <span className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            {t("bracketPresentation.completed")}
          </span>
        </div>
      </div>

      <div
        ref={boardRef}
        data-bracket-board
        className="grid min-w-max gap-x-14 gap-y-4"
        style={{
          gridTemplateColumns: `repeat(${rounds.length}, minmax(260px, 280px))`,
          gridTemplateRows: "auto auto",
        }}
      >
        {rounds.map((round, roundIndex) => {
          const isActive = activeRound?.number === round.number;
          return (
            <motion.section
              key={round.number}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.35, delay: roundIndex * 0.07 }}
              className="row-span-2 grid min-w-0 grid-cols-1 grid-rows-subgrid"
            >
              <div
                className={classNames(
                  "border px-4 py-3 backdrop-blur",
                  isActive
                    ? "border-white/12 bg-orange-500/10 shadow-xl shadow-black/10"
                    : "border-white/12 bg-black/45 shadow-xl shadow-black/10"
                )}
              >
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-zinc-500">
                  {t("bracketPresentation.roundNumber", {
                    number: formatNumber(round.number, locale),
                  })}
                </p>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <h4 className={classNames("font-black", isActive ? "text-orange-200" : "text-white")}>
                    {localizeBracketRoundName(round.name, t)}
                  </h4>
                  {isActive && (
                    <StatusPill tone="amber">
                      {t("bracketPresentation.active")}
                    </StatusPill>
                  )}
                </div>
              </div>

              <div
                data-bracket-round={roundIndex}
                className="relative flex min-w-0 flex-col gap-6"
                style={layout ? { height: layout.height } : undefined}
              >
                {layout && rounds[roundIndex + 1] && (
                  <svg
                    aria-hidden="true"
                    className="pointer-events-none absolute left-full top-0 h-full w-14 overflow-visible text-slate-600"
                    viewBox={`0 0 56 ${layout.height}`}
                    preserveAspectRatio="none"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1"
                  >
                    {round.matches.map((match, matchIndex) => {
                      const target = rounds[roundIndex + 1].matches[Math.floor(matchIndex / 2)];
                      if (!target) return null;
                      return (
                        <path
                          key={match.id}
                          data-bracket-connector={match.id}
                          data-target-match={target.id}
                          d={`M0 ${layout.positions[match.id].anchor} H28 V${layout.positions[target.id].anchor} H56`}
                        />
                      );
                    })}
                  </svg>
                )}
                {round.matches.map((match, matchIndex) => (
                  <ModernBracketMatch
                    key={match.id}
                    match={toDisplayMatch(match, participantsById)}
                    deadlineMatch={match}
                    unread={unreadByMatchId?.get(match.id)}
                    anchorId={`${anchorPrefix}-${match.id}`}
                    focused={focusedMatchId === match.id}
                    isActiveRound={isActive}
                    position={layout?.positions[match.id]}
                    roundIndex={roundIndex}
                    matchIndex={matchIndex}
                    adminReadOnly={adminReadOnly}
                    coverage={coverage ? (
                      <MatchCasterCoverage {...coverage} matchId={match.id} locale={locale} />
                    ) : null}
                    onAdminSelect={
                      onAdminMatchSelect
                        ? () => onAdminMatchSelect(match)
                        : undefined
                    }
                    onPlayerSelect={
                      onPlayerMatchSelect &&
                      match.activationVersion > 0 &&
                      viewerRegistrationIds.some(
                        (registrationId) =>
                          registrationId === match.playerOneRegistrationId ||
                          registrationId === match.playerTwoRegistrationId
                      )
                        ? () => onPlayerMatchSelect(match)
                        : undefined
                    }
                  />
                ))}
              </div>
            </motion.section>
          );
        })}
      </div>
    </div>
  );
}

function ModernBracketMatch({
  match,
  deadlineMatch,
  anchorId,
  focused,
  isActiveRound,
  position,
  roundIndex,
  matchIndex,
  adminReadOnly,
  onAdminSelect,
  onPlayerSelect,
  unread,
  coverage,
}: {
  match: Match;
  deadlineMatch: GeneratedTournamentMatch;
  anchorId: string;
  focused: boolean;
  isActiveRound: boolean;
  position?: BracketCardPosition;
  roundIndex: number;
  matchIndex: number;
  adminReadOnly: boolean;
  onAdminSelect?: () => void;
  onPlayerSelect?: () => void;
  unread?: MatchRoomUnreadItem;
  coverage?: ReactNode;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const attention = onPlayerSelect && !adminReadOnly && match.status !== "complete" ? unread : undefined;
  const card = (
    <div
      id={anchorId}
      className={classNames(
        "overflow-hidden border bg-[linear-gradient(145deg,rgba(255,255,255,0.06),rgba(8,8,8,0.86))] text-left shadow-2xl shadow-black/30 backdrop-blur transition-colors",
        attention && matchRoomAttentionClass,
        (onAdminSelect || onPlayerSelect) &&
          "hover:border-orange-300/80",
        focused && "ring-2 ring-orange-300 ring-offset-4 ring-offset-black",
        match.status === "live"
          ? "border-orange-400/80 shadow-[0_0_28px_rgba(249,115,22,0.22)]"
          : match.status === "pending_review"
            ? "border-amber-400/50 shadow-[0_0_22px_rgba(251,191,36,0.12)]"
            : match.status === "complete"
              ? "border-emerald-500/30 shadow-black/30"
              : isActiveRound
                ? "border-orange-500/35 shadow-[0_0_18px_rgba(249,115,22,0.10)]"
                : "border-white/10 shadow-black/30"
      )}
    >
      <div data-bracket-core>
        <div className="flex items-center justify-between border-b border-white/5 bg-white/[0.03] px-3 py-2">
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-500">
            {onAdminSelect && !onPlayerSelect
              ? `Match ${match.id}`
              : t("tournaments.brackets.matchLabel", { id: match.id })}
          </span>
          <div className="flex items-center gap-2">
            {onAdminSelect && (
              <span className="rounded border border-orange-400/25 bg-orange-500/10 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-orange-200">
                {adminReadOnly ? "Inspect" : "Manage"}
              </span>
            )}
            {onPlayerSelect && (
              <span className="rounded border border-orange-300/40 bg-orange-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-orange-100">
                {t("tournaments.brackets.openMatch")}
              </span>
            )}
            <MatchStatus status={match.status} />
          </div>
        </div>
        <BroadcastTeamRow team={match.teamA} />
        <BroadcastTeamRow team={match.teamB} />
      </div>
      <MatchDeadlinePresentation match={deadlineMatch} compact />
    </div>
  );

  return (
    <div
      data-bracket-match={deadlineMatch.id}
      data-match-room-card={deadlineMatch.id}
      data-match-room-unread={attention?.unreadSource}
      data-round-index={roundIndex}
      data-match-index={matchIndex}
      className={classNames("w-full min-w-0", position ? "absolute left-0" : "relative")}
      style={position ? { top: position.top } : undefined}
    >
      {onAdminSelect ? (
        <button
          type="button"
          onClick={onAdminSelect}
          className="block w-full text-left"
        >
          {card}
        </button>
      ) : (
        card
      )}
      {onPlayerSelect && (
        <MatchRoomAttentionAction onClick={onPlayerSelect} unread={attention} />
      )}
      {coverage}
    </div>
  );
}

function MatchStatus({ status }: { status: Match["status"] }) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const styles = {
    upcoming: "text-zinc-400",
    live: "text-orange-300",
    pending_review: "text-amber-300",
    complete: "text-emerald-300",
  };

  return (
    <span className={classNames("flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em]", styles[status])}>
      <span
        className={classNames(
          "h-1.5 w-1.5 rounded-full",
          status === "live"
            ? "animate-pulse bg-orange-400 shadow-[0_0_9px_rgba(251,146,60,0.9)]"
            : status === "pending_review"
              ? "bg-amber-400 shadow-[0_0_9px_rgba(251,191,36,0.7)]"
            : status === "complete"
              ? "bg-emerald-400"
              : "bg-slate-600"
        )}
      />
      {status === "complete"
        ? t("tournaments.status.completed")
        : status === "pending_review"
          ? t("tournaments.status.pendingReview")
          : status === "live"
            ? t("tournaments.status.inProgress")
            : t("tournaments.status.upcoming")}
    </span>
  );
}

export function MatchDeadlinePresentation({
  match,
  compact = false,
}: {
  match: GeneratedTournamentMatch;
  compact?: boolean;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const holdActive = Boolean(match.holdStartedAt && !match.holdReleasedAt);
  const now = useHydrationSafeNow({
    enabled: match.status === "in_progress" && !holdActive,
    intervalMs: 30_000,
  });
  const extensionAppliesToCurrentActivation = timestampFallsInActivation(
    match.extendedAt,
    match.activatedAt
  );
  const deadlineTimestamp = match.deadlineAt
    ? new Date(match.deadlineAt).getTime()
    : null;
  const overdue =
    match.status === "in_progress" &&
    deadlineTimestamp !== null &&
    Number.isFinite(deadlineTimestamp) &&
    now !== null &&
    now >= deadlineTimestamp;
  let label: ReactNode = null;
  let tone = "border-white/10 bg-black/25 text-zinc-400";

  if (match.outcomeType === "deadline_double_forfeit") {
    label = formatDoubleForfeitLabel(match.roundName, t);
    tone = "border-red-400/25 bg-red-500/10 text-red-200";
  } else if (match.outcomeType === "automatic_bye") {
    label = formatAutomaticAdvanceLabel(match.roundName, t);
    tone = "border-sky-400/25 bg-sky-500/10 text-sky-200";
  } else if (match.outcomeType === "empty_feeder") {
    label = formatEmptyFeederLabel(match.roundName, t);
    tone = "border-zinc-400/20 bg-zinc-500/10 text-zinc-300";
  } else if (holdActive) {
    label = t("tournaments.brackets.deadlinePaused");
    tone = "border-amber-400/25 bg-amber-500/10 text-amber-100";
  } else if (match.status === "pending_review") {
    label = t("tournaments.brackets.reviewPaused");
    tone = "border-amber-400/25 bg-amber-500/10 text-amber-100";
  } else if (overdue) {
    label = t("tournaments.brackets.deadlinePassed");
    tone = "border-red-400/25 bg-red-500/10 text-red-200";
  } else if (match.status === "in_progress" && match.deadlineAt) {
    label = (
      <>
        {t("tournaments.brackets.deadlinePrefix", { date: "" })}{" "}
        <HydrationSafeLocalDateTime
          value={match.deadlineAt}
          fallback={t("deadlines.unavailable")}
        />
      </>
    );
    tone = "border-orange-400/25 bg-orange-500/10 text-orange-100";
  } else if (
    match.status === "scheduled" &&
    Boolean(match.playerOneRegistrationId) !== Boolean(match.playerTwoRegistrationId)
  ) {
    label = t("tournaments.brackets.waitingOpponent");
    tone = "border-sky-400/20 bg-sky-500/[0.08] text-sky-200";
  }

  if (!label) return null;

  return (
    <div
      data-match-deadline-state
      className={classNames(
        "border font-bold leading-5",
        compact ? "mx-3 mb-3 px-3 py-2 text-[10px]" : "p-4 text-xs",
        tone
      )}
    >
      <p>{label}</p>
      {match.extensionMinutes &&
        match.deadlineAt &&
        !holdActive &&
        extensionAppliesToCurrentActivation && (
        <p className="mt-1 opacity-80">
          {t("deadlines.extension", {
            duration: formatMatchDuration(match.extensionMinutes, t, locale),
          })}
        </p>
      )}
    </div>
  );
}

function formatMatchDuration(
  minutes: number,
  t: CompetitionTranslator,
  locale: Locale
) {
  if (minutes % 60 !== 0) {
    return t(
      selectPlural(minutes, locale) === "one"
        ? "deadlines.minute"
        : "deadlines.minutes",
      { count: minutes }
    );
  }
  const hours = minutes / 60;
  return t(
    selectPlural(hours, locale) === "one"
      ? "deadlines.hour"
      : "deadlines.hours",
    { count: hours }
  );
}

function timestampFallsInActivation(
  eventAt: string | null,
  activatedAt: string | null
) {
  if (!eventAt || !activatedAt) return false;

  const eventTimestamp = new Date(eventAt).getTime();
  const activationTimestamp = new Date(activatedAt).getTime();
  return (
    Number.isFinite(eventTimestamp) &&
    Number.isFinite(activationTimestamp) &&
    eventTimestamp >= activationTimestamp
  );
}

function formatDoubleForfeitLabel(
  roundName: string,
  t: CompetitionTranslator
) {
  const normalized = roundName.trim().toLowerCase();
  if (normalized === "final" || normalized === "grand final") {
    return t("tournaments.brackets.finalDoubleForfeit");
  }
  if (normalized.includes("semi")) {
    return t("tournaments.brackets.semifinalDoubleForfeit");
  }
  return t("tournaments.brackets.quarterfinalDoubleForfeit");
}

function formatAutomaticAdvanceLabel(
  roundName: string,
  t: CompetitionTranslator
) {
  const normalized = roundName.trim().toLowerCase();
  if (normalized === "final" || normalized === "grand final") {
    return t("tournaments.brackets.finalWalkover");
  }
  if (normalized.includes("semi")) {
    return t("tournaments.brackets.semifinalBye");
  }
  return t("tournaments.brackets.automaticByeDetail");
}

function formatEmptyFeederLabel(
  roundName: string,
  t: CompetitionTranslator
) {
  const normalized = roundName.trim().toLowerCase();
  if (normalized === "final" || normalized === "grand final") {
    return t("tournaments.brackets.finalClosed");
  }
  if (normalized.includes("semi")) {
    return t("tournaments.brackets.semifinalClosed");
  }
  return t("tournaments.brackets.matchClosed");
}

function BroadcastTeamRow({ team }: { team: MatchTeam }) {
  return (
    <div
      className={classNames(
        "flex items-center gap-3 border-b border-white/5 px-3 py-3 last:border-b-0",
        team.winner
          ? "bg-gradient-to-r from-orange-500/15 to-transparent"
          : "bg-transparent"
      )}
    >
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-white/10 bg-black/40 font-mono text-[10px] text-zinc-500">
        {team.seed > 0 ? team.seed : "—"}
      </span>
      <span
        className={classNames(
          "min-w-0 flex-1 truncate text-sm",
          team.winner ? "font-black text-white" : "font-bold text-zinc-300"
        )}
      >
        {team.name}
      </span>
      {team.winner && (
        <Crown size={14} className="shrink-0 text-orange-300" />
      )}
      <span
        className={classNames(
          "grid h-8 w-8 place-items-center rounded-md border font-mono text-sm font-black",
          team.winner
            ? "border-orange-400/40 bg-orange-500/15 text-orange-200"
            : "border-white/10 bg-black/40 text-white"
        )}
      >
        {team.score ?? "-"}
      </span>
    </div>
  );
}

export function RoundRobinBracket({
  matches,
  standings,
  participantsById,
  adminReadOnly,
  onAdminMatchSelect,
  onPlayerMatchSelect,
  viewerRegistrationIds = [],
  unreadByMatchId,
  coverage,
}: {
  matches: GeneratedTournamentMatch[];
  standings: TournamentCard["generatedBrackets"][number]["standings"];
  participantsById: Map<string, TournamentParticipant>;
  adminReadOnly: boolean;
  onAdminMatchSelect?: (match: GeneratedTournamentMatch) => void;
  onPlayerMatchSelect?: (match: GeneratedTournamentMatch) => void;
  viewerRegistrationIds?: string[];
  unreadByMatchId?: MatchRoomUnreadMap;
  coverage?: BracketCoverage;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();

  return (
    <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_340px]">
      <div className="grid gap-4 md:grid-cols-2">
        {matches.map((match) => (
          <MatchCard
            key={match.id}
            match={toDisplayMatch(match, participantsById)}
            matchId={match.id}
            anchorId={`match-desktop-${match.id}`}
            coverage={coverage ? <MatchCasterCoverage {...coverage} matchId={match.id} locale={locale} /> : null}
            unread={unreadByMatchId?.get(match.id)}
            onPlayerSelect={onPlayerMatchSelect && viewerRegistrationIds.some((registrationId) =>
              registrationId === match.playerOneRegistrationId || registrationId === match.playerTwoRegistrationId
            ) ? () => onPlayerMatchSelect(match) : undefined}
            adminReadOnly={adminReadOnly}
            onAdminSelect={
              onAdminMatchSelect ? () => onAdminMatchSelect(match) : undefined
            }
          />
        ))}
      </div>
      <div className={classNames("p-4", tournamentInsetCardClass)}>
        <h4 className="font-black text-white">{t("tournaments.brackets.standings")}</h4>
        <div className="mt-4 space-y-2">
          {standings
            .slice()
            .sort(
              (left, right) =>
                (left.rank ?? Number.MAX_SAFE_INTEGER) -
                (right.rank ?? Number.MAX_SAFE_INTEGER)
            )
            .map((standing, index) => (
              <div
                key={standing.registrationId}
                className={classNames("grid grid-cols-[32px_1fr_auto] gap-3 p-3 text-sm", tournamentInsetCardClass)}
              >
                <span className="font-mono text-zinc-500">
                  {standing.rank ?? index + 1}
                </span>
                <span className="font-bold text-white">
                  {participantsById.get(standing.registrationId)?.name ??
                    t("tournaments.brackets.participant")}
                </span>
                <span className="text-zinc-400">
                      {standing.wins}{t("tournaments.brackets.win")} {standing.losses}{t("tournaments.brackets.loss")} — {standing.points} {t("tournaments.brackets.points")}
                </span>
              </div>
            ))}
          {standings.length === 0 && (
            <p className="border border-white/12 p-4 text-sm text-zinc-500">
              {t("tournaments.brackets.standingsEmpty")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function toDisplayMatch(
  match: GeneratedTournamentMatch,
  participantsById: Map<string, TournamentParticipant>
): Match {
  return {
    id: String(match.matchNumber),
    round: match.roundName,
    status:
      match.status === "completed"
        ? "complete"
        : match.status === "pending_review"
          ? "pending_review"
        : match.status === "in_progress"
          ? "live"
          : "upcoming",
    teamA: toMatchTeam(
      match.playerOneRegistrationId,
      match.playerOneSlot,
      match.playerOneScore,
      match.winnerRegistrationId,
      participantsById
    ),
    teamB: toMatchTeam(
      match.playerTwoRegistrationId,
      match.playerTwoSlot,
      match.playerTwoScore,
      match.winnerRegistrationId,
      participantsById
    ),
  };
}

function toMatchTeam(
  registrationId: string | null,
  slotNumber: number | null,
  score: number | null,
  winnerRegistrationId: string | null,
  participantsById: Map<string, TournamentParticipant>
): MatchTeam {
  const participant = registrationId
    ? participantsById.get(registrationId)
    : null;

  return {
    seed: slotNumber ?? 0,
    name: participant?.name ?? (slotNumber ? `Slot ${slotNumber}` : "TBD"),
    score: score ?? undefined,
    winner: Boolean(
      registrationId && registrationId === winnerRegistrationId
    ),
  };
}

function formatCompetitionFormat(
  value: "single_elimination" | "round_robin",
  t: CompetitionTranslator = translateCompetitionEnglish
) {
  return value === "single_elimination"
    ? t("tournaments.brackets.singleElimination")
    : t("tournaments.brackets.roundRobin");
}

function formatDateTime(value: string, locale: Locale = "en") {
  return formatLocalizedDateTime(value, locale, { kind: "utc" });
}

function formatParticipantFact(
  value: string | number | null,
  locale: Locale
) {
  if (value === null || value === "") return "—";
  return typeof value === "number" ? formatNumber(value, locale) : value;
}

function formatOptionalDateTime(
  value: string | null | undefined,
  fallback: string,
  locale: Locale = "en"
) {
  if (!value) return fallback;

  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? formatDateTime(value, locale) : fallback;
}

function hasPrize(tournament: TournamentCard) {
  return tournament.prizePool.trim().length > 0;
}

function MatchCard({
  match,
  matchId,
  anchorId,
  coverage,
  unread,
  onPlayerSelect,
  adminReadOnly,
  onAdminSelect,
}: {
  match: Match;
  matchId?: string;
  anchorId?: string;
  coverage?: ReactNode;
  unread?: MatchRoomUnreadItem;
  onPlayerSelect?: () => void;
  adminReadOnly: boolean;
  onAdminSelect?: () => void;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const attention = onPlayerSelect && !adminReadOnly && match.status !== "complete" ? unread : undefined;
  const card = (
    <div
      className={classNames(
        "overflow-hidden border bg-[linear-gradient(145deg,rgba(255,255,255,0.06),rgba(8,8,8,0.86))] text-left shadow-2xl shadow-black/30 backdrop-blur transition hover:-translate-y-1",
        attention && matchRoomAttentionClass,
        onAdminSelect && "cursor-pointer transition hover:border-orange-300/80",
        match.status === "live"
          ? "border-orange-400/70 shadow-[0_0_24px_rgba(249,115,22,0.18)]"
          : match.status === "complete"
            ? "border-emerald-500/25"
            : "border-white/10"
      )}
    >
      <div className="flex items-center justify-between border-b border-white/5 bg-white/[0.03] px-3 py-2">
        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-500">{onAdminSelect ? `Match ${match.id}` : t("tournaments.brackets.matchLabel", { id: match.id })}</span>
        <div className="flex items-center gap-2">
          {onAdminSelect && (
            <span className="rounded border border-orange-400/25 bg-orange-500/10 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-orange-200">
              {adminReadOnly ? "Inspect" : "Manage"}
            </span>
          )}
          <MatchStatus status={match.status} />
        </div>
      </div>
      <TeamRow team={match.teamA} />
      <TeamRow team={match.teamB} />
    </div>
  );

  return (
    <motion.div
      id={anchorId}
      data-match-room-card={matchId}
      data-match-room-unread={attention?.unreadSource}
      whileHover={{ y: -4 }}
      className="min-w-0"
    >
      {onAdminSelect ? (
        <button
          type="button"
          onClick={onAdminSelect}
          className="block w-full text-left"
        >
          {card}
        </button>
      ) : (
        card
      )}
      {onPlayerSelect && <MatchRoomAttentionAction onClick={onPlayerSelect} unread={attention} />}
      {coverage}
    </motion.div>
  );
}

function TeamRow({ team }: { team: MatchTeam }) {
  return <div className={classNames("flex items-center gap-2 border-b border-white/5 px-3 py-3 text-sm last:border-0", team.winner ? "bg-orange-500/10 text-white" : "text-zinc-300")}><span className="w-7 font-mono text-xs text-zinc-500">{team.seed > 0 ? `#${team.seed}` : "—"}</span><span className={classNames("min-w-0 flex-1 truncate", team.winner && "font-bold text-orange-100")}>{team.name}</span><span className="grid h-7 w-8 place-items-center rounded border border-white/10 bg-black/40 font-mono text-xs text-white">{team.score ?? "-"}</span></div>;
}

function Media({ tournament }: { tournament: TournamentCard }) {
  return (
    <Card>
      <TournamentMedia tournament={tournament} presentation="desktop" />
    </Card>
  );
}

function Announcements({ tournament }: { tournament: TournamentCard }) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const messages = getAnnouncementMessages(tournament, t, locale);
  return <div className="space-y-4">{messages.map((text, index) => <Card key={text}><div className="flex gap-3"><Radio size={18} className="mt-1 text-orange-300" /><div><p className="text-xs font-black uppercase tracking-wider text-zinc-500">{t("announcements.update", { number: formatNumber(index + 1, locale) })}</p><p className="mt-1 text-zinc-200">{text}</p></div></div></Card>)}</div>;
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={classNames("p-5", tournamentCardClass, className)}>{children}</section>;
}

type RegistrationStep =
  | "tournament"
  | "profile"
  | "agreements"
  | "submitted";

export type RegistrationPresentation = "phone" | "desktop";

type RegistrationSubmissionOutcome =
  | { kind: "registration" }
  | { kind: "waitlist"; position: string | number | null };

export type RelicVerifiedDivision =
  | "Academy"
  | "Challenge"
  | "Main / Pro"
  | "Main"
  | "Pro";

export function getVerifiedDivisionBracketName(
  verifiedDivision: RelicVerifiedDivision | null
) {
  if (!verifiedDivision) {
    return "";
  }

  return getTournamentBracketDisplayName(
    verifiedDivision === "Main / Pro" ? "Main" : verifiedDivision,
    verifiedDivision === "Main" || verifiedDivision === "Pro" ? "four_division_v1" : "legacy_three_v1"
  );
}

export function isVerifiedDivisionBracket(
  bracketName: string,
  verifiedDivision: RelicVerifiedDivision | null
) {
  const verifiedBracketName =
    getVerifiedDivisionBracketName(verifiedDivision);
  return verifiedBracketName.length > 0 && bracketName === verifiedBracketName;
}

export function isRegistrationWaitlistOnlyForDivision(
  tournament: TournamentCard,
  verifiedDivision: RelicVerifiedDivision | null
) {
  const verifiedBracketName = getVerifiedDivisionBracketName(verifiedDivision);
  const verifiedBracket = tournament.brackets.find(
    (bracket) => bracket.name === verifiedBracketName
  );

  return (
    verifiedBracket?.isWaitlistOnly ??
    tournament.brackets.every((bracket) => bracket.isWaitlistOnly)
  );
}

export type RegistrationDivisionAvailability =
  | "open"
  | "waitlist"
  | "launched"
  | "not_held"
  | "closed";

export function getRegistrationDivisionAvailability(
  tournament: TournamentCard,
  verifiedDivision: RelicVerifiedDivision | null,
  now = Date.now()
): RegistrationDivisionAvailability {
  const verifiedBracketName = getVerifiedDivisionBracketName(verifiedDivision);
  const verifiedBracket = tournament.brackets.find(
    (bracket) => bracket.name === verifiedBracketName
  );
  const verifiedDivisionState = verifiedBracket
    ? tournament.divisionStates.find(
        (resolution) => resolution.bracketId === verifiedBracket.id
      )
    : null;

  if (verifiedDivisionState?.state === "not_held") {
    return "not_held";
  }

  if (verifiedBracket?.launchedAt) {
    return "launched";
  }

  const enabledDivisionStates = tournament.divisionStates.filter(
    (resolution) => resolution.bracketId !== null
  );

  if (
    !verifiedDivision &&
    enabledDivisionStates.length > 0 &&
    enabledDivisionStates.every(
      (resolution) => resolution.state === "not_held"
    )
  ) {
    return "not_held";
  }

  if (
    !verifiedDivision &&
    enabledDivisionStates.length > 0 &&
    enabledDivisionStates.every(
      (resolution) =>
        resolution.state === "not_held" ||
        resolution.state === "in_progress" ||
        resolution.state === "completed"
    )
  ) {
    return "launched";
  }

  if (
    !isTournamentRegistrationOpen(tournament, now) ||
    (verifiedDivision !== null && !verifiedBracket)
  ) {
    return "closed";
  }

  return isRegistrationWaitlistOnlyForDivision(tournament, verifiedDivision)
    ? "waitlist"
    : "open";
}

type RegistrationFormState = {
  tournamentTitle: string;
  bracketName: string;
  rulebookAgreement: boolean;
  playerParticipationAgreement: boolean;
  termsAgreement: boolean;
  privacyAcknowledgement: boolean;
  age18Confirmation: boolean;
  accountAndSteamOwnershipConfirmation: boolean;
};

type RegistrationErrors = Partial<
  Record<keyof RegistrationFormState | "agreements" | "profile", string>
>;

type RegistrationPlayerProfile = Pick<
  PlayerProfile,
  | "display_name"
  | "in_game_name"
  | "discord_username"
  | "steam_username"
  | "country"
  | "region"
  | "timezone"
  | "profile_completed"
>;

export function RegisterModal({
  onClose,
  onLocaleGate,
  profile,
  tournaments,
  initialTournamentId,
  verifiedDivision: profileVerifiedDivision,
  verifiedElo,
  syntheticEligibility = false,
  registrationDocuments,
  viewerRegistrations = [],
  presentation = "desktop",
}: {
  onClose: () => void;
  onLocaleGate?: () => void;
  profile: RegistrationPlayerProfile;
  tournaments: TournamentCard[];
  initialTournamentId: string;
  verifiedDivision: RelicVerifiedDivision | null;
  verifiedElo?: number | null;
  syntheticEligibility?: boolean;
  registrationDocuments: RegistrationDocumentSet;
  viewerRegistrations?: TournamentViewerRegistration[];
  presentation?: RegistrationPresentation;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const router = useRouter();
  const dialogTitleId = useId();
  const dialogDescriptionId = useId();
  const dialogRef = useRef<HTMLElement | null>(null);
  const dialogBodyRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const onCloseRef = useRef(onClose);
  const isSubmittingRef = useRef(false);
  const initialStepRef = useRef(true);
  const portalRoot = typeof document === "undefined" ? null : document.body;
  const isPhonePresentation = presentation === "phone";
  const initialTournament =
    tournaments.find((tournament) => tournament.id === initialTournamentId) ??
    tournaments[0];
  const divisionForEvent = (tournament: TournamentCard) => verifiedElo == null ? profileVerifiedDivision : getDivisionForElo(verifiedElo, requireDivisionModelVersion(tournament.divisionModelVersion));
  const getVerifiedBracket = (tournament: TournamentCard) => {
    const verifiedBracketName =
      getVerifiedDivisionBracketName(divisionForEvent(tournament));
    const verifiedBracket = tournament.brackets.find(
      (bracket) => bracket.name === verifiedBracketName
    );
    return verifiedBracket &&
      verifiedBracket.launchedAt === null &&
      !isTournamentBracketNotHeld(tournament, verifiedBracket.id)
      ? verifiedBracketName
      : "";
  };
  const [step, setStep] = useState<RegistrationStep>("tournament");
  const [errors, setErrors] = useState<RegistrationErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState("");
  const [waitlistConfirmationRequired, setWaitlistConfirmationRequired] =
    useState(false);
  const [submissionOutcome, setSubmissionOutcome] =
    useState<RegistrationSubmissionOutcome | null>(null);
  const [showTournamentChoices, setShowTournamentChoices] = useState(false);
  const [selectedTournament, setSelectedTournament] =
    useState<TournamentCard>(initialTournament);
  const verifiedDivision = verifiedElo == null ? profileVerifiedDivision : getDivisionForElo(verifiedElo, requireDivisionModelVersion(selectedTournament.divisionModelVersion));
  const [form, setForm] = useState<RegistrationFormState>({
    tournamentTitle: initialTournament.title,
    bracketName: getVerifiedBracket(initialTournament),
    rulebookAgreement: false,
    playerParticipationAgreement: false,
    termsAgreement: false,
    privacyAcknowledgement: false,
    age18Confirmation: false,
    accountAndSteamOwnershipConfirmation: false,
  });

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  const requestClose = useCallback(() => {
    if (!isSubmittingRef.current) {
      onCloseRef.current();
    }
  }, []);

  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleDialogKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
        return;
      }

      if (event.key !== "Tab") return;

      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          "button:not([disabled]), input:not([disabled]), a[href], summary, [tabindex]:not([tabindex='-1'])"
        ) ?? []
      ).filter((element) => {
        const style = window.getComputedStyle(element);
        return (
          element.tabIndex >= 0 &&
          style.display !== "none" &&
          style.visibility !== "hidden"
        );
      });
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;

      const activeElement = document.activeElement;
      const focusIsOutsideSequence =
        !(activeElement instanceof HTMLElement) ||
        !focusable.includes(activeElement);

      if (
        event.shiftKey &&
        (activeElement === first || focusIsOutsideSequence)
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (activeElement === last || focusIsOutsideSequence)
      ) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleDialogKeyDown);
    const focusFrame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleDialogKeyDown);
      if (opener?.isConnected) opener.focus();
    };
  }, [requestClose]);

  useEffect(() => {
    if (initialStepRef.current) {
      initialStepRef.current = false;
      return;
    }

    if (dialogBodyRef.current) {
      dialogBodyRef.current.scrollTop = 0;
    }
    const focusFrame = window.requestAnimationFrame(() => {
      stepHeadingRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(focusFrame);
  }, [step]);

  const updateField = <K extends keyof RegistrationFormState>(field: K, value: RegistrationFormState[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const selectBracket = (bracketName: string) => {
    const bracket = selectedTournament.brackets.find(
      (candidate) => candidate.name === bracketName
    );

    if (
      !isVerifiedDivisionBracket(bracketName, verifiedDivision) ||
      !bracket ||
      bracket.launchedAt !== null ||
      isTournamentBracketNotHeld(selectedTournament, bracket.id)
    ) {
      return;
    }

    updateField("bracketName", bracketName);
  };

  const selectTournament = (event: TournamentCard) => {
    setSelectedTournament(event);
    setShowTournamentChoices(false);
    setWaitlistConfirmationRequired(false);
    setSubmissionError("");
    setForm((current) => ({
      ...current,
      tournamentTitle: event.title,
      bracketName: getVerifiedBracket(event),
    }));
    setErrors((current) => ({ ...current, tournamentTitle: undefined, bracketName: undefined }));
  };

  const validateStep = (targetStep: RegistrationStep) => {
    const nextErrors: RegistrationErrors = {};

    if (targetStep === "tournament") {
      const availability = getRegistrationDivisionAvailability(
        selectedTournament,
        verifiedDivision
      );

      if (availability === "not_held") {
        nextErrors.tournamentTitle = t("tournaments.divisionState.notHeld");
      } else if (availability === "launched") {
        nextErrors.tournamentTitle = t("tournaments.actions.registrationClosed");
      } else if (availability === "closed") {
        nextErrors.tournamentTitle = t(
          "registrationModal.errors.registrationUnavailable"
        );
      } else if (!form.tournamentTitle.trim()) {
        nextErrors.tournamentTitle = t(
          "registrationModal.errors.selectTournament"
        );
      }

      const selectedBracket = selectedTournament.brackets.find(
        (bracket) => bracket.name === form.bracketName
      );

      if (!verifiedDivision) {
        nextErrors.bracketName = t(
          "registrationModal.errors.verifiedDivisionRequired"
        );
      } else if (
        !form.bracketName.trim() ||
        !selectedBracket ||
        !isVerifiedDivisionBracket(form.bracketName, verifiedDivision)
      ) {
        nextErrors.bracketName = t(
          "registrationModal.errors.verifiedDivisionUnavailable"
        );
      }
    }

    if (targetStep === "agreements") {
      if (!form.playerParticipationAgreement) {
        nextErrors.playerParticipationAgreement = t(
          "registrationModal.errors.agreementRequired",
          {
            document: t(
              "registrationModal.playerParticipationAgreementLabel"
            ),
          }
        );
      }

      if (!form.rulebookAgreement) {
        nextErrors.rulebookAgreement = t(
          "registrationModal.errors.agreementRequired",
          {
            document: t(
              "registrationModal.officialTournamentRulebookLabel"
            ),
          }
        );
      }

      if (!form.termsAgreement) {
        nextErrors.termsAgreement = t(
          "registrationModal.errors.agreementRequired",
          { document: t("registrationModal.termsOfServiceLabel") }
        );
      }

      if (!form.privacyAcknowledgement) {
        nextErrors.privacyAcknowledgement = t(
          "registrationModal.errors.acknowledgementRequired",
          { document: t("registrationModal.privacyPolicyLabel") }
        );
      }

      if (!form.age18Confirmation) {
        nextErrors.age18Confirmation = t(
          "registrationModal.errors.ageRequired"
        );
      }

      if (!form.accountAndSteamOwnershipConfirmation) {
        nextErrors.accountAndSteamOwnershipConfirmation = t(
          "registrationModal.errors.ownershipRequired"
        );
      }
    }

    if (targetStep === "profile") {
      if (!profile.profile_completed) {
        nextErrors.profile = t("registrationServer.profileRequired");
      } else if (!verifiedDivision) {
        nextErrors.profile = t(
          "registrationModal.errors.verifiedDivisionRequired"
        );
      }
    }

    setErrors(nextErrors);
    const firstInvalidField = Object.keys(nextErrors)[0];
    if (firstInvalidField) {
      window.requestAnimationFrame(() => {
        dialogRef.current
          ?.querySelector<HTMLElement>(
            `[data-registration-field="${firstInvalidField}"]`
          )
          ?.focus();
      });
    }
    return Object.keys(nextErrors).length === 0;
  };

  const goToProfileStep = () => {
    if (validateStep("tournament")) {
      setStep("profile");
    }
  };

  const goToAgreementsStep = () => {
    if (validateStep("profile")) {
      setStep("agreements");
    }
  };

  const submitRegistration = async () => {
    if (isSubmittingRef.current) return;

    const registrationAvailability = getRegistrationDivisionAvailability(
      selectedTournament,
      verifiedDivision
    );

    if (
      registrationAvailability === "closed" ||
      registrationAvailability === "launched" ||
      registrationAvailability === "not_held"
    ) {
      setSubmissionError(
        registrationAvailability === "not_held"
          ? t("tournaments.divisionState.notHeld")
          : registrationAvailability === "launched"
          ? t("tournaments.actions.registrationClosed")
          : t("registrationModal.errors.registrationUnavailable")
      );
      setStep("tournament");
      return;
    }

    if (!validateStep("tournament")) {
      setStep("tournament");
      return;
    }

    if (!validateStep("profile")) {
      setStep("profile");
      return;
    }

    if (!validateStep("agreements")) {
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setSubmissionError("");

    let result: TournamentRegistrationResult;
    try {
      result = await submitTournamentRegistration({
        tournamentId: selectedTournament.id,
        bracketId:
          selectedTournament.brackets.find(
            (bracket) => bracket.name === form.bracketName
          )?.id ?? "",
        tournamentTitle: form.tournamentTitle,
        bracketName: form.bracketName,
        rulebookDocumentId: registrationDocuments.rulebook.id,
        ppaDocumentId: registrationDocuments.ppa.id,
        termsDocumentId: registrationDocuments.terms.id,
        privacyDocumentId: registrationDocuments.privacy.id,
        rulebookAgreement: form.rulebookAgreement,
        playerParticipationAgreement: form.playerParticipationAgreement,
        termsAgreement: form.termsAgreement,
        privacyAcknowledgement: form.privacyAcknowledgement,
        age18Confirmation: form.age18Confirmation,
        accountAndSteamOwnershipConfirmation:
          form.accountAndSteamOwnershipConfirmation,
        waitlistConfirmed:
          registrationAvailability === "waitlist" ||
          waitlistConfirmationRequired,
      });
    } catch {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      setSubmissionError(t("registrationServer.failed"));
      return;
    }

    isSubmittingRef.current = false;
    setIsSubmitting(false);

    if (!result.success) {
      if (result.code === "LOCALE_REGISTRATION_GATE") {
        onClose();
        onLocaleGate?.();
        return;
      }

      if (result.requiresWaitlistConfirmation) {
        setWaitlistConfirmationRequired(true);
        setSubmissionError("");
      } else {
        setSubmissionError(getRegistrationResultMessage(result, t));
      }
      return;
    }

    router.refresh();
    setStep("submitted");
    setSubmissionOutcome(
      result.code === "WAITLIST_SUBMITTED"
        ? {
            kind: "waitlist",
            position: result.values?.position ?? null,
          }
        : { kind: "registration" }
    );
  };

  const steps: RegistrationStep[] = [
    "tournament",
    "profile",
    "agreements",
    "submitted",
  ];
  const currentStepNumber = Math.max(1, steps.indexOf(step) + 1);
  const verifiedBracketAvailable = selectedTournament.brackets.some((bracket) =>
    isVerifiedDivisionBracket(bracket.name, verifiedDivision)
  );
  const registrationAvailability = getRegistrationDivisionAvailability(
    selectedTournament,
    verifiedDivision
  );
  const waitlistSubmission =
    registrationAvailability === "waitlist" || waitlistConfirmationRequired;
  const selectedBracket = selectedTournament.brackets.find(
    (bracket) => bracket.name === form.bracketName
  );
  const refreshedWaitlistPosition =
    viewerRegistrations.find(
      (registration) =>
        registration.tournamentId === selectedTournament.id &&
        registration.tournamentBracketId === selectedBracket?.id &&
        registration.status === "waitlisted"
    )?.waitlistPosition ?? null;
  const displayedWaitlistPosition =
    submissionOutcome?.kind === "waitlist"
      ? submissionOutcome.position ?? refreshedWaitlistPosition
      : null;
  const isWaitlistOutcome = submissionOutcome?.kind === "waitlist";
  const registrationSuccessStages = [
    t("registrationGuidance.adminReviewTitle"),
    t("registrationGuidance.approvalTitle"),
    t("registrationModal.eightApprovedPlayers"),
    t("registrationModal.divisionLaunch"),
  ];
  const profileReady = profile.profile_completed === true;
  // Completion comes from the protected identity link or approved Staging fixture authority.
  const identityReady = profileReady;
  const divisionReady = Boolean(verifiedDivision && selectedBracket);
  const playerReadinessComplete =
    profileReady && identityReady && divisionReady;
  const eligibleTournaments = tournaments.filter((tournament) => {
    const availability = getRegistrationDivisionAvailability(
      tournament,
      divisionForEvent(tournament)
    );
    return (
      (availability === "open" || availability === "waitlist") &&
      Boolean(getVerifiedBracket(tournament))
    );
  });

  if (!portalRoot) return null;

  return createPortal(
    <div
      className={classNames(
        "fixed inset-0 z-[9999] grid place-items-center bg-black/85",
        isPhonePresentation
          ? "p-0"
          : "px-4 py-6 [padding-bottom:max(1.5rem,env(safe-area-inset-bottom))] [padding-left:max(1rem,env(safe-area-inset-left))] [padding-right:max(1rem,env(safe-area-inset-right))] [padding-top:max(1.5rem,env(safe-area-inset-top))]"
      )}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogTitleId}
        aria-describedby={dialogDescriptionId}
        aria-busy={isSubmitting}
        className={classNames(
          "relative flex w-full max-w-3xl flex-col overflow-hidden border border-orange-500/25 bg-[linear-gradient(145deg,rgba(12,12,12,0.98),rgba(0,0,0,0.99))] shadow-2xl shadow-black/50",
          isPhonePresentation ? "h-[100dvh] border-x-0" : "max-h-[92dvh]"
        )}
      >
        <header
          className={classNames(
            "z-10 shrink-0 border-b border-white/10 bg-black/90 backdrop-blur",
            isPhonePresentation
              ? "px-4 pb-3 [padding-top:max(0.75rem,env(safe-area-inset-top))]"
              : "p-5"
          )}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-[0.22em] text-orange-300">
                {t("registrationModal.eyebrow")}
              </p>
              <h2
                id={dialogTitleId}
                className={classNames(
                  "mt-1 break-words font-black text-white",
                  isPhonePresentation ? "text-xl" : "text-2xl"
                )}
              >
                {t("registrationModal.title")}
              </h2>
              <p id={dialogDescriptionId} className="sr-only">
                {t("registrationModal.dialogDescription")}
              </p>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              aria-label={t("registrationModal.closeAria")}
              disabled={isSubmitting}
              onClick={requestClose}
              className="grid h-11 w-11 shrink-0 place-items-center rounded bg-slate-800 text-zinc-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X size={18} />
            </button>
          </div>

          <div
            role="progressbar"
            aria-label={t("registrationModal.stepProgress", {
              current: currentStepNumber,
              total: steps.length,
            })}
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={currentStepNumber}
            className={classNames(
              "h-2 overflow-hidden rounded-full bg-white/10",
              isPhonePresentation ? "mt-3" : "mt-4"
            )}
          >
            <div
              className="h-full rounded-full bg-orange-500 transition-all duration-300"
              style={{
                width: `${Math.min(
                  (currentStepNumber / steps.length) * 100,
                  100
                )}%`,
              }}
            />
          </div>
        </header>

        <div
          ref={dialogBodyRef}
          className={classNames(
            "min-h-0 flex-1 overflow-y-auto overscroll-contain",
            isPhonePresentation ? "p-4" : "p-5"
          )}
        >
          {step === "tournament" && isPhonePresentation && (
            <div className="space-y-4" data-registration-phone-step="tournament">
              <div>
                <h3
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  className="text-lg font-black text-white outline-none"
                >
                  {t("registrationModal.selectedTournament")}
                </h3>
                <p className="mt-1 text-sm leading-5 text-zinc-400">
                  {t("registrationModal.dialogDescription")}
                </p>
              </div>

              <section
                aria-label={t("registrationModal.selectedTournament")}
                className={classNames("p-4", tournamentInsetCardClass)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words text-lg font-black text-white">
                      {selectedTournament.title}
                    </p>
                    <p className="mt-1 break-words text-sm font-bold text-orange-200">
                      {form.bracketName || t("registrationModal.notSelected")}
                    </p>
                  </div>
                  <span
                    className={classNames(
                      "shrink-0 border px-2 py-1 text-[10px] font-black uppercase tracking-wider",
                      registrationAvailability === "waitlist"
                        ? "border-amber-400/45 bg-amber-500/10 text-amber-200"
                        : registrationAvailability === "open"
                          ? "border-emerald-400/45 bg-emerald-500/10 text-emerald-200"
                          : "border-zinc-600 bg-zinc-900 text-zinc-300"
                    )}
                  >
                    {registrationAvailability === "waitlist"
                      ? t("registrationModal.waitlistOnly")
                      : registrationAvailability === "open"
                        ? t("tournaments.status.open")
                        : registrationAvailability === "not_held"
                          ? t("tournaments.divisionState.notHeld")
                          : t("tournaments.actions.registrationClosed")}
                  </span>
                </div>

                {selectedBracket && (
                  <p className="mt-3 break-words border-t border-white/10 pt-3 text-sm leading-5 text-zinc-300">
                    {t("registrationModal.cohortSummary", {
                      requirement: selectedBracket.requirement,
                      active: formatNumber(
                        selectedBracket.activeCohortPlayers,
                        locale
                      ),
                      capacity: formatNumber(
                        selectedBracket.activeCohortSize,
                        locale
                      ),
                      waitlisted: formatNumber(
                        selectedBracket.waitlistedPlayers,
                        locale
                      ),
                    })}
                  </p>
                )}
              </section>

              {eligibleTournaments.length > 1 && (
                <div>
                  <button
                    type="button"
                    aria-expanded={showTournamentChoices}
                    aria-controls="registration-tournament-choices"
                    onClick={() =>
                      setShowTournamentChoices((current) => !current)
                    }
                    className="flex min-h-11 w-full items-center justify-between gap-3 border border-white/12 bg-white/[0.04] px-4 py-3 text-left text-sm font-black text-orange-200 transition hover:border-orange-400/50 hover:bg-orange-500/10"
                  >
                    {t("registrationModal.changeTournament")}
                    <ChevronDown
                      aria-hidden="true"
                      size={18}
                      className={classNames(
                        "shrink-0 transition-transform",
                        showTournamentChoices && "rotate-180"
                      )}
                    />
                  </button>
                  {showTournamentChoices && (
                    <div
                      id="registration-tournament-choices"
                      className="mt-2 space-y-2"
                    >
                      {eligibleTournaments.map((event) => {
                        const availability =
                          getRegistrationDivisionAvailability(
                            event,
                            divisionForEvent(event)
                          );
                        const selected = selectedTournament.id === event.id;
                        return (
                          <button
                            type="button"
                            key={event.id}
                            aria-pressed={selected}
                            onClick={() => selectTournament(event)}
                            className={classNames(
                              "min-h-11 w-full border px-4 py-3 text-left transition",
                              selected
                                ? "border-orange-400 bg-orange-500/15"
                                : "border-white/12 bg-black/45 hover:border-orange-400/45"
                            )}
                          >
                            <span className="block break-words text-sm font-black text-white">
                              {event.title}
                            </span>
                            <span className="mt-1 block text-xs font-bold uppercase tracking-wider text-zinc-400">
                              {getVerifiedBracket(event)} ·{" "}
                              {availability === "waitlist"
                                ? t("registrationModal.waitlistOnly")
                                : localizeTournamentStatus(
                                    getPublicTournamentStatus(event),
                                    t
                                  )}
                            </span>
                            <TournamentDivisionStateSummary
                              tournament={event}
                              className="mt-2"
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {(!verifiedDivision || !selectedBracket) && (
                <div
                  role="alert"
                  data-registration-field="bracketName"
                  tabIndex={-1}
                  className="border border-orange-500/40 bg-orange-500/10 p-4 outline-none"
                >
                  <p className="text-sm font-bold text-orange-200">
                    {t("registrationModal.errors.verifiedDivisionRequired")}
                  </p>
                  <Link
                    href="/profile"
                    className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-orange-300 transition hover:text-orange-200"
                  >
                    {t("tournaments.actions.openProfile")}
                  </Link>
                </div>
              )}
              {errors.tournamentTitle && (
                <FieldError message={errors.tournamentTitle} />
              )}
              {errors.bracketName && verifiedDivision && (
                <FieldError message={errors.bracketName} />
              )}
            </div>
          )}

          {step === "tournament" && !isPhonePresentation && (
            <div className="space-y-5">
              <div>
                <h3
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  className="text-xl font-black text-white outline-none"
                >
                  {t("registrationModal.tournamentSelection")}
                </h3>
                <p className="mt-2 text-sm leading-6 text-zinc-300">
                  {t("registrationModal.tournamentSelectionDescription")}
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                {eligibleTournaments.map((event) => {
                  const selected = selectedTournament.id === event.id;
                  const registrationAvailable =
                    getRegistrationDivisionAvailability(
                      event,
                      divisionForEvent(event)
                    ) === "open" ||
                    getRegistrationDivisionAvailability(
                      event,
                      divisionForEvent(event)
                    ) === "waitlist";
                  return (
                    <button
                      key={event.id}
                      type="button"
                      aria-pressed={selected}
                      disabled={!registrationAvailable}
                      onClick={() => selectTournament(event)}
                      className={classNames("relative overflow-hidden border bg-cover bg-center p-4 text-left shadow-2xl shadow-black/30 backdrop-blur transition hover:-translate-y-1 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-orange-300/55 before:opacity-0 before:transition before:content-[''] hover:before:opacity-100", selected ? "border-orange-500 shadow-[0_0_24px_rgba(249,115,22,0.24)]" : "border-white/12 hover:border-orange-400/35")}
                      style={{ backgroundImage: `linear-gradient(145deg,rgba(255,255,255,0.06),rgba(8,8,8,0.86)),linear-gradient(135deg,rgba(0,0,0,0.96),rgba(0,0,0,0.9)),url(${event.image})` }}
                    >
                      <p className="break-words text-lg font-black text-white">{event.title}</p>
                      <p className="mt-2 text-xs font-bold uppercase tracking-wider text-orange-300">{localizeTournamentEventSection(getTournamentEventSection(event.divisionStates), t)} - {event.format} - {localizeTournamentStatus(getPublicTournamentStatus(event), t)}</p>
                      <TournamentDivisionStateSummary
                        tournament={event}
                        className="mt-3"
                      />
                      <p className="mt-3 break-words text-sm leading-6 text-zinc-300">{event.description}</p>
                      {!registrationAvailable && (
                        <p className="mt-3 text-xs font-black uppercase tracking-wider text-red-300">
                          {t("tournaments.gatePrompt.closedEyebrow")}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
              {errors.tournamentTitle && <FieldError message={errors.tournamentTitle} />}

              <div className={classNames("p-4", tournamentInsetCardClass)}>
                <div className="grid gap-4 md:grid-cols-[180px_1fr]">
                  <div className="h-32 bg-cover bg-center" style={{ backgroundImage: `linear-gradient(135deg,rgba(0,0,0,0.25),rgba(0,0,0,0.55)),url(${selectedTournament.image})` }} />
                  <div className="min-w-0">
                    <h5 className="break-words text-lg font-black text-white">{selectedTournament.title}</h5>
                    <TournamentDivisionStateSummary
                      tournament={selectedTournament}
                      className="mt-3"
                    />
                    <div className="mt-3 grid gap-2 text-sm text-zinc-300 sm:grid-cols-2">
                      <p><span className="font-bold text-zinc-500">{t("tournaments.overview.format")}:</span> {selectedTournament.format}</p>
                      <p><span className="font-bold text-zinc-500">{t("tournaments.overview.ruleFormat")}:</span> {selectedTournament.ruleFormatLabel}</p>
                      <p><span className="font-bold text-zinc-500">{t("tournaments.participants.status")}:</span> {localizeTournamentStatus(getPublicTournamentStatus(selectedTournament), t)}</p>
                      {hasPrize(selectedTournament) && (
                        <p><span className="font-bold text-zinc-500">{t("tournaments.overview.prizePool")}:</span> {selectedTournament.prizePool}</p>
                      )}
                      <p className="sm:col-span-2"><span className="font-bold text-zinc-500">{t("tournaments.panels.schedule")}:</span> {selectedTournament.schedule[0]}</p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {selectedTournament.brackets.map((bracket) => {
                    const selectable =
                      isVerifiedDivisionBracket(
                        bracket.name,
                        verifiedDivision
                      ) &&
                      bracket.launchedAt === null &&
                      !isTournamentBracketNotHeld(
                        selectedTournament,
                        bracket.id
                      );
                    const selected = form.bracketName === bracket.name;
                    return (
                      <button
                        type="button"
                        key={bracket.name}
                        disabled={!selectable}
                        aria-disabled={!selectable}
                        aria-pressed={selected}
                        onClick={() => selectBracket(bracket.name)}
                        className={classNames(
                          "border p-4 text-left shadow-xl shadow-black/20 transition-all duration-300 hover:scale-[1.02]",
                          !selectable
                            ? "cursor-not-allowed border-zinc-800 bg-zinc-950/70 opacity-45 grayscale hover:scale-100"
                            : selected
                            ? "border-orange-500 bg-orange-500/10"
                            : "border-white/12 bg-black/45 hover:border-orange-500/70"
                        )}
                      >
                        <p
                          className={classNames(
                            "break-words font-black",
                            selectable ? "text-white" : "text-zinc-500"
                          )}
                        >
                          {bracket.name}
                        </p>
                        <p className="mt-1 break-words text-xs text-zinc-400">
                          {t("registrationModal.cohortSummary", {
                            requirement: bracket.requirement,
                            active: formatNumber(
                              bracket.activeCohortPlayers,
                              locale
                            ),
                            capacity: formatNumber(
                              bracket.activeCohortSize,
                              locale
                            ),
                            waitlisted: formatNumber(
                              bracket.waitlistedPlayers,
                              locale
                            ),
                          })}
                        </p>
                        <p
                          className={classNames(
                            "mt-2 break-words text-sm font-bold",
                            selectable ? "text-orange-300" : "text-zinc-600"
                          )}
                        >
                          {bracket.isWaitlistOnly
                            ? bracket.isFull
                              ? t("registrationModal.activeCohortFull")
                              : t("registrationModal.waitlistActive")
                            : bracket.prize}
                        </p>
                        {bracket.isWaitlistOnly && (
                          <p className="mt-2 text-xs font-black uppercase tracking-wider text-amber-300">
                            {t("registrationModal.waitlistOnly")}
                          </p>
                        )}
                        {bracket.launchedAt && (
                          <p className="mt-2 text-xs font-black uppercase tracking-wider text-zinc-400">
                            {t("tournaments.actions.registrationClosed")}
                          </p>
                        )}
                        {isTournamentBracketNotHeld(
                          selectedTournament,
                          bracket.id
                        ) && (
                          <p className="mt-2 text-xs font-black uppercase tracking-wider text-zinc-400">
                            {t("tournaments.divisionState.notHeld")}
                          </p>
                        )}
                        <p
                          className={classNames(
                            "mt-2 text-xs font-black uppercase tracking-wider",
                            selectable ? "text-emerald-300" : "text-zinc-600"
                          )}
                        >
                          {selectable
                            ? t("registrationModal.verifiedDivision")
                            : t("registrationModal.unavailableForDivision")}
                        </p>
                      </button>
                    );
                  })}
                </div>
                {!verifiedDivision && (
                  <div
                    role="alert"
                    className="mt-4 border border-orange-500/40 bg-orange-500/10 p-4"
                  >
                    <p className="text-sm font-bold text-orange-200">
                      {t("registrationModal.errors.verifiedDivisionRequired")}
                    </p>
                    <Link
                      href="/profile"
                      className="mt-3 inline-flex text-sm font-bold text-orange-300 transition hover:text-orange-200"
                    >
                      {t("tournaments.actions.openProfile")}
                    </Link>
                  </div>
                )}
                <p className="mt-3 text-sm leading-6 text-zinc-400">
                  {t(syntheticEligibility ? "registrationModal.syntheticEligibilityDescription" : "registrationModal.divisionExplanation")}
                </p>
                {errors.bracketName && <FieldError message={errors.bracketName} />}
              </div>

            </div>
          )}

          {step === "profile" && isPhonePresentation && (
            <div className="space-y-4" data-registration-phone-step="readiness">
              <div>
                <h3
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  className="text-lg font-black text-white outline-none"
                >
                  {t("registrationModal.readinessTitle")}
                </h3>
                <p className="mt-1 text-sm leading-5 text-zinc-400">
                  {t("registrationModal.profileDescription")}
                </p>
              </div>

              <ul className="space-y-2" aria-label={t("registrationModal.readinessTitle")}>
                <RegistrationReadinessItem
                  ready={profileReady}
                  label={t("registrationModal.profileReady")}
                />
                <RegistrationReadinessItem
                  ready={identityReady}
                  label={t(syntheticEligibility ? "registrationModal.syntheticIdentityReady" : "registrationModal.steamConnected")}
                />
                <RegistrationReadinessItem
                  ready={divisionReady}
                  label={`${t("registrationModal.verifiedDivision")}: ${
                    form.bracketName || t("registrationModal.notSelected")
                  }`}
                />
              </ul>

              <div className="flex gap-3 border border-emerald-500/35 bg-emerald-950/20 p-3">
                <Info
                  aria-hidden="true"
                  size={18}
                  className="mt-0.5 shrink-0 text-emerald-300"
                />
                <p className="text-sm leading-5 text-zinc-200">
                  {t(syntheticEligibility ? "registrationModal.syntheticEligibilityDescription" : "registrationModal.relicVerificationOnSubmit")}
                </p>
              </div>

              <details className="group border border-white/12 bg-black/35">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-black text-orange-200 marker:content-none">
                  {t("registrationModal.reviewSavedDetails")}
                  <ChevronDown
                    aria-hidden="true"
                    size={18}
                    className="shrink-0 transition-transform group-open:rotate-180"
                  />
                </summary>
                <div className="grid gap-2 border-t border-white/10 p-3 sm:grid-cols-2">
                  <RegistrationProfileValue label={t("registrationModal.displayName")} value={profile.display_name} />
                  <RegistrationProfileValue label={t("registrationModal.ign")} value={profile.in_game_name} />
                  <RegistrationProfileValue label={t("registrationModal.discordOptional")} value={profile.discord_username} />
                  <RegistrationProfileValue label={t(syntheticEligibility ? "registrationModal.syntheticSteamLabel" : "registrationModal.steam")} value={profile.steam_username} />
                  <RegistrationProfileValue label={t("registrationModal.country")} value={profile.country} />
                  <RegistrationProfileValue label={t("registrationModal.region")} value={profile.region} />
                  <RegistrationProfileValue label={t("registrationModal.timezone")} value={profile.timezone} />
                </div>
              </details>

              {!playerReadinessComplete && (
                <div
                  role="alert"
                  data-registration-field="profile"
                  tabIndex={-1}
                  className="border border-orange-500/40 bg-orange-500/10 p-4 outline-none"
                >
                  <p className="text-sm font-bold text-orange-200">
                    {!profileReady
                      ? t("registrationServer.profileRequired")
                      : t("registrationModal.errors.verifiedDivisionRequired")}
                  </p>
                  <Link
                    href="/profile"
                    className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-orange-300 transition hover:text-orange-200"
                  >
                    {t("tournaments.actions.openProfile")}
                  </Link>
                </div>
              )}
              {errors.profile && playerReadinessComplete === false && (
                <FieldError message={errors.profile} />
              )}
            </div>
          )}

          {step === "profile" && !isPhonePresentation && (
            <div className="space-y-5">
              <div>
                <h3
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  className="text-xl font-black text-white outline-none"
                >
                  {t("registrationModal.profileTitle")}
                </h3>
                <p className="mt-2 text-sm leading-6 text-zinc-300">
                  {t("registrationModal.profileDescription")}
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <RegistrationProfileValue label={t("registrationModal.displayName")} value={profile.display_name} />
                <RegistrationProfileValue label={t("registrationModal.ign")} value={profile.in_game_name} />
                <RegistrationProfileValue label={t("registrationModal.discordOptional")} value={profile.discord_username} />
                <RegistrationProfileValue label={t(syntheticEligibility ? "registrationModal.syntheticSteamLabel" : "registrationModal.steam")} value={profile.steam_username} />
                <RegistrationProfileValue label={t("registrationModal.country")} value={profile.country} />
                <RegistrationProfileValue label={t("registrationModal.region")} value={profile.region} />
                <RegistrationProfileValue label={t("registrationModal.timezone")} value={profile.timezone} />
                <RegistrationProfileValue
                  label={t("registrationModal.intendedDivision")}
                  value={form.bracketName || t("registrationModal.notSelected")}
                />
              </div>

              <div className="border border-emerald-500/40 bg-emerald-950/25 p-4">
                <p className="text-sm font-black uppercase tracking-wider text-emerald-300">
                  {t(syntheticEligibility ? "registrationModal.syntheticEligibility" : "registrationModal.freshVerification")}
                </p>
                <p className="mt-2 text-sm leading-6 text-zinc-200">
                  {t(syntheticEligibility ? "registrationModal.syntheticEligibilityDescription" : "registrationModal.freshVerificationDescription")}
                </p>
              </div>

              <Link href="/profile" className="inline-flex text-sm font-bold text-orange-300 transition hover:text-orange-200">{t("registrationModal.updateProfile")}</Link>

            </div>
          )}

          {step === "agreements" && (
            <div
              className={classNames(
                isPhonePresentation ? "space-y-4" : "space-y-5"
              )}
              data-registration-phone-step={
                isPhonePresentation ? "agreements" : undefined
              }
            >
              <div>
                <h3
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  className={classNames(
                    "font-black text-white outline-none",
                    isPhonePresentation ? "text-lg" : "text-xl"
                  )}
                >
                  {t("registrationModal.agreementsTitle")}
                </h3>
                <p
                  className={classNames(
                    "mt-2 text-sm text-zinc-300",
                    isPhonePresentation ? "leading-5" : "leading-6"
                  )}
                >
                  {t("registrationModal.agreementsDescription")}
                </p>
              </div>

              <div className={isPhonePresentation ? "space-y-2" : "space-y-3"}>
                <AgreementCheckbox
                  field="playerParticipationAgreement"
                  compact={isPhonePresentation}
                  label={
                    <DocumentAgreementLabel
                      prefix={t("registrationModal.acceptPrefix")}
                      document={registrationDocuments.ppa}
                      label={t(
                        "registrationModal.playerParticipationAgreementLabel"
                      )}
                    />
                  }
                  checked={form.playerParticipationAgreement}
                  onChange={(checked) => updateField("playerParticipationAgreement", checked)}
                  error={errors.playerParticipationAgreement}
                />
                <AgreementCheckbox
                  field="rulebookAgreement"
                  compact={isPhonePresentation}
                  label={
                    <DocumentAgreementLabel
                      prefix={t("registrationModal.acceptPrefix")}
                      document={registrationDocuments.rulebook}
                      label={t(
                        "registrationModal.officialTournamentRulebookLabel"
                      )}
                    />
                  }
                  checked={form.rulebookAgreement}
                  onChange={(checked) => updateField("rulebookAgreement", checked)}
                  error={errors.rulebookAgreement}
                />
                <AgreementCheckbox
                  field="termsAgreement"
                  compact={isPhonePresentation}
                  label={
                    <DocumentAgreementLabel
                      prefix={t("registrationModal.acceptPrefix")}
                      document={registrationDocuments.terms}
                      label={t("registrationModal.termsOfServiceLabel")}
                    />
                  }
                  checked={form.termsAgreement}
                  onChange={(checked) => updateField("termsAgreement", checked)}
                  error={errors.termsAgreement}
                />
                <AgreementCheckbox
                  field="privacyAcknowledgement"
                  compact={isPhonePresentation}
                  label={
                    <DocumentAgreementLabel
                      prefix={t("registrationModal.acknowledgePrefix")}
                      document={registrationDocuments.privacy}
                      label={t("registrationModal.privacyPolicyLabel")}
                    />
                  }
                  checked={form.privacyAcknowledgement}
                  onChange={(checked) => updateField("privacyAcknowledgement", checked)}
                  error={errors.privacyAcknowledgement}
                />
                <AgreementCheckbox
                  field="age18Confirmation"
                  compact={isPhonePresentation}
                  label={t("registrationModal.ageConfirmation")}
                  checked={form.age18Confirmation}
                  onChange={(checked) => updateField("age18Confirmation", checked)}
                  error={errors.age18Confirmation}
                />
                <AgreementCheckbox
                  field="accountAndSteamOwnershipConfirmation"
                  compact={isPhonePresentation}
                  label={t(syntheticEligibility ? "registrationModal.syntheticOwnershipConfirmation" : "registrationModal.ownershipConfirmation")}
                  checked={form.accountAndSteamOwnershipConfirmation}
                  onChange={(checked) => updateField("accountAndSteamOwnershipConfirmation", checked)}
                  error={errors.accountAndSteamOwnershipConfirmation}
                />
              </div>

              {waitlistSubmission && (
                <div
                  role="alert"
                  className="border border-amber-400/45 bg-amber-500/10 p-4"
                >
                  <p className="text-sm font-black uppercase tracking-wider text-amber-200">
                    {t("tournaments.actions.joinWaitlist")}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-amber-100">
                    {t("registrationServer.waitlistConfirmation")}
                  </p>
                </div>
              )}

              {submissionError && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="whitespace-pre-line border border-orange-500/50 bg-orange-500/10 p-4 text-sm font-bold text-orange-200"
                >
                  {submissionError}
                </div>
              )}
            </div>
          )}

          {step === "submitted" && (
            <div
              role="status"
              aria-live="polite"
              className={classNames(
                "grid w-full place-items-center text-center",
                isPhonePresentation ? "py-6" : "py-10"
              )}
            >
              <div className="grid h-16 w-16 place-items-center rounded-full border border-emerald-400/70 bg-emerald-950/40 shadow-[0_0_32px_rgba(16,185,129,0.35)]">
                <CheckCircle2 className="text-emerald-300" size={30} />
              </div>
              <h3
                ref={stepHeadingRef}
                tabIndex={-1}
                className="mt-5 text-2xl font-black text-white outline-none"
              >
                {isWaitlistOutcome
                  ? t("registrationModal.waitlistJoinedTitle")
                  : t("registrationModal.submittedTitle")}
              </h3>
              <p className="mt-2 text-sm font-bold uppercase tracking-wider text-emerald-300">
                {isWaitlistOutcome && displayedWaitlistPosition !== null
                  ? t("registrationServer.waitlistSubmittedPosition", {
                      position: displayedWaitlistPosition,
                    })
                  : isWaitlistOutcome
                    ? t("registrationModal.waitlistPositionPending")
                    : t("registrationModal.pendingAdminReview")}
              </p>
              {isWaitlistOutcome ? (
                <div className="mt-4 max-w-xl space-y-3 text-sm leading-6 text-zinc-300">
                  <p>{t("registrationModal.waitlistResultDescription")}</p>
                  <p className="font-bold text-zinc-100">
                    {t("registrationModal.waitlistNoAction")}
                  </p>
                </div>
              ) : (
                <div className="mt-6 w-full max-w-2xl">
                  <h4 className="text-sm font-black uppercase tracking-[0.18em] text-orange-200">
                    {t("registrationModal.whatHappensNext")}
                  </h4>
                  <ol
                    data-registration-success-stages
                    className="mt-3 grid gap-2 text-left sm:grid-cols-2"
                  >
                    {registrationSuccessStages.map((label, index) => (
                      <li
                        key={label}
                        className="flex min-h-11 items-center gap-3 border border-white/10 bg-black/35 px-3 py-2.5 text-sm font-bold text-zinc-100"
                      >
                        <span
                          aria-hidden="true"
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-orange-400/45 bg-orange-500/10 text-xs font-black text-orange-200"
                        >
                          {index + 1}
                        </span>
                        <span className="min-w-0 break-words">{label}</span>
                      </li>
                    ))}
                  </ol>
                  <div className="mt-4 space-y-2 text-sm leading-6 text-zinc-300">
                    <p className="font-bold text-white">
                      {t("registrationModal.reviewTime")}
                    </p>
                    <p>{t("registrationModal.successGuidance")}</p>
                  </div>
                  <div
                    data-registration-match-timing
                    className="mt-4 border border-amber-300/25 bg-amber-500/10 p-4 text-left"
                  >
                    <p className="text-xs font-black uppercase tracking-[0.18em] text-amber-200">
                      {t("registrationModal.matchTimingTitle")}
                    </p>
                    <p className="mt-2 text-sm leading-6 text-zinc-200">
                      {t("registrationModal.matchTimingDescription")}
                    </p>
                    <p className="mt-1 text-sm leading-6 text-zinc-300">
                      {t("registrationModal.matchTimingDeadline")}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {step === "tournament" && (
          <ModalButtons
            persistent={isPhonePresentation}
            onClose={requestClose}
            onNext={goToProfileStep}
            isLoading={isSubmitting}
            isDisabled={
              !verifiedBracketAvailable ||
              registrationAvailability === "closed" ||
              registrationAvailability === "launched" ||
              registrationAvailability === "not_held"
            }
          />
        )}
        {step === "profile" && (
          <ModalButtons
            persistent={isPhonePresentation}
            onBack={() => setStep("tournament")}
            onNext={goToAgreementsStep}
            isLoading={isSubmitting}
            isDisabled={!playerReadinessComplete}
          />
        )}
        {step === "agreements" && (
          <ModalButtons
            persistent={isPhonePresentation}
            onBack={() => setStep("profile")}
            onNext={submitRegistration}
            nextLabel={
              waitlistSubmission
                ? t("tournaments.actions.joinWaitlist")
                : isPhonePresentation
                  ? t("tournaments.actions.register")
                  : t("registrationModal.submitRegistration")
            }
            isLoading={isSubmitting}
          />
        )}
        {step === "submitted" && (
          <SubmittedModalButtons
            persistent={isPhonePresentation}
            onClose={requestClose}
          />
        )}
      </section>
    </div>,
    portalRoot
  );
}

function getRegistrationResultMessage(
  result: TournamentRegistrationResult,
  t: CompetitionTranslator
) {
  const keyByCode: Partial<
    Record<TournamentRegistrationResult["code"], string>
  > = {
    AUTH_REQUIRED: "registrationServer.authRequired",
    INVALID_INPUT: "registrationServer.invalidInput",
    SERVICE_UNAVAILABLE: "registrationServer.serviceUnavailable",
    PROFILE_VERIFICATION_FAILED: "registrationServer.profileVerificationFailed",
    PROFILE_REQUIRED: "registrationServer.profileRequired",
    STEAM_REQUIRED: "registrationServer.steamRequired",
    DUPLICATE_REGISTRATION: "registrationServer.duplicate",
    TOURNAMENT_UNAVAILABLE: "registrationServer.tournamentUnavailable",
    REGISTRATION_UNAVAILABLE: "registrationServer.registrationUnavailable",
    RELIC_UNAVAILABLE: "registrationServer.relicUnavailable",
    STEAM_IDENTITY_INVALID: "registrationServer.steamIdentityInvalid",
    RELIC_PROFILE_NOT_FOUND: "registrationServer.relicProfileNotFound",
    STEAM_IDENTITY_MISMATCH: "registrationServer.steamIdentityMismatch",
    RELIC_IDENTITY_CONFLICT: "registrationServer.steamIdentityMismatch",
    ELO_UNAVAILABLE: "registrationServer.eloUnavailable",
    ELO_VERIFICATION_FAILED: "registrationServer.eloVerificationFailed",
    DIVISION_MISMATCH: "registrationServer.divisionMismatch",
    LEGAL_DOCUMENTS_UNAVAILABLE: "registrationServer.legalUnavailable",
    WAITLIST_QUEUE_ACTIVE: "registrationServer.waitlistQueueActive",
    BRACKET_FULL: "registrationServer.bracketFull",
    WAITLIST_CONFIRMATION_REQUIRED: "registrationServer.waitlistConfirmation",
    REGISTRATION_FAILED: "registrationServer.failed",
    REGISTRATION_SUBMITTED: "registrationServer.submitted",
    WAITLIST_SUBMITTED: result.values?.position
      ? "registrationServer.waitlistSubmittedPosition"
      : "registrationServer.waitlistSubmitted",
  };
  const key = keyByCode[result.code];
  return key
    ? t(key, {
        position: result.values?.position ?? "",
      })
    : result.message;
}

function FieldError({ message, id }: { message?: string; id?: string }) {
  if (!message) return null;

  return (
    <p
      id={id}
      role="alert"
      className="mt-2 break-words text-xs font-bold text-orange-300"
    >
      {message}
    </p>
  );
}

function RegistrationReadinessItem({
  label,
  ready,
}: {
  label: string;
  ready: boolean;
}) {
  return (
    <li
      className={classNames(
        "flex min-h-11 items-center gap-3 border px-3 py-2.5 text-sm font-bold",
        ready
          ? "border-emerald-500/35 bg-emerald-950/20 text-zinc-100"
          : "border-orange-500/40 bg-orange-500/10 text-orange-100"
      )}
    >
      {ready ? (
        <CheckCircle2
          aria-hidden="true"
          size={18}
          className="shrink-0 text-emerald-300"
        />
      ) : (
        <Info
          aria-hidden="true"
          size={18}
          className="shrink-0 text-orange-300"
        />
      )}
      <span className="min-w-0 break-words">{label}</span>
    </li>
  );
}

function RegistrationProfileValue({
  label,
  value,
  className,
}: {
  label: string;
  value: string | null;
  className?: string;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);

  return (
    <div className={classNames("min-w-0 p-4", tournamentInsetCardClass, className)}>
      <p className="text-xs font-black uppercase tracking-wider text-zinc-500">{label}</p>
      <p className="mt-2 break-words text-sm font-bold text-white">
        {value || t("registrationServer.notAvailable")}
      </p>
    </div>
  );
}

function DocumentAgreementLabel({
  prefix,
  document,
  label,
}: {
  prefix: string;
  document: RegistrationDocumentSet[keyof RegistrationDocumentSet];
  label: string;
}) {
  const locale = useOptionalLocale();
  const t = useOptionalTranslations("competition", competitionEnglish);
  const effectiveDate = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    timeZone: "Australia/Sydney",
    year: "numeric",
  }).format(new Date(document.effectiveDate));
  const abbreviatedSha256 = `${document.sha256.slice(0, 12)}…`;

  return (
    <>
      {prefix}{" "}
      <Link
        aria-label={t("registrationServer.documentLinkAria", {
          label,
          version: document.version,
        })}
        href={document.downloadUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => event.stopPropagation()}
        className="text-orange-300 underline decoration-orange-500/60 underline-offset-4 transition hover:text-orange-200"
      >
        {t("registrationServer.documentVersion", {
          label,
          version: document.version,
        })}
      </Link>
      .
      <span className="mt-1 block text-xs font-medium text-zinc-400">
        {t("registrationServer.documentEffective", {
          date: effectiveDate,
          sha256: abbreviatedSha256,
        })}
      </span>
    </>
  );
}

function AgreementCheckbox({
  field,
  label,
  checked,
  onChange,
  error,
  compact = false,
}: {
  field: keyof RegistrationFormState;
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
  compact?: boolean;
}) {
  const errorId = useId();

  return (
    <div>
      <label
        className={classNames(
          "flex min-h-11 cursor-pointer items-start gap-3 border bg-black/45 transition hover:border-orange-500/70 hover:bg-orange-500/10",
          compact ? "p-3" : "p-4",
          error ? "border-orange-400/80" : "border-white/12"
        )}
      >
        <input
          data-registration-field={field}
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="mt-1 h-4 w-4 shrink-0 accent-orange-500"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
        />
        <span className="break-words text-sm font-bold text-zinc-200">{label}</span>
      </label>
      <FieldError id={errorId} message={error} />
    </div>
  );
}

function ModalButtons({
  onClose,
  onBack,
  onNext,
  nextLabel,
  isLoading = false,
  isDisabled = false,
  persistent = false,
}: {
  onClose?: () => void;
  onBack?: () => void;
  onNext: () => void | Promise<void>;
  nextLabel?: string;
  isLoading?: boolean;
  isDisabled?: boolean;
  persistent?: boolean;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);

  return (
    <footer
      data-registration-action-footer={persistent ? "persistent" : "standard"}
      className={classNames(
        "flex shrink-0 gap-3 border-t border-slate-800",
        persistent
          ? "flex-row items-center bg-black/95 px-4 pt-3 [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]"
          : "mx-5 mb-5 flex-col-reverse pt-5 sm:flex-row sm:justify-between"
      )}
    >
      <div className={persistent ? "shrink-0" : undefined}>
        {onBack && (
          <button
            type="button"
            disabled={isLoading}
            onClick={onBack}
            className={classNames(
              "min-h-11 rounded border border-slate-700 px-5 py-3 text-xs font-black uppercase tracking-wide text-zinc-300 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-60",
              persistent ? "w-auto" : "w-full sm:w-auto"
            )}
          >
            {t("registrationModal.back")}
          </button>
        )}
        {onClose && (
          <button
            type="button"
            disabled={isLoading}
            onClick={onClose}
            className={classNames(
              "min-h-11 rounded border border-slate-700 px-5 py-3 text-xs font-black uppercase tracking-wide text-zinc-300 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-60",
              persistent ? "w-auto" : "w-full sm:w-auto"
            )}
          >
            {t("registrationModal.cancel")}
          </button>
        )}
      </div>
      <button
        type="button"
        disabled={isLoading || isDisabled}
        onClick={onNext}
        className={classNames(
          "min-h-11 rounded bg-orange-500 px-5 py-3 text-xs font-black uppercase tracking-wide text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-60",
          persistent ? "min-w-0 flex-1" : "w-full sm:w-auto"
        )}
      >
        {isLoading
          ? t("registrationModal.submitting")
          : nextLabel ?? t("registrationModal.continue")}
      </button>
    </footer>
  );
}

function SubmittedModalButtons({
  onClose,
  persistent = false,
}: {
  onClose: () => void;
  persistent?: boolean;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);

  return (
    <footer
      data-registration-action-footer={persistent ? "persistent" : "standard"}
      className={classNames(
        "flex shrink-0 gap-3 border-t border-slate-800",
        persistent
          ? "flex-row items-center bg-black/95 px-4 pt-3 [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]"
          : "mx-5 mb-5 flex-col pt-5 sm:flex-row sm:justify-end"
      )}
    >
      <Link
        href="/dashboard"
        className={classNames(
          "inline-flex min-h-11 items-center justify-center rounded bg-orange-500 px-5 py-3 text-center text-xs font-black uppercase tracking-wide text-white transition hover:bg-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black",
          persistent ? "min-w-0 flex-1" : "w-full sm:w-auto"
        )}
      >
        {t("registrationModal.openDashboard")}
      </Link>
      <button
        type="button"
        onClick={onClose}
        className={classNames(
          "min-h-11 rounded border border-slate-700 px-5 py-3 text-xs font-black uppercase tracking-wide text-zinc-300 transition hover:border-slate-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black",
          persistent ? "shrink-0" : "w-full sm:w-auto"
        )}
      >
        {t("tournaments.actions.close")}
      </button>
    </footer>
  );
}

function MobileCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={classNames(
        "w-full max-w-full min-w-0 p-4",
        tournamentCardClass,
        className
      )}
    >
      {children}
    </section>
  );
}


function MobileParticipants({ tournament }: { tournament: TournamentCard }) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const [query, setQuery] = useState("");
  const participantSections = useMemo(
    () =>
      tournament.brackets
        .map((bracket) => ({
          bracket,
          participants: tournament.participants.filter(
            (participant) => participant.bracketId === bracket.id
          ),
        }))
        .map((section) => ({
          ...section,
          totalCount: section.participants.length,
        })),
    [tournament.brackets, tournament.participants]
  );
  const filteredByBracket = useMemo(() => {
    return participantSections.map((section) => ({
      ...section,
      participants: section.participants.filter((participant) =>
        tournamentParticipantMatchesQuery(participant, query)
      ),
    }));
  }, [participantSections, query]);

  return (
    <div className="space-y-5">
      <div className="space-y-4">
        <div>
          <h2 className="break-words text-xl font-black text-white">
            {t("tournaments.participants.title", { tournament: tournament.title })}
          </h2>
          <p className="mt-1 break-words text-sm text-zinc-400">
            {t("tournaments.participants.description")}
          </p>
        </div>
        <div className="relative w-full max-w-full">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("tournaments.participants.search")}
            className="min-h-11 w-full rounded border border-white/12 bg-black/55 py-2.5 pl-10 pr-3 text-sm text-white outline-none transition focus:border-orange-400"
          />
        </div>
      </div>

      {filteredByBracket.map((section) => (
        <MobileParticipantSection
          key={section.bracket.id}
          title={t("tournaments.participants.bracketTitle", { bracket: section.bracket.name })}
          requirement={section.bracket.requirement}
          participants={section.participants}
          totalCount={section.totalCount}
        />
      ))}
    </div>
  );
}

function MobileParticipantSection({
  title,
  requirement,
  participants,
  totalCount,
}: {
  title: string;
  requirement: string;
  participants: TournamentParticipant[];
  totalCount: number;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();

  return (
    <MobileCard>
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-lg font-black text-white">{title}</h3>
          <p className="mt-1 break-words text-sm text-zinc-500">{requirement}</p>
        </div>
        <StatusPill tone="neutral">{t("tournaments.participants.approvedCount", { count: totalCount })}</StatusPill>
      </div>

      <div className="mt-5 space-y-3">
        {participants.map((participant, index) => (
          <article
            key={participant.registrationId}
            className={classNames("w-full max-w-full min-w-0 p-4", tournamentInsetCardClass)}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-xs text-zinc-500">#{index + 1}</p>
                <h4 className="mt-1 break-words text-base">
                  <ParticipantIdentity
                    participant={participant}
                    className="font-black text-white"
                  />
                </h4>
              </div>
              <StatusPill tone="green">{t("tournaments.participants.approved")}</StatusPill>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div className="min-w-0">
                <p className="text-xs font-black uppercase tracking-wider text-zinc-500">
                  {t("tournaments.participants.country")}
                </p>
                <p className="mt-1 break-words font-bold text-zinc-200">
                  {formatParticipantFact(participant.country, locale)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-black uppercase tracking-wider text-zinc-500">
                  ELO
                </p>
                <p className="mt-1 break-words font-bold text-zinc-200">
                  {formatParticipantFact(participant.elo, locale)}
                </p>
              </div>
            </div>
          </article>
        ))}
        {participants.length === 0 && (
          <p className="border border-white/12 bg-black/30 p-6 text-center text-sm text-zinc-500">
            {t("tournaments.participants.empty")}
          </p>
        )}
      </div>
    </MobileCard>
  );
}

function MobileBrackets({
  tournament,
  viewer,
  matchResultSubmissions,
  matchResultReportGroups,
  focusedMatchId,
  unreadByMatchId,
}: {
  tournament: TournamentCard;
  viewer: TournamentViewer;
  matchResultSubmissions: MatchResultSubmission[];
  matchResultReportGroups: MatchResultReportGroup[];
  focusedMatchId: string | null;
  unreadByMatchId: MatchRoomUnreadMap;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const pinnedRoomId = useSearchParams()?.get("room") ?? null;
  const participantsById = new Map(
    tournament.bracketParticipants.map((participant) => [
      participant.registrationId,
      participant,
    ])
  );
  const [selectedAdminMatchId, setSelectedAdminMatchId] =
    useState<string | null>(null);
  const [selectedPlayerMatchId, setSelectedPlayerMatchId] =
    useState<string | null>(null);
  const terminalTournament = isTournamentTerminalStatus(
    tournament.statusValue
  ) || tournament.statusValue === "completed";
  const selectedAdminBracket =
    selectedAdminMatchId === null
      ? null
      : tournament.generatedBrackets.find((generated) =>
          generated.matches.some((match) => match.id === selectedAdminMatchId)
        ) ?? null;
  const selectedAdminMatch =
    selectedAdminBracket === null
      ? null
      : selectedAdminBracket.matches.find(
          (match) => match.id === selectedAdminMatchId
        ) ?? null;

  useEffect(() => {
    if (!focusedMatchId || window.matchMedia("(min-width: 1024px)").matches) {
      return;
    }

    window.requestAnimationFrame(() => {
      const focusedBracket = tournament.generatedBrackets.find((generated) =>
        generated.matches.some((match) => match.id === focusedMatchId)
      );
      const focusedMatch = focusedBracket?.matches.find(
        (match) => match.id === focusedMatchId
      );
      const viewerOwnsMatch = Boolean(
        focusedMatch &&
          viewer.registrationIds.some(
            (registrationId) =>
              registrationId === focusedMatch.playerOneRegistrationId ||
              registrationId === focusedMatch.playerTwoRegistrationId
          )
      );

      if (
        focusedMatch &&
        (viewerOwnsMatch || Boolean(pinnedRoomId && !viewer.isAdmin && viewer.registrationIds.length))
      ) {
        setSelectedPlayerMatchId(focusedMatchId);
      } else if (viewer.isAdmin) {
        setSelectedAdminMatchId(focusedMatchId);
      }
      document
        .getElementById(`match-mobile-${focusedMatchId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [focusedMatchId, pinnedRoomId, tournament.generatedBrackets, viewer]);

  return (
    <div className="w-full max-w-full min-w-0 space-y-5">
      <div className="min-w-0">
        <h2 className="break-words text-2xl font-black text-white">
          {tournament.title} — {t("tournaments.brackets.title")}
        </h2>
        <p className="mt-1 break-words text-sm text-zinc-400">
          {tournament.brackets
            .map((bracket) => `${bracket.name}: ${bracket.requirement}`)
            .join(" - ")}
        </p>
      </div>

      {tournament.brackets.map((bracket) => {
        const coverage = tournament.casterCoverage?.filter((record) => record.scope === "tournament" || record.division_id === bracket.id);
        const divisionState = getTournamentDivisionStateForBracket(
          tournament,
          bracket.id
        );
        const generated = tournament.generatedBrackets.find(
          (item) => item.tournamentBracketId === bracket.id
        );
        const approvedCount = tournament.participants.filter(
          (participant) => participant.bracketId === bracket.id
        ).length;
        const champion = generated
          ? getBracketChampion(generated, participantsById)
          : null;
        const completedWithoutChampion = generated
          ? isBracketCompletedWithoutChampion(generated)
          : false;
        const hasVisibleResultHistory = Boolean(
          generated &&
            (matchResultSubmissions.some((submission) =>
              generated.matches.some(
                (match) => match.id === submission.matchId
              )
            ) ||
              matchResultReportGroups.some((reportGroup) =>
                generated.matches.some(
                  (match) => match.id === reportGroup.matchId
                )
              ))
        );
        const hasOwnedMatch = Boolean(
          generated?.matches.some(
            (match) =>
              viewer.registrationIds.includes(
                match.playerOneRegistrationId ?? ""
              ) ||
              viewer.registrationIds.includes(
                match.playerTwoRegistrationId ?? ""
              )
          )
        );
        const canOpenResults = Boolean(
          generated &&
            (hasOwnedMatch || (!viewer.isAdmin && hasVisibleResultHistory) || Boolean(pinnedRoomId && generated.matches.some((match) => match.id === focusedMatchId)))
        );

        return (
          <MobileCard key={bracket.id} className="overflow-visible">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <h3 className="break-words text-lg font-black text-white">
                    {bracket.name}
                  </h3>
                  <TournamentDivisionStatePill resolution={divisionState} />
                  {generated && canOpenResults && (
                    <BracketMatchResultsWorkspace
                      bracketName={bracket.name}
                      bracketFormat={generated.format}
                      matches={generated.matches}
                      participantsById={participantsById}
                      viewer={viewer}
                      matchResultSubmissions={matchResultSubmissions}
                      matchResultReportGroups={matchResultReportGroups}
                      readOnly={terminalTournament}
                      selectedMatchId={
                        generated.matches.some(
                          (match) => match.id === selectedPlayerMatchId
                        )
                          ? selectedPlayerMatchId
                          : null
                      }
                      onSelectedMatchChange={setSelectedPlayerMatchId}
                    />
                  )}
                </div>
                <p className="mt-1 break-words text-sm text-zinc-400">
                  {generated
                    ? t("bracketSummary.playerSlots", {
                        format: formatCompetitionFormat(generated.format, t),
                        count: formatNumber(generated.slotCount, locale),
                      })
                    : t("bracketSummary.approvedMinimum", {
                        count: formatNumber(approvedCount, locale),
                      })}
                </p>
              </div>
              {generated && (
                <span className="break-words text-xs uppercase tracking-wider text-zinc-500">
                  {t("tournaments.brackets.generated")} {formatDateTime(generated.generatedAt, locale)}
                </span>
              )}
            </div>

            {champion && (
              <ChampionPresentation
                bracketName={bracket.name}
                champion={champion}
              />
            )}
            {completedWithoutChampion && (
              <NoChampionPresentation bracketName={bracket.name} />
            )}
            {coverage?.length ? <DivisionCasterCoverage divisionId={bracket.id} records={coverage} locale={locale} /> : null}

            {!generated ? (
              <p className="mt-6 border border-white/12 p-6 text-center text-zinc-500">
                {t("tournaments.brackets.empty")}
              </p>
            ) : generated.format === "round_robin" ? (
              <MobileRoundRobinBracket
                coverage={coverage?.length ? { divisionId: bracket.id, records: coverage } : undefined}
                matches={generated.matches}
                unreadByMatchId={unreadByMatchId}
                viewerRegistrationIds={viewer.registrationIds}
                onPlayerMatchSelect={(match) => setSelectedPlayerMatchId(match.id)}
                standings={generated.standings}
                participantsById={participantsById}
                adminReadOnly={terminalTournament}
                onAdminMatchSelect={
                  viewer.isAdmin
                    ? (match) => setSelectedAdminMatchId(match.id)
                    : undefined
                }
              />
            ) : (
              <div className="w-full max-w-full overflow-x-auto overscroll-x-contain">
                <SingleEliminationBracket
                  coverage={coverage?.length ? { divisionId: bracket.id, records: coverage } : undefined}
                  matches={generated.matches}
                  participantsById={participantsById}
                  adminReadOnly={terminalTournament}
                  focusedMatchId={focusedMatchId}
                  anchorPrefix="match-mobile"
                  unreadByMatchId={unreadByMatchId}
                  viewerRegistrationIds={viewer.registrationIds}
                  onPlayerMatchSelect={(match) =>
                    setSelectedPlayerMatchId(match.id)
                  }
                  onAdminMatchSelect={
                    viewer.isAdmin
                      ? (match) => setSelectedAdminMatchId(match.id)
                      : undefined
                  }
                />
              </div>
            )}
          </MobileCard>
        );
      })}

      {viewer.isAdmin && selectedAdminMatch && (
        <AdminMatchManagementModal
          tournament={tournament}
          match={selectedAdminMatch}
          bracketFormat={selectedAdminBracket?.format ?? "single_elimination"}
          participantsById={participantsById}
          viewer={viewer}
          submissions={matchResultSubmissions.filter(
            (submission) => submission.matchId === selectedAdminMatch.id
          )}
          reportGroups={matchResultReportGroups.filter(
            (reportGroup) => reportGroup.matchId === selectedAdminMatch.id
          )}
          readOnly={terminalTournament}
          onClose={() => setSelectedAdminMatchId(null)}
        />
      )}
    </div>
  );
}

export function MobileRoundRobinBracket({
  matches,
  standings,
  participantsById,
  adminReadOnly,
  onAdminMatchSelect,
  onPlayerMatchSelect,
  viewerRegistrationIds = [],
  unreadByMatchId,
  coverage,
}: {
  matches: GeneratedTournamentMatch[];
  standings: TournamentCard["generatedBrackets"][number]["standings"];
  participantsById: Map<string, TournamentParticipant>;
  adminReadOnly: boolean;
  onAdminMatchSelect?: (match: GeneratedTournamentMatch) => void;
  onPlayerMatchSelect?: (match: GeneratedTournamentMatch) => void;
  viewerRegistrationIds?: string[];
  unreadByMatchId?: MatchRoomUnreadMap;
  coverage?: BracketCoverage;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();

  return (
    <div className="mt-6 grid w-full max-w-full min-w-0 gap-5">
      <div className="grid gap-4">
        {matches.map((match) => (
          <MatchCard
            key={match.id}
            match={toDisplayMatch(match, participantsById)}
            matchId={match.id}
            anchorId={`match-mobile-${match.id}`}
            coverage={coverage ? <MatchCasterCoverage {...coverage} matchId={match.id} locale={locale} /> : null}
            unread={unreadByMatchId?.get(match.id)}
            onPlayerSelect={onPlayerMatchSelect && viewerRegistrationIds.some((registrationId) =>
              registrationId === match.playerOneRegistrationId || registrationId === match.playerTwoRegistrationId
            ) ? () => onPlayerMatchSelect(match) : undefined}
            adminReadOnly={adminReadOnly}
            onAdminSelect={
              onAdminMatchSelect ? () => onAdminMatchSelect(match) : undefined
            }
          />
        ))}
      </div>
      <div className={classNames("w-full max-w-full min-w-0 p-4", tournamentInsetCardClass)}>
        <h4 className="font-black text-white">{t("tournaments.brackets.standings")}</h4>
        <div className="mt-4 space-y-2">
          {standings
            .slice()
            .sort(
              (left, right) =>
                (left.rank ?? Number.MAX_SAFE_INTEGER) -
                  (right.rank ?? Number.MAX_SAFE_INTEGER) ||
                right.points - left.points ||
                right.wins - left.wins
            )
            .map((standing, index) => (
              <div
                key={standing.registrationId}
                className={classNames("grid grid-cols-[32px_minmax(0,1fr)] gap-3 p-3 text-sm", tournamentInsetCardClass)}
              >
                <span className="font-mono text-zinc-500">
                  {standing.rank ?? index + 1}
                </span>
                <span className="min-w-0 break-words font-bold text-white">
                  {participantsById.get(standing.registrationId)?.name ??
                    t("tournaments.brackets.participant")}
                </span>
                <span className="col-start-2 text-zinc-400">
                  {standing.wins}{t("tournaments.brackets.win")} {standing.losses}{t("tournaments.brackets.loss")} — {standing.points} {t("tournaments.brackets.points")}
                </span>
              </div>
            ))}
          {standings.length === 0 && (
            <p className="border border-white/12 p-4 text-sm text-zinc-500">
              {t("tournaments.brackets.standingsEmpty")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function MobileMedia({ tournament }: { tournament: TournamentCard }) {
  return (
    <MobileCard>
      <TournamentMedia tournament={tournament} presentation="mobile" />
    </MobileCard>
  );
}

function MobileAnnouncements({ tournament }: { tournament: TournamentCard }) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const messages = getAnnouncementMessages(tournament, t, locale);

  return (
    <div className="space-y-4">
      {messages.map((text, index) => (
        <MobileCard key={text}>
          <div className="flex min-w-0 gap-3">
            <Radio size={18} className="mt-1 shrink-0 text-orange-300" />
            <div className="min-w-0">
              <p className="break-words text-xs font-black uppercase tracking-wider text-zinc-500">
                {t("announcements.update", {
                  number: formatNumber(index + 1, locale),
                })}
              </p>
              <p className="mt-1 break-words text-zinc-200">{text}</p>
            </div>
          </div>
        </MobileCard>
      ))}
    </div>
  );
}

function getAnnouncementMessages(
  tournament: TournamentCard,
  t: CompetitionTranslator,
  locale: Locale
) {
  return [
    t("announcements.status", {
      title: tournament.title,
      status: tournament.status,
    }),
    tournament.schedule[0],
    t("announcements.participants", {
      players: formatNumber(tournament.players, locale),
      brackets: formatNumber(tournament.brackets.length, locale),
    }),
  ];
}

function MobileMainContent({
  activeTab,
  tournament,
  viewer,
  matchResultSubmissions,
  matchResultReportGroups,
  focusedMatchId,
  unreadByMatchId,
  tournamentPollsByTournament,
  pollLoadError,
  highlightedPollId,
}: {
  activeTab: TabKey;
  activeOverviewPanel: OverviewPanelKey;
  setActiveOverviewPanel: (panel: OverviewPanelKey) => void;
  tournament: TournamentCard;
  tournaments: TournamentCard[];
  viewer: TournamentViewer;
  matchResultSubmissions: MatchResultSubmission[];
  matchResultReportGroups: MatchResultReportGroup[];
  focusedMatchId: string | null;
  unreadByMatchId: MatchRoomUnreadMap;
  tournamentPollsByTournament: Record<string, PollViewerProjection[]>;
  pollLoadError: string | null;
  highlightedPollId: string | null;
}) {
  return (
    <main className="relative z-10 w-full max-w-full min-w-0 px-4 py-5 sm:px-5">
      {activeTab === "participants" && <MobileParticipants tournament={tournament} />}
      {activeTab === "brackets" && (
        <MobileBrackets
          tournament={tournament}
          viewer={viewer}
          matchResultSubmissions={matchResultSubmissions}
          matchResultReportGroups={matchResultReportGroups}
          focusedMatchId={focusedMatchId}
          unreadByMatchId={unreadByMatchId}
        />
      )}
      {activeTab === "decisions" && (
        <PollsAndDecisions
          key={tournament.id}
          surface="tournament"
          tournamentId={tournament.id}
          initialPolls={tournamentPollsByTournament[tournament.id] ?? []}
          initialError={pollLoadError}
          highlightedPollId={highlightedPollId}
          presentation="mobile"
        />
      )}
      {activeTab === "media" && <MobileMedia tournament={tournament} />}
      {activeTab === "announcements" && (
        <MobileAnnouncements tournament={tournament} />
      )}
    </main>
  );
}

function MainContent({
  activeTab,
  tournament,
  viewer,
  matchResultSubmissions,
  matchResultReportGroups,
  focusedMatchId,
  unreadByMatchId,
  tournamentPollsByTournament,
  pollLoadError,
  highlightedPollId,
}: {
  activeTab: TabKey;
  activeOverviewPanel: OverviewPanelKey;
  setActiveOverviewPanel: (panel: OverviewPanelKey) => void;
  tournament: TournamentCard;
  tournaments: TournamentCard[];
  viewer: TournamentViewer;
  matchResultSubmissions: MatchResultSubmission[];
  matchResultReportGroups: MatchResultReportGroup[];
  focusedMatchId: string | null;
  unreadByMatchId: MatchRoomUnreadMap;
  tournamentPollsByTournament: Record<string, PollViewerProjection[]>;
  pollLoadError: string | null;
  highlightedPollId: string | null;
}) {
  return (
    <main className="relative z-10 px-5 py-6 lg:px-8">
      {activeTab === "participants" && <Participants tournament={tournament} />}
      {activeTab === "brackets" && (
        <Brackets
          tournament={tournament}
          viewer={viewer}
          matchResultSubmissions={matchResultSubmissions}
          matchResultReportGroups={matchResultReportGroups}
          focusedMatchId={focusedMatchId}
          unreadByMatchId={unreadByMatchId}
        />
      )}
      {activeTab === "decisions" && (
        <PollsAndDecisions
          key={tournament.id}
          surface="tournament"
          tournamentId={tournament.id}
          initialPolls={tournamentPollsByTournament[tournament.id] ?? []}
          initialError={pollLoadError}
          highlightedPollId={highlightedPollId}
          presentation="desktop"
        />
      )}
      {activeTab === "media" && <Media tournament={tournament} />}
      {activeTab === "announcements" && <Announcements tournament={tournament} />}
    </main>
  );
}

type RegistrationGate =
  | "locale"
  | "account"
  | "profile"
  | "documents"
  | "closed"
  | "error";

function RegistrationGatePrompt({
  type,
  onClose,
  onContinueEnglish,
  continueEnglishPending = false,
}: {
  type: RegistrationGate;
  onClose: () => void;
  onContinueEnglish?: () => void;
  continueEnglishPending?: boolean;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const initialFocusRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const content = {
    locale: {
      eyebrow: t("gate.title"),
      title: t("gate.title"),
      description: t("gate.description"),
    },
    account: {
      eyebrow: t("tournaments.gatePrompt.accountEyebrow"),
      title: t("tournaments.gatePrompt.accountTitle"),
      description: t("tournaments.gatePrompt.accountDescription"),
    },
    profile: {
      eyebrow: t("tournaments.gatePrompt.profileEyebrow"),
      title: t("tournaments.gatePrompt.profileTitle"),
      description: t("tournaments.gatePrompt.profileDescription"),
    },
    documents: {
      eyebrow: t("tournaments.gatePrompt.documentsEyebrow"),
      title: t("tournaments.gatePrompt.documentsTitle"),
      description: t("tournaments.gatePrompt.documentsDescription"),
    },
    closed: {
      eyebrow: t("tournaments.gatePrompt.closedEyebrow"),
      title: t("tournaments.gatePrompt.closedTitle"),
      description: t("tournaments.gatePrompt.closedDescription"),
    },
    error: {
      eyebrow: t("tournaments.gatePrompt.errorEyebrow"),
      title: t("tournaments.gatePrompt.errorTitle"),
      description: t("tournaments.gatePrompt.errorDescription"),
    },
  }[type];

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    const focusable = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      );
    window.requestAnimationFrame(() =>
      (initialFocusRef.current ?? focusable()[0])?.focus()
    );

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !continueEnglishPending) {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [continueEnglishPending, onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] grid place-items-center bg-black/85 px-4 py-6 backdrop-blur"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !continueEnglishPending) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="w-full max-w-lg border border-orange-500/30 bg-[linear-gradient(145deg,rgba(12,12,12,0.98),rgba(0,0,0,0.99))] p-6 shadow-2xl shadow-black/50"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.25em] text-orange-300">
              {content.eyebrow}
            </p>
            <h2 id={titleId} className="mt-3 text-2xl font-black text-white">
              {content.title}
            </h2>
          </div>
          <button
            type="button"
            ref={type === "locale" ? undefined : initialFocusRef}
            onClick={onClose}
            className="shrink-0 rounded-lg bg-slate-800 p-2 text-zinc-300 transition hover:bg-slate-700 hover:text-white"
            aria-label={t("tournaments.gatePrompt.closeAria")}
          >
            <X size={18} />
          </button>
        </div>

        <p id={descriptionId} className="mt-4 leading-7 text-zinc-300">
          {content.description}
        </p>

        {type === "locale" && (
          <p className="mt-3 text-sm leading-6 text-zinc-400">
            {t("gate.notEvidence")}
          </p>
        )}

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {type === "locale" && (
            <>
              <button
                type="button"
                ref={initialFocusRef}
                onClick={onContinueEnglish}
                disabled={continueEnglishPending}
                className="rounded-xl bg-orange-500 px-4 py-3 text-center text-sm font-black uppercase tracking-wide text-white transition hover:bg-orange-400 disabled:cursor-wait disabled:opacity-60"
              >
                {continueEnglishPending
                  ? t("registrationActions.updating")
                  : t("gate.continueEnglish")}
              </button>
              <button
                type="button"
                onClick={onClose}
                disabled={continueEnglishPending}
                className="rounded-xl border border-white/12 bg-black/45 px-4 py-3 text-center text-sm font-black uppercase tracking-wide text-white transition hover:border-orange-500 disabled:opacity-60"
              >
                {t("gate.goBack")}
              </button>
            </>
          )}
          {type === "account" && (
            <>
              <Link
                href="/sign-in"
                className="rounded-xl border border-white/12 bg-black/45 px-4 py-3 text-center text-sm font-black uppercase tracking-wide text-white transition hover:border-orange-500"
              >
                {t("tournaments.actions.signIn")}
              </Link>
              <Link
                href="/sign-up"
                className="rounded-xl bg-orange-500 px-4 py-3 text-center text-sm font-black uppercase tracking-wide text-white transition hover:bg-orange-400"
              >
                {t("tournaments.actions.createAccount")}
              </Link>
            </>
          )}

          {(type === "profile" || type === "error") && (
            <Link
              href="/profile"
              className="rounded-xl bg-orange-500 px-4 py-3 text-center text-sm font-black uppercase tracking-wide text-white transition hover:bg-orange-400 sm:col-span-2"
            >
              {type === "profile"
                ? t("tournaments.actions.completeProfile")
                : t("tournaments.actions.openProfile")}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

type TournamentViewer = {
  isAdmin: boolean;
  relicVerifiedDivision: RelicVerifiedDivision | null;
  relicVerifiedElo?: number | null;
  syntheticEligibility?: boolean;
  registrationIds: string[];
  registrations: TournamentViewerRegistration[];
};

export type TournamentViewerRegistration = {
  id: string;
  tournamentId: string;
  tournamentBracketId: string;
  bracketName: string;
  status:
    | "pending"
    | "manual_review"
    | "approved"
    | "rejected"
    | "waitlisted"
    | "withdrawn";
  createdAt: string | null;
  waitlistPosition: number | null;
  waitlistOfferStatus:
    | "offered"
    | "accepted"
    | "declined"
    | "expired"
    | "cancelled"
    | null;
};

export default function TournamentsExperience({
  tournaments,
  tournamentPollsByTournament,
  pollSnapshotsByTournament,
  pollLoadError = null,
  viewer,
  matchResultSubmissions,
  matchResultReportGroups,
  registrationDocuments = null,
}: {
  tournaments: TournamentCard[];
  tournamentPollsByTournament?: Record<string, PollViewerProjection[]>;
  pollSnapshotsByTournament?: Record<string, PollListSnapshot>;
  pollLoadError?: string | null;
  viewer: TournamentViewer;
  matchResultSubmissions: MatchResultSubmission[];
  matchResultReportGroups: MatchResultReportGroup[];
  registrationDocuments?: RegistrationDocumentSet | null;
  eloVerificationEnabled: boolean;
}) {
  const t = useOptionalTranslations("competition", competitionEnglish);
  const locale = useOptionalLocale();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchParamString = searchParams.toString();
  const rawTournamentParam = searchParams.get("tournament");
  const rawTabParam = searchParams.get("tab");
  const rawPanelParam = searchParams.get("panel");
  const rawMatchParam = searchParams.get("match");
  const rawPollParam = searchParams.get("poll");
  const rawRegisterParam = searchParams.get("register");
  const activeTab = getValidTab(rawTabParam);
  const publicTournaments = useMemo(
    () => getPublicTournamentNavigation(tournaments),
    [tournaments]
  );
  const urlTournament = findTournamentFromUrl(tournaments, rawTournamentParam);
  const selectedTournament = urlTournament ?? publicTournaments[0];
  const selectedVerifiedDivision = viewer.relicVerifiedElo == null ? viewer.relicVerifiedDivision : getDivisionForElo(viewer.relicVerifiedElo, requireDivisionModelVersion(selectedTournament.divisionModelVersion));
  const focusedMatchId = selectedTournament.generatedBrackets
    .flatMap((bracket) => bracket.matches)
    .some((match) => match.id === rawMatchParam)
    ? rawMatchParam
    : null;
  const focusedPollId =
    activeTab === "decisions" &&
    (tournamentPollsByTournament?.[selectedTournament.id] ?? []).some(
      (poll) => poll.id === rawPollParam
    )
      ? rawPollParam
      : null;
  const requestedOverviewPanel = getValidOverviewPanel(rawPanelParam);
  const activeOverviewPanel =
    activeTab === "overview" &&
    requestedOverviewPanel === "prizes" &&
    !hasPrize(selectedTournament)
      ? "details"
      : requestedOverviewPanel;
  const selectedViewerRegistration =
    viewer.registrations.find(
      (registration) => registration.tournamentId === selectedTournament.id
    ) ?? null;
  const [showMobilePanel, setShowMobilePanel] = useState(false);
  const mobileHeroStartRef = useRef<HTMLDivElement | null>(null);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const automaticRegistrationRef = useRef(false);
  const [registrationPresentation, setRegistrationPresentation] =
    useState<RegistrationPresentation>("desktop");
  const [registrationProfile, setRegistrationProfile] =
    useState<RegistrationPlayerProfile | null>(null);
  const [registrationGate, setRegistrationGate] =
    useState<RegistrationGate | null>(null);
  const [isCheckingProfile, setIsCheckingProfile] = useState(false);
  const [isContinuingEnglish, setIsContinuingEnglish] = useState(false);
  const { getToken, isLoaded, isSignedIn, userId } = useAuth();
  const unreadCandidates = activeTab === "brackets" && isSignedIn &&
    !isTournamentTerminalStatus(selectedTournament.statusValue) && selectedTournament.statusValue !== "completed"
    ? selectedTournament.generatedBrackets.flatMap((bracket) => bracket.matches.filter((match) =>
      match.status !== "completed" &&
      (bracket.format === "round_robin" || match.activationVersion > 0) &&
      !!match.playerOneRegistrationId && !!match.playerTwoRegistrationId &&
      viewer.registrationIds.some((id) => id === match.playerOneRegistrationId || id === match.playerTwoRegistrationId)
    )) : [];
  const unreadByMatchId = useMatchRoomUnread({
    userId: isSignedIn ? userId : null,
    matchIds: unreadCandidates.map((match) => match.id),
    scopeKey: JSON.stringify(unreadCandidates.map((match) => [
      match.id, match.activationVersion, match.playerOneRegistrationId, match.playerTwoRegistrationId, match.status,
    ])),
  });
  const authenticatedSupabase = useMemo(() => {
    if (typeof window === "undefined") {
      return null;
    }

    return createAuthenticatedBrowserSupabaseClient(getToken);
  }, [getToken]);

  useEffect(() => {
    const refreshAfterHistoryNavigation = () => {
      if (window.location.pathname === pathname) {
        startTransition(() => router.refresh());
      }
    };
    window.addEventListener("popstate", refreshAfterHistoryNavigation);
    return () => window.removeEventListener("popstate", refreshAfterHistoryNavigation);
  }, [pathname, router]);

  const updateTournamentUrl = useCallback(
    ({
      tournament,
      tab,
      panel,
    }: {
      tournament: TournamentCard;
      tab: TabKey;
      panel: OverviewPanelKey;
    },
    mode: "push" | "replace" = "push") => {
      const params = new URLSearchParams(searchParamString);
      params.set("tournament", getTournamentUrlValue(tournament));
      params.set("tab", tab);

      if (tab === "overview") {
        params.set("panel", panel);
      } else {
        params.delete("panel");
      }
      params.delete("match");
      params.delete("room");
      params.delete("register");
      if (
        tab !== "decisions" ||
        (rawPollParam !== null && focusedPollId === null)
      ) {
        params.delete("poll");
      }

      const nextQuery = params.toString();
      const nextPath = nextQuery ? `${pathname}?${nextQuery}` : pathname;
      const currentPath = searchParamString
        ? `${pathname}?${searchParamString}`
        : pathname;

      if (nextPath !== currentPath) {
        navigateTournamentPresentation({
          href: nextPath,
          mode,
          sameTournament: tournament.id === selectedTournament.id,
          router: { ...router, refresh: () => startTransition(() => router.refresh()) },
          history: window.history,
        });
      }
    },
    [focusedPollId, pathname, rawPollParam, router, searchParamString, selectedTournament.id]
  );

  const scrollMobileHeroIntoView = useCallback(() => {
    if (typeof window === "undefined") return;

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        mobileHeroStartRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    });
  }, []);

  useEffect(() => {
    const hasTournamentStateParam =
      rawTournamentParam !== null ||
      rawTabParam !== null ||
      rawPanelParam !== null ||
      rawMatchParam !== null ||
      rawPollParam !== null;

    if (!hasTournamentStateParam) {
      return;
    }

    const missingTournamentParam = rawTournamentParam === null;
    const invalidTournamentParam =
      rawTournamentParam !== null && urlTournament === null;
    const invalidTabParam = rawTabParam !== null && rawTabParam !== activeTab;
    const invalidPanelParam =
      rawPanelParam !== null &&
      (activeTab !== "overview" || rawPanelParam !== activeOverviewPanel);
    const invalidMatchParam =
      rawMatchParam !== null &&
      (activeTab !== "brackets" || focusedMatchId === null);
    const invalidPollParam =
      rawPollParam !== null &&
      (activeTab !== "decisions" || focusedPollId === null);

    if (
      !missingTournamentParam &&
      !invalidTournamentParam &&
      !invalidTabParam &&
      !invalidPanelParam &&
      !invalidMatchParam &&
      !invalidPollParam
    ) {
      return;
    }

    updateTournamentUrl(
      {
        tournament: selectedTournament,
        tab: activeTab,
        panel: activeOverviewPanel,
      },
      "replace"
    );
  }, [
    activeOverviewPanel,
    activeTab,
    rawPanelParam,
    rawMatchParam,
    rawPollParam,
    rawTabParam,
    rawTournamentParam,
    selectedTournament,
    focusedMatchId,
    focusedPollId,
    updateTournamentUrl,
    urlTournament,
  ]);

  const handleSelectTournament = (tournament: TournamentCard) => {
    updateTournamentUrl({
      tournament,
      tab: "overview",
      panel: "details",
    });
  };

  const handleMobileSelectTournament = (tournament: TournamentCard) => {
    handleSelectTournament(tournament);
    scrollMobileHeroIntoView();
  };

  const handleSetActiveTab = (tab: TabKey) => {
    updateTournamentUrl({
      tournament: selectedTournament,
      tab,
      panel: activeOverviewPanel,
    });
  };

  const handleSetActiveOverviewPanel = (panel: OverviewPanelKey) => {
    updateTournamentUrl({
      tournament: selectedTournament,
      tab: "overview",
      panel,
    });
  };

  const beginRegistration = useCallback(async () => {
    setRegistrationPresentation(
      typeof window !== "undefined" &&
        (typeof window.matchMedia === "function"
          ? window.matchMedia("(max-width: 767px)").matches
          : window.innerWidth < 768)
        ? "phone"
        : "desktop"
    );
    const registrationAvailability = getRegistrationDivisionAvailability(
      selectedTournament,
      selectedVerifiedDivision
    );

    if (
      registrationAvailability === "closed" ||
      registrationAvailability === "launched" ||
      registrationAvailability === "not_held"
    ) {
      setRegistrationGate("closed");
      return;
    }

    if (!registrationDocuments) {
      setRegistrationGate("documents");
      return;
    }

    if (!isSignedIn || !userId) {
      setRegistrationGate("account");
      return;
    }

    setIsCheckingProfile(true);

    if (!authenticatedSupabase) {
      setIsCheckingProfile(false);
      setRegistrationGate("error");
      return;
    }

    try {
      const { data, error } = await authenticatedSupabase
        .from("players")
        .select(
          "display_name, in_game_name, discord_username, steam_username, country, region, timezone, profile_completed"
        )
        .eq("clerk_user_id", userId)
        .maybeSingle();

      setIsCheckingProfile(false);

      if (error) {
        console.error("Tournament profile eligibility check failed.");
        setRegistrationGate("error");
        return;
      }

      const profile = (data ?? null) as RegistrationPlayerProfile | null;

      if (!profile || profile.profile_completed !== true) {
        setRegistrationGate("profile");
        return;
      }

      setRegistrationProfile(profile);
      setShowRegisterModal(true);
    } catch {
      setIsCheckingProfile(false);
      console.error("Tournament profile eligibility check failed unexpectedly.");
      setRegistrationGate("error");
    }
  }, [
    authenticatedSupabase,
    isSignedIn,
    registrationDocuments,
    selectedTournament,
    userId,
    selectedVerifiedDivision,
  ]);

  const handleRegisterClick = useCallback(async () => {
    if (selectedViewerRegistration) return;

    if (locale !== "en") {
      setRegistrationGate("locale");
      return;
    }

    await beginRegistration();
  }, [beginRegistration, locale, selectedViewerRegistration]);

  useEffect(() => {
    if (rawRegisterParam !== "1") {
      automaticRegistrationRef.current = false;
      return;
    }
    if (!isLoaded || automaticRegistrationRef.current) return;

    automaticRegistrationRef.current = true;
    const params = new URLSearchParams(searchParamString);
    params.delete("register");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
    void handleRegisterClick();
  }, [
    handleRegisterClick,
    isLoaded,
    pathname,
    rawRegisterParam,
    router,
    searchParamString,
  ]);

  const continueRegistrationInEnglish = async () => {
    if (isContinuingEnglish) return;

    setIsContinuingEnglish(true);
    const result = await setLocalePreference("en");

    if (!result.ok) {
      setIsContinuingEnglish(false);
      return;
    }

    setRegistrationGate(null);
    setShowRegisterModal(false);
    await beginRegistration();
    router.refresh();
    setIsContinuingEnglish(false);
  };

  return (
    <>
      <div className="min-h-screen bg-black pt-24 text-zinc-100 sm:pt-28">
        <div ref={mobileHeroStartRef} className="mx-auto w-full max-w-[1360px] scroll-mt-24 px-4 sm:px-6 lg:px-8">
          <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-sm font-bold text-white">{t("tournaments.tournaments")}</p><p className="mt-1 text-xs text-zinc-500">{t("tournaments.organizerName")}</p></div>
            <button type="button" aria-haspopup="dialog" onClick={() => setShowMobilePanel(true)} className="inline-flex min-h-11 items-center gap-2 border border-white/15 px-3 text-sm font-semibold text-zinc-200 hover:border-orange-400/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300">{t("tournaments.redesign.chooseEvent")}<ChevronDown size={16} aria-hidden="true" /></button>
          </header>
          <TopTabs activeTab={activeTab} setActiveTab={handleSetActiveTab} />
          {activeTab === "overview" ? (
            <main className="py-6">
              <Overview tournament={selectedTournament} tournaments={publicTournaments} activePanel={activeOverviewPanel} setActivePanel={handleSetActiveOverviewPanel}
                onSelectTournament={handleMobileSelectTournament}
                selectedContext={<Hero tournament={selectedTournament} viewerRegistration={selectedViewerRegistration} verifiedDivision={selectedVerifiedDivision} onRegisterClick={handleRegisterClick} />}
              />
            </main>
          ) : (
            <>
              <div className="border-b border-white/10 py-5"><Hero tournament={selectedTournament} viewerRegistration={selectedViewerRegistration} verifiedDivision={selectedVerifiedDivision} onRegisterClick={handleRegisterClick} /></div>
              {activeTab === "decisions" ? <main className="py-6"><PollsAndDecisions key={selectedTournament.id} surface="tournament" tournamentId={selectedTournament.id} initialPolls={tournamentPollsByTournament?.[selectedTournament.id] ?? []} initialSnapshot={pollSnapshotsByTournament?.[selectedTournament.id]} initialError={pollLoadError} highlightedPollId={focusedPollId} /></main> : <>
                <div className="hidden lg:block"><MainContent activeTab={activeTab} activeOverviewPanel={activeOverviewPanel} setActiveOverviewPanel={handleSetActiveOverviewPanel}
                  tournament={selectedTournament} tournaments={publicTournaments} viewer={viewer}
                  matchResultSubmissions={matchResultSubmissions} matchResultReportGroups={matchResultReportGroups}
                  focusedMatchId={focusedMatchId} unreadByMatchId={unreadByMatchId} tournamentPollsByTournament={tournamentPollsByTournament ?? {}}
                  pollLoadError={pollLoadError} highlightedPollId={focusedPollId} /></div>
                <div className="lg:hidden"><MobileMainContent activeTab={activeTab} activeOverviewPanel={activeOverviewPanel} setActiveOverviewPanel={handleSetActiveOverviewPanel}
                  tournament={selectedTournament} tournaments={publicTournaments} viewer={viewer}
                  matchResultSubmissions={matchResultSubmissions} matchResultReportGroups={matchResultReportGroups}
                  focusedMatchId={focusedMatchId} unreadByMatchId={unreadByMatchId} tournamentPollsByTournament={tournamentPollsByTournament ?? {}}
                  pollLoadError={pollLoadError} highlightedPollId={focusedPollId} /></div>
              </>}
            </>
          )}
        </div>
      </div>

      {showRegisterModal && registrationProfile && registrationDocuments && (
        <RegisterModal
          profile={registrationProfile}
          tournaments={publicTournaments}
          initialTournamentId={selectedTournament.id}
          verifiedDivision={viewer.relicVerifiedDivision}
          verifiedElo={viewer.relicVerifiedElo}
          syntheticEligibility={viewer.syntheticEligibility}
          registrationDocuments={registrationDocuments}
          viewerRegistrations={viewer.registrations}
          presentation={registrationPresentation}
          onClose={() => setShowRegisterModal(false)}
          onLocaleGate={() => setRegistrationGate("locale")}
        />
      )}
      {registrationGate && (
        <RegistrationGatePrompt
          type={registrationGate}
          onClose={() => setRegistrationGate(null)}
          onContinueEnglish={() => void continueRegistrationInEnglish()}
          continueEnglishPending={isContinuingEnglish}
        />
      )}

      {isCheckingProfile && (
        <div className="fixed inset-x-0 bottom-5 z-[65] mx-auto w-fit rounded-full border border-orange-500/30 bg-black/90 px-5 py-3 text-xs font-black uppercase tracking-wider text-orange-300 shadow-2xl">
          {t("tournaments.gatePrompt.checkingProfile")}
        </div>
      )}

      <MobileTournamentDrawer
        open={showMobilePanel}
        selectedTournament={selectedTournament}
        tournaments={publicTournaments}
        onClose={() => setShowMobilePanel(false)}
        onSelectTournament={handleMobileSelectTournament}
      />
    </>
  );
}

function getPublicTournamentStatus(tournament: TournamentCard) {
  const enabledDivisionStates = tournament.divisionStates.filter(
    (resolution) => resolution.bracketId !== null
  );

  if (
    enabledDivisionStates.length > 0 &&
    enabledDivisionStates.every(
      (resolution) => resolution.state === "not_held"
    )
  ) {
    return "Not Held";
  }

  if (
    tournament.statusValue === "registration_open" &&
    !isTournamentRegistrationOpen(tournament)
  ) {
    return "Closed";
  }

  return tournament.status;
}
