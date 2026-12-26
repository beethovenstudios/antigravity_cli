// The Antigravity plugin as it comes with Beethoven in files/plugins/antigravity_cli, run on the cli_host library: the loopback to its language
// server, the starts of its modes, the reader and the tool table. The manifest, table and account are in plugin_library.test.mjs.
// SPDX-License-Identifier: Apache-2.0
//
// Each case loads the plugin and the library into the engine's run mode (tests/rig.mjs).

import { test } from "node:test";
import assert from "node:assert/strict";

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { ID, manifest, pluginDir, pluginFacts, runVendor, withAgy as withVendor } from "./harness.mjs";
import { fixtureText, recordedJson, textModeOnly, withAgy } from "./rig.mjs";
import { KPORT, at, eventsOf, headerOf, hookCommandOf, l2Hook, l2Turn, message, messageText, playTextStream, recordedLines, recordedObjects, textAt, uriOf, withLoop } from "./loopback.mjs";

const has = (whole, part) => String(whole).includes(part);

/** Every language folder of the plugin's packs, each with what its web.json holds under the key (undefined: the key is missing). */
const packWords = (key) => readdirSync(join(pluginDir, "localization")).map((lang) => [lang, JSON.parse(readFileSync(join(pluginDir, "localization", lang, "web.json"), "utf8")).web?.[key]]);
const NOTICE_KEY = `web_${ID}__notice`;
const NAME_KEY = `web_${ID}__display_name`;
/** The English words of one key of the plugin's pack. */
const englishWords = (key) => packWords(key).find(([lang]) => lang === "en")[1];

// ---- the loopback mode ----------------------------------------------------------------------------------------------------------------

const UNTIL_NEXT_LOAD = "its routes do not run until the next load";

// The process's start names the log the CLI writes, and passes the same path to the CLI; the token's argument is Beethoven's to add, so the
// vendor's own arguments hold none and the token is the last one. Nothing of a conversation rides stdin, which stays open: the process ends when it
// closes. The token is in the process's argument list and each request's header and nowhere else, and every request goes to the HTTP port the log
// names.
test("AgyCli.TheServerStartNamesItsLogAndLeavesTheTokenToBeethoven", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02"]);
    rig.send();
    const child = await rig.child(0);
    await rig.settle();
    const args = child.argv;
    assert.ok(rig.logPath(0).endsWith("/agy.log"), `the CLI writes one log and Beethoven reads another: ${rig.logPath(0)}`);
    const head = "--csrf_token=";
    assert.ok(args.at(-1).startsWith(head), `the token is not the last argument: ${args.at(-1)}`);
    const token = args.at(-1).slice(head.length);
    assert.ok(token.length >= 32, "the token is too short to be a secret");
    for (const one of args.slice(0, -1)) assert.ok(!has(one, "csrf"), one);
    assert.equal(child.stdin, "");
    assert.equal(child.stdinClosed, false, "the process would end at once");
    await rig.up(0);
    assert.ok(await rig.messaged(1));
    const posted = rig.srv.posted();
    assert.ok(posted.length > 0);
    for (const request of posted) {
      assert.equal(request.port, KPORT, `${request.method} went to another port`);
      assert.equal(headerOf(request.headers, "x-codeium-csrf-token"), token, `${request.method} did not carry the token`);
    }
    for (const [name, value] of Object.entries(child.env ?? {})) assert.ok(!has(value, token), `the environment variable ${name} holds the token`);
    for (const path of (await rig.engine.folderLog()).writes) assert.ok(!has((await rig.engine.folderRead(path)).text, token), `a file the library wrote holds the token: ${path}`);
    rig.noFaults();
  }));

// Only a whole line gives the port. A read can end in the middle of a line the CLI is still writing: the HTTPS line cut before its end, or the HTTP
// line before its end, is never read as the HTTP port; the HTTPS line whole is not the HTTP one either; and nothing is posted until the whole HTTP
// line is there.
test("AgyCli.AHalfLineGivesNoPort", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02"]);
    rig.send();
    await rig.child(0);
    const log = fixtureText("loopback_cli_log.txt");
    const https = log.indexOf("for HTTPS");
    assert.notEqual(https, -1, "the recorded log names no HTTPS port");
    const http = log.indexOf("for HTTP\n");
    assert.notEqual(http, -1, "the recorded log names no HTTP port");
    const cutHttps = log.slice(0, https + "for HTTP".length);
    const beforeHttp = log.slice(0, log.lastIndexOf("\n", http) + 1);
    const cutHttp = log.slice(0, http + "for HTTP".length);
    for (const [what, text] of [["the HTTPS line, cut before its end", cutHttps], ["the HTTPS line whole", beforeHttp], ["the HTTP line, cut before its end", cutHttp]]) {
      rig.engine.folderSeed(rig.logPath(0), text);
      await rig.tick(2);
      assert.equal(rig.srv.posted().length, 0, `${what}: a request was posted before the log named the HTTP port`);
    }
    rig.engine.folderSeed(rig.logPath(0), log.slice(0, http + "for HTTP\n".length));
    assert.ok(await rig.drive(() => rig.srv.posted().length > 0), "the whole HTTP line gave no port");
    for (const request of rig.srv.posted()) assert.equal(request.port, KPORT, `${request.method} went to another port`);
  }));

// The recorded mode from start to reply: readiness from the recorded model table and the CLI's own conversation; a session's conversation started
// in its own folder, on its model's enum, with its prompt as the first section, and read back before its message; its turn running until the
// recording says it ended; its reply and usage read from the recorded trajectory.
test("AgyCli.LoopbackReplay", () =>
  withLoop({}, async (rig) => {
    const server = rig.srv;
    server.giveIds(["UUID-02"]);
    const call = await rig.sendAndOpen({ route: "route_one" }, 1);

    // Readiness: each method asked with a body it must refuse, the model table and the CLI's conversation read, and no conversation started,
    // messaged or cancelled by the check.
    assert.equal(rig.told("process_refused"), 0);
    for (const method of ["GetCascadeModelConfigData", "GetAllCascadeTrajectories", "GetCascadeTrajectory", "StartCascade", "SendUserCascadeMessage", "CancelCascadeInvocation"]) {
      assert.ok(server.probed(method), `${method} was not asked whether it is there`);
    }
    assert.equal(server.acted("StartCascade"), 1, "the readiness check started a conversation");
    assert.equal(server.acted("SendUserCascadeMessage"), 1, "the readiness check messaged a conversation");
    assert.equal(server.acted("CancelCascadeInvocation"), 0, "the readiness check cancelled a conversation");
    assert.ok(server.acted("GetCascadeModelConfigData") >= 1, "the model table was not read");
    assert.ok(server.first("GetCascadeTrajectory", server.hostId) < server.posted().length, "the CLI's own conversation was not read");
    const posted = server.posted();
    const firstStart = posted.findIndex((one) => one.method === "StartCascade" && one.body !== null && typeof one.body === "object" && !Array.isArray(one.body));
    for (let place = 0; place < firstStart; place += 1) {
      assert.ok(!(posted[place].method === "SendUserCascadeMessage" && posted[place].body !== null && typeof posted[place].body === "object" && !Array.isArray(posted[place].body)));
    }

    // The open: the session's own hooks in the folder it works in, and one start of its conversation.
    const dir = await rig.openDir(0);
    assert.notEqual(dir, "", "the call was given no folder of its own");
    const hooks = JSON.parse(await rig.file(`${dir}/.agents/hooks.json`));
    const backslashed = dir.replaceAll("/", "\\");
    assert.equal(hookCommandOf(hooks, "PreToolUse"), `${backslashed}\\bvn_hook.cmd pre_tool`);
    assert.equal(hookCommandOf(hooks, "PreInvocation"), `${backslashed}\\bvn_hook.cmd pre_model`);
    const commandFile = await rig.file(`${dir}/bvn_hook.cmd`);
    assert.ok(commandFile.startsWith("@") && commandFile.includes(" %1\r\n@if %errorlevel% equ 0"), commandFile);
    assert.equal(commandFile, await rig.file(`${rig.processDir(0)}/bvn_hook.cmd`), "the session's command file is not the process's relay line");

    const start = server.lastObject("StartCascade");
    assert.ok(start && typeof start === "object");
    assert.equal(start.source, server.hostHead().source);
    assert.equal(start.trajectoryType, server.hostHead().trajectoryType);
    assert.deepEqual(start.workspaceUris, [uriOf(dir)]);
    const config = at(start, ["customAgentSpec", "agentConfig"]);
    assert.equal(config.model, "MODEL_PLACEHOLDER_M320", "the enum this start's table gives the model");
    const sections = at(config, ["mixinConfig", "promptSections"]);
    assert.ok(Array.isArray(sections) && sections.length > 0, JSON.stringify(config));
    assert.ok(has(textAt(sections[0], ["custom", "content"]), "be brief"));
    const tools = at(config, ["mixinConfig", "tools"]);
    assert.ok(Array.isArray(tools) && tools.length > 0, JSON.stringify(config));
    const table = pluginFacts().tools;
    let reads = false;
    for (const tool of tools) {
      reads = reads || tool.name === "view_file";
      assert.ok(tool.name in table, `${tool.name} is given to the model and is not in the tool table`);
      assert.notEqual(table[tool.name].form, "deny", `${tool.name} is given to the model and always refused`);
    }
    assert.ok(reads, "the model is given no tool to read a file");

    // The conversation is read back before its message, and messaged with the turn's whole transcript.
    const readBack = server.first("GetCascadeTrajectory", "UUID-02");
    const message = server.first("SendUserCascadeMessage", "UUID-02");
    assert.ok(readBack < posted.length, "the started conversation was not read back");
    assert.ok(message < posted.length, "the turn's message was never sent");
    assert.ok(readBack < message, "the message was sent before the conversation was read back");
    assert.equal(messageText(server.posted()[message].body), "reply with the word ready");

    // The turn runs: it is no sign of an end that polls find it working.
    await rig.tick(2);
    assert.equal(call.done(), false, "the call ended while its turn ran");
    server.step("UUID-02");
    await rig.tick(2);
    assert.equal(call.done(), false, "the call ended while its turn took steps");

    // The turn ends as the first conversation of the capture recorded it.
    server.finish("UUID-02", l2Turn("X"));
    assert.ok(await rig.drive(() => call.done()));
    const result = call.result();
    assert.ok(!result.error, String(result.error));
    assert.equal(call.content(), "QUINCE-41");
    // The usage record of a call is the host client's; the body carries the turn's own tokens.
    assert.equal(result.prompt_tokens, 5299);
    assert.equal(result.completion_tokens, 46);
    assert.ok(!(result.cached_tokens > 0), "the turn's cache count is not the recording's");
    rig.noFaults();
  }));

/** A server that lacks @p method leaves the readiness check refused, naming the method, with nothing started, messaged or cancelled: the call
 *  fails in the plugin's words and the mode stays refused until the next load. */
const expectRefusedForLackOf = (method) =>
  withLoop({}, async (rig) => {
    rig.srv.lack(method);
    const call = rig.send();
    await rig.up(0);
    assert.ok(await rig.drive(() => call.done()));
    const error = call.error();
    assert.ok(error !== "", `a server without ${method} was found ready`);
    assert.ok(has(error, method), error);
    assert.ok(has(error, UNTIL_NEXT_LOAD), error);
    assert.ok(has(error, "Antigravity"), error);
    await rig.engine.changed(() => rig.ended(0), "the refused process to end");
    await rig.engine.changed(() => rig.told("process_refused") >= 1, "the refusal to be told");
    assert.equal(rig.told("process_refused"), 1);
    for (const told of rig.toldAbout("process_refused")) assert.ok(has(told, method), told);
    for (const write of ["StartCascade", "SendUserCascadeMessage", "CancelCascadeInvocation"]) assert.equal(rig.srv.acted(write), 0, write);
  });

// A method the server lacks answers 404, as a made-up method did: the readiness check ends refused, naming the method, and posts nothing that
// starts, messages or cancels a conversation. One case a method: the one that messages a conversation.
test("AgyCli.ReadinessRefusesAServerWithoutItsSendMethod", () => expectRefusedForLackOf("SendUserCascadeMessage"));

// As above, for the method that gives the model table.
test("AgyCli.ReadinessRefusesAServerWithoutItsModelTable", () => expectRefusedForLackOf("GetCascadeModelConfigData"));

// The language server names its port about a second before the CLI's print mode opens its own conversation, so a list asked as soon as the port
// is known can hold none. That early empty list is no refusal: the check asks it once, starts nothing, keeps the process and its call, and waits
// for the CLI's own event, the init line on stdout that names the conversation; then it reads that conversation, and the call's conversation
// starts and is messaged.
test("AgyCli.AnEarlyEmptyListWaitsForTheInitLine", () =>
  withLoop({}, async (rig) => {
    const server = rig.srv;
    const init = server.initLine();
    assert.notEqual(init, "", "no recorded init line");
    server.hideOwnConversation();
    server.giveIds(["UUID-02"]);
    const call = rig.send();
    const child = await rig.up(0);

    // A few polls past the port: the list is asked and answered with none of the CLI's own.
    await rig.tick(6);
    assert.ok(server.acted("GetAllCascadeTrajectories") >= 1, "the readiness check never asked the list");
    assert.equal(call.done(), false, `an early empty list ended the call: ${call.error()}`);
    assert.equal(rig.told("process_refused"), 0, "an early empty list refused the mode for the whole load");
    assert.equal(rig.ended(0), false, "an early empty list ended the process");
    assert.equal(server.acted("GetAllCascadeTrajectories"), 1, "the list was asked again on a timer, not on an event");
    assert.equal(server.acted("StartCascade"), 0, "a conversation was started before the check was ready");

    // The CLI opens its own conversation and says so on stdout: the check reads it, and the call's conversation runs.
    const beforeInit = server.posted().length;
    server.openOwnConversation();
    child.line(init.trimEnd());
    assert.ok(await rig.messaged(1), "the init line did not end the readiness check");
    assert.ok(server.first("GetCascadeTrajectory", server.hostId, beforeInit) < server.posted().length, "the CLI's own conversation was not read after its init line");
    assert.equal(rig.told("process_refused"), 0);
    server.finish("UUID-02", l2Turn("X"));
    assert.ok(await rig.drive(() => call.done()));
    assert.ok(!call.error(), call.error());
    assert.equal(call.content(), "QUINCE-41");
    rig.noFaults();
  }));

// A readiness check that never sees the CLI's own conversation (no init line within the start's bound) fails the start, not the load: its call
// fails in words that are not the load's refusal, nothing is told refused, and the next call starts a process of its own. The refusal for the
// whole load stays for what says agy's surface changed (a missing method, a field a started conversation dropped), never for an answer that came
// too early.
test("AgyCli.AnOwnConversationThatNeverOpensEndsTheStartNotTheLoad", () =>
  withLoop({}, async (rig) => {
    rig.srv.hideOwnConversation();
    const first = rig.send({ route: "route_first" });
    await rig.up(0);
    assert.ok(await rig.drive(() => first.done()), "the start was never ended");
    assert.notEqual(first.error(), "");
    assert.ok(!has(first.error(), UNTIL_NEXT_LOAD), `a start that was not ready refused the load: ${first.error()}`);
    assert.equal(rig.told("process_refused"), 0);
    await rig.engine.changed(() => rig.ended(0), "the process that was never ready to end");

    const second = rig.send({ route: "route_second" });
    await rig.drive(() => second.done() || rig.spawnedAll.length >= 2);
    assert.ok(rig.spawnedAll.length >= 2, "the next call started no process of its own");
    if (second.done()) assert.ok(!has(second.error(), UNTIL_NEXT_LOAD), `the next call was refused at once: ${second.error()}`);
  }));

// agy's reader drops a field it does not know with no error, so a started conversation is read back before its message: one that shows no
// workspace (its hooks would not fire), another model, or no prompt section is cancelled, its call fails and ends, the mode is refused naming what
// was not taken, and no message is sent to it.
const dropped = [
  ["workspace", (back) => { back.trajectory.metadata.workspaceUris = []; back.trajectory.metadata.workspaces = []; }],
  ["model", (back) => { back.trajectory.metadata.staticConfig.agentConfig.model = "MODEL_PLACEHOLDER_M319"; }],
  ["prompt", (back) => { const sections = back.trajectory.metadata.staticConfig.agentConfig.mixinConfig.promptSections; if (Array.isArray(sections) && sections.length > 0) sections.shift(); }],
];
test("AgyCli.ReadBackCatchesADroppedField", async () => {
  for (const [field, edit] of dropped) {
    await withLoop({}, async (rig) => {
      rig.srv.giveIds(["UUID-02"]);
      rig.srv.editReadBack(edit);
      const call = rig.send();
      await rig.up(0);
      assert.ok(await rig.drive(() => call.done()), field);
      assert.notEqual(call.error(), "", field);
      assert.equal(rig.srv.acted("SendUserCascadeMessage"), 0, `${field}: a message was sent to the conversation`);
      // The refusal ends the call first; its cancel of the conversation may be posted just after, so wait for it.
      assert.ok(await rig.drive(() => rig.srv.posts("CancelCascadeInvocation", "UUID-02")), `${field}: the conversation was not cancelled`);
      await rig.engine.changed(() => rig.told("process_refused") >= 1, "the refusal to be told");
      assert.equal(rig.told("process_refused"), 1);
      for (const told of rig.toldAbout("process_refused")) assert.ok(has(told, field), told);
    });
  }
});

// The read-back checks the conversation's tools too: agy adds tools to a conversation whatever its definition lists, so a conversation whose tool
// list is not the one its start asked for (dropped, or with a tool more) is cancelled, its call fails and ends, the mode is refused naming the
// tools, and no message is sent to it.
const changedTools = [
  ["dropped", (back) => { delete back.trajectory.metadata.staticConfig.agentConfig.mixinConfig.tools; }],
  ["a tool more", (back) => { const tools = back.trajectory.metadata.staticConfig.agentConfig.mixinConfig.tools; if (Array.isArray(tools)) tools.push({ name: "manage_task", builtin: true }); }],
];
test("AgyCli.ReadBackCatchesChangedTools", async () => {
  for (const [what, edit] of changedTools) {
    await withLoop({}, async (rig) => {
      rig.srv.giveIds(["UUID-02"]);
      rig.srv.editReadBack(edit);
      const call = rig.send();
      await rig.up(0);
      assert.ok(await rig.drive(() => call.done()), what);
      assert.notEqual(call.error(), "", what);
      assert.equal(rig.srv.acted("SendUserCascadeMessage"), 0, `${what}: a message was sent to the conversation`);
      assert.ok(await rig.drive(() => rig.srv.posts("CancelCascadeInvocation", "UUID-02")), `${what}: the conversation was not cancelled`);
      await rig.engine.changed(() => rig.told("process_refused") >= 1, "the refusal to be told");
      for (const told of rig.toldAbout("process_refused")) assert.ok(has(told, "tool"), told);
    });
  }
});

// The cancel of a conversation the read-back refused reaches the server before the refusal ends the process. A process that has been ended
// listens on nothing: the server double refuses every post made once the process has ended, so a refusal that ends the process in the same step as
// the cancel's post leaves the cancel unsent.
test("AgyCli.ReadBackCancelReachesTheServerBeforeTheProcessEnds", () =>
  withLoop({}, async (rig) => {
    const server = rig.srv;
    server.giveIds(["UUID-02"]);
    server.state.endedAfter = () => rig.ended(0);
    server.editReadBack((back) => { delete back.trajectory.metadata.staticConfig.agentConfig.mixinConfig.tools; });
    const call = rig.send();
    await rig.up(0);
    assert.ok(await rig.drive(() => call.done()));
    assert.notEqual(call.error(), "");
    assert.ok(await rig.drive(() => rig.ended(0)), "the refused process was left running");
    const cancels = server.posted().filter((one) => one.method === "CancelCascadeInvocation" && textAt(one.body, ["cascadeId"]) === "UUID-02");
    assert.ok(cancels.length > 0, "the conversation was not cancelled before its process ended");
    assert.ok(cancels.every((one) => one.unreached !== true), "the cancel was posted after the process had ended: it reached nothing");
    assert.equal(server.acted("SendUserCascadeMessage"), 0, "a message was sent to the conversation");
    await rig.engine.changed(() => rig.told("process_refused") >= 1, "the refusal to be told");
    for (const told of rig.toldAbout("process_refused")) assert.ok(has(told, "tool"), told);
  }));

// Two sessions at once in the one process, each on its own model's enum and in its own folder: each conversation's reply and usage reach its own
// call, and the one whose turn has not ended gets nothing of the other's.
test("AgyCli.TwoConversationsAtOnceEachReadTheirOwnTurn", () =>
  withLoop({}, async (rig) => {
    const server = rig.srv;
    server.giveIds(["UUID-02", "UUID-08"]);
    const a = await rig.sendAndOpen({ system: "read the fruit", text: "fruit", route: "route_a" }, 1);
    const b = await rig.sendAndOpen({ system: "read the tree", text: "tree", model: "gemini-4-hydrogen-medium", route: "route_b" }, 2);
    const starts = server.starts();
    assert.equal(starts.length, 2);
    assert.equal(at(starts[0], ["customAgentSpec", "agentConfig", "model"]), "MODEL_PLACEHOLDER_M320");
    assert.equal(at(starts[1], ["customAgentSpec", "agentConfig", "model"]), "MODEL_PLACEHOLDER_M319");
    assert.deepEqual(starts[1].workspaceUris, [uriOf(await rig.openDir(1))]);
    assert.notEqual(await rig.openDir(0), await rig.openDir(1), "two conversations were given one folder");
    assert.ok(server.first("SendUserCascadeMessage", "UUID-08") < server.posted().length);

    await rig.tick(2);
    assert.equal(a.done(), false);
    assert.equal(b.done(), false);

    server.finish("UUID-02", l2Turn("X"));
    assert.ok(await rig.drive(() => a.done()));
    assert.equal(a.content(), "QUINCE-41");
    assert.equal(b.done(), false, "the running conversation's turn was ended by the other's");

    server.finish("UUID-08", l2Turn("Y"));
    assert.ok(await rig.drive(() => b.done()));
    assert.ok(!b.error(), b.error());
    assert.equal(b.content(), "ROWAN-77");
    assert.equal(b.result().prompt_tokens, 5296);
    assert.equal(b.result().completion_tokens, 46);
    assert.equal(a.content(), "QUINCE-41", "the ended turn was read again");
    rig.noFaults();
  }));

// A stop cancels the stopped call's conversation alone, with no kill: its turn ends once a poll finds it idle, and the other conversation runs on
// to its reply.
test("AgyCli.AStopCancelsItsOwnConversationAndNoOther", () =>
  withLoop({}, async (rig) => {
    const server = rig.srv;
    server.giveIds(["UUID-02", "UUID-08"]);
    const a = await rig.sendAndOpen({ system: "read the fruit", text: "fruit", route: "route_a" }, 1);
    const b = await rig.sendAndOpen({ system: "read the tree", text: "tree", route: "route_b" }, 2);

    await a.stop();
    assert.ok(await rig.drive(() => server.posts("CancelCascadeInvocation", "UUID-02")), "the stopped call's conversation was never cancelled");
    assert.equal(rig.spawnedAll[0].killed, false, "a stop of one conversation ends the process");
    assert.equal(server.posts("CancelCascadeInvocation", "UUID-08"), false, "the other conversation was cancelled");

    // The cancelled turn, as agy keeps it: its last response never came and its executor ended cancelled.
    const cancelled = l2Turn("X");
    const steps = cancelled.trajectory.steps;
    assert.ok(Array.isArray(steps) && steps.length > 0);
    steps.pop();
    cancelled.trajectory.executorMetadatas.at(-1).terminationReason = "EXECUTOR_TERMINATION_REASON_USER_CANCELED";
    server.finish("UUID-02", cancelled);
    const reads = server.posted().length;
    assert.ok(await rig.drive(() => server.first("GetCascadeTrajectory", "UUID-02", reads) < server.posted().length), "the stopped turn was never read");
    assert.equal(b.done(), false);

    server.finish("UUID-08", l2Turn("Y"));
    assert.ok(await rig.drive(() => b.done()));
    assert.ok(!b.error(), b.error());
    assert.equal(b.content(), "ROWAN-77");
    rig.noFaults();
  }));

// A kept conversation's next turn is one message to the same conversation, with no start.
test("AgyCli.ASecondTurnSendsToTheSameConversation", () =>
  withLoop({}, async (rig) => {
    const server = rig.srv;
    server.giveIds(["UUID-02"]);
    const one = await rig.sendAndOpen({ system: "read the fruit", text: "fruit", conversation: "chat-1" }, 1);
    server.finish("UUID-02", l2Turn("X"));
    assert.ok(await rig.drive(() => one.done()));
    assert.ok(!one.error(), one.error());

    rig.send({ system: "read the fruit", text: "say the word again", conversation: "chat-1" });
    assert.ok(await rig.messaged(2), "the second turn was never messaged");
    assert.equal(server.acted("StartCascade"), 1, "the second turn started a conversation");
    // The readiness check posts the method a body it must refuse; the messages are the requests that carried an object.
    const sent = server.bodies("SendUserCascadeMessage").filter((body) => body !== null && typeof body === "object" && !Array.isArray(body));
    assert.equal(sent.length, 2);
    assert.equal(textAt(sent[1], ["cascadeId"]), "UUID-02");
    assert.ok(has(messageText(sent[1]), "say the word again"), messageText(sent[1]));
    rig.noFaults();
  }));

// A turn agy ended with an error step is read as the call's error, in agy's own words, and ends; no reply is made of it. The recording is the first
// turn of the capture sent with an agent config that named no model.
test("AgyCli.AnErrorTurnIsReadInAgysOwnWords", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-15"]);
    const call = await rig.sendAndOpen({}, 1);
    const failed = JSON.parse(fixtureText("loopback_l2_own_workspace.json")).no_model_run.trajectory_X;
    assert.ok(failed && typeof failed === "object", "no recorded error turn");
    rig.srv.finish("UUID-15", failed);
    assert.ok(await rig.drive(() => call.done()));
    assert.notEqual(call.error(), "");
    assert.ok(has(call.error(), "plan model not specified"), call.error());
    assert.equal(call.content(), "", "a reply was made of the error");
  }));

// The fields a conversation's start takes from the CLI's own conversation are copied from it as the server shows them, never written by the plugin.
test("AgyCli.TheConversationsCopyTheHostsOwnFields", () =>
  withLoop({}, async (rig) => {
    rig.srv.editHost((head) => { head.source = "CORTEX_TRAJECTORY_SOURCE_HOST_OF_THE_CASE"; head.trajectoryType = "CORTEX_TRAJECTORY_TYPE_HOST_OF_THE_CASE"; });
    rig.srv.giveIds(["UUID-02"]);
    await rig.sendAndOpen({}, 1);
    const start = rig.srv.lastObject("StartCascade");
    assert.equal(start.source, "CORTEX_TRAJECTORY_SOURCE_HOST_OF_THE_CASE");
    assert.equal(start.trajectoryType, "CORTEX_TRAJECTORY_TYPE_HOST_OF_THE_CASE");
  }));

// Every conversation's hooks name it by its conversationId, so a hook is served under the agent of the session whose conversation it is, the hook
// before a model call (which hands the turn's context) as the one before a tool.
test("AgyCli.AHookNamesItsConversationAsTheCaller", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02"]);
    await rig.sendAndOpen({ system: "read the fruit", text: "fruit", agent: "A" }, 1);
    const toolInput = l2Hook("UUID-02", "pre_tool", "view_file");
    const modelInput = l2Hook("UUID-02", "pre_invocation");
    assert.ok(toolInput && modelInput, "no recorded hook of UUID-02");
    const tool = await rig.hookPrint("pre_tool", toolInput);
    assert.equal(tool.exit_code, 0, tool.out);
    await rig.engine.changed(() => rig.handler.serves.length >= 1, "the hook to be served");
    assert.equal(rig.handler.serves.length, 1);
    const served = rig.handler.serves[0];
    assert.equal(served.agent_name, "A");
    assert.equal(served.served_tool ?? served.tool, "read_file");
    assert.equal(served.caller, "UUID-02");
    assert.equal(String(served.call_id), String(toolInput.stepIdx));
    const context = await rig.hookPrint("pre_model", modelInput);
    assert.equal(context.exit_code, 0, context.out);
    assert.ok(context.body && typeof context.body === "object", context.out);
  }));

// A stop that comes while the start of the call's conversation is unanswered has no conversation to cancel yet. It is kept: once the start's
// answer names the conversation, the conversation is cancelled and is never sent the turn. Another session rides the process all along, so the
// stopped call's end does not end the process.
test("AgyCli.AStopBeforeTheConversationExistsCancelsItOnceItDoes", () =>
  withLoop({}, async (rig) => {
    const server = rig.srv;
    server.giveIds(["UUID-08", "UUID-02"]);
    await rig.sendAndOpen({ route: "route_fence" }, 1);

    server.hold("StartCascade");
    const call = rig.send({ route: "route_stopped" });
    assert.ok(await rig.drive(() => server.holding()), "the start of the second conversation was never posted");
    assert.equal(call.done(), false, "the call ended before its start was answered");
    await call.stop();
    await rig.settle();
    assert.equal(rig.spawnedAll[0].killed, false, "the stop ended the process that carries another session");

    server.release();
    assert.ok(await rig.drive(() => server.posts("CancelCascadeInvocation", "UUID-02")), "the conversation of a call stopped before it existed was never cancelled");
    assert.equal(server.posts("SendUserCascadeMessage", "UUID-02"), false, "the stopped call's message was sent");
    rig.noFaults();
  }));

// A stop that comes after the conversation exists but before its first message (it is being read back) cancels it, and the read-back that answers
// after the cancel sends no message: the turn the user stopped never runs.
test("AgyCli.AStopBeforeTheFirstMessageSendsNone", () =>
  withLoop({}, async (rig) => {
    const server = rig.srv;
    server.giveIds(["UUID-08", "UUID-02"]);
    await rig.sendAndOpen({ route: "route_fence" }, 1);

    server.hold("GetCascadeTrajectory");
    const call = rig.send({ route: "route_stopped" });
    assert.ok(await rig.drive(() => server.holding()), "the read-back of the second conversation was never posted");
    assert.equal(call.done(), false);
    await call.stop();
    await rig.settle();
    assert.equal(rig.spawnedAll[0].killed, false);

    server.release();
    assert.ok(await rig.drive(() => server.posts("CancelCascadeInvocation", "UUID-02")), "the stopped conversation was never cancelled");
    assert.equal(server.posts("SendUserCascadeMessage", "UUID-02"), false, "the stopped call's message was sent after its stop");
    rig.noFaults();
  }));

// A model this start's table names no enum for is refused in words that reach the user, naming the model: the open is a refusal carrying them, not
// a fault of the plugin, and no conversation is started on it.
test("AgyCli.AnUnknownModelIsRefusedInWordsThatReachTheCall", () =>
  withLoop({}, async (rig) => {
    const call = rig.send({ model: "gemini-3.5-flash-lite" });
    await rig.up(0);
    assert.ok(await rig.drive(() => call.done()));
    assert.notEqual(call.error(), "", "a model this start does not offer was opened");
    assert.ok(has(call.error(), "this start offers no model gemini-3.5-flash-lite"), `the plugin's words did not reach the call: ${call.error()}`);
    assert.equal(rig.srv.acted("StartCascade"), 0, "a conversation was started on a model not offered");
  }));

// A role asking an effort gets the model id of that effort: the id of the same shared name with the suffix the effort names, so the one process
// carries a conversation on the enum of each. A call that asks no effort keeps the id it was given.
test("AgyCli.ARoleEffortPicksTheModelIdOfThatEffort", () =>
  withLoop({}, async (rig) => {
    // UUID-03 is the CLI's own conversation in the recording, so no started conversation is given it.
    rig.srv.giveIds(["UUID-01", "UUID-02", "UUID-04", "UUID-05"]);
    // The recorded table: gemini-4-hydrogen-high is M318, -medium M319 and -low M320.
    const asked = [["gemini-4-hydrogen-high", "low", "MODEL_PLACEHOLDER_M320"], ["gemini-4-hydrogen-low", "medium", "MODEL_PLACEHOLDER_M319"],
      ["gemini-4-hydrogen-medium", "high", "MODEL_PLACEHOLDER_M318"], ["gemini-4-hydrogen-medium", "", "MODEL_PLACEHOLDER_M319"]];
    let nth = 0;
    for (const [model, effort, enumOf] of asked) {
      nth += 1;
      await rig.sendAndOpen({ model, effort, route: `route_${nth}` }, nth);
      assert.equal(at(rig.srv.starts()[nth - 1], ["customAgentSpec", "agentConfig", "model"]), enumOf, `${model} at ${effort}`);
    }
    assert.equal(rig.srv.starts().length, 4);
    rig.noFaults();
  }));

// The route the registry makes from a shared name is keyed by the name's first id (the lowest effort's), names no effort of its own, and its
// binding holds each role's effort. A role that asks medium on it runs on the medium id: the process is started on it and the conversation takes
// its enum, whatever effort the route's key names. The registrar hands the library the effort the binding names for the role as the call's effort.
test("AgyCli.ARoleEffortOnTheRouteBindingPicksTheModelIdOfThatEffort", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02"]);
    await rig.sendAndOpen({ model: "gemini-4-hydrogen-low", role: "file_worker", effort: "medium" }, 1);
    const args = rig.spawnedAll[0].argv;
    const model = args.indexOf("--model");
    assert.notEqual(model, -1, "the process was started on no model");
    assert.equal(args[model + 1], "gemini-4-hydrogen-medium", "the process was started on another effort's id");
    const starts = rig.srv.starts();
    assert.equal(starts.length, 1);
    assert.equal(at(starts[0], ["customAgentSpec", "agentConfig", "model"]), "MODEL_PLACEHOLDER_M319");
    rig.noFaults();
  }));

// A plain call's first message to its conversation is the whole transcript of the ask, each message headed by its role in the library's
// transcript form, the earlier turns included; the system prompt is the conversation's first prompt section and is not in the message.
test("AgyCli.APlainCallsFirstMessageIsTheWholeTranscript", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02"]);
    await rig.sendAndOpen({ system: "be brief and polite", earlier: [message("user", "first"), message("assistant", "second")], text: "third" }, 1);
    assert.equal(rig.srv.acted("SendUserCascadeMessage"), 1);
    const sent = rig.srv.lastObject("SendUserCascadeMessage");
    // What came before the newest message stands as a record, each turn said to be its writer's.
    assert.equal(messageText(sent), '<earlier-turns>\n<earlier-turn by="beethoven">first</earlier-turn>\n<earlier-turn by="you">second</earlier-turn>\n</earlier-turns>\n\nthird');
    assert.ok(!has(messageText(sent), "be brief and polite"), "the system prompt rides the message");
    const sections = at(rig.srv.lastObject("StartCascade"), ["customAgentSpec", "agentConfig", "mixinConfig", "promptSections"]);
    assert.ok(Array.isArray(sections) && sections.length > 0);
    assert.ok(has(textAt(sections[0], ["custom", "content"]), "be brief and polite"));
  }));

// A start inside a repository is refused before anything runs: the CLI would read the repository's instruction files into the model's context, so
// the mode says it must start outside one, the session folder the library made sits in one, and the call fails in words that name the setting that
// fixes it, with no process started.
test("AgyCli.AStartInsideARepositoryIsRefusedBeforeAnythingRuns", () =>
  withLoop({}, async (rig) => {
    assert.equal(pluginFacts().modes.server.outside_repository, true);
    rig.engine.folderSeed("mem:/sessions/.git", "gitdir: elsewhere");
    const call = rig.send();
    await call.awaitDone();
    assert.ok(has(call.error(), "sits inside a repository"), call.error());
    assert.ok(has(call.error(), "BVN_TMP_DIR"), call.error());
    assert.equal(rig.spawnedAll.length, 0, "a process was started inside a repository");
  }));

// Every start's hooks name a command file that is there: the file is at the top of the folder the start was given, and each hook of the file names
// it by that folder and passes the word of its moment. The process's start and each session's open are alike.
test("AgyCli.TheStartsHooksNameACommandFileThatIsThere", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02"]);
    await rig.sendAndOpen({}, 1);
    const processDir = rig.processDir(0);
    const sessionDir = await rig.openDir(0);
    assert.notEqual(processDir, "");
    assert.notEqual(sessionDir, "");
    // The process's hooks sit in the stage the CLI starts in (the scripted serve handler's stage root is /ram/stage/<key>), its command file at
    // the top of the process's folder; a session's hooks and command file are both in its own folder.
    assert.ok(rig.opens.length > 0, "the library opened no relay key");
    const stageHooks = (await rig.writtenPaths("/.agents/hooks.json")).find((path) => path.startsWith(`/ram/stage/${rig.opens[0].key}/`));
    for (const [folder, hooksPath] of [[processDir, stageHooks], [sessionDir, `${sessionDir}/.agents/hooks.json`]]) {
      assert.ok(hooksPath, `${folder}: the start wrote no hooks file`);
      const hooks = JSON.parse(await rig.file(hooksPath));
      for (const [event, word] of [["PreToolUse", " pre_tool"], ["PreInvocation", " pre_model"]]) {
        let command = hookCommandOf(hooks, event);
        assert.ok(command.endsWith(word), command);
        command = command.slice(0, -word.length);
        if (command.length >= 2 && command.startsWith('"') && command.endsWith('"')) command = command.slice(1, -1);
        const file = command.replaceAll("\\", "/");
        assert.equal(file, `${folder}/bvn_hook.cmd`, "the hook names a command file the start did not write");
        const written = await rig.file(file);
        assert.notEqual(written, undefined, `${file} is not there`);
        assert.ok(written.startsWith("@") && written.endsWith("\r\n"), JSON.stringify(written));
      }
    }
    rig.noFaults();
  }));

// A session works in its own folder: its conversation's workspace is that folder (never the process's, which every session shares), the hooks and
// the command file of the session are in it, and a second session is given another.
test("AgyCli.ASessionWorksInItsOwnFolder", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02", "UUID-08"]);
    await rig.sendAndOpen({ route: "route_a" }, 1);
    await rig.sendAndOpen({ route: "route_b" }, 2);
    const starts = rig.srv.starts();
    assert.equal(starts.length, 2);
    const processDir = rig.processDir(0);
    for (let nth = 0; nth < 2; nth += 1) {
      const dir = await rig.openDir(nth);
      assert.notEqual(dir, "", "the session was given no folder of its own");
      assert.notEqual(dir, processDir, "the session works in the process's folder");
      assert.deepEqual(starts[nth].workspaceUris, [uriOf(dir)]);
      assert.notEqual(await rig.file(`${dir}/.agents/hooks.json`), undefined, "the session's folder holds no hooks");
      assert.notEqual(await rig.file(`${dir}/bvn_hook.cmd`), undefined, "the session's folder holds no command file");
    }
    assert.notEqual(await rig.openDir(0), await rig.openDir(1), "two sessions were given one folder");
    rig.noFaults();
  }));

// The effort of a model is in its id: the facts say so and every id of the table carries its suffix, with the notice that tells the user where the CLI
// keeps its transcripts (an orchestrator's id has none: it has no effort). The id each effort picks is the one the server is asked to start: the recorded server's
// table lists the Hydrogen ids, so a model it does not list is refused in words that name the id the library chose.
test("AgyCli.TheManifestSaysTheEffortIsInTheIdAndDeclaresItsNotice", () =>
  withLoop({}, async (rig) => {
    const facts = pluginFacts();
    assert.deepEqual(facts.effort_in_model_id, { low: "-low", medium: "-medium", high: "-high", xhigh: "-xhigh" });
    for (const entry of facts.models.filter((one) => !one.id.startsWith("gemini-pro-orchestrator"))) {
      assert.ok(Object.values(facts.effort_in_model_id).some((tail) => entry.id.length > tail.length && entry.id.endsWith(tail)), `${entry.id} carries no effort suffix`);
    }
    assert.equal(facts.notice, true);
    for (const [lang, text] of packWords(NOTICE_KEY)) {
      assert.ok(typeof text === "string" && has(text, "~/.gemini/antigravity-cli/brain/"), `${lang}: ${text}`);
    }
    assert.ok(has(englishWords(NOTICE_KEY), "transcript"), englishWords(NOTICE_KEY));
    for (const [lang, text] of packWords(NAME_KEY)) assert.ok(typeof text === "string" && text.length > 0, `${lang} pack holds no display name`);

    rig.srv.giveIds(["UUID-02"]);
    const picks = [["claude-opus-5-5-high", "medium", "claude-opus-5-5-medium"], ["gemini-4-neon-medium", "low", "gemini-4-neon-medium"], ["gemini-4-hydrogen-medium", "high", "gemini-4-hydrogen-high"]];
    const calls = picks.map(([model, effort, id]) => rig.send({ model, effort, route: `route_${id}` }));
    await rig.up(0);
    // The first two ids are not in the recorded server's table, so their calls end refused; the third is in it (the effort asked picks its id), so its
    // conversation is started and runs on: it ends with the case.
    assert.ok(await rig.drive(() => calls[0].done() && calls[1].done() && rig.srv.acted("StartCascade") >= 1));
    picks.slice(0, 2).forEach(([model, , id], at) => {
      assert.notEqual(calls[at].error(), "", model);
      assert.ok(has(calls[at].error(), `this start offers no model ${id}`), calls[at].error());
    });
    assert.equal(calls[2].done(), false, "a model the table offers was refused");
    assert.equal(rig.srv.acted("StartCascade"), 1);
    assert.equal(at(rig.srv.lastObject("StartCascade"), ["customAgentSpec", "agentConfig", "model"]), "MODEL_PLACEHOLDER_M318", "the effort did not pick the id of the model");
  }));

// ---- the text mode and the reader ----------------------------------------------------------------------------------------------------

const withText = (options, body) => withLoop({ ...options, edit: textModeOnly }, body);
const textArgs = (model) => ["--output-format", "stream-json", "--input-format", "stream-json", "--agent", "beethoven", ...(model === "" ? [] : ["--model", model]), "--print-timeout", "0s", "-p", ""];
const events = (file) => { let out; return withVendor({}, async ({ engine }) => { out = await eventsOf(engine, runVendor, file); }).then(() => out); };
const named = (list, name) => list.filter((one) => one.name === name);
/** What the plugin's reader gives for @p source in a fresh engine: the JSON the module leaves in globalThis.bvnCase. */
const vendor = (source) => { let out; return withVendor({}, async ({ engine }) => { out = await runVendor(engine, source); }).then(() => out); };

// ---- the starts ------------------------------------------------------------------------------------------------------------------------

/** The arguments of the start of a plain call (the loopback server mode, or the one-shot text mode when @p text) hold no argument that drops the hook
 *  or turns the CLI's own approvals off, and neither do the literals the facts list. */
const noForbiddenArgument = (text) =>
  (text ? withText : withLoop)({}, async (rig) => {
    const forbidden = new Set(readFileSync(join(pluginDir, "tests", "fixtures", "forbidden_args.txt"), "utf8").split(/\r?\n/).filter((line) => line !== "" && !line.startsWith("#")));
    assert.ok(forbidden.size > 0, "no forbidden argument was read");
    const forbids = (argument) => {
      if (forbidden.has(argument)) return true;
      const equals = argument.indexOf("=");
      return equals >= 0 && (forbidden.has(argument.slice(0, equals)) || forbidden.has(argument.slice(equals + 1)));
    };
    for (const literal of pluginFacts().literals ?? []) assert.ok(!forbids(literal), `the facts hold the literal '${literal}'`);
    rig.send();
    const child = await rig.child(0);
    assert.ok(child.argv.length > 0);
    for (const argument of child.argv) assert.ok(!forbids(argument), `${argument} is an argument no CLI start may carry`);
  });

// The start of the one-shot text mode holds no argument that drops the hook or turns the CLI's own approvals off.
test("AgyCli.NoTextStartArgumentDropsTheHook", () => noForbiddenArgument(true));

// The start of the loopback server mode holds no argument that drops the hook or turns the CLI's own approvals off.
test("AgyCli.NoServerStartArgumentDropsTheHook", () => noForbiddenArgument(false));

// The text mode starts the CLI with an agent definition of its own that lists the tools it may use, the hook that catches every call in a file of its
// own, and the prompt as one stream-json message on stdin. No argument takes the CLI's own tools away or puts it in a mode that approves for itself,
// and the effort is in the model's id, so it is no flag.
test("AgyCli.ServedStartArgs", () =>
  withText({}, async (rig) => {
    rig.send();
    const child = await rig.child(0);
    await rig.settle();
    // The writer thread closes stdin after the queued prompt, so a closed stdin means the line is written.
    await child.awaitStdin((one) => one.stdinClosed);
    // The prompt comes last as the value of -p, which is empty: the prompt itself rides stdin.
    assert.deepEqual(child.argv, textArgs("gemini-4-hydrogen-low"));
    for (const gone of ["--dangerously-skip-permissions", "--mode", "--sandbox", "--tools", "--pure", "--bare"]) assert.ok(!child.argv.includes(gone), gone);
    const written = child.lines();
    assert.equal(written.length, 1, "the prompt is not one stream-json line on stdin");
    assert.deepEqual(written[0], { event: "user", message: { role: "user", content: "reply with the word ready" } });

    // The definition's body is the system prompt, and its tools are the names a run proved the CLI accepts. A name the CLI's registry lacks stops the
    // run before the model is called, and one the definition leaves out is not given to the model, so the follow-up tools of a background command are
    // not listed.
    const definition = await rig.written("/.agents/agents/beethoven.md");
    assert.ok(definition, "the start wrote no agent definition");
    const parts = definition.split(/\r?\n/);
    assert.equal(parts[0], "---");
    assert.ok(parts.includes("name: beethoven"));
    assert.ok(has(definition, "---\nbe brief"), "the system prompt is not the definition's body");
    const tools = new Set();
    let inside = false;
    for (const line of parts) {
      if (line === "tools:") inside = true;
      else if (inside && line.startsWith("  - ")) tools.add(line.slice(4));
      else if (inside) break;
    }
    assert.deepEqual([...tools].sort(), ["view_file", "write_to_file", "replace_file_content", "run_command", "grep_search", "find_by_name", "list_dir", "read_url_content", "search_web"].sort());
    for (const absent of ["command_status", "send_command_input", "multi_replace_file_content"]) assert.ok(!tools.has(absent), absent);

    // One group of hooks: before every tool and before every model call, each running the command file by its path in the folder the start was given.
    // The mode takes nothing from the hook after a tool, so none is registered.
    const hooks = JSON.parse(await rig.written("/.agents/hooks.json"));
    assert.equal(Object.keys(hooks).length, 1);
    const group = Object.values(hooks)[0];
    assert.equal(Object.keys(group).length, 2);
    assert.ok(!("PostToolUse" in group));
    assert.equal(group.PreToolUse.length, 1);
    assert.equal(group.PreToolUse[0].matcher, "*");
    const beforeToolHook = group.PreToolUse[0].hooks[0];
    assert.equal(beforeToolHook.type, "command");
    assert.ok(beforeToolHook.timeout > 0);
    assert.equal(group.PreInvocation[0].type, "command");
    assert.ok(group.PreInvocation[0].timeout > 0);

    // The command file holds the relay's line as the host quoted it for the shell and the moment's word the hook command passes (its first argument),
    // and nothing the prompt could reach.
    const commandFile = await rig.written("/bvn_hook.cmd");
    assert.ok(commandFile.startsWith("@") && commandFile.includes(" %1\r\n@if %errorlevel% equ 0"), commandFile);
    assert.ok(has(commandFile, "bvn_relay"), commandFile);
    assert.ok(!has(commandFile, "reply with the word ready"));
  }));

// A call that names no model sends none: the CLI picks its own.
test("AgyCli.ServedStartArgsACallWithNoModelSendsNone", () =>
  withText({}, async (rig) => {
    rig.send({ model: "" });
    const child = await rig.child(0);
    assert.ok(!child.argv.includes("--model"));
    assert.ok(!child.argv.includes("--effort"));
    assert.deepEqual(child.argv, textArgs(""));
  }));

// The effort is written into the model's id, so an effort asked for is no flag: the start names the id of that effort.
test("AgyCli.ServedStartArgsAnEffortIsInTheModelId", () =>
  withText({}, async (rig) => {
    rig.send({ effort: "high" });
    const child = await rig.child(0);
    assert.deepEqual(child.argv, textArgs("gemini-4-hydrogen-high"));
    assert.ok(!child.argv.includes("--effort"));
  }));

// A start with no hook line is not a start: the CLI's tools would run with nothing in front of them. The relay's program sits at a path the command
// interpreter cannot quote, so the relay gives no line, and nothing is started.
test("AgyCli.AStartWithNoHookLineIsRefused", () =>
  withText({ relayImage: "/opt/bvn%PATH%/bvn_relay" }, async (rig) => {
    const call = rig.send();
    await call.awaitDone();
    assert.notEqual(call.error(), "", "a start with an empty hook line was accepted");
    assert.ok(has(call.error(), "hook"), call.error());
    assert.equal(rig.spawnedAll.length, 0, "a process was started with nothing in front of its tools");
  }));

// ---- the reader ------------------------------------------------------------------------------------------------------------------------

/** The usage events of the lines @p lines (each a JSON text), read one after the other with the state carried. */
const usagesOf = (lines) => vendor(`const lines = ${JSON.stringify(lines)};
const got = [];
let state = {};
for (const line of lines) {
  const read = v.cliLine({ line, state });
  state = read.state;
  for (const e of read.events) if (e.name === "usage") got.push(e);
}
globalThis.bvnCase = JSON.stringify(got);
`);
// A result's usage is the running total of the conversation, so a second result in one conversation gives the difference from the first: each turn's
// usage event holds that turn's own figures. The call a library makes of the first turn shows that turn's figures in the usage it records.
test("AgyCli.UsageIsTheTurnsOwn", async () => {
  // The recorded two-turn conversation: the results report 15,809 and then 23,926 input tokens in all, and 88 then 94 output tokens in all.
  const usages = named(await events("text_turns.ndjson"), "usage");
  assert.equal(usages.length, 2);
  assert.deepEqual([usages[0].input, usages[0].output, usages[0].cached], [15809, 88, 0]);
  assert.deepEqual([usages[1].input, usages[1].output, usages[1].cached], [23926 - 15809, 94 - 88, 0]);
  // The CLI reports no cost, so none is claimed.
  assert.ok(!(usages[0].cost_usd !== undefined && usages[0].cost_usd !== null));
  // A conversation's first result is its own total.
  const first = named(await events("text_ready.ndjson"), "usage");
  assert.equal(first.length, 1);
  assert.equal(first[0].input, 9078);
  assert.equal(first[0].output, 1);
  // The cache reads count as cached and inside the input figure, and a total that stays put gives a turn of nothing, not a negative one.
  const same = JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "ok", usage: { input_tokens: 1000, output_tokens: 10, cache_read_tokens: 400, total_tokens: 1010 } } });
  const twice = await usagesOf([same, same]);
  assert.equal(twice.length, 2);
  assert.deepEqual([twice[0].input, twice[0].cached], [1400, 400]);
  assert.deepEqual([twice[1].input, twice[1].output, twice[1].cached], [0, 0, 0]);
  // What the library shows of a call: the one turn's figures, once.
  await withText({}, async (rig) => {
    const call = rig.send({ agent: "text-agent" });
    const child = await rig.child(0);
    await playTextStream(rig, child, recordedLines("text_ready.ndjson"), recordedObjects("text_hooks.ndjson"));
    child.exit(0);
    await call.awaitDone();
    assert.ok(!call.error(), call.error());
    assert.equal(call.result().prompt_tokens, 9078);
    assert.equal(call.result().completion_tokens, 1);
  });
});

// The mode is served from a session folder that sits in no repository: inside one the CLI reads the repository's instruction files into the model's
// context, so the mode says it must start outside, and the recorded run from such a folder was given none.
test("AgyCli.InsideARepositoryRefused", async () => {
  const modes = pluginFacts().modes;
  for (const name of ["text", "server", "conversation"]) assert.equal(modes[name].outside_repository, true, name);
  // The command file is run by the shell that reads backslash paths, so the host quotes the hook line for it.
  assert.deepEqual(modes.text.hook_shell, { windows: "cmd", posix: "posix_sh" });
  let reply = "";
  for (const line of recordedJson("text.ndjson")) if (line.event === "result") reply = String(line.result.response ?? "");
  const heading = "Instruction files, rules, AGENTS.md, or GEMINI.md text in context";
  const at = reply.indexOf(heading);
  assert.notEqual(at, -1, "the recorded reply does not answer the instruction-file question");
  assert.notEqual(reply.indexOf("none", at + heading.length), -1);
  // The refusal itself: each mode that says so is refused a start in a folder inside a repository, in words that name the setting that fixes it.
  for (const edit of [textModeOnly, undefined]) {
    await withLoop({ edit }, async (rig) => {
      rig.engine.folderSeed("mem:/sessions/.git", "gitdir: elsewhere");
      const call = rig.send();
      await call.awaitDone();
      assert.ok(has(call.error(), "sits inside a repository"), call.error());
      assert.equal(rig.spawnedAll.length, 0, "a process was started inside a repository");
    });
  }
});

// ---- the tool table -----------------------------------------------------------------------------------------------------------------

