import assert from "node:assert/strict";
import test from "node:test";
import ATM from "../src/modules/atms/atm.model.js";
import Branch from "../src/modules/branches/branch.model.js";
import { resolveJobGpsTarget } from "../src/modules/jobs/jobGpsTarget.service.js";

const branchId = "64b000000000000000000061";
const atmId = "64b000000000000000000062";

const makeBranchSnapshot = (overrides = {}) => ({
  branchId,
  branchCode: "BR-001",
  branchName: "Central Branch",
  address: "10 Main Road",
  city: "Example City",
  bankId: "64b000000000000000000063",
  bankName: "Example Bank",
  locationConfigured: true,
  location: {
    type: "Point",
    coordinates: [80.27, 13.08],
  },
  capturedAt: new Date("2026-12-10T10:00:00.000Z"),
  ...overrides,
});

const makeJob = (snapshot = makeBranchSnapshot(), overrides = {}) => ({
  _id: "64b000000000000000000064",
  targetType: "BRANCH",
  branchId,
  branchSnapshot: snapshot,
  ...overrides,
});

const makeQuery = (value) => ({
  session() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
});

const withTargetMocks = async (
  { atm, branch } = {},
  operation,
) => {
  const originalAtmFindById = ATM.findById;
  const originalBranchFindById = Branch.findById;
  let branchLookups = 0;
  ATM.findById = () => Promise.resolve(atm ?? null);
  Branch.findById = () => {
    branchLookups += 1;
    return makeQuery(branch ?? null);
  };
  try {
    await operation(() => branchLookups);
  } finally {
    ATM.findById = originalAtmFindById;
    Branch.findById = originalBranchFindById;
  }
};

test("configured Branch snapshot is authoritative and accepts zero coordinates", async () => {
  const changedBranch = {
    _id: branchId,
    locationConfigured: true,
    location: { type: "Point", coordinates: [81, 14] },
  };
  await withTargetMocks({ branch: changedBranch }, async (branchLookups) => {
    const target = await resolveJobGpsTarget(
      makeJob(makeBranchSnapshot({ location: {
        type: "Point",
        coordinates: [0, 0],
      } })),
    );

    assert.equal(target.targetType, "BRANCH");
    assert.equal(target.targetId, branchId);
    assert.equal(target.latitude, 0);
    assert.equal(target.longitude, 0);
    assert.equal(target.locationSource, "BRANCH_SNAPSHOT");
    assert.equal(branchLookups(), 0);
  });
});

test("unconfigured Branch snapshot resolves current configured Branch coordinates", async () => {
  await withTargetMocks(
    {
      branch: {
        _id: branchId,
        locationConfigured: true,
        location: { type: "Point", coordinates: [80.27, 13.08] },
      },
    },
    async (branchLookups) => {
      const target = await resolveJobGpsTarget(
        makeJob(
          makeBranchSnapshot({
            locationConfigured: false,
            location: undefined,
          }),
        ),
      );

      assert.equal(target.locationSource, "BRANCH_CURRENT_FALLBACK");
      assert.equal(target.longitude, 80.27);
      assert.equal(target.latitude, 13.08);
      assert.equal(branchLookups(), 1);
    },
  );
});

test("missing Branch snapshot fails closed without loading the live Branch", async () => {
  await withTargetMocks({}, async (branchLookups) => {
    await assert.rejects(
      resolveJobGpsTarget(makeJob(null)),
      {
        statusCode: 409,
        message:
          "Branch GPS target snapshot is invalid. Review the Branch Job target before continuing.",
      },
    );
    assert.equal(branchLookups(), 0);
  });
});

test("malformed configured snapshot does not fall back to the live Branch", async () => {
  await withTargetMocks(
    {
      branch: {
        _id: branchId,
        locationConfigured: true,
        location: { type: "Point", coordinates: [80.27, 13.08] },
      },
    },
    async (branchLookups) => {
      await assert.rejects(
        resolveJobGpsTarget(
          makeJob(
            makeBranchSnapshot({
              location: { type: "Point", coordinates: [181, 13.08] },
            }),
          ),
        ),
        { statusCode: 409 },
      );
      assert.equal(branchLookups(), 0);
    },
  );
});

test("configured Branch snapshots reject out-of-range latitude and longitude", async (t) => {
  const invalidCoordinates = [
    [181, 13.08],
    [80.27, -91],
  ];

  for (const coordinates of invalidCoordinates) {
    await t.test(coordinates.join(","), async () => {
      await withTargetMocks(
        {
          branch: {
            _id: branchId,
            locationConfigured: true,
            location: { type: "Point", coordinates: [80.27, 13.08] },
          },
        },
        async (branchLookups) => {
          await assert.rejects(
            resolveJobGpsTarget(
              makeJob(
                makeBranchSnapshot({
                  location: { type: "Point", coordinates },
                }),
              ),
            ),
            { statusCode: 409 },
          );
          assert.equal(branchLookups(), 0);
        },
      );
    });
  }
});

test("malformed or inconsistent unconfigured snapshot fails before fallback", async () => {
  await withTargetMocks(
    {
      branch: {
        _id: branchId,
        locationConfigured: true,
        location: { type: "Point", coordinates: [80.27, 13.08] },
      },
    },
    async (branchLookups) => {
      await assert.rejects(
        resolveJobGpsTarget(
          makeJob(
            makeBranchSnapshot({
              locationConfigured: false,
              location: { type: "Point", coordinates: [80.27, 13.08] },
            }),
          ),
        ),
        { statusCode: 409 },
      );
      assert.equal(branchLookups(), 0);
    },
  );
});

test("fallback fails closed for missing, unconfigured, or invalid live Branch GPS", async (t) => {
  const invalidBranches = [
    { name: "missing Branch", branch: null },
    {
      name: "unconfigured Branch",
      branch: { _id: branchId, locationConfigured: false },
    },
    {
      name: "invalid Branch coordinates",
      branch: {
        _id: branchId,
        locationConfigured: true,
        location: { type: "Point", coordinates: [80.27, 91] },
      },
    },
    {
      name: "different linked Branch",
      branch: {
        _id: "64b000000000000000000065",
        locationConfigured: true,
        location: { type: "Point", coordinates: [80.27, 13.08] },
      },
    },
  ];

  for (const { name, branch } of invalidBranches) {
    await t.test(name, async () => {
      await withTargetMocks({ branch }, async () => {
        await assert.rejects(
          resolveJobGpsTarget(
            makeJob(
              makeBranchSnapshot({
                locationConfigured: false,
                location: undefined,
              }),
            ),
          ),
        );
      });
    });
  }
});

test("ATM resolution uses the current ATM location", async () => {
  await withTargetMocks(
    {
      atm: {
        _id: atmId,
        atmId: "ATM-001",
        locationConfigured: true,
        location: { type: "Point", coordinates: [0, 0] },
      },
    },
    async () => {
      const target = await resolveJobGpsTarget({
        targetType: "ATM",
        atmId,
      });

      assert.equal(target.targetType, "ATM");
      assert.equal(target.targetId, atmId);
      assert.equal(target.latitude, 0);
      assert.equal(target.longitude, 0);
      assert.equal(target.locationSource, "ATM_CURRENT");
    },
  );
});
