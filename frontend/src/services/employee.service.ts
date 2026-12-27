import api from "@/lib/axios";
import type { ATM } from "@/features/atms/types/atm.types";

export interface EmployeeDistrictReference {
  _id: string;
  districtName?: string;
}

export interface EmployeeRegionReference {
  _id: string;
  name?: string;
}

export interface EmployeeATMReference {
  _id: string;
  atmId?: string;
  clientAtmId?: string | null;
}

export interface EmployeeSupervisorReference {
  _id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  userType?: string;
}

export type EmployeeBloodGroup =
  | "A+"
  | "A-"
  | "B+"
  | "B-"
  | "AB+"
  | "AB-"
  | "O+"
  | "O-";

export interface EmployeePersonalDetails {
  dateOfBirth?: string | null;
  bloodGroup?: EmployeeBloodGroup | null;
  emergencyContactNumber?: string | null;
  familyContactNumber?: string | null;
}

export interface EmployeeInsuranceDetails {
  insuranceCompany?: string | null;
  policyNumber?: string | null;
  sumInsured?: number | null;
  premiumAmount?: number | null;
  policyFromDate?: string | null;
  policyToDate?: string | null;
  policyLastDate?: string | null;
}

export interface Employee {
  _id: string;
  employeeCode: string;
  designation: string;
  department: string;
  joiningDate: string;
  employmentType: "full-time" | "part-time" | "contract";
  status: "active" | "inactive" | "on_leave" | "resigned";

  userId: {
    _id: string;
    firstName: string;
    lastName?: string;
    email: string;
    phoneNumber?: string;
    userType: string;
    status?: string;
    avatar?: {
      url?: string | null;
      publicId?: string | null;
    } | null;
  };

  districtIds: string[];
  assignedAtmIds: string[];
  regionIds: string[];
  districts?: Array<EmployeeDistrictReference | null>;
  regions?: Array<EmployeeRegionReference | null>;
  assignedAtms?: Array<EmployeeATMReference | null>;

  supervisorId?: string | null;
  supervisor?: EmployeeSupervisorReference | null;
  salary?: number;
  personalDetails?: EmployeePersonalDetails | null;
  insuranceDetails?: EmployeeInsuranceDetails | null;

  createdAt: string;
  updatedAt: string;
}

export interface EmployeeOption {
  _id: string;
  employeeCode: string | null;
  firstName: string | null;
  lastName: string | null;
  avatarUrl: string | null;
}

export interface EmployeeOptionsResponse {
  employees: EmployeeOption[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface MyEmployeeProfile {
  employeeCode?: string;
  designation?: string;
  department?: string;
  joiningDate?: string;
  employmentType?: "full-time" | "part-time" | "contract";
  status?: "active" | "inactive" | "on_leave" | "resigned";
  user?: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phoneNumber?: string;
    avatar?: string | null;
  } | null;
  districts: Array<{
    districtName: string;
    pinCode: string;
    state?: string;
  }>;
  regions: Array<{
    name: string;
    code?: string;
    bank: {
      bankName: string;
      bankCode?: string;
    } | null;
  }>;
  assignedAtms: Array<{
    atmId: string;
    clientAtmId?: string | null;
    locationName?: string;
    status: string;
    district: {
      districtName: string;
      pinCode: string;
      state?: string;
    } | null;
    region: {
      name: string;
      code?: string;
    } | null;
  }>;
}

export interface DistrictEmployee {
  _id: string;
  employeeCode: string;
  designation: string;
  department: string;
  joiningDate: string;
  employmentType: "full-time" | "part-time" | "contract";
  status: "active" | "inactive" | "on_leave" | "resigned";
  userId?: {
    _id: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    phoneNumber?: string;
    userType?: string;
    status?: string;
  } | null;
  supervisorId?: string | null;
  salary?: number;
  createdAt: string;
  updatedAt: string;
  linkedATMCount: number;
}

export interface ScopedEmployeesResponse {
  employees: DistrictEmployee[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: {
    total: number;
    statusCounts: Partial<Record<DistrictEmployee["status"], number>>;
  };
}

export interface CreateEmployeePayload {
  userId: string;
  designation: string;
  department: string;
  joiningDate: string;
  employmentType: "full-time" | "part-time" | "contract";
  districtIds: string[];
  assignedAtmIds?: string[];
  regionIds?: string[];
  supervisorId?: string | null;
  salary?: number;
  personalDetails?: EmployeePersonalDetails | null;
  insuranceDetails?: EmployeeInsuranceDetails | null;
}

export interface UpdateEmployeePayload {
  designation?: string;
  department?: string;
  joiningDate?: string;
  employmentType?: "full-time" | "part-time" | "contract";
  districtIds?: string[];
  assignedAtmIds?: string[];
  regionIds?: string[];
  status?: "active" | "inactive" | "on_leave" | "resigned";
  salary?: number;
  supervisorId?: string | null;
  personalDetails?: EmployeePersonalDetails | null;
  insuranceDetails?: EmployeeInsuranceDetails | null;
}

export interface EmployeeAssignedATMsResponse {
  atms: ATM[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export type EmployeeWorkHistoryCategory = "jobs" | "recurringMaintenance";

export interface EmployeeJobActivity {
  _id: string;
  jobId: string;
  title: string;
  targetType: "ATM" | "BRANCH";
  targetId: string | null;
  clientAtmId: string | null;
  locationName: string | null;
  natureOfWork: string | null;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  activityDate: string;
}

export interface EmployeeRecurringActivity {
  _id: string;
  planId: string | null;
  occurrenceKey: string;
  maintenanceType: "DAILY_CLEANING" | "WEEKLY_MOPPING";
  atmId: string | null;
  clientAtmId: string | null;
  locationName: string | null;
  scheduledDate: string | null;
  actualCleaningDate: string | null;
  recordedAt: string | null;
  status: string;
  cleanerType: "INTERNAL" | "OUTSOURCED" | null;
  outsourcedCleanerName: string | null;
  detailPath: string | null;
}

export type EmployeeWorkActivity =
  | EmployeeJobActivity
  | EmployeeRecurringActivity;

export interface EmployeeWorkHistoryResponse {
  category: EmployeeWorkHistoryCategory;
  date: string;
  items: EmployeeWorkActivity[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const getEmployees = async (): Promise<Employee[]> => {
  const response = await api.get("/employees");

  return response.data.data;
};

export const getEmployeeOptions = async (
  search: string,
  page = 1,
  signal?: AbortSignal,
  activeOnly = false,
): Promise<EmployeeOptionsResponse> => {
  const response = await api.get<{ data: EmployeeOptionsResponse }>(
    "/employees/options",
    {
      params: { search, page, limit: 20, ...(activeOnly ? { activeOnly: "true" } : {}) },
      signal,
    },
  );
  return response.data.data;
};

export const getDistrictEmployees = async (
  districtId: string,
  page: number,
  limit: number,
): Promise<ScopedEmployeesResponse> => {
  const response = await api.get<{ data: ScopedEmployeesResponse }>(
    "/employees",
    { params: { districtId, page, limit } },
  );
  return response.data.data;
};

export const getRegionEmployees = async (
  regionId: string,
  page: number,
  limit: number,
): Promise<ScopedEmployeesResponse> => {
  const response = await api.get<{ data: ScopedEmployeesResponse }>(
    "/employees",
    { params: { regionId, page, limit } },
  );
  return response.data.data;
};

export const getEmployeeById = async (
  employeeId: string,
): Promise<Employee> => {
  const response = await api.get(`/employees/${employeeId}`);

  return response.data.data;
};

export const getMyEmployeeProfile = async (): Promise<MyEmployeeProfile> => {
  const response = await api.get<{ data: MyEmployeeProfile }>("/employees/me");

  return response.data.data;
};

export const createEmployee = async (
  userId: string,
  payload: Omit<CreateEmployeePayload, "userId">,
): Promise<Employee> => {
  const response = await api.post(`/employees/create/${userId}`, payload);

  return response.data.data;
};

export const updateEmployee = async (
  employeeId: string,
  payload: UpdateEmployeePayload,
): Promise<Employee> => {
  const response = await api.patch(`/employees/update/${employeeId}`, payload);

  return response.data.data;
};

export const getEmployeeAssignedATMs = async (
  employeeId: string,
  page = 1,
  limit = 20,
  signal?: AbortSignal,
): Promise<EmployeeAssignedATMsResponse> => {
  const response = await api.get<{ data: EmployeeAssignedATMsResponse }>(
    `/employees/${employeeId}/atms`,
    { params: { page, limit }, signal },
  );
  return response.data.data;
};

export const getEmployeeWorkHistory = async (
  employeeId: string,
  date: string,
  category: EmployeeWorkHistoryCategory,
  page = 1,
  limit = 20,
  signal?: AbortSignal,
): Promise<EmployeeWorkHistoryResponse> => {
  const response = await api.get<{ data: EmployeeWorkHistoryResponse }>(
    `/employees/${employeeId}/work-history`,
    { params: { date, category, page, limit }, signal },
  );
  return response.data.data;
};

export const uploadEmployeeProfilePhoto = async (
  userId: string,
  photo: File,
): Promise<{ avatar: { url: string; publicId: string }; cleanupPending: boolean }> => {
  const formData = new FormData();
  formData.append("photo", photo, photo.name);
  const response = await api.put<{
    data: { avatar: { url: string; publicId: string }; cleanupPending: boolean };
  }>(`/employees/profile-photo/${userId}`, formData, {
    headers: { "Content-Type": undefined },
  });
  return response.data.data;
};

export const removeEmployeeProfilePhoto = async (
  userId: string,
): Promise<{ cleanupPending: boolean }> => {
  const response = await api.delete<{
    data: { avatar: null; cleanupPending: boolean };
  }>(`/employees/profile-photo/${userId}`);
  return response.data.data;
};

export const assignEmployeeAtms = async (
  employeeId: string,
  assignedAtmIds: string[],
): Promise<Employee> => {
  const response = await api.post(`/employees/assign-atms/${employeeId}`, {
    assignedAtmIds,
  });

  return response.data.data;
};

export const assignEmployeeDistricts = async (
  employeeId: string,
  districtIds: string[],
): Promise<Employee> => {
  const response = await api.post(`/employees/assign-districts/${employeeId}`, {
    districtIds,
  });

  return response.data.data;
};
