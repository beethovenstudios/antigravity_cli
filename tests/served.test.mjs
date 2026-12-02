// The hook's calls of the Antigravity plugin as the serve exit decides them: each recorded hook input becomes the call the serve handler is asked
// to serve, with its own tool and arguments, and each verdict becomes the answer the CLI's hook contract reads; the moment word the hook command
// passes, the folders and files of a start, and the context a hook before a model call carries.
// SPDX-License-Identifier: Apache-2.0
//
// The serve handler's own decisions (what it stages, how it words a refusal) are the host's; here the case plays the handler through the serve exit
// and judges what the plugin sent it and what it printed to the CLI's hook from the verdict.

import { test } from "node:test";
import assert from "node:assert/strict";

import { pluginFacts, runVendor, withAgy as withVendor } from "./harness.mjs";
import { textModeOnly } from "./rig.mjs";
import { findHook, l2Hook, nameTheSession, playTextStream, recordedLines, recordedObjects, withLoop } from "./loopback.mjs";

const has = (whole, part) => String(whole).includes(part);
const withText = (options, body) => withLoop({ ...options, edit: textModeOnly }, body);
const vendor = (source) => { let out; return withVendor({}, async ({ engine }) => { out = await runVendor(engine, `import * as hostFacts from "plugin:cli_host/lib/facts.js";
hostFacts.bindVendor(v);
${source}`); }).then(() => out); };
const refusedWith = (reason) => ({ allow: false, reason, answer: "" });
const allowedWith = (args, rewriteKey) => ({ allow: true, args, rewrite_key: rewriteKey });
const STAGE = "/ram/stage/served";

/** The recorded hook input of the text mode for tool @p tool, the @p nth of them. */
const recordedHook = (tool, nth = 0) => findHook(recordedObjects("text_hooks.ndjson"), "pre_tool", tool, nth);
/** A hook input before the tool @p tool with arguments @p args, a step and a conversation. */
const beforeTool = (tool, args, step = 5, conversation = "") => ({ toolCall: { name: tool, args }, stepIdx: step, ...(conversation === "" ? {} : { conversationId: conversation }) });
/** Whether the hook that failed closed printed: a blocking exit code and no decision. */
const failedClosed = (printed) => printed.exit_code !== 0 && (printed.body?.decision ?? "") === "";
const injectedBy = (printed) => (Array.isArray(printed.body?.injectSteps) && printed.body.injectSteps.length > 0 ? String(printed.body.injectSteps[0].ephemeralMessage ?? "") : "");
/** What a hook sent to the text mode's rig gives: the recorded @p input with the session named, at @p moment; { printed, served } (the serve frame it raised, if any). */
async function hookIn(rig, input, moment = "pre_tool") {
  const before = rig.handler.serves.length;
  const printed = await rig.hookPrint(moment, nameTheSession(input, await rig.textDir()));
  return { printed, served: rig.handler.serves.length > before ? rig.handler.serves[before] : undefined };
}
const startText = async (rig, spec = {}) => { rig.send({ agent: "text-agent", ...spec }); await rig.child(0); await rig.settle(); };

// ---- each tool the text mode serves, on a rig of its own --------------------------------------------------------------------------------

// Each recorded hook input becomes the call Beethoven's own tool serves, with its own arguments, and each decision becomes the answer the CLI's hook
// contract reads: a read, a window, an edit, a write, a command, a listing, the two searches and a fetch, and a refusal of the agent told to the model
// as the reason of a denied call. Every tool is a case of its own, on a rig of its own.
const toolNames = {
  "view_file": "Tools/AgyServedTool.ServedHookAnswers/view_file",
  "view_file with a window": "Tools/AgyServedTool.ServedHookAnswers/view_file_with_a_window",
  "replace_file_content": "Tools/AgyServedTool.ServedHookAnswers/replace_file_content",
  "write_to_file": "Tools/AgyServedTool.ServedHookAnswers/write_to_file",
  "run_command": "Tools/AgyServedTool.ServedHookAnswers/run_command",
  "list_dir": "Tools/AgyServedTool.ServedHookAnswers/list_dir",
  "grep_search": "Tools/AgyServedTool.ServedHookAnswers/grep_search",
  "find_by_name": "Tools/AgyServedTool.ServedHookAnswers/find_by_name",
  "read_url_content": "Tools/AgyServedTool.ServedHookAnswers/read_url_content",
  "an edit the agent tells to read again": "Tools/AgyServedTool.ServedHookAnswers/an_edit_the_owner_tells_to_read_again",
  "a refused read": "Tools/AgyServedTool.ServedHookAnswers/a_refused_read",
};
const tools = {
  async view_file(rig) {
    rig.handler.verdict = allowedWith({ AbsolutePath: `${STAGE}/notes.txt` }, "AbsolutePath");
    const { printed, served } = await hookIn(rig, recordedHook("view_file"));
    assert.equal(printed.exit_code, 0, printed.out);
    assert.equal(printed.body.decision, "allow", printed.out);
    assert.ok(served, "the read was not served");
    assert.equal(served.served_tool, "read_file");
    assert.ok(String(served.args.path).endsWith("notes.txt"), JSON.stringify(served.args));
    assert.equal(served.args.from ?? "", "");
    assert.equal(served.vendor_tool, "view_file");
    assert.equal(served.caller, "", "the hook input names no agent, so the call is the process's own");
    assert.equal(printed.body.overwrite.AbsolutePath, `${STAGE}/notes.txt`);
    assert.equal(Object.keys(printed.body.overwrite).length, 1, "the answer changes more than the one argument the native tool must run on");
  },
  async "view_file with a window"(rig) {
    const windowed = structuredClone(recordedHook("view_file"));
    windowed.toolCall.args.StartLine = 10;
    windowed.toolCall.args.EndLine = 20;
    const { printed, served } = await hookIn(rig, windowed);
    assert.equal(printed.body.decision, "allow");
    // The window the plugin names is read from the plugin's own reading of the hook, and the host's read stays the whole file.
    assert.ok(served);
    assert.equal(served.served_tool, "read_file");
    assert.ok(String(served.args.path).endsWith("notes.txt"));
    assert.equal(String(served.args.from), "10");
    assert.equal(String(served.args.to), "20");
  },
  async replace_file_content(rig) {
    assert.equal((await hookIn(rig, recordedHook("view_file"))).printed.body.decision, "allow", "the file to edit could not be read first");
    rig.handler.verdict = allowedWith({ TargetFile: `${STAGE}/notes.txt` }, "TargetFile");
    const { printed, served } = await hookIn(rig, recordedHook("replace_file_content"));
    assert.equal(printed.body.decision, "allow", printed.out);
    assert.ok(served, "the edit was not served");
    assert.equal(served.served_tool, "replace_text");
    assert.ok(String(served.args.path).endsWith("notes.txt"));
    assert.equal(served.args.old, "line one");
    assert.equal(served.args.new, "line ONE");
    assert.equal(String(served.args.all), "false");
    assert.equal(printed.body.overwrite.TargetFile, `${STAGE}/notes.txt`);
  },
  async write_to_file(rig) {
    rig.handler.verdict = allowedWith({ TargetFile: `${STAGE}/new.txt` }, "TargetFile");
    const { printed, served } = await hookIn(rig, recordedHook("write_to_file"));
    assert.equal(printed.body.decision, "allow", printed.out);
    assert.ok(served, "the write was not served");
    assert.equal(served.served_tool, "create_file");
    assert.ok(String(served.args.path).endsWith("new.txt"));
    assert.equal(served.args.text, "fresh file\n");
    assert.equal(printed.body.overwrite.TargetFile, `${STAGE}/new.txt`);
  },
  async run_command(rig) {
    const line = "@bvn_relay run --conf bvn_relay.json TICKET";
    rig.handler.verdict = allowedWith({ CommandLine: line }, "CommandLine");
    const { printed, served } = await hookIn(rig, recordedHook("run_command"));
    assert.equal(printed.body.decision, "allow", printed.out);
    assert.equal(served.served_tool, "run");
    assert.equal(served.form, "command");
    // The command runs on the relay's line, never on the model's own, in the foreground and to its end.
    assert.equal(printed.body.overwrite.CommandLine, line);
    assert.ok(!has(printed.body.overwrite.CommandLine, "echo step five"));
    assert.equal(printed.body.overwrite.IsDaemon, false);
    assert.ok(printed.body.overwrite.WaitMsBeforeAsync >= 60000);
    assert.equal(served.args.line, "echo step five");
  },
  async list_dir(rig) {
    rig.handler.verdict = allowedWith({ DirectoryPath: `${STAGE}/project.search/src` }, "DirectoryPath");
    const { printed, served } = await hookIn(rig, recordedHook("list_dir"));
    assert.equal(printed.body.decision, "allow", printed.out);
    assert.ok(served, "the listing was not served");
    assert.equal(served.served_tool, "list_files");
    assert.ok(String(served.args.path).endsWith("src"), JSON.stringify(served.args));
    assert.equal(served.args.pattern ?? "", "");
    assert.ok(has(printed.body.overwrite.DirectoryPath, "/project.search"), printed.out);
  },
  async grep_search(rig) {
    rig.handler.verdict = allowedWith({ SearchPath: `${STAGE}/project.search/src` }, "SearchPath");
    const { printed, served } = await hookIn(rig, recordedHook("grep_search"));
    assert.equal(printed.body.decision, "allow", printed.out);
    assert.ok(served, "the search was not served");
    assert.equal(served.served_tool, "search");
    assert.equal(served.args.text, "needle");
    assert.ok(String(served.args.path).endsWith("src"));
    assert.equal(served.args.glob ?? "", "");
    assert.equal(String(served.args.regex), "false");
    assert.ok(has(printed.body.overwrite.SearchPath, "/project.search"), printed.out);
  },
  async find_by_name(rig) {
    rig.handler.verdict = allowedWith({ SearchDirectory: `${STAGE}/project.search/src` }, "SearchDirectory");
    const { printed, served } = await hookIn(rig, recordedHook("find_by_name"));
    assert.equal(printed.body.decision, "allow", printed.out);
    assert.ok(served, "the search by name was not served");
    assert.equal(served.served_tool, "list_files");
    assert.ok(String(served.args.path).endsWith("src"));
    assert.equal(served.args.pattern, "*.txt");
    assert.ok(has(printed.body.overwrite.SearchDirectory, "/project.search"), printed.out);
  },
  async read_url_content(rig) {
    rig.handler.verdict = refusedWith("[serve.answer] done");
    const { printed, served } = await hookIn(rig, recordedHook("read_url_content"));
    // The web is answered, never rewritten: the url is the input, and Beethoven's own result is the reason of the refused call, which reaches the model
    // whole.
    assert.ok(served, "the fetch was not served");
    assert.equal(served.served_tool, "web");
    assert.equal(served.args.url, "https://example.com/harbour");
    assert.equal(printed.body.decision, "deny", printed.out);
    assert.ok(has(printed.body.reason, "[serve.answer]"), printed.out);
    assert.ok(has(printed.body.reason, "done"), printed.out);
    assert.ok(!("overwrite" in printed.body));
  },
  async "an edit the agent tells to read again"(rig) {
    assert.equal((await hookIn(rig, recordedHook("view_file"))).printed.body.decision, "allow");
    rig.handler.verdict = refusedWith("[serve.read_again]");
    const { printed } = await hookIn(rig, recordedHook("replace_file_content"));
    assert.equal(printed.exit_code, 0, printed.out);
    assert.equal(printed.body.decision, "deny", printed.out);
    assert.equal(printed.body.reason, "[serve.read_again]", printed.out);
    assert.ok(!("overwrite" in printed.body), "a refusal carries no rewrite");
  },
  async "a refused read"(rig) {
    rig.handler.verdict = refusedWith("[serve.denied] view_file is not offered");
    const { printed } = await hookIn(rig, recordedHook("view_file"));
    assert.equal(printed.exit_code, 0, printed.out);
    assert.equal(printed.body.decision, "deny", printed.out);
    assert.ok(has(printed.body.reason, "[serve.denied]"), printed.out);
  },
};
for (const [name, check] of Object.entries(tools)) {
  test(toolNames[name], () => withText({}, async (rig) => { await startText(rig); await check(rig); }));
}

// A served command waits as long as Beethoven lets the call run, through the host's own hook: the limit of the call is in the state the plugin's start
// left, and the host reads and answers every hook with that state. One rig for each limit.
test("AgyServed.AServedCommandWaitsAsLongAsTheCallMayRun", async () => {
  for (const limit of [120, 45]) {
    await withText({ librarySettings: { cli_host: { call_timeout_s: limit } } }, async (rig) => {
      await startText(rig);
      rig.handler.verdict = allowedWith({ CommandLine: "relay line" }, "CommandLine");
      const printed = await rig.hookPrint("pre_tool", beforeTool("run_command", { CommandLine: "echo hi", Cwd: "", IsDaemon: true, WaitMsBeforeAsync: 0 }));
      assert.equal(printed.body.decision, "allow", printed.out);
      assert.ok("overwrite" in printed.body, printed.out);
      assert.equal(printed.body.overwrite.WaitMsBeforeAsync, limit * 1000, "the command was left with the wait the model chose, and the CLI sends it to the background");
      assert.equal(printed.body.overwrite.IsDaemon, false);
    });
  }
});

// Through the host, the word the relay carries is the moment of the hook: a hook with no word, with an unknown word, or whose members disagree with its
// word prints no decision and fails closed; a hook that agrees is answered.
test("AgyServed.TheWordTheRelayCarriesDecidesTheMoment", () =>
  withText({}, async (rig) => {
    await startText(rig);
    const command = beforeTool("run_command", { CommandLine: "echo hi", Cwd: "", IsDaemon: true });
    const agreed = await rig.hookPrint("pre_tool", command);
    assert.equal(agreed.exit_code, 0, agreed.out);
    assert.equal(agreed.body.decision, "allow", agreed.out);
    const context = await rig.hookPrint("pre_model", { invocationNum: 1 });
    assert.equal(context.exit_code, 0, context.out);
    assert.deepEqual(context.body, {}, "no context is held, so the answer changes nothing");
    const after = { ...command, error: "" };
    assert.ok(failedClosed(await rig.hookPrint("", command)), "a hook with no word was decided");
    assert.ok(failedClosed(await rig.hookPrint("between_tools", command)), "a hook with an unknown word was decided");
    assert.ok(failedClosed(await rig.hookPrint("pre_tool", after)), "a before-tool word on an after-tool input was decided");
    assert.ok(failedClosed(await rig.hookPrint("post_tool", after)), "the hook after a tool was answered");
    assert.ok(failedClosed(await rig.hookPrint("post_tool", command)), "an after-tool word on any input was decided");
  }));

// A call to another MCP server of the user's is refused by the host that runs none, through the host's own decision.
test("AgyServed.ACallToAnotherMcpServerIsDenied", () =>
  withText({}, async (rig) => {
    await startText(rig);
    rig.handler.verdict = (frame) => (frame.mcp_server === "bvn" ? { allow: true } : refusedWith("[serve.denied] another server"));
    const printed = await rig.hookPrint("pre_tool", beforeTool("call_mcp_tool", { ServerName: "some-other-server", ToolName: "list_things" }));
    assert.equal(rig.handler.serves[0].mcp_server, "some-other-server");
    assert.equal(printed.body.decision, "deny", printed.out);
  }));

// The hook command passes a word for the moment it is run at, one word per event the mode uses (before a tool, before a model call), and the command
// file hands it on to the relay; the moment is never guessed from which members the input has.
test("AgyServed.EachHookCommandPassesTheWordOfItsMoment", () =>
  withText({}, async (rig) => {
    await startText(rig);
    const hooksText = await rig.written("/.agents/hooks.json");
    const commandFile = await rig.written("/bvn_hook.cmd");
    assert.ok(hooksText && commandFile);
    const hooks = JSON.parse(hooksText);
    assert.equal(Object.keys(hooks).length, 1, hooksText);
    const command = (event) => { const group = Object.values(hooks)[0]; const entry = group[event][0]; return String((entry.hooks ? entry.hooks[0] : entry).command); };
    assert.ok(command("PreToolUse").endsWith("bvn_hook.cmd pre_tool"), command("PreToolUse"));
    assert.ok(command("PreInvocation").endsWith("bvn_hook.cmd pre_model"), command("PreInvocation"));
    // The mode takes nothing from the hook after a tool, so no process is started for it.
    assert.equal(Object.keys(Object.values(hooks)[0]).length, 2, "a hook is registered for a moment the mode does not use");
    assert.ok(!("PostToolUse" in Object.values(hooks)[0]));
    // The command file passes its first argument to the relay after the relay's own words.
    assert.ok(commandFile.startsWith("@") && commandFile.endsWith(" %1\r\n"), commandFile);
    assert.ok(has(commandFile, "bvn_relay"), commandFile);
  }));

// The plugin reads a hook input as the moment it is told, and refuses an input whose members disagree with it or that names none: a refused hook fails
// closed, while a guess that answers {} lets the tool run on the model's arguments.
test("AgyServed.AHookInputIsReadAsTheMomentItIsTold", async () => {
  const read = await vendor(`
const args = { AbsolutePath: "C:\\\\x\\\\notes.txt" };
const before = { toolCall: { name: "view_file", args }, stepIdx: 5 };
const after = Object.assign({}, before, { error: "" });
const invocation = { invocationNum: 1 };
const hookOf = (moment, input) => {
  const told = Object.assign({}, input);
  if (moment !== "") told.hook_moment = moment;
  const made = v.cliHook({ input: told, state: {} });
  return made.call === null || made.call === undefined ? null : made.call.hook;
};
globalThis.bvnCase = JSON.stringify({
  tool: hookOf("pre_tool", before), context: hookOf("pre_model", invocation),
  noWordTool: hookOf("", before), noWordContext: hookOf("", invocation),
  toolOnAfter: hookOf("pre_tool", after), toolOnInvocation: hookOf("pre_tool", invocation),
  postOnAfter: hookOf("post_tool", after), postOnBefore: hookOf("post_tool", before),
  modelOnBefore: hookOf("pre_model", before), modelOnAfter: hookOf("pre_model", after),
  unknown: hookOf("between_tools", before) });
`);
  assert.equal(read.tool, "tool");
  assert.equal(read.context, "context");
  for (const refused of ["noWordTool", "noWordContext", "toolOnAfter", "toolOnInvocation", "postOnAfter", "postOnBefore", "modelOnBefore", "modelOnAfter", "unknown"]) {
    assert.equal(read[refused], null, `${refused} was read as ${JSON.stringify(read[refused])}`);
  }
});

// The tools that list or read the resources of an MCP server name the server in their arguments, as the tool that calls one does, so a call to
// Beethoven's own server can be told from a call to another.
test("AgyServed.TheResourceToolsNameTheirServer", async () => {
  const read = await vendor(`const facts = ${JSON.stringify(pluginFacts())};
const out = {};
for (const tool of ["list_resources", "read_resource"]) {
  const made = v.cliHook({ input: { hook_moment: "pre_tool", toolCall: { name: tool, args: { ServerName: "the-server", Uri: "x://y" } }, stepIdx: 5 }, state: {}, facts });
  out[tool] = made.call.mcp_server;
}
globalThis.bvnCase = JSON.stringify(out);
`);
  assert.equal(read.list_resources, "the-server");
  assert.equal(read.read_resource, "the-server");
});

// An edit that replaces every occurrence inside a line range would, served as the whole file, change lines the range leaves out: the project would
// differ from the stage the model sees. It is refused; an edit that replaces one occurrence, or every one with no range, is served as asked.
test("AgyServed.AMultiReplaceInARangeIsRefused", async () => {
  const read = await vendor(`const facts = ${JSON.stringify(pluginFacts())};
const edit = (all, ranged) => {
  const args = { TargetFile: "C:\\\\x\\\\notes.txt", TargetContent: "foo", ReplacementContent: "bar", AllowMultiple: all };
  if (ranged) { args.StartLine = 1; args.EndLine = 10; }
  return v.cliHook({ input: { hook_moment: "pre_tool", toolCall: { name: "replace_file_content", args }, stepIdx: 5 }, state: {}, facts }).call;
};
const rangedAll = edit(true, true), wholeAll = edit(true, false), rangedOne = edit(false, true);
globalThis.bvnCase = JSON.stringify({
  rangedAll: rangedAll.refusal || "", wholeAll: wholeAll.refusal || "", wholeAllFlag: wholeAll.served_args.all,
  rangedOne: rangedOne.refusal || "", rangedOneFlag: rangedOne.served_args.all });
`);
  assert.equal(read.rangedAll, "serve.denied", "every occurrence inside a range was served on the whole file");
  assert.equal(read.wholeAll, "");
  assert.equal(read.wholeAllFlag, true);
  assert.equal(read.rangedOne, "");
  assert.equal(read.rangedOneFlag, false);
});

// The CLI loads its hooks from the folder it is started in, so the hook command in the file names the command file by the folder the start was given,
// which is where the library writes it.
test("AgyServed.TheHookCommandNamesTheFileInTheWorkingDirectory", () =>
  withText({}, async (rig) => {
    await startText(rig);
    const hooks = JSON.parse(await rig.written("/.agents/hooks.json"));
    const dir = await rig.textDir();
    const group = Object.values(hooks)[0];
    const command = String((group.PreToolUse[0].hooks ? group.PreToolUse[0].hooks[0] : group.PreToolUse[0]).command);
    assert.equal(command, `${dir.replaceAll("/", "\\")}\\bvn_hook.cmd pre_tool`);
    assert.notEqual(await rig.file(`${dir}/bvn_hook.cmd`), undefined, "the command file is not where the hook names it");
  }));

// Every file the start writes beside the CLI's working folder sits below one of the CLI's settings folders, which is where a served start puts files for
// the folder the CLI starts in; the one file the hooks run is at the top of the folder the start was given, not beside the stage.
test("AgyServed.EveryStartFileSitsInASettingsFolder", () =>
  withText({}, async (rig) => {
    const folders = pluginFacts().settings_folders ?? [];
    assert.ok(folders.length > 0);
    await startText(rig);
    assert.equal(rig.opens.length, 1);
    const stage = `/ram/stage/${rig.opens[0].key}/project/`;
    let below = 0;
    for (const path of (await rig.engine.folderLog()).writes) {
      if (!path.startsWith(stage)) continue;
      below += 1;
      const relative = path.slice(stage.length);
      assert.ok(folders.includes(relative.split("/")[0]), `${path} is not below a settings folder, so it stays beside the stage`);
    }
    assert.ok(below >= 2, "the start wrote no file for the folder the CLI starts in");
    assert.equal(await rig.file(`${stage}bvn_hook.cmd`), undefined, "the command file sits beside the stage, not in the start's folder");
    assert.notEqual(await rig.file(`${await rig.textDir()}/bvn_hook.cmd`), undefined);
  }));

// Another MCP server the user configured for the CLI reaches every session of it, and its calls go through the CLI's one tool for MCP calls: the host,
// which runs no server of the user's, refuses it, and the stream shows the call and its end: the call ended in the CLI's error, which is the tool's
// failure and not a failure of the run.
test("AgyServed.OtherMcpServersRefused", () =>
  withText({}, async (rig) => {
    rig.handler.verdict = (frame) => (frame.mcp_server === "bvn" ? { allow: true } : refusedWith("[serve.denied] no other server"));
    const call = rig.send({ agent: "text-agent" });
    const child = await rig.child(0);
    const answers = await playTextStream(rig, child, recordedLines("text_mcp.ndjson"), []);
    assert.equal(answers.length, 1, "the stream shows one call and it was decided once");
    assert.equal(answers[0].body.decision, "deny", answers[0].out);
    assert.ok(String(answers[0].body.reason ?? "") !== "");
    child.exit(0);
    // The refusal reaches the model as the reason of a denied call, and the call ended well: the CLI's error is the tool's failure, not the run's.
    await call.awaitDone();
    assert.ok(!call.error(), call.error());
    assert.equal(rig.handler.serves.filter((frame) => frame.served_tool === "read_file").length, 0);
  }));

// The hook before a model call answers with one ephemeral message holding the turn's context: the CLI shows it to the model on that call only, and it
// fires before every call of the turn, so the context reaches the call after a tool too.
test("AgyServed.PreInvocationCarriesTheContext", () =>
  withText({}, async (rig) => {
    await startText(rig, { segments: [{ id: "memory:note:courier:1", type: "Memory", text: "Context note from Beethoven: the courier's name is Marisol Quent." }] });
    const invocation = findHook(recordedObjects("text_hooks.ndjson"), "pre_model", "");
    assert.ok(invocation);
    const { printed } = await hookIn(rig, invocation, "pre_model");
    assert.equal(printed.exit_code, 0, printed.out);
    const steps = printed.body.injectSteps;
    assert.equal(steps.length, 1, printed.out);
    assert.ok(has(steps[0].ephemeralMessage, "Marisol Quent"), printed.out);
  }));

// ---- the loopback mode's hooks: a conversation is a call, and the hooks that name it are the call's own ----------------------------------------------

/** Opens one conversation on the rig, UUID-02, for a call whose agent is tagged "A". */
async function openOneConversation(rig, spec = {}) {
  rig.srv.giveIds(["UUID-02"]);
  await rig.sendAndOpen({ agent: "A", ...spec }, 1);
}

// Each hook is read as the moment its command passed: the word of the hook command is told to the plugin as the input's hook_moment, and a moment the
// CLI's own input claims for itself is dropped. A tool input under the word of the hook before a model call, and a before-model input under the tool
// word, fail closed, whatever the input says of itself.
test("AgyServed.EachHookIsReadAsTheMomentItsCommandPassed", () =>
  withLoop({}, async (rig) => {
    await openOneConversation(rig);
    const tool = l2Hook("UUID-02", "pre_tool", "view_file");
    const invocation = l2Hook("UUID-02", "pre_invocation");
    assert.ok(tool && invocation, "no recorded hook of UUID-02");
    const served = await rig.hookPrint("pre_tool", tool);
    assert.equal(served.exit_code, 0, served.out);
    await rig.engine.changed(() => rig.handler.serves.length >= 1, "the hook under its own word to be decided");
    const context = await rig.hookPrint("pre_model", invocation);
    assert.equal(context.exit_code, 0, context.out);
    assert.ok(context.body && typeof context.body === "object");
    assert.ok(failedClosed(await rig.hookPrint("pre_model", tool)), "a tool input was read as the hook before a model call");
    assert.ok(failedClosed(await rig.hookPrint("pre_tool", invocation)), "an input of the hook before a model call was read as a tool's");
    assert.ok(failedClosed(await rig.hookPrint("pre_model", { ...tool, hook_moment: "pre_tool" })), "the CLI's own hook_moment beat the word the hook command passed");
    assert.equal(rig.handler.serves.length, 1, "a hook read under the wrong word reached the serve handler");
  }));

// A hook the plugin reads as no call fails closed as the relay itself does: with the facts' own fail answer (a blocking exit code and nothing
// printed), never the plugin's own words for a refusal, and nothing is asked of the serve handler. A hook with no word and a hook with a word no
// moment has are both such hooks.
test("AgyServed.AHookWithNoWordOrAWrongWordFailsClosed", () =>
  withLoop({}, async (rig) => {
    const fail = pluginFacts().mcp.hook_fail;
    await openOneConversation(rig);
    const tool = l2Hook("UUID-02", "pre_tool", "view_file");
    assert.ok(tool);
    for (const word of ["", "between_tools", "post_tool", "pre_invocation"]) {
      const printed = await rig.hookPrint(word, tool);
      assert.equal(printed.exit_code, fail.exit_code ?? 0, word);
      assert.equal(printed.out, fail.stdout ?? "", word);
    }
    assert.equal(rig.handler.serves.length, 0, "a hook read as no call was asked of the serve handler");
  }));

// The context hook the CLI fires in a conversation names that conversation; it is answered with the context of the call that conversation was opened
// for, and never with the other's. Two conversations ride the one process.
test("AgyServed.AConversationsContextReachesOnlyItsOwnModelCalls", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02", "UUID-08"]);
    await rig.sendAndOpen({ agent: "A", route: "route_a", segments: [{ id: "memory:note:a:1", type: "Memory", text: "A-NOTE" }] }, 1);
    await rig.sendAndOpen({ agent: "B", route: "route_b", segments: [{ id: "memory:note:b:1", type: "Memory", text: "B-NOTE" }] }, 2);
    const forA = l2Hook("UUID-02", "pre_invocation");
    const forB = l2Hook("UUID-08", "pre_invocation");
    assert.ok(forA && forB, "no recorded hook before a model call");
    const aSaid = injectedBy(await rig.hookPrint("pre_model", forA));
    assert.ok(has(aSaid, "A-NOTE"), `the first conversation's context hook was not given its call's context: ${aSaid}`);
    assert.ok(!has(aSaid, "B-NOTE"), `the first conversation's context hook was given the other call's context: ${aSaid}`);
    const bSaid = injectedBy(await rig.hookPrint("pre_model", forB));
    assert.ok(has(bSaid, "B-NOTE"), `the second conversation's context hook was not given its call's context: ${bSaid}`);
    assert.ok(!has(bSaid, "A-NOTE"), `the second conversation's context hook was given the other call's context: ${bSaid}`);
  }));

// A call served for a conversation is served in the folder the conversation's call works in: a path the CLI names under that folder is the project's file
// of that name for that call's agent, and two conversations are served each in its own.
test("AgyServed.AConversationsReadIsServedInItsOwnFolder", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02", "UUID-08"]);
    await rig.sendAndOpen({ agent: "A", route: "route_a" }, 1);
    await rig.sendAndOpen({ agent: "B", route: "route_b" }, 2);
    const dirA = await rig.openDir(0);
    const dirB = await rig.openDir(1);
    assert.ok(dirA !== "" && dirB !== "");
    const readA = l2Hook("UUID-02", "pre_tool", "view_file");
    const readB = l2Hook("UUID-08", "pre_tool", "view_file");
    assert.ok(readA && readB, "no recorded read of either conversation");
    readA.toolCall.args.AbsolutePath = `${dirA}/fruit.txt`;
    readB.toolCall.args.AbsolutePath = `${dirB}/tree.txt`;
    assert.equal((await rig.hookPrint("pre_tool", readA)).body.decision, "allow");
    assert.equal((await rig.hookPrint("pre_tool", readB)).body.decision, "allow");
    const reads = rig.handler.serves.filter((frame) => frame.served_tool === "read_file");
    assert.equal(reads.length, 2);
    const servedA = reads.find((frame) => frame.agent_name === "A");
    const servedB = reads.find((frame) => frame.agent_name === "B");
    assert.ok(servedA, "the first conversation's read was not served to its call's agent");
    assert.ok(servedB, "the second conversation's read was not served to its call's agent");
    assert.ok(String(servedA.args.path).endsWith("fruit.txt"), JSON.stringify(servedA.args));
    assert.ok(String(servedB.args.path).endsWith("tree.txt"), JSON.stringify(servedB.args));
    assert.ok(!has(servedA.args.path, dirB) && !has(servedB.args.path, dirA));
    assert.notEqual(servedA.caller, servedB.caller, "two conversations were served as one caller");
  }));

// A call the plugin says is inert (the CLI's own task list, its waits) runs on the CLI's own input: the host allows it with no rewrite, and nothing is
// served.
test("AgyServed.AnInertCallRunsOnItsOwnInput", () =>
  withLoop({}, async (rig) => {
    await openOneConversation(rig);
    const printed = await rig.hookPrint("pre_tool", beforeTool("manage_task", {}, 7, "UUID-02"));
    assert.equal(printed.exit_code, 0, printed.out);
    assert.equal(printed.body.decision, "allow", printed.out);
    assert.ok(!("overwrite" in printed.body), "the answer rewrites the input of a call nothing serves");
    // The serve handler is asked about it as an inert call, which names no tool and serves nothing.
    for (const frame of rig.handler.serves) {
      assert.equal(frame.form, "inert", `an inert call was served as ${frame.form}`);
      assert.equal(frame.served_tool ?? "", "", `an inert call was served as the tool ${frame.served_tool}`);
    }
  }));

// A denied tool is told its own entry's tell, with the CLI's own name for the tool: the words the model reads name the refusal of that tool and not
// another's, and the tool.
test("AgyServed.ADeniedToolIsToldItsOwnTell", () =>
  withText({}, async (rig) => {
    await startText(rig);
    rig.handler.verdict = (frame) => refusedWith(`[${frame.refusal}] ${frame.vendor_tool} is not offered`);
    let step = 0;
    for (const [tool, tell] of [["send_command_input", "serve.no_background"], ["command_status", "serve.no_background"], ["sed_file", "serve.no_interactive"], ["invoke_subagent", "serve.denied"]]) {
      step += 1;
      const printed = await rig.hookPrint("pre_tool", beforeTool(tool, {}, 20 + step));
      const frame = rig.handler.serves.at(-1);
      assert.equal(frame.refusal, tell, tool);
      assert.equal(frame.vendor_tool, tool);
      assert.equal(printed.body.decision, "deny", printed.out);
      assert.ok(has(printed.body.reason, `[${tell}]`), `the refusal is not the tool's own tell: ${printed.body.reason}`);
      assert.ok(has(printed.body.reason, tool), `the refusal does not name the tool: ${printed.body.reason}`);
    }
    assert.equal(rig.handler.serves.filter((frame) => frame.served_tool === "read_file").length, 0);
  }));

// The served search takes one glob, so a search with several includes is refused with the host's tell; one include is served.
test("AgyServed.AGrepWithTwoIncludesIsRefused", () =>
  withText({}, async (rig) => {
    await startText(rig);
    rig.handler.verdict = (frame) => (frame.refusal !== "" ? refusedWith(`[${frame.refusal}] refused`) : { allow: true });
    const grep = structuredClone(recordedHook("grep_search"));
    grep.toolCall.args.Includes = ["*.md", "*.txt"];
    const two = await hookIn(rig, grep);
    assert.equal(two.printed.body.decision, "deny", two.printed.out);
    assert.ok(has(two.printed.body.reason, "[serve.denied]"), two.printed.out);
    assert.equal(two.served.refusal, "serve.denied");
    grep.toolCall.args.Includes = ["*.md"];
    grep.stepIdx = 99;
    const one = await hookIn(rig, grep);
    assert.equal(one.printed.body.decision, "allow");
    assert.equal(one.served.served_tool, "search");
    assert.equal(one.served.args.glob, "*.md");
  }));
