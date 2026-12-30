import process from "node:process";
import mongoose from "mongoose";
import "../src/config/loadBackendEnvironment.js";
import { validateMongoDatabaseTarget } from "../src/config/databaseTarget.js";
import AccountSecurityAudit from "../src/modules/users/accountSecurityAudit.model.js";
import PasswordResetAuthorization from "../src/modules/users/passwordResetAuthorization.model.js";
import {
  PASSWORD_RESET_ACTIVE_WORKFLOW_STATUSES,
  PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX,
  matchesPasswordResetLegacyAuthorizedIndex,
} from "../src/config/passwordResetWorkflowIndex.js";
import {
  analyzePasswordResetWorkflowRecords,
} from "../src/config/passwordResetWorkflowIndexMigration.js";

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const APPLY_CONFIRMATION = "APPLY-PASSWORD-RESET-WORKFLOW-INDEX";
const ROLLBACK_CONFIRMATION = "ROLLBACK-PASSWORD-RESET-WORKFLOW-INDEX";
const args = new Set(process.argv.slice(2));
const argumentValue = (prefix) =>
  process.argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
const targetDatabase = argumentValue("--target-database=");
const apply = args.has("--apply");
const rollback = args.has("--rollback");

const fail = (message) => {
  throw new Error(message);
};

const readIndexes = async (collection) =>
  collection.listIndexes().toArray().catch((error) => {
    if (error.codeName === "NamespaceNotFound") return [];
    throw error;
  });

const readActiveRecords = async (collection) =>
  collection
    .find(
      { status: { $in: PASSWORD_RESET_ACTIVE_WORKFLOW_STATUSES } },
      {
        projection: {
          _id: 1,
          targetUserId: 1,
          targetRole: 1,
          activeResetTargetUserId: 1,
          status: 1,
          expiresAt: 1,
        },
      },
    )
    .toArray();

const assertNoConflicts = (analysis) => {
  if (analysis.malformed.length || analysis.duplicates.length) {
    fail(
      `Password reset records need manual review before index migration: ${JSON.stringify({
        malformed: analysis.malformed,
        duplicates: analysis.duplicates,
      })}`,
    );
  }
};

const assertIndexNameAvailable = (indexes) => {
  const sameName = indexes.find(
    (index) => index.name === PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.name,
  );
  if (
    sameName &&
    !(
      sameName.unique === PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.unique &&
      JSON.stringify(sameName.key) ===
        JSON.stringify(PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.key) &&
      JSON.stringify(sameName.partialFilterExpression) ===
        JSON.stringify(
          PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.partialFilterExpression,
        )
    )
  ) {
    fail(
      `Index ${PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.name} exists with an unexpected definition; no changes were made`,
    );
  }
  return sameName ?? null;
};

const inspectLegacyAuthorizationIndex = (indexes) => {
  const legacy = indexes.find(
    (index) => index.name === "password_reset_one_authorized_per_user",
  );
  if (legacy && !matchesPasswordResetLegacyAuthorizedIndex(legacy)) {
    fail(
      "The legacy authorized-only index has an unexpected definition; no changes were made",
    );
  }
  return legacy ?? null;
};

const findUnrecognizedTargetUniqueIndexes = (indexes) =>
  indexes.filter(
    (index) =>
      index.unique &&
      Object.hasOwn(index.key ?? {}, "targetUserId") &&
      index.name !== "password_reset_one_authorized_per_user" &&
      index.name !== "_id_",
  );

const expireStaleRecords = async ({
  authorizationCollection,
  auditCollection,
  records,
  now,
}) => {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      for (const record of records) {
        const updated = await authorizationCollection.updateOne(
          {
            _id: record._id,
            status: record.status,
            expiresAt: { $lte: now },
          },
          {
            $set: {
              status: "expired",
              activeResetTargetUserId: null,
              otpChallengeId: null,
              otpHash: null,
              otpIssuedAt: null,
              otpExpiresAt: null,
              otpDispatchAttemptId: null,
              otpDispatchStartedAt: null,
              otpDispatchCompletedAt: null,
              otpDispatchLeaseUntil: null,
              completionAuthorizationHash: null,
              completionAuthorizationExpiresAt: null,
              completionAuthorizationConsumedAt: null,
              otpEmailDeliveryState: null,
              expiredAt: now,
            },
          },
          { session },
        );
        if (!updated.modifiedCount) continue;
        await auditCollection.insertOne(
          {
            actorId: null,
            targetId: record.targetUserId,
            authorizationId: record._id,
            eventType: "password_reset_authorization_expired",
            metadata: { targetRole: record.targetRole },
            occurredAt: now,
          },
          { session },
        );
      }
    });
  } finally {
    await session.endSession();
  }
};

const ensureIndex = async (collection) => {
  const indexes = await readIndexes(collection);
  const existing = assertIndexNameAvailable(indexes);
  if (!existing) {
    await collection.createIndex(
      PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.key,
      {
        unique: PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.unique,
        partialFilterExpression:
          PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.partialFilterExpression,
        name: PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.name,
      },
    );
  }
  const created = await readIndexes(collection);
  const verified = created.find(
    (index) => index.name === PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.name,
  );
  if (
    !verified ||
    !assertIndexNameAvailable([verified])
  ) {
    fail("The active reset workflow index could not be verified");
  }
};

const run = async () => {
  if (args.has("--help")) {
    console.log(
      [
        "Read-only dry run:",
        "  node scripts/migratePasswordResetWorkflowIndex.js --target-database=<name>",
        "Apply (requires a verified backup and paused reset writes):",
        `  node scripts/migratePasswordResetWorkflowIndex.js --target-database=<name> --apply --confirm=${APPLY_CONFIRMATION} --backup-confirmed --writes-quiesced`,
        "Rollback is refused while pending-approval or OTP-verified records exist:",
        `  node scripts/migratePasswordResetWorkflowIndex.js --target-database=<name> --rollback --confirm=${ROLLBACK_CONFIRMATION} --backup-confirmed --writes-quiesced`,
      ].join("\n"),
    );
    return;
  }
  if (!process.env.MONGODB_URL || !targetDatabase) {
    fail("MONGODB_URL and --target-database=<name> are required");
  }
  if (apply && rollback) fail("Choose either --apply or --rollback");
  if (
    (apply || rollback) &&
    (!args.has("--backup-confirmed") || !args.has("--writes-quiesced"))
  ) {
    fail("Apply and rollback require --backup-confirmed and --writes-quiesced");
  }
  if (
    apply &&
    argumentValue("--confirm=") !== APPLY_CONFIRMATION
  ) {
    fail(`Apply requires --confirm=${APPLY_CONFIRMATION}`);
  }
  if (
    rollback &&
    argumentValue("--confirm=") !== ROLLBACK_CONFIRMATION
  ) {
    fail(`Rollback requires --confirm=${ROLLBACK_CONFIRMATION}`);
  }
  validateMongoDatabaseTarget({
    mongodbUrl: process.env.MONGODB_URL,
    expectedDatabase: targetDatabase,
  });
  if (
    process.env.MONGODB_EXPECTED_DATABASE &&
    process.env.MONGODB_EXPECTED_DATABASE !== targetDatabase
  ) {
    fail("Target database does not match MONGODB_EXPECTED_DATABASE");
  }

  await mongoose.connect(process.env.MONGODB_URL, {
    autoIndex: false,
    autoCreate: false,
    readPreference: "primary",
    readConcern: { level: "majority" },
    serverSelectionTimeoutMS: 10000,
  });
  try {
    const buildInfo = await mongoose.connection.db.admin().command({
      buildInfo: 1,
    });
    if (buildInfo.versionArray?.[0] !== 8) {
      fail("This reviewed migration is limited to MongoDB 8.0");
    }

    const authorizationCollection =
      PasswordResetAuthorization.collection;
    const auditCollection = AccountSecurityAudit.collection;
    const indexes = await readIndexes(authorizationCollection);
    const existingIndex = assertIndexNameAvailable(indexes);
    const legacyAuthorizedIndex = inspectLegacyAuthorizationIndex(indexes);
    const unrecognizedTargetUniqueIndexes =
      findUnrecognizedTargetUniqueIndexes(indexes);
    if (unrecognizedTargetUniqueIndexes.length) {
      fail(
        `Unrecognized unique target-user indexes require manual review: ${JSON.stringify(
          unrecognizedTargetUniqueIndexes.map(({ name, key }) => ({ name, key })),
        )}`,
      );
    }
    const now = new Date();

    if (rollback) {
      const active = await readActiveRecords(authorizationCollection);
      const rollbackBlockers = active.filter((record) =>
        ["pendingApproval", "otpVerified"].includes(record.status),
      );
      if (rollbackBlockers.length) {
        fail(
          `Resolve pending/OTP-verified reset workflows before rollback; no index was changed: ${JSON.stringify(
            rollbackBlockers.map((record) => String(record._id)),
          )}`,
        );
      }
      if (existingIndex) {
        await authorizationCollection.dropIndex(
          PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.name,
        );
      }
      console.log(
        JSON.stringify({
          mode: "rollback",
          targetDatabase,
          droppedIndex: Boolean(existingIndex),
          activeResetMarkersRetained: true,
        }),
      );
      return;
    }

    const activeRecords = await readActiveRecords(authorizationCollection);
    let analysis = analyzePasswordResetWorkflowRecords(activeRecords, now);
    const summary = {
      mode: apply ? "apply" : "dry-run",
      targetDatabase,
      mongoMajorVersion: buildInfo.versionArray[0],
      activeRecords: analysis.activeCount,
      staleActiveRecords: analysis.expiredActiveIds,
      markerBackfillRecords: analysis.backfillIds,
      duplicateTargets: analysis.duplicates,
      malformedRecords: analysis.malformed,
      existingIndexMatches: Boolean(existingIndex),
      legacyAuthorizedIndexMatches: Boolean(legacyAuthorizedIndex),
      unrecognizedTargetUniqueIndexes: [],
      existingIndexes: indexes.map(
        ({ name, key, unique, partialFilterExpression }) => ({
          name,
          key,
          unique: Boolean(unique),
          partialFilterExpression: partialFilterExpression ?? null,
        }),
      ),
      exactIndex: PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX,
    };
    console.log(JSON.stringify(summary, null, 2));
    assertNoConflicts(analysis);
    if (!apply) return;

    if (analysis.expiredActiveIds.length) {
      const staleRecords = activeRecords.filter((record) =>
        analysis.expiredActiveIds.includes(String(record._id)),
      );
      await expireStaleRecords({
        authorizationCollection,
        auditCollection,
        records: staleRecords,
        now,
      });
    }

    const remaining = await readActiveRecords(authorizationCollection);
    analysis = analyzePasswordResetWorkflowRecords(remaining, now);
    assertNoConflicts(analysis);
    for (const record of remaining) {
      if (!analysis.backfillIds.includes(String(record._id))) continue;
      await authorizationCollection.updateOne(
        { _id: record._id, status: record.status },
        { $set: { activeResetTargetUserId: record.targetUserId } },
      );
    }
    await ensureIndex(authorizationCollection);
    console.log(
      JSON.stringify({
        mode: "apply",
        targetDatabase,
        activeResetWorkflowIndexReady: true,
        oldAuthorizedOnlyIndexRetained: true,
      }),
    );
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error) => {
  console.error(
    `[PasswordResetIndexMigration] ${error.message}`,
  );
  process.exitCode = 1;
});
