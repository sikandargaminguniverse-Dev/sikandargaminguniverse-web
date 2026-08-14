import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

function readSingleReturnFunction(name) {
  const pattern = new RegExp(`function\\s+${name}\\(([^)]*)\\)\\s*\\{\\s*return\\s+([^;]+);\\s*\\}`);
  const match = html.match(pattern);
  assert.ok(match, `${name} exists as a pure return function`);
  return Function(match[1], `return (${match[2]});`);
}

test("purchased Power upgrades gain one more point every five buys", () => {
  const gain = readSingleReturnFunction("getUpgradeGain");
  assert.deepEqual(
    Array.from({ length: 20 }, (_, count) => gain(count)),
    [1,1,1,1,1, 2,2,2,2,2, 3,3,3,3,3, 4,4,4,4,4]
  );
  assert.equal(gain(20), 5);
  assert.equal(gain(99), 20);
});

test("upgrade cost still rises by exactly ten damage each purchase", () => {
  const cost = readSingleReturnFunction("getCost");
  assert.deepEqual(
    Array.from({ length: 8 }, (_, count) => cost(count)),
    [20,30,40,50,60,70,80,90]
  );
});

test("game saves and button rendering use the purchased-upgrade counter", () => {
  assert.match(html, /upgradesBought:\s*0/);
  assert.match(html, /state\.upgradesBought \+= 1/);
  assert.match(html, /inferLegacyUpgrades\(kos, power\)/);
  assert.match(html, /return \{ hp, totalDmg, kos, power, upgradesBought, milestones \}/);
  assert.match(html, /Power Up \+\$\{gain\.toLocaleString\("en-IN"\)\}/);
});
