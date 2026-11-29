import legalDeliveryManifest from "@/content/legal-document-delivery.json";
import { isValidElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  adminIdentity,
  playerIdentity,
} from "@/tests/fixtures/auth";
import {
  expectExactShape,
  expectNoSensitiveBrowserData,
  serializePrivacyValue,
  type ExactShape,
} from "@/tests/helpers/privacy-assertions";

const authMock = vi.hoisted(() => vi.fn());
const createSupabaseAdminClientMock = vi.hoisted(() => vi.fn());
const getEloVerificationSettingMock = vi.hoisted(() => vi.fn());
const getGeneratedBracketRegistrationIdsMock = vi.hoisted(() => vi.fn());
const loadGeneratedBracketPageRowsMock = vi.hoisted(() => vi.fn());
const loadMatchResultDataMock = vi.hoisted(() => vi.fn());
const mapGeneratedBracketsMock = vi.hoisted(() => vi.fn());
const mapTournamentRowMock = vi.hoisted(() => vi.fn());
const loadTournamentPollsForRequestMock = vi.hoisted(() => vi.fn());
const getRequestLocaleMock = vi.hoisted(() => vi.fn());
const getEffectiveRegistrationViewerRelicMock = vi.hoisted(() => vi.fn());

vi.mock("@clerk/nextjs/server", () => ({
  auth: authMock,
}));

vi.mock("@/components/TournamentsExperience", () => ({
  default: vi.fn(() => null),
}));

vi.mock("@/lib/match-result-data", () => ({
  loadMatchResultData: loadMatchResultDataMock,
}));

vi.mock("@/lib/player-polls", () => ({
  loadTournamentPollsForRequest: loadTournamentPollsForRequestMock,
}));

vi.mock("@/lib/i18n/request", () => ({
  getRequestLocale: getRequestLocaleMock,
}));

vi.mock("@/lib/elo-verification/staging-synthetic-academy", () => ({
  getEffectiveRegistrationViewerRelic:
    getEffectiveRegistrationViewerRelicMock,
}));

vi.mock("@/lib/platform-settings", () => ({
  getEloVerificationSetting: getEloVerificationSettingMock,
}));

vi.mock("@/lib/supabase-admin", () => ({
  createSupabaseAdminClient: createSupabaseAdminClientMock,
}));

vi.mock("@/lib/tournament-bracket-data", () => ({
  getGeneratedBracketRegistrationIds:
    getGeneratedBracketRegistrationIdsMock,
  loadGeneratedBracketPageRows: loadGeneratedBracketPageRowsMock,
  mapGeneratedBrackets: mapGeneratedBracketsMock,
}));

vi.mock("@/lib/tournaments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/tournaments")>();

  return {
    ...actual,
    getPublicTournamentRowsForRequest: <
      Tournament extends {
        id: string;
        slug: string;
        status: string;
      },
    >(
      tournaments: Tournament[],
      requestedReference: string | null
    ) => {
      const requested = requestedReference
        ? tournaments.find(
            (tournament) =>
              tournament.id === requestedReference ||
              tournament.slug === requestedReference
          )
        : null;

      return tournaments.filter(
        (tournament) =>
          !["cancelled", "voided"].includes(tournament.status) ||
          tournament.id === requested?.id
      );
    },
    getTournamentBracketDisplayName: (name: string) => name,
    isTournamentBracketPublic: (launchedAt: string | null) =>
      launchedAt !== null,
    mapTournamentRow: mapTournamentRowMock,
  };
});

import TournamentsPage from "@/app/tournaments/page";

const TOURNAMENT_ID = "11111111-1111-4111-8111-111111111111";
const BRACKET_ID = "22222222-2222-4222-8222-222222222222";
const GENERATED_BRACKET_ID = "99999999-9999-4999-8999-999999999999";
const MATCH_ID = "33333333-3333-4333-8333-333333333333";
const SUBMISSION_ID = "44444444-4444-4444-8444-444444444444";
const REPORT_GROUP_ID = "55555555-5555-4555-8555-555555555555";
const PROOF_ID = "66666666-6666-4666-8666-666666666666";
const VIEWER_REGISTRATION_ID =
  "77777777-7777-4777-8777-777777777777";
const VIEWER_PROFILE_ID = "12121212-1212-4212-8212-121212121212";
const OPPONENT_REGISTRATION_ID =
  "88888888-8888-4888-8888-888888888888";
const SECRET_PLAYER_ID = "user_synthetic_browser_player";
const SECRET_ADMIN_ID = "user_synthetic_browser_admin";
const SECRET_OPPONENT_ID = "user_synthetic_browser_opponent";
const SECRET_RESULT_PATH =
  `${MATCH_ID}/${SECRET_PLAYER_ID}/legacy/private-game.rec`;
const SECRET_SUPABASE_URL =
  `https://synthetic.supabase.co/storage/v1/object/sign/match-proofs/${SECRET_RESULT_PATH}`;

const safeSubmission = {
  id: SUBMISSION_ID,
  submissionNumber: 2,
  gameNumber: 1,
  matchId: MATCH_ID,
  submittedByRegistrationId: VIEWER_REGISTRATION_ID,
  submittedByViewer: true,
  claimedWinnerRegistrationId: VIEWER_REGISTRATION_ID,
  playerOneScore: 2,
  playerTwoScore: 1,
  hasReplay: true,
  hasScreenshot: false,
  replayAccessHref:
    `/api/match-proofs/${MATCH_ID}/submission/${SUBMISSION_ID}/replay`,
  screenshotAccessHref: null,
  notes: "Synthetic safe note",
  status: "approved" as const,
  reviewNotes: "Synthetic safe review",
  reviewerLabel: "Administrator" as const,
  reviewedAt: "2026-07-25T02:00:00.000Z",
  createdAt: "2026-07-25T00:00:00.000Z",
};

const safeReportGroup = {
  id: REPORT_GROUP_ID,
  matchId: MATCH_ID,
  tournamentId: TOURNAMENT_ID,
  resultType: "normal" as const,
  submittedByRegistrationId: VIEWER_REGISTRATION_ID,
  submittedByViewer: true,
  opponentRegistrationId: OPPONENT_REGISTRATION_ID,
  winnerRegistrationId: VIEWER_REGISTRATION_ID,
  playerOneScore: 2,
  playerTwoScore: 1,
  hasReplay: true,
  replayAccessHref:
    `/api/match-proofs/${MATCH_ID}/report-group/${REPORT_GROUP_ID}/replay`,
  replayProofs: [
    {
      id: PROOF_ID,
      gameNumber: 1,
      proofAvailable: true,
      replayAccessHref:
        `/api/match-proofs/${MATCH_ID}/submission/${PROOF_ID}/replay`,
    },
  ],
  status: "approved" as const,
  confirmationDeadlineAt: "2026-07-25T01:00:00.000Z",
  confirmedAt: null,
  disputedAt: null,
  disputeNotes: null,
  reviewerLabel: "Administrator" as const,
  reviewedAt: "2026-07-25T02:00:00.000Z",
  reviewNotes: "Synthetic safe group review",
  noShowReportedByRegistrationId: null,
  noShowRegistrationId: null,
  noShowStatus: null,
  noShowNote: null,
  noShowResolvedAt: null,
  noShowResolverLabel: null,
  finalizedAt: "2026-07-25T02:00:00.000Z",
  finalizedSource: "admin_review",
  createdAt: "2026-07-25T00:00:00.000Z",
};

const safeGeneratedBracket = {
  id: GENERATED_BRACKET_ID,
  tournamentBracketId: BRACKET_ID,
  format: "single_elimination" as const,
  slotCount: 2,
  generatedAt: "2026-07-25T00:00:00.000Z",
  matches: [
    {
      id: MATCH_ID,
      seriesBestOf: 3,
      roundName: "Final",
      roundNumber: 1,
      matchNumber: 1,
      status: "completed" as const,
      playerOneRegistrationId: VIEWER_REGISTRATION_ID,
      playerTwoRegistrationId: OPPONENT_REGISTRATION_ID,
      playerOneSlot: 1,
      playerTwoSlot: 2,
      playerOneScore: 2,
      playerTwoScore: 1,
      winnerRegistrationId: VIEWER_REGISTRATION_ID,
      officialResultReference: SUBMISSION_ID,
      officialResultDecisionLabel: "Administrator" as const,
      officialResultDecidedAt: "2026-07-25T02:00:00.000Z",
    },
  ],
  standings: [
    {
      registrationId: VIEWER_REGISTRATION_ID,
      wins: 1,
      losses: 0,
      points: 3,
      rank: 1,
    },
  ],
};

const submissionShape = {
  object: Object.fromEntries(
    Object.keys(safeSubmission).map((key) => [key, "value"])
  ),
} as ExactShape;

const proofShape = {
  object: {
    id: "value",
    gameNumber: "value",
    proofAvailable: "value",
    replayAccessHref: "value",
  },
} satisfies ExactShape;

const reportGroupShape = {
  object: {
    ...Object.fromEntries(
      Object.keys(safeReportGroup)
        .filter((key) => key !== "replayProofs")
        .map((key) => [key, "value"])
    ),
    replayProofs: { array: proofShape },
  },
} as ExactShape;

const viewerRegistrationShape = {
  object: {
    id: "value",
    tournamentId: "value",
    tournamentBracketId: "value",
    bracketName: "value",
    status: "value",
    createdAt: "value",
    waitlistPosition: "value",
    waitlistOfferStatus: "value",
  },
} satisfies ExactShape;

const clientPropsShape = {
  object: {
    tournaments: { array: "value" },
    viewer: {
      object: {
        isAdmin: "value",
        relicVerifiedDivision: "value",
        relicVerifiedElo: "value",
        syntheticEligibility: "value",
        registrationIds: { array: "value" },
        registrations: { array: viewerRegistrationShape },
      },
    },
    matchResultSubmissions: { array: submissionShape },
    matchResultReportGroups: { array: reportGroupShape },
    tournamentPollsByTournament: "value",
    pollSnapshotsByTournament: "value",
    pollLoadError: "value",
    registrationDocuments: {
      object: {
        rulebook: {
          object: {
            id: "value",
            kind: "value",
            version: "value",
            url: "value",
            downloadUrl: "value",
            effectiveDate: "value",
            sha256: "value",
          },
        },
        ppa: {
          object: {
            id: "value",
            kind: "value",
            version: "value",
            url: "value",
            downloadUrl: "value",
            effectiveDate: "value",
            sha256: "value",
          },
        },
        terms: {
          object: {
            id: "value",
            kind: "value",
            version: "value",
            url: "value",
            downloadUrl: "value",
            effectiveDate: "value",
            sha256: "value",
          },
        },
        privacy: {
          object: {
            id: "value",
            kind: "value",
            version: "value",
            url: "value",
            downloadUrl: "value",
            effectiveDate: "value",
            sha256: "value",
          },
        },
      },
    },
    eloVerificationEnabled: "value",
  },
} satisfies ExactShape;

type QueryResult = {
  data: unknown;
  error: { message: string } | null;
};
type Query = PromiseLike<QueryResult> & {
  eq: (...args: unknown[]) => Query;
  in: (...args: unknown[]) => Query;
  is: (...args: unknown[]) => Query;
  maybeSingle: () => Promise<QueryResult>;
  not: (...args: unknown[]) => Query;
  order: (...args: unknown[]) => Query;
  select: (...args: unknown[]) => Query;
};

function createQuery(result: QueryResult) {
  const query = {} as Query;
  for (const method of ["eq", "in", "is", "not", "order", "select"] as const) {
    query[method] = vi.fn(() => query);
  }
  query.maybeSingle = vi.fn(async () => result);
  query.then = (resolve, reject) =>
    Promise.resolve(result).then(resolve, reject);
  return query;
}

function createPageClient(
  viewerClerkUserId: string,
  verifiedDivision: unknown = "Challenge",
  verifiedDivisionError: QueryResult["error"] = null,
  participantCurrentElo = 1500,
  tournamentStatus = "in_progress",
  activeRegistrationCount = 2,
  includeWaitlistedRegistration = false,
  viewerRegistrationStatus:
    | "pending"
    | "manual_review"
    | "approved"
    | "rejected"
    | "waitlisted" = "approved",
  waitlistOfferStatus: "offered" | null = null,
  participantProfiles: Record<
    string,
    {
      accountClosedAt?: string | null;
      country?: string | null;
      currentElo?: number | null;
      inGameName?: string;
      playerId?: string;
      publicProfileEnabled?: boolean;
    }
  > = {},
  viewerEloVerificationSource: string | null = "relic",
  viewerVerifiedElo: number | null = 1500,
  tournamentError: QueryResult["error"] = null,
  emptyTournaments = false
) {
  const rawTournament = {
    id: TOURNAMENT_ID,
    slug: "synthetic-tournament",
    title: "Synthetic Tournament",
    created_at: "2026-07-25T00:00:00.000Z",
    status: tournamentStatus,
    tournament_brackets: [
      {
        id: BRACKET_ID,
        tournament_id: TOURNAMENT_ID,
        name: "Main",
        launched_at:
          tournamentStatus === "registration_open"
            ? null
            : "2026-07-25T00:00:00.000Z",
        registered_players: 0,
        waitlisted_players: 0,
      },
    ],
  };
  const registrations: Array<{
    id: string;
    clerk_user_id: string;
    tournament_id: string;
    tournament_bracket_id: string;
    player_name: string;
    country: string | null;
    submitted_elo: number;
    elo_verified_elo: number | null;
    elo_verification_source: string | null;
    registration_status:
      | "pending"
      | "manual_review"
      | "approved"
      | "rejected"
      | "waitlisted";
    waitlist_offer_status: "offered" | null;
    admin_notes: string | null;
    created_at: string;
  }> = [
    {
      id: VIEWER_REGISTRATION_ID,
      clerk_user_id: viewerClerkUserId,
      tournament_id: TOURNAMENT_ID,
      tournament_bracket_id: BRACKET_ID,
      player_name: "Safe Viewer",
      country: "Australia",
      submitted_elo: 1500,
      elo_verified_elo: viewerVerifiedElo,
      elo_verification_source: viewerEloVerificationSource,
      registration_status: viewerRegistrationStatus,
      waitlist_offer_status: null,
      admin_notes: `${SECRET_RESULT_PATH} ${SECRET_SUPABASE_URL}`,
      created_at: "2026-07-25T00:00:00.000Z",
    },
    {
      id: OPPONENT_REGISTRATION_ID,
      clerk_user_id: SECRET_OPPONENT_ID,
      tournament_id: TOURNAMENT_ID,
      tournament_bracket_id: BRACKET_ID,
      player_name: "Safe Opponent",
      country: "New Zealand",
      submitted_elo: 1450,
      elo_verified_elo: 1450,
      elo_verification_source: "relic",
      registration_status: "approved",
      waitlist_offer_status: null,
      admin_notes: SECRET_ADMIN_ID,
      created_at: "2026-07-25T00:00:00.000Z",
    },
  ];
  for (let index = registrations.length; index < activeRegistrationCount; index += 1) {
    registrations.push({
      id: `99999999-9999-4999-8999-${String(index).padStart(12, "0")}`,
      clerk_user_id: `user_synthetic_pending_${index}`,
      tournament_id: TOURNAMENT_ID,
      tournament_bracket_id: BRACKET_ID,
      player_name: `Pending Player ${index}`,
      country: null,
      submitted_elo: 1400 - index,
      elo_verified_elo: 1400 - index,
      elo_verification_source: "relic",
      registration_status: "pending",
      waitlist_offer_status: null,
      admin_notes: null,
      created_at: `2026-07-25T00:00:0${index}.000Z`,
    });
  }
  if (includeWaitlistedRegistration) {
    registrations.push({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      clerk_user_id: "user_synthetic_waitlisted",
      tournament_id: TOURNAMENT_ID,
      tournament_bracket_id: BRACKET_ID,
      player_name: "Waitlisted Player",
      country: null,
      submitted_elo: 1300,
      elo_verified_elo: 1300,
      elo_verification_source: "relic",
      registration_status: "waitlisted",
      waitlist_offer_status: waitlistOfferStatus,
      admin_notes: null,
      created_at: "2026-07-25T00:00:08.000Z",
    });
  }
  const players = registrations.map((registration) => {
    const profile = participantProfiles[registration.clerk_user_id];

    return {
      account_closed_at: profile?.accountClosedAt ?? null,
      clerk_user_id: registration.clerk_user_id,
      country: profile?.country ?? registration.country,
      current_elo: profile?.currentElo ?? participantCurrentElo,
      id: profile?.playerId ?? registration.id,
      in_game_name: profile?.inGameName ?? registration.player_name,
      public_profile_enabled: profile?.publicProfileEnabled ?? true,
    };
  });
  const results: Record<string, QueryResult> = {
    tournaments: {
      data: tournamentError ? null : emptyTournaments ? [] : [rawTournament],
      error: tournamentError,
    },
    registrations: { data: registrations, error: null },
    players: { data: players, error: null },
    tournament_bracket_map_pool_entries: { data: [], error: null },
    tournament_media: { data: [], error: null },
    generated_brackets: {
      data: [
        {
          id: GENERATED_BRACKET_ID,
          tournament_bracket_id: BRACKET_ID,
        },
      ],
      error: null,
    },
    legal_documents: {
      data: [
        ["rulebook", "11111111-1111-4111-8111-111111111111"],
        ["ppa", "22222222-2222-4222-8222-222222222222"],
        ["terms", "33333333-3333-4333-8333-333333333333"],
        ["privacy", "44444444-4444-4444-8444-444444444444"],
      ].map(([document_kind, id]) => ({
        id,
        document_kind,
        version: legalDeliveryManifest.documents.find((document) => document.kind === document_kind)!.version,
        immutable_url: `https://ironclad.test/legal/${document_kind}/fixture-v1`,
        status: "effective",
        effective_at: "2026-08-01T00:00:00.000Z",
        sha256: legalDeliveryManifest.documents.find((document) => document.kind === document_kind)!.sha256,
      })),
      error: null,
    },
  };
  const viewerDivisionQuery = createQuery({
    data: {
      id: VIEWER_PROFILE_ID,
      clerk_user_id: viewerClerkUserId,
      steam_id64: "76561198000000000",
      relic_verified_elo:
        verifiedDivision === null || verifiedDivision === undefined
          ? null
          : 1_500,
      relic_verified_faction:
        verifiedDivision === null || verifiedDivision === undefined
          ? null
          : "Wehrmacht",
      relic_verified_division: verifiedDivision,
      relic_elo_calculation_version:
        verifiedDivision === null || verifiedDivision === undefined
          ? null
          : "relic-highest-1v1-v1",
    },
    error: verifiedDivisionError,
  });
  const registrationQuery = createQuery(results.registrations);
  const participantPlayersQuery = createQuery(results.players);
  let playerQueryCount = 0;
  const from = vi.fn((table: string) => {
    if (table === "players") {
      playerQueryCount += 1;
      return playerQueryCount === 1
        ? viewerDivisionQuery
        : participantPlayersQuery;
    }

    if (table === "registrations") {
      return registrationQuery;
    }

    const result = results[table];

    if (!result) {
      throw new Error(`Unexpected mocked page table: ${table}`);
    }

    return createQuery(result);
  });

  const rpc = vi.fn(
    async (name: string) => {
      if (name === "get_tournament_bracket_capacity") {
        const approvedCount = registrations.filter(
          (registration) => registration.registration_status === "approved"
        ).length;
        const activeCohortCount = registrations.filter(
          (registration) =>
            registration.registration_status === "pending" ||
            registration.registration_status === "manual_review" ||
            registration.registration_status === "approved" ||
            (registration.registration_status === "waitlisted" &&
              registration.waitlist_offer_status === "offered")
        ).length;

        return {
          data: [
            {
              bracket_id: BRACKET_ID,
              tournament_id: TOURNAMENT_ID,
              registered_players: approvedCount,
              active_cohort_players: activeCohortCount,
              max_players: 8,
              launched_at: rawTournament.tournament_brackets[0].launched_at,
            },
          ],
          error: null,
        };
      }

      if (name === "get_tournament_division_not_held_states") {
        return { data: [], error: null };
      }

      return {
        data: null,
        error: { message: `Unexpected mocked page RPC: ${name}` },
      };
    }
  );

  return {
    from,
    participantPlayersQuery,
    registrationQuery,
    rpc,
    viewerDivisionQuery,
  };
}

async function loadClientProps({
  admin,
  participantCurrentElo,
  verifiedDivision,
  verifiedDivisionError,
  tournamentStatus,
  activeRegistrationCount,
  includeWaitlistedRegistration,
  viewerRegistrationStatus,
  waitlistOfferStatus,
  requestedTournament,
  participantProfiles,
  viewerEloVerificationSource,
  viewerVerifiedElo,
  tournamentError,
  emptyTournaments,
}: {
  admin: boolean;
  participantCurrentElo?: number;
  verifiedDivision?: unknown;
  verifiedDivisionError?: QueryResult["error"];
  tournamentStatus?: string;
  activeRegistrationCount?: number;
  includeWaitlistedRegistration?: boolean;
  waitlistOfferStatus?: "offered" | null;
  requestedTournament?: string;
  participantProfiles?: Parameters<typeof createPageClient>[9];
  viewerEloVerificationSource?: string | null;
  viewerVerifiedElo?: number | null;
  tournamentError?: QueryResult["error"];
  emptyTournaments?: boolean;
  viewerRegistrationStatus?:
    | "pending"
    | "manual_review"
    | "approved"
    | "rejected"
    | "waitlisted";
}) {
  const viewerClerkUserId = admin ? SECRET_ADMIN_ID : SECRET_PLAYER_ID;
  authMock.mockResolvedValue({
    ...(admin ? adminIdentity : playerIdentity),
    userId: viewerClerkUserId,
  });
  const client = createPageClient(
    viewerClerkUserId,
    verifiedDivision,
    verifiedDivisionError,
    participantCurrentElo,
    tournamentStatus,
    activeRegistrationCount,
    includeWaitlistedRegistration,
    viewerRegistrationStatus,
    waitlistOfferStatus,
    participantProfiles,
    viewerEloVerificationSource,
    viewerVerifiedElo,
    tournamentError,
    emptyTournaments
  );
  createSupabaseAdminClientMock.mockReturnValue(client);

  const element = await TournamentsPage({
    searchParams: Promise.resolve(
      requestedTournament ? { tournament: requestedTournament } : {}
    ),
  });
  expect(isValidElement(element)).toBe(true);

  if (!isValidElement(element)) {
    throw new Error("TournamentsPage did not return a React element.");
  }

  return {
    client,
    props: element.props as Record<string, unknown>,
  };
}

describe("tournament Client Component result payload", () => {
  beforeEach(() => {
    authMock.mockReset();
    createSupabaseAdminClientMock.mockReset();
    getEloVerificationSettingMock.mockReset();
    getGeneratedBracketRegistrationIdsMock.mockReset();
    loadGeneratedBracketPageRowsMock.mockReset();
    loadMatchResultDataMock.mockReset();
    mapGeneratedBracketsMock.mockReset();
    mapTournamentRowMock.mockReset();
    loadTournamentPollsForRequestMock.mockReset();
    getRequestLocaleMock.mockReset();
    getEffectiveRegistrationViewerRelicMock.mockReset();

    getRequestLocaleMock.mockResolvedValue("en");
    getEffectiveRegistrationViewerRelicMock.mockImplementation(async ({ persisted }) =>
      ["Academy", "Challenge", "Main / Pro", "Main", "Pro"].includes(persisted.division)
        ? { ...persisted, status: "rated", source: "persisted" }
        : null
    );
    getEloVerificationSettingMock.mockResolvedValue({
      enabled: true,
      error: null,
    });
    getGeneratedBracketRegistrationIdsMock.mockImplementation(
      (rows: unknown[]) =>
        rows.length > 0
          ? new Set([VIEWER_REGISTRATION_ID, OPPONENT_REGISTRATION_ID])
          : new Set()
    );
    loadGeneratedBracketPageRowsMock.mockResolvedValue({
      data: [
        {
          id: GENERATED_BRACKET_ID,
          tournament_bracket_id: BRACKET_ID,
          format: "single_elimination",
          slot_count: 2,
          generated_at: "2026-07-25T00:00:00.000Z",
          bracket_rounds: [
            {
              round_number: 1,
              name: "Final",
              tournament_matches: [
                {
                  id: MATCH_ID,
                  generated_bracket_id: GENERATED_BRACKET_ID,
                  match_number: 1,
                  status: "completed",
                  outcome_type: null,
                  winner_registration_id: VIEWER_REGISTRATION_ID,
                },
              ],
            },
          ],
          tournament_standings: [],
          synthetic_server_only_audit: SECRET_ADMIN_ID,
        },
      ],
      error: null,
    });
    loadMatchResultDataMock.mockResolvedValue({
      submissions: [safeSubmission],
      reportGroups: [safeReportGroup],
      viewerRole: "participant",
      error: null,
    });
    loadTournamentPollsForRequestMock.mockResolvedValue({
      pollsByTournament: { [TOURNAMENT_ID]: [] },
      snapshotsByTournament: {},
      error: null,
    });
    mapGeneratedBracketsMock.mockImplementation((rows: unknown[]) =>
      rows.length > 0
        ? new Map([[TOURNAMENT_ID, [safeGeneratedBracket]]])
        : new Map()
    );
    mapTournamentRowMock.mockImplementation(
      (
        row: {
          created_at: string;
          id: string;
          status: string;
          title: string;
        },
        _localization: unknown,
        divisionStates: unknown[]
      ) => ({
        id: row.id,
        title: row.title,
        statusValue: row.status,
        grandFinalAt: null,
        createdAt: row.created_at,
        divisionStates,
        participants: [],
        bracketParticipants: [],
        generatedBrackets: [],
        players: 0,
      })
    );
  });

  it.each([
    ["participant", false],
    ["administrator", true],
  ])(
    "serializes only allowlisted same-origin result props for an %s",
    async (_name, admin) => {
      const { client, props } = await loadClientProps({ admin });

      expectExactShape(props, clientPropsShape);
      expect(props.viewer).toMatchObject({ syntheticEligibility: false });
      expectNoSensitiveBrowserData(props, [
        SECRET_PLAYER_ID,
        SECRET_ADMIN_ID,
        SECRET_OPPONENT_ID,
        SECRET_RESULT_PATH,
        SECRET_SUPABASE_URL,
      ]);
      expect(serializePrivacyValue(props)).not.toContain("supabase.co");
      const [tournament] = props.tournaments as Array<{
        divisionStates: Array<Record<string, unknown>>;
      }>;
      expect(tournament.divisionStates).toHaveLength(3);
      expect(serializePrivacyValue(tournament.divisionStates)).not.toContain(
        "generatedBracketId"
      );
      expect(serializePrivacyValue(tournament.divisionStates)).not.toContain(
        GENERATED_BRACKET_ID
      );
      for (const divisionState of tournament.divisionStates) {
        expect(divisionState).not.toHaveProperty("generatedBracketId");
      }
      expect(
        (props.matchResultSubmissions as typeof safeSubmission[])[0]
          .replayAccessHref
      ).toMatch(/^\/api\/match-proofs\//);
      expect(
        (props.matchResultReportGroups as typeof safeReportGroup[])[0]
          .replayProofs[0].replayAccessHref
      ).toMatch(/^\/api\/match-proofs\//);
      expect(loadGeneratedBracketPageRowsMock).toHaveBeenCalledWith({
        includeAdminAudit: admin,
      });
      expect(client.rpc).toHaveBeenNthCalledWith(
        1,
        "get_tournament_bracket_capacity"
      );
      expect(client.rpc).toHaveBeenNthCalledWith(
        2,
        "get_tournament_division_not_held_states"
      );
      expect(client.rpc).toHaveBeenCalledTimes(2);
      expect(loadMatchResultDataMock).toHaveBeenCalledOnce();
    }
  );

  it("keeps private administrator notes out of rejected-player payloads", async () => {
    const { client, props } = await loadClientProps({
      admin: false,
      viewerRegistrationStatus: "rejected",
    });
    const viewer = props.viewer as {
      registrations: Array<Record<string, unknown>>;
    };
    const [registrationColumns] = vi.mocked(
      client.registrationQuery.select
    ).mock.calls[0];

    expect(registrationColumns).toEqual(expect.any(String));
    expect(String(registrationColumns)).not.toContain("admin_notes");
    expect(viewer.registrations).toHaveLength(1);
    expect(viewer.registrations[0]).not.toHaveProperty("adminNotes");
    expect(serializePrivacyValue(viewer.registrations)).not.toContain(
      SECRET_RESULT_PATH
    );
    expect(serializePrivacyValue(viewer.registrations)).not.toContain(
      SECRET_SUPABASE_URL
    );
  });

  it("loads only the authenticated player's private verified division", async () => {
    const { client, props } = await loadClientProps({
      admin: false,
      participantCurrentElo: 500,
      verifiedDivision: "Main / Pro",
    });
    const viewer = props.viewer as {
      relicVerifiedDivision: string | null;
    };

    expect(client.viewerDivisionQuery.select).toHaveBeenCalledWith(
      "id, clerk_user_id, steam_id64, relic_verified_elo, relic_verified_faction, relic_verified_division, relic_elo_calculation_version"
    );
    expect(client.viewerDivisionQuery.eq).toHaveBeenCalledWith(
      "clerk_user_id",
      SECRET_PLAYER_ID
    );
    expect(client.viewerDivisionQuery.maybeSingle).toHaveBeenCalledOnce();
    expect(viewer.relicVerifiedDivision).toBe("Main / Pro");
    expect(getEffectiveRegistrationViewerRelicMock).toHaveBeenCalledWith({
      supabase: client,
      identity: {
        playerId: VIEWER_PROFILE_ID,
        clerkUserId: SECRET_PLAYER_ID,
        steamId64: "76561198000000000",
      },
      persisted: {
        elo: 1_500,
        faction: "Wehrmacht",
        division: "Main / Pro",
        calculationVersion: "relic-highest-1v1-v1",
      },
    });
  });

  it("does not restore persisted evidence after the authoritative viewer resolver rejects it", async () => {
    getEffectiveRegistrationViewerRelicMock.mockResolvedValue(null);
    const { props } = await loadClientProps({ admin: false, verifiedDivision: "Main / Pro" });
    expect(props.viewer).toMatchObject({ relicVerifiedDivision: null, relicVerifiedElo: null, syntheticEligibility: false });
  });

  it("projects an authorized synthetic Staging viewer as Academy without writing registration data", async () => {
    getEffectiveRegistrationViewerRelicMock.mockResolvedValue({
      status: "rated",
      elo: 1_000,
      faction: "US Forces",
      division: "Academy",
      calculationVersion: "staging-synthetic-academy-v1",
      source: "staging_synthetic",
    });

    const { client, props } = await loadClientProps({
      admin: false,
      verifiedDivision: null,
      tournamentStatus: "registration_open",
    });
    const viewer = props.viewer as {
      relicVerifiedDivision: string | null;
      syntheticEligibility: boolean;
      registrations: unknown[];
    };

    expect(viewer.relicVerifiedDivision).toBe("Academy");
    expect(viewer.syntheticEligibility).toBe(true);
    expect(viewer.registrations).toHaveLength(1);
    expect(getEffectiveRegistrationViewerRelicMock).toHaveBeenCalledWith({
      supabase: client,
      identity: {
        playerId: VIEWER_PROFILE_ID,
        clerkUserId: SECRET_PLAYER_ID,
        steamId64: "76561198000000000",
      },
      persisted: {
        elo: null,
        faction: null,
        division: null,
        calculationVersion: null,
      },
    });
    expect(client.rpc).not.toHaveBeenCalledWith(
      "submit_verified_player_registration",
      expect.anything()
    );
  });

  it("keeps a normal unverified viewer on the existing Profile-verification path", async () => {
    const { props } = await loadClientProps({
      admin: false,
      verifiedDivision: null,
      tournamentStatus: "registration_open",
    });
    const viewer = props.viewer as {
      relicVerifiedDivision: string | null;
    };

    expect(viewer.relicVerifiedDivision).toBeNull();
    expect(getEffectiveRegistrationViewerRelicMock).toHaveBeenCalledOnce();
  });

  it("keeps Relic registration ELO snapshots frozen when profile Current ELO changes", async () => {
    const { props } = await loadClientProps({
      admin: false,
      participantCurrentElo: 500,
    });
    const [tournament] = props.tournaments as Array<{
      bracketParticipants: Array<{ elo: number }>;
      participants: Array<{ elo: number }>;
    }>;

    expect(tournament.participants.map((participant) => participant.elo)).toEqual([
      1500,
      1450,
    ]);
    expect(
      tournament.bracketParticipants.map((participant) => participant.elo)
    ).toEqual([1500, 1450]);
  });

  it("uses active registration snapshots instead of later current-profile edits", async () => {
    const { client, props } = await loadClientProps({
      admin: false,
      participantCurrentElo: 1605,
      participantProfiles: {
        [SECRET_PLAYER_ID]: {
          country: "Italy",
          currentElo: 1605,
          inGameName: "NewCurrentIGN",
          publicProfileEnabled: true,
        },
      },
      viewerEloVerificationSource: null,
      viewerVerifiedElo: null,
    });
    const [tournament] = props.tournaments as Array<{
      participants: Array<{ country: string | null; elo: number | null; name: string }>;
    }>;
    const participant = tournament.participants.find(
      (entry) => entry.name === "Safe Viewer"
    );
    const [selectedColumns] = vi.mocked(
      client.participantPlayersQuery.select
    ).mock.calls[0];

    expect(selectedColumns).toBe(
      "id, clerk_user_id, account_closed_at"
    );
    expect(participant).toEqual(
      expect.objectContaining({
        name: "Safe Viewer",
        profileHref: `/players/${VIEWER_REGISTRATION_ID}`,
        country: "Australia",
        elo: 1500,
      })
    );
    expect(serializePrivacyValue(tournament.participants)).not.toContain(
      "NewCurrentIGN"
    );
    expect(serializePrivacyValue(tournament.participants)).not.toContain("Italy");
    expect(serializePrivacyValue(tournament.participants)).not.toContain("1605");
  });

  it("publishes active competition identity regardless of the legacy privacy flag", async () => {
    const { props } = await loadClientProps({
      admin: false,
      participantProfiles: {
        [SECRET_PLAYER_ID]: {
          country: "Italy",
          currentElo: 1605,
          inGameName: "PrivateCurrentIGN",
          publicProfileEnabled: false,
        },
      },
    });
    const [tournament] = props.tournaments as Array<{
      participants: Array<{ country: string | null; elo: number | null; name: string }>;
    }>;
    const participant = tournament.participants.find(
      (entry) => entry.name === "Safe Viewer"
    );

    expect(participant).toEqual(
      expect.objectContaining({
        name: "Safe Viewer",
        profileHref: `/players/${VIEWER_REGISTRATION_ID}`,
        country: "Australia",
        elo: 1500,
      })
    );
    expect(serializePrivacyValue(tournament.participants)).not.toContain(
      "PrivateCurrentIGN"
    );
    expect(serializePrivacyValue(tournament.participants)).not.toContain("Italy");
    expect(serializePrivacyValue(tournament.participants)).not.toContain("1605");
  });

  it("uses explicit account closure state for historical competitors", async () => {
    const { props } = await loadClientProps({
      admin: false,
      participantProfiles: {
        [SECRET_PLAYER_ID]: {
          accountClosedAt: "2026-08-14T00:00:00.000Z",
          country: "Italy",
          currentElo: 1605,
          inGameName: "FormerPrivateIGN",
          publicProfileEnabled: false,
        },
      },
    });
    const [tournament] = props.tournaments as Array<{
      participants: Array<{
        country: string | null;
        elo: number | null;
        name: string;
        registrationId: string;
      }>;
    }>;
    const participant = tournament.participants.find(
      (entry) => entry.registrationId === VIEWER_REGISTRATION_ID
    );

    expect(participant).toEqual(
      expect.objectContaining({
        name: "Former Competitor",
        profileHref: null,
        country: null,
        elo: null,
        registrationId: VIEWER_REGISTRATION_ID,
      })
    );
    expect(serializePrivacyValue(tournament.participants)).not.toContain(
      "FormerPrivateIGN"
    );
    expect(serializePrivacyValue(tournament.participants)).not.toContain("Italy");
    expect(serializePrivacyValue(tournament.participants)).not.toContain("1605");
  });

  it("excludes generated brackets from the prelaunch public payload", async () => {
    const { client, props } = await loadClientProps({
      admin: false,
      tournamentStatus: "registration_open",
    });
    const [tournament] = props.tournaments as Array<{
      divisionStates: Array<Record<string, unknown>>;
      generatedBrackets: unknown[];
    }>;

    expect(getGeneratedBracketRegistrationIdsMock).toHaveBeenCalledWith([]);
    expect(mapGeneratedBracketsMock).toHaveBeenCalledWith(
      [],
      expect.any(Array)
    );
    expect(tournament.generatedBrackets).toEqual([]);
    expect(serializePrivacyValue(tournament)).not.toContain(
      GENERATED_BRACKET_ID
    );
    expect(tournament.divisionStates).toHaveLength(3);
    for (const divisionState of tournament.divisionStates) {
      expect(divisionState).not.toHaveProperty("generatedBracketId");
    }
    expect(client.rpc).not.toHaveBeenCalledWith(
      "is_generated_bracket_complete",
      expect.anything()
    );
  });

  it("loads an explicitly deep-linked terminal tournament with its factual history", async () => {
    const { props } = await loadClientProps({
      admin: false,
      tournamentStatus: "voided",
      requestedTournament: "synthetic-tournament",
    });

    expect(props.tournaments).toEqual([
      expect.objectContaining({
        id: TOURNAMENT_ID,
        statusValue: "voided",
      }),
    ]);
    expect(props.matchResultSubmissions).toEqual([safeSubmission]);
    expect(props.matchResultReportGroups).toEqual([safeReportGroup]);
  });

  it("derives the waitlist count from registrations when the capacity RPC omits it", async () => {
    await loadClientProps({
      admin: false,
      activeRegistrationCount: 7,
      includeWaitlistedRegistration: true,
    });

    expect(mapTournamentRowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tournament_brackets: [
          expect.objectContaining({
            active_cohort_players: 7,
            registered_players: 2,
            waitlisted_players: 1,
          }),
        ],
      }),
      expect.objectContaining({
        locale: "en",
        t: expect.any(Function),
      }),
      expect.any(Array)
    );
  });

  it("counts an offer as reserved capacity but excludes it from the FIFO waitlist display", async () => {
    await loadClientProps({
      admin: false,
      activeRegistrationCount: 7,
      includeWaitlistedRegistration: true,
      waitlistOfferStatus: "offered",
    });

    expect(mapTournamentRowMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tournament_brackets: [
          expect.objectContaining({
            active_cohort_players: 8,
            waitlisted_players: 0,
          }),
        ],
      }),
      expect.objectContaining({
        locale: "en",
        t: expect.any(Function),
      }),
      expect.any(Array)
    );
  });

  it.each([
    ["Academy", "Academy"],
    ["Challenge", "Challenge"],
    ["Main / Pro", "Main / Pro"],
    ["Main", "Main"],
    ["Pro", "Pro"],
    ["", null],
    [null, null],
  ])(
    "normalizes the private verified division %j to %j",
    async (verifiedDivision, expected) => {
      const { props } = await loadClientProps({
        admin: false,
        verifiedDivision,
      });
      const viewer = props.viewer as {
        relicVerifiedDivision: string | null;
      };

      expect(viewer.relicVerifiedDivision).toBe(expected);
    }
  );

  it("fails the Tournament surface when the private division lookup fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    await expect(
      loadClientProps({
        admin: false,
        verifiedDivision: "Challenge",
        verifiedDivisionError: {
          message: `${SECRET_PLAYER_ID} private database detail`,
        },
      })
    ).rejects.toThrow("Tournament data could not be loaded.");
    expect(consoleError).toHaveBeenCalledWith(
      "Tournament verified division load failed."
    );
    expect(serializePrivacyValue(consoleError.mock.calls)).not.toContain(
      SECRET_PLAYER_ID
    );
  });

  it("does not render generated-bracket empty states after a bracket load failure", async () => {
    loadGeneratedBracketPageRowsMock.mockResolvedValue({
      data: [],
      error: { message: "generated brackets unavailable" },
    });

    await expect(loadClientProps({ admin: true })).rejects.toThrow(
      "Tournament data could not be loaded."
    );
  });

  it("does not render the normal empty-Tournament state after the primary query fails", async () => {
    await expect(
      loadClientProps({
        admin: false,
        tournamentError: { message: "tournaments unavailable" },
      })
    ).rejects.toThrow("Tournament data could not be loaded.");
  });

  it("preserves the normal empty-Tournament state after a successful zero-row response", async () => {
    const { props } = await loadClientProps({
      admin: false,
      emptyTournaments: true,
    });

    expect(props).not.toHaveProperty("tournaments");
    expect(props).toHaveProperty("t");
    expect(loadTournamentPollsForRequestMock).not.toHaveBeenCalled();
    expect(loadMatchResultDataMock).not.toHaveBeenCalled();
  });

  it("does not render Admin result controls after Match data fails to load", async () => {
    loadMatchResultDataMock.mockResolvedValue({
      submissions: [],
      reportGroups: [],
      viewerRole: "admin",
      error: "load-failed",
    });

    await expect(loadClientProps({ admin: true })).rejects.toThrow(
      "Tournament Match data could not be loaded."
    );
  });
});
