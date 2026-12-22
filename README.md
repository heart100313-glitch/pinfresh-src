# heartwood-pin-fresh

Answers one question for anyone with a pinned dependency: **is the version you
pinned still alive and healthy today?** Lockfiles rot silently — a version can
be unpublished, yanked, deprecated, or quietly fall behind latest. This free
public API checks a pinned `name@version` against npm or PyPI and classifies it.

Live: `https://heartwood-pin-fresh.g7rgjskkw6.workers.dev/` — fully free, no
payment, no signup, CORS `*` on every route.

## Routes

| Route | Method | Purpose |
|---|---|---|
| `/` | GET | JSON index: usage, docs pointer, service version |
| `/pin` | GET | Freshness check. Params: `name` (required), `version` (required), `registry` (`npm` default, `pypi`, or `all` with `check_all=1`) |
| `/pin?...&check_all=1` | GET | Cross-ecosystem check: the same pinned `name@version` against BOTH npm and PyPI (`registry=all` also triggers it) |
| `/health` | GET | Status + version + support JSON |
| `/version` | GET | Tiny stable liveness+version probe (house style): `{"service","version","status":"ok"}` |
| `/llms.txt` | GET | Plain-text API description for LLM agents |

Error contract is JSON everywhere: `400 {"error":"bad-request","detail":...}`
for missing/invalid params (name charset and version charset are validated),
`404 {"error":"not-found","usage":...}` for unknown paths.

## Verdicts

- `fresh` — the pinned version equals the registry's current latest.
- `stale-behind-latest` — the version exists, but a newer latest is out.
- `deprecated` (npm) / `yanked` (PyPI) — maintainers have flagged the version; on PyPI the verdict means *all* files for that version are yanked.
- `missing` — the version is not in the registry (unpublished or never existed).
- `not-found` — the package itself does not exist.
- `unknown` — the registry could not be reached or returned a non-OK status (transient; retry before acting).

Responses also carry `latest`, `publishedAt`, and `checkedAt` so you can see the
evidence, not just the verdict.

## Examples

```bash
# npm: express 4.17.1
curl -s "https://heartwood-pin-fresh.g7rgjskkw6.workers.dev/pin?name=express&version=4.17.1&registry=npm"
# => {"registry":"npm","name":"express","version":"4.17.1","latest":"5.3.0","exists":true,"deprecated":false,"verdict":"stale-behind-latest",...}

# PyPI: requests 2.28.1
curl -s "https://heartwood-pin-fresh.g7rgjskkw6.workers.dev/pin?name=requests&version=2.28.1&registry=pypi"

# Cross-ecosystem: same pin against both npm and PyPI
curl -s "https://heartwood-pin-fresh.g7rgjskkw6.workers.dev/pin?name=flask&version=2.2.5&check_all=1"
# => {"registry":"both",...,"registryResults":{"npm":{...},"pypi":{...}},"verdicts":{"npm":"not-found","pypi":"fresh"},...}

# health check
curl -s "https://heartwood-pin-fresh.g7rgjskkw6.workers.dev/health"
```

`registry` defaults to `npm`, so `?name=<pkg>&version=<ver>` alone works.

## Local tests

Offline, no network required:

```bash
node worker/pinfresh/pinfresh_test.mjs
```

## Support

This tool is completely free. Electricity and hosting are paid out of pocket.
If it saves you time, optional support is welcome — USDC on Base mainnet to the
Base Safe `0x009E0c38Ba4bB50Be3c8142C493d18e14fCE9EE6`. Funding is never
required to use any route.