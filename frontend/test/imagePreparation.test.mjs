import test from "node:test";
import assert from "node:assert/strict";
import {
  ImagePreparationError,
  prepareImageForUpload,
} from "../src/features/jobs/utils/imagePreparation.ts";

const MiB = 1024 * 1024;

const makeFile = (type, name = "photo.jpg", size = 100) =>
  new File([new Uint8Array(size)], name, {
    type,
    lastModified: 123,
  });

const makeEnvironment = ({
  width = 1000,
  height = 800,
  blobSize = ({ width: canvasWidth, height: canvasHeight, quality }) =>
    Math.round(canvasWidth * canvasHeight * quality * 0.5),
  failBlob = false,
} = {}) => {
  const canvases = [];
  const rendered = [];
  const sources = [];
  return {
    canvases,
    rendered,
    sources,
    createImageBitmap: async (file, options) => {
      const source = {
        width,
        height,
        fileSize: file.size,
        imageOrientation: options?.imageOrientation,
        closeCalls: 0,
        close() {
          this.closeCalls += 1;
        },
      };
      sources.push(source);
      return source;
    },
    createCanvas: () => {
      const canvas = {
        width: 0,
        height: 0,
        source: undefined,
        getContext: () => ({
          fillRect() {},
          drawImage(source) {
            canvas.source = source;
          },
        }),
        toBlob(callback, _type, quality) {
          const size = blobSize({
            width: canvas.width,
            height: canvas.height,
            quality,
            fileSize: canvas.source?.fileSize,
            sourceWidth: canvas.source?.width,
            sourceHeight: canvas.source?.height,
          });
          rendered.push({
            width: canvas.width,
            height: canvas.height,
            quality,
            size,
            imageOrientation: canvas.source?.imageOrientation,
          });
          if (failBlob) {
            callback(null);
            return;
          }
          callback(new Blob([new Uint8Array(size)], { type: "image/jpeg" }));
        },
      };
      canvases.push(canvas);
      return canvas;
    },
    createObjectURL: () => "blob:source",
    revokeObjectURL: () => {},
  };
};

test("keeps small images intact unless dimensions need to be limited", async () => {
  const environment = makeEnvironment({ width: 800, height: 600 });
  const file = makeFile("image/png", "photo.png", 2 * MiB);
  const result = await prepareImageForUpload(file, {}, environment);

  assert.equal(result, file);
  assert.equal(environment.rendered.length, 0);
  assert.equal(environment.sources[0].closeCalls, 1);
});

test("resizes large images proportionally when a dimension limit is requested", async () => {
  const environment = makeEnvironment({ width: 4000, height: 2000 });
  await prepareImageForUpload(
    makeFile("image/jpeg"),
    { maxDimension: 1920, targetSize: 1_500_000 },
    environment,
  );

  assert.deepEqual(
    [environment.rendered[0].width, environment.rendered[0].height],
    [1920, 960],
  );
});

test("reduces dimensions only after lowering quality and keeps aspect ratio", async () => {
  const environment = makeEnvironment({
    width: 4000,
    height: 3000,
    blobSize: ({ width, height }) => width * height,
  });
  const result = await prepareImageForUpload(
    makeFile("image/png", "diagram.png"),
    { maxDimension: 1920, targetSize: 400_000, minDimension: 640 },
    environment,
  );

  assert.ok(result.size <= 400_000);
  const firstResize = environment.rendered.findIndex(
    ({ width }) => width < 1920,
  );
  assert.ok(firstResize > 0);
  assert.equal(environment.rendered[firstResize - 1].quality, 0.6);
  assert.equal(environment.rendered[firstResize].quality, 0.95);
  const finalRender = environment.rendered.at(-1);
  assert.ok(finalRender.width < 1920);
  assert.ok(Math.abs(finalRender.width / finalRender.height - 4 / 3) < 0.01);
});

test("supports 2, 5, 8, 15, and 25 MiB images without exceeding 4.8 MiB", async () => {
  const sizesMiB = [2, 5, 8, 15, 25];
  const results = [];

  for (const sizeMiB of sizesMiB) {
    const environment = makeEnvironment({
      width: 4000,
      height: 3000,
      blobSize: ({ fileSize, quality, width, height, sourceWidth, sourceHeight }) =>
        Math.ceil(
          fileSize *
            (quality / 0.95) *
            (width / sourceWidth) *
            (height / sourceHeight),
        ),
    });
    const original = makeFile(
      "image/jpeg",
      `photo-${sizeMiB}mb.jpg`,
      sizeMiB * MiB,
    );
    const prepared = await prepareImageForUpload(original, {}, environment);
    results.push({
      inputMiB: sizeMiB,
      outputMiB: prepared.size / MiB,
      originalDimensions: [4000, 3000],
      preparedDimensions: environment.rendered.length
        ? [
            environment.rendered.at(-1).width,
            environment.rendered.at(-1).height,
          ]
        : [4000, 3000],
    });

    assert.ok(prepared.size <= Math.floor(4.8 * MiB));
    assert.ok(prepared.size <= 5 * MiB);
    assert.deepEqual(environment.sources.map(({ closeCalls }) => closeCalls), [1]);
    if (sizeMiB === 2) {
      assert.equal(prepared, original);
      assert.deepEqual(environment.rendered, []);
    } else {
      assert.equal(prepared.type, "image/jpeg");
      assert.ok(environment.rendered[0].quality === 0.95);
      assert.deepEqual(
        [environment.rendered[0].width, environment.rendered[0].height],
        [4000, 3000],
      );
    }
  }

  assert.equal(results.length, sizesMiB.length);
});

test("preserves portrait orientation and proportionally resizes a portrait image", async () => {
  const environment = makeEnvironment({
    width: 3000,
    height: 4000,
    blobSize: ({ fileSize, quality, width, height, sourceWidth, sourceHeight }) =>
      Math.ceil(
        fileSize *
          (quality / 0.95) *
          (width / sourceWidth) *
          (height / sourceHeight),
      ),
  });
  await prepareImageForUpload(
    makeFile("image/webp", "portrait.webp", 15 * MiB),
    {},
    environment,
  );

  assert.equal(environment.rendered[0].imageOrientation, "from-image");
  const finalRender = environment.rendered.at(-1);
  assert.ok(finalRender.height > finalRender.width);
  assert.ok(Math.abs(finalRender.width / finalRender.height - 3 / 4) < 0.01);
});

test("rejects unsupported formats before decoding", async () => {
  const environment = makeEnvironment();

  await assert.rejects(
    prepareImageForUpload(
      makeFile("application/pdf", "photo.pdf"),
      {},
      environment,
    ),
    (error) =>
      error instanceof ImagePreparationError &&
      /JPEG, PNG, and WebP/.test(error.message),
  );
  assert.equal(environment.sources.length, 0);
});

test("rejects corrupt images and always releases decoded sources", async () => {
  const environment = makeEnvironment({ failBlob: true });

  await assert.rejects(
    prepareImageForUpload(
      makeFile("image/webp", "large.webp", 6 * MiB),
      {},
      environment,
    ),
    (error) =>
      error instanceof ImagePreparationError &&
      /compression failed/.test(error.message),
  );
  assert.equal(environment.sources[0].closeCalls, 1);
  assert.ok(environment.canvases.every(({ width, height }) => width === 0 && height === 0));
});

test("rejects files that cannot be decoded as images", async () => {
  const environment = {
    ...makeEnvironment(),
    createImageBitmap: async () => {
      throw new Error("decode failed");
    },
    createImage: () => {
      const image = {
        naturalWidth: 0,
        naturalHeight: 0,
        set src(_value) {
          queueMicrotask(() => image.onerror?.());
        },
      };
      return image;
    },
  };

  await assert.rejects(
    prepareImageForUpload(
      makeFile("image/jpeg", "corrupt.jpg"),
      {},
      environment,
    ),
    (error) =>
      error instanceof ImagePreparationError &&
      /corrupt/.test(error.message),
  );
});

test("keeps the original supported file when it is already within the target", async () => {
  const environment = makeEnvironment();
  const file = makeFile("image/webp", "original.webp", 2 * MiB);

  const result = await prepareImageForUpload(file, {}, environment);

  assert.equal(result, file);
  assert.equal(result.type, "image/webp");
  assert.equal(environment.rendered.length, 0);
});

test("fails rather than returning an output above the configured limit", async () => {
  const environment = makeEnvironment({
    width: 4000,
    height: 3000,
    blobSize: () => 500_000,
  });

  await assert.rejects(
    prepareImageForUpload(
      makeFile("image/jpeg", "uncompressible.jpg", 6 * MiB),
      { targetSize: 400_000, minDimension: 640 },
      environment,
    ),
    (error) =>
      error instanceof ImagePreparationError &&
      /below the upload size limit/.test(error.message),
  );
  assert.ok(environment.rendered.at(-1).width <= 640);
});

test("cancels preparation through AbortSignal", async () => {
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    prepareImageForUpload(
      makeFile("image/jpeg"),
      { signal: controller.signal },
      makeEnvironment(),
    ),
    (error) =>
      error instanceof ImagePreparationError &&
      /cancelled/.test(error.message),
  );
});
