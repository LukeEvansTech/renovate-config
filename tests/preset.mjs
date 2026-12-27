// Use the same Renovate installation as the validator. Supply a local preset
// so both update paths run without fetching releases or writing to the checkout.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const bin = realpathSync(process.argv[2]);
const load = (name) => import(new URL(name, pathToFileURL(bin)));
const json5 = createRequire(bin)("json5");
const { GlobalConfig } = await load("config/global.js");
const { extractPackageFile } = await load("modules/manager/index.js");
const { applyPackageRules } = await load("util/package-rules/index.js");
const { presetSources, resolveConfigPresets } = await load(
  "config/presets/index.js",
);
const { doAutoReplace } = await load(
  "workers/repository/update/branch/auto-replace.js",
);

const packageFile = "default.json";
const content = readFileSync(packageFile, "utf8");
const settings = json5.parse(readFileSync(".renovaterc.json5", "utf8"));
const packageName = "home-operations/renovate-presets";
const manager = settings.customManagers.find(
  (m) => m.depNameTemplate === packageName,
);
assert.ok(manager);
const extract = async (text) => {
  const file = await extractPackageFile("regex", text, packageFile, manager);
  assert.equal(file?.deps.length, 1);
  return file.deps[0];
};

const localDir = mkdtempSync(join(tmpdir(), "preset-"));
try {
  GlobalConfig.set({ localDir, presetCachePersistence: false });
  const dep = await extract(content);
  assert.equal(dep.depName, packageName);
  assert.equal(dep.datasource, "github-releases");
  assert.match(dep.currentValue, /^\d+\.\d+\.\d+$/);
  assert.match(dep.currentDigest, /^[a-f0-9]{40}$/);
  assert.ok(!dep.digestPinningUnsupported);

  const next = dep.currentValue.split(".");
  next[2] = String(Number(next[2]) + 1);
  const newDigest =
    dep.currentDigest === "a".repeat(40) ? "b".repeat(40) : "a".repeat(40);
  for (const updateType of ["patch", "digest"]) {
    const newValue = updateType === "patch" ? next.join(".") : dep.currentValue;
    const upgrade = await applyPackageRules({
      ...manager,
      ...dep,
      manager: "regex",
      packageFile,
      packageName,
      depIndex: 0,
      packageRules: JSON.parse(content).packageRules,
      updateType,
      newValue,
      newDigest,
    });
    assert.equal(upgrade.pinDigests, true);
    assert.equal(upgrade.dependencyDashboardApproval, true);
    assert.equal(upgrade.automerge, true);

    const edited = await doAutoReplace(upgrade, content, false);
    const after = await extract(edited);
    assert.equal(after.currentValue, newValue);
    assert.equal(after.currentDigest, newDigest);
    const expected = JSON.parse(content);
    expected.description = expected.description.replace(
      dep.currentValue,
      newValue,
    );
    expected.extends[0] = "github>" + packageName + "#" + newDigest;
    assert.deepEqual(JSON.parse(edited), expected);

    presetSources.github.load = async () => ({
      async getPreset({ repo, tag }) {
        assert.equal(repo, packageName);
        assert.equal(tag, newDigest);
        return { dependencyDashboard: { title: "Fixture" } };
      },
    });
    const { config } = await resolveConfigPresets(JSON.parse(edited));
    assert.equal(config.dependencyDashboard.title, "Fixture");
  }
} finally {
  rmSync(localDir, { recursive: true, force: true });
}
