// Files of a message on the Antigravity plugin: the language server dropped an image member it was given (recorded: it answered that no image was
// attached) and no member that carries one is known, so the plugin declares no native class and posts no file. A turn that carried files answers, at its end,
// what became of each one: its drawn text when the ask held one for it, none when it did not.
// SPDX-License-Identifier: Apache-2.0
//
// Each case runs the loopback mode on the language server double (tests/loopback.mjs), with the descriptors the host's ask carries in the turn's params.

import { test } from "node:test";
import assert from "node:assert/strict";

import { pluginFacts } from "./harness.mjs";
import { l2Turn, withLoop } from "./loopback.mjs";

/** A descriptor as the host's ask carries it. */
const descriptor = (id, drawn) => ({ id, name: `${id}.png`, class: "image", mime: "image/png", size: 4096, digest: "3f2a91c0aaaa1111",
                                    path: `/ram/sessions/attachments/17/attachment-${id.split("-")[1]}.png`, drawn_segment: drawn });

const FILES = [descriptor("17-1", "attachment:3f2a91c0aaaa:0"), descriptor("17-2", "")];
const ANSWERS = [{ id: "17-1", used: "drawn" }, { id: "17-2", used: "none" }];

// A turn's ask carries two files: the one with a drawn text is answered drawn, the one without is answered none.
test("AgyAttachments.ATurnEndAnswersEachFileDrawnOrNone", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02"]);
    const call = await rig.sendAndOpen({ route: "route_one", attachments: FILES }, 1);
    rig.srv.finish("UUID-02", l2Turn("X"));
    assert.ok(await rig.drive(() => call.done()));

    assert.ok(!call.error(), call.error());
    assert.deepEqual(call.result().attachments, ANSWERS);
  }));

// A turn with no files has no attachments member at all.
test("AgyAttachments.ATurnWithNoFilesAnswersNothing", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02"]);
    const call = await rig.sendAndOpen({ route: "route_one", attachments: [] }, 1);
    rig.srv.finish("UUID-02", l2Turn("X"));
    assert.ok(await rig.drive(() => call.done()));

    assert.ok(!call.error(), call.error());
    assert.ok(!("attachments" in call.result()), "the answer holds an attachments member");
  }));

// The files of a later turn of a kept conversation (given with that turn's ask) are answered the same way, and the first turn's none.
test("AgyAttachments.TheFilesOfALaterTurnAreAnsweredToo", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02"]);
    const one = await rig.sendAndOpen({ system: "be brief", text: "first", conversation: "files-1" }, 1);
    rig.srv.finish("UUID-02", l2Turn("X"));
    assert.ok(await rig.drive(() => one.done()));
    assert.ok(!("attachments" in one.result()), "a turn with no files answered some");

    const two = rig.send({ system: "be brief", text: "second", conversation: "files-1", attachments: FILES });
    assert.ok(await rig.messaged(2), "the second turn was never messaged");
    rig.srv.finish("UUID-02", l2Turn("X"));
    assert.ok(await rig.drive(() => two.done()));

    assert.deepEqual(two.result().attachments, ANSWERS);
  }));

/** Every key named @p names anywhere in @p value. */
function keysNamed(value, names, found = []) {
  if (value === null || typeof value !== "object") return found;
  for (const [key, inner] of Object.entries(value)) {
    if (names.includes(key)) found.push(key);
    keysNamed(inner, names, found);
  }
  return found;
}

// No native class, no size cap and no recording format are declared: no file reaches the server as it is.
test("AgyAttachments.ItDeclaresNoNativeClasses", () => {
  assert.deepEqual(keysNamed(pluginFacts(), ["attachments", "attachment_max_mb", "audio_formats"]), []);
});

// Whatever the turn carried, the message posted to the server holds its cascade and its text items alone: no image or media member is posted.
test("AgyAttachments.NoFileIsPostedToTheServer", () =>
  withLoop({}, async (rig) => {
    rig.srv.giveIds(["UUID-02"]);
    await rig.sendAndOpen({ route: "route_one", attachments: FILES }, 1);

    const sent = rig.srv.bodies("SendUserCascadeMessage").filter((body) => body !== null && typeof body === "object" && !Array.isArray(body));
    assert.equal(sent.length, 1, "the turn's message");
    for (const body of sent) {
      assert.deepEqual(Object.keys(body).sort(), ["cascadeId", "items"]);
      for (const item of body.items) assert.deepEqual(Object.keys(item), ["text"]);
    }
  }));
