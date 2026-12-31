import { useState, useEffect } from "react";
import {
  DAILY_MILEAGE_QUERY_KEY,
  VEHICLES_QUERY_KEY,
} from "./hooks/useVehicles";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/features/auth/auth-context";
import { useEmployeeLanguage } from "@/features/employee-portal/i18n";
import { prepareImageForUpload } from "@/features/jobs/utils/imagePreparation";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import api from "@/lib/axios";
import { base, labels, tone, readMaintenance, type Fleet } from "./maintenance";

export function useMaintenance() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: [...VEHICLES_QUERY_KEY, "maintenance", user?._id],
    queryFn: () => readMaintenance<Fleet & { submitted: boolean }>("/mine"),
    refetchInterval: 60000,
    retry: 1,
  });
  return {
    ...query,
    locked:
      !query.data || (!query.data.submitted && query.data.vehicles.length > 0),
  };
}
const control = "block w-full rounded-md border bg-background p-2 text-sm";
export function EmployeeMaintenance({
  mode,
}: {
  mode: "auto" | "attendance" | "issue";
}) {
  const { t } = useEmployeeLanguage();
  const { data, locked, isError, refetch } = useMaintenance();
  const [closed, setClosed] = useState("");
  const [shown, setShown] = useState(false);
  const issue = mode === "issue";
  if (!data)
    return mode === "attendance" ? (
      <Button variant="outline" onClick={() => void refetch()}>
        {t(isError ? "Retry checklist" : "Loading checklist")}
      </Button>
    ) : null;
  if (!data.vehicles.length)
    return mode === "attendance" ? (
      <p>{t("No applicable bike this week")}</p>
    ) : null;
  if (!issue && !locked) return null;
  const open = mode === "auto" ? closed !== data.week : shown;
  function close() {
    setClosed(data!.week);
    setShown(false);
  }
  const title = t(
    issue ? "Report vehicle issue" : "Vehicle maintenance checklist",
  );
  return (
    <>
      {mode !== "auto" && (
        <div className="space-y-2 text-sm">
          {!issue && <p>{t("Submit this week’s checklist to check in.")}</p>}
          <Button variant="outline" onClick={() => setShown(true)}>
            {title}
          </Button>
        </div>
      )}
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!v) close();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto p-4">
          <DialogTitle>{title}</DialogTitle>
          {open && (
            <Entry
              key={data.week}
              data={data}
              issue={issue}
              close={close}
              refresh={refetch}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Entry({
  data,
  issue,
  close,
  refresh,
}: {
  data: Fleet;
  issue: boolean;
  close: () => void;
  refresh: () => Promise<unknown>;
}) {
  const { t } = useEmployeeLanguage();
  const [selected, select] = useState(data.vehicles[0].id);
  const bike = data.vehicles.find((v) => v.id === selected);
  const client = useQueryClient();
  const [token] = useState(() => (issue ? crypto.randomUUID() : ""));
  const [photo, setPhoto] = useState<File>();
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  useEffect(() => {
    const url = photo ? URL.createObjectURL(photo) : "";
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  if (!bike) return <Button onClick={close}>{t("Close")}</Button>;
  const bill =
    issue || bike.items.some((r) => !r.done && answers[r.item] === "Completed");
  return (
    <form
      className="mt-3 space-y-3 text-sm"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const form = new FormData(event.currentTarget);
        form.set("week", data.week);
        form.set("km", String(bike.km));
        form.set("token", token);
        if (bill && photo) form.set("photo", photo);
        setBusy(true);
        setError("");
        try {
          await api.post(base + (issue ? "/issue" : "/checklist"), form, {
            headers: { "Content-Type": "multipart/form-data" },
            onUploadProgress: (e) =>
              setProgress(Math.round((e.progress ?? 0) * 100)),
          });
          toast.success(t("Report submitted"));
          await Promise.all([
            refresh(),
            client.invalidateQueries({ queryKey: DAILY_MILEAGE_QUERY_KEY }),
          ]);
          close();
        } catch {
          setError(t("Could not submit. Check your answers and retry."));
          void refresh();
        } finally {
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={busy} className="space-y-3">
        <label>
          {t("Bike")}
          <select
            className={control}
            name="vehicleId"
            value={selected}
            onChange={(e) => {
              select(e.target.value);
              setPhoto(undefined);
              setAnswers({});
            }}
          >
            {data.vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.registration} · {v.km} km
              </option>
            ))}
          </select>
        </label>
        <div key={selected} className="space-y-3">
          {issue ? (
            <label>
              {t("Describe the issue")}
              <textarea
                required
                maxLength={1000}
                name="description"
                className={control}
              />
            </label>
          ) : (
            bike.items.map((r) => (
              <div key={r.item} className="border-t pt-2">
                <div className="flex flex-wrap justify-between gap-1">
                  <strong>{t(labels[r.item])}</strong>
                  <span className={tone(r.status)}>{t(r.status)}</span>
                </div>
                <p className="my-1 text-xs text-muted-foreground">
                  {t("Last service")} {r.last ?? "—"} · {t("Next due")}{" "}
                  {r.next ?? "—"}{" "}
                  {r.remaining !== null && (
                    <>
                      km · {r.remaining} {t("km remaining")}
                    </>
                  )}
                </p>
                {r.done ? (
                  <>
                    <input
                      type="hidden"
                      name={r.item}
                      value="Already completed"
                    />
                    {t("Already checked this week")}
                  </>
                ) : (
                  <select
                    required
                    aria-label={t(labels[r.item])}
                    className={control}
                    name={r.item}
                    value={answers[r.item] ?? ""}
                    onChange={(e) =>
                      setAnswers({ ...answers, [r.item]: e.target.value })
                    }
                  >
                    <option value="">{t("Choose response")}</option>
                    <option value="Completed">
                      {t("Completed / Checked")}
                    </option>
                    <option value="Pending">{t("Pending")}</option>
                    <option value="Service required">
                      {t("Service required")}
                    </option>
                    {(r.remaining ?? 0) > 0 && (
                      <option value="Not due">{t("Not due")}</option>
                    )}
                  </select>
                )}
              </div>
            ))
          )}
          <label>
            {t("Notes or pending reason (optional)")}
            <textarea className={control} maxLength={1000} name="notes" />
          </label>
          {bill && (
            <label className="block">
              {t(
                issue
                  ? "Issue photo (optional)"
                  : "One optional bill for all completed items",
              )}
              <input
                className={control}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  setPhoto(undefined);
                  setError("");
                  if (!file) return;
                  setBusy(true);
                  try {
                    const image = await prepareImageForUpload(file);
                    if (image.size > 5242880) throw Error();
                    setPhoto(image);
                  } catch {
                    setError(t("Use a valid JPEG, PNG or WebP under 5 MB."));
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </label>
          )}
          {bill && preview && (
            <>
              <img
                className="max-h-40"
                src={preview}
                alt={t("Photo preview")}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => setPhoto(undefined)}
              >
                {t("Remove photo")}
              </Button>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {busy && <progress max={100} value={progress} />}
        <div className="flex justify-between">
          <Button type="button" variant="outline" onClick={close}>
            {t("Close")}
          </Button>
          <Button type="submit">{t("Submit")}</Button>
        </div>
      </fieldset>
    </form>
  );
}
