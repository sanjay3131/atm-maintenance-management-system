import {
  readSavedLanguagePreference,
  type EmployeeLanguage,
} from "@/features/employee-portal/i18n";

interface NotificationMessages {
  notifications: string;
  unread: (count: number) => string;
  live: string;
  reconnecting: string;
  saving: string;
  markAllRead: string;
  close: string;
  loading: string;
  unavailable: string;
  caughtUp: string;
  read: string;
  unreadIndicator: string;
  recentNotifications: string;
  markAsRead: (title: string) => string;
  couldNotMarkRead: string;
  couldNotMarkAll: string;
  retry: string;
  showOlder: (count: number) => string;
  passwordResetTitle: string;
  passwordResetFallback: string;
  role: string;
  employeeCode: string;
  requestedAt: string;
  viewRequest: string;
  vehicleAction: string;
  requestUnavailable: string;
}

const messages = {
  en: {
    notifications: "Notifications",
    unread: (count: number) => `Notifications, ${count} unread`,
    live: "Live updates on",
    reconnecting: "Reconnecting live updates",
    saving: "Saving…",
    markAllRead: "Mark all read",
    close: "Close notifications",
    loading: "Loading notifications…",
    unavailable: "Notifications are unavailable.",
    caughtUp: "You’re all caught up.",
    read: "Read",
    unreadIndicator: "Unread",
    recentNotifications: "Recent notifications",
    markAsRead: (title: string) => `Mark ${title} as read`,
    couldNotMarkRead: "Could not mark this notification as read. Try again.",
    couldNotMarkAll: "Could not mark all notifications as read. Try again.",
    retry: "Retry",
    showOlder: (count: number) => `Show ${count} older notifications`,
    passwordResetTitle: "Password Reset Requested",
    passwordResetFallback:
      "A password reset request needs Super Admin review.",
    role: "Account role",
    employeeCode: "Employee code",
    requestedAt: "Request time",
    viewRequest: "View Request",
    vehicleAction: "View bike and service status",
    requestUnavailable:
      "The latest password reset request could not be loaded. Try again.",
  },
  ta: {
    notifications: "அறிவிப்புகள்",
    unread: (count: number) => `${count} படிக்காத அறிவிப்புகள்`,
    live: "நேரடி புதுப்பிப்புகள் இயங்குகின்றன",
    reconnecting: "நேரடி புதுப்பிப்புடன் மீண்டும் இணைகிறது",
    saving: "சேமிக்கிறது…",
    markAllRead: "அனைத்தையும் படித்ததாகக் குறிக்கவும்",
    close: "அறிவிப்புகளை மூடவும்",
    loading: "அறிவிப்புகள் ஏற்றப்படுகின்றன…",
    unavailable: "அறிவிப்புகளைப் பெற முடியவில்லை.",
    caughtUp: "புதிய அறிவிப்புகள் இல்லை.",
    read: "படிக்கப்பட்டது",
    unreadIndicator: "படிக்காதது",
    recentNotifications: "சமீபத்திய அறிவிப்புகள்",
    markAsRead: (title: string) => `${title} அறிவிப்பைப் படித்ததாகக் குறிக்கவும்`,
    couldNotMarkRead:
      "இந்த அறிவிப்பைப் படித்ததாகக் குறிக்க முடியவில்லை. மீண்டும் முயலவும்.",
    couldNotMarkAll:
      "அனைத்து அறிவிப்புகளையும் படித்ததாகக் குறிக்க முடியவில்லை. மீண்டும் முயலவும்.",
    retry: "மீண்டும் முயலவும்",
    showOlder: (count: number) =>
      `${count} பழைய அறிவிப்புகளைக் காண்பிக்கவும்`,
    passwordResetTitle: "கடவுச்சொல் மீட்டமைப்பு கோரிக்கை",
    passwordResetFallback:
      "கடவுச்சொல் மீட்டமைப்பு கோரிக்கை சூப்பர் அட்மின் பரிசீலனைக்காக காத்திருக்கிறது.",
    role: "கணக்கு வகை",
    employeeCode: "பணியாளர் குறியீடு",
    requestedAt: "கோரிக்கை நேரம்",
    viewRequest: "கோரிக்கையைப் பார்க்கவும்",
    vehicleAction: "வாகனம் மற்றும் சேவை நிலையைப் பார்க்கவும்",
    requestUnavailable:
      "சமீபத்திய கடவுச்சொல் மீட்டமைப்பு கோரிக்கையைப் பெற முடியவில்லை. மீண்டும் முயலவும்.",
  },
} satisfies Record<EmployeeLanguage, NotificationMessages>;

export const getNotificationMessages = (
  language: EmployeeLanguage = readSavedLanguagePreference(),
) => messages[language];
