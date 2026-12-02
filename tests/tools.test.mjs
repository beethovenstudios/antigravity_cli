// How Antigravity names a tool of Beethoven's: the tools its own tools serve and the wrapper the rest are reached through.
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { pluginFacts, withAgy } from "./rig.mjs";

// A refusal of a tool the agent does not offer lists the agent's own tools as Antigravity's session writes a tool of Beethoven's server: through
// call_mcp_tool, the server and the tool's name in its arguments, so the refusal's example is that whole call.
test("VendorTool.ARefusedOpenWaveNamesTheVendorsToolOnAntigravity", () =>
  withAgy({}, async (rig) => {
    const routes = await rig.routes();
    assert.ok(routes.length > 0, "the vendor brought no route");
    const facts = pluginFacts();
    const wrapper = facts.served_tool.wrapper;
    assert.equal(wrapper.tool, "call_mcp_tool");
    assert.equal(wrapper.name, "{tool}");
    assert.equal(wrapper.server_arg, "ServerName");
    assert.equal(wrapper.name_arg, "ToolName");
    assert.equal(wrapper.input_arg, "Arguments");
    assert.equal(facts.mcp_server, "bvn");
    for (const route of routes) {
      assert.equal(route.served_tool?.wrapper?.tool, "call_mcp_tool", `${route.model}: the route does not reach a served tool through call_mcp_tool`);
      assert.equal(route.served_tool.wrapper.server_arg, "ServerName");
      assert.equal(route.served_tool.wrapper.name_arg, "ToolName");
      assert.equal(route.served_tool.server, "bvn");
    }
  }));

// A tool of Beethoven's that one of Antigravity's own tools serves is named by that tool, whether or not the agent is offered the tool, and never
// through the wrapper; a tool no tool of its own serves is named through call_mcp_tool when the agent is offered it.
test("VendorTool.ANativeToolIsNamedByItsToolOnAntigravity", () =>
  withAgy({}, async (rig) => {
    const routes = await rig.routes();
    assert.ok(routes.length > 0, "the vendor brought no route");
    const natives = { read_file: "view_file", create_file: "write_to_file", replace_text: "replace_file_content", run: "run_command", search: "grep_search" };
    for (const route of routes) {
      for (const [tool, vendorName] of Object.entries(natives)) assert.equal(route.tool_names[tool], vendorName, `${route.model}: ${tool}`);
      assert.ok(!("open_wave" in route.tool_names), "a tool no native tool serves is named by a native tool");
    }
  }));
