import { Publication } from "../src/modules/customerPublications/publication.model.js";
import {
  sourceVersion,
  customerView,
} from "../src/modules/customerPublications/publication.service.js";
import Customer from "../src/modules/customers/customer.model.js";
import Job from "../src/modules/jobs/jobs.model.js";
import AMC from "../src/modules/amc/amc.model.js";
import ATM from "../src/modules/atms/atm.model.js";
import Cost from "../src/modules/jobCostReports/jobCostReport.model.js";
import Cleaning from "../src/modules/cleaningRecords/cleaningRecord.model.js";
import JobPhoto from "../src/modules/jobPhotos/jobPhotos.model.js";
import AuditPhoto from "../src/modules/amcPhotos/amcPhoto.model.js";

const when = new Date("2026-01-01T00:00:00Z");
const actor = "64b000000000000000000081";
const query = (rows) => ({
  sort() {
    return this;
  },
  session() {
    return this;
  },
  lean: async () => rows,
});
export function installPublications(
  override,
  customers,
  jobs,
  amcs,
  include = () => true,
) {
  const sources = { service: [], audit: [] },
    atms = [],
    pubs = [];
  for (const raw of [...jobs, ...amcs]) {
    const kind = raw.amcId ? "audit" : "service";
    const atm = raw.atmId?._id
      ? raw.atmId
      : { _id: "64b000000000000000000021", atmId: "ATM-21" };
    atms.push(atm);
    const source = {
      ...raw,
      atmId: atm._id,
      customerId: raw.customerId?._id ?? raw.customerId,
      completedAt: raw.completedAt ?? when,
      visitDate: raw.visitDate ?? when,
      checklist: raw.checklist?.length
        ? raw.checklist
        : [{ item: "Door", response: "Good" }],
      checklistCompleted: true,
      gpsValidated: true,
    };
    sources[kind].push(source);
    if (!include(raw) || !source.customerId) continue;
    const snapshot = customerView(kind, {
      ...source,
      atmId: atm,
      noBill: true,
      description: "Reviewed work",
    });
    pubs.push({
      _id: kind + ":" + raw._id,
      kind,
      sourceId: raw._id,
      customerId: source.customerId,
      atmId: atm._id,
      state: "PUBLISHED",
      revision: 2,
      publishedRevision: 2,
      publishedAt: when,
      publishedBy: actor,
      review: {
        reviewedBy: actor,
        reviewedAt: when,
        reason: "Included in contract",
        sourceVersion: sourceVersion({ source, photos: [] }),
        snapshot,
      },
    });
  }
  override(Publication, "find", (q) =>
    query(
      pubs.filter(
        (p) =>
          p.customerId === q.customerId &&
          q.kind === p.kind &&
          (!q.sourceId || p.sourceId === q.sourceId) &&
          p.state === q.state,
      ),
    ),
  );
  for (const [model, rows] of [
    [Job, sources.service],
    [AMC, sources.audit],
    [ATM, atms],
    [Customer, customers],
    [Cost, []],
    [Cleaning, []],
    [JobPhoto, []],
    [AuditPhoto, []],
  ]) {
    const original = model.find;
    override(model, "find", function (q, ...args) {
      const ids = (q._id ?? q.jobId ?? q.amcId ?? q.recurringJobId)?.$in;
      if (!ids) return original.call(this, q, ...args);
      return query(
        rows.filter(
          (r) =>
            ids.includes(r._id) &&
            (!q.customerId || q.customerId === r.customerId),
        ),
      );
    });
  }
  return { pubs, sources };
}
