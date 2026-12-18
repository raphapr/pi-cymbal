import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { CymbalResultStatus, OutputFormat, RunCymbalResult } from "../cymbal.js";
import { AffectedTestsParams, buildAffectedTestsArgs, type AffectedTestsArgs } from "../params.js";
import { registerCymbalTool } from "./common.js";

const SELECTION_STATUS = new Map<string, CymbalResultStatus>([
  ["complete", "ok"],
  ["partial", "partial"],
  ["unavailable", "unavailable"],
]);

export function affectedTestsSelectionStatus(stdout: string, format: OutputFormat): string | undefined {
  if (format === "json") {
    try {
      const status = JSON.parse(stdout)?.results?.status;
      return typeof status === "string" ? status : undefined;
    } catch {
      return undefined;
    }
  }
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(stdout);
  return header ? /^status:\s*(\S+)\s*$/m.exec(header[1])?.[1] : undefined;
}

// affected-tests exits 0 for every selection; unknown statuses fail closed as partial because ok means complete.
export function normalizeAffectedTestsResult(result: RunCymbalResult, format: OutputFormat): RunCymbalResult {
  if (result.status || result.code !== 0 || !result.stdout.trim()) return result;
  const selection = affectedTestsSelectionStatus(result.stdout, format);
  const status = SELECTION_STATUS.get(selection ?? "");
  if (status) return { ...result, status };
  const diagnostic = selection === undefined ? "Cymbal reported no selection status." : `Unrecognized Cymbal selection status: ${selection}`;
  return { ...result, status: "partial", diagnostics: [...(result.diagnostics ?? []), diagnostic] };
}

export function registerAffectedTestsTool(pi: ExtensionAPI): void {
  registerCymbalTool<AffectedTestsArgs>(pi, {
    name: "cymbal_affected_tests",
    label: "Cymbal Affected Tests",
    description:
      "Select ranked test files affected by a change with `cymbal affected-tests`. Analyzes unstaged changes by default, or staged changes, a base ref, or whole files. Each test has dependency evidence and a high, medium, or low confidence. Selection is advisory: status partial or unavailable means run the full suite.",
    parameters: AffectedTestsParams,
    buildArgs: buildAffectedTestsArgs,
    normalizeResult: normalizeAffectedTestsResult,
    availabilityCommand: "affected-tests",
    promptSnippet: "cymbal_affected_tests: Pick ranked, explained test files for unstaged changes, staged changes, a base ref, or files.",
    promptGuidelines: [
      "Use cymbal_affected_tests to choose which tests to run first after a change; it does not prove other tests are safe to skip.",
      "cymbal_affected_tests reads only unstaged changes by default; after git add, pass staged: true or base: \"HEAD\".",
      "If cymbal_affected_tests reports status partial or unavailable, run the full test suite as well.",
    ],
  });
}
