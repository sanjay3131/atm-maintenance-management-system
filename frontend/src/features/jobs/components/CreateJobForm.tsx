import EmployeeAvatar from "@/features/employees/components/EmployeeAvatar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { isAxiosError } from "axios";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import api from "@/lib/axios";
import { useBanks } from "@/features/banks/hooks/useBanks";
import { useBranch, useBranches } from "@/features/branches/hooks/useBranches";
import BranchLookupFeedback from "@/features/branches/components/BranchLookupFeedback";
import type { Branch } from "@/features/branches/types/branch.types";
import { getATMDisplayId } from "@/features/atms/atmDisplay.utils";
import { useATMs } from "@/features/atms/hooks/useATMs";
import { useDistricts } from "@/features/users/hooks/useDistricts";
import { useRegionsByBank } from "@/features/users/hooks/useRegionsByBank";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useEmployees } from "@/features/employees/hooks/useEmployees";
import type { Employee } from "@/services/employee.service";
import { useCreateJob } from "../hooks/useCreateJob";
import { useAssignJob } from "../hooks/useAssignJob";
import { getJobById } from "../services/jobs.service";
import JobWorkTypeFields from "./JobWorkTypeFields";
import {
  createJobFormSchema,
  type CreateJobFormValues,
} from "../types/create-job.schema";
import type { ATM } from "@/features/atms/types/atm.types";
import type {
  CreateJobData,
  Job,
  JobPriority,
  SelectableJobWorkType,
} from "../types/job.types";
import { getAcSubTypeAfterWorkTypeChange } from "../utils/jobWorkType.utils";

const ALL_FILTER_VALUE = "__all__";
const BRANCH_PAGE_SIZE = 10;

interface ATMFilterOption {
  id: string;
  label: string;
}

interface CreateJobFormProps {
  onCancel: () => void;
  onCreated: () => void;
  onWorkflowBusyChange?: (busy: boolean) => void;
  initialTargetType?: "ATM" | "BRANCH";
  initialAtmId?: string;
  initialBranchId?: string;
  initialComplaintId?: string;
  initialTitle?: string;
  initialDescription?: string;
}

interface ComplaintOption {
  _id: string;
  complaintNumber: string;
  title: string;
  status: string;
  targetType?: "ATM" | "BRANCH";
  atmId?: string | { _id?: string } | null;
  branchId?: string | { _id?: string } | null;
  jobId?: string | { _id: string } | null;
}

function getReferenceId(
  value: string | { _id?: string } | null | undefined,
) {
  return typeof value === "string" ? value : value?._id;
}

function complaintMatchesTarget(
  complaint: ComplaintOption,
  targetType: "ATM" | "BRANCH",
  targetId: string,
) {
  const atmId = getReferenceId(complaint.atmId);
  const branchId = getReferenceId(complaint.branchId);
  const complaintTargetType =
    complaint.targetType ?? (atmId ? "ATM" : undefined);
  const complaintTargetId = targetType === "ATM" ? atmId : branchId;
  const otherTargetId = targetType === "ATM" ? branchId : atmId;
  return (
    complaintTargetType === targetType &&
    complaintTargetId === targetId &&
    !otherTargetId
  );
}

const priorities: JobPriority[] = ["low", "medium", "high", "critical"];

function getUniqueATMFilterOptions(
  atms: ATM[],
  getOption: (atm: ATM) => ATMFilterOption | undefined,
): ATMFilterOption[] {
  const options = new Map<string, ATMFilterOption>();
  for (const atm of atms) {
    const option = getOption(atm);
    if (option && !options.has(option.id)) options.set(option.id, option);
  }
  return [...options.values()].sort((left, right) =>
    left.label.localeCompare(right.label),
  );
}

function getErrorMessage(
  error: unknown,
  fallback = "Unable to create the job.",
) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || fallback;
  }

  return error instanceof Error ? error.message : fallback;
}

function getBranchOptionLabel(branch: Branch) {
  return `${branch.branchCode} · ${branch.branchName}${
    branch.geographyStatus === "UNMAPPED" ? " · Not mapped" : ""
  }`;
}

function getEmployeeDisplayName(employee: Employee) {
  const name = [employee.userId.firstName, employee.userId.lastName]
    .filter(Boolean)
    .join(" ");
  return name || "Employee";
}

function getAssignedEmployeeUserId(job: Job) {
  return typeof job.assignedEmployeeId === "object" &&
    job.assignedEmployeeId !== null
    ? job.assignedEmployeeId._id
    : job.assignedEmployeeId;
}

export default function CreateJobForm({
  onCancel,
  onCreated,
  onWorkflowBusyChange,
  initialTargetType,
  initialAtmId,
  initialBranchId,
  initialComplaintId,
  initialTitle,
  initialDescription,
}: CreateJobFormProps) {
  const {
    data: atms = [],
    isLoading: isAtmsLoading,
    isError: isAtmsError,
    refetch: refetchATMs,
    isFetching: isFetchingATMs,
  } = useATMs();
  const createJobMutation = useCreateJob();
  const assignJobMutation = useAssignJob();
  const [assignEmployeeNow, setAssignEmployeeNow] = useState(false);
  const [employeeId, setEmployeeId] = useState("");
  const [employeeSelectionError, setEmployeeSelectionError] = useState("");
  const [createdJob, setCreatedJob] = useState<Job | null>(null);
  const [createdJobEmployee, setCreatedJobEmployee] =
    useState<Employee | null>(null);
  const [assignmentError, setAssignmentError] = useState("");
  const [isWorkflowBusy, setIsWorkflowBusy] = useState(false);
  const workflowBusyRef = useRef(false);
  const creationInProgressRef = useRef(false);
  const assignmentInProgressRef = useRef(false);
  const createdJobRef = useRef<Job | null>(null);
  const {
    data: employees = [],
    isLoading: isEmployeesLoading,
    isError: isEmployeesError,
    refetch: refetchEmployees,
    isFetching: isEmployeesFetching,
  } = useEmployees(assignEmployeeNow);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    clearErrors,
    formState: { errors },
  } = useForm<CreateJobFormValues>({
    resolver: zodResolver(createJobFormSchema),
    defaultValues: {
      title: initialTitle ?? "",
      description: initialDescription ?? "",
      targetType: initialTargetType ?? "ATM",
      atmId: "",
      branchId: initialBranchId ?? "",
      complaintId: "",
      workType: "repair",
      priority: "medium",
    },
  });

  const [atmPrefillStatus, setAtmPrefillStatus] = useState<
    "pending" | "applied" | "unavailable"
  >(
    initialAtmId && (initialTargetType ?? "ATM") === "ATM"
      ? "pending"
      : "unavailable",
  );
  const [complaintPrefillStatus, setComplaintPrefillStatus] = useState<
    "pending" | "applied" | "unavailable"
  >(initialComplaintId ? "pending" : "unavailable");
  const selectedTargetType = watch("targetType");
  const selectedATMId = watch("atmId");
  const selectedBranchId = watch("branchId");
  const selectedComplaintId = watch("complaintId");
  const selectedWorkType = watch("workType");
  const selectedAcSubType = watch("acSubType");
  const selectedATM = atms.find((atm) => atm._id === selectedATMId);
  const selectedTargetId =
    selectedTargetType === "ATM" ? selectedATMId : selectedBranchId;
  const eligibleEmployees = employees.filter(
    (employee) =>
      employee.status === "active" &&
      employee.userId?.status === "active" &&
      employee.userId.userType === "employee" &&
      Boolean(employee.userId._id),
  );
  const selectedEmployee = eligibleEmployees.find(
    (employee) => employee.userId._id === employeeId,
  );
  const [bankFilter, setBankFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [districtFilter, setDistrictFilter] = useState("");
  const bankOptions = useMemo(
    () =>
      getUniqueATMFilterOptions(atms, (atm) => ({
        id: atm.bankId._id,
        label: atm.bankId.bankName,
      })),
    [atms],
  );
  const regionOptions = useMemo(
    () =>
      getUniqueATMFilterOptions(
        atms.filter((atm) => !bankFilter || atm.bankId._id === bankFilter),
        (atm) =>
          atm.regionId
            ? { id: atm.regionId._id, label: atm.regionId.name }
            : undefined,
      ),
    [atms, bankFilter],
  );
  const districtOptions = useMemo(
    () =>
      getUniqueATMFilterOptions(
        atms.filter(
          (atm) =>
            (!bankFilter || atm.bankId._id === bankFilter) &&
            (!regionFilter || atm.regionId?._id === regionFilter),
        ),
        (atm) => ({
          id: atm.districtId._id,
          label: atm.districtId.districtName,
        }),
      ),
    [atms, bankFilter, regionFilter],
  );
  const filteredATMs = useMemo(
    () =>
      atms.filter(
        (atm) =>
          (!bankFilter || atm.bankId._id === bankFilter) &&
          (!regionFilter || atm.regionId?._id === regionFilter) &&
          (!districtFilter || atm.districtId._id === districtFilter),
      ),
    [atms, bankFilter, regionFilter, districtFilter],
  );
  const [branchSearch, setBranchSearch] = useState("");
  const [debouncedBranchSearch, setDebouncedBranchSearch] = useState("");
  const [branchBankFilter, setBranchBankFilter] = useState("");
  const [branchRegionFilter, setBranchRegionFilter] = useState("");
  const [branchDistrictFilter, setBranchDistrictFilter] = useState("");
  const [branchPage, setBranchPage] = useState(1);
  const [selectedBranchRecord, setSelectedBranchRecord] =
    useState<Branch | null>(null);
  const [isVerifyingBranch, setIsVerifyingBranch] = useState(false);
  const [branchVerificationMessage, setBranchVerificationMessage] =
    useState("");
  const isBranchTarget = selectedTargetType === "BRANCH";
  const banksQuery = useBanks();
  const banks = banksQuery.data ?? [];
  const regionsQuery = useRegionsByBank(
    isBranchTarget ? branchBankFilter : "",
    true,
  );
  const regions = regionsQuery.data ?? [];
  const districtsQuery = useDistricts(
    isBranchTarget && Boolean(branchRegionFilter),
    branchRegionFilter || undefined,
  );
  const districts = districtsQuery.data ?? [];
  const {
    data: selectedBranchDetails,
    isLoading: isSelectedBranchLoading,
    isFetching: isSelectedBranchFetching,
    isError: isSelectedBranchError,
    error: selectedBranchError,
    refetch: refetchSelectedBranch,
  } = useBranch(isBranchTarget ? (selectedBranchId ?? "") : "");
  const branchesQuery = useBranches(
    {
      search: debouncedBranchSearch || undefined,
      bankId: branchBankFilter || undefined,
      regionId: branchRegionFilter || undefined,
      districtId: branchDistrictFilter || undefined,
      isActive: true,
      page: branchPage,
      limit: BRANCH_PAGE_SIZE,
    },
    { enabled: isBranchTarget },
  );
  const branches = branchesQuery.data?.branches ?? [];
  const totalBranchPages = Math.max(
    branchesQuery.data?.pagination.totalPages ?? 1,
    1,
  );
  const branchOptions =
    selectedBranchRecord &&
    !branches.some((branch) => branch._id === selectedBranchRecord._id)
      ? [selectedBranchRecord, ...branches]
      : branches;
  const selectedBranch = branchOptions.find(
    (branch) => branch._id === selectedBranchId,
  );
  const selectedBranchIsMissing =
    isSelectedBranchError &&
    isAxiosError(selectedBranchError) &&
    selectedBranchError.response?.status === 404;

  const clearSelectedBranch = useCallback((message: string) => {
    setValue("branchId", "", {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
    setSelectedBranchRecord(null);
    setBranchVerificationMessage(message);
  }, [setValue]);

  useEffect(() => {
    if (!isBranchTarget || !selectedBranchId) return;

    if (
      selectedBranchDetails &&
      (selectedBranchDetails._id !== selectedBranchId ||
        selectedBranchDetails.isActive !== true ||
        selectedBranchDetails.isDeleted !== false)
    ) {
      clearSelectedBranch(
        selectedBranchDetails.isDeleted
          ? "The selected Branch has been deleted. Choose another Branch."
          : "The selected Branch is inactive. Choose another Branch.",
      );
      return;
    }

    if (selectedBranchIsMissing) {
      clearSelectedBranch(
        "The selected Branch no longer exists. Choose another Branch.",
      );
      return;
    }

    if (
      selectedBranchDetails &&
      selectedBranchDetails._id === selectedBranchId
    ) {
      setSelectedBranchRecord(selectedBranchDetails);
    }
  }, [
    isBranchTarget,
    selectedBranchDetails,
    selectedBranchId,
    selectedBranchIsMissing,
    clearSelectedBranch,
  ]);

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setDebouncedBranchSearch(branchSearch.trim()),
      300,
    );
    return () => window.clearTimeout(timeout);
  }, [branchSearch]);

  const {
    data: complaints = [],
    isLoading: areComplaintsLoading,
    isError: areComplaintsError,
    refetch: refetchComplaints,
    isFetching: areComplaintsFetching,
  } = useQuery({
    queryKey: [
      "job-create-complaints",
      selectedTargetType,
      selectedTargetType === "ATM" ? selectedATMId : selectedBranchId,
    ],
    enabled: Boolean(
      selectedTargetType === "ATM" ? selectedATMId : selectedBranchId,
    ),
    queryFn: async () => {
      const targetId =
        selectedTargetType === "ATM" ? selectedATMId : selectedBranchId;
      if (!targetId) return [];
      const response =
        selectedTargetType === "ATM"
          ? await api.get<{
              data: { complaints: ComplaintOption[] };
            }>(`/complaints/atm/${targetId}`, {
              params: { page: 1, limit: 50 },
            })
          : await api.get<{
              data: { complaints: ComplaintOption[] };
            }>("/complaints", {
              params: {
                targetType: "BRANCH",
                branchId: targetId,
                page: 1,
                limit: 50,
              },
            });

      return response.data.data.complaints.filter(
        (complaint) =>
          !complaint.jobId &&
          complaint.status !== "CLOSED" &&
          complaint.status !== "CANCELLED",
      );
    },
  });
  const selectedComplaint = complaints.find(
    (complaint) => complaint._id === selectedComplaintId,
  );

  const setWorkflowBusy = (busy: boolean) => {
    workflowBusyRef.current = busy;
    setIsWorkflowBusy(busy);
    onWorkflowBusyChange?.(busy);
  };

  const completeAssignment = (job: Job) => {
    assignmentInProgressRef.current = false;
    creationInProgressRef.current = false;
    setWorkflowBusy(false);
    toast.success(
      `Job ${job.jobNumber || job.jobId} created and assigned successfully.`,
    );
    onCreated();
  };

  const handleAssignmentFailure = async (
    job: Job,
    assignedUserId: string,
    error: unknown,
  ) => {
    try {
      const currentJob = await getJobById(job._id);
      const currentAssigneeId = getAssignedEmployeeUserId(currentJob);
      if (currentAssigneeId?.toLowerCase() === assignedUserId.toLowerCase()) {
        completeAssignment(currentJob);
        return;
      }

      setAssignmentError(
        currentJob.status === "PENDING"
          ? `The Job was created, but assignment failed. ${getErrorMessage(
              error,
              "Unable to assign the employee.",
            )} You can safely retry assignment.`
          : `The Job was created, but assignment could not be confirmed. Its current status is ${currentJob.status}. Open the Job to review it.`,
      );
    } catch (statusError) {
      setAssignmentError(
        `The Job was created, but the assignment outcome could not be verified. ${getErrorMessage(
          error,
          "Unable to assign the employee.",
        )} Check the Job status before retrying. ${getErrorMessage(
          statusError,
          "Unable to load the Job.",
        )}`,
      );
    } finally {
      assignmentInProgressRef.current = false;
      creationInProgressRef.current = false;
      setWorkflowBusy(false);
    }
  };

  const handleRetryAssignment = async () => {
    const job = createdJobRef.current;
    const assignedUserId = createdJobEmployee?.userId._id;
    if (
      !job ||
      !assignedUserId ||
      workflowBusyRef.current ||
      assignmentInProgressRef.current
    ) {
      return;
    }

    assignmentInProgressRef.current = true;
    setWorkflowBusy(true);
    setAssignmentError("");

    try {
      const currentJob = await getJobById(job._id);
      const currentAssigneeId = getAssignedEmployeeUserId(currentJob);
      if (currentAssigneeId?.toLowerCase() === assignedUserId.toLowerCase()) {
        completeAssignment(currentJob);
        return;
      }
      if (currentJob.status !== "PENDING") {
        setAssignmentError(
          `The Job is no longer pending assignment (current status: ${currentJob.status}). Open the Job to review it.`,
        );
        assignmentInProgressRef.current = false;
        creationInProgressRef.current = false;
        setWorkflowBusy(false);
        return;
      }

      assignJobMutation.mutate(
        { jobId: job._id, employeeId: assignedUserId },
        {
          onSuccess: completeAssignment,
          onError: (error) =>
            void handleAssignmentFailure(job, assignedUserId, error),
        },
      );
    } catch (error) {
      setAssignmentError(
        `The Job was created, but its assignment status could not be checked. No assignment request was sent. ${getErrorMessage(
          error,
          "Unable to load the Job.",
        )}`,
      );
      assignmentInProgressRef.current = false;
      creationInProgressRef.current = false;
      setWorkflowBusy(false);
    }
  };

  useEffect(() => {
    if (
      !initialAtmId ||
      selectedTargetType !== "ATM" ||
      atmPrefillStatus !== "pending" ||
      isAtmsLoading ||
      isAtmsError ||
      selectedATMId
    ) {
      return;
    }

    const matchingATM = atms.find((atm) => atm._id === initialAtmId);
    if (!matchingATM) {
      setAtmPrefillStatus("unavailable");
      return;
    }

    setValue("atmId", matchingATM._id, { shouldValidate: true });
    setAtmPrefillStatus("applied");
  }, [
    atms,
    initialAtmId,
    atmPrefillStatus,
    isAtmsError,
    isAtmsLoading,
    selectedTargetType,
    selectedATMId,
    setValue,
  ]);

  useEffect(() => {
    if (!initialComplaintId || selectedComplaintId) return;

    const requestedTargetType =
      initialTargetType ??
      (initialAtmId ? "ATM" : initialBranchId ? "BRANCH" : undefined);
    const initialTargetId =
      requestedTargetType === "ATM"
        ? initialAtmId
        : requestedTargetType === "BRANCH"
          ? initialBranchId
          : undefined;
    const selectedTargetId =
      selectedTargetType === "ATM" ? selectedATMId : selectedBranchId;

    if (
      !requestedTargetType ||
      selectedTargetType !== requestedTargetType ||
      !initialTargetId ||
      selectedTargetId !== initialTargetId
    ) {
      setComplaintPrefillStatus("unavailable");
      return;
    }

    if (
      areComplaintsLoading ||
      areComplaintsFetching ||
      areComplaintsError
    ) {
      return;
    }

    const matchingComplaint = complaints.find(
      (complaint) => complaint._id === initialComplaintId,
    );
    if (
      !matchingComplaint ||
      !complaintMatchesTarget(
        matchingComplaint,
        requestedTargetType,
        initialTargetId,
      )
    ) {
      setComplaintPrefillStatus("unavailable");
      return;
    }

    setValue("complaintId", matchingComplaint._id, {
      shouldValidate: true,
    });
    setComplaintPrefillStatus("applied");
  }, [
    areComplaintsError,
    areComplaintsFetching,
    areComplaintsLoading,
    complaints,
    initialAtmId,
    initialBranchId,
    initialComplaintId,
    initialTargetType,
    selectedTargetType,
    selectedATMId,
    selectedBranchId,
    selectedComplaintId,
    setValue,
  ]);

  const onSubmit = async (values: CreateJobFormValues) => {
    if (
      workflowBusyRef.current ||
      creationInProgressRef.current ||
      createdJobRef.current
    ) {
      return;
    }
    if (assignEmployeeNow && !selectedEmployee) {
      setEmployeeSelectionError("Select an eligible employee to continue.");
      return;
    }
    setEmployeeSelectionError("");

    const sharedPayload = {
      title: values.title,
      ...(values.description ? { description: values.description } : {}),
      ...(values.workType ? { workType: values.workType } : {}),
      ...(values.acSubType ? { acSubType: values.acSubType } : {}),
      ...(values.priority ? { priority: values.priority } : {}),
    };
    const targetId =
      values.targetType === "ATM" ? values.atmId : values.branchId;
    const matchingComplaint = values.complaintId
      ? complaints.find((complaint) => complaint._id === values.complaintId)
      : undefined;
    if (values.complaintId && !matchingComplaint) {
      toast.error(
        "The selected Complaint is no longer available. Select an available Complaint or clear the selection.",
      );
      return;
    }
    if (
      matchingComplaint &&
      (!targetId ||
        !complaintMatchesTarget(
          matchingComplaint,
          values.targetType,
          targetId,
        ))
    ) {
      toast.error("The selected Complaint does not match the Job target.");
      return;
    }

    let payload: CreateJobData;
    if (values.targetType === "ATM") {
      const matchingATM = atms.find((atm) => atm._id === values.atmId);
      if (!matchingATM) {
        toast.error("Select an available ATM before creating the Job.");
        return;
      }

      payload = {
        ...sharedPayload,
        targetType: "ATM",
        atmId: matchingATM._id,
        ...(matchingComplaint ? { complaintId: matchingComplaint._id } : {}),
      };
    } else {
      if (
        !selectedBranch ||
        selectedBranch._id !== values.branchId ||
        isVerifyingBranch
      ) {
        toast.error("Select an available Branch before creating the Job.");
        return;
      }

      setIsVerifyingBranch(true);
      setBranchVerificationMessage("");
      let verifiedBranch: Branch | undefined;
      try {
        const verification = await refetchSelectedBranch({
          throwOnError: true,
        });
        verifiedBranch = verification.data;
      } catch (error) {
        const isMissing =
          isAxiosError(error) && error.response?.status === 404;
        const message = isMissing
          ? "The selected Branch no longer exists. Choose another Branch."
          : "Could not verify the selected Branch. Try again before creating the Job.";
        if (isMissing) clearSelectedBranch(message);
        else setBranchVerificationMessage(message);
        toast.error(message);
        return;
      } finally {
        setIsVerifyingBranch(false);
      }

      if (
        !verifiedBranch ||
        verifiedBranch._id !== values.branchId ||
        verifiedBranch.isActive !== true ||
        verifiedBranch.isDeleted !== false
      ) {
        const message =
          verifiedBranch?.isDeleted
            ? "The selected Branch has been deleted. Choose another Branch."
            : "The selected Branch is inactive or unavailable. Choose another Branch.";
        clearSelectedBranch(message);
        toast.error(message);
        return;
      }

      payload = {
        ...sharedPayload,
        targetType: "BRANCH",
        branchId: verifiedBranch._id,
        ...(matchingComplaint ? { complaintId: matchingComplaint._id } : {}),
      };
    }

    const assignedEmployee = assignEmployeeNow ? selectedEmployee : undefined;
    creationInProgressRef.current = true;
    setWorkflowBusy(true);
    createJobMutation.mutate(payload, {
      onSuccess: (job) => {
        if (!assignedEmployee) {
          creationInProgressRef.current = false;
          setWorkflowBusy(false);
          toast.success(
            `Job ${job.jobNumber || job.jobId} created successfully.`,
          );
          onCreated();
          return;
        }

        createdJobRef.current = job;
        setCreatedJob(job);
        setCreatedJobEmployee(assignedEmployee);
        assignmentInProgressRef.current = true;
        assignJobMutation.mutate(
          { jobId: job._id, employeeId: assignedEmployee.userId._id },
          {
            onSuccess: completeAssignment,
            onError: (error) =>
              void handleAssignmentFailure(
                job,
                assignedEmployee.userId._id,
                error,
              ),
          },
        );
      },
      onError: (error) => {
        creationInProgressRef.current = false;
        setWorkflowBusy(false);
        toast.error(getErrorMessage(error));
      },
    });
  };

  if (createdJob) {
    const jobLabel = createdJob.jobNumber || createdJob.jobId;
    const employeeLabel = createdJobEmployee
      ? `${getEmployeeDisplayName(createdJobEmployee)} · ${createdJobEmployee.employeeCode}`
      : "Selected employee";

    return (
      <div className="mt-5 space-y-4">
        <section
          className="space-y-2 rounded-lg border border-border bg-muted/30 p-4"
          aria-labelledby="job-assignment-result-title"
        >
          <h3
            id="job-assignment-result-title"
            className="text-sm font-semibold"
          >
            Employee Assignment
          </h3>
          <p className="text-sm font-medium">Job {jobLabel} was created.</p>
          <p className="text-sm text-muted-foreground">
            Employee: {employeeLabel}
          </p>
          {assignmentError ? (
            <p className="text-sm text-destructive" role="alert">
              {assignmentError}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground" role="status">
              Assigning employee...
            </p>
          )}
        </section>
        <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
          <Button
            type="button"
            onClick={() => void handleRetryAssignment()}
            disabled={isWorkflowBusy || !createdJobEmployee}
          >
            {isWorkflowBusy ? "Checking assignment..." : "Retry Assignment"}
          </Button>
          <Link
            to={`/admin/jobs/${createdJob._id}`}
            className={buttonVariants({ variant: "outline" })}
          >
            Open Job Details
          </Link>
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isWorkflowBusy}
          >
            Close
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4">
      <div>
        <fieldset >
            <legend className="mb-2 text-sm font-medium">Job target</legend>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {(["ATM", "BRANCH"] as const).map((value) => (
                <button key={value} type="button" aria-pressed={selectedTargetType === value}
                  className="min-h-10 rounded-md text-sm font-medium text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
                  onClick={() => {
                    if (selectedTargetType === value) return;
                    setValue("targetType", value, {
              shouldDirty: true,
              shouldTouch: true,
              shouldValidate: false,
            });
            if (value === "BRANCH") {
              setValue("atmId", "", {
                shouldDirty: true,
                shouldValidate: false,
              });
              setValue("branchId", "", {
                shouldDirty: true,
                shouldValidate: false,
              });
            } else {
              setValue("branchId", "", {
                shouldDirty: true,
                shouldValidate: false,
              });
            }
            setValue("complaintId", "", {
              shouldDirty: true,
              shouldValidate: false,
            });
            setSelectedBranchRecord(null);
            setBranchVerificationMessage("");
            clearErrors(["targetType", "atmId", "branchId", "complaintId"]);
                  }}>
                  {value === "ATM" ? "ATM" : "Branch"} Job
                </button>
              ))}
            </div>
          </fieldset>
        {errors.targetType && (
          <p className="mt-1 text-sm text-destructive">
            {errors.targetType.message}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="job-title" className="mb-2 block text-sm font-medium">
          Title
        </label>
        <input
          id="job-title"
          {...register("title")}
          maxLength={200}
          aria-invalid={Boolean(errors.title)}
          className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        {errors.title && (
          <p className="mt-1 text-sm text-destructive">
            {errors.title.message}
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor="job-description"
          className="mb-2 block text-sm font-medium"
        >
          Description{" "}
          <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <textarea
          id="job-description"
          {...register("description")}
          rows={3}
          className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        {errors.description && (
          <p className="mt-1 text-sm text-destructive">
            {errors.description.message}
          </p>
        )}
      </div>

      {selectedTargetType === "ATM" && (
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label
            htmlFor="job-atm-bank-filter"
            className="mb-2 block text-sm font-medium"
          >
            Bank filter
          </label>
          <Select
            value={bankFilter || ALL_FILTER_VALUE}
            onValueChange={(value) => {
              setBankFilter(value && value !== ALL_FILTER_VALUE ? value : "");
              setRegionFilter("");
              setDistrictFilter("");
              setValue("atmId", "", { shouldDirty: true });
              setValue("complaintId", "", { shouldDirty: true });
            }}
            disabled={isAtmsLoading || isAtmsError || bankOptions.length === 0}
          >
            <SelectTrigger id="job-atm-bank-filter" className="w-full">
              <SelectValue placeholder="All banks">
                {bankFilter
                  ? bankOptions.find((bank) => bank.id === bankFilter)?.label
                  : "All banks"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_FILTER_VALUE}>All banks</SelectItem>
              {bankOptions.map((bank) => (
                <SelectItem key={bank.id} value={bank.id}>
                  {bank.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label
            htmlFor="job-atm-region-filter"
            className="mb-2 block text-sm font-medium"
          >
            Region filter
          </label>
          <Select
            value={regionFilter || ALL_FILTER_VALUE}
            onValueChange={(value) => {
              setRegionFilter(value && value !== ALL_FILTER_VALUE ? value : "");
              setDistrictFilter("");
              setValue("atmId", "", { shouldDirty: true });
              setValue("complaintId", "", { shouldDirty: true });
            }}
            disabled={
              isAtmsLoading ||
              isAtmsError ||
              !bankFilter ||
              regionOptions.length === 0
            }
          >
            <SelectTrigger id="job-atm-region-filter" className="w-full">
              <SelectValue placeholder="All regions">
                {regionFilter
                  ? regionOptions.find((region) => region.id === regionFilter)
                      ?.label
                  : "All regions"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_FILTER_VALUE}>All regions</SelectItem>
              {regionOptions.map((region) => (
                <SelectItem key={region.id} value={region.id}>
                  {region.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label
            htmlFor="job-atm-district-filter"
            className="mb-2 block text-sm font-medium"
          >
            District filter
          </label>
          <Select
            value={districtFilter || ALL_FILTER_VALUE}
            onValueChange={(value) => {
              setDistrictFilter(value && value !== ALL_FILTER_VALUE ? value : "");
              setValue("atmId", "", { shouldDirty: true });
              setValue("complaintId", "", { shouldDirty: true });
            }}
            disabled={
              isAtmsLoading ||
              isAtmsError ||
              !regionFilter ||
              districtOptions.length === 0
            }
          >
            <SelectTrigger id="job-atm-district-filter" className="w-full">
              <SelectValue placeholder="All districts">
                {districtFilter
                  ? districtOptions.find(
                      (district) => district.id === districtFilter,
                    )?.label
                  : "All districts"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_FILTER_VALUE}>All districts</SelectItem>
              {districtOptions.map((district) => (
                <SelectItem key={district.id} value={district.id}>
                  {district.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      )}

      {selectedTargetType === "ATM" ? (
      <div>
        <label className="mb-2 block text-sm font-medium">ATM</label>
        <Select
          value={selectedATMId || null}
          onValueChange={(value) => {
            setValue("atmId", value ?? "", {
              shouldDirty: true,
              shouldTouch: true,
              shouldValidate: true,
            });
            setValue("complaintId", "", { shouldDirty: true });
          }}
          disabled={isAtmsLoading || isAtmsError || filteredATMs.length === 0}
        >
          <SelectTrigger className="w-full">
            <SelectValue
              placeholder={
                isAtmsLoading
                  ? "Loading ATMs..."
                  : filteredATMs.length === 0
                    ? atms.length === 0
                      ? "No ATMs available"
                      : "No ATMs match these filters"
                    : "Select an ATM"
              }
            >
              {selectedATM
                ? `${getATMDisplayId(selectedATM)} · ${selectedATM.locationName}`
                : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {filteredATMs.map((atm) => (
              <SelectItem key={atm._id} value={atm._id}>
                <span className="font-medium">{getATMDisplayId(atm)}</span>
                <span className="text-muted-foreground">
                  {atm.locationName}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors.atmId && (
          <p className="mt-1 text-sm text-destructive">
            {errors.atmId.message}
          </p>
        )}
        {isAtmsError && (
          <div className="mt-2 flex items-center justify-between gap-3 text-sm text-destructive">
            <span>Could not load ATMs.</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refetchATMs()}
              disabled={isFetchingATMs}
            >
              {isFetchingATMs ? "Retrying..." : "Retry"}
            </Button>
          </div>
        )}
        {initialAtmId &&
          atmPrefillStatus === "unavailable" &&
          !selectedATMId && (
            <p className="mt-2 text-sm text-amber-700" role="status">
              The requested ATM is unavailable. Select an ATM manually.
            </p>
          )}
      </div>

      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="job-branch-search"
                className="mb-2 block text-sm font-medium"
              >
                Search branches
              </label>
              <input
                id="job-branch-search"
                type="search"
                value={branchSearch}
                onChange={(event) => {
                  setBranchSearch(event.target.value);
                  setBranchPage(1);
                }}
                placeholder="Branch code or name"
                className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>

            <div>
              <label
                htmlFor="job-branch-bank-filter"
                className="mb-2 block text-sm font-medium"
              >
                Bank filter
              </label>
              <Select
                value={branchBankFilter || ALL_FILTER_VALUE}
                onValueChange={(value) => {
                  setBranchBankFilter(
                    value && value !== ALL_FILTER_VALUE ? value : "",
                  );
                  setBranchRegionFilter("");
                  setBranchDistrictFilter("");
                  setBranchPage(1);
                }}
                disabled={
                  banksQuery.isLoading ||
                  banksQuery.isError ||
                  banks.length === 0
                }
              >
                <SelectTrigger
                  id="job-branch-bank-filter"
                  className="w-full"
                >
                  <SelectValue placeholder="All banks">
                    {branchBankFilter
                      ? banks.find((bank) => bank._id === branchBankFilter)
                          ?.bankName
                      : "All banks"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_FILTER_VALUE}>All banks</SelectItem>
                  {banks.map((bank) => (
                    <SelectItem key={bank._id} value={bank._id}>
                      {bank.bankName} ({bank.bankCode})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <BranchLookupFeedback
                label="Banks"
                isLoading={banksQuery.isLoading}
                isError={banksQuery.isError}
                isFetching={banksQuery.isFetching}
                count={banks.length}
                emptyMessage="No banks are available."
                onRetry={() => void banksQuery.refetch()}
              />
            </div>

            <div>
              <label
                htmlFor="job-branch-region-filter"
                className="mb-2 block text-sm font-medium"
              >
                Region filter
              </label>
              <Select
                value={branchRegionFilter || ALL_FILTER_VALUE}
                onValueChange={(value) => {
                  setBranchRegionFilter(
                    value && value !== ALL_FILTER_VALUE ? value : "",
                  );
                  setBranchDistrictFilter("");
                  setBranchPage(1);
                }}
                disabled={
                  !branchBankFilter ||
                  regionsQuery.isLoading ||
                  regionsQuery.isError ||
                  regions.length === 0
                }
              >
                <SelectTrigger
                  id="job-branch-region-filter"
                  className="w-full"
                >
                  <SelectValue placeholder="All regions">
                    {branchRegionFilter
                      ? regions.find(
                          (region) => region._id === branchRegionFilter,
                        )?.name
                      : "All regions"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_FILTER_VALUE}>All regions</SelectItem>
                  {regions.map((region) => (
                    <SelectItem key={region._id} value={region._id}>
                      {region.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <BranchLookupFeedback
                label="Regions"
                enabled={Boolean(branchBankFilter)}
                isLoading={regionsQuery.isLoading}
                isError={regionsQuery.isError}
                isFetching={regionsQuery.isFetching}
                count={regions.length}
                emptyMessage="No regions are available for this bank."
                onRetry={() => void regionsQuery.refetch()}
              />
            </div>

            <div>
              <label
                htmlFor="job-branch-district-filter"
                className="mb-2 block text-sm font-medium"
              >
                District filter
              </label>
              <Select
                value={branchDistrictFilter || ALL_FILTER_VALUE}
                onValueChange={(value) => {
                  setBranchDistrictFilter(
                    value && value !== ALL_FILTER_VALUE ? value : "",
                  );
                  setBranchPage(1);
                }}
                disabled={
                  !branchRegionFilter ||
                  districtsQuery.isLoading ||
                  districtsQuery.isError ||
                  districts.length === 0
                }
              >
                <SelectTrigger
                  id="job-branch-district-filter"
                  className="w-full"
                >
                  <SelectValue placeholder="All districts">
                    {branchDistrictFilter
                      ? districts.find(
                          (district) => district._id === branchDistrictFilter,
                        )?.districtName
                      : "All districts"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_FILTER_VALUE}>
                    All districts
                  </SelectItem>
                  {districts.map((district) => (
                    <SelectItem key={district._id} value={district._id}>
                      {district.districtName} · {district.pinCode}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <BranchLookupFeedback
                label="Districts"
                enabled={Boolean(branchRegionFilter)}
                isLoading={districtsQuery.isLoading}
                isError={districtsQuery.isError}
                isFetching={districtsQuery.isFetching}
                count={districts.length}
                emptyMessage="No districts are available for this region."
                onRetry={() => void districtsQuery.refetch()}
              />
            </div>
          </div>

          <p className="text-sm text-muted-foreground">
            Geography filters are optional; leave them at All to include
            unmapped branches.
          </p>

          <div>
            <label
              htmlFor="job-branch-select"
              className="mb-2 block text-sm font-medium"
            >
              Branch
            </label>
            <Select
              value={selectedBranchId || null}
              onValueChange={(value) => {
                const branch = branchOptions.find((item) => item._id === value);
                if (!branch) return;
                setValue("branchId", branch._id, {
                  shouldDirty: true,
                  shouldTouch: true,
                  shouldValidate: true,
                });
                setValue("atmId", "", {
                  shouldDirty: true,
                  shouldValidate: true,
                });
                setValue("complaintId", "", {
                  shouldDirty: true,
                  shouldValidate: true,
                });
                setSelectedBranchRecord(branch);
                setBranchVerificationMessage("");
              }}
              disabled={
                branchesQuery.isLoading ||
                branchesQuery.isError ||
                branchOptions.length === 0 ||
                isSelectedBranchFetching ||
                isVerifyingBranch
              }
            >
              <SelectTrigger id="job-branch-select" className="w-full">
                <SelectValue
                  placeholder={
                    branchesQuery.isLoading
                      ? "Loading active branches..."
                      : branchesQuery.isError
                        ? "Branch list unavailable"
                        : branchOptions.length === 0
                          ? "No active branches found"
                          : "Select a branch"
                  }
                >
                  {selectedBranch
                    ? getBranchOptionLabel(selectedBranch)
                    : undefined}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {branchOptions.map((branch) => (
                  <SelectItem key={branch._id} value={branch._id}>
                    {getBranchOptionLabel(branch)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.branchId && (
              <p className="mt-2 text-destructive">
                {errors.branchId.message}
              </p>
            )}

            {selectedBranchId &&
              (isSelectedBranchLoading ||
                isSelectedBranchFetching ||
                isVerifyingBranch) && (
                <p className="mt-2 text-sm text-muted-foreground" role="status">
                  Verifying the selected Branch is active...
                </p>
              )}
            {selectedBranchId &&
              isSelectedBranchError &&
              !selectedBranchIsMissing &&
              !branchVerificationMessage && (
                <p className="mt-2 text-sm text-destructive" role="alert">
                  Could not verify the selected Branch. It will be checked
                  again before creating the Job.
                </p>
              )}
            {branchVerificationMessage && (
              <p className="mt-2 text-sm text-destructive" role="alert">
                {branchVerificationMessage}
              </p>
            )}
            {branchesQuery.isLoading && (
              <p className="mt-2 text-sm text-muted-foreground" role="status">
                Loading active branches...
              </p>
            )}
            {branchesQuery.isError && (
              <div className="mt-2 flex items-center justify-between gap-3">
                <p className="text-sm text-destructive" role="alert">
                  Active branches could not be loaded.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void branchesQuery.refetch()}
                  disabled={branchesQuery.isFetching}
                >
                  {branchesQuery.isFetching ? "Retrying..." : "Retry branches"}
                </Button>
              </div>
            )}
            {!branchesQuery.isLoading &&
              !branchesQuery.isError &&
              branchesQuery.data &&
              branches.length === 0 && (
                <p className="mt-2 text-sm text-muted-foreground" role="status">
                  {branchSearch.trim() ||
                  branchBankFilter ||
                  branchRegionFilter ||
                  branchDistrictFilter
                    ? "No active branches match these filters."
                    : "No active branches are available."}
                </p>
              )}
            {branchesQuery.data && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  {branchesQuery.data.pagination.total} active branches
                  {branchesQuery.isFetching && (
                    <span className="ml-2" role="status">
                      Updating...
                    </span>
                  )}
                </p>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground">
                    Page {Math.min(branchPage, totalBranchPages)} of{" "}
                    {totalBranchPages}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label="Previous branch page"
                    disabled={branchPage <= 1 || branchesQuery.isFetching}
                    onClick={() => setBranchPage((current) => current - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label="Next branch page"
                    disabled={
                      branchPage >= totalBranchPages ||
                      branchesQuery.isFetching
                    }
                    onClick={() => setBranchPage((current) => current + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div>
        <label className="mb-2 block text-sm font-medium">
          Complaint{" "}
          <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Select
          value={selectedComplaintId || null}
          onValueChange={(value) =>
            setValue("complaintId", value ?? "", {
              shouldDirty: true,
              shouldTouch: true,
              shouldValidate: true,
            })
          }
          disabled={
            !selectedTargetId ||
            areComplaintsLoading ||
            areComplaintsError ||
            complaints.length === 0
          }
        >
          <SelectTrigger className="w-full">
            <SelectValue
              placeholder={
                !selectedTargetId
                  ? `Select a ${selectedTargetType === "ATM" ? "ATM" : "Branch"} first`
                  : areComplaintsLoading
                    ? "Loading complaints..."
                    : complaints.length === 0
                      ? "No available complaints"
                      : "Select a complaint"
              }
            >
              {selectedComplaint
                ? `${selectedComplaint.complaintNumber} · ${selectedComplaint.title}`
                : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {complaints.map((complaint) => (
              <SelectItem key={complaint._id} value={complaint._id}>
                <span className="font-medium">{complaint.complaintNumber}</span>
                <span className="text-muted-foreground">{complaint.title}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors.complaintId && (
          <p className="mt-1 text-sm text-destructive">
            {errors.complaintId.message}
          </p>
        )}
        {areComplaintsError && selectedTargetId && (
          <div className="mt-2 flex items-center justify-between gap-3 text-sm text-destructive">
            <span>
              Could not load complaints. You can still create without one.
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refetchComplaints()}
              disabled={areComplaintsFetching}
            >
              {areComplaintsFetching ? "Retrying..." : "Retry"}
            </Button>
          </div>
        )}
        {initialComplaintId &&
          complaintPrefillStatus === "unavailable" &&
          !selectedComplaintId && (
            <p className="mt-2 text-sm text-amber-700" role="status">
              The requested Complaint is unavailable for this target. Select a
              Complaint manually or continue without one.
            </p>
          )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-4">
          <JobWorkTypeFields
            workType={selectedWorkType}
            acSubType={selectedAcSubType}
            workTypeError={errors.workType?.message}
            acSubTypeError={errors.acSubType?.message}
            onWorkTypeChange={(value: SelectableJobWorkType | undefined) => {
              setValue("workType", value, {
                shouldDirty: true,
                shouldValidate: true,
              });
              setValue(
                "acSubType",
                getAcSubTypeAfterWorkTypeChange(value, selectedAcSubType),
                { shouldDirty: true, shouldValidate: true },
              );
            }}
            onAcSubTypeChange={(value) =>
              setValue("acSubType", value, {
              shouldDirty: true,
              shouldValidate: true,
              })
            }
          />
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium">Priority</label>
          <Select
            value={watch("priority") ?? null}
            onValueChange={(value) =>
              setValue("priority", (value as JobPriority | null) ?? undefined, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Select priority" />
            </SelectTrigger>
            <SelectContent>
              {priorities.map((priority) => (
                <SelectItem key={priority} value={priority}>
                  {priority.charAt(0).toUpperCase() + priority.slice(1)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.priority && (
            <p className="mt-1 text-sm text-destructive">
              {errors.priority.message}
            </p>
          )}
        </div>
      </div>

      <section
        className="space-y-3 rounded-lg border border-border bg-muted/30 p-4"
        aria-labelledby="job-employee-assignment-title"
      >
        <div className="space-y-1">
          <h3
            id="job-employee-assignment-title"
            className="text-sm font-semibold"
          >
            Employee Assignment
          </h3>
          <p className="text-sm text-muted-foreground">
            Create this Job without an employee, or assign an active employee now.
          </p>
        </div>
        <label
          htmlFor="job-assign-employee-now"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <input
            id="job-assign-employee-now"
            type="checkbox"
            checked={assignEmployeeNow}
            onChange={(event) => {
              setAssignEmployeeNow(event.target.checked);
              setEmployeeSelectionError("");
              setBranchVerificationMessage("");
            }}
            disabled={isWorkflowBusy}
            className="size-4 rounded border-input"
          />
          Assign employee now
        </label>

        {assignEmployeeNow && (
          <div className="space-y-2">
            <label
              htmlFor="job-assignment-employee"
              className="block text-sm font-medium"
            >
              Employee
            </label>
            <Select
              value={employeeId || null}
              onValueChange={(value) => {
                setEmployeeId(value ?? "");
                setEmployeeSelectionError("");
              }}
              disabled={
                isEmployeesLoading ||
                isEmployeesError ||
                eligibleEmployees.length === 0 ||
                isWorkflowBusy
              }
            >
              <SelectTrigger
                id="job-assignment-employee"
                aria-label="Employee"
                aria-required="true"
                aria-invalid={Boolean(employeeSelectionError)}
                className="w-full"
              >
                <SelectValue
                  placeholder={
                    isEmployeesLoading
                      ? "Loading employees..."
                      : isEmployeesError
                        ? "Employee list unavailable"
                        : eligibleEmployees.length === 0
                          ? "No active eligible employees"
                          : "Select an employee"
                  }
                >
                  {selectedEmployee
                    ? `${getEmployeeDisplayName(selectedEmployee)} · ${selectedEmployee.employeeCode}`
                    : undefined}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {eligibleEmployees.map((employee) => (
                  <SelectItem
                    key={employee._id}
                    value={employee.userId._id}
                  >
                    <EmployeeAvatar className="size-7" name={getEmployeeDisplayName(employee)} avatarUrl={employee.userId.avatar?.url} />
                    <span className="font-medium">
                      {getEmployeeDisplayName(employee)}
                    </span>
                    <span className="text-muted-foreground">
                      {employee.employeeCode}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {employeeSelectionError && (
              <p className="text-sm text-destructive" role="alert">
                {employeeSelectionError}
              </p>
            )}
            {isEmployeesLoading && (
              <p className="text-sm text-muted-foreground" role="status">
                Loading active employees...
              </p>
            )}
            {isEmployeesError && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
                <span>Could not load eligible employees.</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void refetchEmployees()}
                  disabled={isEmployeesFetching}
                >
                  {isEmployeesFetching ? "Retrying..." : "Retry"}
                </Button>
              </div>
            )}
            {!isEmployeesLoading &&
              !isEmployeesError &&
              eligibleEmployees.length === 0 && (
                <p className="text-sm text-muted-foreground" role="status">
                  No active eligible employees are available.
                </p>
              )}
          </div>
        )}
      </section>

      <div className="sticky bottom-0 z-10 flex justify-end gap-2 border-t bg-background py-3">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={
            createJobMutation.isPending ||
            assignJobMutation.isPending ||
            isWorkflowBusy
          }
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={
            createJobMutation.isPending ||
            assignJobMutation.isPending ||
            isWorkflowBusy ||
            isVerifyingBranch ||
            (Boolean(initialComplaintId) &&
              complaintPrefillStatus === "pending") ||
            (selectedTargetType === "ATM" &&
              (isAtmsLoading || isAtmsError || filteredATMs.length === 0)) ||
            (selectedTargetType === "BRANCH" &&
              Boolean(selectedBranchId) &&
              (isSelectedBranchLoading || isSelectedBranchFetching))
          }
        >
          {isVerifyingBranch
            ? "Verifying Branch..."
            : createJobMutation.isPending
              ? "Creating..."
              : "Create job"}
        </Button>
      </div>
    </form>
  );
}
