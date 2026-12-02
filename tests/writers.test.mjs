// The writers of the shared library the plugin's start uses (the agent definition writer and the hook's command file), called in the plugin's own
// module world, as the plugin imports them.
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { textOf } from "./harness.mjs";

const DEFINITION = 'import { definitionText } from "plugin:cli_host/lib/definition.js";';
const definitionOf = (fields, body) => textOf(DEFINITION, `text = definitionText(${fields}, ${body});`);

// The definition the plugin's writer gives for a session: the front matter's lines in the fields' order, each tool a list item, then the body.
test("AgyWriters.TheDefinitionWriterSpellsTheSessionsDefinition", async () => {
  const text = await definitionOf(String.raw`{ name: "beethoven", description: "A call served by Beethoven.",
    tools: ["view_file", "write_to_file", "replace_file_content", "run_command", "grep_search", "find_by_name", "list_dir", "read_url_content", "search_web"] }`, '"be brief"');
  assert.equal(text, "---\nname: beethoven\ndescription: A call served by Beethoven.\ntools:\n  - view_file\n  - write_to_file\n  - replace_file_content\n  - run_command\n  - grep_search\n  - find_by_name\n  - list_dir\n  - read_url_content\n  - search_web\n---\nbe brief\n");
});

// A list item YAML would read as something else is quoted as a field's value is: one that starts with a dash, one holding ": ". An empty list is
// written as one, and an empty body leaves the closing line and one line break.
test("AgyWriters.AListItemYamlWouldMisreadIsQuoted", async () => {
  const listed = await definitionOf('{ name: "beethoven", tools: ["view_file", "- dash", "a: b"] }', '"be brief"');
  assert.equal(listed, '---\nname: beethoven\ntools:\n  - view_file\n  - "- dash"\n  - "a: b"\n---\nbe brief\n');
  const empty = await definitionOf('{ name: "beethoven", tools: [] }', '""');
  assert.equal(empty, "---\nname: beethoven\ntools: []\n---\n\n");
});

// The command file the session's hooks run holds the relay's line as it came, behind an @ and ended by \r\n, and passes the word of the hook's
// moment on as its first argument. A start with no relay line still gets its file.
test("AgyWriters.TheHookCommandFileIsTheRelaysLine", async () => {
  const line = '"C:\bvn\bvn_relay.exe" hook --conf "C:\bvn_served\s1\bvn_relay.json"';
  const text = await textOf('import { hookCommandFile } from "plugin:cli_host/lib/hook_file.js";',
    `const line = ${JSON.stringify(line)};\ntext = [hookCommandFile({ hook_line: line }, true), hookCommandFile({ hook_line: line }, false), hookCommandFile(undefined, true), hookCommandFile({}, true)];`);
  assert.deepEqual(text, [`@${line} %1\r\n`, `@${line}\r\n`, "@ %1\r\n", "@ %1\r\n"]);
});
