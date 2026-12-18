import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  formatSize,
  truncateHead,
  type TruncationResult,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { CymbalResultStatus, OutputFormat, RunCymbalResult } from "./cymbal.js";
import { writeManagedSpill } from "./spill.js";

type JsonValue = null | boolean | number | string | readonly JsonValue[] | { [key: string]: JsonValue };
type OutputError = { code: string; message: string };

const STATUSES = ["ok", "partial", "not_found", "empty", "unsupported", "no_repo", "unavailable", "error"] as const;

// One schema for every tool: codemode scripts receive this instead of the model-facing text.
export const CymbalOutputSchema = Type.Object({
  status: Type.Union(STATUSES.map((status) => Type.Literal(status)), { description: "Result status. partial means incomplete or advisory output." }),
  format: Type.Union([Type.Literal("agent"), Type.Literal("json")], { description: "Requested output format." }),
  command: Type.String({ description: "Cymbal command that ran." }),
  exitCode: Type.Integer({ description: "Cymbal exit code." }),
  truncated: Type.Boolean({ description: "True when Cymbal output exceeded the capture limit, so text or data is incomplete." }),
  text: Type.Optional(Type.String({ description: "Agent-format output, or raw output when JSON could not be parsed. Not cut to the model's output limit." })),
  data: Type.Optional(Type.Unknown({ description: "Parsed Cymbal JSON for format json. Not cut to the model's output limit." })),
  fullOutputPath: Type.Optional(Type.String({ description: "File holding the complete output when a single-target call is truncated." })),
  fullOutputPaths: Type.Optional(Type.Array(Type.String(), { description: "Batch calls: files holding the complete output of each truncated target." })),
  diagnostics: Type.Optional(Type.Array(Type.String())),
  suggestions: Type.Optional(Type.Array(Type.String())),
  error: Type.Optional(Type.Object({ code: Type.String(), message: Type.String() })),
});

export type CymbalStructuredOutput = {
  status: CymbalResultStatus;
  format: OutputFormat;
  command: string;
  exitCode: number;
  truncated: boolean;
  text?: string;
  data?: JsonValue;
  fullOutputPath?: string;
  fullOutputPaths?: string[];
  diagnostics?: string[];
  suggestions?: string[];
  error?: OutputError;
};

interface FormattedJson {
  text: string;
  parsed: boolean;
  data?: JsonValue;
  error?: OutputError;
}

export interface FormatCymbalOutputOptions {
  result: RunCymbalResult;
  format: OutputFormat;
  maxBytes?: number;
  maxLines?: number;
}

export interface CymbalOutputDetails {
  command: string;
  args: string[];
  cwd: string;
  exitCode: number;
  outputFormat: OutputFormat;
  status: CymbalResultStatus;
  parsedJson?: boolean;
  truncated: boolean;
  truncation?: TruncationResult;
  fullOutputPath?: string;
  sourceOutputPath?: string;
  stderrSpillPath?: string;
  diagnostics?: string[];
  suggestions?: string[];
  requestedTarget?: string;
  resolvedCwd?: string;
  resolvedTarget?: string;
  error?: { code: string; message: string };
  results?: CymbalOutputDetails[];
  commands?: BatchCommand[];
}

export interface CymbalToolResult {
  content: Array<{ type: "text"; text: string }>;
  details: CymbalOutputDetails;
  structuredContent: CymbalStructuredOutput;
}

export interface CymbalBatchItem {
  target: string;
  result: RunCymbalResult;
}

export interface BatchCommand {
  index: number;
  target: string;
  command: string;
  args: string[];
  cwd: string;
  exitCode: number;
}

export interface FormatCymbalBatchOptions {
  items: CymbalBatchItem[];
  format: OutputFormat;
  maxBytes?: number;
  maxLines?: number;
}

const MINIMUM_JSON_ENVELOPE = '{"status":"error"}';
const MINIMUM_JSON_BYTES = Buffer.byteLength(MINIMUM_JSON_ENVELOPE);

function lineCount(value: string): number {
  return value === "" ? 0 : value.split("\n").length;
}

function fits(value: string, maxBytes: number, maxLines: number): boolean {
  return Buffer.byteLength(value) <= maxBytes && lineCount(value) <= maxLines;
}

function validateBudget(maxBytes: number, maxLines: number): void {
  const validBytes = Number.isInteger(maxBytes) && maxBytes >= MINIMUM_JSON_BYTES;
  const validLines = Number.isInteger(maxLines) && maxLines >= 1;
  if (validBytes && validLines) return;
  throw new RangeError(`JSON output requires maxLines >= 1 and maxBytes >= ${MINIMUM_JSON_BYTES}`);
}

function baseDetails(result: RunCymbalResult, format: OutputFormat): CymbalOutputDetails {
  const details: CymbalOutputDetails = {
    command: result.command,
    args: [...result.args],
    cwd: result.cwd,
    exitCode: result.code,
    outputFormat: format,
    status: result.status ?? (result.code === 0 ? "ok" : "error"),
    truncated: false,
  };
  if (result.stdoutPath) details.fullOutputPath = result.stdoutPath;
  if (result.stderrPath) details.stderrSpillPath = result.stderrPath;
  if (result.diagnostics?.length) details.diagnostics = [...result.diagnostics];
  if (result.suggestions?.length) details.suggestions = [...result.suggestions];
  if (result.requestedTarget) details.requestedTarget = result.requestedTarget;
  if (result.resolvedCwd) details.resolvedCwd = result.resolvedCwd;
  if (result.resolvedTarget) details.resolvedTarget = result.resolvedTarget;
  return details;
}

function truncatePreview(envelope: Record<string, unknown>, maxBytes: number, maxLines: number): string | undefined {
  if (typeof envelope.preview !== "string") return undefined;
  const points = Array.from(envelope.preview);
  let low = 0;
  let high = points.length;
  let best: string | undefined;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const serialized = JSON.stringify({ ...envelope, preview: points.slice(0, middle).join("") });
    if (fits(serialized, maxBytes, maxLines)) {
      best = serialized;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return best;
}

async function serializeEnvelope(
  envelope: Record<string, unknown>,
  details: CymbalOutputDetails,
  maxBytes: number,
  maxLines: number,
  completeContent?: string,
): Promise<string> {
  validateBudget(maxBytes, maxLines);
  let serialized = JSON.stringify(envelope);
  if (fits(serialized, maxBytes, maxLines)) return serialized;

  if (!details.fullOutputPath && completeContent !== undefined) {
    details.fullOutputPath = await writeManagedSpill(completeContent, "output.json");
  }
  if (details.fullOutputPath) envelope = { ...envelope, fullOutputPath: details.fullOutputPath };
  serialized = JSON.stringify(envelope);
  if (fits(serialized, maxBytes, maxLines)) return serialized;

  const previewLimited = truncatePreview(envelope, maxBytes, maxLines);
  if (previewLimited !== undefined) {
    details.truncated = true;
    return previewLimited;
  }

  const sourceOutputPath = details.fullOutputPath;
  details.fullOutputPath = await writeManagedSpill(serialized, "envelope.json");
  if (sourceOutputPath) details.sourceOutputPath = sourceOutputPath;
  details.status = "error";
  details.parsedJson = false;
  details.truncated = true;
  details.error = {
    code: "cymbal_json_envelope_limited",
    message: "Cymbal JSON metadata exceeded the output budget.",
  };
  details.diagnostics = [...(details.diagnostics ?? []), "Complete JSON envelope saved to the managed spill path."];
  return MINIMUM_JSON_ENVELOPE;
}

async function formatJson(options: FormatCymbalOutputOptions, details: CymbalOutputDetails, maxBytes: number, maxLines: number): Promise<FormattedJson> {
  validateBudget(maxBytes, maxLines);

  if (options.result.stdoutTruncated) {
    const error = {
      code: "cymbal_json_truncated",
      message: "Cymbal JSON exceeded the process capture limit.",
    };
    details.status = "partial";
    details.parsedJson = false;
    details.truncated = true;
    details.error = error;
    const envelope: Record<string, unknown> = {
      results: {},
      status: "partial",
      error,
      preview: options.result.stdout,
    };
    if (details.fullOutputPath) envelope.fullOutputPath = details.fullOutputPath;
    return { text: await serializeEnvelope(envelope, details, maxBytes, maxLines, options.result.stdout), parsed: false, error };
  }

  let parsed: JsonValue;
  try {
    parsed = JSON.parse(options.result.stdout);
  } catch {
    const error = {
      code: "malformed_cymbal_json",
      message: "Cymbal returned malformed JSON.",
    };
    details.status = "error";
    details.parsedJson = false;
    details.error = error;
    const text = await serializeEnvelope(
      { results: {}, status: "error", error, preview: options.result.stdout },
      details,
      maxBytes,
      maxLines,
      options.result.stdout,
    );
    return { text, parsed: false, error };
  }

  details.parsedJson = true;
  const pretty = JSON.stringify(parsed, null, 2);
  if (fits(pretty, maxBytes, maxLines)) return { text: pretty, parsed: true, data: parsed };

  // Only the model's view is cut: keep Cymbal's status, as agent format does; scripts still get the full data.
  details.fullOutputPath = await writeManagedSpill(pretty, "output.json");
  details.truncated = true;
  const error = {
    code: "cymbal_json_output_limited",
    message: "Cymbal JSON exceeded the final output limit. The preview is cut; fullOutputPath holds the complete JSON.",
  };
  details.error = error;
  const text = await serializeEnvelope(
    { results: {}, status: details.status, error, preview: truncateHead(pretty, { maxBytes, maxLines }).content, fullOutputPath: details.fullOutputPath },
    details,
    maxBytes,
    maxLines,
    pretty,
  );
  return { text, parsed: true, data: parsed };
}

async function formatAgent(options: FormatCymbalOutputOptions, details: CymbalOutputDetails, maxBytes: number, maxLines: number): Promise<string> {
  const visible = options.result.stdout;
  const truncation = truncateHead(visible, { maxBytes, maxLines });
  if (!truncation.truncated && !options.result.stdoutTruncated) return visible;

  details.fullOutputPath ??= await writeManagedSpill(visible, "output.txt");
  details.truncated = true;
  details.truncation = truncation;
  if (options.result.stdoutTruncated && details.status === "ok") details.status = "partial";

  const truncatedLines = Math.max(0, truncation.totalLines - truncation.outputLines);
  const truncatedBytes = Math.max(0, truncation.totalBytes - truncation.outputBytes);
  const marker = `[Output truncated: showing ${truncation.outputLines} of ${truncation.totalLines} lines (${formatSize(truncation.outputBytes)} of ${formatSize(truncation.totalBytes)}). ${truncatedLines} lines (${formatSize(truncatedBytes)}) omitted. Full output saved to: ${details.fullOutputPath}]`;
  const headBudget = Math.max(0, maxBytes - Buffer.byteLength(marker) - 2);
  const headLines = Math.max(1, maxLines - 2);
  const head = truncateHead(visible, { maxBytes: headBudget, maxLines: headLines }).content;
  const combined = head ? `${head}\n\n${marker}` : marker;
  return fits(combined, maxBytes, maxLines) ? combined : truncateHead(marker, { maxBytes, maxLines }).content;
}

function structuredOutput(result: RunCymbalResult, format: OutputFormat, baseStatus: CymbalResultStatus, json?: FormattedJson): CymbalStructuredOutput {
  const truncated = result.stdoutTruncated === true;
  let status = baseStatus;
  if (json?.error) status = truncated ? "partial" : "error";
  else if (truncated && status === "ok") status = "partial";

  const output: CymbalStructuredOutput = { status, format, command: result.command, exitCode: result.code, truncated };
  if (json?.parsed) output.data = json.data;
  else output.text = result.stdout;
  if (truncated && result.stdoutPath) output.fullOutputPath = result.stdoutPath;
  if (result.diagnostics?.length) output.diagnostics = [...result.diagnostics];
  if (result.suggestions?.length) output.suggestions = [...result.suggestions];
  if (json?.error) output.error = json.error;
  return output;
}

export async function formatCymbalOutput(options: FormatCymbalOutputOptions): Promise<CymbalToolResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;
  const details = baseDetails(options.result, options.format);
  const baseStatus = details.status;
  if (options.format === "json") {
    const json = await formatJson(options, details, maxBytes, maxLines);
    return { content: [{ type: "text", text: json.text }], details, structuredContent: structuredOutput(options.result, "json", baseStatus, json) };
  }
  const visible = await formatAgent(options, details, maxBytes, maxLines);
  return { content: [{ type: "text", text: visible }], details, structuredContent: structuredOutput(options.result, "agent", baseStatus) };
}

function aggregateStatus(statuses: CymbalResultStatus[]): CymbalResultStatus {
  if (!statuses.length) return "error";
  for (const status of ["ok", "not_found", "empty", "unsupported", "error"] as const) {
    if (statuses.every((candidate) => candidate === status)) return status;
  }
  return "partial";
}

// The combined batch result has no capture of its own, so point scripts at each truncated target's spill file.
function setBatchTruncation(output: CymbalStructuredOutput, items: CymbalOutputDetails[]): void {
  const truncated = items.filter((details) => details.truncated);
  output.truncated = truncated.length > 0;
  const paths = truncated.map((details) => details.fullOutputPath).filter((path): path is string => Boolean(path));
  if (paths.length) output.fullOutputPaths = paths;
}

function batchCommand(item: CymbalBatchItem, index: number): BatchCommand {
  return {
    index,
    target: item.target,
    command: item.result.command,
    args: [...item.result.args],
    cwd: item.result.cwd,
    exitCode: item.result.code,
  };
}

function batchCommandText(commands: BatchCommand[]): string {
  return commands.map((command) => command.command).join("; ");
}

export async function formatCymbalBatch(options: FormatCymbalBatchOptions): Promise<CymbalToolResult> {
  if (options.items.length < 1 || options.items.length > 32) throw new RangeError("batch must contain between 1 and 32 targets");
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;

  if (options.format === "agent") {
    const itemDetails = options.items.map(({ result }) => {
      const details = baseDetails(result, "agent");
      if (result.stdoutTruncated) {
        details.truncated = true;
        if (details.status === "ok") details.status = "partial";
      }
      return details;
    });
    const stdout = options.items
      .map(({ target, result }) => {
        const captureNotice = result.stdoutTruncated && result.stdoutPath
          ? `\n\n[Process output truncated. Full output saved to: ${result.stdoutPath}]`
          : "";
        return `## ${target}\n\n${result.stdout}${captureNotice}`;
      })
      .join("\n\n---\n\n");
    const commands = options.items.map(batchCommand);
    const synthetic: RunCymbalResult = {
      command: batchCommandText(commands),
      args: [],
      cwd: options.items[0].result.cwd,
      stdout,
      stderr: "",
      code: itemDetails.some((details) => details.exitCode !== 0) ? 1 : 0,
      status: aggregateStatus(itemDetails.map((details) => details.status)),
    };
    const aggregate = await formatCymbalOutput({ result: synthetic, format: "agent", maxBytes, maxLines });
    aggregate.details.results = itemDetails;
    aggregate.details.commands = commands;
    setBatchTruncation(aggregate.structuredContent, itemDetails);
    return aggregate;
  }

  const commands: BatchCommand[] = [];
  const entries = [];
  const statuses: CymbalResultStatus[] = [];
  for (const [index, item] of options.items.entries()) {
    const { target, result } = item;
    const details = baseDetails(result, "json");
    let status = details.status;
    let payload: unknown;
    let error: { code: string; message: string } | undefined;
    if (result.stdoutTruncated) {
      status = "partial";
      error = { code: "cymbal_json_truncated", message: "Cymbal JSON exceeded the process capture limit." };
      details.parsedJson = false;
      details.truncated = true;
      details.error = error;
    } else {
      try {
        payload = JSON.parse(result.stdout);
        details.parsedJson = true;
      } catch {
        status = "error";
        error = { code: "malformed_cymbal_json", message: "Cymbal returned malformed JSON." };
        details.parsedJson = false;
        details.error = error;
      }
    }
    details.status = status;
    statuses.push(status);
    commands.push(batchCommand(item, index));
    entries.push({
      index,
      target,
      status,
      ...(payload !== undefined ? { payload } : {}),
      ...(error ? { error, preview: result.stdout } : {}),
      details,
    });
  }

  const status = aggregateStatus(statuses);
  const payload = { status, results: entries, commands };
  const synthetic: RunCymbalResult = {
    command: batchCommandText(commands),
    args: [],
    cwd: options.items[0].result.cwd,
    stdout: JSON.stringify(payload),
    stderr: "",
    code: status === "error" ? 1 : 0,
    status,
  };
  const formatted = await formatCymbalOutput({ result: synthetic, format: "json", maxBytes, maxLines });
  formatted.details.results = entries.map((entry) => entry.details);
  formatted.details.commands = commands;
  setBatchTruncation(formatted.structuredContent, entries.map((entry) => entry.details));
  return formatted;
}
