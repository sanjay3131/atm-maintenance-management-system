export type ATMLocationRequestStatus = "PENDING" | "APPROVED" | "REJECTED";
export type ATMLocationRequestSource = "GPS" | "MANUAL";
export type LocationRequestTargetType = "ATM" | "BRANCH";

export interface ATMLocationRequestATM {
  _id?: string;
  atmId?: string;
  clientAtmId?: string | null;
  locationName?: string;
  address?: string;
  districtId?: { _id?: string; districtName?: string } | string | null;
  regionId?: { _id?: string; name?: string } | string | null;
  location?: { coordinates?: number[] } | null;
  locationConfigured?: boolean;
  locationRequestReopenedAt?: string | null;
  locationRequestWindowOpen?: boolean;
}

export interface ATMLocationRequestPerson {
  _id?: string;
  firstName?: string;
  lastName?: string;
  userType?: string;
  employeeCode?: string;
}

export interface OfficialLocationSnapshot {
  locationConfigured: boolean;
  coordinates: number[] | null;
  locationCapturedAt: string | null;
  locationCapturedBy: string | null;
  locationWorkflowRevision?: number | null;
}

export interface ATMLocationRequest {
  _id: string;
  targetType?: LocationRequestTargetType;
  atmId?: string | ATMLocationRequestATM | null;
  branchId?: string | ATMLocationRequestBranch | null;
  requestType: "INITIAL_CONFIGURATION" | "LOCATION_CHANGE";
  requestedBy: string | ATMLocationRequestPerson;
  requesterRole: "employee" | "admin" | "superAdmin";
  requesterEmployeeId: string | ATMLocationRequestPerson | null;
  locationTaskId?: string | null;
  jobId?: string | { _id: string; jobId?: string; title?: string; status?: string } | null;
  amcId: string | null;
  proposedLatitude: number;
  proposedLongitude: number;
  accuracy: number | null;
  capturedAt?: string | null;
  inputSource: ATMLocationRequestSource;
  submittedAt: string;
  officialLocationSnapshot: OfficialLocationSnapshot;
  status: ATMLocationRequestStatus;
  reviewedBy: string | ATMLocationRequestPerson | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ATMLocationRequestBranch {
  _id?: string;
  branchCode?: string;
  branchName?: string;
  address?: string;
  city?: string;
  locationConfigured?: boolean;
  location?: { coordinates?: number[] } | null;
  locationAccuracy?: number | null;
  bankId?: { bankName?: string; bankCode?: string } | string | null;
  regionId?: { name?: string } | string | null;
  districtId?: { districtName?: string } | string | null;
}

export interface ATMLocationRequestListResponse {
  requests: ATMLocationRequest[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface SubmitATMLocationRequestPayload {
  targetType?: LocationRequestTargetType;
  atmId?: string;
  branchId?: string;
  jobId?: string;
  locationTaskId?: string;
  latitude: number;
  longitude: number;
  accuracy?: number;
  capturedAt?: string;
  inputSource: ATMLocationRequestSource;
  amcId?: string;
}
