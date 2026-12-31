import { useEffect, useRef, useState } from "react";
import { isAxiosError } from "axios";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, Volume2, VolumeX, Check, CheckCheck, KeyRound, LoaderCircle, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth/auth-context";
import { adminManagementKeys } from "@/features/admin-management/admin-management.hooks";
import {
  getPasswordResetAuthorization,
  getPasswordResetRequest,
} from "@/features/admin-management/admin-management.service";
import { readSavedLanguagePreference } from "@/features/employee-portal/i18n";
import { useNotifications } from "./use-notifications";
import {
  formatPasswordResetNotificationMessage,
  getPasswordResetNotificationDetails,
} from "./password-reset-notification.utils";
import { getNotificationMessages } from "./notifications.i18n";
import {
  formatNotificationTimestamp,
  formatUnreadCount,
  getVehicleServiceNotificationHref,
  getNotificationPanelState,
  isOutsideNotificationPanel,
  shouldCloseNotificationPanel,
  toggleNotificationPanel,
} from "./notification-ui.utils";

const INITIAL_VISIBLE_COUNT = 6;

function destination(type: string, data: Record<string, unknown>, role?: string) {
  const admin = role === "admin" || role === "superAdmin";
  if (!admin && role !== "employee") return null;
  const base = admin ? "/admin" : "/employee";
  const detail = (route: string, id: unknown) =>
    typeof id === "string" && /^[a-z0-9_-]+$/i.test(id) ? route + "/" + id : route;
  const kind = type.toLowerCase();
  if (kind.includes("location")) return admin
    ? detail("/admin/location-requests", data.requestId ?? data.locationRequestId)
    : "/employee/location-tasks";
  if (admin && kind.includes("complaint")) return detail("/admin/complaints", data.complaintId);
  if (data.jobId || kind.includes("job")) return detail(base + "/jobs", data.jobId);
  if (data.amcId || kind.includes("amc")) return detail(admin ? "/admin/amc" : "/employee/amcs", data.amcId);
  if (admin && data.complaintId) return detail("/admin/complaints", data.complaintId);
  if (kind.includes("attendance")) return base + "/attendance";
  if (kind.includes("recurring")) return admin
    ? detail("/admin/recurring-maintenance", data.planId) : "/employee/jobs";
  return null;
}

function useAlertSound() {
  const [muted, setMuted] = useState(() => {
    try { return localStorage.getItem("atm:mute") === "1"; } catch { return false; }
  });
  useEffect(() => {
    if (muted || !window.AudioContext) return;
    let audio: AudioContext | undefined;
    const unlock = () => {
      try {
        audio ??= new AudioContext();
        if (audio.state === "suspended") void audio.resume().catch(() => {});
      } catch { /* Audio is optional. */ }
    };
    const play = () => {
      if (audio?.state !== "running") return;
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      const t = audio.currentTime;
      tone.frequency.value = 784;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.045, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      tone.connect(gain).connect(audio.destination);
      tone.start(t);
      tone.stop(t + 0.33);
    };
    window.addEventListener("click", unlock);
    window.addEventListener("atm:notification-arrived", play);
    return () => {
      window.removeEventListener("click", unlock);
      window.removeEventListener("atm:notification-arrived", play);
      void audio?.close().catch(() => {});
    };
  }, [muted]);
  return { muted, toggle: () => {
    try { localStorage.setItem("atm:mute", muted ? "0" : "1"); } catch { /* Session only. */ }
    setMuted(!muted);
  }};
}

export default function NotificationBell() {
  const { user } = useAuth();
  return <NotificationBellForUser key={user?._id ?? "anonymous"} userType={user?.userType} />;
}

function NotificationBellForUser({ userType }: { userType?: string }) {
  const {
    notifications,
    unreadCount,
    connected,
    loading,
    error,
    markAsRead,
    markAllAsRead,
    refreshNotifications,
  } = useNotifications();
  const sound = useAlertSound();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const language = readSavedLanguagePreference();
  const copy = getNotificationMessages(language);
  const [isOpen, setIsOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const unreadLabel = formatUnreadCount(unreadCount);
  const panelState = getNotificationPanelState({
    notifications,
    loading,
    error,
  });

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (isOutsideNotificationPanel(event.target, panelRef.current)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!shouldCloseNotificationPanel(event.key)) return;
      event.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const handleToggle = () => {
    setIsOpen((open) => toggleNotificationPanel(open));
    setActionError(null);
  };

  const closePanel = () => {
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleMarkRead = async (id: string) => {
    setPendingId(id);
    setActionError(null);
    try {
      await markAsRead(id);
    } catch {
      setActionError(copy.couldNotMarkRead);
    } finally {
      setPendingId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    setActionError(null);
    try {
      await markAllAsRead();
    } catch {
      setActionError(copy.couldNotMarkAll);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleViewPasswordResetRequest = async (
    notification: (typeof notifications)[number],
    details: NonNullable<
      ReturnType<typeof getPasswordResetNotificationDetails>
    >,
  ) => {
    if (userType !== "superAdmin" || !details.href || pendingId) return;
    setPendingId(notification.id);
    setActionError(null);
    try {
      let latestStatus;
      try {
        latestStatus = await getPasswordResetRequest(
          details.targetUserId,
          details.requestId,
        );
      } catch (error) {
        if (!isAxiosError(error) || error.response?.status !== 404) throw error;
        latestStatus = await getPasswordResetAuthorization(
          details.targetUserId,
        );
      }
      queryClient.setQueryData(
        adminManagementKeys.passwordReset(details.targetUserId),
        latestStatus,
      );
      if (!notification.isRead) await markAsRead(notification.id);
      setIsOpen(false);
      navigate(details.href);
    } catch {
      setActionError(copy.requestUnavailable);
    } finally {
      setPendingId(null);
    }
  };

  const visibleNotifications = notifications.slice(0, visibleCount);
  const remainingCount = Math.max(0, notifications.length - visibleCount);

  return (
    <div ref={panelRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={
          unreadCount > 0
            ? copy.unread(unreadCount)
            : copy.notifications
        }
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls="notification-panel"
        onClick={handleToggle}
        className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 inline-flex min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-5 text-white ring-2 ring-white dark:ring-slate-950"
          >
            {unreadLabel}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          id="notification-panel"
          role="dialog"
          aria-labelledby="notification-panel-heading"
          className="fixed right-4 top-14 z-50 sm:absolute sm:right-0 sm:top-full mt-2 flex max-h-[min(34rem,calc(100vh-6rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl motion-safe:animate-in motion-safe:slide-in-from-top-2 border border-slate-200 bg-white text-slate-900 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
            <div className="min-w-0">
              <h2
                id="notification-panel-heading"
                className="font-semibold leading-6"
              >
                {copy.notifications}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {connected ? copy.live : copy.reconnecting}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" onClick={sound.toggle} aria-pressed={!sound.muted}
                aria-label={language === "ta" ? "அறிவிப்பு ஒலி" : "Notification sound"}
                className="grid size-8 place-items-center rounded-full hover:bg-muted">
                {sound.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={markingAll}
                  onClick={() => void handleMarkAllRead()}
                  className="rounded-md px-2 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50 dark:text-blue-300 dark:hover:bg-blue-950/50"
                >
                  {markingAll ? copy.saving : copy.markAllRead}
                </button>
              )}
              <button
                type="button"
                aria-label={copy.close}
                onClick={closePanel}
                className="relative z-10 inline-flex size-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:hover:bg-slate-800"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {actionError && (
            <p
              role="alert"
              className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
            >
              {actionError}
            </p>
          )}
          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 border-b border-rose-100 bg-rose-50 px-4 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
            >
              <span>{copy.unavailable}</span>
              <button
                type="button"
                onClick={() => void refreshNotifications()}
                className="shrink-0 rounded px-2 py-1 font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700"
              >
                {copy.retry}
              </button>
            </div>
          )}

          <div className="min-h-0 overflow-y-auto">
            {panelState === "loading" ? (
              <div
                role="status"
                className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-slate-500 dark:text-slate-400"
              >
                <LoaderCircle
                  className="size-4 animate-spin"
                  aria-hidden="true"
                />
                {copy.loading}
              </div>
            ) : panelState === "error" ? (
              <p
                role="status"
                className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400"
              >
                {copy.unavailable}
              </p>
            ) : panelState === "empty" ? (
              <p className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                {copy.caughtUp}
              </p>
            ) : (
              <>
                <ul aria-label={copy.recentNotifications} className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleNotifications.map((notification) => {
                    const vehicleHref = getVehicleServiceNotificationHref(notification, userType);
                    const resetDetails = getPasswordResetNotificationDetails(
                      notification,
                      userType,
                    );
                    const isResetRequest =
                      notification.type === "password_reset_request";
                    const notificationTitle = isResetRequest
                      ? copy.passwordResetTitle
                      : notification.title;
                    const notificationMessage =
                      resetDetails
                        ? formatPasswordResetNotificationMessage(
                            resetDetails,
                            language,
                          )
                        : isResetRequest
                          ? copy.passwordResetFallback
                          : notification.message;
                    const href = vehicleHref ?? destination(notification.type, notification.data ?? {}, userType);
                    const openItem = () => {
                      if (resetDetails?.href) {
                        void handleViewPasswordResetRequest(notification, resetDetails);
                        return;
                      }
                      if (!notification.isRead) void handleMarkRead(notification.id);
                      closePanel();
                      if (href) navigate(href);
                    };
                    return <li
                      key={notification.id}
                      className={`relative mx-1 my-1 flex gap-3 rounded-xl px-4 py-3 transition-colors hover:bg-muted focus-within:ring-2 ${
                        notification.isRead
                          ? "bg-white dark:bg-slate-900"
                          : "bg-blue-50/70 dark:bg-blue-950/20"
                      }`}
                    >
                      {isResetRequest && (
                        <KeyRound
                          className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`mt-1.5 size-2 shrink-0 rounded-full ${
                          notification.isRead
                            ? "bg-transparent"
                            : "bg-blue-600"
                        }`}
                      >
                        {!notification.isRead && (
                          <span className="sr-only">{copy.unreadIndicator}</span>
                        )}
                        {notification.isRead && (
                          <span className="sr-only">{copy.read}</span>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="wrap-break-word text-sm font-semibold">
                            <button type="button" onClick={openItem}
                              className="text-left after:absolute after:inset-0 after:rounded-xl">
                              {notificationTitle}
                            </button>
                          </h3>
                          {!notification.isRead && (
                            <button
                              type="button"
                              aria-label={copy.markAsRead(notificationTitle)}
                              disabled={pendingId === notification.id}
                              onClick={() =>
                                void handleMarkRead(notification.id)
                              }
                              className="relative z-10 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-blue-700 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50 dark:text-blue-300 dark:hover:bg-blue-900/50"
                            >
                              {pendingId === notification.id ? (
                                <LoaderCircle
                                  className="size-4 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Check
                                  className="size-4"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          )}
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap wrap-break-word text-sm text-slate-600 dark:text-slate-300">
                          {notificationMessage}
                        </p>
                        {resetDetails && (
                          <dl className="mt-2 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                            <div>
                              <dt className="inline">{copy.role}: </dt>
                              <dd className="inline">
                                {resetDetails.targetRole === "employee"
                                  ? language === "ta"
                                    ? "பணியாளர்"
                                    : "Employee"
                                  : language === "ta"
                                    ? "நிர்வாகி"
                                    : "Admin"}
                              </dd>
                            </div>
                            {resetDetails.employeeCode && (
                              <div>
                                <dt className="inline">{copy.employeeCode}: </dt>
                                <dd className="inline">
                                  {resetDetails.employeeCode}
                                </dd>
                              </div>
                            )}
                            <div>
                              <dt className="inline">{copy.requestedAt}: </dt>
                              <dd className="inline">
                                {formatNotificationTimestamp(
                                  resetDetails.requestedAt,
                                  language === "ta" ? "ta-IN" : "en-IN",
                                )}
                              </dd>
                            </div>
                          </dl>
                        )}
                        {vehicleHref && (
                          <Link
                            to={vehicleHref}
                            onClick={() => { if (!notification.isRead) void handleMarkRead(notification.id); closePanel(); }}
                            className="relative z-10 mt-2 inline-flex min-h-8 items-center text-sm font-semibold text-blue-700 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:text-blue-300"
                          >
                            {copy.vehicleAction}
                          </Link>
                        )}
                        {resetDetails?.href && (
                          <button
                            type="button"
                            disabled={pendingId !== null}
                            onClick={() =>
                              void handleViewPasswordResetRequest(
                                notification,
                                resetDetails,
                              )
                            }
                            className="relative z-10 mt-2 inline-flex min-h-8 items-center gap-2 text-sm font-semibold text-blue-700 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50 dark:text-blue-300"
                          >
                            {pendingId === notification.id && (
                              <LoaderCircle
                                className="size-4 animate-spin"
                                aria-hidden="true"
                              />
                            )}
                            {copy.viewRequest}
                          </button>
                        )}
                        <time
                          dateTime={notification.createdAt}
                          className="mt-1 block text-xs text-slate-500 dark:text-slate-400"
                        >
                          {formatNotificationTimestamp(
                            notification.createdAt,
                            language === "ta" ? "ta-IN" : "en-IN",
                          )}
                        </time>
                      </div>
                    </li>;
                  })}
                </ul>
                {remainingCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleCount((count) =>
                        Math.min(notifications.length, count + INITIAL_VISIBLE_COUNT),
                      )
                    }
                    className="flex min-h-11 w-full items-center justify-center gap-2 border-t border-slate-100 px-4 text-sm font-semibold text-blue-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:border-slate-800 dark:text-blue-300 dark:hover:bg-slate-800"
                  >
                    <CheckCheck className="size-4" aria-hidden="true" />
                    {copy.showOlder(
                      Math.min(remainingCount, INITIAL_VISIBLE_COUNT),
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
