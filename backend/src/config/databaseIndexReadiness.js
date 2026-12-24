import mongoose from "mongoose";
import District from "../modules/districts/district.models.js";
import ATMLocationRequest from "../modules/atms/atmLocationRequest.model.js";
import ATMLocationTask from "../modules/atms/atmLocationTask.model.js";
import {
  assertLocationWorkflowIndexesReady,
  assertNoKnownLegacyLocationWorkflowIndexes,
  inspectLocationWorkflowIndexes,
} from "./locationWorkflowIndexSpecs.js";

export const createDatabaseIndexInitializer = ({
  models,
  districtModel = District,
  locationWorkflowModels = null,
}) => {
  let initialization;

  return () => {
    if (!initialization) {
      initialization = (async () => {
        const registeredModels = models ?? Object.values(mongoose.models);
        if (locationWorkflowModels) {
          const existingLocationIndexes = await inspectLocationWorkflowIndexes({
            tasksCollection: locationWorkflowModels.tasks.collection,
            requestsCollection: locationWorkflowModels.requests.collection,
          });
          assertNoKnownLegacyLocationWorkflowIndexes(existingLocationIndexes);
        }
        await Promise.all(registeredModels.map((Model) => Model.init()));
        if (locationWorkflowModels) {
          const initializedLocationIndexes =
            await inspectLocationWorkflowIndexes({
              tasksCollection: locationWorkflowModels.tasks.collection,
              requestsCollection: locationWorkflowModels.requests.collection,
            });
          assertLocationWorkflowIndexesReady(initializedLocationIndexes);
        }

        // District deliberately disables Mongoose autoIndex because its
        // geography indexes are managed explicitly. Build its declared
        // indexes only after the model collection is initialized.
        for (const [fields, options] of districtModel.schema.indexes()) {
          await districtModel.collection.createIndex(fields, options);
        }

        return {
          initializedModels: registeredModels.map((Model) => Model.modelName),
          districtIndexes: districtModel.schema.indexes().length,
        };
      })();
    }
    return initialization;
  };
};

export const initializeDatabaseIndexes = createDatabaseIndexInitializer({
  locationWorkflowModels: {
    tasks: ATMLocationTask,
    requests: ATMLocationRequest,
  },
});
