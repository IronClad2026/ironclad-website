"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  CheckCircle2,
  CheckSquare2,
  ChevronDown,
  Clock3,
  MessageSquareText,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import {
  confirmDashboardMatchResult,
  dismissDashboardNotifications,
  disputeDashboardMatchResult,
  type NotificationActionResult,
  type NotificationDismissalResult,
} from "@/app/dashboard/actions";
import HydrationSafeLocalDateTime from "@/components/HydrationSafeLocalDateTime";
import useHydrationSafeNow from "@/components/useHydrationSafeNow";
import {
  useOptionalLocale,
  useOptionalTranslations,
} from "@/components/i18n/LocaleProvider";
import type { Locale } from "@/lib/i18n/config";
import competitionEnglish from "@/lib/i18n/dictionaries/en/competition";
import notificationsEnglish from "@/lib/i18n/dictionaries/en/notifications";
import { formatNumber, selectPlural } from "@/lib/i18n/format";
import { localizeBracketRoundName } from "@/lib/i18n/round-display";
import type { MessageValues } from "@/lib/i18n/types";
import type { DashboardNotification } from "@/lib/player-dashboard";
import { compareMatchAttention, requiresMatchAttention } from "@/components/dashboard/competition-presentation";
import { DASHBOARD_RESULT_REVIEW_EVENT, isDashboardResultReviewable } from "@/components/dashboard/overview-event-presentation";

type NotificationTranslator = (
  path: string,
  values?: MessageValues
) => string;

export default function DashboardNotifications({
  notifications: initialNotifications,
  error = null,
  presentation = "default",
}: {
  notifications: DashboardNotification[];
  error?: string | null;
  presentation?: "default" | "competition" | "dashboard-overview";
}) {
  const [notifications, setNotifications] = useState(initialNotifications);
  const [expanded, setExpanded] = useState(() =>
    presentation === "competition" && initialNotifications.some(requiresMatchAttention)
  );
  const contentId = useId();
  const [selected, setSelected] = useState<DashboardNotification | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const locale = useOptionalLocale();
  const t = useOptionalTranslations("notifications", notificationsEnglish);
  const competitionT = useOptionalTranslations(
    "competition",
    competitionEnglish
  );
  const now = useHydrationSafeNow({
    enabled: notifications.some(
      (notification) => notification.confirmationDeadlineAt !== null
    ),
  });
  const actionRequired = notifications.filter(requiresMatchAttention).length;
  const compactPresentation = presentation !== "default";
  const displayedNotifications = compactPresentation
    ? [...notifications].sort((left, right) => compareMatchAttention(left, right, now ?? 0))
    : notifications;
  const allSelected =
    notifications.length > 0 && selectedIds.size === notifications.length;

  useEffect(() => {
    if (presentation !== "dashboard-overview" || error) return;
    const openResult = (event: Event) => {
      const detail: unknown = (event as CustomEvent<unknown>).detail;
      if (pending || !detail || typeof detail !== "object" || !("notificationId" in detail) ||
        typeof detail.notificationId !== "string") return;
      const notification = notifications.find(row => row.id === detail.notificationId);
      if (!notification || !isDashboardResultReviewable(notification)) return;
      setMessage("");
      setExpanded(true);
      setSelected(notification);
    };
    window.addEventListener(DASHBOARD_RESULT_REVIEW_EVENT, openResult);
    return () => window.removeEventListener(DASHBOARD_RESULT_REVIEW_EVENT, openResult);
  }, [error, notifications, pending, presentation]);

  if (error) {
    return (
      <section
        role="alert"
        className="relative w-full border border-red-500/30 bg-red-500/10 p-5 shadow-xl shadow-black/20"
        data-testid="match-actions-card"
      >
        <div className="flex items-start gap-4">
          <span className="grid h-11 w-11 shrink-0 place-items-center border border-red-400/30 bg-red-500/10 text-red-200">
            <ShieldAlert size={20} />
          </span>
          <div>
            <p className="text-sm font-black uppercase tracking-[0.18em] text-red-100">
              Match Actions unavailable
            </p>
            <p className="mt-2 text-sm leading-6 text-red-100">{error}</p>
            <p className="mt-1 text-xs leading-5 text-red-100/75">
              Retry to load current confirmations, disputes, and other required
              actions.
            </p>
            <button
              type="button"
              onClick={() => router.refresh()}
              className="mt-4 border border-red-300/40 bg-red-950/40 px-4 py-2 text-xs font-black uppercase tracking-wider text-red-100 transition hover:border-red-200/70 hover:bg-red-900/50"
            >
              Retry
            </button>
          </div>
        </div>
      </section>
    );
  }

  const deleteNotifications = (
    notificationIds: string[],
    deleteAll = false
  ) => {
    if ((!deleteAll && notificationIds.length === 0) || pending) return;

    setMessage("");
    startTransition(async () => {
      const formData = new FormData();
      for (const notificationId of notificationIds) {
        formData.append("notificationId", notificationId);
      }
      if (deleteAll) formData.set("deleteAll", "true");

      const result = await dismissDashboardNotifications(formData);
      setMessage(localizeDismissalResult(result, locale, t));

      if (result.status === "error") return;

      const dismissed = new Set(result.dismissedIds);
      setNotifications((current) =>
        current.filter((notification) => !dismissed.has(notification.id))
      );
      setSelectedIds((current) => {
        const next = new Set(current);
        for (const dismissedId of dismissed) next.delete(dismissedId);
        return next;
      });
      if (selected && dismissed.has(selected.id)) setSelected(null);
      router.refresh();
    });
  };

  const respondToReportGroup = (
    notification: DashboardNotification,
    decision: "confirm" | "dispute",
    disputeNotes = ""
  ) => {
    if (!notification.reportGroupId || pending) return;

    setMessage("");
    startTransition(async () => {
      const formData = new FormData();
      formData.set("reportGroupId", notification.reportGroupId ?? "");
      if (decision === "dispute") {
        formData.set("disputeNotes", disputeNotes);
      }

      const result =
        decision === "confirm"
          ? await confirmDashboardMatchResult(formData)
          : await disputeDashboardMatchResult(formData);
      setMessage(localizeNotificationActionResult(result, t));

      if (result.status === "success") {
        setSelected(null);
        router.refresh();
      }
    });
  };

  const toggleSelected = (notificationId: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(notificationId)) {
        next.delete(notificationId);
      } else {
        next.add(notificationId);
      }
      return next;
    });
  };

  return (
    <section className="relative w-full" data-testid="match-actions-card">
      <button
        type="button"
        onClick={() => setExpanded((current) => !current)}
        aria-expanded={expanded}
        aria-controls={contentId}
        className={`flex min-h-14 w-full items-center justify-between gap-3 border p-4 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-orange-300 ${compactPresentation ? actionRequired > 0 ? "border-orange-400/35 bg-orange-500/[0.06] hover:border-orange-300/60" : "border-white/10 bg-zinc-950/60 hover:border-white/25" : "border-amber-700/35 bg-black/60 hover:border-amber-500/55"}`}
      >
        <span className="flex min-w-0 items-center gap-4">
          <span className={`grid h-10 w-10 shrink-0 place-items-center ${actionRequired > 0 ? "text-orange-300" : "text-zinc-400"}`}>
            <ShieldAlert size={20} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-black uppercase tracking-[0.18em] text-white">
              {t("dashboard.title")}
            </span>
            <span className={compactPresentation ? "sr-only" : "mt-1 block max-w-2xl text-xs leading-5 text-zinc-400"}>
              {t("dashboard.description")}
            </span>
            <span className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span
                className={
                  actionRequired > 0
                    ? "border border-red-400/35 bg-red-500/10 px-2 py-1 text-red-200"
                    : "text-zinc-400"
                }
              >
                {actionRequired > 0
                  ? t("dashboard.actionRequiredIndicator")
                  : t("dashboard.noActionsRequired")}
              </span>
              {actionRequired > 0 && (
                <span className="text-red-300/80">
                  {pluralMessage(
                    actionRequired,
                    locale,
                    t,
                    "actionRequired"
                  )}
                </span>
              )}
              {notifications.length > 0 && (
                <span className="text-zinc-500">
                  {pluralMessage(
                    notifications.length,
                    locale,
                    t,
                    "message"
                  )}
                </span>
              )}
            </span>
          </span>
        </span>
        <ChevronDown
          size={19}
          className={`shrink-0 text-zinc-400 transition ${
            expanded ? "rotate-180" : ""
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, height: 0, y: -8 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0, y: -8 }}
            id={contentId}
            className="relative z-20 overflow-hidden border-x border-b border-white/10 bg-zinc-950/95"
          >
            {notifications.length === 0 ? (
              <p className="p-5 text-sm text-zinc-500">
                {t("dashboard.empty")}
              </p>
            ) : (
              <div className="flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 border-y border-white/10 p-3">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(
                        allSelected
                          ? new Set()
                          : new Set(
                              notifications.map(
                                (notification) => notification.id
                              )
                            )
                      )
                    }
                    disabled={pending}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-black uppercase tracking-wider text-zinc-300 transition hover:border-orange-400/30 hover:text-white disabled:opacity-50"
                  >
                    <CheckSquare2 size={14} />
                    {allSelected
                      ? t("dashboard.clearSelection")
                      : t("dashboard.selectAll")}
                  </button>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        deleteNotifications([...selectedIds])
                      }
                      disabled={pending || selectedIds.size === 0}
                      className="min-h-11 rounded-lg border border-red-400/20 bg-red-500/10 px-3 py-2 text-xs font-black uppercase tracking-wider text-red-200 transition hover:bg-red-500/20 disabled:opacity-40"
                    >
                      {t("dashboard.deleteSelected")}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        deleteNotifications([], true)
                      }
                      disabled={pending}
                      className="min-h-11 rounded-lg bg-red-700 px-3 py-2 text-xs font-black uppercase tracking-wider text-white transition hover:bg-red-600 disabled:opacity-50"
                    >
                      {t("dashboard.deleteAll")}
                    </button>
                  </div>
                </div>

                <div className={`max-h-80 overflow-y-auto p-2 ${compactPresentation ? "order-first" : ""}`}>
                  {displayedNotifications.map((notification) => (
                    <NotificationRow
                      key={notification.id}
                      notification={notification}
                      checked={selectedIds.has(notification.id)}
                      now={now}
                      pending={pending}
                      locale={locale}
                      t={t}
                      onToggle={() => toggleSelected(notification.id)}
                      onOpen={() => {
                        setMessage("");
                        setSelected(notification);
                      }}
                      onDelete={() =>
                        deleteNotifications([notification.id])
                      }
                    />
                  ))}
                </div>
              </div>
            )}

            {message && !selected && (
              <p
                aria-live="polite"
                className="border-t border-white/10 px-4 py-3 text-xs text-zinc-400"
              >
                {pending ? t("dashboard.updating") : message}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selected && (
          <NotificationModal
            notification={selected}
            now={now}
            pending={pending}
            message={message}
            locale={locale}
            t={t}
            roundName={localizeBracketRoundName(
              selected.roundName,
              competitionT
            )}
            onRespond={respondToReportGroup}
            onClose={() => setSelected(null)}
          />
        )}
      </AnimatePresence>
    </section>
  );
}

function NotificationRow({
  notification,
  checked,
  now,
  pending,
  locale,
  t,
  onToggle,
  onOpen,
  onDelete,
}: {
  notification: DashboardNotification;
  checked: boolean;
  now: number | null;
  pending: boolean;
  locale: Locale;
  t: NotificationTranslator;
  onToggle: () => void;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const content = notificationContent(notification, t);
  const Icon = content.icon;

  return (
    <div className="flex items-start gap-2 rounded-xl px-2 py-2 transition hover:bg-white/5">
      <label className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          disabled={pending}
          aria-label={t("dashboard.selectNotification", {
            label: notificationLabel(notification, t),
          })}
          className="h-4 w-4 accent-orange-500"
        />
      </label>
      <button
        type="button"
        onClick={onOpen}
        disabled={pending}
        className="flex min-h-11 min-w-0 flex-1 items-start gap-2 rounded-lg py-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300 disabled:cursor-wait disabled:opacity-50"
      >
        <span className={`mt-0.5 shrink-0 ${content.iconClassName}`}>
          <Icon size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-bold leading-5 text-white">
            {content.title}
          </span>
          <span className="mt-1 block break-words text-xs leading-5 text-zinc-400">
            {notification.tournamentName} · {notificationLabel(notification, t)}
          </span>
          {notification.confirmationDeadlineAt &&
            notification.status === "pending_confirmation" && (
              <span className="mt-1 block text-xs font-semibold text-orange-300">
                {formatTimeRemaining(
                  notification.confirmationDeadlineAt,
                  now,
                  locale,
                  t
                )}
              </span>
            )}
          <span className="mt-1 block text-xs text-zinc-400">
            <HydrationSafeLocalDateTime value={notification.reviewedAt ?? notification.submittedAt} fallback={t("dashboard.unavailable")} options={{ month: "short", day: "numeric" }} />
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={onDelete}
        disabled={pending}
        aria-label={t("dashboard.deleteNotification", {
          label: notificationLabel(notification, t),
        })}
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg p-2 text-zinc-400 transition hover:bg-red-500/10 hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300 disabled:opacity-40"
      >
        <Trash2 size={15} />
      </button>
    </div>
  );
}

function NotificationModal({
  notification,
  now,
  pending,
  message,
  locale,
  t,
  roundName,
  onRespond,
  onClose,
}: {
  notification: DashboardNotification;
  now: number | null;
  pending: boolean;
  message: string;
  locale: Locale;
  t: NotificationTranslator;
  roundName: string;
  onRespond: (
    notification: DashboardNotification,
    decision: "confirm" | "dispute",
    disputeNotes?: string
  ) => void;
  onClose: () => void;
}) {
  const [disputeNotes, setDisputeNotes] = useState("");
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const descriptionId = useId();
  const disputeNotesId = useId();
  const content = notificationContent(notification, t);
  const Icon = content.icon;
  const responseAvailable =
    notification.canConfirm &&
    notification.confirmationDeadlineAt !== null &&
    now !== null &&
    now < new Date(notification.confirmationDeadlineAt).getTime();
  const showConfirmationSummary =
    notification.source === "report_group" &&
    notification.status === "pending_confirmation";
  const isNoShow = notification.resultType === "no_show";

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const requestClose = useCallback(() => {
    const dialogPending =
      dialogRef.current?.getAttribute("aria-busy") === "true";
    if (!dialogPending) onCloseRef.current();
  }, []);

  useEffect(() => {
    openerRef.current =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      if (openerRef.current?.isConnected) openerRef.current.focus();
    };
  }, []);

  useEffect(() => {
    const handleDialogKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), select:not([disabled]), input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), a[href], [tabindex]'
        ) ?? []
      ).filter((element) => element.tabIndex >= 0);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }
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
    return () => window.removeEventListener("keydown", handleDialogKeyDown);
  }, [requestClose]);

  return createPortal(
    <div className="fixed inset-0 z-[10000] grid place-items-center p-4 sm:p-6" data-dashboard-notification-overlay>
      <motion.div
        aria-hidden="true"
        data-notification-dialog-backdrop
        onMouseDown={(event) => {
          event.preventDefault();
          requestClose();
        }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 h-full w-full cursor-default bg-black/85 backdrop-blur-md"
      />
      <motion.article
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={pending}
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.96, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 12 }}
        className="relative max-h-[88vh] w-[min(92vw,30rem)] overflow-y-auto rounded-2xl border border-orange-400/30 bg-[radial-gradient(circle_at_top_right,rgba(249,115,22,0.16),transparent_35%),linear-gradient(145deg,#111827,#030712)] shadow-[0_0_60px_rgba(249,115,22,0.14)]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-white/10 p-4 sm:p-5">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-black/30 ${content.iconClassName}`}
            >
              <Icon size={20} />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-[0.24em] text-orange-300">
                {t("dashboard.modalEyebrow")}
              </p>
              <h2
                id={titleId}
                className="mt-1.5 break-words text-lg font-black text-white sm:text-xl"
              >
                {content.title}
              </h2>
              <p
                id={descriptionId}
                className="mt-1.5 text-xs leading-5 text-zinc-400"
              >
                {content.message}
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={requestClose}
            disabled={pending}
            aria-label={t("dashboard.close")}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 p-2 text-zinc-400 transition hover:border-orange-400/40 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 disabled:cursor-wait disabled:opacity-50"
          >
            <X size={17} />
          </button>
        </header>

        {showConfirmationSummary && (
          <div className="space-y-3 border-b border-white/10 p-4 sm:p-5">
            <div className="grid gap-2 text-xs sm:grid-cols-3">
              <CompactDetail
                label={t("dashboard.opponent")}
                value={notification.opponentName}
              />
              <CompactDetail
                label={
                  isNoShow ? t("dashboard.report") : t("dashboard.score")
                }
                value={
                  isNoShow
                    ? t("dashboard.noShowForfeit")
                    : notification.reportedScore
                }
              />
              <CompactDetail
                label={t("dashboard.time")}
                value={
                  notification.confirmationDeadlineAt
                    ? formatTimeRemaining(
                        notification.confirmationDeadlineAt,
                        now,
                        locale,
                        t
                      )
                    : t("dashboard.unavailable")
                }
              />
            </div>

            {responseAvailable && (
              <div className="space-y-3 rounded-xl border border-orange-400/20 bg-orange-500/5 p-3">
                <label
                  htmlFor={disputeNotesId}
                  className="block text-[10px] font-black uppercase tracking-wider text-zinc-300"
                >
                  {t("dashboard.disputeNotes")}
                </label>
                <textarea
                  id={disputeNotesId}
                  value={disputeNotes}
                  onChange={(event) => setDisputeNotes(event.target.value)}
                  maxLength={2000}
                  rows={2}
                  className="min-h-11 w-full resize-none rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-orange-400 focus-visible:ring-2 focus-visible:ring-orange-300"
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => onRespond(notification, "confirm")}
                    className="min-h-11 rounded-lg bg-emerald-600 px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-white transition hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-200 disabled:cursor-wait disabled:opacity-50"
                  >
                    {isNoShow
                      ? t("dashboard.confirmNoShow")
                      : t("dashboard.confirmResult")}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      onRespond(notification, "dispute", disputeNotes)
                    }
                    className="min-h-11 rounded-lg bg-red-700 px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-white transition hover:bg-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-200 disabled:cursor-wait disabled:opacity-50"
                  >
                    {isNoShow
                      ? t("dashboard.disputeNoShow")
                      : t("dashboard.disputeResult")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid gap-2 p-4 sm:grid-cols-2 sm:p-5">
          <Detail
            label={t("dashboard.tournament")}
            value={notification.tournamentName}
          />
          <Detail
            label={t("dashboard.match")}
            value={t("dashboard.matchValue", {
              roundName,
              matchNumber: notification.matchNumber,
            })}
          />
          <Detail
            label={t("dashboard.submission")}
            value={notificationLabel(notification, t)}
          />
          <Detail
            label={t("dashboard.opponent")}
            value={notification.opponentName}
          />
          <Detail
            label={
              isNoShow
                ? t("dashboard.forfeitWinner")
                : t("dashboard.reportedWinner")
            }
            value={notification.reportedWinner}
          />
          <Detail
            label={
              isNoShow
                ? t("dashboard.missingPlayer")
                : t("dashboard.reportedLoser")
            }
            value={notification.reportedLoser}
          />
          <Detail
            label={
              isNoShow
                ? t("dashboard.reportType")
                : t("dashboard.reportedScore")
            }
            value={
              isNoShow
                ? t("dashboard.noShowForfeit")
                : notification.reportedScore
            }
          />
          <Detail
            label={t("dashboard.status")}
            value={formatStatus(notification.status, t)}
          />
          {notification.confirmationDeadlineAt && (
            <Detail
              label={t("dashboard.timeRemaining")}
              value={formatTimeRemaining(
                notification.confirmationDeadlineAt,
                now,
                locale,
                t
              )}
            />
          )}
          <Detail
            label={
              notification.reviewedAt
                ? t("dashboard.reviewed")
                : t("dashboard.submitted")
            }
            value={
              <HydrationSafeLocalDateTime
                value={notification.reviewedAt ?? notification.submittedAt}
                fallback={t("dashboard.unavailable")}
              />
            }
          />
        </div>

        {notification.reviewNotes && (
          <div className="mx-6 mb-6 rounded-2xl border border-orange-400/20 bg-orange-500/5 p-5 sm:mx-8 sm:mb-8">
            <p className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-orange-200">
              <MessageSquareText size={15} />
              {t("dashboard.administratorMessage")}
            </p>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-zinc-300">
              {notification.reviewNotes}
            </p>
          </div>
        )}

        {notification.source === "report_group" &&
          notification.status === "pending_confirmation" &&
          !responseAvailable &&
          !notification.submittedByViewer && (
            <div className="mx-4 mb-4 rounded-xl border border-amber-400/20 bg-amber-500/10 p-3 text-xs leading-5 text-amber-100/80 sm:mx-5 sm:mb-5">
              {t("dashboard.expiredNotice")}
            </div>
          )}

        <p
          aria-live="polite"
          className={`mx-4 mb-4 text-xs leading-5 sm:mx-5 sm:mb-5 ${
            pending || message ? "text-zinc-300" : "sr-only"
          }`}
        >
          {pending ? t("dashboard.updating") : message}
        </p>
      </motion.article>
    </div>,
    document.body
  );
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-white/10 bg-black/25 p-3">
      <p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">
        {label}
      </p>
      <p className="mt-1 break-words text-xs font-bold text-white">{value}</p>
    </div>
  );
}

function CompactDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-white/10 bg-black/25 p-2.5">
      <p className="text-[9px] font-black uppercase tracking-wider text-zinc-500">
        {label}
      </p>
      <p className="mt-1 truncate text-xs font-black text-white">{value}</p>
    </div>
  );
}

function notificationContent(
  notification: DashboardNotification,
  t: NotificationTranslator
) {
  if (notification.status === "pending_confirmation") {
    if (notification.submittedByViewer) {
      if (notification.resultType === "no_show") {
        return {
          title: t("matchContent.noShowAwaitingTitle"),
          message: t("matchContent.noShowAwaitingMessage"),
          icon: Clock3,
          iconClassName: "text-sky-300",
        };
      }

      return {
        title: t("matchContent.submissionAwaitingTitle", {
          number: notification.submissionNumber,
        }),
        message: t("matchContent.submissionAwaitingMessage"),
        icon: Clock3,
        iconClassName: "text-sky-300",
      };
    }

    if (notification.resultType === "no_show") {
      return {
        title: t("matchContent.noShowConfirmationTitle"),
        message: t("matchContent.noShowConfirmationMessage", {
          tournamentName: notification.tournamentName,
        }),
        icon: ShieldAlert,
        iconClassName: "text-orange-300",
      };
    }

    return {
      title: t("matchContent.resultConfirmationTitle"),
      message: t("matchContent.resultConfirmationMessage", {
        tournamentName: notification.tournamentName,
      }),
      icon: Bell,
      iconClassName: "text-orange-300",
    };
  }
  if (notification.status === "approved") {
    if (notification.resultType === "no_show") {
      return {
        title: t("matchContent.noShowApprovedTitle"),
        message: t("matchContent.noShowApprovedMessage"),
        icon: CheckCircle2,
        iconClassName: "text-emerald-300",
      };
    }

    return {
      title: t("matchContent.resultApprovedTitle"),
      message: t("matchContent.resultApprovedMessage"),
      icon: CheckCircle2,
      iconClassName: "text-emerald-300",
    };
  }
  if (notification.status === "confirmed") {
    if (notification.resultType === "no_show") {
      return {
        title: t("matchContent.noShowConfirmedTitle"),
        message: t("matchContent.noShowConfirmedMessage"),
        icon: CheckCircle2,
        iconClassName: "text-emerald-300",
      };
    }

    return {
      title: t("matchContent.resultConfirmedTitle"),
      message: t("matchContent.resultConfirmedMessage"),
      icon: CheckCircle2,
      iconClassName: "text-emerald-300",
    };
  }
  if (notification.status === "auto_approved") {
    if (notification.resultType === "no_show") {
      return {
        title: t("matchContent.noShowAutoTitle"),
        message: t("matchContent.noShowAutoMessage"),
        icon: CheckCircle2,
        iconClassName: "text-emerald-300",
      };
    }

    return {
      title: t("matchContent.resultAutoTitle"),
      message: t("matchContent.resultAutoMessage"),
      icon: CheckCircle2,
      iconClassName: "text-emerald-300",
    };
  }
  if (notification.status === "rejected") {
    if (notification.resultType === "no_show") {
      return {
        title: t("matchContent.noShowRejectedTitle"),
        message: t("matchContent.noShowRejectedMessage"),
        icon: XCircle,
        iconClassName: "text-red-300",
      };
    }

    return {
      title: t("matchContent.resultRejectedTitle"),
      message: t("matchContent.resultRejectedMessage"),
      icon: XCircle,
      iconClassName: "text-red-300",
    };
  }
  if (notification.status === "disputed") {
    if (notification.resultType === "no_show") {
      return {
        title: t("matchContent.noShowDisputedTitle"),
        message: t("matchContent.noShowDisputedMessage"),
        icon: ShieldAlert,
        iconClassName: "text-red-300",
      };
    }

    return {
      title: t("matchContent.resultDisputedTitle"),
      message: t("matchContent.resultDisputedMessage"),
      icon: ShieldAlert,
      iconClassName: "text-red-300",
    };
  }
  if (notification.status === "under_review") {
    if (notification.resultType === "no_show") {
      return {
        title: t("matchContent.noShowReviewTitle"),
        message: t("matchContent.noShowReviewMessage"),
        icon: Clock3,
        iconClassName: "text-amber-300",
      };
    }

    return {
      title: t("matchContent.resultReviewTitle"),
      message: t("matchContent.resultReviewMessage"),
      icon: Clock3,
      iconClassName: "text-amber-300",
    };
  }
  if (notification.status === "resubmission_requested") {
    return {
      title: t("matchContent.resubmissionTitle"),
      message: t("matchContent.resubmissionMessage"),
      icon: RotateCcw,
      iconClassName: "text-amber-300",
    };
  }
  if (notification.status === "reset") {
    return {
      title: t("matchContent.resetTitle"),
      message: t("matchContent.resetMessage"),
      icon: RotateCcw,
      iconClassName: "text-amber-300",
    };
  }
  if (notification.submittedByViewer) {
    return {
      title: t("matchContent.submittedReviewTitle", {
        number: notification.submissionNumber,
      }),
      message: t("matchContent.submittedReviewMessage"),
      icon: Clock3,
      iconClassName: "text-sky-300",
    };
  }

  return {
    title: t("matchContent.opponentSubmittedTitle"),
    message: t("matchContent.opponentSubmittedMessage"),
    icon: Bell,
    iconClassName: "text-orange-300",
  };
}

function notificationLabel(
  notification: DashboardNotification,
  t: NotificationTranslator
) {
  if (notification.resultType === "no_show") {
    return t("dashboard.noShowReport");
  }

  return notification.submissionNumber > 0
    ? t("dashboard.submissionNumber", {
        number: notification.submissionNumber,
      })
    : t("dashboard.resultConfirmation");
}

function formatStatus(
  status: DashboardNotification["status"],
  t: NotificationTranslator
) {
  return {
    pending: t("status.pending"),
    approved: t("status.approved"),
    rejected: t("status.rejected"),
    resubmission_requested: t("status.resubmissionRequested"),
    pending_confirmation: t("status.pendingConfirmation"),
    confirmed: t("status.confirmed"),
    auto_approved: t("status.autoApproved"),
    disputed: t("status.disputed"),
    under_review: t("status.underReview"),
    reset: t("status.reset"),
  }[status];
}

export function formatTimeRemaining(
  value: string,
  now: number | null,
  locale: Locale,
  t: NotificationTranslator
) {
  if (now === null) {
    return t("dashboard.timeUnavailable");
  }

  const remainingMs = new Date(value).getTime() - now;

  if (!Number.isFinite(remainingMs)) {
    return t("dashboard.timeUnavailable");
  }

  if (remainingMs <= 0) {
    return t("dashboard.expired");
  }

  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const formattedHours = formatNumber(hours, locale);
  const formattedMinutes = formatNumber(minutes, locale);
  const formattedSeconds = formatNumber(seconds, locale);

  if (hours > 0) {
    return t("dashboard.hoursRemaining", {
      hours: formattedHours,
      minutes: formattedMinutes,
    });
  }

  if (minutes > 0) {
    return t("dashboard.minutesRemaining", {
      minutes: formattedMinutes,
      seconds: formattedSeconds,
    });
  }

  return t("dashboard.secondsRemaining", { seconds: formattedSeconds });
}

function pluralMessage(
  count: number,
  locale: Locale,
  t: NotificationTranslator,
  prefix: "message" | "actionRequired"
) {
  const category = selectPlural(count, locale);
  const supportedCategory =
    category === "one" || category === "few" || category === "many"
      ? category
      : "other";

  const categoryKey = {
    one: "One",
    few: "Few",
    many: "Many",
    other: "Other",
  }[supportedCategory];

  return t(`dashboard.${prefix}${categoryKey}`, {
    count: formatNumber(count, locale),
  });
}

function localizeDismissalResult(
  result: NotificationDismissalResult,
  locale: Locale,
  t: NotificationTranslator
) {
  if (result.code === "deleted") {
    const count = result.dismissedIds.length;
    const category = selectPlural(count, locale);
    const supportedCategory =
      category === "one" || category === "few" || category === "many"
        ? category
        : "other";
    const categoryKey = {
      one: "One",
      few: "Few",
      many: "Many",
      other: "Other",
    }[supportedCategory];

    return t(`dashboard.actions.deleted${categoryKey}`, {
      count: formatNumber(count, locale),
    });
  }

  return t(
    {
      "sign-in-required": "dashboard.actions.signInRequired",
      "selection-required": "dashboard.actions.selectionRequired",
      "update-failed": "dashboard.actions.updateFailed",
      unavailable: "dashboard.actions.unavailable",
      "notification-unavailable":
        "dashboard.actions.notificationUnavailable",
      "already-deleted": "dashboard.actions.alreadyDeleted",
    }[result.code]
  );
}

function localizeNotificationActionResult(
  result: NotificationActionResult,
  t: NotificationTranslator
) {
  return t(
    {
      "sign-in-required": "dashboard.actions.signInRequired",
      "result-unavailable": "dashboard.actions.resultUnavailable",
      "confirm-conflict": "dashboard.actions.confirmFailed",
      "confirm-failed": "dashboard.actions.confirmFailed",
      confirmed: "dashboard.actions.confirmed",
      "dispute-notes-too-long": "dashboard.actions.disputeNotesTooLong",
      "dispute-conflict": "dashboard.actions.disputeFailed",
      "dispute-failed": "dashboard.actions.disputeFailed",
      disputed: "dashboard.actions.disputed",
    }[result.code]
  );
}
