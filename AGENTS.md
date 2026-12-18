# pi-cymbal Agent Guidance

Use Cymbal first for local code navigation when the extension tools are available.

| Need                                            | Tool                                     |
| ----------------------------------------------- | ---------------------------------------- |
| Repo overview                                   | `cymbal_map`                             |
| Indexed code-file inventory                     | `cymbal_map` with `names: true`          |
| Concise repo/module structure                   | `cymbal_structure`                       |
| Symbol or text search                           | `cymbal_search`                          |
| File structure                                  | `cymbal_outline`                         |
| Read symbol or range                            | `cymbal_show`                            |
| References                                      | `cymbal_refs`                            |
| Upstream impact                                 | `cymbal_impact`                          |
| Import relationships                            | `cymbal_importers`                       |
| Implementation relationships                    | `cymbal_impls`                           |
| Diff-scoped impact — what my change affects     | `cymbal_changed` only when available     |
| Tests to run first for a change                 | `cymbal_affected_tests`                  |
| Symbol-scoped diff review                       | `cymbal_diff`                            |
| Stale-index recovery or user-requested indexing | `cymbal_index` cautiously                |
| One-call symbol investigation                   | `cymbal_investigate` only when available |
| Downward execution trace                        | `cymbal_trace` only when available       |
| Focused context bundle                          | `cymbal_context` only when available     |

Guidelines:

- Use `cymbal_map` or `cymbal_structure` first when the relevant area is unknown.
- Use `cymbal_map` with `names: true` and optional `pattern`/`lang` for indexed code files. Do not combine names mode with `path`, `depth`, `stats`, or `repos`. Patterns support substrings and globs with `**`, not brace expansion.
- Use `cymbal_search` before broad local grep.
- Use `cymbal_outline` before reading whole files.
- Use `cymbal_show` for targeted reads by symbol or line range.
- Use `cymbal_refs`, `cymbal_impact`, `cymbal_importers`, or `cymbal_impls` before changing symbol relationships.
- Use `cymbal_diff` when reviewing changes to a specific local symbol.
- Use `cymbal_changed` to review what your current diff affects before refactors or PRs.
- Use `cymbal_affected_tests` to pick tests to run first after a change. It reads unstaged changes by default; after `git add`, pass `staged: true` or `base: "HEAD"`. It is advisory; on `status: "partial"` or `"unavailable"`, also run the full suite.
- Use `testPath` on `cymbal_impact`, `cymbal_changed`, or `cymbal_affected_tests` to add repo-specific test patterns. These affect classification and counts even without `noTests`; impact graphs with `noTests` retain production callers through indirect edges.
- With Cymbal v0.17.0 or later, iterate `cymbal_investigate` JSON at `results.results[]` for single and batch requests. Read each entry's `symbol` and `result` or `error`.
- Pass bare names to `cymbal_refs`, `cymbal_impact`, `cymbal_trace`, and `cymbal_impls` (`Run`, not `Worker.Run`); qualified names work only in `cymbal_show`.
- A zero count (`total_callers: 0`, `ref_count: 0`, `implementor_count: 0`) is a real answer. `status: "partial"` means some batch names were not found; read the `symbol not found` diagnostics.
- Check native JSON completeness fields such as `edges_truncated` and `conflicted_files`. Empty `cymbal_changed` JSON uses a nested `results: []`.
- Use `cymbal_context` for a focused symbol bundle when supported by the installed Cymbal version.
- Use `cymbal_index` only when a stale index is suspected or the user explicitly asks to refresh indexing; do not use it for routine navigation because Cymbal auto-indexes repositories.
- Outside Git, index the workspace root with `cymbal_index` once; queries from any subdirectory then use it.
- In codemode scripts, `cymbal_*` tools resolve to `{ status, text?, data?, ... }`; pass `format: "json"` to get parsed `data`.
- Use local `grep`, `find`, `ls`, and `read` when Cymbal is unavailable, the directory is not indexed, or the task needs exact filesystem globs, non-code files, or files excluded from the index.
- Never use GitHub search tools for local repository searches.
