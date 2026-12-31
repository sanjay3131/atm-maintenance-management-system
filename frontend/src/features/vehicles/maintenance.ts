import api from "@/lib/axios";
export const base = "/vehicles/maintenance";
export const labels = {
  filter: "Oil filter replacement",
  clutch: "Clutch check",
  brake: "Brake check",
  chain: "Chain check",
  lubrication: "Chain lubrication",
  adjustment: "Chain adjustment",
  pressure: "Tyre air pressure check",
} as const;
export type Item = keyof typeof labels;
export type Row = {
  item: Item;
  interval: number | null;
  last?: string | number;
  next: string | number | null;
  remaining: number | null;
  status:
    | "Pending"
    | "Up to date"
    | "Due"
    | "Overdue"
    | "Not configured"
    | "Review required";
  done: boolean;
};
export type Bike = {
  id: string;
  registration: string;
  km: number;
  primary?: string;
  items: Row[];
};
export type Fleet = {
  week: string;
  vehicles: Bike[];
  intervals: Record<string, number | null>;
};
export const readMaintenance = async <T>(path: string) =>
  (await api.get<T>(base + path)).data;
export const tone = (s: string) =>
  [
    "Overdue",
    "Review required",
    "Service required",
    "Open",
    "Attention",
  ].includes(s)
    ? "text-red-700 dark:text-red-400"
    : ["Pending", "Due", "In progress"].includes(s)
      ? "text-amber-700 dark:text-amber-400"
      : ["Up to date", "Completed", "Resolved"].includes(s)
        ? "text-green-700 dark:text-green-400"
        : "text-muted-foreground";
