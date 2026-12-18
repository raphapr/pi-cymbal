# pi-cymbal

Pi extension for Cymbal.

Cymbal is agent-native code navigation. It indexes code with tree-sitter and returns symbol, reference, import, and diff context for agents.

## Why this package?

Pi has file and shell tools. `pi-cymbal` adds Cymbal tools so agents can inspect indexed code before using broad grep, find, or read loops.

## Features

- Adds `cymbal_*` tools to Pi.
- Searches symbols and text through Cymbal's index.
- Reads symbols, files, and line ranges with `cymbal_show`.
- Inspects references, impacts, imports, implementations, and symbol diffs.
- Picks ranked, explained tests for a change.
- Returns structured results to codemode scripts.
- Runs Cymbal nudges before eligible `bash`, `grep`, `find`, and `read` calls.
- Leaves original tool calls unchanged.

## Requirements

- Pi on Node.js `>=22.19.0`
- Cymbal `v0.19.0`. CI pins this version for the documented tool and flag surface. Other versions may expose a different command contract.
- Cymbal binary on `PATH`, or `CYMBAL_BIN` set

```sh
export CYMBAL_BIN=/absolute/path/to/cymbal
```

## Install

```sh
pi install npm:pi-cymbal
```

From GitHub:

```sh
pi install git:github.com/raphapr/pi-cymbal
```

Local development:

```sh
pi --no-extensions -e .
```

`--no-extensions` avoids conflicts with an already installed `pi-cymbal`.

## Quick start

```text
Use Cymbal to map this repo before editing.
```

```text
Find references to registerCymbalHooks with Cymbal.
```

## Available tools

| Need                           | Pi tool                           | Cymbal command                       |
| ------------------------------ | --------------------------------- | ------------------------------------ |
| Repo overview                  | `cymbal_map`                      | `cymbal ls [path] --stats`           |
| Indexed file inventory         | `cymbal_map` with `names: true`   | `cymbal ls --names [pattern]`        |
| Structural summary             | `cymbal_structure`                | `cymbal structure`                   |
| Symbol search                  | `cymbal_search`                   | `cymbal search <query>`              |
| Text search                    | `cymbal_search` with `text: true` | `cymbal search --text <query>`       |
| File outline                   | `cymbal_outline`                  | `cymbal outline <file>`              |
| Symbol, file, or range content | `cymbal_show`                     | `cymbal show <target>`               |
| References                     | `cymbal_refs`                     | `cymbal refs <symbol>`               |
| Upstream impact                | `cymbal_impact`                   | `cymbal impact <symbol>`             |
| Import relationships           | `cymbal_importers`                | `cymbal importers <file-or-package>` |
| Implementation relationships   | `cymbal_impls`                    | `cymbal impls <symbol>`              |
| Diff-scoped impact             | `cymbal_changed`                  | `cymbal changed`                     |
| Tests affected by a change     | `cymbal_affected_tests`           | `cymbal affected-tests [file ...]`   |
| Symbol diff                    | `cymbal_diff`                     | `cymbal diff <symbol> [base]`        |
| Explicit index refresh         | `cymbal_index`                    | `cymbal index [path]`                |
| Guided investigation           | `cymbal_investigate`              | `cymbal investigate <symbol>`        |
| Call trace                     | `cymbal_trace`                    | `cymbal trace <symbol>`              |
| Context bundle                 | `cymbal_context`                  | `cymbal context <symbol>`            |

## Common workflows

### Orient first

Use `cymbal_map` or `cymbal_structure` before editing unfamiliar code.

Useful params:

- `cymbal_map`: `path`, `depth`, `stats`, `repos`
- `cymbal_structure`: `limit`

### List indexed files

Use `cymbal_map` with `names: true` to list sorted, repo-relative code paths:

```json
{ "names": true, "pattern": "**/*.ts", "lang": "typescript", "format": "json" }
```

Omit `pattern` and `lang` for the full inventory. Patterns match substrings or globs with `**`, without brace expansion. Language names match those shown by `stats`. Names mode uses the current repository and cannot combine with `path`, `depth`, `stats`, or `repos`; `pattern` and `lang` require `names: true`.

The inventory includes only indexed files, after skip rules. Use Pi's `find` for exact filesystem globs, non-code files, or files excluded from the index. Empty JSON inventories return `results: []`.

### Search and read narrowly

Use `cymbal_search`, `cymbal_outline`, and `cymbal_show` instead of broad grep/read loops.

With `text: true`, each query is a case-sensitive Go regex matched per line. Prefix `(?i)` to ignore case. Multiple `queries` match any of them, for example `{ "queries": ["auth0", "recipient"], "text": true }` searches `(?:auth0)|(?:recipient)`. Empty text searches add a short hint to the result.

### Check relationships before refactors

Use `cymbal_refs`, `cymbal_impact`, `cymbal_importers`, and `cymbal_impls` before changing exported symbols or imports.

### Review what your diff affects

Use `cymbal_changed` to see the changed symbols of your current git diff plus their references and transitive impact in one call, before refactors or PRs. Scope it with `staged` (staged changes) or `base` (diff against a git ref); the two cannot be combined. Tune the blast radius with `depth`, `limit`, `maxSymbols`, `maxImpact`, `noTests`, `testPath`, and `resolveScope`.

### Pick tests for a change

Use `cymbal_affected_tests` to rank the test files a change likely affects. It reads only unstaged changes by default, so after `git add` pass `staged: true` or `base: "HEAD"`. Use `staged`, `base`, or `files` instead of the default; `files` analyzes whole files, so it is less precise, and none of the three combine. Each test lists its dependency evidence and a `high`, `medium`, or `low` confidence. Tune the search with `depth`, `limit`, `maxEvidence`, `maxSymbols`, `testPath`, and `resolveScope`.

The selection is advisory: it does not prove that other tests are safe to skip. Cymbal exits 0 for every selection, so pi-cymbal reads the reported status instead: `complete` shows as `ok`, while `partial` and `unavailable` show as warnings, meaning you should run the full suite too. Unknown or missing statuses also show as `partial`. JSON output is often larger than the model's output limit; the model then sees a preview and a `fullOutputPath`, with the selection status unchanged. Validated languages are Go, JavaScript, TypeScript, TSX, and Python. See the [Cymbal v0.19.0 release notes](https://github.com/1broseidon/cymbal/releases/tag/v0.19.0).

### Cross-language and blast-radius params

- `resolveScope` (`same` | `family` | `all`, default `family`) on `cymbal_impact`, `cymbal_trace`, `cymbal_investigate`, `cymbal_changed`, and `cymbal_affected_tests` constrains cross-language name resolution.
- `noTests` on `cymbal_impact` and `cymbal_changed` excludes callers in test files from the impact set. Impact graphs also hide test callers but retain reachable production callers through indirect edges.
- `testPath` on `cymbal_impact`, `cymbal_changed`, and `cymbal_affected_tests` adds test-path patterns to the built-in conventions, for example `{"testPath": ["qa/", "**/*_it.go"]}`. Patterns use substring or glob-with-`**` matching, without brace expansion. They affect production/test splits and reference counts even without `noTests`.
- `includeUnresolved` keeps unresolved targets that are otherwise filtered out: on `cymbal_trace` it affects text, JSON, and graph output; on `cymbal_impact` it adds unresolved nodes to the graph output.
- `graph`, `graphFormat` (`mermaid` | `dot` | `json`), and `graphLimit` on `cymbal_impact` and `cymbal_trace` render call graphs, matching `cymbal_importers` and `cymbal_impls`.

### Results since v0.17.0

An empty answer is a result, not an error. `cymbal_impact`, `cymbal_trace`, `cymbal_refs`, and `cymbal_impls` return their usual header with a zero count (`total_callers: 0`, `ref_count: 0`, `implementor_count: 0`) or an empty `results` list in JSON. A name the index has never seen returns `status: "not_found"`.

When a batch mixes resolved and unknown names, pi-cymbal keeps the resolved output and sets `status: "partial"`. The `symbol not found: X` lines are appended to agent output and added as top-level `status` and `diagnostics` fields in JSON output.

These tools match bare names: use `Run`, not `Worker.Run`. Qualified names still work in `cymbal_show`. Symbol JSON now includes a `body_hash` for detecting changes to a single symbol. See the [Cymbal v0.17.0](https://github.com/1broseidon/cymbal/releases/tag/v0.17.0) and [v0.16.2](https://github.com/1broseidon/cymbal/releases/tag/v0.16.2) release notes.

### JSON compatibility since v0.15.0

pi-cymbal preserves the CLI's JSON payloads. Single-symbol trace and impact payloads remain object-shaped.

**Breaking change:** `cymbal_investigate` now uses the same envelope for single and batch requests. Iterate `payload.results.results`; each entry has a `symbol` and either a `result` or an `error`. The single-result path changes from `payload.results.result` to `payload.results.results[0].result`; batch entries move from `payload.results[]` to `payload.results.results[]`. The outer `version` remains `"0.1"`, so it cannot distinguish the old and new shapes.

Empty `cymbal_changed` payloads now contain `results.results: []`, not `null`. Graph output can include `edges_truncated: true` and edges marked `indirect: true`. Changed output can include `conflicted_files`. Inspect these fields before treating the output as a complete impact report. See the [Cymbal v0.15.0 release notes](https://github.com/1broseidon/cymbal/releases/tag/v0.15.0).

### Review diffs by symbol

Use `cymbal_diff` for a focused diff on one symbol.

### Refresh the index only when needed

Use `cymbal_index` only when the index looks stale or the user asks to refresh it. Cymbal auto-indexes during normal navigation.

## Agent nudges

At session start, pi-cymbal runs:

```sh
cymbal hook remind --format=text --update=if-stale
```

Before eligible `bash`, `grep`, `find`, and `read` calls, it runs:

```sh
cymbal hook nudge --format=json
```

Nudges do not block. They are hidden from TUI output. Pi may show them as notifications. Duplicate nudges are suppressed per cwd for 60s. `Read` and `Glob` suppress per tool.

Glob nudges preserve the original pattern in `cymbal ls --names` suggestions. Explicit `find.path` roots other than `.` suppress the nudge. Brace patterns suggest the unfiltered inventory because Cymbal does not expand braces.

### Guidance configuration

Set guidance globally in `~/.pi/agent/extensions/pi-cymbal.json` or per project in `.pi/pi-cymbal.json`:

```json
{
  "systemPrompt": false,
  "nudges": false
}
```

Both options default to `true`. Project settings override global settings. pi-cymbal ignores project settings for untrusted projects and suppresses both features whenever no `cymbal_*` tools are active.

Change guidance for the current session with `/cymbal`:

```text
/cymbal
/cymbal off
/cymbal system-prompt on
/cymbal nudges off
```

Runtime changes last until the next session and do not modify either configuration file.

## Paths and Repos

pi-cymbal relies on Cymbal's repo and index auto-detection and never passes `--db`.

Inside a Git repository, Cymbal finds the repo index on its own. Outside Git, index the workspace root once with `cymbal_index` (`path` set to the root). Since Cymbal v0.19.0, queries from that root or any subdirectory use its index, including `cymbal_show` JSON batches run from inside the workspace. JS/TS `export ... from` re-exports also count as imports, so barrel files show up in `cymbal_importers`.

For non-Git directories you have not indexed, use Pi file tools such as `find`, `grep`, `ls`, and `read`.

## Output

Tools default to Cymbal's agent-native text output.

Pass `format: "json"` for JSON:

```text
Use cymbal_search with format json to find registerCymbalHooks.
```

Large outputs use bounded in-memory previews. Tool details include a session-managed temp-file path with the full output. Pi removes managed spill files on session shutdown. Cancellation terminates the Cymbal process tree before returning control.

### Structured output for scripts

Every tool declares an output schema, so codemode scripts get an object instead of text:

```ts
{ status, format, command, exitCode, truncated, text?, data?, fullOutputPath?, fullOutputPaths?, diagnostics?, suggestions?, error? }
```

With `format: "json"`, `data` holds the parsed Cymbal JSON. Otherwise `text` holds the agent-format output. Neither is cut to the model's output limit. `truncated` is `true` only when Cymbal's output exceeded the 1 MiB capture limit. `data` is then missing and `fullOutputPath` points to the complete output; batch calls (`cymbal_show` `targets`, `cymbal_outline` with several files) list one path per truncated target in `fullOutputPaths`.

Check `status` and `data` before reading results:

```js
const r = await tools.cymbal_affected_tests({ base: "main", format: "json" });
const tests = r.data?.results?.tests;
if (r.status !== "ok" || r.truncated || !tests) {
  return {
    runFullSuite: true,
    status: r.status,
    fullOutputPath: r.fullOutputPath,
  };
}
return tests.filter((t) => t.confidence === "high").map((t) => t.path);
```

## Development

```fish
npm install
npm run validate

# Require the real pinned CLI smoke locally when Cymbal v0.19.0 is installed
env REQUIRE_CYMBAL=1 CYMBAL_BIN=(command -v cymbal) \
  node --import tsx --test test/cli-smoke.test.mjs
```

Local Pi smoke:

```sh
pi --no-extensions -e . --no-session -p \
  "Use cymbal_structure to orient in this repo, then use cymbal_diff on registerCymbalHooks."
```

## Build

The published extension entry is a single bundled `dist/index.ts`, produced by `npm run build` (run automatically by `pretest` and `prepack`). Bundling `src/` into one file cuts Pi's startup module-load cost by ~75% versus loading the multi-file source graph.

The bundle is emitted as `.ts`, not `.js`, on purpose. Pi's loader runs extensions through jiti with `tryNative`: a `.js` entry loads natively and resolves `@earendil-works/*` from disk (a second framework copy, ~950ms), while a `.ts` entry keeps the jiti path that aliases the framework to Pi's already-loaded copies. Framework packages and `typebox` are kept external for the same reason. Do not switch the entry to `.js`.

## Publishing

1. Bump `package.json` version.
2. Create a GitHub release with a matching tag, such as `vX.Y.Z`.
3. GitHub Actions validates and publishes with npm provenance.

Use the manual `Publish to npm` workflow with `dry_run: true` to test packaging. Every live publish must run from the exact `v<package-version>` tag and fails closed if npm version availability cannot be verified.

## License

MIT
