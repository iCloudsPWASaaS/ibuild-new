// ==========================================
// COOLIFY CLIENT
// ==========================================
// Thin wrapper over the Coolify v1 API. Generated apps are NOT built on this
// server any more: each app service is a Coolify application built from its
// template repo with Nixpacks (build pack auto-detects Next/Node/Laravel/Vite),
// so a `git push` to the app's branch is what deploys it.
//
// The template repos are private, so applications are created through the
// `private-github-app` endpoint using the Coolify GitHub App that already has
// access to the org.
const DEFAULT_TIMEOUT_MS = 30000;

function config() {
  const token = process.env.COOLIFY_API_TOKEN;
  const baseUrl = (process.env.COOLIFY_API_URL || "").replace(/\/+$/, "");
  const cfg = {
    token,
    baseUrl,
    projectUuid: process.env.COOLIFY_PROJECT_UUID,
    environmentName: process.env.COOLIFY_ENVIRONMENT_NAME || "production",
    environmentUuid: process.env.COOLIFY_ENVIRONMENT_UUID,
    serverUuid: process.env.COOLIFY_SERVER_UUID,
    destinationUuid: process.env.COOLIFY_DESTINATION_UUID,
    githubAppUuid: process.env.COOLIFY_GITHUB_APP_UUID,
  };
  const missing = [
    ["COOLIFY_API_TOKEN", cfg.token],
    ["COOLIFY_API_URL", cfg.baseUrl],
    ["COOLIFY_PROJECT_UUID", cfg.projectUuid],
    ["COOLIFY_ENVIRONMENT_UUID", cfg.environmentUuid],
    ["COOLIFY_SERVER_UUID", cfg.serverUuid],
    ["COOLIFY_GITHUB_APP_UUID", cfg.githubAppUuid],
  ].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    throw new Error(`Coolify not configured (missing ${missing.join(", ")})`);
  }
  return cfg;
}

async function request(method, pathname, body) {
  const cfg = config();
  const url = `${cfg.baseUrl}${pathname}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    throw new Error(`Coolify ${method} ${pathname} failed: ${err.message}`);
  }
  clearTimeout(timer);

  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }

  if (!res.ok) {
    const detail = (json && (json.message || json.error)) || text || res.statusText;
    throw new Error(`Coolify ${method} ${pathname} -> ${res.status}: ${detail}`);
  }
  return json;
}

// Creates one Coolify application (one service of one generated app) from the
// private template repo. Returns the created application object (includes uuid).
async function createApplication({ name, repo, branch, baseDir, port, domain, description, instantDeploy = false }) {
  const cfg = config();
  const body = {
    project_uuid: cfg.projectUuid,
    server_uuid: cfg.serverUuid,
    environment_name: cfg.environmentName,
    environment_uuid: cfg.environmentUuid,
    github_app_uuid: cfg.githubAppUuid,
    git_repository: repo,
    git_branch: branch,
    build_pack: "nixpacks",
    name,
    description: description || name,
    base_directory: baseDir || "/",
    ports_exposes: String(port || 3000),
    domains: domain || null,
    is_auto_deploy_enabled: true,
    // Don't build on creation — the branch doesn't exist yet. The first
    // `git push` from the opencode agent fires Coolify's webhook and deploys.
    instant_deploy: instantDeploy === true,
  };
  if (cfg.destinationUuid) body.destination_uuid = cfg.destinationUuid;
  return request("POST", "/applications/private-github-app", body);
}

async function getApplication(uuid) {
  return request("GET", `/applications/${uuid}`);
}

async function deleteApplication(uuid) {
  return request("DELETE", `/applications/${uuid}?delete_configurations=true&delete_volumes=true&docker_cleanup=true`);
}

module.exports = { createApplication, getApplication, deleteApplication, config };
