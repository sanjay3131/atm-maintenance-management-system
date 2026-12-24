import { isDeepStrictEqual } from "node:util";

const index = (name, key, unique, partialFilterExpression) => ({
  name,
  key,
  unique,
  ...(partialFilterExpression ? { partialFilterExpression } : {}),
});

export const LOCATION_WORKFLOW_INDEXES = {
  tasks: {
    collectionName: "atmlocationtasks",
    required: [
      index("atmId_active_unique_v2", { atmId: 1 }, true, {
        active: true,
        atmId: { $type: "objectId" },
      }),
      index("branchId_active_unique", { branchId: 1 }, true, {
        active: true,
        targetType: "BRANCH",
        branchId: { $type: "objectId" },
      }),
    ],
    legacy: [
      index("atmId_1", { atmId: 1 }, true, { active: true }),
    ],
    incompatible: [
      index("atmId_active_unique_v2", { atmId: 1 }, true, {
        active: true,
        atmId: { $exists: true },
      }),
      index("branchId_active_unique", { branchId: 1 }, true, {
        active: true,
        targetType: "BRANCH",
        branchId: { $exists: true },
      }),
    ],
  },
  requests: {
    collectionName: "atmlocationrequests",
    required: [
      index("atmId_pending_unique_v2", { atmId: 1 }, true, {
        status: "PENDING",
        atmId: { $type: "objectId" },
      }),
      index("branchId_pending_unique", { branchId: 1 }, true, {
        status: "PENDING",
        targetType: "BRANCH",
        branchId: { $type: "objectId" },
      }),
    ],
    legacy: [
      index("atmId_pending_unique", { atmId: 1 }, true, {
        status: "PENDING",
      }),
      index("atmId_1", { atmId: 1 }, true),
    ],
    incompatible: [
      index("atmId_pending_unique_v2", { atmId: 1 }, true, {
        status: "PENDING",
        atmId: { $exists: true },
      }),
      index("branchId_pending_unique", { branchId: 1 }, true, {
        status: "PENDING",
        targetType: "BRANCH",
        branchId: { $exists: true },
      }),
    ],
  },
};

const indexMetadata = new Set(["v", "ns", "background"]);

export const indexSpecificationOf = (value) =>
  Object.fromEntries(
    Object.entries(value).filter(([key]) => !indexMetadata.has(key)),
  );

export const matchesLocationWorkflowIndex = (actual, expected) =>
  isDeepStrictEqual(indexSpecificationOf(actual), expected);

export const classifyLocationWorkflowIndex = (kind, candidate) => {
  const definitions = LOCATION_WORKFLOW_INDEXES[kind];
  if (!candidate || !definitions) return "unknown";
  for (const required of definitions.required) {
    if (
      candidate.name === required.name &&
      matchesLocationWorkflowIndex(candidate, required)
    ) {
      return "required";
    }
  }
  for (const incompatible of definitions.incompatible) {
    if (
      candidate.name === incompatible.name &&
      matchesLocationWorkflowIndex(candidate, incompatible)
    ) {
      return "incompatible";
    }
  }
  for (const legacy of definitions.legacy) {
    if (
      candidate.name === legacy.name &&
      matchesLocationWorkflowIndex(candidate, legacy)
    ) {
      return "legacy";
    }
  }
  return "unknown";
};

export const listLocationWorkflowIndexes = async (collection) =>
  collection.listIndexes().toArray().catch((error) => {
    if (error.codeName === "NamespaceNotFound") return [];
    throw error;
  });

export const inspectLocationWorkflowIndexes = async ({
  tasksCollection,
  requestsCollection,
}) => {
  const [tasks, requests] = await Promise.all([
    listLocationWorkflowIndexes(tasksCollection),
    listLocationWorkflowIndexes(requestsCollection),
  ]);
  return { tasks, requests };
};

export const assertLocationWorkflowIndexesReady = (indexes) => {
  const problems = [];
  for (const [kind, definitions] of Object.entries(
    LOCATION_WORKFLOW_INDEXES,
  )) {
    const actual = indexes[kind];
    for (const required of definitions.required) {
      const match = actual.find((candidate) => candidate.name === required.name);
      if (!match || !matchesLocationWorkflowIndex(match, required)) {
        problems.push(`missing or incompatible ${kind} index ${required.name}`);
      }
    }
    for (const legacy of definitions.legacy) {
      const match = actual.find((candidate) => candidate.name === legacy.name);
      if (match) {
        problems.push(`incompatible legacy ${kind} index ${legacy.name} remains`);
      }
    }
    const permitted = [...definitions.required, ...definitions.legacy];
    for (const candidate of actual) {
      if (
        candidate.unique &&
        ("atmId" in candidate.key || "branchId" in candidate.key) &&
        !permitted.some((known) =>
          matchesLocationWorkflowIndex(candidate, known),
        )
      ) {
        problems.push(
          `unrecognized unique ${kind} index ${candidate.name} targets location references`,
        );
      }
    }
  }
  if (problems.length) {
    throw new Error(
      `ATM/Branch location workflow indexes are not ready: ${problems.join("; ")}. ` +
        "Run the reviewed location workflow index migration before starting this application.",
    );
  }
};

export const assertNoKnownLegacyLocationWorkflowIndexes = (indexes) => {
  const found = [];
  const incompatible = [];
  for (const [kind, definitions] of Object.entries(
    LOCATION_WORKFLOW_INDEXES,
  )) {
    for (const legacy of definitions.legacy) {
      const match = indexes[kind].find(
        (candidate) => candidate.name === legacy.name,
      );
      if (!match) continue;
      if (!matchesLocationWorkflowIndex(match, legacy)) {
        throw new Error(
          `Known legacy ${kind} index ${legacy.name} has an unexpected definition; manual review is required.`,
        );
      }
      found.push(`${kind}:${legacy.name}`);
    }
    for (const knownIncompatible of definitions.incompatible) {
      const match = indexes[kind].find(
        (candidate) => candidate.name === knownIncompatible.name,
      );
      if (
        match &&
        matchesLocationWorkflowIndex(match, knownIncompatible)
      ) {
        incompatible.push(`${kind}:${knownIncompatible.name}`);
      }
    }
    const permitted = [
      ...definitions.required,
      ...definitions.legacy,
      ...definitions.incompatible,
    ];
    for (const candidate of indexes[kind]) {
      if (
        candidate.unique &&
        ("atmId" in candidate.key || "branchId" in candidate.key) &&
        !permitted.some((known) =>
          matchesLocationWorkflowIndex(candidate, known),
        )
      ) {
        throw new Error(
          `Unrecognized unique ${kind} index ${candidate.name} targets location references; manual review is required.`,
        );
      }
    }
  }
  if (incompatible.length) {
    throw new Error(
      `Incompatible $exists replacement location indexes found (${incompatible.join(", ")}). ` +
        "Stop startup and run the reviewed ATM/Branch location index migration.",
    );
  }
  if (found.length) {
    throw new Error(
      `Incompatible legacy ATM location indexes found (${found.join(", ")}). ` +
        "Stop startup and run the reviewed ATM/Branch location index migration.",
    );
  }
};
