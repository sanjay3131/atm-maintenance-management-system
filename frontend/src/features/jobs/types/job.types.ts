export type JobStatus =
  | "PENDING"
  | "ASSIGNED"
  | "ACCEPTED"
  | "IN_PROGRESS"
  | "ON_HOLD"
  | "COMPLETED"
  | "VERIFIED"
  | "APPROVED"
  | "CLOSED"
  | "REJECTED"
  | "CANCELLED";

export type JobPriority = "low" | "medium" | "high" | "critical";

export const JOB_WORK_TYPES = [
  "carpentry",
  "electrical",
  "plumbing",
  "shifting",
  "service",
  "installation",
  "maintenance",
  "repair",
  "free_of_cost",
  "renovation",
  "dismantling",
  "event",
  "ac",
] as const;
export const LEGACY_JOB_WORK_TYPES = ["inspection", "emergency"] as const;

export type SelectableJobWorkType = (typeof JOB_WORK_TYPES)[number];
export const AC_SUB_TYPES = ["amc", "town_call", "installation"] as const;
export type AcSubType = (typeof AC_SUB_TYPES)[number];

export type JobWorkType =
  | (typeof LEGACY_JOB_WORK_TYPES)[number]
  | SelectableJobWorkType;

export interface JobATM {
  _id: string;
  atmId?: string;
  clientAtmId?: string | null;
  locationName?: string;
  address?: string;
  bank?: string;
  districtId?: string;
  regionId?: string;
  assignedEmployeeId?: Array<string | JobUser | null>;
  locationConfigured?: boolean;
  locationRequestApproved?: boolean;
  locationRequestWindowOpen?: boolean;
  location?: {
    type?: "Point";
    coordinates?: [number, number];
  };
}

export interface JobBranch {
  _id: string;
  branchCode?: string;
  branchName?: string;
  address?: string;
  city?: string;
  bankId?: string;
  regionId?: string;
  districtId?: string;
  locationConfigured?: boolean;
  location?: {
    type?: "Point";
    coordinates?: [number, number];
  };
}

export interface JobBranchSnapshot {
  branchId: string;
  branchCode: string;
  branchName: string;
  address: string;
  city: string;
  bankId: string;
  bankName: string;
  regionId?: string;
  regionName?: string;
  districtId?: string;
  districtName?: string;
  locationConfigured: boolean;
  location?: {
    type: "Point";
    coordinates: [number, number];
  };
  locationCapturedAt?: string;
  locationAccuracy?: number;
  capturedAt: string;
}

export interface JobUser {
  avatar?: { url?: string | null } | null;
  _id: string;
  firstName?: string;
  lastName?: string;
  phoneNumber?: string;
  employeeCode?: string;
}

export interface JobComplaint {
  _id: string;
  complaintNumber?: string;
  title?: string;
  description?: string;
  reportedBy?: string;
  reportedVia?: string;
  priority?: string;
  status?: string;
  reportedAt?: string;
}

export interface JobCustomer {
  _id: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  bankName?: string;
}

export interface JobPhoto {
  _id: string;
  url?: string | null;
  thumbnailUrl?: string | null;
  photoType?: "before" | "after" | "other";
  uploadedAt?: string;
}

export interface JobMaterialItem {
  _id: string;
  itemName: string;
  unit: string;
}

export interface JobMaterialUsage {
  _id: string;
  itemNameSnapshot: string;
  quantity: number;
  unitSnapshot: string;
  createdAt?: string;
}

export interface AdditionalWorker {
  _id: string;
  workerType: string;
  quantity: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminJobMaterialUsage extends JobMaterialUsage {
  unitCostSnapshot: number;
  lineCostSnapshot: number;
  correctionReason?: string;
}

export interface RecurringMaintenanceJobMetadata {
  source: "RECURRING";
  planId: string;
  maintenanceType: "DAILY_CLEANING" | "WEEKLY_MOPPING";
  occurrenceKey: string;
  scheduledDate: string;
  dueAt: string;
}

export interface JobReassignment {
  fromEmployee?: JobUser | string | null;
  toEmployee?: JobUser | string | null;
  reason?: string;
  reassignedAt?: string;
  reassignedBy?: JobUser | string | null;
}

export interface EmployeeGpsAtCompletion {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  timestamp?: string;
}

export type JobHistoryAction =
  | "created"
  | "assigned"
  | "status_changed"
  | "admin_completed_without_photos"
  | "photo_uploaded"
  | "gps_validated"
  | "reassigned"
  | "verified"
  | "approved"
  | "rejected"
  | "closed"
  | "cancelled"
  | "note_added"
  | "additional_worker_added"
  | "additional_worker_updated"
  | "additional_worker_removed";

export interface JobHistoryActor {
  _id: string;
  firstName?: string;
  lastName?: string;
  userType?: string;
}

export interface JobHistoryEntry {
  _id: string;
  jobId: string;
  action: JobHistoryAction;
  fromStatus?: string;
  toStatus?: string;
  performedBy?: JobHistoryActor | null;
  performedAt: string;
  details?: unknown;
  ipAddress?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Job {
  _id: string;
  jobId: string;
  jobNumber?: string;
  title: string;
  description?: string;
  targetType?: "ATM" | "BRANCH";
  atmId?: JobATM | string | null;
  branchId?: JobBranch | string | null;
  branchSnapshot?: JobBranchSnapshot;
  complaintId?: JobComplaint | string | null;
  customerId?: JobCustomer | string | null;
  assignedEmployeeId?: JobUser | string | null;
  assignedBy?: string | JobUser | null;
  workType: JobWorkType;
  acSubType?: AcSubType;
  priority: JobPriority;
  status: JobStatus;
  __v?: number;
  recurringMaintenance?: RecurringMaintenanceJobMetadata;
  createdAt: string;
  assignedAt?: string | null;
  acceptedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  completionMethod?: "EMPLOYEE_EVIDENCE" | "ADMIN_WITHOUT_PHOTOS";
  completionNotes?: string;
  verifiedAt?: string | null;
  approvedAt?: string | null;
  closedAt?: string | null;
  rejectedAt?: string | null;
  cancelledAt?: string | null;
  cancelledBy?: JobUser | string | null;
  cancellationReason?: string;
  employeeGpsAtCompletion?: EmployeeGpsAtCompletion;
  gpsDistance?: number;
  gpsValidated?: boolean;
  updatedAt?: string;
  employeeRemarks?: string;
  adminRemarks?: string;
  rejectionReason?: string;
  isReassigned?: boolean;
  reassignmentReason?: string;
  previousJobId?: string | null;
  reassignmentHistory?: JobReassignment[];
  createdBy?: JobUser | string | null;
  updatedBy?: JobUser | string | null;
  beforePhotos?: Array<JobPhoto | null>;
  afterPhotos?: Array<JobPhoto | null>;
  additionalWorkers?: AdditionalWorker[];
}

export interface JobsPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface JobsListResponse {
  jobs: Job[];
  pagination: JobsPagination;
  statusCounts?: Partial<Record<JobStatus, number>>;
}

export interface MyJobsListResponse {
  jobs: Job[];
  statusCounts: Partial<Record<JobStatus, number>>;
  pagination: JobsPagination;
}

export interface MyJobsQueryParams {
  page: number;
  limit: number;
  status?: JobStatus;
}

export type JobPerformancePeriod = "week" | "month" | "year";

export interface MyJobPerformance {
  currentAssignedJobs: {
    total: number;
    byStatus: Record<JobStatus, number>;
  };
  completion: {
    completedEventCount: number;
    range: {
      fromDate: string;
      toDate: string;
      timezone: string;
    };
  };
  averageCurrentAttemptCompletionHours: number | null;
  averageCurrentAttemptJobCount: number;
  eligibleAssignedJobCount: number;
  completedJobCount: number;
  lastSevenDays: {
    fromDate: string;
    toDate: string;
    timezone: string;
    days: Array<{
      date: string;
      assigned: number;
      completed: number;
    }>;
  };
}

interface CreateJobDataFields {
  title: string;
  description?: string;
  workType?: SelectableJobWorkType;
  acSubType?: AcSubType;
  priority?: JobPriority;
}

export type CreateJobData =
  | (CreateJobDataFields & {
      targetType: "ATM";
      atmId: string;
      branchId?: never;
      complaintId?: string;
      customerId?: string;
    })
  | (CreateJobDataFields & {
      targetType: "BRANCH";
      branchId: string;
      atmId?: never;
      complaintId?: string;
      customerId?: never;
    });

export interface UpdateJobData {
  title: string;
  description?: string;
  workType: JobWorkType;
  acSubType?: AcSubType;
  priority: JobPriority;
}

export interface AssignJobData {
  employeeId: string;
}

export interface CancelJobData {
  reason: string;
}

export interface VerifyJobData {
  action: "verify" | "reject";
  remarks?: string;
}

export interface ApproveJobData {
  action: "approve" | "reject";
  remarks?: string;
}

export interface JobsQueryParams {
  atmId?: string;
  branchId?: string;
  fromDate?: string;
  toDate?: string;
  historyKind?: "regular" | "recurring";
  targetType?: "ATM" | "BRANCH";
  page: number;
  limit: number;
  employeeId?: string;
  customerId?: string;
  bankId?: string;
  districtId?: string;
  regionId?: string;
  search?: string;
  status?: JobStatus;
  priority?: JobPriority;
  workType?: JobWorkType;
}
