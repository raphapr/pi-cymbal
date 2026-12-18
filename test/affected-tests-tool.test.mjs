import assert from "node:assert/strict";
import test from "node:test";
import { ProcessError } from "../src/cymbal.ts";
import { buildAffectedTestsArgs } from "../src/params.ts";
import { affectedTestsSelectionStatus, registerAffectedTestsTool } from "../src/tools/affected-tests.ts";
import { clearAvailabilityCache } from "../src/tools/optional.ts";

function registerTool() {
  const pi = {
    registerTool(tool) {
      this.tool = tool;
    },
  };
  registerAffectedTestsTool(pi);
  return pi.tool;
}

function runnerFor(stdout, calls = []) {
  return async (options) => {
    calls.push(options.args);
    const output = options.args.includes("--help") ? "usage" : stdout;
    return { command: `cymbal ${options.args.join(" ")}`, args: options.args, cwd: options.cwd, stdout: output, stderr: "", code: 0 };
  };
}

const agentOutput = (status) => `---\nstatus: ${status}\nselected_tests: 1\ninput_precision: hunk\n---\n1. test/a.test.ts [high]\n`;

test("buildAffectedTestsArgs maps every flag and separates file operands", () => {
  assert.deepEqual(
    buildAffectedTestsArgs({
      depth: 3,
      limit: 10,
      maxEvidence: 0,
      maxSymbols: 5,
      testPath: ["qa/", "**/*_it.go"],
      resolveScope: "same",
      format: "json",
      files: ["src/a.ts", "-weird.ts"],
    }),
    [
      "affected-tests", "--depth", "3", "--limit", "10", "--max-evidence", "0", "--max-symbols", "5",
      "--test-path", "qa/", "--test-path", "**/*_it.go", "--resolve-scope", "same", "--json", "--", "src/a.ts", "-weird.ts",
    ],
  );
  assert.deepEqual(buildAffectedTestsArgs({}), ["affected-tests"]);
  assert.deepEqual(buildAffectedTestsArgs({ staged: true }), ["affected-tests", "--staged"]);
  assert.deepEqual(buildAffectedTestsArgs({ base: "-main" }), ["affected-tests", "--base=-main"]);
});

test("buildAffectedTestsArgs rejects conflicting inputs and out-of-range bounds", () => {
  assert.throws(() => buildAffectedTestsArgs({ staged: true, base: "main" }), /staged cannot be combined with base/);
  assert.throws(() => buildAffectedTestsArgs({ files: ["a.ts"], base: "main" }), /files cannot be combined/);
  assert.throws(() => buildAffectedTestsArgs({ files: ["a.ts"], staged: true }), /files cannot be combined/);
  assert.throws(() => buildAffectedTestsArgs({ files: [""] }), /empty paths/);
  assert.throws(() => buildAffectedTestsArgs({ files: ["a.ts", "  "] }), /empty paths/);
  assert.throws(() => buildAffectedTestsArgs({ depth: 6 }), RangeError);
  assert.throws(() => buildAffectedTestsArgs({ files: Array.from({ length: 33 }, (_, i) => `f${i}.ts`) }), RangeError);
});

test("affectedTestsSelectionStatus reads agent front matter and JSON results", () => {
  assert.equal(affectedTestsSelectionStatus(agentOutput("partial"), "agent"), "partial");
  assert.equal(affectedTestsSelectionStatus(JSON.stringify({ results: { status: "complete" } }), "json"), "complete");
  assert.equal(affectedTestsSelectionStatus("1. test/a.test.ts\nstatus: partial\n", "agent"), undefined);
  assert.equal(affectedTestsSelectionStatus("not json", "json"), undefined);
});

test("cymbal_affected_tests maps Cymbal selection status onto the tool status", async () => {
  for (const [selection, expected] of [["complete", "ok"], ["partial", "partial"], ["unavailable", "unavailable"]]) {
    for (const format of ["agent", "json"]) {
      clearAvailabilityCache();
      const calls = [];
      const stdout = format === "json" ? JSON.stringify({ results: { schema_version: 1, status: selection, tests: [] } }) : agentOutput(selection);
      const result = await registerTool().execute("call-1", { base: "main", format }, undefined, undefined, { cwd: process.cwd(), runCymbal: runnerFor(stdout, calls) });
      assert.deepEqual(calls, [["affected-tests", "--help"], ["affected-tests", "--base", "main", ...(format === "json" ? ["--json"] : [])]]);
      assert.equal(result.details.status, expected, `${selection} ${format}`);
      assert.equal(result.structuredContent.status, expected, `${selection} ${format}`);
    }
  }
});

test("cymbal_affected_tests fails closed on a missing or unknown selection status", async () => {
  for (const [stdout, format, diagnostic] of [
    [agentOutput("constructor"), "agent", /Unrecognized Cymbal selection status: constructor/],
    [JSON.stringify({ results: { status: "surprise", tests: [] } }), "json", /Unrecognized Cymbal selection status: surprise/],
    ["1. test/a.test.ts [high]\n", "agent", /no selection status/],
    [JSON.stringify({ results: { tests: [] } }), "json", /no selection status/],
  ]) {
    clearAvailabilityCache();
    const result = await registerTool().execute("call-1", { format }, undefined, undefined, { cwd: process.cwd(), runCymbal: runnerFor(stdout) });
    assert.equal(result.details.status, "partial", stdout);
    assert.match(result.details.diagnostics.join("\n"), diagnostic);
  }
});

test("cymbal_affected_tests keeps selections whose paths look like not-found diagnostics", async () => {
  const tests = [{ path: "tests/file not found.test.ts", rank: 1, confidence: "high" }];
  for (const format of ["agent", "json"]) {
    clearAvailabilityCache();
    const stdout = format === "json"
      ? JSON.stringify({ results: { schema_version: 1, status: "complete", tests } })
      : `${agentOutput("complete")}  direct_reference: src/a.ts:1 a -> tests/file not found.test.ts:2 symbol not found [call]\n`;
    const result = await registerTool().execute("call-1", { format }, undefined, undefined, { cwd: process.cwd(), runCymbal: runnerFor(stdout) });
    assert.equal(result.details.status, "ok", format);
    if (format === "json") assert.deepEqual(result.structuredContent.data.results.tests, tests);
    else assert.match(result.structuredContent.text, /file not found\.test\.ts/);
  }
});

test("cymbal_affected_tests returns data to scripts in JSON mode", async () => {
  clearAvailabilityCache();
  const payload = { results: { schema_version: 1, status: "complete", tests: [{ path: "test/a.test.ts", rank: 1, confidence: "high" }] } };
  const result = await registerTool().execute("call-1", { format: "json" }, undefined, undefined, { cwd: process.cwd(), runCymbal: runnerFor(JSON.stringify(payload)) });
  assert.deepEqual(result.structuredContent.data, payload);
  assert.equal(result.structuredContent.text, undefined);
});

test("cymbal_affected_tests reports unsupported on older Cymbal", async () => {
  clearAvailabilityCache();
  const result = await registerTool().execute("call-1", {}, undefined, undefined, {
    cwd: process.cwd(),
    runCymbal: async (options) => {
      throw new ProcessError("failed", { command: "cymbal affected-tests --help", args: options.args, cwd: options.cwd, stdout: "", stderr: "Error: unknown command \"affected-tests\" for \"cymbal\"", code: 1 });
    },
  });
  assert.equal(result.details.status, "unsupported");
  assert.equal(result.structuredContent.status, "unsupported");
  assert.match(result.content[0].text, /does not support `cymbal affected-tests`/);
});
