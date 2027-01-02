# ATM and Branch Location Workflow Index Migration

The task and request collections are shared by ATM and Branch workflows:

- `atmlocationtasks`
- `atmlocationrequests`

Legacy ATM documents without `targetType` remain ATM records. The application
resolves those records as ATM and the replacement ATM indexes continue indexing
their ObjectId `atmId` fields. Branch documents use separate target-specific
indexes, so missing `atmId` fields cannot collide with one another.

## Index definitions

The prior task index is normally `atmId_1`, unique on `{ atmId: 1 }` for
`{ active: true }`. The prior request index is `atmId_pending_unique`, unique on
`{ atmId: 1 }` for `{ status: "PENDING" }`. The older request migration may also
have left an `atmId_1` unique index without a partial filter. The migration
recognizes and drops only these exact known specifications; a same-name index
with different options stops the migration for manual review.

Replacement definitions:

| Collection | Index | Key | Unique partial filter |
| --- | --- | --- | --- |
| `atmlocationtasks` | `atmId_active_unique_v2` | `{ atmId: 1 }` | `active: true`, `atmId` is an ObjectId |
| `atmlocationtasks` | `branchId_active_unique` | `{ branchId: 1 }` | `active: true`, `targetType: "BRANCH"`, `branchId` is an ObjectId |
| `atmlocationrequests` | `atmId_pending_unique_v2` | `{ atmId: 1 }` | `status: "PENDING"`, `atmId` is an ObjectId |
| `atmlocationrequests` | `branchId_pending_unique` | `{ branchId: 1 }` | `status: "PENDING"`, `targetType: "BRANCH"`, `branchId` is an ObjectId |

The ATM filters intentionally do not require `targetType`, retaining
compatibility with historical ATM records. The ObjectId type filters exclude
missing and null target references from unique-index collisions.

## Fresh database index provisioning

The ATM Location Task and ATM Location Request schemas set `autoIndex: false`
because these indexes are managed by an operator-reviewed process. The reviewed
workflow migration provisions and verifies the four unique indexes above. On a
fresh database, the supporting non-unique schema indexes below are not created
by that migration. Provision them manually before normal workflow traffic to
retain query-performance parity with existing databases:

| Collection | Key | Default index name |
| --- | --- | --- |
| `atmlocationtasks` | `{ assignedEmployeeId: 1, status: 1, createdAt: -1 }` | `assignedEmployeeId_1_status_1_createdAt_-1` |
| `atmlocationtasks` | `{ status: 1, createdAt: -1 }` | `status_1_createdAt_-1` |
| `atmlocationrequests` | `{ status: 1, submittedAt: -1 }` | `status_1_submittedAt_-1` |

Check each collection's index inventory before provisioning. These indexes are
not part of the workflow readiness assertion; startup readiness continues to
enforce the four unique ATM/Branch definitions and reject legacy or unexpected
unique location indexes.

## Execution and rollout order

Do not run this migration until an operator has identified the exact database,
verified a restorable backup, scheduled a location-workflow write pause, and
approved the operation. This implementation has not inspected a deployed
database and does not run this migration automatically.

1. Stop location task/request writes and take a verified database backup.
2. Run the script without `--apply` against the intended database. This is a
   read-only dry run: it reports index specifications and checks duplicate
   active tasks and pending requests independently for ATM and Branch targets.
3. Resolve any duplicates or unknown/mismatched index definitions manually;
   the script never edits documents.
4. Review the proposed output and preserve it with the migration record.
5. With the write pause still in place, explicitly apply:

   ```sh
   npm run atm-location-workflow:migrate-indexes -- \
     --target-database=<database-name> \
     --apply \
     --confirm=APPLY-ATM-BRANCH-LOCATION-WORKFLOW-INDEXES \
     --backup-confirmed \
     --writes-quiesced
   ```

6. The script creates and verifies all four replacement indexes before it
   drops any recognized legacy index. It then verifies the final state. On any
   mismatch it stops; it will not drop an index whose exact definition is not
   known.
7. Start the application. Startup fails fast before model index initialization
   if a known incompatible legacy index remains, and verifies all replacement
   definitions before serving requests.
8. Resume writes only after startup and the post-migration verification pass.

## Rollback

The safest application rollback is to deploy the prior application version
while retaining all four replacement indexes. ATM reads/writes continue to use
the `atmId` indexes, and the additional Branch indexes are harmless.

Do not restore an old ATM-only unique index while Branch records exist in these
collections: missing `atmId` values could collide. Removing Branch history is
not an acceptable rollback. If index rollback is required, first stop writes,
take another verified backup, prove there are no Branch task/request documents
or Branch references, and have an operator review a separate reversal plan.
The migration script intentionally has no automatic destructive rollback.

## Known incompatible replacement indexes

The development database may contain the earlier replacement names with
`{ $exists: true }` filters. These exact specifications are recognized:

- `atmId_active_unique_v2`
- `branchId_active_unique`
- `atmId_pending_unique_v2`
- `branchId_pending_unique`

The script does not treat a similarly named but altered index as compatible.
Any unknown key, uniqueness, name, collection or partial-filter specification
stops migration without changing indexes or documents.

The controlled apply sequence is:

1. Verify the exact database and run duplicate/malformed-target preflight.
2. Preserve exact final `$type` indexes already present.
3. Under write quiescence, drop each exact incompatible `$exists` replacement
   index by name.
4. Create and verify each missing final `$type` replacement index.
5. Re-read all indexes and preserve unrelated indexes.
6. Drop only exact known legacy uniqueness definitions.
7. Run exact final verification and keep startup readiness checks enabled.

Legacy ATM records without `targetType` remain covered by the new ATM
ObjectId partial indexes. Missing and malformed target fields are never
indexed as valid ATM or Branch targets.

For an interrupted migration:

- If an incompatible index was dropped but its replacement was not created,
  rerun the migration after the write pause; it recreates the missing index.
- If a final replacement exists and legacy indexes remain, rerun; it preserves
  the replacement and removes only the exact legacy definitions.
- If an unknown index or mismatch appears, stop and review it manually; rerun
  is not allowed to guess or drop it.
