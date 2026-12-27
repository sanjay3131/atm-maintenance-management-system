import mongoose from "mongoose";
import { EMPLOYEE_USER_ID_INDEX } from "./employeeUserIdIndex.js";
import { isExitDateOnOrAfterJoiningDate } from "./employeeDates.js";

const personalDetailsSchema = new mongoose.Schema(
  {
    dateOfBirth: Date,
    bloodGroup: {
      type: String,
      enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
    },
    emergencyContactNumber: { type: String, trim: true, maxlength: 32 },
    familyContactNumber: { type: String, trim: true, maxlength: 32 },
  },
  { _id: false },
);

const insuranceDetailsSchema = new mongoose.Schema(
  {
    insuranceCompany: { type: String, trim: true, maxlength: 150 },
    policyNumber: { type: String, trim: true, maxlength: 100 },
    sumInsured: { type: Number, min: 0 },
    premiumAmount: { type: Number, min: 0 },
    policyFromDate: Date,
    policyToDate: Date,
    policyLastDate: Date,
  },
  { _id: false },
);

const employeeSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    employeeCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    designation: {
      type: String,
      required: true,
      trim: true,
    },
    department: {
      type: String,
      required: true,
      trim: true,
    },
    joiningDate: {
      type: Date,
      required: true,
    },
    effectiveExitDate: {
      type: Date,
      default: null,
    },
    employmentType: {
      type: String,
      enum: ["full-time", "part-time", "contract"],
      required: true,
    },
    status: {
      type: String,
      enum: ["active", "inactive", "on_leave", "resigned"],
      default: "active",
    },
    districtIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "District",
      },
    ],
    assignedAtmIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "ATM",
      },
    ],
    regionIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Region",
      },
    ],
    supervisorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    vehicleUsageRevision: { type: Number, min: 0, default: 0, select: false },
    salary: {
      type: Number,
    },
    personalDetails: {
      type: personalDetailsSchema,
      select: false,
    },
    insuranceDetails: {
      type: insuranceDetailsSchema,
      select: false,
    },
  },
  {
    timestamps: true,
  },
);

// employeeSchema.index({ employeeCode: 1 });

employeeSchema.index(
  EMPLOYEE_USER_ID_INDEX.fields,
  EMPLOYEE_USER_ID_INDEX.options,
);

employeeSchema.index({ status: 1 });

employeeSchema.index({ supervisorId: 1 });

employeeSchema.pre("validate", function validateEffectiveExitDate() {
  if (
    this.effectiveExitDate &&
    !isExitDateOnOrAfterJoiningDate(this.joiningDate, this.effectiveExitDate)
  ) {
    this.invalidate(
      "effectiveExitDate",
      "effectiveExitDate must be on or after joiningDate",
    );
  }
});

const Employee = mongoose.model("Employee", employeeSchema);

export default Employee;
