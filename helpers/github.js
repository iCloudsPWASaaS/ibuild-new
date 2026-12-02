// ==========================================
// GITHUB CLIENT (repo / branch / file uploads)
// ==========================================
// Used only by the ship flow. The AI Builder sends a JSON file list; when the
// repo/branch is missing we create it and commit those files, then Coolify
// builds the branch. Uses GITHUB_TOKEN (needs repo creation + contents write).
const API = "https://api.github.com";

function token() {
  const value = process.env.GITHUB_TOKEN;
  if (!value) throw new Error("GITHUB_TOKEN is not configured");
  return value;
}

async function request(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token()}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // non-JSON body
  }
  if (!res.ok) {
    if (res.status === 404) return { notFound: true, status: res.status, json };
    const detail = (json && (json.message || json.error)) || text || res.statusText;
    throw new Error(`GitHub ${method} ${path} -> ${res.status}: ${detail}`);
  }
  return json;
}

function splitRepo(repo) {
  const [owner, name] = String(repo || "").split("/");
  if (!owner || !name) throw new Error(`Invalid REPO: ${repo}`);
  return { owner, name };
}

async function repoExists(repo) {
  const result = await request("GET", `/repos/${repo}`);
  return !result.notFound;
}

async function branchExists(repo, branch) {
  const result = await request("GET", `/repos/${repo}/branches/${encodeURIComponent(branch)}`);
  return !result.notFound;
}

async function createRepo(repo) {
  const { owner, name } = splitRepo(repo);
  // Create under the user account only when REPO's owner is that user.
  const me = await request("GET", "/user");
  if (me && me.login && String(me.login).toLowerCase() === owner.toLowerCase()) {
    return request("POST", "/user/repos", {
      name,
      private: true,
      auto_init: false,
    });
  }
  return request("POST", `/orgs/${owner}/repos`, {
    name,
    private: true,
    auto_init: false,
  });
}

async function getRef(repo, branch) {
  const result = await request("GET", `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
  return result.notFound ? null : result;
}

async function getCommit(repo, sha) {
  return request("GET", `/repos/${repo}/git/commits/${sha}`);
}

async function createRef(repo, branch, sha) {
  return request("POST", `/repos/${repo}/git/refs`, {
    ref: `refs/heads/${branch}`,
    sha,
  });
}

async function updateRef(repo, branch, sha) {
  return request("PATCH", `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { sha });
}

async function createBlob(repo, content, encoding) {
  return request("POST", `/repos/${repo}/git/blobs`, { content, encoding });
}

async function createTree(repo, tree, baseTree) {
  return request("POST", `/repos/${repo}/git/trees`, {
    tree,
    ...(baseTree ? { base_tree: baseTree } : {}),
  });
}

async function createCommit(repo, message, tree, parents) {
  return request("POST", `/repos/${repo}/git/commits`, { message, tree, parents });
}

// Creates an empty branch (a root commit carrying an empty tree) so Coolify has
// something to point at before the agent pushes the real files.
async function createBranch(repo, branch) {
  const tree = await createTree(repo, []);
  const commit = await createCommit(repo, `Initial branch ${branch}`, tree.sha, []);
  await createRef(repo, branch, commit.sha);
  return commit;
}

function safePath(value) {
  const path = String(value || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!path || path.includes("..") || path.endsWith("/")) return null;
  return path;
}

function normaliseFiles(files) {
  if (!Array.isArray(files)) return [];
  const out = [];
  for (const file of files) {
    const path = safePath(file && file.path);
    if (!path) continue;
    const encoding = file.encoding === "base64" ? "base64" : "utf-8";
    out.push({ path, content: String(file.content ?? ""), encoding });
  }
  return out;
}

// Commits all files to `branch`. If the branch exists, the commit is layered on
// its current tree; otherwise a root commit is created and the branch ref is
// added. Returns the commit object.
async function uploadFiles(repo, branch, files, message) {
  const entries = normaliseFiles(files);
  if (!entries.length) throw new Error("No files to upload");

  const ref = await getRef(repo, branch);
  let baseTree = null;
  let parents = [];
  if (ref) {
    const commit = await getCommit(repo, ref.object.sha);
    baseTree = commit.tree.sha;
    parents = [ref.object.sha];
  }

  const treeEntries = [];
  for (const file of entries) {
    const blob = await createBlob(repo, file.content, file.encoding);
    treeEntries.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
  }
  const tree = await createTree(repo, treeEntries, baseTree);
  const commit = await createCommit(repo, message || "Ship app", tree.sha, parents);
  if (ref) await updateRef(repo, branch, commit.sha);
  else await createRef(repo, branch, commit.sha);
  return commit;
}

module.exports = {
  repoExists,
  branchExists,
  createRepo,
  createBranch,
  uploadFiles,
  normaliseFiles,
};
