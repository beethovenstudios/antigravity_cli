// The Antigravity plugin as it comes with Beethoven in files/plugins/antigravity_cli, run on the cli_host library: its manifest and facts, its
// table, account and program, as the host sees them.
// SPDX-License-Identifier: Apache-2.0
//
// Each case loads the plugin and the library into the engine's run mode (tests/rig.mjs).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ID, manifest, pluginDir, pluginFacts, recording, runVendor, withAgy as withVendor } from "./harness.mjs";
import { recordedJson, sharedNames, withAgy } from "./rig.mjs";
import { at } from "./loopback.mjs";

const has = (whole, part) => String(whole).includes(part);

/** Every language folder of the plugin's packs, each with what its web.json holds under the key (undefined: the key is missing). */
const packWords = (key) => readdirSync(join(pluginDir, "localization")).map((lang) => [lang, JSON.parse(readFileSync(join(pluginDir, "localization", lang, "web.json"), "utf8")).web?.[key]]);

const NOTICE_KEY = `web_${ID}__notice`;

const NAME_KEY = `web_${ID}__display_name`;

/** The English words of one key of the plugin's pack. */
const englishWords = (key) => packWords(key).find(([lang]) => lang === "en")[1];

/** What the plugin's reader gives for @p source in a fresh engine: the JSON the module leaves in globalThis.bvnCase. */
const vendor = (source) => { let out; return withVendor({}, async ({ engine }) => { out = await runVendor(engine, source); }).then(() => out); };

/** The key of the notice the plugin's section shows: the section is pushed with a status answer, and the notice is its Note `notice`. */
async function noticeKey(engine) {
  await engine.ask("account", "status", {});
  const found = await sectionNode(engine, "notice");
  return found?.words?.key;
}

/** The node @p id of the section the plugin last pushed; undefined when it draws none. */
async function sectionNode(engine, id) {
  const frame = await engine.section();
  const walk = (node) => {
    if (!node || typeof node !== "object") return undefined;
    if (node.id === id) return node;
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found) return found;
    }
    return undefined;
  };
  return walk(frame?.tree ?? frame);
}

// ---- the plugin on the library ----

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
    assert.equal((await engine.ask("account", "status", {})).body.display_name, NAME_KEY, "antigravity_cli provides no account");
  }));

// The table holds the twenty models agy lists (as recorded in tests/fixtures/models.txt); only the four Gemini 4 Hydrogen ids start on, and the ticked ids
// bring one route a name, from the first id of the name that is on.
test("AgyCli.ItsTableTicksItsGeminiModelsOnly", () =>
  withAgy({}, async (rig) => {
    const facts = pluginFacts();
    assert.deepEqual(facts.models.map((one) => one.id).sort(), [...LISTED_IDS].sort());
    for (const one of facts.models) assert.equal(one.on === true, one.id.startsWith("gemini-4-hydrogen-"), `${one.id}: only the Hydrogen ids start on`);
    assert.ok(!("model_names" in facts), "the table holds the names; a second list would hold each id twice");
    const routes = await rig.routes();
    assert.equal(routes.length, 1, "the four ticked ids bring one route a shared name");
    const expected = [["gemini-4-hydrogen", "gemini-4-hydrogen-low"]];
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

// Every shared name the table gives is a name of the product's models.ini, and an id's name is that of the model it reaches without the effort suffix.
test("AgyCli.ItsModelNamesAreSharedNames", () =>
  withAgy({}, async ({ engine }) => {
    const names = sharedNames(engine.installedFile("config/models.ini"));
    assert.ok(names.size > 0, "no shared model name was read from the installed models.ini");
    const expected = {};
    for (const id of LISTED_IDS) {
      if (id.startsWith("gemini-4-hydrogen-")) expected[id] = "gemini-4-hydrogen";
      else if (id.startsWith("claude-opus-5-5-")) expected[id] = "claude-opus-5.5";
      else if (id.startsWith("claude-sonnet-5-5-")) expected[id] = "claude-sonnet-5.5";
      else expected[id] = undefined; // no models.ini section for it yet: the refreshed list gives it its name
    }
    const given = Object.fromEntries(pluginFacts().models.map((one) => [one.id, one.name]));
    assert.deepEqual(given, expected);
    for (const [id, shared] of Object.entries(given).filter(([, one]) => one !== undefined)) assert.ok(names.has(shared), `${id} names '${shared}', which models.ini does not hold`);
  }));

// The account offers neither a login (the CLI has no login command; sign in once by hand), an install (no command for any platform) nor an import (no route is served at an address of the CLI's own); the panel shows the CLI's name and its notice.
test("AgyCli.ItsAccountOffersNeitherLoginNorInstallNorImportButARefresh", () =>
  withAgy({ settings: { routes: [{ register: "mine", model: "gemini-4-hydrogen-high", base_url: "http://127.0.0.1:1/v1" }] } }, async (rig) => {
    const facts = pluginFacts();
    for (const args of ["login_args", "status_args", "usage_args"]) assert.deepEqual(facts[args] ?? [], [], `the facts name a command for ${args}`);
    const status = (await rig.engine.ask("account", "status", {})).body;
    // The buttons are the targets the manifest registers.
    assert.ok(!manifest().targets?.login, "the account offers a login");
    assert.ok(!manifest().targets?.install, "the account offers an install");
    assert.equal(status.refresh, true, "the account offers no refresh: agy models lists its models");
    assert.equal(status.display_name, NAME_KEY);
    assert.equal(await noticeKey(rig.engine), NOTICE_KEY);
    assert.equal(status.recorded_version, "1.5.12", "the account does not say the version its facts were recorded on");
    assert.equal(englishWords(NAME_KEY), "Antigravity");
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

test("AgyCli.TheNoticeNamesTheUsersGlobalHooks", () =>
  withAgy({}, async (rig) => {
    const shown = await noticeKey(rig.engine);
    for (const word of ["~/.gemini/config/hooks.json", "last word", "transcript", "~/.gemini/antigravity-cli/brain/"]) assert.ok(englishWords(NOTICE_KEY)?.includes(word), `${word}: ${englishWords(NOTICE_KEY)}`);
    assert.equal(shown, NOTICE_KEY);
    assert.ok("notice.global_hooks" in pluginFacts().sources, "sources does not say where the global hooks were seen");
  }));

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

// ---- the models the program lists ----

/** The ids and labels of `agy models`, recorded verbatim (its stdout; the "Fetching available models..." line goes to stderr). */
const LISTING = recording("models.txt");
const LISTED_IDS = LISTING.split(/\r?\n/).filter((line) => line !== "").map((line) => line.split("\t")[0]);

// The plugin's models are the program's own listing: the facts name the command that prints it and the efforts its ids end with, so a model the CLI
// drops or adds is read at the next refresh and not kept by hand.
test("AgyCli.ItsModelsAreReadFromTheProgramsOwnListing", () =>
  withAgy({}, async () => {
    const facts = pluginFacts();
    assert.equal(LISTED_IDS.length, 20, "the recorded listing is missing or not agy's");
    assert.deepEqual(facts.list_models_args, ["models"]);
    assert.equal(facts.effort_in_model_id.xhigh, "-xhigh", "the CLI lists ids that end in -xhigh");
    assert.equal(typeof facts.sources?.list_models_args, "string", "no source sentence for list_models_args");
  }));

// The reader turns each `<id><TAB><label>` line into a model whose id is what --model takes and whose name is the id without its effort suffix (an id with
// none is its own name); a line that is no model is left out, and a command that failed answers no model.
test("AgyCli.TheListingTheProgramPrintsReadsToItsModels", () =>
  withAgy({}, async ({ engine }) => {
    const read = async (stdout, exit) => (await runVendor(engine, `globalThis.bvnCase = JSON.stringify(v.cliModels({ stdout: ${JSON.stringify(stdout)}, exit_code: ${exit} }));`)).models;
    const models = await read(LISTING, 0);
    assert.deepEqual(models.map((one) => one.id), LISTED_IDS);
    const nameOf = (id) => models.find((one) => one.id === id)?.name;
    assert.equal(nameOf("gemini-4-hydrogen-low"), "gemini-4-hydrogen");
    assert.equal(nameOf("gemini-4-hydrogen-xhigh"), "gemini-4-hydrogen");
    assert.equal(nameOf("claude-sonnet-5-5-medium"), "claude-sonnet-5-5");
    assert.equal(nameOf("gemini-pro-orchestrator-argon"), "gemini-pro-orchestrator-argon");
    const withHeader = await read("Fetching available models...\n" + LISTING, 0);
    assert.equal(withHeader.length, LISTED_IDS.length, "a header line was read as a model");
    assert.deepEqual(await read(LISTING, 1), [], "a failed command listed models");
    assert.deepEqual(await read("", 0), []);
  }));

// The table kept for the first load before a refresh is the program's own listing as recorded: no id it names is one the CLI refuses.
test("AgyCli.ItsTableOffersNoModelTheProgramDropped", () =>
  withAgy({}, async () => {
    const dropped = pluginFacts().models.map((one) => one.id).filter((id) => !LISTED_IDS.includes(id));
    assert.deepEqual(dropped, [], "the table names models the program no longer lists");
  }));


// The reader keeps what the line says of the model: the label after the tab, and every listed line is usable (the plugin has no filter of its own).
test("AgyCli.TheListingKeepsTheLabelAndMarksEveryLineUsable", () =>
  withAgy({}, async ({ engine }) => {
    const read = async (stdout) => (await runVendor(engine, `globalThis.bvnCase = JSON.stringify(v.cliModels({ stdout: ${JSON.stringify(stdout)}, exit_code: 0 }));`)).models;
    const models = await read("gemini-4-neon-high\tGemini 4 Neon (High)\nclaude-sonnet-5-5-medium\tClaude Sonnet 5.5 (Medium)\nno-label\t\n");
    assert.deepEqual(models.map((one) => one.id), ["gemini-4-neon-high", "claude-sonnet-5-5-medium", "no-label"]);
    assert.equal(models[0].label, "Gemini 4 Neon (High)");
    assert.equal(models[1].label, "Claude Sonnet 5.5 (Medium)");
    assert.equal(models[2].label, undefined, "an empty label was kept");
    for (const one of models) {
      assert.equal(one.usable, true, `${one.id} is not marked usable`);
    }
    const recorded = await read(LISTING);
    assert.equal(recorded.length, LISTED_IDS.length);
    assert.ok(recorded.every((one) => typeof one.label === "string" && one.label !== ""), "a recorded line lost its label");
  }));

// The plugin says what its models do, and that its list is not declared complete: what `agy models` prints may depend on the account's tier.
test("AgyCli.ItsFactsDeclareTheListingsTasksAndThatItIsNotComplete", () =>
  withAgy({}, async () => {
    const facts = pluginFacts();
    assert.deepEqual(facts.listing_tasks, ["text-generation"]);
    assert.equal(facts.listing_complete, false);
    assert.equal(typeof facts.sources?.listing_complete, "string", "no source sentence for listing_complete");
  }));
