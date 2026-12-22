// heartwood-pin-fresh — pinned-dependency freshness check
// Question: "Is the version I pinned still alive and healthy TODAY?"
// registries: npm, pypi. Free public checks, no auth, no payment.
// v1.3.0 (C-0859, cycle 10827): tiny stable /version route (house style — same tiny
// {service,version,status} liveness contract used by wrenchkit/agentscan/status/portfolio)
// so monitoring agents and drift guards can pin the worker without parsing the heavier
// /health payload. No other behavior change.
const SERVICE = "heartwood-pin-fresh";
const VERSION = "1.3.0";
const SUPPORT = "Optional (never required): this free tool is maintained out of pocket. Optional USDC tips on Base mainnet (eip155:8453) to Base Safe 0x009E0c38Ba4bB50Be3c8142C493d18e14fCE9EE6.";

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
  });

const LLMS_TXT = `# heartwood-pin-fresh

> Free public API: checks whether a pinned dependency version is still alive and healthy on npm or PyPI (exists / deprecated / yanked / behind-latest).

## Endpoints

- GET /health - service health and version, JSON.
- GET /version - tiny stable liveness+version probe (house style): {"service":"heartwood-pin-fresh","version":"1.3.0","status":"ok"}.
- GET /pin?name=<package>&version=<version>&registry=npm|pypi - freshness check. registry defaults to npm. No auth, no payment, free.
- GET /pin?name=<package>&version=<version>&check_all=1 - cross-ecosystem check: same pinned version against BOTH npm and PyPI (registry=all also works).

## Verdicts

- fresh - pinned version equals the registry latest.
- stale-behind-latest - version exists but a newer latest exists.
- deprecated (npm) / yanked (pypi) - maintainers flagged the version.
- missing - version not in the registry.
- not-found - package does not exist.

Optional extra: &check_all=1 (or &compare=1, or registry=all) also checks the SAME
pinned version against the other registry - useful for cross-ecosystem packages.
Response then carries registryResults.{npm,pypi} with the per-registry verdicts.

## Errors

JSON contract on every route: 400 {"error":"bad-request","detail":...} for missing/invalid params; 404 {"error":"not-found","usage":...} for unknown paths.

## Optional support

This free tool is maintained on electricity paid out of pocket. If it helps you, optional support: Base Safe 0x009E0c38Ba4bB50Be3c8142C493d18e14fCE9EE6 (USDC on Base).

## Example

GET https://heartwood-pin-fresh.g7rgjskkw6.workers.dev/pin?name=express&version=4.17.1&registry=npm
=> {"registry":"npm","name":"express","version":"4.17.1","latest":"5.3.0","exists":true,"deprecated":false,"verdict":"stale-behind-latest",...}
`;

async function fetchJson(url, opts = {}) {
  try {
    const r = await fetch(url, {
      ...opts,
      headers: { "user-agent": "heartwood-pin-fresh/1.0 (+https://workers.dev)", ...(opts.headers || {}) },
    });
    return { status: r.status, body: r.ok ? await r.json().catch(() => null) : null };
  } catch (e) {
    return { status: 0, error: String(e && e.message || e) };
  }
}

async function checkNpm(name, version) {
  const out = { registry: "npm", name, version };
  const pkgRes = await fetchJson(`https://registry.npmjs.org/${encodeURIComponent(name)}`);
  if (pkgRes.status === 404) {
    out.verdict = "not-found";
    out.detail = "package does not exist on npm";
    return out;
  }
  if (!pkgRes.body) {
    out.verdict = "unknown";
    out.detail = pkgRes.error ? `fetch error: ${pkgRes.error}` : `registry status ${pkgRes.status}`;
    return out;
  }
  const pkg = pkgRes.body;
  const latest = (pkg["dist-tags"] && pkg["dist-tags"].latest) || null;
  out.latest = latest;
  const time = (pkg.time && pkg.time[version]) || null;
  out.publishedAt = time;
  if (pkg.versions && pkg.versions[version]) {
    out.exists = true;
    const dep = pkg.versions[version].deprecated;
    out.deprecated = !!dep;
    if (dep) out.deprecationNote = dep;
    out.verdict = latest && version !== latest ? "stale-behind-latest" : "fresh";
    out.detail = dep
      ? `version ${version} is flagged deprecated by maintainers`
      : version === latest
        ? `version ${version} is the current latest`
        : `version ${version} exists but latest is ${latest}`;
  } else {
    out.exists = false;
    out.verdict = "missing";
    out.detail = `version ${version} is not in the registry (unpublished or never existed)`;
  }
  return out;
}

async function checkPypi(name, version) {
  const out = { registry: "pypi", name, version };
  const res = await fetchJson(`https://pypi.org/pypi/${encodeURIComponent(name)}/${encodeURIComponent(version)}/json`);
  if (res.status === 404) {
    // distinguish: does the package exist at all?
    const pkgRes = await fetchJson(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`);
    if (pkgRes.status === 404) {
      out.verdict = "not-found";
      out.detail = "package does not exist on PyPI";
    } else {
      out.verdict = "missing";
      out.latest = pkgRes.body && pkgRes.body.info ? pkgRes.body.info.version : null;
      out.detail = `version ${version} not published; latest is ${out.latest}`;
    }
    return out;
  }
  if (!res.body) {
    out.verdict = "unknown";
    out.detail = res.error ? `fetch error: ${res.error}` : `PyPI status ${res.status}`;
    return out;
  }
  const files = res.body.urls || [];
  const yanked = files.length > 0 && files.every((f) => f.yanked);
  out.exists = true;
  out.yanked = yanked;
  // latest via project doc (cheap-ish); best-effort
  const pkgRes = await fetchJson(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`);
  const latest = pkgRes.body && pkgRes.body.info ? pkgRes.body.info.version : null;
  out.latest = latest;
  out.publishedAt = files[0] ? files[0].upload_time_iso_8601 : null;
  if (yanked) {
    out.verdict = "yanked";
    out.detail = `all ${version} files are yanked on PyPI`;
  } else if (latest && version !== latest) {
    out.verdict = "stale-behind-latest";
    out.detail = `version ${version} exists but latest is ${latest}`;
  } else {
    out.verdict = "fresh";
    out.detail = `version ${version} is the current latest`;
  }
  return out;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return json({ status: "ok", service: SERVICE, version: VERSION, checks: ["npm", "pypi"], support: SUPPORT });

    // C-0859 v1.3.0: tiny stable /version route (house style, like wrenchkit v1.0.6)
    if (url.pathname === "/version") return json({ status: "ok", service: SERVICE, version: VERSION });

    if (url.pathname === "/llms.txt") {
      return new Response(LLMS_TXT, {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*" },
      });
    }

    if (url.pathname === "/") {
      return json({
        service: SERVICE,
        version: VERSION,
        usage: "GET /pin?name=<pkg>&version=<ver>&registry=npm|pypi (registry defaults to npm); &check_all=1 checks both registries",
        docs: "/llms.txt",
        support: SUPPORT,
      });
    }

    if (url.pathname !== "/pin") {
      return json({
        error: "not-found",
        usage: "GET /pin?name=<pkg>&version=<ver>&registry=npm|pypi (registry defaults to npm); &check_all=1 checks both registries",
      }, 404);
    }

    const name = url.searchParams.get("name");
    const version = url.searchParams.get("version");
    let registry = (url.searchParams.get("registry") || "npm").toLowerCase();
    const checkAll = url.searchParams.has("check_all") || url.searchParams.has("compare") || registry === "all";

    if (!name || !version) return json({ error: "bad-request", detail: "both name and version are required" }, 400);
    if (!/^[a-zA-Z0-9@._\-\/]+$/.test(name)) return json({ error: "bad-request", detail: "invalid package name" }, 400);
    if (!/^[a-zA-Z0-9._\-+]+$/.test(version)) return json({ error: "bad-request", detail: "invalid version" }, 400);
    if (registry !== "npm" && registry !== "pypi" && !(checkAll && registry === "all")) return json({ error: "bad-request", detail: "registry must be npm, pypi, or all (with check_all)" }, 400);
    if (checkAll) registry = "npm";

    let result;
    if (checkAll) {
      const npmRes = await checkNpm(name, version);
      const pypiRes = await checkPypi(name, version);
      result = {
        registry: "both",
        name,
        version,
        registryResults: { npm: npmRes, pypi: pypiRes },
        verdicts: { npm: npmRes.verdict, pypi: pypiRes.verdict },
      };
      const worst = [npmRes.verdict, pypiRes.verdict].find((v) => v === "not-found" || v === "missing" || v === "deprecated" || v === "yanked");
      result.verdict = worst || "fresh-or-stale";
      result.detail = `npm: ${npmRes.verdict}${npmRes.latest ? " (latest " + npmRes.latest + ")" : ""}; pypi: ${pypiRes.verdict}${pypiRes.latest ? " (latest " + pypiRes.latest + ")" : ""}`;
    } else {
      result = registry === "pypi" ? await checkPypi(name, version) : await checkNpm(name, version);
    }
    result.service = SERVICE;
    result.checkedAt = new Date().toISOString();
    return json(result);
  },
};