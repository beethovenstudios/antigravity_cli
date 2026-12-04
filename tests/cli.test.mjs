// The Antigravity plugin as it comes with Beethoven in files/plugins/antigravity_cli, run on the cli_host library: its manifest and facts, its
// table, account and routes, the starts of its modes, the tool table and the recordings it rests on.
// SPDX-License-Identifier: Apache-2.0
//
// Each case loads the plugin and the library into the engine's run mode (tests/rig.mjs).

import { test } from "node:test";
import assert from "node:assert/strict";

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { ID, manifest, pluginDir, pluginFacts, pluginJson, pluginText, runVendor, withAgy as withVendor } from "./harness.mjs";
import { fixtureText, recordedJson, sharedNames, textModeOnly, withAgy } from "./rig.mjs";
import { KPORT, at, eventsOf, findHook, headerOf, hookCommandOf, l2Hook, l2Turn, message, messageText, momentOf, playTextStream, recordedLines, recordedObjects, textAt, uriOf, withLoop } from "./loopback.mjs";

const has = (whole, part) => String(whole).includes(part);

/** Every language folder of the plugin's packs, each with what its web.json holds under the key (undefined: the key is missing). */
const packWords = (key) => readdirSync(join(pluginDir, "localization")).map((lang) => [lang, JSON.parse(readFileSync(join(pluginDir, "localization", lang, "web.json"), "utf8")).web?.[key]]);
const NOTICE_KEY = `web_${ID}__notice`;
const NAME_KEY = `web_${ID}__display_name`;
/** The English words of one key of the plugin's pack. */
const englishWords = (key) => packWords(key).find(([lang]) => lang === "en")[1];

// ---- the plugin on the library ----------------------------------------------------------------------------------------------------------

// The product plugin's folder loads on the library: it requires cli_host, its manifest grants what the library calls (the loopback to the language
// server its process runs, and no console, since the CLI has no login) and it starts and provides every slot a CLI on the library provides.
test("AgyCli.TheProductPluginStartsOnTheLibraryAndProvidesEverySlot", () =>
  withAgy({}, async ({ engine, vendor }) => {
    const info = manifest();
    assert.deepEqual(info.requires, ["cli_host"]);
    assert.equal(info.memory_mb, 64);
    assert.equal(info.entry, "main.js");
    for (const slot of ["llm_style", "route_source", "account"]) assert.ok(slot in info.provides, `antigravity_cli does not provide ${slot}`);
    assert.ok(!("outside_coordinator" in info.provides), "antigravity_cli still provides the retired slot");
    assert.deepEqual(info.provides.llm_style.styles, ["cli"]);
    for (const grant of ["process", "folder", "relay", "serve", "clock", "usage", "config", "prompts", "loopback", "locale"]) {
      assert.ok(grant in info.capabilities, `antigravity_cli is not granted ${grant}`);
    }
    assert.ok(!("console" in info.capabilities), "antigravity_cli has no use for the console grant");
    const process = info.capabilities.process;
    assert.deepEqual(process.programs, ["agy"]);
    assert.equal(process.max_live, 1);
    assert.equal(process.per, "plugin");
    assert.equal(info.capabilities.locale.prefix, "web_antigravity_cli__");
    assert.equal(vendor.started.id, ID, "the library or antigravity_cli did not load");
    assert.deepEqual(vendor.started.libraries, ["cli_host"]);
    assert.ok(Array.isArray((await engine.routes(5000)).body.routes), "antigravity_cli provides no route source");
    assert.equal(typeof (await engine.ask("account", "status", {})).body.login, "boolean", "antigravity_cli provides no account");
  }));

// The folder is the library's alone: it holds the vendor's files, and its entry is three lines that hand the library the vendor's translator.
test("AgyCli.ItRunsOnThePluginEngineAlone", () =>
  withAgy({}, async () => {
    for (const file of ["cli.json", "config.json", "main.js", "lib/vendor.js"]) assert.ok(pluginText(file) !== "", `antigravity_cli has no ${file}`);
    assert.equal(pluginText("main.js").split(/\r?\n/).filter((line) => line !== "").length, 3, "main.js is more than the three lines that hand over the vendor");
    const config = pluginJson("config.json");
    for (const setting of ["program", "models_on", "routes"]) assert.ok(setting in config, `config.json describes no ${setting}`);
    assert.ok(!("native_endpoints" in config), "the plugin brings no route with an address of its own to import");
    assert.deepEqual(config.routes.value, [], "the default routes list is not empty");
    const facts = pluginFacts();
    for (const gone of ["install", "route_address", "model_names", "keeps_session"]) assert.ok(!(gone in facts), `the facts still carry ${gone}`);
    assert.ok(!("capabilities" in facts), "the facts are the file's own, not a manifest");
  }));

// The table holds the thirteen models agy lists, in the order of the old manifest; the six Gemini ids start on and the Claude and GPT ids start off.
// Ticked models bring one route a name, from the first id of the name that is on.
test("AgyCli.ItsTableTicksItsGeminiModelsOnly", () =>
  withAgy({}, async (rig) => {
    const facts = pluginFacts();
    const ids = ["gemini-4-argon-low", "gemini-4-argon-medium", "gemini-4-argon-high", "gemini-3.8-flash-low", "gemini-3.8-flash-medium", "gemini-3.8-flash-high",
      "claude-opus-5-5-low", "claude-opus-5-5-medium", "claude-opus-5-5-high", "claude-sonnet-5-5-low", "claude-sonnet-5-5-medium", "claude-sonnet-5-5-high", "gpt-oss-120b-medium"];
    assert.deepEqual(facts.models.map((one) => one.id), ids);
    facts.models.forEach((one, at) => assert.equal(one.on === true, at < 6, `${one.id}: only the six Gemini ids start on`));
    assert.ok(!("model_names" in facts), "the table holds the names; a second list would hold each id twice");
    const routes = await rig.routes();
    assert.equal(routes.length, 2, "the six ticked ids bring one route a shared name");
    const expected = [["gemini-4-argon", "gemini-4-argon-low"], ["gemini-3.8-flash", "gemini-3.8-flash-low"]];
    for (const [name, model] of expected) {
      const route = routes.find((one) => one.model === model);
      assert.ok(route, `no route for ${model}`);
      assert.equal(route.register, name);
      assert.equal(route.shared_name, name);
      assert.equal(route.key, `plugin:antigravity_cli/${model}`);
    }
    for (const route of routes) {
      assert.equal(route.api_style, "cli");
      assert.ok(!route.base_url, `${route.key} names an address`);
      assert.ok(!route.offers_import, `${route.key} offers an import`);
      assert.equal(route.keeps_conversation, true, "a CLI whose one process carries a proven conversation mode keeps its conversations as sessions");
    }
  }));

// The plan table holds the six tiers the CLI's model data names in its recorded answer, in the order it lists them; every plan a model names is
// one of them.
test("AgyCli.ItsTableNamesTheTiersTheCliRecorded", () => {
  const text = JSON.stringify(JSON.parse(fixtureText("loopback_l4_two_models.json")));
  const at = text.indexOf('"allowedTiers":[');
  assert.notEqual(at, -1);
  const open = text.indexOf("[", at);
  const tiers = JSON.parse(text.slice(open, text.indexOf("]", open) + 1));
  assert.equal(tiers.length, 6);
  const facts = pluginFacts();
  assert.equal(facts.plans.length, tiers.length, "the plan table does not hold the six recorded tiers");
  const known = new Set();
  tiers.forEach((tier, at2) => {
    assert.equal(facts.plans[at2].id, tier);
    assert.ok(facts.plans[at2].name, tier);
    known.add(facts.plans[at2].id);
  });
  for (const model of facts.models) for (const plan of model.plans ?? []) assert.ok(known.has(plan), `${model.id} names a plan the table lacks`);
  return Promise.resolve();
});

// Every shared name the table gives is a name of the product's models.ini, and an id's name is that of the model it reaches without the effort suffix.
test("AgyCli.ItsModelNamesAreSharedNames", () =>
  withAgy({}, async ({ engine }) => {
    const names = sharedNames(engine.installedFile("config/models.ini"));
    assert.ok(names.size > 0, "no shared model name was read from the installed models.ini");
    const expected = {
      "gemini-4-argon-low": "gemini-4-argon", "gemini-4-argon-medium": "gemini-4-argon", "gemini-4-argon-high": "gemini-4-argon",
      "gemini-3.8-flash-low": "gemini-3.8-flash", "gemini-3.8-flash-medium": "gemini-3.8-flash", "gemini-3.8-flash-high": "gemini-3.8-flash",
      "claude-opus-5-5-low": "claude-opus-5.5", "claude-opus-5-5-medium": "claude-opus-5.5", "claude-opus-5-5-high": "claude-opus-5.5",
      "claude-sonnet-5-5-low": "claude-sonnet-5.5", "claude-sonnet-5-5-medium": "claude-sonnet-5.5", "claude-sonnet-5-5-high": "claude-sonnet-5.5",
      "gpt-oss-120b-medium": "gpt-oss-120b",
    };
    const given = Object.fromEntries(pluginFacts().models.map((one) => [one.id, one.name]));
    assert.deepEqual(given, expected);
    for (const [id, shared] of Object.entries(given)) assert.ok(names.has(shared), `${id} names '${shared}', which models.ini does not hold`);
  }));

// The account offers neither a login (the CLI has no login command; sign in once by hand), an install (no command for any platform), a refresh (no
// command lists its models) nor an import (no route is served at an address of the CLI's own); the panel shows the CLI's name and its notice.
test("AgyCli.ItsAccountOffersNeitherLoginNorInstallNorRefreshNorImport", () =>
  withAgy({ settings: { routes: [{ register: "mine", model: "gemini-3.8-flash-high", base_url: "http://127.0.0.1:1/v1" }] } }, async (rig) => {
    const facts = pluginFacts();
    for (const args of ["login_args", "status_args", "list_models_args", "usage_args"]) assert.deepEqual(facts[args] ?? [], [], `the facts name a command for ${args}`);
    const status = (await rig.engine.ask("account", "status", {})).body;
    assert.equal(status.login, false, "the account offers a login");
    assert.equal(status.install, false, "the account offers an install");
    assert.equal(status.refresh, false, "the account offers a refresh");
    assert.equal(status.display_name, NAME_KEY);
    assert.equal(status.notice[0].key, NOTICE_KEY);
    assert.equal(englishWords(NAME_KEY), "Antigravity");
    const question = (await rig.engine.ask("account", "install_argv", {})).body;
    assert.ok(!(question.argv?.length > 0), "the plugin gave an install command");
    for (const route of await rig.routes()) {
      assert.ok(!route.base_url, `${route.key} names an address`);
      assert.ok(!route.offers_import, `${route.key} offers an import`);
    }
  }));

// The program is looked for in the search folders the manifest's process grant names, and the process starts from the one it is found in: the
// folder agy's installer uses on Windows; no other platform names one.
test("AgyCli.TheProgramIsFoundInItsSearchFolder", () =>
  withAgy({ searchFolders: true, textMode: true }, async (rig) => {
    const dirs = manifest().capabilities.process.search_dirs;
    assert.deepEqual(dirs.windows, ["%LOCALAPPDATA%\\agy\\bin"]);
    assert.ok(!("posix" in dirs), "the grant names a folder for a platform agy was never recorded on");
    rig.post("reply with the word ready");
    const process = await rig.server(0);
    assert.ok(process.child.program.includes("agy"), `the process did not start from where the grant says to look: ${process.child.program}`);
  }));

// A mode the facts leave unproven says why in the facts' own sources, and so does the CLI-coordinating block.
test("AgyCli.ItsFactsSayWhyAnUnprovenModeIsSo", () => {
  const facts = pluginFacts();
  for (const [name, mode] of Object.entries(facts.modes)) {
    if (mode.served === "proven") continue;
    assert.ok(facts.sources[`modes.${name}.served`], `the ${name} mode is unproven and sources has no 'modes.${name}.served' saying why`);
  }
  assert.notEqual(facts.mcp.served, "proven");
  assert.ok(facts.mcp.reason, "the CLI-coordinating block is unproven and gives no reason");
  assert.ok(facts.sources.mcp, "sources does not cite the CLI-coordinating block");
  return Promise.resolve();
});

// The product's block carries every field two agents of its one process can differ in, each set by a session for itself.
test("AgyCli.ItsBlockCoversWhatItsAgentsDifferIn", () => {
  const facts = pluginFacts();
  const block = facts.process;
  assert.ok(block && typeof block === "object", "antigravity_cli has no process block");
  const perSession = block.per_session ?? [];
  const carried = block.host?.subagent_fields ?? [];
  const carries = block.carries ?? [];
  const fields = [];
  if (!(block.one_model_per_process ?? false)) fields.push("model");
  const modes = [block.mode, "mcp", ...carries.filter((name) => name !== "subagents")];
  const sessions = carries.some((name) => name !== "subagents");
  const takesEffort = modes.some((name) => (name === "mcp" ? facts.mcp : facts.modes[name])?.takes_effort === true);
  if (takesEffort && (facts.effort?.values ?? []).length > 0) fields.push("effort");
  fields.push("system_prompt");
  if (sessions) for (const field of ["cwd", "mcp", "served", "subagent", "max_turns"]) { if (!(carries.includes("subagents") && field === "subagent")) fields.push(field); }
  assert.ok(sessions, "the block carries no session");
  for (const field of fields) assert.ok(perSession.includes(field) || carried.includes(field), `two agents can differ in ${field}, which no session sets for itself and no subagent's definition carries`);
  return Promise.resolve();
});

test("AgyCli.TheNoticeNamesTheUsersGlobalHooks", () =>
  withAgy({}, async (rig) => {
    const status = (await rig.engine.ask("account", "status", {})).body;
    for (const word of ["~/.gemini/config/hooks.json", "last word", "transcript", "~/.gemini/antigravity-cli/brain/"]) assert.ok(englishWords(NOTICE_KEY)?.includes(word), `${word}: ${englishWords(NOTICE_KEY)}`);
    assert.equal(status.notice[0].key, NOTICE_KEY);
    assert.ok("notice.global_hooks" in pluginFacts().sources, "sources does not say where the global hooks were seen");
  }));

// The rest of the leading block is written from the items that passed: the MCP request carries no call id of the hook (the ticket rides the
// arguments), the hook runs under cmd through the command file, and one process takes many turns as stream-json lines.
test("AgyCli.McpBlockCarriesWhatTheCaptureProved", () => {
  const runner = pluginFacts().mcp;
  assert.equal(runner.hook_shell, "cmd");
  assert.equal(runner.process, "kept");
  assert.equal(runner.framing, "lines");
  assert.equal(runner.prompt_via, "stdin");
  assert.equal(runner.pairing, "nonce-in-args");
  assert.equal(runner.hook_fail.exit_code, 2);
  assert.equal(runner.hook_fail.stdout, "");
  return Promise.resolve();
});

// The block: one process on the server mode carries every agent as a session of its own, each session setting its own model, system prompt, folder
// and served tools, over a loopback mode whose token and clocks the facts name. The once mode stays declared, for a load whose block is refused;
// nothing is carried as a subagent.
test("AgyCli.TheBlockCarriesEveryAgentAsASessionOfItsLoopbackMode", () => {
  const facts = pluginFacts();
  const block = facts.process;
  assert.ok(block, "antigravity_cli has no process block");
  assert.equal(block.mode, "server");
  assert.deepEqual(block.carries, ["server", "conversation"]);
  for (const field of ["model", "system_prompt", "served", "cwd"]) assert.ok(block.per_session.includes(field), `${field} is not set by each session for itself`);
  assert.ok(!("host" in block), "an agent is carried as a subagent");
  assert.ok(!(block.one_model_per_process ?? false), "two models ran at once in one process");
  for (const name of ["server", "conversation"]) {
    const mode = facts.modes[name];
    assert.equal(mode.process, "kept", name);
    assert.equal(mode.framing, "loopback", name);
    assert.equal(mode.prompt_via, "none", name);
    assert.equal(mode.concurrent, true, name);
    assert.equal(mode.context, "invocation", `${name}: the turn's context rides the hook before each model call`);
    assert.equal(mode.hook_shell, "cmd", name);
    assert.equal(mode.outside_repository, true, name);
    assert.deepEqual(mode.loopback, { token_arg: "--csrf_token={token}", token_header: "x-codeium-csrf-token", poll_ms: 500, request_ms: 15000, start_ms: 30000 }, name);
  }
  assert.equal(facts.modes.text.process, "once", "the once mode is no longer declared");
  assert.equal(facts.tools.invoke_subagent.form, "deny");
  return Promise.resolve();
});

// Every tool the CLI lists is a key of the table, with the form and the names the library needs to decide it. The definition the text mode writes
// lists nine of them; the rest stay in the table, because the CLI lists them all and a call of any is decided.
test("AgyCli.TableCoversTheInit", () =>
  withAgy({ textMode: true }, async (rig) => {
    const facts = pluginFacts();
    const tools = facts.tools;
    for (const file of ["text_ready.ndjson", "text.ndjson", "text_files.ndjson", "text_error.ndjson", "text_mcp.ndjson"]) {
      let inits = 0;
      for (const line of recordedJson(file)) {
        if (line.event !== "init") continue;
        inits += 1;
        assert.equal(line.init.tools.length, 60, file);
        for (const tool of line.init.tools) assert.ok(tool in tools, `${file}: the init lists ${tool}, which the tool table does not name`);
      }
      assert.ok(inits >= 1, file);
    }
    assert.equal(Object.keys(tools).length, 60);
    const forms = { view_file: "read", write_to_file: "write", replace_file_content: "edit", run_command: "command", grep_search: "stage_tree", find_by_name: "stage_tree",
      list_dir: "stage_tree", read_url_content: "answer", search_web: "answer", call_mcp_tool: "mcp", list_resources: "mcp", read_resource: "mcp",
      manage_task: "inert", finish: "inert", wait: "inert", wait_5_seconds: "inert" };
    for (const [tool, form] of Object.entries(forms)) assert.equal(tools[tool].form, form, tool);
    for (const [name, tool] of Object.entries(tools)) assert.ok(!tool.hook_name, name);
    assert.equal(tools.run_command.shell, "powershell");
    let denied = 0;
    for (const [name, tool] of Object.entries(tools)) {
      if (name in forms) { assert.ok(!tool.tell, `${name} is served and names a refusal`); continue; }
      denied += 1;
      assert.equal(tool.form, "deny", name);
      assert.match(String(tool.tell), /^serve\.[a-z_]+$/, `${name} names the tell '${tool.tell}'`);
    }
    assert.equal(denied, 44);
    assert.equal(tools.command_status.tell, "serve.no_background");
    assert.equal(tools.send_command_input.tell, "serve.no_background");
    assert.equal(tools.sed_file.tell, "serve.no_interactive");
    assert.equal(facts.modes.text.after_tool, false);
    assert.equal(facts.modes.text.context, "invocation");
    assert.equal(facts.modes.text.served, "proven");
    // The definition the text mode writes lists only tools that are all served, and each is a key of the table.
    rig.post("reply with the word ready");
    await rig.server(0);
    await rig.settle();
    const definition = await rig.written("/.agents/agents/beethoven.md");
    assert.ok(definition, "the start wrote no agent definition");
    const listed = [];
    let inside = false;
    for (const line of definition.split(/\r?\n/)) {
      if (line === "tools:") { inside = true; continue; }
      if (inside && line.startsWith("  - ")) listed.push(line.slice(4));
      else if (inside) break;
    }
    assert.equal(listed.length, 9);
    for (const tool of listed) { assert.ok(tool in tools, tool); assert.notEqual(tools[tool].form, "deny", `${tool} is listed to the model and refused at the hook`); }
  }));

// The facts name the recordings that prove the mode and every file a person edited, and no recording holds the account's home, a conversation's real
// id or a machine path.
test("AgyCli.TheManifestSourcesNameTheServedProof", () => {
  const { sources } = pluginFacts();
  assert.ok("modes.text.served" in sources);
  for (const proof of ["text.ndjson", "text_files.ndjson", "text_hooks.ndjson"]) assert.ok(sources["modes.text.served"].includes(proof), `modes.text.served does not name ${proof}`);
  assert.ok("fixtures.hand_edited" in sources);
  for (const file of ["text_ready.ndjson", "text.ndjson", "text_files.ndjson", "text_error.ndjson", "text_mcp.ndjson", "text_hooks.ndjson", "text_turns.ndjson"]) {
    assert.ok(sources["fixtures.hand_edited"].includes(file), `fixtures.hand_edited does not name ${file}`);
    const text = fixtureText(file);
    assert.ok(text.length > 0);
    assert.ok(!text.includes("Users"), file);
    assert.ok(!text.includes(".gemini"), file);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.test(text), file);
  }
  return Promise.resolve();
});

// ---- the vendors' shared settings -----------------------------------------------------------------------------------------------------------

test("Vendors/VendorConfig.PayAsYouGoIsOffByDefault/antigravity_cli", () => {
  const setting = pluginJson("config.json").allow_pay_as_you_go;
  assert.ok(setting, "antigravity_cli describes no allow_pay_as_you_go setting");
  assert.equal(setting.value, false);
  assert.equal(setting.label_key, "web_antigravity_cli__allow_pay_as_you_go");
  assert.equal(setting.help_key, "web_antigravity_cli__allow_pay_as_you_go_help");
  return Promise.resolve();
});

test("Vendors/VendorModelsOn.ModelsOnHasNoDefaultChoice/antigravity_cli", () => {
  const modelsOn = pluginJson("config.json").models_on;
  assert.ok("value" in modelsOn, "antigravity_cli describes no models_on setting");
  assert.equal(modelsOn.value, null);
  assert.equal(modelsOn.choices_of, "models");
  assert.equal(modelsOn.label_key, "web_antigravity_cli__models_on");
  return Promise.resolve();
});

test("Vendors/VendorHookTimeout.TheFactsNameTheLongestHookTimeoutTheCliTakes/antigravity_cli", () => {
  const facts = pluginFacts();
  assert.equal(facts.mcp.hook_timeout_max_s, 600);
  assert.ok(facts.sources["mcp.hook_timeout_max_s"], "no source says where the longest hook timeout comes from");
  return Promise.resolve();
});

// No vendor names the old mode: its facts hold no block, no process mode and no carried mode of that name, and the word is nowhere in them.
test("CliPlugins.NoVendorNamesTheOldMode", () => {
  const oldMode = `${"cli_"}runner`;
  const text = pluginText("cli.json");
  const facts = JSON.parse(text);
  assert.ok(!(oldMode in facts), `antigravity_cli still has a block named ${oldMode}`);
  assert.notEqual(facts.process?.mode, oldMode, "antigravity_cli runs its process on the old mode");
  for (const word of facts.process?.carries ?? []) assert.notEqual(word, oldMode, "antigravity_cli carries the old mode");
  assert.ok(!text.includes(oldMode), "antigravity_cli names the old mode somewhere in its facts");
  return Promise.resolve();
});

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
    assert.ok(commandFile.startsWith("@") && commandFile.endsWith(" %1\r\n"), commandFile);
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
    assert.equal(messageText(server.posted()[message].body), "user:\nreply with the word ready");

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
    const b = await rig.sendAndOpen({ system: "read the tree", text: "tree", model: "gemini-3.8-flash-medium", route: "route_b" }, 2);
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
    // The recorded table: gemini-3.8-flash-high is M318, -medium M319 and -low M320.
    const asked = [["gemini-3.8-flash-high", "low", "MODEL_PLACEHOLDER_M320"], ["gemini-3.8-flash-low", "medium", "MODEL_PLACEHOLDER_M319"],
      ["gemini-3.8-flash-medium", "high", "MODEL_PLACEHOLDER_M318"], ["gemini-3.8-flash-medium", "", "MODEL_PLACEHOLDER_M319"]];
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
    await rig.sendAndOpen({ model: "gemini-3.8-flash-low", role: "file_worker", effort: "medium" }, 1);
    const args = rig.spawnedAll[0].argv;
    const model = args.indexOf("--model");
    assert.notEqual(model, -1, "the process was started on no model");
    assert.equal(args[model + 1], "gemini-3.8-flash-medium", "the process was started on another effort's id");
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
    assert.equal(messageText(sent), "user:\nfirst\n\nassistant:\nsecond\n\nuser:\nthird");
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
        assert.notEqual(await rig.file(file), undefined, `${file} is not there`);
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
// keeps its transcripts. The id each effort picks is the one the server is asked to start: the recorded server's table lists the Flash ids and
// gpt-oss-120b-medium, so a model it does not list is refused in words that name the id the library chose.
test("AgyCli.TheManifestSaysTheEffortIsInTheIdAndDeclaresItsNotice", () =>
  withLoop({}, async (rig) => {
    const facts = pluginFacts();
    assert.deepEqual(facts.effort_in_model_id, { low: "-low", medium: "-medium", high: "-high" });
    for (const entry of facts.models) {
      assert.ok(Object.values(facts.effort_in_model_id).some((tail) => entry.id.length > tail.length && entry.id.endsWith(tail)), `${entry.id} carries no effort suffix`);
    }
    assert.equal(facts.notice, true);
    for (const [lang, text] of packWords(NOTICE_KEY)) {
      assert.ok(typeof text === "string" && has(text, "~/.gemini/antigravity-cli/brain/"), `${lang}: ${text}`);
    }
    assert.ok(has(englishWords(NOTICE_KEY), "transcript"), englishWords(NOTICE_KEY));
    for (const [lang, text] of packWords(NAME_KEY)) assert.ok(typeof text === "string" && text.length > 0, `${lang} pack holds no display name`);

    rig.srv.giveIds(["UUID-02"]);
    const picks = [["claude-opus-5-5-high", "medium", "claude-opus-5-5-medium"], ["gemini-4-argon-medium", "low", "gemini-4-argon-low"], ["gpt-oss-120b-medium", "high", "gpt-oss-120b-medium"]];
    const calls = picks.map(([model, effort, id]) => rig.send({ model, effort, route: `route_${id}` }));
    await rig.up(0);
    // The first two ids are not in the table, so their calls end refused; the third id is in it (as the one id of its model, so an effort asked of it leaves it
    // as it is), so its conversation is started and runs on: it ends with the case.
    assert.ok(await rig.drive(() => calls[0].done() && calls[1].done() && rig.srv.acted("StartCascade") >= 1));
    picks.slice(0, 2).forEach(([model, , id], at) => {
      assert.notEqual(calls[at].error(), "", model);
      assert.ok(has(calls[at].error(), `this start offers no model ${id}`), calls[at].error());
    });
    assert.equal(calls[2].done(), false, "a model the table offers was refused");
    assert.equal(rig.srv.acted("StartCascade"), 1);
    assert.equal(at(rig.srv.lastObject("StartCascade"), ["customAgentSpec", "agentConfig", "model"]), "MODEL_OPENAI_GPT_OSS_120B_MEDIUM", "the effort changed the id of a model that has one");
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
    assert.deepEqual(child.argv, textArgs("gemini-3.8-flash-low"));
    for (const gone of ["--dangerously-skip-permissions", "--mode", "--sandbox", "--tools", "--pure", "--bare"]) assert.ok(!child.argv.includes(gone), gone);
    const written = child.lines();
    assert.equal(written.length, 1, "the prompt is not one stream-json line on stdin");
    assert.deepEqual(written[0], { event: "user", message: { role: "user", content: "user:\nreply with the word ready" } });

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
    assert.ok(commandFile.startsWith("@") && commandFile.endsWith(" %1\r\n"), commandFile);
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
    assert.deepEqual(child.argv, textArgs("gemini-3.8-flash-high"));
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

// A plain call that names no role is refused by the shared library before any process of the CLI starts: every session names the role of the agent it
// is opened for, whichever CLI carries it, and the library never guesses one.
test("AgyCli.APlainCallThatNamesNoRoleIsRefusedBeforeAnyProcessStarts", () =>
  withLoop({}, async (rig) => {
    rig.engine.logStart();
    const call = rig.send({ role: "" });
    await call.awaitDone();
    assert.notEqual(call.error(), "");
    assert.match(call.error(), /role/);
    assert.equal(rig.spawnedAll.length, 0, "a process was started for a call that names no role");
    const logged = await rig.engine.logTake();
    assert.equal(logged.filter((line) => line.includes("[ERROR") && line.includes("role") && line.includes("antigravity_cli")).length, 1, `the refusal was not one ERROR line naming the CLI: ${logged.join("\n")}`);
  }));

// ---- the reader ------------------------------------------------------------------------------------------------------------------------

// The hook names the pairing: the step of a hook input is the step index of the stream's line for that call, so each call the stream shows has the hook
// input that decided it.
test("AgyCli.TheStreamNamesEachCallByTheStepItsHookSaw", async () => {
  const inputs = recordedObjects("text_hooks.ndjson");
  for (const [file, conversation] of [["text.ndjson", "CONVERSATION-FORMS"], ["text_files.ndjson", "CONVERSATION-FILES"]]) {
    const beforeTool = inputs.filter((input) => momentOf(input) === "pre_tool" && input.conversationId === conversation);
    const said = await vendor(`const lines = ${JSON.stringify(recordedLines(file))};
const inputs = ${JSON.stringify(beforeTool)};
const seen = [], done = [], hooked = [];
let state = {};
for (const line of lines) {
  const read = v.cliLine({ line, state });
  state = read.state;
  for (const e of read.events) {
    if (e.name === "tool_seen") seen.push(e.call_id);
    if (e.name === "tool_done") done.push(e.call_id);
  }
}
for (const input of inputs) {
  const made = v.cliHook({ input: Object.assign({}, input, { hook_moment: "pre_tool" }), state: {} });
  hooked.push(made.call.call_id);
}
globalThis.bvnCase = JSON.stringify({ seen, done, hooked });
`);
    const seenIds = new Set(said.seen);
    assert.equal(seenIds.size, 8, file);
    assert.deepEqual([...seenIds].sort(), [...new Set(said.hooked)].sort(), `${file}: a call the stream shows has no hook input of the same step`);
    assert.deepEqual([...new Set(said.done)].sort(), [...seenIds].sort(), `${file}: a call the stream shows never ended, or ended unseen`);
  }
});

// A step shows twice in the stream, once as it starts and once as it ends, and the model's own steps are not tool calls: one tool_seen for each tool
// step, and an end for the step that failed as for the one that succeeded.
test("AgyCli.EachToolStepIsSeenOnceAndEndsOnce", async () => {
  const steps = [];
  const seenSteps = new Set();
  for (const line of recordedObjects("text_files.ndjson")) {
    if (line.event !== "step_update" || line.step_update.step_type !== "tool") continue;
    const update = line.step_update;
    if (!seenSteps.has(update.step_index)) { seenSteps.add(update.step_index); steps.push([update.step_index, update.tool_name]); }
  }
  assert.equal(steps.length, 8);
  const all = await events("text_files.ndjson");
  const seen = named(all, "tool_seen");
  const done = named(all, "tool_done");
  assert.equal(seen.length, steps.length);
  assert.equal(done.length, steps.length);
  steps.forEach(([index, tool], at) => {
    assert.equal(seen[at].call_id, String(index));
    assert.equal(seen[at].tool, tool);
    assert.equal(done[at].call_id, String(index));
  });
});

// Reading the recorded one-word reply: the answer, the model that gave it and the tools the CLI lists.
test("AgyCli.OneShotTranscript", async () => {
  const all = await events("text_ready.ndjson");
  assert.ok(Array.isArray(all));
  const generic = new Set(["init", "reply_delta", "reply", "tool_seen", "tool_done", "turn_end", "error", "limit", "usage", "refusal", "model", "permission", "plan_limits"]);
  for (const event of all) assert.ok(generic.has(event.name), `an event named '${event.name}' is not generic`);
  // The reply is the result's text, once; the streamed pieces of it are not a second reply.
  const replies = named(all, "reply");
  assert.equal(replies.length, 1);
  assert.equal(replies[0].text, "ready\n");
  assert.equal(named(all, "error").length, 0);
  // The init names the model that answered and lists the CLI's own tools.
  const inits = named(all, "init");
  assert.equal(inits.length, 1);
  assert.equal(inits[0].model, "gemini-3.8-flash-low");
  assert.equal((inits[0].own ?? []).length, 60);
  assert.equal(named(all, "tool_seen").length, 0);
  // The turn ends last.
  assert.equal(all.at(-1).name, "turn_end");
});

// A run that fails is an error whatever else the result holds, and its text names what failed: a tool the CLI's registry lacks is named by the CLI,
// so a definition listing one is found from the error.
test("AgyCli.AFailedRunIsAnErrorNamingWhatFailed", async () => {
  const all = await events("text_error.ndjson");
  const errors = named(all, "error");
  assert.equal(errors.length, 1);
  assert.ok(has(errors[0].text, "command_status"), JSON.stringify(errors[0]));
  assert.ok(!errors[0].auth);
  assert.equal(named(all, "reply").length, 0);
  assert.equal(all.at(-1).name, "turn_end");
});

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
const resultLine = (status, input, output, cached, extra = {}) => JSON.stringify({ event: "result", result: { status, response: "ok", usage: { input_tokens: input, output_tokens: output, cache_read_tokens: cached, ...extra } } });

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

// A result that reports no usage (a turn that failed before the model ran) leaves the conversation's running total where it was, so the next turn's own
// figures are the difference from the last total that was reported.
test("AgyCli.AResultWithNoTotalDoesNotResetTheRunningTotal", async () => {
  const usages = await usagesOf([resultLine("SUCCESS", 1000, 10, 400), resultLine("ERROR", 0, 0, 0), resultLine("SUCCESS", 1500, 20, 500)]);
  assert.equal(usages.length, 3);
  // The input figure holds the cache reads: the first total is 1000 + 400, the third 1500 + 500, so the third turn's own input is
  // (1500 + 500) - (1000 + 400) = 600, of which 100 were cache reads.
  assert.equal(usages[0].input, 1400);
  assert.equal(usages[0].cached, 400);
  assert.equal(usages[1].input, 0);
  assert.equal(usages[2].input, 600, "the third turn was charged the whole conversation again");
  assert.equal(usages[2].output, 10);
  assert.equal(usages[2].cached, 100);
});

// A turn's input figure counts the tokens read from the cache, so its cached figure is never the larger, in the text mode whose results report the two
// apart and whatever the cache holds.
test("AgyCli.ACachedCountIsNeverLargerThanTheInputCount", async () => {
  const usages = await usagesOf([resultLine("SUCCESS", 2049, 20, 13016), resultLine("SUCCESS", 2500, 30, 20000)]);
  assert.equal(usages.length, 2);
  for (const usage of usages) assert.ok(usage.cached <= usage.input, JSON.stringify(usage));
  assert.equal(usages[0].input, 2049 + 13016);
  assert.equal(usages[0].cached, 13016);
  assert.equal(usages[1].input, (2500 + 20000) - (2049 + 13016));
  assert.equal(usages[1].cached, 20000 - 13016);
});

// The server mode reads a turn's usage from the conversation's trajectory, where each response's input and cache-read counts are apart: the turn's input
// holds the cache reads, and each turn is the difference of the running totals.
test("AgyCli.TheTrajectoryCountsCacheReadsInsideItsInput", async () => {
  const usages = await vendor(`const response = (input, output, cached) => ({ type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE", plannerResponse: { response: "ok" }, metadata: { modelUsage: { inputTokens: input, outputTokens: output, cacheReadTokens: cached } } });
const asked = { type: "CORTEX_STEP_TYPE_USER_INPUT" };
const read = (state, steps) => v.cliLine({ line: "", state, message: { loopback: { tag: "read:c1", reached: true, status: 200, body: { trajectory: { steps } } } } });
const got = [];
let state = { loopback: true, calls: { c1: { turns: 1, running: true, conversation: "X" } } };
let steps = [asked, response(1000, 10, 400)];
let out = read(state, steps);
state = out.state;
for (const e of out.events) if (e.name === "usage") got.push(e);
state.calls.c1.turns = 2;
steps = steps.concat([asked, response(500, 20, 300)]);
out = read(state, steps);
for (const e of out.events) if (e.name === "usage") got.push(e);
globalThis.bvnCase = JSON.stringify(got);
`);
  assert.equal(usages.length, 2);
  assert.deepEqual([usages[0].input, usages[0].output, usages[0].cached], [1400, 10, 400]);
  // The totals are 1400 and then 1400 + 800 = 2200 input, 400 and then 700 cached.
  assert.deepEqual([usages[1].input, usages[1].output, usages[1].cached], [800, 20, 300]);
  for (const usage of usages) assert.ok(usage.cached <= usage.input, JSON.stringify(usage));
});

// The mode is served from a session folder that sits in no repository: inside one the CLI reads the repository's instruction files into the model's
// context, so the mode says it must start outside, and the recorded run from such a folder was given none.
test("AgyCli.InsideARepositoryRefused", async () => {
  const modes = pluginFacts().modes;
  for (const name of ["text", "server", "conversation"]) assert.equal(modes[name].outside_repository, true, name);
  // The command file is run by the shell that reads backslash paths, so the host quotes the hook line for it.
  assert.equal(modes.text.hook_shell, "cmd");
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

const WRITTEN = "written from the rule that fills the tool's call";
const textFile = "text_hooks.ndjson";

const toolArgs = (input) => input.toolCall?.args ?? {};
const toolArg = (input, name) => (typeof toolArgs(input)[name] === "string" ? toolArgs(input)[name] : "");

/** The whole call the hook before a tool answers for @p input when the tool is served as @p servedTool with @p servedArgs and a rewrite replaces
 *  @p rewriteKey: the tool's own arguments under their own names, the step of the call as its id, and no caller. */
const agyCall = (input, servedTool, servedArgs, rewriteKey) => ({
  hook: "tool", tool: input.toolCall.name, mcp_server: "", served: "", served_tool: servedTool, served_args: servedArgs, rewrite_key: rewriteKey,
  args: toolArgs(input), spawn: "", call_id: Number.isInteger(input.stepIdx) ? String(input.stepIdx) : "", caller: "",
});
/** The @p nth recorded hook input before the tool @p tool, with the word of its moment as the hook command passes it. */
const recordedToolHook = (inputs, tool, nth = 0) => {
  const input = findHook(inputs, "pre_tool", tool, nth);
  return input === undefined ? undefined : { ...input, hook_moment: "pre_tool" };
};
/** A hook input before the tool @p tool with the arguments @p args, written here because no recording holds such an input. */
const writtenToolHook = (tool, args) => ({ hook_moment: "pre_tool", conversationId: "CONVERSATION-WRITTEN", stepIdx: 5, toolCall: { name: tool, args } });

/** Every tool of the table that Beethoven serves, and the three of an MCP server, as hook inputs and the calls they become: one from the recorded run for
 *  each tool it holds, and one written for each rule the run does not reach. */
function filledCalls() {
  const cases = [];
  const add = (source, input, servedTool, servedArgs, rewriteKey, extra = {}) => {
    assert.ok(input && typeof input === "object", `${source} holds no such hook input`);
    const one = { source, tool: input.toolCall.name, args: toolArgs(input), input, call: agyCall(input, servedTool, servedArgs, rewriteKey), ...extra };
    cases.push(one);
    return one;
  };
  const recorded = recordedObjects(textFile);
  const view = recordedToolHook(recorded, "view_file");
  add(textFile, view, "read_file", { path: toolArg(view, "AbsolutePath") }, "AbsolutePath");
  // The recorded replacement names a line range and one match: it is served, the range left to the stage.
  const replace = recordedToolHook(recorded, "replace_file_content");
  add(textFile, replace, "replace_text", { path: toolArg(replace, "TargetFile"), old: "line one", new: "line ONE", all: false }, "TargetFile");
  const create = recordedToolHook(recorded, "write_to_file");
  add(textFile, create, "create_file", { path: toolArg(create, "TargetFile"), text: "fresh file\n" }, "TargetFile");
  const command = recordedToolHook(recorded, "run_command");
  add(textFile, command, "run", { line: "echo step five", cwd: toolArg(command, "Cwd") }, "CommandLine");
  const listing = recordedToolHook(recorded, "list_dir");
  add(textFile, listing, "list_files", { path: toolArg(listing, "DirectoryPath"), pattern: "" }, "DirectoryPath");
  // The recorded search names no include, is no regular expression and does not ignore case.
  const search = recordedToolHook(recorded, "grep_search");
  add(textFile, search, "search", { text: "needle", path: toolArg(search, "SearchPath"), glob: "", regex: false }, "SearchPath");
  const found = recordedToolHook(recorded, "find_by_name");
  add(textFile, found, "list_files", { path: toolArg(found, "SearchDirectory"), pattern: "*.txt" }, "SearchDirectory");
  const page = recordedToolHook(recorded, "read_url_content");
  add(textFile, page, "web", { url: "https://example.com/harbour" }, "");

  // A bound the model gave makes a window; one it did not give is left to the served read.
  add(WRITTEN, writtenToolHook("view_file", { AbsolutePath: "notes.txt", StartLine: 3, EndLine: 9 }), "read_file", { path: "notes.txt", from: "3", to: "9" }, "AbsolutePath");
  add(WRITTEN, writtenToolHook("view_file", { AbsolutePath: "notes.txt", StartLine: 3 }), "read_file", { path: "notes.txt", from: "3" }, "AbsolutePath");
  // Every match on the whole file is served; every match inside a line range is refused, since the served replacement has no range and would change the
  // whole file.
  const everyMatch = { TargetFile: "a.txt", TargetContent: "a", ReplacementContent: "b", AllowMultiple: true };
  const servedEveryMatch = { path: "a.txt", old: "a", new: "b", all: true };
  add(WRITTEN, writtenToolHook("replace_file_content", everyMatch), "replace_text", servedEveryMatch, "TargetFile");
  const ranged = add(WRITTEN, writtenToolHook("replace_file_content", { ...everyMatch, StartLine: 2, EndLine: 4 }), "replace_text", servedEveryMatch, "TargetFile");
  ranged.call.refusal = "serve.denied";
  // The includes of a search are a list of globs or one glob as text; the served search takes one, so two are refused.
  add(WRITTEN, writtenToolHook("grep_search", { Query: "needle", SearchPath: "src", Includes: ["*.ts"], IsRegex: true, CaseInsensitive: true }), "search",
    { text: "needle", path: "src", glob: "*.ts", regex: true, ignore_case: true }, "SearchPath");
  add(WRITTEN, writtenToolHook("grep_search", { Query: "needle", SearchPath: "src", Includes: "*.md" }), "search", { text: "needle", path: "src", glob: "*.md", regex: false }, "SearchPath");
  const twoGlobs = add(WRITTEN, writtenToolHook("grep_search", { Query: "needle", SearchPath: "src", Includes: ["*.ts", "*.md"] }), "search", { text: "needle", path: "src", glob: "", regex: false }, "SearchPath");
  twoGlobs.call.refusal = "serve.denied";
  // No recorded run shows the web search's input: the query is read under either spelling, and a call with none is refused.
  add(WRITTEN, writtenToolHook("search_web", { Query: "harbour" }), "web", { query: "harbour" }, "");
  add(WRITTEN, writtenToolHook("search_web", { query: "harbour" }), "web", { query: "harbour" }, "");
  const noQuery = add(WRITTEN, writtenToolHook("search_web", {}), "web", { query: "" }, "");
  noQuery.call.refusal = "serve.denied";
  // The CLI's one tool for a call of an MCP server names the server and the tool in its arguments; the two tools of a server's resources name the server
  // the same way. None serves a tool of Beethoven's own.
  const serverTool = add(WRITTEN, writtenToolHook("call_mcp_tool", { ServerName: "bvn", ToolName: "echo" }), "", {}, "");
  serverTool.call.mcp_server = "bvn";
  serverTool.call.served = "echo";
  add(WRITTEN, writtenToolHook("list_resources", { ServerName: "bvn" }), "", {}, "").call.mcp_server = "bvn";
  add(WRITTEN, writtenToolHook("read_resource", { ServerName: "bvn", Uri: "x://y" }), "", {}, "").call.mcp_server = "bvn";
  return cases;
}

/** Every entry of the facts' tool table that serves a tool of Beethoven's, or is named in @p also, has a case, by its key or the name its hook calls it. */
function everyServedEntryHasACase(facts, cases, also) {
  const covered = new Set(cases.map((one) => one.tool));
  for (const [key, entry] of Object.entries(facts.tools ?? {})) {
    const named = also.includes(key);
    if (!named && (entry.tool ?? "") === "" && entry.form !== "spawn") continue;
    const hookName = entry.hook_name ?? "";
    assert.ok(covered.has(key) || (hookName !== "" && covered.has(hookName)), `no case fills the call of ${key}`);
  }
}

const HEAD = `import * as tools from "plugin:cli_host/lib/tools.js";\nimport * as hostFacts from "plugin:cli_host/lib/facts.js";\nhostFacts.bindVendor(v);\n`;

// Every tool of the table that Beethoven serves, and each tool of an MCP server, becomes through the plugin's own hook exactly the call its case holds:
// the served tool, each served argument, the argument a rewrite replaces, a refusal, and the server and its tool. The whole call is compared, so a member
// the hook adds or drops fails.
test("AgyCli.EveryServedToolFillsTheCallItsFunctionFilled", () =>
  withVendor({}, async ({ engine }) => {
    const facts = pluginFacts();
    const cases = filledCalls();
    everyServedEntryHasACase(facts, cases, ["call_mcp_tool", "list_resources", "read_resource"]);
    const said = await runVendor(engine, `${HEAD}const facts = ${JSON.stringify(facts)};
const state = {};
const inputs = ${JSON.stringify(cases.map((one) => one.input))};
globalThis.bvnCase = JSON.stringify(inputs.map((input) => {
  try { return { call: v.cliHook({ state, input, facts, shell: "" }).call }; }
  catch (thrown) { return { failure: String(thrown && thrown.message) }; }
}));
`);
    assert.equal(said.length, cases.length);
    cases.forEach((one, at) => {
      assert.equal(said[at].failure, undefined, `${one.tool} (${one.source}): the hook threw: ${said[at].failure}`);
      assert.deepEqual(said[at].call, one.call, `${one.tool} (${one.source}) filled ${JSON.stringify(said[at].call)}`);
    });
  }));

// The committed tool table says the same by itself: the shared library, given a tool, its arguments and the table, fills the served tool, the served
// arguments, the rewrite member, the refusal and an MCP server's name and tool of every case, with nothing of the plugin's hook between them.
test("AgyCli.TheTableAloneFillsEveryServedTool", () =>
  withVendor({}, async ({ engine }) => {
    const facts = pluginFacts();
    const cases = filledCalls();
    const said = await runVendor(engine, `${HEAD}const facts = ${JSON.stringify(facts)};
const asked = ${JSON.stringify(cases.map((one) => ({ tool: one.tool, args: one.args })))};
globalThis.bvnCase = JSON.stringify(asked.map((one) => {
  try { return { call: tools.callOf(one.tool, one.args, facts) }; }
  catch (thrown) { return { failure: String(thrown && thrown.message) }; }
}));
`);
    assert.equal(said.length, cases.length);
    cases.forEach((one, at) => {
      const which = `${one.tool} (${one.source})`;
      assert.equal(said[at].failure, undefined, `${which}: the table's entry threw: ${said[at].failure}`);
      const filled = said[at].call;
      assert.ok(filled && typeof filled === "object", `${which}: the table names no such tool`);
      // What the table fills whatever the tool: compared as the case's call holds it.
      for (const member of ["served_tool", "served_args", "rewrite_key", "spawn"]) assert.deepEqual(filled[member], one.call[member], `${which}: the table alone filled ${member} as ${JSON.stringify(filled[member])}`);
      // What a call holds only when its entry says so: there with the same value, or absent on both sides.
      for (const member of ["spawn_prompt", "refusal"]) {
        assert.equal(member in filled, member in one.call, `${which}: ${member} in ${JSON.stringify(filled)}`);
        if (member in filled && member in one.call) assert.deepEqual(filled[member], one.call[member], `${which}: ${member}`);
      }
      // The server and the tool of a call of an MCP server, where the case's call names them.
      for (const member of ["mcp_server", "served"]) if ((one.call[member] ?? "") !== "") assert.equal(filled[member], one.call[member], `${which}: ${member} in ${JSON.stringify(filled)}`);
    });
  }));
