# API contract (`openapi/`)

The source of the REST API. The Go server bindings (`elo-web-service/pkg/api/generated.go`)
and the TypeScript client types (`nextjs/app/api-types.gen.ts`) are generated
from it. Repo-wide rules, toolchain and commands: the root [AGENTS.md](../AGENTS.md).

## Files

`openapi.yaml` is the entry point, with `$ref`s into one file per domain:
`common`, `admin`, `arenas`, `audit`, `auth`, `clubs`, `games`, `markets`,
`matches`, `players`, `settings`, `tables`, `tags`, `tournaments`, `tenants`,
`users`. SSE endpoints are intentionally not in the spec —
`nextjs/hooks/useTableSSE.ts` and the other SSE hooks use a manual fetch.

## Rules

- **Edit the spec first, then regenerate** with `make generate-api` (Go and
  TypeScript together) — never edit a generated file. `openapi/bundled.json`
  is a gitignored intermediate of the Go step (`tools/bundle-openapi`
  resolves the cross-file `$ref`s, then `oapi-codegen` writes the bindings);
  never edit or commit it.
- **Every id-bearing property MUST `$ref` the shared `Base58ID` schema**
  (`common.yaml`) — the openapilint test (`elo-web-service/internal/openapilint`,
  part of `go test ./...`) fails the build otherwise. Path and query params
  with id values stay plain `type: string`; handlers parse them with
  `api.parseIDParam`.
- `operationId`s are contract: they become the generated Go handler method
  names, and the frontend slices (`nextjs/app/api/<domain>.ts`) are
  type-checked against the paths. Keep them stable; renaming one touches
  both ends.
