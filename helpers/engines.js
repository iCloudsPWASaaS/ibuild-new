// ==========================================
// ENGINES - everything about an engine lives here
// ==========================================
// One file, one entry per engine. Each entry describes what to provision and
// which env defaults (if any) the engine provides:
//
//   label                   -> human-readable name
//   deploy                  -> true = hostable app (Coolify + repo clone)
//                              false = config-only tooling (MCP, no repo)
//   env(appId, opts)        -> default KEY -> value map for the app's .env
//   create:  [steps]        -> server-side resources to make when the app is created
//   remove:  [steps]        -> the same resources to tear down when the app is deleted
//
// `opencode.json` and `AGENTS.md` are NOT built here. They are stored on each
// business type and copied verbatim to the generated project.
//
// The effective env = this engine's defaults -> the business type's `env` map ->
// per-app user overrides (later wins). For an engine with NO provisioning steps
// (wordpress, shopify, seo) there are no engine defaults: the app's `.env` is
// copied straight from the business type's `env` map.
//
// Business-type values may use these placeholders, replaced per app:
//
//   {{appId}} / {appId}  -> the generated app id
//   appid                -> the generated app id
//   app_appid            -> app_<appId>
//
// A business-type key with no value is written as `KEY=` (empty).
//
// The engine is picked from the business type's env.TYPE_OF_BUILD (resolveEngine). To
// add a new engine, add ONE entry to ENGINES and reuse the shared steps below -
// no other file has to change.
//
//   mongo     -> MongoDB + R2 bucket (Mongo databases appear on first write)
//   node      -> MySQL database app_<appId> + R2 bucket + extra.sql
//   supa      -> Postgres schema app_<appId> + storage bucket app-<appId> + extra.sql
//   laravel   -> MySQL database app_<appId> + R2 bucket + extra.sql
//   wordpress -> config only (business .env + WordPress MCP); no server resources
//   shopify   -> config only (business .env + Shopify MCP); no server resources
//   seo       -> config only (business .env + OpenSEO MCP); no server resources
//   agent     -> config only (connector catalog + AGENTS.md); no server resources
//
// extra.sql lives in the template repo (e.g. project-supa-auth/extra.sql). When
// present it is run once, after the DB/schema is created, with search_path/USE
// already pointed at this app - so it seeds the app's own tables.
//
// Shared config (backend .env):
//   MySQL   -> DB_CONNECTION=mysql, DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD
//              (MYSQL_HOST/MYSQL_PORT/MYSQL_USER/MYSQL_PASSWORD also honoured)
//   Supa    -> NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//   R2      -> R2_ACCOUNT_ID + R2_ACCESS_KEY_ID + R2_SECRET_ACCESS_KEY. Buckets are
//              created/deleted through R2's S3-compatible API (signed inline, no
//              AWS SDK). R2_PUBLIC_URL is a template with {bucket}/{appId}; it is
//              resolved per app and stamped into the app's .env.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const TEMPLATE_REPO_OWNER = process.env.TEMPLATE_REPO_OWNER || "iCloudsPWASaaS";
const TEMPLATE_REPO_BRANCH = process.env.TEMPLATE_REPO_BRANCH || "main";

// Static project files live next to this helper. `engines.js` is the only module
// that reads them, so every exported file has exactly one owner.
const TEMPLATES_DIR = path.join(__dirname, "opencode-project");

// Git/deploy keys are never stored in project `.env` files. They are filtered
// from stored/edited env maps and derived server-side only when shipping.
const WRAPPER_KEYS = ["REPO", "BASE_BRANCH", "BRANCH", "APP_ID", "GITHUB_TOKEN"];

// Reads one template by name. Returns "" when it is missing (never throws), so a
// missing optional file degrades to an empty export instead of a 500.
function readTemplateFile(name) {
  try {
    return fs.readFileSync(path.join(TEMPLATES_DIR, name), "utf8");
  } catch {
    return "";
  }
}

// ==========================================
// SHARED ENV HELPERS
// ==========================================
// Stable per-app secret: deterministic (rebuilds keep it) but unique per appId.
function perAppSecret(appId) {
  const base = process.env.JWT_SECRET || "weblify-dev-secret-change-me";
  return crypto.createHash("sha256").update(`${base}:${appId}`).digest("hex");
}

// The app's own database on the shared Mongo, derived from the backend URI -
// mongodb+srv://user:pass@host/old_db -> .../app_<appId>.
function perAppMongoUri(appId) {
  const base = process.env.MONGODB_URI;
  if (!base) return null;
  return base.replace(/\/\/([^/]+)\/([^?#]*)/, (_, host) => `//${host}/app_${appId}`);
}

// The app's own R2 bucket - dynamic, derived from appId. Every app gets its own
// bucket so objects never collide across apps.
function r2BucketName(appId) {
  return `app-${appId}`;
}

// The public URL for this app's bucket. Prefers the URL stored when the app was
// provisioned (opts.r2PublicUrl - the auto-enabled r2.dev domain). Falls back to
// the R2_PUBLIC_URL template (`{bucket}` / `{appId}` substituted), e.g.
//   https://cdn.example.com/{bucket} -> https://cdn.example.com/app-<appId>
function r2PublicUrl(appId, opts) {
  if (opts && opts.r2PublicUrl) return opts.r2PublicUrl;
  const template = process.env.R2_PUBLIC_URL || "";
  if (!template) return "";
  return template
    .replace(/\{bucket\}/g, r2BucketName(appId))
    .replace(/\{appId\}/g, appId);
}

// R2 keys shared by mongo / node / laravel. Missing creds are skipped (null).
function r2Env(appId, opts) {
  const publicUrl = r2PublicUrl(appId, opts);
  return {
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID || null,
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID || null,
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY || null,
    R2_BUCKET: r2BucketName(appId),
    R2_BUCKET_NAME: r2BucketName(appId),
    R2_PUBLIC_URL: publicUrl || null,
    NEXT_PUBLIC_R2_PUBLIC_URL: publicUrl,
  };
}

// MySQL env shared by node / laravel. Every common spelling is emitted so either
// a Laravel or a Node template works. Connection comes from DB_* first.
function mysqlEnv(appId, opts) {
  const host = process.env.DB_HOST || process.env.MYSQL_HOST || "";
  const port = process.env.DB_PORT || process.env.MYSQL_PORT || "3306";
  const user = process.env.DB_USERNAME || process.env.MYSQL_USER || "";
  const pass = process.env.DB_PASSWORD || process.env.MYSQL_PASSWORD || "";
  const db = `app_${appId}`;
  const secret = perAppSecret(appId);
  return {
    DB_CONNECTION: "mysql",
    DB_HOST: host || null,
    MYSQL_HOST: host || null,
    DATABASE_HOST: host || null,
    DB_PORT: port,
    MYSQL_PORT: port,
    DATABASE_PORT: port,
    DB_DATABASE: db,
    MYSQL_DATABASE: db,
    DATABASE_NAME: db,
    DB_USERNAME: user || null,
    MYSQL_USER: user || null,
    DATABASE_USER: user || null,
    DB_PASSWORD: pass || null,
    MYSQL_PASSWORD: pass || null,
    DATABASE_PASSWORD: pass || null,
    DATABASE_URL: host && user ? `mysql://${user}:${pass}@${host}:${port}/${db}` : null,
    APP_KEY: secret,
    SECRET_KEY: secret,
    JWT_SECRET: secret,
    ...r2Env(appId, opts),
  };
}

function supaEnv(appId) {
  const anon =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    "";
  return {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anon,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anon,
    NEXT_PUBLIC_SUPABASE_SCHEMA: `app_${appId}`,
    JWT_SECRET: perAppSecret(appId),
  };
}

function mongoEnv(appId, opts) {
  return {
    MONGODB_URI: perAppMongoUri(appId) || null,
    MONGODB_DB: `app_${appId}`,
    JWT_SECRET: perAppSecret(appId),
    ...r2Env(appId, opts),
  };
}

// ---- Config-only engines (wordpress, shopify, seo) ----
// They have no env defaults and no server resources. Their `opencode.json` and
// `AGENTS.md` are stored on the business type, the same as every other engine.

// Turns a KEY -> value map into the .env block. null/undefined values are skipped
// (so unset credentials just don't appear); empty strings are written as-is.
function renderEnv(map) {
  return Object.entries(map)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
}

// Replaces the per-app placeholders a business type may use in its env values.
// Missing values become an empty string so the key is still written (`KEY=`).
// `extra.branch` enables {{branch}} / appbranch for the dynamic git branch.
function replaceAppId(value, appId, extra) {
  if (value === null || value === undefined) return "";
  let out = String(value)
    .replace(/app_appid/gi, `app_${appId}`)
    .replace(/\{\{\s*appId\s*\}\}/gi, appId)
    .replace(/\{\s*appId\s*\}/gi, appId)
    .replace(/\bappid\b/gi, appId);
  const branch = extra && extra.branch;
  if (branch) {
    out = out
      .replace(/\{\{\s*branch\s*\}\}/gi, branch)
      .replace(/\{\s*branch\s*\}/gi, branch)
      .replace(/\bappbranch\b/gi, branch);
  }
  return out;
}

// ==========================================
// SHARED RESOURCE STEPS
// ==========================================
// Each step takes appId and returns the fields it created (merged into the
// result). Steps are shared between engines so there is only one implementation.

// ---- MySQL ----
async function withMysql(fn) {
  const host = process.env.DB_HOST || process.env.MYSQL_HOST;
  const user = process.env.DB_USERNAME || process.env.MYSQL_USER;
  if (!host || !user) throw new Error("MySQL not configured (DB_HOST/DB_USERNAME)");
  const mysql = require("mysql2/promise");
  const conn = await mysql.createConnection({
    host,
    port: Number(process.env.DB_PORT || process.env.MYSQL_PORT || 3306),
    user,
    password: process.env.DB_PASSWORD || process.env.MYSQL_PASSWORD || "",
    // extra.sql can hold more than one statement.
    multipleStatements: true,
  });
  try {
    return await fn(conn);
  } finally {
    await conn.end().catch(() => {});
  }
}

async function createMysqlDatabase(appId) {
  const db = `app_${appId}`;
  await withMysql((conn) =>
    conn.query(`CREATE DATABASE IF NOT EXISTS \`${db}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
  );
  return { mysql_database: db };
}

async function dropMysqlDatabase(appId) {
  const db = `app_${appId}`;
  await withMysql((conn) => conn.query(`DROP DATABASE IF EXISTS \`${db}\``));
  return { mysql_database: db };
}

// ---- Cloudflare R2 (R2's S3-compatible API - no AWS SDK, signed inline) ----
// R2 speaks the S3 protocol; we sign each request with AWS Signature V4 using the
// R2 access keys. No aws-sdk / no extra dependency.
function r2Config() {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  return { accountId, accessKeyId, secretAccessKey, region: "auto", host: `${accountId}.r2.cloudflarestorage.com` };
}

function hmac(key, data) {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256hex(data) {
  return crypto.createHash("sha256").update(data, "utf8").digest("hex");
}

function rfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

// Signs and sends one S3 request to R2. `query` is a plain object, `body` a
// string (or null). Returns the raw fetch Response.
async function r2Fetch(method, pathname, query, body) {
  const cfg = r2Config();
  if (!cfg) return null;
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256hex(body || "");
  const canonicalQuery = Object.keys(query || {})
    .sort()
    .map((k) => `${rfc3986(k)}=${rfc3986(query[k])}`)
    .join("&");
  const canonicalHeaders = `host:${cfg.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [method, pathname, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256hex(canonicalRequest)].join("\n");
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${cfg.secretAccessKey}`, dateStamp), cfg.region), "s3"), "aws4_request");
  const signature = crypto.createHmac("sha256", signingKey).update(stringToSign, "utf8").digest("hex");
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const url = `https://${cfg.host}${pathname}${canonicalQuery ? `?${canonicalQuery}` : ""}`;
  return fetch(url, {
    method,
    headers: {
      Authorization: authorization,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      ...(body ? { "Content-Type": "application/xml" } : {}),
    },
    body: body || undefined,
  });
}

function escapeXml(s) {
  return String(s).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));
}

// Empties a bucket (R2 refuses to delete a non-empty bucket).
async function emptyR2Bucket(bucket) {
  let token;
  do {
    const query = { "list-type": "2" };
    if (token) query["continuation-token"] = token;
    const res = await r2Fetch("GET", `/${bucket}`, query, null);
    if (!res || !res.ok) return;
    const xml = await res.text();
    const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]);
    if (keys.length) {
      const body =
        `<Delete><Quiet>true</Quiet>` +
        keys.map((k) => `<Object><Key>${escapeXml(k)}</Key></Object>`).join("") +
        `</Delete>`;
      await r2Fetch("POST", `/${bucket}`, { delete: "" }, body);
    }
    const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
    const next = xml.match(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/);
    token = truncated && next ? next[1] : null;
  } while (token);
}

// Talks to the Cloudflare REST API (api.cloudflare.com) - used only for the
// public-access bit the S3 API can't do. Needs CF_API_TOKEN with R2 edit.
async function cfApi(method, path, body) {
  const token = process.env.CF_API_TOKEN;
  if (!token) return null;
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, json };
}

// Enables the bucket's managed r2.dev public URL and returns it. Best-effort:
// returns null (with a warning) if CF_API_TOKEN is missing or lacks R2 access.
async function enableR2Public(bucket) {
  const accountId = process.env.R2_ACCOUNT_ID;
  if (!process.env.CF_API_TOKEN || !accountId) return null;
  const base = `/accounts/${accountId}/r2/buckets/${bucket}/domains/managed`;
  const put = await cfApi("PUT", base, { enabled: true });
  if (!put || !put.ok) {
    console.warn(`[r2] could not enable public URL for ${bucket}: ${put ? put.status : "no token"}`);
    return null;
  }
  // The domain can take a moment to appear - poll briefly.
  for (let i = 0; i < 5; i++) {
    const get = await cfApi("GET", base);
    const domain = get && get.json && get.json.result && get.json.result.domain;
    if (domain) return `https://${domain}`;
    await new Promise((r) => setTimeout(r, 1200));
  }
  return null;
}

async function createR2Bucket(appId) {
  const bucket = r2BucketName(appId);
  const res = await r2Fetch("PUT", `/${bucket}`, null, null);
  if (!res) return { r2_bucket: null };
  // 200 = created, 409 = already exists (both fine).
  if (!res.ok && res.status !== 409) {
    throw new Error(`R2 create bucket ${bucket}: ${res.status} ${await res.text()}`);
  }
  const r2_public_url = await enableR2Public(bucket).catch((err) => {
    console.warn(`[r2] public URL for ${bucket} failed:`, err.message);
    return null;
  });
  return { r2_bucket: bucket, r2_public_url };
}

async function deleteR2Bucket(appId) {
  const bucket = r2BucketName(appId);
  let res = await r2Fetch("DELETE", `/${bucket}`, null, null);
  if (!res) return {};
  // 409 -> not empty: empty it, then retry.
  if (res.status === 409) {
    await emptyR2Bucket(bucket);
    res = await r2Fetch("DELETE", `/${bucket}`, null, null);
  }
  if (!res.ok && res.status !== 404) {
    throw new Error(`R2 delete bucket ${bucket}: ${res.status} ${await res.text()}`);
  }
  return { r2_bucket: bucket };
}

// ---- Supabase ----
function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const { createClient } = require("@supabase/supabase-js");
  return createClient(url, key, { auth: { persistSession: false } });
}

async function createSupabase(appId) {
  const sb = supabaseAdmin();
  if (!sb) return { schema: null, bucket: null };
  const schema = `app_${appId}`;
  const bucket = `app-${appId}`;
  const { error: schemaError } = await sb.rpc("exec_sql", {
    sql_string: `CREATE SCHEMA IF NOT EXISTS "${schema}"`,
  });
  if (schemaError) throw new Error(`schema ${schema}: ${schemaError.message}`);
  const { error: bucketError } = await sb.storage.createBucket(bucket, { public: true });
  if (bucketError && !/already exists|duplicate/i.test(bucketError.message)) {
    throw new Error(`bucket ${bucket}: ${bucketError.message}`);
  }
  return { schema, bucket };
}

async function removeSupabase(appId) {
  const sb = supabaseAdmin();
  if (!sb) return {};
  const schema = `app_${appId}`;
  const bucket = `app-${appId}`;
  await sb.rpc("exec_sql", { sql_string: `DROP SCHEMA IF EXISTS "${schema}" CASCADE` });
  try {
    const { data: files } = await sb.storage.from(bucket).list();
    if (files && files.length) await sb.storage.from(bucket).remove(files.map((f) => f.name));
  } catch {}
  await sb.storage.deleteBucket(bucket).catch(() => {});
  return { schema, bucket };
}

// ---- extra.sql (seed SQL that lives in the template repo) ----
// Reads the template repo's extra.sql for an engine: the local checkout first
// (dev), then the repo itself over the GitHub API (prod), so this works with or
// without a checkout on the server. Returns null when the file does not exist.
async function readExtraSql(engine) {
  if (!engine) return null;
  try {
    const sql = fs.readFileSync(path.join(__dirname, "..", engine, "extra.sql"), "utf8").trim();
    if (sql) return sql;
  } catch {}
  const token = process.env.GITHUB_TOKEN;
  if (!token) return null;
  try {
    const res = await fetch(
      `https://api.github.com/repos/${TEMPLATE_REPO_OWNER}/${engine}/contents/extra.sql?ref=${TEMPLATE_REPO_BRANCH}`,
      { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw" } }
    );
    if (!res.ok) return null;
    const sql = (await res.text()).trim();
    return sql || null;
  } catch {
    return null;
  }
}

// Supabase: run extra.sql with the app's schema on the search_path, so unqualified
// names land in app_<appId> and never touch public or another app.
async function execExtraSupa(appId, engine) {
  const sql = await readExtraSql(engine);
  if (!sql) return {};
  const sb = supabaseAdmin();
  if (!sb) return {};
  const schema = `app_${appId}`;
  const { error } = await sb.rpc("exec_sql", {
    sql_string: `SET search_path TO "${schema}", public;\n${sql}`,
  });
  if (error) throw new Error(`extra.sql (${schema}): ${error.message}`);
  return { extra_sql: "supa" };
}

// MySQL: run extra.sql inside the app's database.
async function execExtraMysql(appId, engine) {
  const sql = await readExtraSql(engine);
  if (!sql) return {};
  const db = `app_${appId}`;
  await withMysql((conn) => conn.query(`USE \`${db}\`;\n${sql}`));
  return { extra_sql: "mysql" };
}

// ==========================================
// ENGINE REGISTRY - the one place to edit
// ==========================================
const ENGINES = {
  // ---- Hostable app engines: clone the repo, run the app, deploy on push ----
  mongo: {
    label: "MongoDB + Cloudflare R2",
    deploy: true,
    env: mongoEnv,
    create: [createR2Bucket],
    remove: [deleteR2Bucket],
  },
  node: {
    label: "Node + MySQL + Cloudflare R2",
    deploy: true,
    env: mysqlEnv,
    create: [createMysqlDatabase, createR2Bucket, execExtraMysql],
    remove: [dropMysqlDatabase, deleteR2Bucket],
  },
  supa: {
    label: "Supabase",
    deploy: true,
    env: supaEnv,
    create: [createSupabase, execExtraSupa],
    remove: [removeSupabase],
  },
  laravel: {
    label: "Laravel + MySQL + Cloudflare R2",
    deploy: true,
    env: mysqlEnv,
    create: [createMysqlDatabase, createR2Bucket, execExtraMysql],
    remove: [dropMysqlDatabase, deleteR2Bucket],
  },

  // ---- Config-only engines: MCP tooling, no repo, no Coolify app ----
  wordpress: {
    label: "WordPress",
    deploy: false,
    env: null,
    create: [],
    remove: [],
  },
  shopify: {
    label: "Shopify",
    deploy: false,
    env: null,
    create: [],
    remove: [],
  },
  seo: {
    label: "SEO (OpenSEO)",
    deploy: false,
    env: null,
    create: [],
    remove: [],
  },
  agent: {
    label: "Everyday-life assistant",
    deploy: false,
    env: null,
    create: [],
    remove: [],
  },
};

const DEFAULT_ENGINE = "supa";

// The engine key picks the engine (e.g. "mongo", "supa", "node", "laravel").
function resolveEngine(engine, type = "") {
  const s = String(engine || "").toLowerCase();
  if (s.includes("spotify") || String(type || "").toLowerCase().includes("spotify")) return "node";
  return Object.keys(ENGINES).find((key) => s.includes(key)) || DEFAULT_ENGINE;
}

// The full registry entry for an engine key (never undefined - falls back to default).
function engineDefinition(engine) {
  return ENGINES[resolveEngine(engine)];
}

// Whether an engine produces a hostable app (gets a Coolify application).
// Config-only engines (wordpress, shopify, seo) return false.
function engineDeploys(engine) {
  return engineDefinition(engine).deploy !== false;
}

// ==========================================
// PUBLIC API (thin dispatchers over the registry)
// ==========================================
// The app's effective env map: engine defaults -> business-type env -> per-app
// overrides (later wins). `opts.businessEnv` is the business type's KEY -> value
// Runs a list of steps, collecting errors instead of throwing (best-effort).
// Steps receive (appId, engine) so ones like execExtraSql can locate the repo.
async function runSteps(appId, engine, steps, phase) {
  const out = { errors: [] };
  for (const step of steps) {
    try {
      Object.assign(out, (await step(appId, engine)) || {});
    } catch (err) {
      out.errors.push(`${step.name}: ${err.message}`);
      console.error(`[${appId}] ${phase} ${step.name} failed:`, err.message);
    }
  }
  return out;
}

// Creates everything the engine needs. Never throws.
async function provisionApp(appId, engineKey) {
  const engine = resolveEngine(engineKey);
  const out = await runSteps(appId, engine, ENGINES[engine].create, "provision");
  return { engine, schema: null, bucket: null, r2_bucket: null, r2_public_url: null, mysql_database: null, ...out };
}

// Tears down everything provisionApp created. Never throws.
async function deprovisionApp(appId, engineKey) {
  const engine = resolveEngine(engineKey);
  const out = await runSteps(appId, engine, ENGINES[engine].remove, "deprovision");
  return { engine, errors: out.errors };
}

module.exports = {
  ENGINES,
  DEFAULT_ENGINE,
  resolveEngine,
  engineDefinition,
  engineDeploys,
  readTemplateFile,
  WRAPPER_KEYS,
  renderEnv,
  replaceAppId,
  provisionApp,
  deprovisionApp,
};
