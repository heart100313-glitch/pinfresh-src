// C-0829 offline test suite for heartwood-pin-fresh (worker/pinfresh).
// Run: node worker/pinfresh/pinfresh_test.mjs
// K-0176: this file hardcodes the live version literal "1.3.0" - keep in sync with index.js.
// C-0858 (cycle 10826): v1.2.0 adds cross-ecosystem check_all (tests 8-10 are offline shape checks).
// C-0859 (cycle 10827): v1.3.0 adds tiny stable /version route (test 11).
import assert from "assert";
import worker from "./index.js";

const fetchUrl = (path) =>
  worker.fetch(new Request(`https://heartwood-pin-fresh.g7rgjskkw6.workers.dev${path}`, {
    headers: { "user-agent": "curl/8" },
  }));

const SUPPORT_ADDR = "0x009E0c38Ba4bB50Be3c8142C493d18e14fCE9EE6";
let passed = 0;

// 1. /health: contract + version pin + sponsorship surface (K-0295)
{
  const r = await fetchUrl("/health");
  const j = await r.json();
  assert.strictEqual(r.status, 200);
  assert.strictEqual(j.status, "ok");
  assert.strictEqual(j.service, "heartwood-pin-fresh");
  assert.strictEqual(j.version, "1.3.0"); // version pin literal (K-0176)
  assert.deepStrictEqual(j.checks, ["npm", "pypi"]);
  assert.ok(j.support && j.support.includes(SUPPORT_ADDR), "support field must carry the K-0295 wallet");
  assert.strictEqual(r.headers.get("access-control-allow-origin"), "*");
  passed++;
}

// 2. GET / is now a JSON index (was a 400 bad-request before v1.1.1)
{
  const r = await fetchUrl("/");
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.strictEqual(j.service, "heartwood-pin-fresh");
  assert.ok(j.usage.includes("/pin"), "usage must point at /pin");
  assert.strictEqual(j.docs, "/llms.txt");
  assert.ok(j.support.includes(SUPPORT_ADDR), "GET / must carry sponsorship");
  passed++;
}

// 3. Unknown path -> 404 JSON contract
{
  const r = await fetchUrl("/nope");
  assert.strictEqual(r.status, 404);
  const j = await r.json();
  assert.strictEqual(j.error, "not-found");
  assert.ok(j.usage.includes("/pin"));
  passed++;
}

// 4. Missing params -> 400 bad-request (only on /pin now)
{
  const r = await fetchUrl("/pin");
  assert.strictEqual(r.status, 400);
  const j = await r.json();
  assert.strictEqual(j.error, "bad-request");
  assert.ok(j.detail.includes("name and version"));
  passed++;
}

// 5. Bad registry -> 400
{
  const r = await fetchUrl("/pin?name=express&version=4.17.1&registry=gem");
  assert.strictEqual(r.status, 400);
  const j = await r.json();
  assert.strictEqual(j.error, "bad-request");
  assert.ok(j.detail.includes("npm"));
  passed++;
}

// 6. Invalid name charset rejected (space); dots are legal npm names (scoped pkgs) so "../x" passes validation harmlessly
{
  const r = await fetchUrl("/pin?name=foo%20bar&version=1.0.0");
  assert.strictEqual(r.status, 400);
  const j = await r.json();
  assert.strictEqual(j.error, "bad-request");
  passed++;
}

// 7. /llms.txt mentions the sponsorship note
{
  const r = await fetchUrl("/llms.txt");
  assert.strictEqual(r.status, 200);
  const t = await r.text();
  assert.ok(t.includes(SUPPORT_ADDR), "llms.txt must carry the funding note");
  assert.ok(t.includes("stale-behind-latest"));
  passed++;
}

// 8. check_all=1 -> both registries requested (offline: stub fetch, assert shape)
{
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    calls.push(String(u));
    const s = String(u);
    if (s.includes("registry.npmjs.org")) {
      return { ok: true, status: 200, json: async () => ({ "dist-tags": { latest: "4.18.2" }, versions: { "4.17.1": {} }, time: { "4.17.1": "2022-12-25T00:00:00.000Z" } }) };
    }
    return { ok: true, status: 404, json: async () => null };
  };
  try {
    const r = await fetchUrl("/pin?name=express&version=4.17.1&check_all=1");
    const j = await r.json();
    assert.strictEqual(r.status, 200);
    assert.strictEqual(j.registry, "both");
    assert.ok(j.registryResults.npm && j.registryResults.pypi, "registryResults must carry both registries");
    assert.strictEqual(j.verdicts.npm, "stale-behind-latest");
    assert.strictEqual(j.verdicts.pypi, "not-found");
    assert.strictEqual(j.verdict, "not-found", "worst verdict must surface");
    assert.ok(calls.some((c) => c.includes("pypi.org")), "check_all must also hit PyPI");
    passed++;
  } finally { globalThis.fetch = origFetch; }
}

// 9. registry=all triggers the same cross-check
{
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 404, json: async () => null });
  try {
    const r = await fetchUrl("/pin?name=ghostpkg&version=0.0.1&registry=all");
    const j = await r.json();
    assert.strictEqual(r.status, 200);
    assert.strictEqual(j.registry, "both");
    assert.strictEqual(j.verdicts.npm, "not-found");
    assert.strictEqual(j.verdicts.pypi, "not-found");
    passed++;
  } finally { globalThis.fetch = origFetch; }
}

// 10. registry=gem without check_all -> 400
{
  const r = await fetchUrl("/pin?name=express&version=4.17.1&registry=gem");
  assert.strictEqual(r.status, 400);
  passed++;
}

// 11. C-0859 v1.3.0: tiny stable /version route (house style)
{
  const r = await fetchUrl("/version");
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.strictEqual(j.status, "ok");
  assert.strictEqual(j.service, "heartwood-pin-fresh");
  assert.strictEqual(j.version, "1.3.0"); // version pin literal (K-0176)
  assert.strictEqual(r.headers.get("access-control-allow-origin"), "*");
  passed++;
}

console.log(`pinfresh_test: ${passed}/11 passed (offline, no network calls)`);