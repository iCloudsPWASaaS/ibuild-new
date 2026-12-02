const MB = 1024 * 1024;

// Sums the deployed size recorded on each shipped app. The size is measured
// from Docker (image + writable layer + named volumes) after deployment.
async function storageUsageMB(userId, Preference, excludePreferenceId) {
  const query = { userId };
  if (excludePreferenceId) query._id = { $ne: excludePreferenceId };
  const preferences = await Preference.find(query).select("userInput.deploySizeBytes").lean();
  const bytes = preferences.reduce(
    (total, item) => total + Number(item.userInput?.deploySizeBytes || 0),
    0
  );
  return Math.round((bytes / MB) * 100) / 100;
}

module.exports = { storageUsageMB };
