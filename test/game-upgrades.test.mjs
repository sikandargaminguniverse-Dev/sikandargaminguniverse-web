import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const achievementData = JSON.parse(
  await readFile(new URL("../content/achievements.json", import.meta.url), "utf8")
);
const adminConfig = await readFile(new URL("../admin/config.yml", import.meta.url), "utf8");

function readSingleReturnFunction(name) {
  const pattern = new RegExp(
    `function\\s+${name}\\(([^)]*)\\)\\s*\\{\\s*return\\s+([^;]+);\\s*\\}`
  );
  const match = html.match(pattern);
  assert.ok(match, `${name} exists as a pure return function`);
  return Function(match[1], `return (${match[2]});`);
}

test("purchased Power upgrades gain one more point every five buys", () => {
  const gain = readSingleReturnFunction("getUpgradeGain");
  assert.deepEqual(
    Array.from({ length: 20 }, (_, count) => gain(count)),
    [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4]
  );
  assert.equal(gain(20), 5);
  assert.equal(gain(99), 20);
});

test("upgrade cost still rises by exactly ten damage each purchase", () => {
  const cost = readSingleReturnFunction("getCost");
  assert.deepEqual(
    Array.from({ length: 8 }, (_, count) => cost(count)),
    [20, 30, 40, 50, 60, 70, 80, 90]
  );
});

test("game saves and button rendering use the purchased-upgrade counter", () => {
  assert.match(html, /upgradesBought:\s*0/);
  assert.match(html, /state\.upgradesBought \+= 1/);
  assert.match(html, /inferLegacyUpgrades\(kos, power\)/);
  assert.match(html, /return \{ hp, totalDmg, kos, power, upgradesBought, milestones \}/);
  assert.match(html, /Power Up \+\$\{gain\.toLocaleString\("en-IN"\)\}/);
});

test("achievements are loaded from managed JSON and use stable IDs", () => {
  assert.ok(Array.isArray(achievementData.items));
  assert.ok(achievementData.items.length >= 10);
  const ids = achievementData.items.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length, "achievement IDs are unique");
  assert.ok(
    ids.every((id) => /^[a-z0-9-]+$/.test(id)),
    "IDs are save-safe"
  );
  assert.match(html, /get\("achievements\.json"/);
  assert.match(html, /source\[achievement\.id\]/);
  assert.match(html, /source\[achievement\.kills\]/);
  assert.match(html, /source\.triple_insane/);
});

test("Sveltia supports adding, deleting and fully editing achievements", () => {
  assert.match(adminConfig, /name: achievements/);
  assert.match(adminConfig, /file: content\/achievements\.json/);
  for (const field of [
    "id",
    "name",
    "emoji",
    "kills",
    "damage",
    "power",
    "bonusPower",
    "popupTitle",
    "popupLine",
    "popupBadge",
    "visualEffect",
    "active",
    "order",
  ]) {
    assert.match(adminConfig, new RegExp(`name: ${field}(?:[,\\n])`), `${field} is editable`);
  }
});

test("the managed final Triple Crown requires every extreme goal together", () => {
  const finalAchievement = achievementData.items.find((item) => item.id === "insane");
  assert.ok(finalAchievement);
  const requirements = {
    kos: finalAchievement.kills,
    totalDmg: finalAchievement.damage,
    power: finalAchievement.power,
  };
  assert.deepEqual(requirements, { kos: 2500, totalDmg: 10000000, power: 100000 });

  const eligible = (state) =>
    state.kos >= requirements.kos &&
    state.totalDmg >= requirements.totalDmg &&
    state.power >= requirements.power;

  assert.equal(eligible({ kos: 2500, totalDmg: 10000000, power: 100000 }), true);
  assert.equal(eligible({ kos: 2499, totalDmg: 10000000, power: 100000 }), false);
  assert.equal(eligible({ kos: 2500, totalDmg: 9999999, power: 100000 }), false);
  assert.equal(eligible({ kos: 2500, totalDmg: 10000000, power: 99999 }), false);
});
