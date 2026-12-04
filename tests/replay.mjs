// The one replay core of this plugin's recordings: each listed stream is read, line after line, by the plugin's own cliLine in the plugin's module
// world, and the events, the final state and any failure come back as one JSON object. The test (replay.test.mjs) reads the stored expectation
// beside the recording and compares; run `node tests/replay.mjs --write` (with BVN_BEETHOVEN set) to write the expectations from today's reader.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { beethoven, caseEngine } from "./beethoven.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const pluginDir = (process.env.BVN_PLUGIN_CHECKOUTS ? join(process.env.BVN_PLUGIN_CHECKOUTS, "antigravity_cli") : join(here, "..")).replaceAll("\\", "/");

const TEXT_SETUP = 'state = v.cliStart({ mode: "text", request: { dir: "/replay", transcript: "go", relay: {} } }).state;\n';
const SERVER_SETUP = 'state = v.cliStart({ mode: "server", request: { dir: "/replay", relay: {} } }).state;\n';
/** The input of a hook in a capture of a whole process run (`{t, t_answer, input, moment, answer}`): the input with the word of its moment. */
const CAPTURE_INPUT = "Object.assign({}, line.input, { hook_moment: line.moment })";
/** Hook inputs recorded bare, with no word kept: the word is read off the input's members, as the vendor's own cases read it. */
const BARE_INPUT = 'Object.assign({}, line, { hook_moment: line.invocationNum !== undefined ? "pre_model" : line.error !== undefined ? "post_tool" : "pre_tool" })';

const stream = (file) => ({ file, seed: {}, setup: "", feed: "line" });
const hooks = (file, setup, input) => ({ file, seed: {}, setup, feed: "hook", companion: "", after: 0, input });
export const RECORDINGS = [
  stream("text_files.ndjson"), stream("text_ready.ndjson"), stream("text_error.ndjson"), stream("text_turns.ndjson"),
  hooks("text_hooks.ndjson", TEXT_SETUP, BARE_INPUT),
  ...["process_c6a_second_request_waits", "process_c6a_two_in_one_call", "process_c6b_rewrite_definition_tier", "process_c6c_background_definition",
    "process_c6d_definition_model_id_not_found", "process_c6d_spawn_model_id_refused", "process_c6d_spawn_tier", "process_c6e_continue"]
    .map((name) => hooks(`${name}_hooks.ndjson`, SERVER_SETUP, CAPTURE_INPUT)),
];

const linesOf = (text) => text.split(/\r?\n/).filter((line) => line !== "");
const fixture = (file) => readFileSync(join(here, "fixtures", file), "utf8");
export const expectedPath = (file) => join(here, "fixtures", "expected", `${file}.events.json`);

/** The messages of a recording, each parsed; a line that is no JSON is left out. */
function messagesOf(file) {
  const out = [];
  for (const line of linesOf(fixture(file))) {
    try { out.push(JSON.parse(line)); } catch (failure) { console.error(`${file}: a line is no JSON (${failure.message}); the message feed skips it`); }
  }
  return out;
}

/** The module that replays @p recording, as source for the plugin's module world. */
function sourceOf(recording) {
  const lines = linesOf(fixture(recording.file));
  if (recording.feed === "hook") {
    const inputs = lines.map((line) => { try { return JSON.parse(line); } catch (failure) { console.error(`${recording.file}: ${failure.message}`); return null; } });
    const facts = JSON.parse(readFileSync(join(pluginDir, "cli.json"), "utf8"));
    const companion = recording.companion ? messagesOf(recording.companion) : [];
    return `import * as hostFacts from "plugin:cli_host/lib/facts.js";
hostFacts.bindVendor(v);
const recorded = ${JSON.stringify(inputs)};
let inputs = [];
const messages = ${JSON.stringify(companion)};
const after = ${recording.after ?? 0};
const facts = ${JSON.stringify(facts)};
let state = ${JSON.stringify(recording.seed)};
let learned = {};
const events = [];
let then = null;
let failure = "";
try {
  inputs = recorded.map((line) => (${recording.input ?? "line"}));
${recording.setup}  for (const message of messages.slice(0, after)) state = v.cliLine({ message, state, learned }).state;
  for (const input of inputs) {
    const known = Object.assign({}, state, learned);
    const read = v.cliHook({ input, state: known, facts, shell: "" });
    const { state: kept, ...shown } = read;
    events.push(shown);
    for (const name of Object.keys(kept || {})) {
      if (JSON.stringify(kept[name]) !== JSON.stringify(known[name])) learned[name] = kept[name];
    }
  }
} catch (thrown) { failure = String(thrown); }
globalThis.bvnCase = JSON.stringify({ events, learned, then, state, failure });
`;
  }
  const messages = recording.feed === "message";
  const reading = messages
    ? `    let message;
    try { message = JSON.parse(line); } catch (unread) { continue; }
    const read = v.cliLine({ message, state });
    for (const request of read.rpc || []) rpc.push(request);
`
    : "    const read = v.cliLine({ line, state });\n";
  return `const lines = ${JSON.stringify(lines)};
let state = ${JSON.stringify(recording.seed)};
const events = [];
const rpc = [];
let failure = "";
try {
${recording.setup}  for (const line of lines) {
${reading}    state = read.state;
    for (const event of read.events) events.push(event);
  }
} catch (thrown) { failure = String(thrown); }
globalThis.bvnCase = JSON.stringify(${messages ? "{ events, rpc, state, failure }" : "{ events, state, failure }"});
`;
}

/** What the plugin's reader gives for @p recording on @p engine: {events, state, failure, logged ...}. */
export async function replay(engine, recording) {
  const text = readFileSync(join(pluginDir, "cli.json"), "utf8");
  const logged = [];
  engine.onExit("module_op", (frame) => {
    if (frame.op === "log.write") { logged.push(frame.args ?? {}); return { ok: true, result: {}, error_token: "" }; }
    if (recording.reads_facts && frame.op === "asset.read") return { ok: true, result: { text }, error_token: "" };
    return { ok: false, result: null, error_token: "unavailable" };
  });
  const answer = await engine.script(`import * as v from "./lib/vendor.js";\n${sourceOf(recording)}`);
  if (answer.error !== undefined) return { events: [], state: null, failure: `the module failed: ${answer.error}`, logged };
  return { ...answer.value, logged };
}

/** Loads the plugin on the library in a fresh engine and answers it: a case takes its engine from caseEngine(); the --write script, which owns its process, passes beethoven. */
export async function loadEngine(make = caseEngine) {
  const engine = await make();
  engine.onExit("serve", (frame) => (frame.op === "open_key" ? { ok: true, stage_root: "/ram/served/k/project", working_dir: "", server_name: "bvn", served: [] } : {}));
  await engine.load({ folder: pluginDir, libraries: { cli_host: engine.library("cli_host") }, files: {}, programs: { agy: "/ram/bin/agy" } });
  return engine;
}

if (process.argv.includes("--write")) {
  for (const recording of RECORDINGS) {
    const engine = await loadEngine(beethoven);
    try {
      mkdirSync(dirname(expectedPath(recording.file)), { recursive: true });
      writeFileSync(expectedPath(recording.file), `${JSON.stringify(await replay(engine, recording), null, 2)}\n`);
      console.log(`wrote ${expectedPath(recording.file)}`);
    } finally { engine.stop(); }
  }
}
