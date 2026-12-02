// Activity reported by Antigravity's loopback poll stamps a heartbeat onto the caller's watch.
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { l2Turn, withLoop } from "./loopback.mjs";

// The caller's watch is the host's own object; the run mode's registrar post carries the turn's `watched` flag and `heartbeat_note_ms`, and the library's
// heartbeat is its own event: a poll that finds the conversation taking a step reaches the library as a heartbeat line the engine says.
test("CliHeartbeat.AgyActivityIsAHeartbeat", () =>
  withLoop({}, async (rig) => {
    const server = rig.srv;
    server.giveIds(["UUID-02"]);
    const call = await rig.sendAndOpen({ route: "route_one", heartbeat_note_ms: 5000 }, 1);
    const asked = await call.ready;
    const polls = server.acted("GetAllCascadeTrajectories");
    assert.ok(await rig.drive(() => server.acted("GetAllCascadeTrajectories") > polls));
    server.step("UUID-02");
    const notes = () => asked.call.deltas.filter((delta) => delta.heartbeat !== undefined).map((delta) => delta.heartbeat);
    assert.ok(await rig.drive(() => notes().length >= 1), "agy activity did not stamp a heartbeat");

    server.finish("UUID-02", l2Turn("X"));
    assert.ok(await rig.drive(() => call.done()));
    assert.ok(!call.error(), call.error());
  }));
