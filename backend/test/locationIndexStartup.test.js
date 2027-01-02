import test from "node:test";
import assert from "node:assert/strict";
import ATMLocationRequest from "../src/modules/atms/atmLocationRequest.model.js";
import ATMLocationTask from "../src/modules/atms/atmLocationTask.model.js";
import { createDatabaseIndexInitializer } from "../src/config/databaseIndexReadiness.js";
import {
  LOCATION_WORKFLOW_INDEXES,
  matchesLocationWorkflowIndex,
} from "../src/config/locationWorkflowIndexSpecs.js";

const getDeclaredIndex = (Model, name) => {
  const [key, options] = Model.schema.indexes().find(
    ([, indexOptions]) => indexOptions.name === name,
  ) ?? [];
  if (!key || !options) return null;
  return {
    name: options.name,
    key,
    unique: options.unique ?? false,
    ...(options.partialFilterExpression
      ? { partialFilterExpression: options.partialFilterExpression }
      : {}),
  };
};

const collectionWith = (indexes) => ({
  listIndexes: () => ({ toArray: async () => indexes }),
  createIndex: async () => {
    throw new Error("location workflow indexes must not be auto-created here");
  },
});

const modelWith = (modelName, collection, events) => ({
  modelName,
  collection,
  init: async () => events.push(modelName),
});

const makeInitializer = ({ taskIndexes, requestIndexes, events = [] }) => {
  const tasks = modelWith("ATMLocationTask", collectionWith(taskIndexes), events);
  const requests = modelWith("ATMLocationRequest", collectionWith(requestIndexes), events);
  const unrelated = modelWith("Bank", collectionWith([]), events);
  const initializer = createDatabaseIndexInitializer({
    models: [tasks, requests, unrelated],
    locationWorkflowModels: { tasks, requests },
    districtModel: {
      schema: { indexes: () => [] },
      collection: { createIndex: async () => {} },
    },
  });
  return { initialize: initializer, events };
};

test("location workflow schemas disable autoIndex and retain timestamps", () => {
  assert.equal(ATMLocationTask.schema.options.autoIndex, false);
  assert.equal(ATMLocationRequest.schema.options.autoIndex, false);
  assert.equal(ATMLocationTask.schema.options.timestamps, true);
  assert.equal(ATMLocationRequest.schema.options.timestamps, true);
});

test("location schemas retain exact unique ATM and Branch index definitions", () => {
  for (const [Model, definitions] of [
    [ATMLocationTask, LOCATION_WORKFLOW_INDEXES.tasks],
    [ATMLocationRequest, LOCATION_WORKFLOW_INDEXES.requests],
  ]) {
    for (const required of definitions.required) {
      assert.ok(
        matchesLocationWorkflowIndex(
          getDeclaredIndex(Model, required.name),
          required,
        ),
        `${required.name} schema definition should match the reviewed index`,
      );
    }
  }

});

test("location schemas retain existing non-unique indexes", () => {
  assert.deepEqual(
    ATMLocationTask.schema.indexes().map(([key, options]) => ({
      key,
      unique: options.unique ?? false,
    })),
    [
      { key: { atmId: 1 }, unique: true },
      { key: { branchId: 1 }, unique: true },
      { key: { assignedEmployeeId: 1, status: 1, createdAt: -1 }, unique: false },
      { key: { status: 1, createdAt: -1 }, unique: false },
    ],
  );
  assert.deepEqual(
    ATMLocationRequest.schema.indexes().map(([key, options]) => ({
      key,
      unique: options.unique ?? false,
    })),
    [
      { key: { atmId: 1 }, unique: true },
      { key: { branchId: 1 }, unique: true },
      { key: { status: 1, submittedAt: -1 }, unique: false },
    ],
  );
});

test("legacy location indexes block startup before explicit model initialization", async () => {
  const events = [];
  const { initialize } = makeInitializer({
    taskIndexes: [LOCATION_WORKFLOW_INDEXES.tasks.legacy[0]],
    requestIndexes: [LOCATION_WORKFLOW_INDEXES.requests.legacy[0]],
    events,
  });

  await assert.rejects(initialize(), /Incompatible legacy ATM location indexes found/);
  assert.deepEqual(events, []);
});

test("missing Branch indexes block startup readiness", async () => {
  const events = [];
  const { initialize } = makeInitializer({
    taskIndexes: [LOCATION_WORKFLOW_INDEXES.tasks.required[0]],
    requestIndexes: [LOCATION_WORKFLOW_INDEXES.requests.required[0]],
    events,
  });

  await assert.rejects(initialize(), /missing or incompatible tasks index branchId_active_unique/);
  assert.deepEqual(events, ["ATMLocationTask", "ATMLocationRequest", "Bank"]);
});

test("incorrect partial filters block startup readiness", async () => {
  const events = [];
  const incompatibleBranchIndex = {
    ...LOCATION_WORKFLOW_INDEXES.tasks.incompatible.find(
      (index) => index.name === "branchId_active_unique",
    ),
  };
  const { initialize } = makeInitializer({
    taskIndexes: [
      LOCATION_WORKFLOW_INDEXES.tasks.required[0],
      incompatibleBranchIndex,
    ],
    requestIndexes: LOCATION_WORKFLOW_INDEXES.requests.required,
    events,
  });

  await assert.rejects(initialize(), /Incompatible \$exists replacement location indexes found/);
  assert.deepEqual(events, []);
});

test("unexpected unique location indexes block startup", async () => {
  const events = [];
  const { initialize } = makeInitializer({
    taskIndexes: [
      ...LOCATION_WORKFLOW_INDEXES.tasks.required,
      {
        name: "unexpected_branch_unique",
        key: { branchId: 1 },
        unique: true,
        partialFilterExpression: { active: true },
      },
    ],
    requestIndexes: LOCATION_WORKFLOW_INDEXES.requests.required,
    events,
  });

  await assert.rejects(initialize(), /Unrecognized unique tasks index unexpected_branch_unique/);
  assert.deepEqual(events, []);
});

test("fully migrated indexes pass readiness without changing unrelated initialization", async () => {
  const events = [];
  const { initialize } = makeInitializer({
    taskIndexes: LOCATION_WORKFLOW_INDEXES.tasks.required,
    requestIndexes: LOCATION_WORKFLOW_INDEXES.requests.required,
    events,
  });

  const result = await initialize();
  assert.deepEqual(events, ["ATMLocationTask", "ATMLocationRequest", "Bank"]);
  assert.deepEqual(result.initializedModels, ["ATMLocationTask", "ATMLocationRequest", "Bank"]);
});
