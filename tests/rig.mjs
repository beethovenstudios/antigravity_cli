// The rig of this plugin's cases: the plugin loaded on the cli_host library (loadProduct), the processes it spawns and the helpers every case file
// shares. The loopback driver of the server mode is in loopback.mjs.
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { loadProduct, server, turn } from "./cli_server.mjs";
import { pluginDir, pluginFacts } from "./harness.mjs";

/** The facts with the one-shot text mode proven, the server and conversation modes not and no shared process: a plain call takes the text mode. */
export function textModeOnly(facts) {
  facts.modes.text.served = "proven";
  facts.modes.server.served = "unproven";
  facts.modes.conversation.served = "unproven";
  delete facts.process;
}

/** The text and the parsed lines of the recording @p file. */
export const fixtureText = (file) => readFileSync(join(pluginDir, "tests", "fixtures", file), "utf8");
export const recordedJson = (file) => fixtureText(file).split(/\r?\n/).filter((line) => line.trim() !== "").map((line) => JSON.parse(line));

/** The shared names of the product's models.ini: name to the members of its section. */
export function sharedNames(text) {
  const names = new Map();
  let section = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
    const header = /^\[(.+)\]$/.exec(line);
    if (header) { section = {}; names.set(header[1], section); continue; }
    const pair = /^([^=]+?)\s*=\s*(.*)$/.exec(line);
    if (pair && section) section[pair[1]] = pair[2];
  }
  return names;
}

/**
 * Runs @p body on the plugin loaded with @p options (edit, textMode, settings, librarySettings, programs, searchFolders); the spawned processes are
 * kept: `rig.server(i)` waits for the i-th and answers its made-up server.
 */
export async function withAgy(options, body) {
  const { edit, textMode, ...rest } = options;
  const vendor = await loadProduct({ ...rest, edit: textMode || edit ? (facts) => { if (textMode) textModeOnly(facts); if (edit) edit(facts); } : undefined });
  const { engine } = vendor;
  const servers = [];
  engine.onExit("spawn", (child) => { servers.push(child); engine.poke(); });
  const rig = {
    engine, vendor, servers, id: vendor.id,
    post(text, extra = {}) {
      const call = engine.post(turn(vendor, text, { model: "gemini-4-hydrogen-high", ...extra }));
      call.catch(() => {});
      return call;
    },
    async server(index = 0) {
      await engine.changed(() => servers.length > index, `process ${index} of a call`);
      return server(servers[index]);
    },
    routes: async () => (await engine.routes(5000)).body.routes,
    settle: () => engine.ask("account", "status", {}),
    async written(suffix, nth = 0) {
      const writes = (await engine.folderLog()).writes.filter((path) => path.endsWith(suffix));
      return writes[nth] === undefined ? undefined : (await engine.folderRead(writes[nth])).text;
    },
  };
  try {
    return await body(rig);
  } finally {
    engine.stop();
  }
}
export { assert, pluginFacts };
