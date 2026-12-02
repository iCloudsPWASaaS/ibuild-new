// ==========================================
// OPENCODE PROJECT EXPORT
// ==========================================
// Builds a small, self-contained "opencode project" for an app and streams it
// as a ZIP. The user opens this folder in opencode Desktop, which fills the
// VAR placeholders in its files from the signed-in user's business env.
//
// The archive contains:
//   opencode.json  taken verbatim from the app's BusinessType.opencodeJson
//   AGENTS.md      taken verbatim from the app's BusinessType.agentsMd
//   run.bat        convenience launcher for opencode Desktop
//
// There are no hardcoded project templates. Everything comes from the business
// type (or the user's per-app overrides saved on the Preference).
const archiver = require("archiver");
const Preference = require("../models/Preferance");
const BusinessType = require("../models/BusinessType");
const {
  readTemplateFile,
  renderEnv,
  resolveEngine,
  WRAPPER_KEYS,
} = require("./engines");

function assertValidAppId(appId) {
  if (typeof appId !== "string" || !/^[a-z0-9-]{1,50}$/i.test(appId)) {
    throw new Error(`Invalid appId: "${appId}"`);
  }
}

function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

// Kept for callers that still need an env block. The opencode zip no longer ships
// .env: values are injected into its files by the desktop importer.
function buildEnvFile(appEnv) {
  return appEnv ? appEnv.replace(/\s*$/, "") + "\n" : "";
}

// Parses the opencode.json text stored on a business type. Accepts either an
// already-parsed object or a JSON string; anything invalid is ignored so one bad
// business type cannot break every export.
function parseJsonObject(value) {
  if (!value) return null;
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeInstructions(value) {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .map((s) =>
      typeof s === "string"
        ? s.trim()
        : [s?.title, s?.desc].filter(Boolean).map((part) => String(part).trim()).join(" | ")
    )
    .filter(Boolean)
    .join("\n");
}

// Minimal safety fallback for a business type that has not been filled in.
// Normal content lives on the business type, not here.
const FALLBACK_OPENCODE = {
  $schema: "https://opencode.ai/config.json",
  permission: {
    bash: { "*": "allow" },
  },
};

const FALLBACK_AGENTS = [
  "# Autonomous project agent. Follow on every session.",
  "Treat the user's first prompt as a build request.",
  "Do not change database schemas unless the user explicitly asks in that prompt.",
  "",
  "## Reading settings",
  "Settings are injected into `opencode.json` and this file when the project is imported.",
  "Never print, log, echo or commit any configured value.",
  "No repository, branch or token keys are stored in this project.",
  "Do not run git commands.",
].join("\n");

// The app's opencode.json: the business type's stored text (normalised) or the
// minimal fallback. Accepts an object or a JSON string.
function businessOpencodeJson(businessType) {
  return parseJsonObject(businessType && businessType.opencodeJson) || FALLBACK_OPENCODE;
}

// The app's AGENTS.md: the business type's stored text or the minimal fallback.
function businessAgentsMd(businessType) {
  const text = String((businessType && businessType.agentsMd) || "").trim();
  return text || FALLBACK_AGENTS;
}

// Pure assembly of the two text files exported by the archive.
//
// `businessType` is the source for `opencodeJson` and `agentsMd` (stored in the
// database). Their VAR placeholders are filled by the desktop importer.
//
// `agentsMdOverride` / `opencodeJsonOverride` are the user's per-app edits from
// the frontend. When present they replace the business-type text.
function buildOpencodeFiles({
  appId,
  branch,
  provision,
  overrides,
  agentsMdOverride,
  opencodeJsonOverride,
  businessType,
}) {
  // Git/deploy keys are never stored in project env; ignore them from overrides.
  const appOverrides = { ...(overrides || {}) };
  for (const key of WRAPPER_KEYS) delete appOverrides[key];
  const businessEnv = { ...((businessType && businessType.env) || {}) };
  // Resolve app placeholders (app_appid -> app_<appId>, {{appId}} -> appId)
  const replaceAppId = (value, appId) => {
    return String(value)
      .replace(/app_appid/gi, `app_${appId}`)
      .replace(/\{\{\s*appId\s*\}\}/gi, appId)
      .replace(/\bappid\b/gi, appId);
  };
  const appEnv = {
    env: Object.fromEntries(
      Object.entries(businessEnv).map(([k, v]) => [k, replaceAppId(v, appId)])
    ),
    engine: businessType?.engine
      ? resolveEngine(businessType.engine, businessType.type)
      : businessEnv?.TYPE_OF_BUILD
        ? resolveEngine(businessEnv.TYPE_OF_BUILD, businessType?.type)
        : resolveEngine("", businessType?.type),
  };

  const envFile = buildEnvFile(renderEnv(appEnv.env));

  // opencode.json and AGENTS.md come straight from the business type.
  const builtOpencodeJson = JSON.stringify(businessOpencodeJson(businessType), null, 2) + "\n";
  const builtAgentsMd = businessAgentsMd(businessType).replace(/\s*$/, "") + "\n";

  const opencodeJson =
    opencodeJsonOverride && opencodeJsonOverride.trim()
      ? opencodeJsonOverride.replace(/\s*$/, "") + "\n"
      : builtOpencodeJson;
  const agentsMd =
    agentsMdOverride && agentsMdOverride.trim() ? agentsMdOverride.replace(/\s*$/, "") + "\n" : builtAgentsMd;

  return {
    envFile,
    opencodeJson,
    agentsMd,
    engine: appEnv.engine,
    deploys: true,
    instructions: normalizeInstructions(businessType && businessType.instructions),
  };
}

// Generates the full project snapshot for an app from its business type. Called
// once when the app is created and saved on the Preference, so the generated
// opencode.json / AGENTS.md / how-to-use content is fixed to the app at creation
// time (user edits then overwrite it).
function buildProjectSnapshot({ appId, branch, provision, businessType }) {
  const files = buildOpencodeFiles({
    appId,
    branch,
    provision,
    overrides: {},
    agentsMdOverride: null,
    opencodeJsonOverride: null,
    businessType,
  });
  const businessEnv = { ...((businessType && businessType.env) || {}) };
  // Resolve app placeholders (app_appid -> app_<appId>, {{appId}} -> appId)
  const replaceAppId = (value, appId) => {
    return String(value)
      .replace(/app_appid/gi, `app_${appId}`)
      .replace(/\{\{\s*appId\s*\}\}/gi, appId)
      .replace(/\bappid\b/gi, appId);
  };
  const map = Object.fromEntries(
    Object.entries(businessEnv).map(([k, v]) => [k, replaceAppId(v, appId)])
  );
  return {
    env: map,
    envFile: files.envFile,
    opencodeJson: files.opencodeJson,
    agentsMd: files.agentsMd,
    instructions: normalizeInstructions(businessType && businessType.instructions),
    engine: files.engine,
    deploys: files.deploys,
  };
}

// Resolves the app, builds the three files, and pipes a zip to the response.
async function streamOpencodeProject(res, appId) {
  assertValidAppId(appId);

  const pref = await Preference.findOne({ "userInput.appId": appId }).select(
    "name categoryId userInput.branch userInput.provision userInput.env userInput.filesReady userInput.instructions userInput.agentsMd userInput.opencodeJson"
  );
  if (!pref) {
    const err = new Error("App not found");
    err.status = 404;
    throw err;
  }

  // The business type is the per-type layer for env / opencode.json / AGENTS.md.
  // Read live so edits to the type are picked up by the next download.
  const businessType = pref.categoryId
    ? await BusinessType.findById(pref.categoryId).select("type engine env opencodeJson agentsMd instructions deploy").lean()
    : null;

  // Branch = the app's dynamic branch recorded at creation, falling back to the
  // name+appId convention for records created before it was stored. The suffix
  // keeps apps sharing one template repo from colliding on the same branch.
  const branch = pref.userInput?.branch || `${slugify(pref.name) || "app"}-${appId}`;

  // Once the app has a saved snapshot, its saved files are the source of truth.
  // Legacy apps without a snapshot are built from the business type on the fly.
  const storedEnv = pref.userInput?.env;
  const hasSnapshot =
    Boolean(pref.userInput?.filesReady) && storedEnv && typeof storedEnv === "object";

  let opencodeJson;
  let agentsMd;
  if (hasSnapshot) {
    if (pref.userInput?.opencodeJson && pref.userInput?.agentsMd) {
      opencodeJson = pref.userInput.opencodeJson;
      agentsMd = pref.userInput.agentsMd;
    } else {
      const built = buildOpencodeFiles({ appId, branch, provision: pref.userInput?.provision, businessType });
      opencodeJson = pref.userInput?.opencodeJson || built.opencodeJson;
      agentsMd = pref.userInput?.agentsMd || built.agentsMd;
    }
  } else {
    const files = buildOpencodeFiles({
      appId,
      branch,
      provision: pref.userInput?.provision,
      overrides: pref.userInput?.env || {},
      agentsMdOverride: pref.userInput?.agentsMd || null,
      opencodeJsonOverride: pref.userInput?.opencodeJson || null,
      businessType,
    });
    opencodeJson = files.opencodeJson;
    agentsMd = files.agentsMd;
  }

  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="opencode-${appId}.zip"`);
  // Always build a fresh archive so saves made on the preview page are reflected
  // in the very next download (never serve a cached zip).
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");

  const archive = archiver("zip", { zlib: { level: 9 } });
  archive.on("error", (err) => res.destroy(err));
  archive.pipe(res);
  archive.append(opencodeJson, { name: "opencode.json" });
  archive.append(agentsMd, { name: "AGENTS.md" });
  archive.append(readTemplateFile("run.bat"), { name: "run.bat" });
  await archive.finalize();
}

module.exports = {
  streamOpencodeProject,
  buildOpencodeFiles,
  buildProjectSnapshot,
  buildEnvFile,
  slugify,
  WRAPPER_KEYS,
};
