export interface BranchBank {
  _id: string;
  bankName: string;
  bankCode: string;
  isActive: boolean;
}

export interface BranchRegion {
  _id: string;
  name: string;
  isActive: boolean;
}

export interface BranchDistrict {
  _id: string;
  districtName: string;
  pinCode: string;
  state: string;
  isActive: boolean;
}

export interface GeoJsonPoint {
  type: "Point";
  coordinates: [number, number];
}

export interface Branch {
  _id: string;
  branchCode: string;
  branchName: string;
  bankId: string | BranchBank;
  regionId: string | BranchRegion | null;
  districtId: string | BranchDistrict | null;
  geographyStatus: "MAPPED" | "UNMAPPED";
  address: string;
  city: string;
  location?: GeoJsonPoint | null;
  locationConfigured: boolean;
  locationCapturedAt?: string | null;
  locationCapturedBy?: string | null;
  locationAccuracy?: number | null;
  isActive: boolean;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BranchData {
  branchCode: string;
  branchName: string;
  bankId: string;
  regionId: string | null;
  districtId: string | null;
  address: string;
  city: string;
  location?: GeoJsonPoint | null;
}

export type CreateBranchData = BranchData;
export type UpdateBranchData = Partial<BranchData>;

export interface GetBranchesParams {
  search?: string;
  bankId?: string;
  regionId?: string;
  districtId?: string;
  isActive?: boolean;
  page?: number;
  limit?: number;
}

export interface BranchPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface BranchListResult {
  branches: Branch[];
  pagination: BranchPagination;
}
