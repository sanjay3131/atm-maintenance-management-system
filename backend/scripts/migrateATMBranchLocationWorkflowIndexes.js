import process from "node:process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import dotenv from "dotenv";
import {
  LOCATION_WORKFLOW_INDEXES,
  assertLocationWorkflowIndexesReady,
  classifyLocationWorkflowIndex,
  inspectLocationWorkflowIndexes,
  matchesLocationWorkflowIndex,
} from "../src/config/locationWorkflowIndexSpecs.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDirectory, "../.env") });

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

const confirmation = "APPLY-ATM-BRANCH-LOCATION-WORKFLOW-INDEXES";
const args = new Set(process.argv.slice(2));
const valueFor = (prefix) =>
  process.argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
const targetDatabase = valueFor("--target-database=");
const apply = args.has("--apply");
const help = args.has("--help");

const fail = (message) => {
  throw new Error(message);
};

const readIndexes = async (collection) =>
  collection.listIndexes().toArray().catch((error) => {
    if (error.codeName === "NamespaceNotFound") return [];
    throw error;
  });

const duplicateGroups = async (collection, match, field) =>
  collection
    .aggregate([
      { $match: match },
      { $group: { _id: `$${field}`, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $limit: 20 },
    ])
    .toArray();

const preflightDuplicates = async (collections) => {
  const checks = [
    ["active ATM tasks", collections.tasks, { active: true, atmId: { $type: "objectId" } }, "atmId"],
    ["active Branch tasks", collections.tasks, { active: true, targetType: "BRANCH", branchId: { $type: "objectId" } }, "branchId"],
    ["pending ATM requests", collections.requests, { status: "PENDING", atmId: { $type: "objectId" } }, "atmId"],
    ["pending Branch requests", collections.requests, { status: "PENDING", targetType: "BRANCH", branchId: { $type: "objectId" } }, "branchId"],
  ];
  const duplicates = [];
  for (const [label, collection, match, field] of checks) {
    const found = await duplicateGroups(collection, match, field);
    if (found.length) duplicates.push({ label, found });
  }
  if (duplicates.length) {
    fail(
      `Duplicate location workflow targets must be resolved manually before index changes; no documents were changed: ${JSON.stringify(duplicates)}`,
    );
  }
};

const preflightMalformedTargets = async (collections) => {
  const problems = [];
  for (const [label, collection] of [
    ["task", collections.tasks],
    ["request", collections.requests],
  ]) {
    const invalid = await collection
      .find(
        {
          $or: [
            { targetType: { $exists: true, $nin: ["ATM", "BRANCH"] } },
            {
              targetType: "ATM",
              $or: [
                { atmId: { $not: { $type: "objectId" } } },
                { branchId: { $type: "objectId" } },
              ],
            },
            {
              targetType: "BRANCH",
              $or: [
                { branchId: { $not: { $type: "objectId" } } },
                { atmId: { $type: "objectId" } },
              ],
            },
            {
              targetType: { $exists: false },
              $or: [
                { atmId: { $not: { $type: "objectId" } } },
                { branchId: { $type: "objectId" } },
              ],
            },
          ],
        },
        { projection: { _id: 1 } },
      )
      .limit(20)
      .toArray();
    if (invalid.length) {
      problems.push({
        label,
        count: await collection.countDocuments({
          $or: [
            { targetType: { $exists: true, $nin: ["ATM", "BRANCH"] } },
            {
              targetType: "ATM",
              $or: [
                { atmId: { $not: { $type: "objectId" } } },
                { branchId: { $type: "objectId" } },
              ],
            },
            {
              targetType: "BRANCH",
              $or: [
                { branchId: { $not: { $type: "objectId" } } },
                { atmId: { $type: "objectId" } },
              ],
            },
            {
              targetType: { $exists: false },
              $or: [
                { atmId: { $not: { $type: "objectId" } } },
                { branchId: { $type: "objectId" } },
              ],
            },
          ],
        }),
        sampleIds: invalid.map((record) => String(record._id)),
      });
    }
  }
  if (problems.length) {
    fail(
      `Malformed or mixed location targets require manual resolution; no indexes or documents were changed: ${JSON.stringify(problems)}`,
    );
  }
};

const verifyKnownIndexDefinitions = (indexes) => {
  for (const [kind, definitions] of Object.entries(LOCATION_WORKFLOW_INDEXES)) {
    for (const candidate of indexes[kind]) {
      if (
        !candidate.unique ||
        !("atmId" in candidate.key || "branchId" in candidate.key)
      ) {
        continue;
      }
      const classification = classifyLocationWorkflowIndex(kind, candidate);
      if (classification === "unknown") {
        fail(
          `Unexpected or unknown unique ${kind} index ${candidate.name} targets a location reference; no indexes or documents were changed. ${JSON.stringify(candidate)}`,
        );
      }
    }
  }
};

const createAndVerifyRequiredIndexes = async (collections) => {
  for (const [kind, definitions] of Object.entries(LOCATION_WORKFLOW_INDEXES)) {
    for (const index of definitions.required) {
      const indexes = await readIndexes(collections[kind]);
      const sameName = indexes.find((candidate) => candidate.name === index.name);
      if (sameName) {
        if (matchesLocationWorkflowIndex(sameName, index)) continue;
        const incompatible = definitions.incompatible.find(
          (known) => known.name === index.name,
        );
        if (
          !incompatible ||
          !matchesLocationWorkflowIndex(sameName, incompatible)
        ) {
          fail(
            `Existing ${kind} index ${index.name} is neither exact compatible nor a known $exists replacement`,
          );
        }
        await collections[kind].dropIndex(index.name);
      }
      await collections[kind].createIndex(index.key, {
        name: index.name,
        unique: index.unique,
        partialFilterExpression: index.partialFilterExpression,
      });
    }
  }
  const created = await inspectLocationWorkflowIndexes({
    tasksCollection: collections.tasks,
    requestsCollection: collections.requests,
  });
  for (const [kind, definitions] of Object.entries(LOCATION_WORKFLOW_INDEXES)) {
    for (const index of definitions.required) {
      const actual = created[kind].find(
        (candidate) => candidate.name === index.name,
      );
      if (!actual || !matchesLocationWorkflowIndex(actual, index)) {
        fail(`Could not verify required ${kind} index ${index.name}`);
      }
    }
  }
};

const removeKnownLegacyIndexes = async (collections) => {
  for (const [kind, definitions] of Object.entries(LOCATION_WORKFLOW_INDEXES)) {
    const indexes = await readIndexes(collections[kind]);
    for (const legacy of definitions.legacy) {
      const actual = indexes.find((candidate) => candidate.name === legacy.name);
      if (!actual) continue;
      if (!matchesLocationWorkflowIndex(actual, legacy)) {
        fail(
          `Refusing to drop ${kind} index ${legacy.name}: its exact known definition does not match`,
        );
      }
      await collections[kind].dropIndex(legacy.name);
    }
  }
};

const main = async () => {
  if (help) {
    console.log(
      [
        "Dry run: npm run atm-location-workflow:migrate-indexes -- --target-database=<name>",
        `Apply:   npm run atm-location-workflow:migrate-indexes -- --target-database=<name> --apply --confirm=${confirmation} --backup-confirmed --writes-quiesced`,
        "Apply requires a verified backup, stopped location-workflow writes, and an exact database-name match.",
      ].join("\n"),
    );
    return;
  }
  if (!process.env.MONGODB_URL) fail("MONGODB_URL is required");
  if (!targetDatabase) fail("--target-database=<database-name> is required");
  if (
    apply &&
    (valueFor("--confirm=") !== confirmation ||
      !args.has("--backup-confirmed") ||
      !args.has("--writes-quiesced"))
  ) {
    fail(
      `Apply requires --confirm=${confirmation}, --backup-confirmed, and --writes-quiesced`,
    );
  }

  const uri = new URL(process.env.MONGODB_URL);
  const uriDatabase = decodeURIComponent(uri.pathname.replace(/^\/+/, ""));
  if (!uriDatabase || uriDatabase !== targetDatabase) {
    fail("The target database must exactly match the database name in MONGODB_URL");
  }

  await mongoose.connect(process.env.MONGODB_URL, {
    autoIndex: false,
    autoCreate: false,
    readPreference: "primary",
    readConcern: { level: "majority" },
    serverSelectionTimeoutMS: 10000,
  });

  const database = mongoose.connection.db;
  const collections = {
    tasks: database.collection(LOCATION_WORKFLOW_INDEXES.tasks.collectionName),
    requests: database.collection(LOCATION_WORKFLOW_INDEXES.requests.collectionName),
  };
  const before = await inspectLocationWorkflowIndexes({
    tasksCollection: collections.tasks,
    requestsCollection: collections.requests,
  });
  console.log("Current ATM/Branch location workflow indexes:");
  console.log(JSON.stringify(before, null, 2));
  verifyKnownIndexDefinitions(before);
  await preflightDuplicates(collections);
  await preflightMalformedTargets(collections);

  console.log("Approved replacement definitions:");
  console.log(
    JSON.stringify(
      Object.fromEntries(
        Object.entries(LOCATION_WORKFLOW_INDEXES).map(([kind, definitions]) => [
          kind,
          definitions.required,
        ]),
      ),
      null,
      2,
    ),
  );
  if (!apply) {
    const planned = {};
    for (const [kind, definitions] of Object.entries(LOCATION_WORKFLOW_INDEXES)) {
      planned[kind] = {
        preserve: before[kind]
          .filter((candidate) =>
            classifyLocationWorkflowIndex(kind, candidate) === "required",
          )
          .map((candidate) => candidate.name),
        replace: before[kind]
          .filter((candidate) =>
            classifyLocationWorkflowIndex(kind, candidate) === "incompatible",
          )
          .map((candidate) => candidate.name),
        create: definitions.required
          .filter(
            (required) =>
              !before[kind].some((candidate) =>
                matchesLocationWorkflowIndex(candidate, required),
              ),
          )
          .map((candidate) => candidate.name),
        removeLegacy: before[kind]
          .filter((candidate) =>
            classifyLocationWorkflowIndex(kind, candidate) === "legacy",
          )
          .map((candidate) => candidate.name),
      };
    }
    console.log("Dry-run planned operations:");
    console.log(JSON.stringify(planned, null, 2));
    console.log(
      "Dry run only. No indexes or documents were changed. Apply is intentionally gated.",
    );
    return;
  }

  await createAndVerifyRequiredIndexes(collections);
  await removeKnownLegacyIndexes(collections);
  const after = await inspectLocationWorkflowIndexes({
    tasksCollection: collections.tasks,
    requestsCollection: collections.requests,
  });
  assertLocationWorkflowIndexesReady(after);
  console.log("ATM/Branch location workflow indexes migrated and verified.");
  console.log(JSON.stringify(after, null, 2));
};

main()
  .catch((error) => {
    console.error("Location workflow index migration failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
