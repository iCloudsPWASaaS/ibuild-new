// ==========================================
// GENERATE APP (COOLIFY)
// ==========================================
// Creating an app registers the app record, creates one Coolify application per
// service the business type declares (helpers/coolify.js) - built from the
// template repo with Nixpacks - and provisions the app's own database/storage
// (helpers/engines.js). Nothing is cloned or built on this server: the user
// downloads the opencode project zip, edits locally, and `git push`es to the
// app's branch - that push is what makes Coolify build and deploy. No dev
// server, no host-side build.
//
// The engine (mongo / supa / node / laravel) comes from the business type's
// env.TYPE_OF_BUILD. It shapes the exported project's `.env` AND selects what gets
// provisioned - both defined per engine in helpers/engines.js:
//   supa    -> Postgres schema app_<appId> + storage bucket app-<appId>
//   mongo   -> R2 bucket app-<appId> (Mongo database is created on first write)
//   node    -> MySQL database app_<appId> + R2 bucket app-<appId>
//   laravel -> MySQL database app_<appId> + R2 bucket app-<appId>
//
// The app's `.env` is engine defaults -> business type `env` -> per-app overrides,
// with `{appId}` / `{{appId}}` / `app_appid` placeholders resolved per app.
const mongoose = require("mongoose");
const fs = require("fs");
const path = require("path");
const Preference = require("../models/Preferance");
const User = require("../models/User");
const BusinessType = require("../models/BusinessType");
const UserSubscription = require("../models/UserSubscription");
const { provisionApp, deprovisionApp, resolveEngine, WRAPPER_KEYS } = require("../helpers/engines");
const { storageUsageMB } = require("../helpers/storage");
const { usageBytesByApp } = require("../helpers/docker");

// ── Environment ──
const SERVER_IP = process.env.SERVER_IP || "72.62.6.70";
const PREVIEW_DOMAIN = process.env.PREVIEW_DOMAIN || `${SERVER_IP}.sslip.io`;
const APPS_ROOT = process.env.APPS_ROOT || "/app/apps";

// ── App services (business-type layout) ──
// A business type declares the services its app is made of — one Coolify
// application each, with a base directory inside the repo. Missing/empty means a
// single service at the repo root (the common case).
function resolveServices(businessType) {
  const list = Array.isArray(businessType?.services)
    ? businessType.services.filter((s) => s && s.name)
    : [];
  if (list.length) {
    return list.map((s) => ({
      name: String(s.name),
      baseDir: s.baseDir || "/",
      port: Number(s.port) || 3000,
      subdomainPrefix: (s.subdomainPrefix || "").replace(/[^a-z0-9-]/gi, ""),
    }));
  }
  return [{ name: "app", baseDir: "/", port: 3000, subdomainPrefix: "" }];
}

// The public URL for one service of one app. Deterministic from appId + prefix,
// so it never changes across redeploys.
function serviceDomain(appId, service) {
  return `https://${service.subdomainPrefix || ""}${appId}.${PREVIEW_DOMAIN}`;
}

function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

// Creates the Coolify application(s) for a freshly registered app — one per
// service. Returns { repo, branch, services: [{ name, baseDir, port, domain, uuid }] }.
async function provisionCoolifyApps(appId, businessType, appName, options = {}) {
  const repo = businessType?.env?.REPO || "";
  if (!repo) throw new Error("Business type env.REPO is missing");
  const branch = businessType?.env?.BRANCH || `${slugify(appName) || "app"}-${appId}`;
  // No branch name means nothing to deploy from — create no Coolify resource.
  if (!branch) {
    console.log(`[${appId}] no branch name — skipping Coolify resource creation`);
    return { repo, branch: "", services: [] };
  }
  const { createApplication } = require("../helpers/coolify");

  const services = resolveServices(businessType);
  const created = [];
  for (const svc of services) {
    const domain = serviceDomain(appId, svc);
    const application = await createApplication({
      name: `${appId}-${svc.name}`,
      repo,
      branch,
      baseDir: svc.baseDir,
      port: svc.port,
      domain,
      description: appName,
      instantDeploy: options.instantDeploy === true,
    });
    created.push({
      name: svc.name,
      baseDir: svc.baseDir,
      port: svc.port,
      domain,
      uuid: application?.uuid || null,
    });
  }
  return { repo, branch, services: created };
}

// Deletes the Coolify application(s) an app owns, read off its Preference.
// Best-effort and never throws: a legacy app created before services existed has
// no `deploy` array and is simply skipped, and a failed Coolify delete must not
// block removing the app from Weblify.
async function deleteCoolifyApps(preference) {
  const apps = preference?.userInput?.deploy;
  if (!Array.isArray(apps) || !apps.length) return;
  let deleteApplication;
  try {
    ({ deleteApplication } = require("../helpers/coolify"));
  } catch {
    return;
  }
  for (const app of apps) {
    if (!app?.uuid) continue;
    try {
      await deleteApplication(app.uuid);
      console.log(`[coolify] deleted application ${app.uuid} (${app.name})`);
    } catch (err) {
      console.error(`[coolify] failed to delete application ${app.uuid}:`, err.message);
    }
  }
}

// Coolify builds asynchronously after shipApp returns, so the container does not
// exist yet. Poll Docker until every service has a container, then replace the
// pre-build branch estimate with the measured image + writable layer + volumes.
function scheduleStorageMeasurement(preferenceId, appUuids) {
  const uuids = [...new Set((appUuids || []).filter(Boolean))];
  if (!uuids.length) return;
  const deadline = Date.now() + 10 * 60 * 1000;

  const attempt = async () => {
    try {
      const usage = await usageBytesByApp(uuids);
      const totalBytes = uuids.reduce((sum, uuid) => sum + Number(usage[uuid] || 0), 0);
      const allMeasured = uuids.every((uuid) => Number(usage[uuid] || 0) > 0);

      if ((!allMeasured || totalBytes <= 0) && Date.now() < deadline) {
        setTimeout(attempt, 10000);
        return;
      }
      if (totalBytes <= 0) return;

      const preference = await Preference.findById(preferenceId);
      if (!preference) return;
      preference.userInput = {
        ...preference.userInput,
        deploySizeBytes: totalBytes,
        deploySizeMB: Math.round((totalBytes / (1024 * 1024)) * 100) / 100,
        deploySizeSource: "docker",
        deploySizeMeasuredAt: new Date(),
      };
      preference.markModified("userInput");
      await preference.save();

      const subscription = await UserSubscription.findOne({
        userId: preference.userId,
        status: "active",
      });
      if (subscription) {
        subscription.storageUsage = await storageUsageMB(preference.userId, Preference);
        await subscription.save();
      }
      console.log(
        `[${preferenceId}] measured deployed storage: ${preference.userInput.deploySizeMB} MB`
      );
    } catch (error) {
      console.error(`[${preferenceId}] storage measurement failed:`, error.message);
      if (Date.now() < deadline) setTimeout(attempt, 10000);
    }
  };

  setTimeout(attempt, 5000);
}

// Refreshes stored sizes for this user's other shipped apps before a new ship,
// so the plan limit is checked against real Docker sizes rather than stale
// estimates. One /system/df call covers every app.
async function refreshUserDeploySizes(userId, excludePreferenceId) {
  const preferences = await Preference.find({
    userId,
    ...(excludePreferenceId ? { _id: { $ne: excludePreferenceId } } : {}),
    "userInput.deploy.0": { $exists: true },
  }).select("userInput.deploy userInput.deploySizeSource");

  const pending = preferences
    .map((preference) => ({
      preference,
      uuids: (preference.userInput?.deploy || [])
        .map((service) => service.uuid)
        .filter(Boolean),
    }))
    .filter(
      ({ preference, uuids }) =>
        uuids.length && preference.userInput?.deploySizeSource !== "docker"
    );
  if (!pending.length) return;

  const uuids = [...new Set(pending.flatMap((item) => item.uuids))];
  const usage = await usageBytesByApp(uuids).catch((error) => {
    console.error("failed to refresh Docker deploy sizes:", error.message);
    return null;
  });
  if (!usage) return;

  for (const { preference, uuids: appUuids } of pending) {
    const bytes = appUuids.reduce((sum, uuid) => sum + Number(usage[uuid] || 0), 0);
    if (bytes <= 0) continue;
    preference.userInput.deploySizeBytes = bytes;
    preference.userInput.deploySizeMB = Math.round((bytes / (1024 * 1024)) * 100) / 100;
    preference.userInput.deploySizeSource = "docker";
    preference.userInput.deploySizeMeasuredAt = new Date();
    preference.markModified("userInput");
    await preference
      .save()
      .catch((error) =>
        console.error(`[${preference._id}] failed to save deploy size:`, error.message)
      );
  }
}

// Whether Coolify has actually built & run any of this app's services. A freshly
// registered app has a Coolify application but no build yet — the branch doesn't
// exist until the agent pushes — so its status is "exited:unhealthy" with no
// last_online_at. Once the first push triggers a deploy, status becomes
// "running:..." and the domain serves traffic.
async function hasDeployedApp(deploy) {
  if (!Array.isArray(deploy) || !deploy.length) return false;
  let getApplication;
  try {
    ({ getApplication } = require("../helpers/coolify"));
  } catch {
    return false;
  }
  for (const svc of deploy) {
    if (!svc?.uuid) continue;
    try {
      const app = await getApplication(svc.uuid);
      const status = String(app?.status || "");
      if (status.startsWith("running")) return true;
    } catch {
      // Coolify unreachable or app deleted — treat as not deployed.
    }
  }
  return false;
}

// appId flows into a Coolify app name, a public URL, and a branch name — restrict
// it to something safe for all of those.
function assertValidAppId(appId) {
  if (typeof appId !== "string" || !/^[a-z0-9-]{1,50}$/i.test(appId)) {
    throw new Error(`Invalid appId: "${appId}". Only letters, numbers, and hyphens are allowed.`);
  }
}

// Loads the app's business type (the source for the generated snapshot).
async function loadBusinessType(preference) {
  try {
    if (preference?.categoryId) {
      const bt = await BusinessType.findById(preference.categoryId)
        .select("engine type env opencodeJson agentsMd instructions deploy")
        .lean();
      if (bt) return bt;
    }
  } catch {
    // No categoryId or stale — return null.
  }
  return null;
}

// Generates and saves the full project snapshot (env map + opencode.json +
// AGENTS.md + how-to-use) on the Preference. Runs once at app creation; legacy
// apps are snapshotted on their first status fetch.
async function saveProjectSnapshot(preference, { appId, branch, provision }) {
  if (!preference) return null;
  const { buildProjectSnapshot } = require("../helpers/opencodeProject");
  const businessType = await loadBusinessType(preference);
  if (!businessType) return null;
  const snapshot = buildProjectSnapshot({ appId, branch, provision, businessType });
  preference.userInput = {
    ...preference.userInput,
    env: { ...snapshot.env, ...(preference.userInput?.env || {}) },
    opencodeJson: preference.userInput?.opencodeJson || snapshot.opencodeJson,
    agentsMd: preference.userInput?.agentsMd || snapshot.agentsMd,
    instructions: snapshot.instructions,
    filesReady: true,
  };
  preference.markModified("userInput.env");
  preference.markModified("userInput.instructions");
  await preference.save();
  return snapshot;
}

function parseInstructionsInput(value) {
  if (!value) return "";
  if (Array.isArray(value)) {
    return value
      .map((s) =>
        typeof s === "string"
          ? s.trim()
          : [s?.title, s?.desc].filter(Boolean).map((part) => String(part).trim()).join(" | ")
      )
      .filter(Boolean)
      .join("\n");
  }
  return String(value).replace(/\s+$/, "");
}

// The domain is fully deterministic from appId — it never changes across
// rebuilds/redeploys of the same app, so callers (e.g. the status endpoint) can
// construct it without needing a successful deploy to have happened first.
function getAppUrl(appId) {
  assertValidAppId(appId);
  return `https://${appId}.${PREVIEW_DOMAIN}`;
}

// ==========================================
// GENERATION FLOW
// ==========================================
async function generateAppOpencode(req, res) {
  let appId;
  try {
    const prompt = null;

    appId = Date.now().toString(36) + Math.random().toString(36).substring(2, 6);

    const openRouterKey = process.env.OPENROUTER_KEY;
    if (!openRouterKey) {
      return res.status(200).json({
        success: false,
        message: "OpenRouter key not configured",
      });
    }

    // ── Resolve the engine + appName + services from the BusinessType ──
    // The engine key (e.g. "supa", "mongo", "node", "laravel") is the template
    // repo name; the services list is the app's Coolify layout.
    const categoryId = req.body.categoryId || req.params.categoryId;
    let appName = req.body.websiteName || "Generated App";
    let businessServices = [];
    let businessEnv = {};
    let businessEngine = "";

    if (categoryId && categoryId !== "undefined") {
      const businessType = await BusinessType.findById(categoryId).select("type engine services env");
      if (businessType) {
        appName = businessType.type || appName;
        businessEngine = businessType.engine || resolveEngine(businessType.env?.TYPE_OF_BUILD, businessType.type);
        businessEnv = businessType.env || {};
        businessServices = (businessType.services || []).map((s) => ({
          name: s.name,
          baseDir: s.baseDir || "/",
          port: s.port || 3000,
          subdomainPrefix: s.subdomainPrefix || "",
        }));
      }
    }

    // ── User validation (authenticated route only) ──
    let preference = null;
    if (req.user) {
      const userId = req.user._id;

      const user = await User.findById(userId).select("firstName");
      if (!user) {
        return res.status(200).json({
          success: false,
          message: "User not found.",
        });
      }

      const subscription = await UserSubscription.findOne({
        userId,
        status: "active",
      }).populate("planId", "monthlyWebsiteLimit");
      if (!subscription) {
        return res.status(200).json({
          success: false,
          message: "No active subscription. Please purchase a plan.",
        });
      }

      const websiteLimit = Number(subscription.totalWebsite ?? subscription.planId?.monthlyWebsiteLimit ?? 0);
      if (websiteLimit > 0 && Number(subscription.websiteCreated || 0) >= websiteLimit) {
        return res.status(200).json({
          success: false,
          message: "Website limit reached. Upgrade your plan to continue.",
        });
      }

      // Storage is checked at ship time against the deployed branch size.


      // Track the request for authenticated users (the Preference schema
      // requires userId/subscriptionId/categoryId — guests have none).
      preference = await Preference.create({
        userId: req.user._id,
        subscriptionId: subscription._id,
        categoryId: categoryId !== "undefined" ? categoryId : undefined,
        businessType: appName,
        name: appName,
        userInput: { appId, prompt, status: "generating", services: businessServices },
        config: { site: { websiteName: appName } },
        status: "draft"
      });

      subscription.websiteCreated = Number(subscription.websiteCreated || 0) + 1;
      await subscription.save();
    }

    if (preference) {
      // Respond immediately with the tracking id and finish the work in the
      // background. The frontend polls getAppStatus (status: "generating") until
      // it flips to "ready"/"error".
      res.status(202).json({
        success: true,
        message: "App generation started",
        data: { appId, preferenceId: preference._id, status: "generating" },
      });
      runGenerationBackground(appId, prompt, openRouterKey, businessEngine, preference, businessEnv).catch((err) =>
        console.error(`[${appId}] background generation crashed:`, err)
      );
    } else {
      // Guests have no Preference to poll — run the pipeline synchronously and
      // return the result directly.
      const result = await runGenerationAndBuildResponse(appId, prompt, openRouterKey, businessEngine, null, null, businessEnv);
      return res.status(200).json(result);
    }
  } catch (error) {
    console.error("generateAppOpencode Error:", error);
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: error.message || "Internal Server Error",
      });
    }
  }
}

// Background worker for authenticated generation: provisions DB/storage and
// snapshots the project after the request has already responded (202). Failures
// are recorded on the Preference so the frontend's poll can surface them.
async function runGenerationBackground(appId, prompt, openRouterKey, engine, preference, businessEnv) {
  console.log(`[${appId}] generation started in background`);
  try {
    await runGenerationAndBuildResponse(appId, prompt, openRouterKey, engine, preference, null, businessEnv);
    console.log(`[${appId}] generation finished`);
  } catch (err) {
    console.error(`[${appId}] background generation failed:`, err);
    preference.userInput = { ...preference.userInput, buildError: err.message, status: "error" };
    await preference.save().catch((saveErr) => console.error(`[${appId}] failed to persist error state:`, saveErr));
  }
}

// Provisions the app's database/storage and shapes the generation response.
// Nothing is cloned, built or deployed here: the Coolify app is created only
// when the user says "ship" (POST /apps/:appId/ship), after the opencode agent
// has pushed its branch.
async function runGenerationAndBuildResponse(appId, prompt, openRouterKey, engine, preference, subscription, businessEnv) {
  const appEngine = engine || resolveEngine(businessEnv?.TYPE_OF_BUILD) || "supa";
  const appName = preference?.name || "Generated App";

  // Repo display is derived server-side; git keys are not stored in app env.
  const repo = businessEnv?.REPO || preference?.userInput?.env?.REPO || "";
  const branch = `${slugify(appName) || "app"}-${appId}`;

  // Deployment is intentionally not created at generation. The Coolify
  // application is created only when the user says "ship", after the repo and
  // branch exist in the app's .env (POST /apps/:appId/ship).
  const deployedServices = [];
  console.log(`[${appId}] Coolify app will be created on ship`);

  // Provision the app's own database/storage (helpers/engines.js). Best-effort:
  // problems are recorded but never fail app creation — the user can still
  // download the project and push.
  const provision = await provisionApp(appId, appEngine).catch((err) => ({
    engine: null,
    errors: [err.message],
  }));
  if (provision.errors && provision.errors.length) {
    console.warn(`[${appId}] provisioning issues: ${provision.errors.join("; ")}`);
  }

  // The first service is the app's main URL (a multi-service layout lists the
  // user-facing web service first; its subdomainPrefix is typically empty).
  // No Coolify app means no URL.
  const url = deployedServices[0]?.domain || null;

  if (preference) {
    // Snapshot the generated project files now that provisioning (and therefore
    // the R2 public URL) is known. From here the Preference holds the full
    // .env / opencode.json / AGENTS.md / how-to-use content, and the user can
    // edit it from the preview page.
    await saveProjectSnapshot(preference, {
      appId,
      branch,
      provision,
    }).catch((err) =>
      console.error(`[${appId}] failed to save project snapshot:`, err.message)
    );
    preference.userInput = {
      ...preference.userInput,
      url,
      branch,
      deploy: deployedServices,
      provision,
      buildError: null,
      status: "ready",
    };
    await preference.save();
  }

  return {
    success: true,
    message:
      "App created. Download the opencode project, edit locally, and push — Coolify deploys it on ship.",
    data: {
      appId,
      appName,
      url,
      branch,
      repo,
      services: deployedServices,
      provision,
      buildError: null,
      engine: appEngine,
      preferenceId: preference?._id || null,
    },
  };
}


// ==========================================
// SHIP APP (called when the AI Builder user says "ship")
// ==========================================
// Derives the template repo and branch from the business type/app id, then creates the Coolify application(s)
// only now. instant_deploy=true makes Coolify build the branch immediately.
async function shipApp(req, res) {
  try {
    const { appId } = req.params;
    assertValidAppId(appId);
    const preference = await Preference.findOne({ "userInput.appId": appId }).select(
      "name categoryId userId userInput"
    );
    if (!preference) {
      return res.status(404).json({ success: false, message: "App not found" });
    }

    const subscription = await UserSubscription.findOne({
      userId: preference.userId,
      status: "active",
    });

    const userInput = preference.userInput || {};

    const env = userInput.env || {};
    const businessType = preference.categoryId
      ? await BusinessType.findById(preference.categoryId).select("type engine env").lean()
      : null;
    const engine = businessType?.engine || businessType?.env?.TYPE_OF_BUILD || env.TYPE_OF_BUILD || "";
    const owner = process.env.TEMPLATE_REPO_OWNER || "iCloudsPWASaaS";
    const repo = env.REPO || (engine ? `${owner}/${resolveEngine(engine, businessType?.type)}` : "");
    if (!repo) {
      return res.status(400).json({ success: false, message: "No repo configured for this app" });
    }
    const branch = (env.REPO ? env.BRANCH : appId) || `${slugify(preference.name) || "app"}-${appId}`;

    // Already shipped: return the existing Coolify services.
    if (Array.isArray(userInput.deploy) && userInput.deploy.length) {
      return res.status(200).json({
        success: true,
        message: "App already shipped",
        data: {
          appId,
          url: userInput.deploy[0]?.domain || userInput.url || null,
          repo,
          branch,
          services: userInput.deploy,
        },
      });
    }

    // Ensure the repo and branch exist before Coolify builds the branch.
    const github = require("../helpers/github");
    const hasRepo = await github.repoExists(repo);
    if (!hasRepo) {
      await github.createRepo(repo);
    }
    if (branch) {
      const hasBranch = await github.branchExists(repo, branch);
      if (!hasBranch) {
        await github.createBranch(repo, branch);
      }
    }

    await refreshUserDeploySizes(preference.userId, preference._id).catch((error) =>
      console.error(`[${appId}] failed to refresh deploy sizes:`, error.message)
    );

    const deployed = await provisionCoolifyApps(
      appId,
      { env: { ...env, REPO: repo, BRANCH: branch }, services: userInput.services },
      preference.name || "Generated App",
      { instantDeploy: true }
    );

    const url = deployed.services[0]?.domain || getAppUrl(appId);
    preference.userInput = {
      ...userInput,
      deploy: deployed.services,
      url,
      branch,
      buildError: null,
      status: "ready",
    };
    preference.markModified("userInput.deploy");
    await preference.save();

    if (subscription) {
      subscription.storageUsage = await storageUsageMB(preference.userId, Preference);
      await subscription.save();
    }

    scheduleStorageMeasurement(
      preference._id,
      deployed.services.map((service) => service.uuid)
    );

    return res.status(200).json({
      success: true,
      message: "Ship started - Coolify is building and deploying the app.",
      data: {
        appId,
        url,
        repo,
        branch,
        services: deployed.services,
      },
    });
  } catch (error) {
    console.error("shipApp Error:", error);
    return res.status(500).json({ success: false, message: error.message || "Internal Server Error" });
  }
}

// ==========================================
// GET APP STATUS (for WebPreviewExtra on load/refresh — no navigation state needed)
// ==========================================
async function getAppStatus(req, res) {
  try {
    const { preferenceId } = req.params;
    const preference = await Preference.findById(preferenceId).select(
      "userInput name categoryId"
    );
    if (!preference) {
      return res.status(200).json({ success: false, message: "App not found" });
    }

    // ── Backfill legacy preferences ──
    // Documents created by the old flow carry no appId, so the download/editor
    // UI had nothing to key off. Derive it from the business type once and
    // persist, so the rest of the pipeline (zip export, env, files editor) works
    // on those records too.
    if (!preference.userInput?.appId) {
      const businessType = preference.categoryId
        ? await BusinessType.findById(preference.categoryId)
            .select("services env")
            .lean()
        : null;
      preference.userInput = {
        ...preference.userInput,
        appId: Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
        services: (businessType?.services || []).map((s) => ({
          name: s.name,
          baseDir: s.baseDir || "/",
          port: s.port || 3000,
          subdomainPrefix: s.subdomainPrefix || "",
        })),
        env: businessType?.env || preference.userInput?.env || {},
        status: preference.userInput?.status || "ready",
      };
      await preference.save().catch((e) =>
        console.error(`[${preference._id}] failed to backfill userInput:`, e.message)
      );
    }
    const appId = preference.userInput?.appId || null;

    // Legacy shipped apps have no measured deploy size. Measure the actual
    // Docker containers once so the plan's storage limit counts them without
    // requiring a re-ship. Retried on later status polls until it succeeds.
    if (
      appId &&
      Array.isArray(preference.userInput?.deploy) &&
      preference.userInput.deploy.length &&
      preference.userInput?.deploySizeSource !== "docker"
    ) {
      const uuids = preference.userInput.deploy.map((service) => service.uuid).filter(Boolean);
      const usage = uuids.length
        ? await usageBytesByApp(uuids).catch((e) => {
            console.error(`[${preference._id}] failed to measure Docker storage:`, e.message);
            return null;
          })
        : null;
      const bytes = usage
        ? uuids.reduce((sum, uuid) => sum + Number(usage[uuid] || 0), 0)
        : 0;
      if (bytes > 0) {
        preference.userInput.deploySizeBytes = bytes;
        preference.userInput.deploySizeMB = Math.round((bytes / (1024 * 1024)) * 100) / 100;
        preference.userInput.deploySizeSource = "docker";
        preference.userInput.deploySizeMeasuredAt = new Date();
        await preference
          .save()
          .catch((e) => console.error(`[${preference._id}] failed to save deploy size:`, e.message));
      }
    }

    // Business type fallback: "how to use" steps + env (engine).
    const businessType = preference.categoryId
      ? await BusinessType.findById(preference.categoryId).select("type engine instructions env").lean()
      : null;
    const engine =
      businessType?.engine ||
      businessType?.env?.TYPE_OF_BUILD ||
      preference.userInput?.env?.TYPE_OF_BUILD ||
      null;

    // ── Migrate legacy apps ──
    // Older records have no saved project snapshot. Generate one now (best
    // effort) so every app's .env / opencode.json / AGENTS.md / how-to-use is
    // fixed on the Preference and editable from the preview page.
    if (appId && !preference.userInput?.filesReady && preference.userInput?.status !== "generating") {
      await saveProjectSnapshot(preference, {
        appId,
        branch: preference.userInput?.branch || `${slugify(preference.name) || "app"}-${appId}`,
        provision: preference.userInput?.provision,
      }).catch((e) =>
        console.error(`[${preference._id}] failed to snapshot project files:`, e.message)
      );
    }

    // "How to use" steps: saved on the app at creation; fall back to the
    // business type for records that could not be snapshotted yet.
    let instructions = preference.userInput?.instructions;
    if (typeof instructions !== "string" || !instructions.trim()) {
      instructions = businessType?.instructions || "";
    }

    // Check Coolify directly: is the app actually running? A newly created app
    // has a Coolify resource but no build yet (branch doesn't exist until the
    // agent pushes), so the URL would just error.
    let deployed = false;
    if (appId) {
      deployed = await hasDeployedApp(preference.userInput?.deploy);
    }

    const url = deployed
      ? preference.userInput?.url || getAppUrl(appId)
      : null;
    const deployUrl = appId ? getAppUrl(appId) : null;
    return res.status(200).json({
      success: true,
      data: {
        appId,
        url,
        previewUrl: url,
        deployUrl,
        // True once Coolify has built & run the app — i.e. the URL works.
        deployed,
        // The Coolify app(s) this app owns, so the UI can show per-service URLs.
        services: preference.userInput?.deploy || [],
        // What was provisioned for this app (schema/bucket/mysql database).
        provision: preference.userInput?.provision || null,
        branch: preference.userInput?.branch || null,
        // A creation failure (e.g. Coolify unreachable) is stored here.
        buildError: preference.userInput?.buildError || null,
        appName: preference.name || null,
        // Which engine this app belongs to ("supa" | "mongo" | "node" |
        // "laravel" | "wordpress" | "seo"). The frontend uses it to tell the
        // template apart.
        engine: resolveEngine(engine, businessType?.type),
        // "How to use" steps saved with the app (generated from the business type).
        instructions,
        // "generating" | "ready" | "error" — lets the frontend distinguish
        // "still working, keep polling" from "done, nothing there".
        status: preference.userInput?.status || (url ? "ready" : "generating"),
      },
    });
  } catch (error) {
    console.error("getAppStatus Error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Internal Server Error",
    });
  }
}

// GET /apps/:appId/opencode-project — streams a zip the user opens in opencode
// Desktop to edit this app locally: opencode.json, AGENTS.md, and a .env whose
// app-settings block comes from the business type env.
async function downloadOpencodeProject(req, res) {
  try {
    const { streamOpencodeProject } = require("../helpers/opencodeProject");
    await streamOpencodeProject(res, req.params.appId);
  } catch (error) {
    console.error("downloadOpencodeProject Error:", error);
    if (!res.headersSent) {
      res.status(error.status || 500).json({ success: false, message: error.message || "Internal Server Error" });
    } else {
      res.end();
    }
  }
}

// ==========================================
// APP ENV (per-app settings the user edits from the frontend)
// ==========================================
// The env is snapshotted at app creation (engine defaults + business type) and
// saved on the Preference. getAppEnv returns that saved map; updateAppEnv stores
// the user's full edited map, which is exactly what the exported zip contains.

async function getAppEnv(req, res) {
  try {
    const { preferenceId } = req.params;
    const preference = await Preference.findById(preferenceId).select(
      "categoryId userInput.appId userInput.branch userInput.url userInput.provision userInput.env userInput.filesReady"
    );
    if (!preference) {
      return res.status(200).json({ success: false, message: "App not found" });
    }

    const stored = preference.userInput?.env;
    const businessType = preference.categoryId
      ? await BusinessType.findById(preference.categoryId).select("type engine env deploy").lean()
      : null;

    const engine = businessType?.engine
      ? resolveEngine(businessType.engine, businessType.type)
      : businessType?.env?.TYPE_OF_BUILD
        ? resolveEngine(businessType.env.TYPE_OF_BUILD, businessType.type)
        : "supa";

    // Once generation saved the full env snapshot, it is authoritative (including
    // any keys the user deleted). Otherwise fall back to the business type env.
    const map =
      preference.userInput?.filesReady && stored && typeof stored === "object"
        ? stored
        : businessType?.env || {};

    // Resolve app placeholders (app_appid -> app_<appId>, {{appId}} -> appId)
    const appId = preference.userInput?.appId || "";
    const resolved = {};
    for (const [key, value] of Object.entries(map)) {
      resolved[key] = String(value ?? "")
        .replace(/app_appid/gi, `app_${appId}`)
        .replace(/\{\{\s*appId\s*\}\}/gi, appId)
        .replace(/\bappid\b/gi, appId);
    }

    // Only show keys that will actually land in the exported .env: drop null
    // placeholders (renderEnv skips them) and the wrapper keys the agent owns.
    const env = {};
    for (const [key, value] of Object.entries(resolved)) {
      if (WRAPPER_KEYS.includes(key)) continue;
      if (value === null || value === undefined) continue;
      env[key] = String(value);
    }
    return res.status(200).json({
      success: true,
      data: { engine, env },
    });
  } catch (error) {
    console.error("getAppEnv Error:", error);
    res.status(500).json({ success: false, message: error.message || "Internal Server Error" });
  }
}

async function getBusinessEnvByApp(req, res) {
  try {
    const userId = req.user?._id;
    if (!userId) return res.status(401).json({ success: false, message: "Unauthorized" });

    const { appId } = req.params;
    const preference = await Preference.findOne({ userId, "userInput.appId": appId })
      .select("categoryId userInput.env userInput.filesReady")
      .lean();
    if (!preference) return res.status(200).json({ success: false, message: "App not found" });

    const businessType = preference.categoryId
      ? await BusinessType.findById(preference.categoryId).select("env").lean()
      : null;
    const stored = preference.userInput?.env;
    const hasSnapshot = Boolean(preference.userInput?.filesReady) && stored && typeof stored === "object";
    const source = hasSnapshot
      ? stored
      : { ...(businessType?.env || {}), ...(stored && typeof stored === "object" ? stored : {}) };
    const env = {};
    for (const [key, value] of Object.entries(source)) {
      if (value === null || value === undefined) continue;
      env[key] = String(value);
    }

    return res.status(200).json({ success: true, data: { env } });
  } catch (error) {
    console.error("getBusinessEnvByApp Error:", error);
    res.status(500).json({ success: false, message: error.message || "Internal Server Error" });
  }
}

async function updateAppEnv(req, res) {
  try {
    const { preferenceId } = req.params;
    const incoming = req.body?.env;
    if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
      return res.status(400).json({ success: false, message: "env must be an object of KEY: value" });
    }
    const preference = await Preference.findById(preferenceId).select(
      "userInput.env userInput.filesReady"
    );
    if (!preference) {
      return res.status(404).json({ success: false, message: "App not found" });
    }

    // The editor shows the full effective map and the user can edit/add/delete
    // any row. Store exactly what was submitted: the saved map is now the
    // authoritative .env for this app (deletions included), and the same content
    // is what the downloaded zip contains.
    const clean = {};
    for (const [key, value] of Object.entries(incoming)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (WRAPPER_KEYS.includes(key)) continue;
      clean[key] = value == null ? "" : String(value);
    }

    preference.userInput.env = { ...clean };
    preference.userInput.filesReady = true;
    preference.markModified("userInput.env");
    await preference.save();
    return res.status(200).json({ success: true, data: { env: clean } });
  } catch (error) {
    console.error("updateAppEnv Error:", error);
    res.status(500).json({ success: false, message: error.message || "Internal Server Error" });
  }
}

// ==========================================
// APP FILES (AGENTS.md / opencode.json — per-app edits from the frontend)
// ==========================================
// The exported AGENTS.md and opencode.json come from the business type by
// default. The frontend's tabbed editor lets the user override either one per
// app; a stored override is used verbatim on the next export.

async function resolveProjectFiles(preference) {
  const { buildOpencodeFiles, slugify } = require("../helpers/opencodeProject");
  const appId = preference.userInput?.appId || null;
  const branch =
    preference.userInput?.branch || `${slugify(preference.name) || "app"}-${appId || ""}`;
  const businessType = await loadBusinessType(preference);
  const storedEnv = preference.userInput?.env;
  const ready =
    Boolean(preference.userInput?.filesReady) && storedEnv && typeof storedEnv === "object";

  // Generate a live fallback (used for legacy apps and for any file the user
  // cleared). For apps with a snapshot, the saved text wins.
  const built = buildOpencodeFiles({
    appId,
    branch,
    provision: preference.userInput?.provision,
    overrides: ready ? {} : (storedEnv || {}),
    agentsMdOverride: ready ? null : (preference.userInput?.agentsMd || null),
    opencodeJsonOverride: ready ? null : (preference.userInput?.opencodeJson || null),
    businessType,
  });
  if (!ready) return built;

  return {
    ...built,
    opencodeJson: preference.userInput?.opencodeJson || built.opencodeJson,
    agentsMd: preference.userInput?.agentsMd || built.agentsMd,
    instructions:
      typeof preference.userInput?.instructions === "string" && preference.userInput.instructions.trim()
        ? preference.userInput.instructions
        : built.instructions,
  };
}

// Returns the effective AGENTS.md + opencode.json (override if set, else built),
// so the editor can show exactly what will land in the zip.
async function getAppFiles(req, res) {
  try {
    const preference = await Preference.findById(req.params.preferenceId).select(
      "name categoryId userInput"
    );
    if (!preference) {
      return res.status(200).json({ success: false, message: "App not found" });
    }
    const files = await resolveProjectFiles(preference);
    return res.status(200).json({
      success: true,
      data: {
        engine: files.engine,
        deploys: files.deploys,
        agentsMd: files.agentsMd,
        opencodeJson: files.opencodeJson,
        instructions: files.instructions || "",
        agentsMdOverridden: Boolean(preference.userInput?.agentsMd),
        opencodeJsonOverridden: Boolean(preference.userInput?.opencodeJson),
      },
    });
  } catch (error) {
    console.error("getAppFiles Error:", error);
    res.status(500).json({ success: false, message: error.message || "Internal Server Error" });
  }
}

// Stores the user's per-app AGENTS.md / opencode.json content. The files were
// generated at creation from the business type; a saved value is used verbatim
// by the next export. An empty string clears it back to the generated default.
// opencode.json must stay valid JSON.
async function updateAppFiles(req, res) {
  try {
    const { agentsMd, opencodeJson, instructions } = req.body || {};
    const preference = await Preference.findById(req.params.preferenceId);
    if (!preference) {
      return res.status(404).json({ success: false, message: "App not found" });
    }
    if (typeof opencodeJson === "string" && opencodeJson.trim()) {
      try {
        JSON.parse(opencodeJson);
      } catch {
        return res.status(400).json({ success: false, message: "opencode.json is not valid JSON" });
      }
    }

    // The saved text is the app's file. It was generated at creation from the
    // business type; from now on the user's saved content is what the zip uses.
    if (typeof agentsMd === "string") {
      preference.userInput.agentsMd = agentsMd.trim() ? agentsMd : null;
    }
    if (typeof opencodeJson === "string") {
      preference.userInput.opencodeJson = opencodeJson.trim() ? opencodeJson : null;
    }
    if (instructions !== undefined) {
      preference.userInput.instructions = parseInstructionsInput(instructions);
      preference.markModified("userInput.instructions");
    }
    preference.markModified("userInput.agentsMd");
    preference.markModified("userInput.opencodeJson");
    await preference.save();
    return res.status(200).json({
      success: true,
      data: {
        agentsMd: preference.userInput.agentsMd,
        opencodeJson: preference.userInput.opencodeJson,
        instructions: preference.userInput.instructions || "",
      },
    });
  } catch (error) {
    console.error("updateAppFiles Error:", error);
    res.status(500).json({ success: false, message: error.message || "Internal Server Error" });
  }
}

// GET /apps - list the signed-in user's apps and their opencode project download links.
async function listApps(req, res) {
  try {
    const userId = req.user?._id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const apps = await Preference.find({
      userId,
      "userInput.appId": { $exists: true, $nin: [null, ""] },
    })
      .select("name userInput.appId createdAt")
      .sort({ createdAt: -1 })
      .lean();

    const base = (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
    const data = apps.map((app) => {
      const appId = app.userInput.appId;
      const name = app.name || "App";
      return {
        name,
        appId,
        label: `${name}-${appId}`,
        downloadUrl: `${base}/api/apps/${encodeURIComponent(appId)}/opencode-project`,
      };
    });

    return res.json({ success: true, data });
  } catch (error) {
    console.error("listApps Error:", error);
    return res.status(500).json({ success: false, message: "Internal Server Error" });
  }
}

// DELETE /webhistory/:preferenceId - delete one of the signed-in user's
// projects, including its Coolify app(s), provisioned database/storage,
// workspace folder and record. Keyed by the Preference id the history/list
// endpoints already return (legacy rows may have no appId).
async function deleteUserProject(req, res) {
  const { preferenceId } = req.params;
  const userId = req.user?._id;

  if (!userId) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }
  if (!mongoose.isValidObjectId(preferenceId)) {
    return res.status(400).json({ success: false, message: "Invalid project id" });
  }

  try {
    const preference = await Preference.findOne({
      _id: preferenceId,
      userId,
    }).select("categoryId userInput");
    if (!preference) {
      return res.status(404).json({ success: false, message: "Project not found" });
    }

    const appId = preference.userInput?.appId || null;

    // Best-effort cleanup: Coolify application(s), then provisioned DB/storage.
    await deleteCoolifyApps(preference);

    let engine = preference.userInput?.env?.TYPE_OF_BUILD;
    if (!engine && preference.categoryId) {
      const bt = await BusinessType.findById(preference.categoryId).select("type engine env").lean();
      engine = bt?.engine || bt?.env?.TYPE_OF_BUILD;
    }

    if (appId) {
      try {
        await deprovisionApp(appId, engine);
      } catch (e) {
        console.warn(`[delete ${appId}] provision:`, e.message);
      }

      // Remove a leftover workspace folder from the old clone flow, if present.
      try {
        const dir = path.join(APPS_ROOT, appId);
        if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
      } catch (e) {
        console.warn(`[delete ${appId}] workspace folder:`, e.message);
      }
    }

    await Preference.deleteOne({ _id: preference._id });

    const exportBase = path.join(process.cwd(), "uploads", "websites", "exports", String(preference._id));
    fs.rmSync(exportBase, { recursive: true, force: true });
    fs.rmSync(`${exportBase}.zip`, { force: true });

    const subscription = await UserSubscription.findOne({ userId, status: "active" });
    if (subscription) {
      subscription.storageUsage = await storageUsageMB(userId, Preference);
      await subscription.save();
    }

    return res.json({ success: true, message: "Project deleted successfully" });
  } catch (error) {
    console.error("deleteUserProject Error:", error);
    return res.status(500).json({ success: false, message: "Internal Server Error" });
  }
}

module.exports = {
  listApps,
  generateAppOpencode,
  shipApp,
  getAppStatus,
  downloadOpencodeProject,
  deleteCoolifyApps,
  deleteUserProject,
  getAppEnv,
  getBusinessEnvByApp,
  updateAppEnv,
  getAppFiles,
  updateAppFiles,
};
