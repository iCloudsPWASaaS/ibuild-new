// ==========================================
// DOCKER SIZE CLIENT
// ==========================================
// Coolify runs the generated apps on this same Docker host, and the backend
// container has /var/run/docker.sock mounted. The public Coolify API has no
// container/image size endpoint, so read the daemon directly.
const http = require("http");

const SOCKET_PATH = process.env.DOCKER_SOCKET || "/var/run/docker.sock";
const API_VERSION = process.env.DOCKER_API_VERSION || "v1.43";

function request(pathname) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: SOCKET_PATH,
        path: `/${API_VERSION}${pathname}`,
        method: "GET",
        timeout: 20000,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`Docker ${pathname} -> ${res.statusCode}: ${body}`));
            return;
          }
          try {
            resolve(body ? JSON.parse(body) : null);
          } catch (error) {
            reject(new Error(`Docker ${pathname} returned invalid JSON: ${error.message}`));
          }
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("Docker request timed out")));
    req.end();
  });
}

function roundMB(bytes) {
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

// Sums each Coolify app's containers. SizeRootFs is the image plus the
// container's writable layer; volumes are added from /system/df UsageData.
// Bind mounts are not included because their size lives on the host path.
async function usageBytesByApp(appUuids) {
  const wanted = new Set((appUuids || []).filter(Boolean));
  if (!wanted.size) return {};

  const usage = await request("/system/df");
  const containers = Array.isArray(usage?.Containers) ? usage.Containers : [];
  const imageSizes = new Map(
    (usage?.Images || []).map((image) => [image.Id, Number(image.Size || 0)])
  );
  const volumeSizes = new Map(
    (usage?.Volumes || []).map((volume) => [
      volume.Name,
      Number(volume.UsageData?.Size || 0),
    ])
  );

  const totals = new Map([...wanted].map((uuid) => [uuid, 0]));
  const seenImages = new Map();
  const seenVolumes = new Map();

  for (const container of containers) {
    const appUuid = container?.Labels?.["coolify.applicationId"];
    if (!wanted.has(appUuid)) continue;

    const imageId = container.ImageID;
    const images = seenImages.get(appUuid) || new Set();
    const imageAlreadyCounted = Boolean(imageId && images.has(imageId));
    const rootFs = Number(container.SizeRootFs || 0);
    const writable = Number(container.SizeRw || 0);
    const imageSize = imageSizes.get(imageId) || 0;
    const containerBytes = imageAlreadyCounted
      ? writable
      : rootFs > 0
        ? rootFs
        : imageSize + writable;

    totals.set(appUuid, (totals.get(appUuid) || 0) + containerBytes);
    if (imageId) {
      images.add(imageId);
      seenImages.set(appUuid, images);
    }

    const volumes = seenVolumes.get(appUuid) || new Set();
    for (const mount of container.Mounts || []) {
      if (mount.Type !== "volume" || !mount.Name || volumes.has(mount.Name)) continue;
      volumes.add(mount.Name);
      const size = volumeSizes.get(mount.Name) || 0;
      if (size > 0) totals.set(appUuid, totals.get(appUuid) + size);
    }
    seenVolumes.set(appUuid, volumes);
  }

  return Object.fromEntries(totals);
}

module.exports = { usageBytesByApp, roundMB };
