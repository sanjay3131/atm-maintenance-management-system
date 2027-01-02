import {
  authenticatedEvidence,
  evidenceDeliveryUrl,
} from "../../config/evidenceAsset.js";

export function aged(kind, photo, now = Date.now()) {
  return (
    kind === "service" &&
    new Date(photo.uploadedAt).getTime() <= now - 30 * 86400000
  );
}

export function protectedVersion(photo) {
  return authenticatedEvidence(photo) ? String(photo.assetVersion) : null;
}

export function protectedUrl(photo, variant) {
  return evidenceDeliveryUrl(photo, variant);
}
export async function imageBytes(photo, variant, request = fetch) {
  const url = protectedUrl(photo, variant);
  const signal = AbortSignal.timeout(8000);
  const response = await request(url, { signal, redirect: "error" });
  const limit = variant === "thumbnail" ? 256000 : 2097152;
  if (
    !response.ok ||
    response.headers.get("content-type")?.split(";")[0] !== "image/jpeg" ||
    Number(response.headers.get("content-length")) > limit
  ) {
    await response.body?.cancel();
    throw Error();
  }
  let total = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > limit) throw Error();
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (
    !bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ||
    !bytes.subarray(-2).equals(Buffer.from([255, 217]))
  )
    throw Error();
  return bytes;
}
