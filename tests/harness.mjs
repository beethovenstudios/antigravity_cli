// What the cases share: the plugin loaded into the engine's run mode on the cli_host library, its facts and manifest, and a module run in the
// plugin's own world.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { facts as pluginFacts, loadProduct, manifest, pluginDir } from "./cli_server.mjs";

export { manifest, pluginDir, pluginFacts };

export const ID = "antigravity_cli";
/** The committed text of a file of the plugin, and the same parsed. */
export const pluginText = (relative) => readFileSync(join(pluginDir, relative), "utf8");
export const pluginJson = (relative) => JSON.parse(pluginText(relative));
/** The committed recording @p file of the plugin as text; empty when there is none. */
export function recording(file) {
  try { return readFileSync(join(pluginDir, "tests", "fixtures", file), "utf8"); } catch (failure) {
    console.error(`no recording ${file}: ${failure.message}`);
    return "";
  }
}

/** Runs @p body on the plugin loaded with @p options (edit, settings, librarySettings, programs, host); the engine is stopped when it ends. */
export async function withAgy(options, body) {
  const vendor = await loadProduct(options);
  try {
    return await body({ engine: vendor.engine, vendor });
  } finally {
    vendor.engine.stop();
  }
}

/** Runs @p source as a module of the plugin's own world (imports of "./lib/vendor.js" as `v`); answers the JSON it leaves in globalThis.bvnCase. The
 *  host answers the plugin's own facts file and nothing else. */
export async function runVendor(engine, source) {
  const text = readFileSync(join(pluginDir, "cli.json"), "utf8");
  engine.onExit("module_op", (frame) => (frame.op === "asset.read" ? { ok: true, result: { text }, error_token: "" } : { ok: false, result: null, error_token: "unavailable" }));
  const answer = await engine.script(`import * as v from "./lib/vendor.js";\nif (typeof globalThis.console === "undefined") { globalThis.console = { log() {}, warn() {}, error() {} }; }\n${source}`);
  if (answer.error !== undefined) throw new Error(answer.error);
  return answer.value;
}

/** What the plugin's module gives for the JavaScript expression @p expression, run in a fresh engine. */
export async function said(expression) {
  let value;
  await withAgy({}, async ({ engine }) => { value = await runVendor(engine, `globalThis.bvnCase = JSON.stringify(${expression});`); });
  return value;
}

/** The text a writer of the library gives: @p body leaves it in `text`, after @p imports. */
export async function textOf(imports, body) {
  let value;
  await withAgy({}, async ({ engine }) => { value = await runVendor(engine, `${imports}\nlet text;\n${body}\nglobalThis.bvnCase = JSON.stringify(text);\n`); });
  return value;
}
