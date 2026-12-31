import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import api from "@/lib/axios";
import {
  base,
  readMaintenance,
  labels,
  tone,
  type Fleet,
  type Item,
} from "./maintenance";
type Report = {
  _id: string;
  vehicleId: string;
  reporter: string;
  date: string;
  createdAt: string;
  km: number;
  notes: string;
  mime?: string;
  description?: string;
  status?: string;
  answers: { item: Item; response: string }[];
};
type Dashboard = Fleet & {
  issues: Report[];
  pending: string[];
  submissions: Report[];
};
const table = "w-full text-left text-sm [&_td]:p-2 [&_th]:p-2 [&_tr]:border-b";
function useSave() {
  const client = useQueryClient();
  return async (path: string, body: unknown) => {
    try {
      await api.patch(base + path, body);
      await client.invalidateQueries({
        queryKey: ["vehicles", "fleet-maintenance"],
      });
      toast.success("Maintenance updated");
    } catch {
      toast.error("Update failed. Check values and retry.");
    }
  };
}
function Photo({ report }: { report: Report }) {
  const [loading, setLoading] = useState(false);
  if (!report.mime) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={loading}
      onClick={async () => {
        const win = window.open("", "_blank");
        if (!win) return toast.error("Allow pop-ups to view photos");
        win.opener = null;
        setLoading(true);
        try {
          const { data } = await api.get<Blob>(base + "/photo/" + report._id, {
            responseType: "blob",
          });
          const url = URL.createObjectURL(data);
          const link = win.document.createElement("a");
          link.href = url;
          link.download =
            "maintenance-" + report.date + "." + report.mime?.split("/")[1];
          link.textContent = "Download photo";
          const image = win.document.createElement("img");
          image.src = url;
          image.style.cssText = "display:block;max-width:100%";
          win.document.body.append(link, image);
          win.addEventListener("pagehide", () => URL.revokeObjectURL(url));
        } catch {
          win.close();
          toast.error("Unable to load photo");
        } finally {
          setLoading(false);
        }
      }}
    >
      {report.status ? "Issue photo" : "View bill"}
    </Button>
  );
}
function Issue({ report: r }: { report: Report }) {
  const save = useSave();
  return (
    <div className="space-y-1 break-words">
      <p>{r.description}</p>
      <select
        className={"rounded border bg-background p-1 " + tone(r.status!)}
        aria-label="Issue status"
        value={r.status}
        onChange={(e) =>
          void save("/issues/" + r._id, { status: e.target.value })
        }
      >
        {["Open", "In progress", "Resolved"].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </div>
  );
}
export function AdminMaintenance() {
  const [search, setSearch] = useState("");
  const save = useSave();
  const { data: d, isError } = useQuery({
    queryKey: ["vehicles", "fleet-maintenance", "dashboard"],
    queryFn: () => readMaintenance<Dashboard>("/dashboard"),
    refetchInterval: 60000,
  });
  if (!d)
    return (
      <p role="status">
        {isError ? "Unable to load maintenance" : "Loading maintenance…"}
      </p>
    );
  const rows = d.vehicles.map((v) => {
    const km = v.items
      .filter((i) => i.remaining !== null)
      .sort((a, b) => a.remaining! - b.remaining!);
    const weekly = v.items.some((i) => i.status === "Pending");
    const overdue = km.some((i) => i.status === "Overdue");
    const alerts = d.submissions
      .filter((s) => s.vehicleId === v.id)
      .flatMap((s) => s.answers)
      .filter(
        (a) =>
          ["Pending", "Service required"].includes(a.response) &&
          !v.items.some((i) => i.item === a.item && i.done),
      );
    const attention =
      overdue ||
      v.items.some((i) => i.status === "Review required") ||
      d.issues.some((i) => i.vehicleId === v.id) ||
      alerts.some((a) => a.response === "Service required");
    const due = [
      ...new Set([
        ...v.items
          .filter((i) =>
            ["Due", "Pending", "Overdue", "Review required"].includes(i.status),
          )
          .map((i) => labels[i.item]),
        ...alerts.map((a) => labels[a.item]),
      ]),
    ];
    const status = attention
      ? "Attention"
      : due.length
        ? "Due"
        : v.items.some((i) => i.status === "Not configured")
          ? "Not configured"
          : "Up to date";
    return { ...v, weekly, overdue, due, status, next: km[0] };
  });
  return (
    <Card className="min-w-0 gap-4 p-4">
      <h2 className="font-semibold">Fleet maintenance · Week of {d.week}</h2>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {Object.entries({
          "Active bikes": rows.length,
          "Maintenance due": rows.filter((v) => v.due.length).length,
          "Mileage overdue": rows.filter((v) => v.overdue).length,
          "Weekly pending": rows.filter((v) => v.weekly).length,
          Submitted: d.submissions.length,
          "Awaiting submission": d.pending.length,
          "Open issues": d.issues.length,
        }).map(([k, n]) => (
          <span key={k}>
            {k} <b>{n}</b>
          </span>
        ))}
      </div>
      <details>
        <summary className="cursor-pointer">Employee checklists</summary>
        <p className="my-2 text-sm">
          Pending · {d.pending.join(", ") || "None"}
        </p>
        {d.submissions.map((s) => (
          <Link
            className="block text-sm underline"
            key={s._id}
            to={"/admin/vehicles/" + s.vehicleId}
          >
            {s.reporter} · Submitted
          </Link>
        ))}
      </details>
      <details>
        <summary className="cursor-pointer">Mileage intervals (km)</summary>
        <form
          key={JSON.stringify(d.intervals)}
          className="mt-2 flex flex-wrap items-end gap-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void save(
              "/policy",
              Object.fromEntries(
                Array.from(new FormData(e.currentTarget), ([k, n]) => [
                  k,
                  n ? Number(n) : null,
                ]),
              ),
            );
          }}
        >
          {Object.entries(d.intervals).map(([k, n]) => (
            <label key={k}>
              {labels[k as Item]}
              <input
                className="block rounded-md border bg-background p-2 text-sm"
                type="number"
                name={k}
                min={1}
                max={10000000}
                defaultValue={n ?? ""}
                placeholder="Not configured"
              />
            </label>
          ))}
          <Button type="submit">Save intervals</Button>
        </form>
      </details>
      <input
        className="block rounded-md border bg-background p-2 text-sm"
        placeholder="Search registration or employee"
        aria-label="Search maintenance"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="overflow-auto max-h-96">
        <table className={table}>
          <thead>
            <tr>
              {[
                "Bike",
                "Primary employee",
                "Km",
                "Due items",
                "Next km",
                "Km left",
                "Weekly",
                "Status",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((v) =>
                (v.registration + " " + (v.primary ?? ""))
                  .toLowerCase()
                  .includes(search.trim().toLowerCase()),
              )
              .map((v) => (
                <tr key={v.id}>
                  <td>
                    <Link
                      className="font-medium underline"
                      to={"/admin/vehicles/" + v.id}
                    >
                      {v.registration}
                    </Link>
                  </td>
                  <td>{v.primary ?? "—"}</td>
                  <td>{v.km}</td>
                  <td className="min-w-52">{v.due.join(", ") || "—"}</td>
                  <td>{v.next?.next ?? "—"}</td>
                  <td>{v.next?.remaining ?? "—"}</td>
                  <td className={tone(v.weekly ? "Pending" : "Completed")}>
                    {v.weekly ? "Pending" : "Completed"}
                  </td>
                  <td className={tone(v.status)}>{v.status}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!!d.issues.length && (
        <details>
          <summary className="cursor-pointer">
            Open and in-progress issues
          </summary>
          {d.issues.map((r) => (
            <div key={r._id} className="border-b py-2 text-sm">
              <Link className="underline" to={"/admin/vehicles/" + r.vehicleId}>
                {rows.find((v) => v.id === r.vehicleId)?.registration ??
                  r.vehicleId}{" "}
                · {r.reporter} · {r.date}
              </Link>
              <Issue report={r} />
              {r.notes} <Photo report={r} />
            </div>
          ))}
        </details>
      )}
    </Card>
  );
}
export function MaintenanceHistory({ id }: { id: string }) {
  const { data, isError } = useQuery({
    queryKey: ["vehicles", "fleet-maintenance", id],
    queryFn: () =>
      readMaintenance<Fleet & { reports: Report[] }>("/history/" + id),
  });
  if (!data)
    return (
      <p>{isError ? "Unable to load maintenance" : "Loading maintenance…"}</p>
    );
  return (
    <Card className="min-w-0 gap-3 p-4">
      <h2 className="font-semibold">Upcoming maintenance</h2>
      <div className="overflow-auto">
        <table className={table}>
          <thead>
            <tr>
              {[
                "Item",
                "Last date / km",
                "Interval",
                "Next date / km",
                "Km left",
                "Status",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.vehicles[0].items.map((r) => (
              <tr key={r.item}>
                <td>{labels[r.item]}</td>
                <td>{r.last ?? "—"}</td>
                <td>
                  {r.interval
                    ? r.interval + " km"
                    : typeof r.next === "string"
                      ? "Weekly"
                      : "—"}
                </td>
                <td>{r.next ?? "—"}</td>
                <td>{r.remaining ?? "—"}</td>
                <td className={tone(r.status)}>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="font-semibold">Maintenance history and reported issues</h2>
      {!data.reports.length ? (
        <p className="text-sm">No checklists or issues recorded.</p>
      ) : (
        <div className="max-h-96 overflow-auto">
          <table className={table}>
            <thead>
              <tr>
                {[
                  "Date",
                  "Km",
                  "Reporter",
                  "Work / response",
                  "Status",
                  "Notes",
                  "Photo",
                  "Recorded (IST)",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.reports.flatMap((r) =>
                (r.status ? [null] : r.answers).map((a) => (
                  <tr key={r._id + a?.item}>
                    <td>{r.date}</td>
                    <td>{r.km}</td>
                    <td>{r.reporter}</td>
                    <td>
                      {a
                        ? (a.response === "Completed"
                            ? "Service · "
                            : "Checklist · ") + labels[a.item]
                        : "Vehicle issue"}
                    </td>
                    <td className={tone(a?.response ?? "")}>
                      {a?.response ?? <Issue report={r} />}
                    </td>
                    <td className="max-w-60 break-words">{r.notes}</td>
                    <td>
                      {(!a || a.response === "Completed") && (
                        <Photo report={r} />
                      )}
                    </td>
                    <td>
                      {new Date(r.createdAt).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })}
                    </td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
