// The net under every change of the plugin's reader: each recorded stream is read, line after line, by the plugin's own cliLine, and the whole
// ordered list of events (with the final state) is compared with the expectation stored beside the recording (tests/replay.mjs --write writes it).
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { RECORDINGS, expectedPath, loadEngine, replay } from "./replay.mjs";
import { textModeOnly } from "./rig.mjs";
import { playTextStream, recordedLines, recordedObjects, withLoop } from "./loopback.mjs";

const has = (whole, part) => String(whole).includes(part);
const withText = (options, body) => withLoop({ ...options, edit: textModeOnly }, body);


/** The recording is read by the plugin's reader line after line and gives exactly the events (and final state) stored beside it. A change of a
 *  reader that moves an event, drops one or adds one shows here, whatever the per-case tests pin. */
function replaysToItsStoredExpectation(file) {
  return async () => {
    const recording = RECORDINGS.find((one) => one.file === file);
    assert.ok(recording, `${file} is not in the list of recordings replayed`);
    const engine = await loadEngine();
    try {
      const now = await replay(engine, recording);
      assert.equal(now.failure, "", `the reader threw while replaying ${file}`);
      const stored = JSON.parse(readFileSync(expectedPath(file), "utf8"));
      assert.deepEqual(now, stored, `${file} no longer replays to its stored expectation`);
    } finally { engine.stop(); }
  };
}

test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_text_files_ndjson", replaysToItsStoredExpectation("text_files.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_text_ready_ndjson", replaysToItsStoredExpectation("text_ready.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_text_error_ndjson", replaysToItsStoredExpectation("text_error.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_text_turns_ndjson", replaysToItsStoredExpectation("text_turns.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_text_hooks_ndjson", replaysToItsStoredExpectation("text_hooks.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_process_c6a_second_request_waits_hooks_ndjson", replaysToItsStoredExpectation("process_c6a_second_request_waits_hooks.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_process_c6a_two_in_one_call_hooks_ndjson", replaysToItsStoredExpectation("process_c6a_two_in_one_call_hooks.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_process_c6b_rewrite_definition_tier_hooks_ndjson", replaysToItsStoredExpectation("process_c6b_rewrite_definition_tier_hooks.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_process_c6c_background_definition_hooks_ndjson", replaysToItsStoredExpectation("process_c6c_background_definition_hooks.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_process_c6d_definition_model_id_not_found_hooks_ndjson", replaysToItsStoredExpectation("process_c6d_definition_model_id_not_found_hooks.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_process_c6d_spawn_model_id_refused_hooks_ndjson", replaysToItsStoredExpectation("process_c6d_spawn_model_id_refused_hooks.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_process_c6d_spawn_tier_hooks_ndjson", replaysToItsStoredExpectation("process_c6d_spawn_tier_hooks.ndjson"));
test("Recordings/CliPluginReplay.ReplaysToItsStoredExpectation/antigravity_cli_process_c6e_continue_hooks_ndjson", replaysToItsStoredExpectation("process_c6e_continue_hooks.ndjson"));

// Every recording the suite has an expectation for is replayed above, and every expectation stored is one of them.
test("CliPluginReplayInventory.EveryRecordingHasAnExpectation", () => {
  for (const recording of RECORDINGS) assert.ok(readFileSync(expectedPath(recording.file), "utf8").length > 0, `${recording.file} has no stored expectation`);
  return Promise.resolve();
});

// Every fixture of the plugin is either replayed here or is a recording the plugin's own cases play through the rig: a recorded process run
// (process_*.ndjson), a loopback capture (loopback_*) or a text-mode stream the text cases read, or a one-line output (version, update).
test("CliPluginReplayInventory.EveryFixtureIsReplayedOrHasAReasonItIsNot", () => {
  const replayed = new Set(RECORDINGS.map((one) => one.file));
  const reasons = [/^process_.*\.ndjson$/, /^loopback_/, /^text(_mcp)?\.ndjson$/, /\.txt$/, /\.json$/];
  for (const file of readdirSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures"), { withFileTypes: true }).filter((one) => one.isFile()).map((one) => one.name)) {
    assert.ok(replayed.has(file) || reasons.some((reason) => reason.test(file)), `${file} is neither replayed nor given a reason it is not`);
  }
  for (const recording of RECORDINGS) assert.ok(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", recording.file), "utf8").length > 0, recording.file);
  return Promise.resolve();
});

// ---- the recordings ----------------------------------------------------------------------------------------------------------------------

// Each recorded run of the text mode is played to the process of a call and gives the call's end as the recording shows it: the reply of the one-word
// run, the error naming what failed, a run that called an MCP tool of another server and ended in the tool's failure rather than the run's, the calls
// of every form decided by their hooks, and the conversation of two turns. A tool the stream shows with no hook that decided it would fail the call, so
// a call that ends well was paired. One case per recording, each with its own rig.
const recordings = [
  ["text_ready.ndjson", "Recordings/AgyTextRecording.TextModeRecordingsReplay/Ready", true, "ready"],
  ["text.ndjson", "Recordings/AgyTextRecording.TextModeRecordingsReplay/InstructionFiles", true, "Instruction files, rules, AGENTS.md, or GEMINI.md text in context"],
  ["text_files.ndjson", "Recordings/AgyTextRecording.TextModeRecordingsReplay/Files", true, ""],
  ["text_error.ndjson", "Recordings/AgyTextRecording.TextModeRecordingsReplay/Error", false, "command_status"],
  ["text_mcp.ndjson", "Recordings/AgyTextRecording.TextModeRecordingsReplay/Mcp", true, "list_projects"],
  ["text_turns.ndjson", "Recordings/AgyTextRecording.TextModeRecordingsReplay/Turns", true, "SERVED-RUN"],
];
for (const [file, name, success, inReplyOrError] of recordings) {
  test(name, () =>
    withText({}, async (rig) => {
      const call = rig.send({ agent: "text-agent" });
      const child = await rig.child(0);
      await playTextStream(rig, child, recordedLines(file), recordedObjects("text_hooks.ndjson"));
      child.exit(0);
      await call.awaitDone();
      assert.equal(call.error() === "", success, call.error());
      assert.ok(has(success ? call.content() : call.error(), inReplyOrError), success ? call.content() : call.error());
    }));
}

