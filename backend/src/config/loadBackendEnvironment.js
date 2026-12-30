import { lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { loadPrivateOtpEnvironment } from "./loadOtpEnvironment.js";
import { validateMongoDatabaseTarget } from "./databaseTarget.js";

export const getPrivateBackendEnvironmentPath = (home = homedir()) =>
  join(home, ".config", "atm-management", "backend.env");

const getPrivateDirectory = (home) =>
  join(home, ".config", "atm-management");

export class LocalBackendEnvironmentError extends Error {
  constructor() {
    super("Local backend environment configuration is unsafe or unreadable.");
    this.name = "LocalBackendEnvironmentError";
    this.code = "LOCAL_BACKEND_ENVIRONMENT_LOAD_FAILED";
  }
}

const localConfigurationError = () => new LocalBackendEnvironmentError();

export const isProductionEnvironment = (env = process.env) =>
  env.NODE_ENV === "production" ||
  env.RENDER === "true" ||
  Boolean(env.RENDER_SERVICE_ID);

const privateConfigExistsAndIsSafe = (home, path) => {
  const uid = process.getuid?.();
  const configRoot = join(home, ".config");
  const privateDirectory = getPrivateDirectory(home);

  for (const directory of [home, configRoot, privateDirectory]) {
    let entry;
    try {
      entry = lstatSync(directory);
    } catch (error) {
      if (error.code === "ENOENT") return false;
      throw localConfigurationError();
    }
    if (
      entry.isSymbolicLink() ||
      !entry.isDirectory() ||
      (uid !== undefined && entry.uid !== uid)
    ) {
      throw localConfigurationError();
    }
  }

  let directoryEntry;
  let fileEntry;
  try {
    directoryEntry = lstatSync(privateDirectory);
    fileEntry = lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw localConfigurationError();
  }

  if (
    (directoryEntry.mode & 0o777) !== 0o700 ||
    fileEntry.isSymbolicLink() ||
    !fileEntry.isFile() ||
    (fileEntry.mode & 0o777) !== 0o600 ||
    (uid !== undefined && fileEntry.uid !== uid)
  ) {
    throw localConfigurationError();
  }

  return true;
};

const loadEnvironmentFile = (configure, path, env) => {
  let result;
  try {
    result = configure({
      path,
      override: false,
      processEnv: env,
      quiet: true,
    });
  } catch {
    throw localConfigurationError();
  }
  if (result.error) {
    if (result.error.code === "ENOENT") return false;
    throw localConfigurationError();
  }
  return true;
};

export const loadBackendEnvironment = ({
  env = process.env,
  home = homedir(),
  legacyPath = fileURLToPath(new URL("../../.env", import.meta.url)),
  configure = dotenv.config,
  loadOtpEnvironment = loadPrivateOtpEnvironment,
} = {}) => {
  if (isProductionEnvironment(env)) return "process";

  const privatePath = getPrivateBackendEnvironmentPath(home);
  let source = "none";
  if (privateConfigExistsAndIsSafe(home, privatePath)) {
    loadEnvironmentFile(configure, privatePath, env);
    source = "private";
  } else if (loadEnvironmentFile(configure, legacyPath, env)) {
    source = "legacy";
  }

  loadOtpEnvironment({ env, home, configure });
  return source;
};

export const validateBackendConfiguration = (env = process.env) => {
  const missing = ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"].filter(
    (name) => typeof env[name] !== "string" || !env[name].trim(),
  );
  if (missing.length) {
    throw new Error(
      `Missing required backend configuration: ${missing.join(", ")}`,
    );
  }
  validateMongoDatabaseTarget({
    mongodbUrl: env.MONGODB_URL,
    expectedDatabase: env.MONGODB_EXPECTED_DATABASE,
  });
  return true;
};

loadBackendEnvironment();
