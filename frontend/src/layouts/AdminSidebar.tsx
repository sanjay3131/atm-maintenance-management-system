import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  Monitor,
  ClipboardList,
  CalendarCheck,
  MessageSquareWarning,
  Repeat,
  Landmark,
  Building2,
  Map,
  MapPinned,
  UserRound,
  Package,
  CalendarCheck2,
  MapPinCheck,
  UserCog,
  Bike,
  ListChecks,
  ShieldCheck,
} from "lucide-react";

const navItems = [
  {
    label: "Dashboard",
    path: "/admin",
    icon: LayoutDashboard,
  },
  {
    label: "Admin Management",
    path: "/super-admin/admins",
    icon: ShieldCheck,
    superAdminOnly: true,
  },
  {
    label: "Employees",
    path: "/admin/employees",
    icon: Users,
  },
  {
    label: "Supervisors",
    path: "/admin/supervisors",
    icon: UserCog,
  },
  {
    label: "Attendance",
    path: "/admin/attendance",
    icon: CalendarCheck2,
  },
  {
    label: "Vehicles",
    path: "/admin/vehicles",
    icon: Bike,
  },
  {
    label: "Customers",
    path: "/admin/customers",
    icon: UserRound,
  },
  {
    label: "ATMs",
    path: "/admin/atms",
    icon: Monitor,
  },
  {
    label: "Bulk ATM Assignment",
    path: "/admin/atm-assignments",
    icon: ListChecks,
  },
  {
    label: "ATM Location Requests",
    path: "/admin/location-requests",
    icon: MapPinCheck,
  },
  {
    label: "ATM Location Tasks",
    path: "/admin/location-tasks",
    icon: MapPinned,
  },
  {
    label: "Banks",
    path: "/admin/banks",
    icon: Landmark,
  },
  {
    label: "Branches",
    path: "/admin/branches",
    icon: Building2,
  },
  {
    label: "Regions",
    path: "/admin/regions",
    icon: Map,
  },
  {
    label: "Districts",
    path: "/admin/districts",
    icon: MapPinned,
  },
  {
    label: "Jobs",
    path: "/admin/jobs",
    icon: ClipboardList,
  },
  {
    label: "Item Master",
    path: "/admin/items",
    icon: Package,
  },
  {
    label: "Recurring Maintenance",
    path: "/admin/recurring-maintenance",
    icon: Repeat,
  },
  {
    label: "Audit",
    path: "/admin/amc",
    icon: CalendarCheck,
  },
  {
    label: "Complaints",
    path: "/admin/complaints",
    icon: MessageSquareWarning,
  },
];

export default function AdminSidebar({
  onNavigate,
  userType,
}: {
  onNavigate?: () => void;
  userType?: string;
}) {
  return (
    <nav className="space-y-1 p-4">
      {navItems
        .filter((item) => !item.superAdminOnly || userType === "superAdmin")
        .map((item) => {
          const Icon = item.icon;

          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === "/admin"}
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition   ${
                  isActive
                    ? "bg-gradient-to-r from-orange-600 to-orange-400 text-white font-bold"
                    : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                }`
              }
            >
              <Icon className="h-5 w-5" />
              {item.label}
            </NavLink>
          );
        })}
    </nav>
  );
}
