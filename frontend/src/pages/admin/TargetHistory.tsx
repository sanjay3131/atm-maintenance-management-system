import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useJobs } from "@/features/jobs/hooks/useJobs";
import { getJobs } from "@/features/jobs/services/jobs.service";
import type { Job, JobsQueryParams, JobStatus } from "@/features/jobs/types/job.types";

const columns = ["Job ID","Title","Work type","Employee","Priority","Status","Created","Scheduled","Completed"];
const date = (value?: string | null) => value ? new Date(value).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"}) : "—";
function cells(job: Job) {
  const user = job.assignedEmployeeId;
  return [job.jobId,job.title,job.recurringMaintenance?.maintenanceType ?? job.workType,
    user && typeof user === "object" ? [user.firstName,user.lastName].filter(Boolean).join(" ") : user ? "Assigned" : "Unassigned",
    job.priority,job.status,date(job.createdAt),date(job.recurringMaintenance?.scheduledDate),date(job.completedAt)];
}

function row(values:string[]) {
  return "<Row>"+values.map(value => {
    const text = String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
    return '<Cell><Data ss:Type="String">'+text+'</Data></Cell>';
  }).join("")+"</Row>";
}

async function sheet(name:string,label:string,params:JobsQueryParams) {
  let result = '<Worksheet ss:Name="'+name+'"><Table>'+row([label])+row(columns);
  let page = 1;
  while (true) {
    const data = await getJobs({...params,page,limit:50});
    result += data.jobs.map(job=>row(cells(job))).join("");
    if (page >= data.pagination.totalPages) break;
    page++;
  }
  return result+"</Table></Worksheet>";
}

type Props = {id:string; kind:"ATM"|"BRANCH"; label:string};
export default function TargetHistory({id,kind,label}:Props) {
  const [page,setPage] = useState(1);
  const [recurring,setRecurring] = useState(false);
  const [search,setSearch] = useState("");
  const [from,setFrom] = useState("");
  const [to,setTo] = useState("");
  const [status,setStatus] = useState<JobStatus|"">("");
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  const invalid = Boolean(from && to && from > to);
  const params: JobsQueryParams = {
    page,limit:15,targetType:kind,
    ...(kind==="ATM" ? {atmId:id,historyKind:recurring ? "recurring" as const : "regular" as const} : {branchId:id}),
    search:search.trim() || undefined,status:status || undefined,
    fromDate:from ? from+"T00:00:00+05:30" : undefined,
    toDate:to ? to+"T23:59:59.999+05:30" : undefined,
  };
  const query = useJobs(params,!invalid);
  async function download(both:boolean) {
    setBusy(true);
    setFailed(false);
    try {
      let xml = '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">';
      if (!recurring || both) xml += await sheet("Jobs",label,{...params,historyKind:kind==="ATM"?"regular":undefined});
      if (recurring || both) xml += await sheet("Recurring",label,{...params,historyKind:"recurring"});
      const link = document.createElement("a");
      link.href=URL.createObjectURL(new Blob([xml+"</Workbook>"],{type:"application/vnd.ms-excel"}));
      link.download=label.replace(/[^a-zA-Z0-9_-]+/g,"-")+"-history.xml";
      link.click();
      window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    } catch {setFailed(true)} finally {setBusy(false)}
  }
  const pages = query.data?.pagination.totalPages ?? 0;
  return <section className="min-w-0 space-y-4 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center gap-2">
      {kind==="ATM" ? [false,true].map(value=><Button key={String(value)} variant={value===recurring?"default":"outline"} aria-pressed={value===recurring} onClick={()=>{setRecurring(value);setPage(1)}}>{value?"Recurring maintenance":"Job history"}</Button>) : <h2 className="font-semibold">Job history</h2>}
      <div className="ml-auto flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy || invalid} onClick={()=>download(false)}>Excel XML</Button>
        {kind==="ATM" && <Button variant="outline" disabled={busy || invalid} onClick={()=>download(true)}>Download both</Button>}
      </div>
    </div>
    <div className="flex flex-wrap gap-3 text-sm [&_input]:rounded-md [&_input]:border [&_input]:bg-background [&_input]:p-2">
      <input type="search" aria-label="Search history" placeholder="Job ID or title" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} />
      <select className="rounded-md border bg-background p-2" aria-label="Job status" value={status} onChange={e=>{setStatus(e.target.value as JobStatus|"");setPage(1)}}>
        <option value="">All statuses</option>
        {["PENDING","ASSIGNED","ACCEPTED","IN_PROGRESS","ON_HOLD","COMPLETED","VERIFIED","APPROVED","CLOSED","REJECTED","CANCELLED"].map(value=><option key={value} value={value}>{value.replaceAll("_"," ")}</option>)}
      </select>
      <label>Created from <input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1)}} /></label>
      <label>To <input type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1)}} /></label>
    </div>
    {failed && <p role="alert">Download failed. Please retry.</p>}
    {invalid ? <p role="alert">Check the date range.</p> : query.isError ? <p role="alert">History unavailable.</p> : !query.data ? <p>Loading history…</p> : !query.data.jobs.length ? <p>No matching jobs</p> : <>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted"><tr>{columns.map(col=><th className="p-3" key={col}>{col}</th>)}</tr></thead>
          <tbody>{query.data.jobs.map(job=><tr className="border-b" key={job._id}>{cells(job).map((value,i)=><td key={columns[i]} className="p-3">{i===0?<Link className="text-primary underline" to={`/admin/jobs/${job._id}`}>{value}</Link>:value}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <div className="flex items-center justify-end gap-3 text-sm">
        <Button variant="outline" disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</Button>
        {page} / {pages}
        <Button variant="outline" disabled={page>=pages} onClick={()=>setPage(page+1)}>Next</Button>
      </div>
    </>}
  </section>;
}
