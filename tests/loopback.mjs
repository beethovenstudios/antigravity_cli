// The loopback rig of this plugin's cases: the language server of the Antigravity CLI as its captures recorded it (`agyServer`, answering every
// post the library makes to the CLI's port, in memory), and `withLoop`, the plugin loaded with that server behind the run's loopback exit, the
// serve exit answered as the scripted handler does, the processes the library starts, and `drive`, which moves the run's manual clock one poll at
// a time. A case waits on what the library does (a request the server saw, a call that ended): every wait is an event, never a quiet.
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";

import { loadProduct, server, turn } from "./cli_server.mjs";
import { fixtureText } from "./rig.mjs";

export const KPORT = 53553;
export const KHTTPS_PORT = 53552;
export const POLL_MS = 500;
/** The most polls a drive moves the clock: a guard, not a plan (a run against a stub that never answers sets BVN_DRIVE_STEPS low to fail at once). */
const DRIVE_STEPS = Number(process.env.BVN_DRIVE_STEPS ?? 200);
export const SERVICE = "/exa.language_server_pb.LanguageServerService/";
export const NEEDED = ["GetCascadeModelConfigData", "GetAllCascadeTrajectories", "GetCascadeTrajectory", "StartCascade", "SendUserCascadeMessage", "CancelCascadeInvocation"];
export const WRITING = ["StartCascade", "SendUserCascadeMessage", "CancelCascadeInvocation"];
export const RUNNING = "CASCADE_RUN_STATUS_RUNNING";
export const IDLE = "CASCADE_RUN_STATUS_IDLE";
export const MODEL = "gemini-4-hydrogen-low";

const json = (name) => JSON.parse(fixtureText(name));
const clone = (value) => JSON.parse(JSON.stringify(value));
/** The member of @p value at @p path (an array of keys), undefined when a step finds none. */
export function at(value, path) {
  let here = value;
  for (const key of path) {
    if (here === null || typeof here !== "object" || !(key in here)) return undefined;
    here = here[key];
  }
  return here;
}
/** The text at @p path, empty when there is none. */
export const textAt = (value, path) => { const found = at(value, path); return typeof found === "string" ? found : ""; };

/** The recorded hook input of the capture of two conversations at once: the first of @p moment ("pre_tool" or "pre_invocation") that fired in
 *  @p conversation (and for tool @p tool when given), cloned; undefined when none. */
export function l2Hook(conversation, moment, tool = "") {
  for (const recorded of json("loopback_l2_own_workspace.json").hook_calls ?? []) {
    if (textAt(recorded, ["input", "conversationId"]) !== conversation || recorded.moment !== moment) continue;
    if (tool !== "" && textAt(recorded, ["input", "toolCall", "name"]) !== tool) continue;
    return clone(recorded.input);
  }
  return undefined;
}
/** The recorded turn of the capture's conversation @p which ("X" or "Y"), as GetCascadeTrajectory answered it at its end; a fresh copy. */
export const l2Turn = (which) => clone(json("loopback_l2_own_workspace.json").trajectories_after[which]);

const foldersOf = (uris) => (Array.isArray(uris) ? uris.map((uri) => ({ workspaceFolderAbsoluteUri: uri, repository: {} })) : []);

/**
 * The language server of the CLI: it answers a post by its method from the recordings (the model table of the two-model capture, the CLI's own
 * conversation, the refusal each method gives a body it must refuse, the 404 of a method it lacks). A conversation it starts reads back what its
 * start asked for; once a case finishes a turn it answers the recorded trajectory the case gives. `poke` tells the case's waits that something moved.
 */
export function agyServer(poke) {
  const l4 = json("loopback_l4_two_models.json");
  const l5 = json("loopback_l5_refused_bodies.json");
  const l6 = json("loopback_l6_read_back.json");
  const summaries = json("loopback_l2_summaries.json");
  const state = { ids: [], missing: new Set(), readBackEdit: null, posted: [], faults: [], started: new Map(), status: new Map(), finished: new Map(), steps: new Map(),
    ownHidden: false, held: "", released: false, holding: false, holds: [], endedAfter: null };
  const hostId = textAt(l5, ["host", "trajectory_head", "cascadeId"]);
  const reply = (status, body) => ({ status, body: typeof body === "string" ? body : JSON.stringify(body) });

  const allSummaries = () => {
    const all = {};
    if (!state.ownHidden) all[hostId] = l5.host.summary;
    const recorded = summaries.GetAllCascadeTrajectories.trajectorySummaries["UUID-02"];
    for (const [id, start] of state.started) {
      const one = clone(recorded);
      const steps = state.steps.get(id) ?? 0;
      one.status = state.status.get(id);
      one.stepCount = steps;
      one.lastModifiedTime = `2026-10-26T02:47:${10 + steps}.000000000Z`;
      one.workspaces = foldersOf(start.workspaceUris);
      one.trajectoryMetadata.workspaces = foldersOf(start.workspaceUris);
      one.trajectoryMetadata.workspaceUris = start.workspaceUris;
      one.trajectoryMetadata.rootConversationId = id;
      if (state.finished.has(id) && state.status.get(id) === IDLE) {
        const ends = at(state.finished.get(id), ["trajectory", "executorMetadatas"]);
        if (Array.isArray(ends) && ends.length > 0) one.latestExecutorTerminationReason = ends[ends.length - 1].terminationReason;
        else delete one.latestExecutorTerminationReason;
      } else delete one.latestExecutorTerminationReason;
      all[id] = one;
    }
    return Object.keys(all).length === 0 ? {} : { trajectorySummaries: all };
  };

  const trajectory = (id) => {
    if (id === hostId) {
      if (state.ownHidden) { state.faults.push("GetCascadeTrajectory read the CLI's own conversation before the CLI had opened it"); return reply(500, {}); }
      return reply(200, { trajectory: l5.host.trajectory_head, status: l5.host.trajectory_status });
    }
    if (state.finished.has(id) && state.status.get(id) === IDLE) return reply(200, state.finished.get(id));
    if (!state.started.has(id)) { state.faults.push(`GetCascadeTrajectory named the conversation '${id}', which the server never started`); return reply(500, {}); }
    const start = state.started.get(id);
    const back = clone(l6.GetCascadeTrajectory);
    const recorded = back.trajectory;
    recorded.cascadeId = id;
    recorded.source = start.source;
    recorded.trajectoryType = start.trajectoryType;
    recorded.metadata.rootConversationId = id;
    recorded.metadata.workspaceUris = start.workspaceUris;
    recorded.metadata.workspaces = foldersOf(start.workspaceUris);
    recorded.metadata.staticConfig.agentConfig = at(start, ["customAgentSpec", "agentConfig"]);
    back.status = state.status.get(id);
    if (state.readBackEdit) state.readBackEdit(back);
    return reply(200, back);
  };

  const answer = (frame) => {
    const method = frame.path.startsWith(SERVICE) ? frame.path.slice(SERVICE.length) : "";
    let body;
    try { body = JSON.parse(frame.body); } catch (failure) { body = undefined; void failure; }
    const seen = { method: method === "" ? frame.path : method, body, port: frame.port, headers: frame.headers };
    state.posted.push(seen);
    const served = ["GetCascadeModelConfigData", "GetAllCascadeTrajectories", "GetCascadeTrajectory", "GetConversationMetadata", "StartCascade", "SendUserCascadeMessage", "CancelCascadeInvocation"];
    if (!served.includes(method) || state.missing.has(method)) { const unknown = l5.unknown.BvnNoSuchMethod.array; return reply(unknown.status, unknown.body); }
    if (body === null || typeof body !== "object" || Array.isArray(body)) { const refusal = l5.refused[method].array; return reply(refusal.status, refusal.body); }
    const id = textAt(body, ["cascadeId"]);
    if (method === "GetCascadeModelConfigData") return reply(200, l4.model_table);
    if (method === "GetAllCascadeTrajectories") return reply(200, allSummaries());
    if (method === "GetConversationMetadata") return reply(200, l6.GetConversationMetadata);
    if (method === "GetCascadeTrajectory") return trajectory(id);
    if (method === "StartCascade") {
      if (state.ids.length === 0) { state.faults.push("the case gave the server no id for another conversation"); return reply(500, {}); }
      const started = state.ids.shift();
      state.started.set(started, body);
      state.status.set(started, IDLE);
      return reply(200, { cascadeId: started });
    }
    if (!state.started.has(id)) { state.faults.push(`${method} named the conversation '${id}', which the server never started`); return reply(500, {}); }
    if (method === "SendUserCascadeMessage") {
      state.status.set(id, RUNNING);
      state.finished.delete(id);
      state.steps.set(id, (state.steps.get(id) ?? 0) + 1);
      return reply(200, {});
    }
    state.status.set(id, IDLE);  // CancelCascadeInvocation: the conversation stops; what its trajectory then shows is the case's to finish
    return reply(200, {});
  };

  const self = {
    state,
    hostId,
    /** The loopback exit's answer to one post: held while the case holds that method. */
    handle(frame) {
      if (state.endedAfter !== null && state.endedAfter()) {
        state.posted.push({ method: frame.path.startsWith(SERVICE) ? frame.path.slice(SERVICE.length) : frame.path, body: undefined, port: frame.port, headers: frame.headers, unreached: true });
        poke();
        return { refused: true, error: "nothing listens on the port" };
      }
      const prefix = SERVICE + state.held;
      if (state.held !== "" && !state.released && frame.path === prefix) {
        state.held = "";
        state.holding = true;
        poke();
        return new Promise((resolve) => { state.holds.push(() => { state.holding = false; resolve(answer(frame)); poke(); }); });
      }
      const out = answer(frame);
      poke();
      return out;
    },
    giveIds: (ids) => { state.ids.push(...ids); },
    lack: (method) => { state.missing.add(method); },
    editReadBack: (edit) => { state.readBackEdit = edit; },
    /** Changes the CLI's own conversation as GetCascadeTrajectory answers it, before the first post. */
    editHost: (edit) => { edit(l5.host.trajectory_head); },
    hideOwnConversation: () => { state.ownHidden = true; },
    openOwnConversation: () => { state.ownHidden = false; poke(); },
    ownOpen: () => !state.ownHidden,
    /** From now on the next post to @p method is not answered until release(): a server slow to answer that one request. */
    hold: (method) => { state.held = method; state.released = false; },
    holding: () => state.holding,
    release() { state.released = true; for (const go of state.holds.splice(0)) go(); poke(); },
    /** The init line the CLI prints on stdout once its own conversation is open, naming that conversation. */
    initLine() {
      const line = JSON.parse(fixtureText("loopback_host_init.ndjson").split(/\r?\n/).find((one) => one.trim() !== ""));
      line.conversation_id = hostId;
      return `${JSON.stringify(line)}\n`;
    },
    hostHead: () => l5.host.trajectory_head,
    step(id) { state.steps.set(id, (state.steps.get(id) ?? 0) + 1); poke(); },
    /** The turn of the conversation @p id ended as the recorded GetCascadeTrajectory answer @p after shows. */
    finish(id, after) {
      // A conversation messaged more than once has one user-input step and its answer for each message: the recorded turn is repeated for the turns beyond the first.
      const messages = state.posted.filter((one) => one.method === "SendUserCascadeMessage" && one.body !== null && typeof one.body === "object" && !Array.isArray(one.body) && textAt(one.body, ["cascadeId"]) === id).length;
      const steps = at(after, ["trajectory", "steps"]);
      if (messages > 1 && Array.isArray(steps)) {
        after = clone(after);
        after.trajectory.steps = Array.from({ length: messages }, () => clone(steps)).flat();
      }
      state.status.set(id, IDLE); state.finished.set(id, after); state.steps.set(id, (state.steps.get(id) ?? 0) + 1); poke(); },
    posted: () => state.posted,
    bodies: (method) => state.posted.filter((one) => one.method === method).map((one) => one.body),
    /** How many requests to @p method carried a JSON object (the ones that did something, not a readiness question). */
    acted: (method) => self.bodies(method).filter((body) => body !== null && typeof body === "object" && !Array.isArray(body)).length,
    /** Whether some request to @p method carried a body that is not an object: the question the readiness check asks. */
    probed: (method) => self.bodies(method).some((body) => body === null || typeof body !== "object" || Array.isArray(body)),
    /** The place in posted() of the first request to @p method naming the conversation @p id, at or after @p from; the number of posts when none. */
    first(method, id, from = 0) {
      for (let i = from; i < state.posted.length; i += 1) if (state.posted[i].method === method && textAt(state.posted[i].body, ["cascadeId"]) === id) return i;
      return state.posted.length;
    },
    /** Whether a post to @p method naming @p id was made. */
    posts: (method, id) => self.first(method, id) < state.posted.length,
    faults: () => state.faults,
    /** The StartCascade requests that started a conversation. */
    starts: () => self.bodies("StartCascade").filter((body) => body !== null && typeof body === "object" && !Array.isArray(body)),
    /** The last body of @p method that is an object: the request that did something. */
    lastObject: (method) => self.bodies(method).filter((body) => body !== null && typeof body === "object" && !Array.isArray(body)).at(-1),
  };
  return self;
}

/** The text of the message the body of SendUserCascadeMessage carries, empty when it carries none. */
export const messageText = (body) => { const items = at(body, ["items"]); return Array.isArray(items) && items.length > 0 ? String(items[0].text ?? "") : ""; };
/** The header @p name among @p headers (an array of [name, value]), or empty. */
export const headerOf = (headers, name) => (headers.find(([key]) => key === name) ?? [])[1] ?? "";

/** The command a group of hooks names for @p event, nested in a "hooks" list or held directly. */
export function hookCommandOf(hooks, event) {
  if (hooks === null || typeof hooks !== "object") return "";
  const group = Object.values(hooks)[0];
  if (group === null || typeof group !== "object" || !Array.isArray(group[event]) || group[event].length === 0) return "";
  const entry = group[event][0];
  const hook = entry.hooks ? entry.hooks[0] : entry;
  return String(hook.command ?? "");
}

/** The workspace URI the library names for the folder @p dir. */
export const uriOf = (dir) => (dir.startsWith("/") ? `file://${dir}` : `file:///${dir}`);

/** The model text an ask carries to the registrar (a post's turn). */
export const message = (role, content, segments = []) => ({ role, content, text: content, segments });

/**
 * The plugin loaded on the library with the language server double behind the loopback exit. @p options as loadProduct's (edit, settings,
 * librarySettings, ...). `rig.send(spec)` posts a call (spec: text, model, effort, role, system, earlier, agent, conversation, route,
 * roleEfforts, segments) and answers a handle `{ done(), result(), stop(), promise }`; `rig.up(i)` waits for the i-th process and names its port in its
 * log; `rig.drive(done)` moves the clock a poll at a time until @p done holds.
 */
export async function withLoop(options, body) {
  const vendor = await loadProduct(options);
  const { engine } = vendor;
  let srv;
  try { srv = agyServer(() => engine.poke()); } catch (failure) { engine.stop(); throw failure; }
  engine.onExit("loopback", (frame) => srv.handle(frame));
  const children = [];
  const opens = [];
  const handler = { serves: [], verdict: { allow: true }, spawns: [], dones: [] };
  engine.onExit("serve", (frame) => {
    switch (frame.op) {
      case "open_key":
        opens.push(frame);
        engine.poke();
        return { ok: true, stage_root: `/ram/stage/${frame.key}/project`, working_dir: "Your project is your working directory.", server_name: "bvn", served: options.served ?? [] };
      case "serve":
        handler.serves.push(frame);
        engine.poke();
        return typeof handler.verdict === "function" ? handler.verdict(frame) : handler.verdict;
      case "spawn": handler.spawns.push(frame); engine.poke(); return { allow: true };
      case "done": handler.dones.push(frame); engine.poke(); return {};
      case "bind": return { ok: true };
      default: return {};
    }
  });
  const spawnedAll = [];
  engine.onExit("spawn", (child) => {
    child.listen(KHTTPS_PORT);
    child.listen(KPORT);
    spawnedAll.push(child);
    // A child the library kills ends with its kill.
    child.onKilled(() => { if (!child.exited) child.exit(0); });
    engine.poke();
  });
  const sends = [];
  const polls = () => engine.timers.filter((one) => one.delay_ms === POLL_MS).length;
  const rig = {
    engine, vendor, srv, opens, handler, spawnedAll, children: spawnedAll,
    /** Posts one call; answers a handle. */
    send(spec = {}) {
      const route = spec.route ?? "agy_route";
      const text = spec.text ?? "reply with the word ready";
      const messages = [...(spec.system === undefined || spec.system === "" ? (spec.system === "" ? [] : [message("system", "be brief")]) : [message("system", spec.system)]),
        ...(spec.earlier ?? []), message("user", text, spec.segments ?? [])];
      const handle = { finished: false, answer: null, ending: null };
      handle.ready = (async () => {
        let token;
        if (spec.agent !== undefined) token = (await engine.agent(spec.agent)).token;
        const extra = { route, route_key: `${route}.ini`, model: spec.model ?? MODEL, messages, conversation: spec.conversation ?? "", role: spec.role ?? "file_worker" };
        if (spec.effort) extra.effort = spec.effort;
        if (spec.heartbeat_note_ms) extra.heartbeat_note_ms = spec.heartbeat_note_ms;
        if (spec.attachments) extra.attachments = spec.attachments;
        const call = engine.post(turn(vendor, text, extra), token);
        handle.call = call;
        call.catch(() => {});
        call.then((answered) => answered, (failure) => failure).then((answered) => {
          handle.finished = true;
          handle.answer = answered?.body ?? { error: String(answered?.message ?? JSON.stringify(answered?.refused ?? answered)) };
          engine.poke();
        });
        return { call };
      })();
      handle.ready.catch(() => {});
      handle.done = () => handle.finished;
      handle.result = () => handle.answer ?? {};
      handle.error = () => String(handle.answer?.error ?? "");
      handle.content = () => String(handle.answer?.content ?? handle.answer?.text ?? "");
      handle.stop = async () => { const { call } = await handle.ready; engine.stop_turn(await call.asked).catch(() => {}); };
      handle.awaitDone = () => engine.changed(() => handle.finished, "the call to end");
      sends.push(handle);
      return handle;
    },
    /** The i-th process the library started (waits). */
    async child(index = 0) {
      await engine.changed(() => spawnedAll.length > index, `process ${index}`);
      return spawnedAll[index];
    },
    logPath(index) { const argv = spawnedAll[index].argv ?? []; const place = argv.indexOf("--log-file"); return place >= 0 ? argv[place + 1] : ""; },
    /** Waits for process @p index and seeds the CLI's recorded log where its start named it, so the log names the port; prints the init line. */
    async up(index = 0, { init = true } = {}) {
      const child = await rig.child(index);
      const log = rig.logPath(index);
      assert.notEqual(log, "", `process ${index} was started with no --log-file`);
      engine.folderSeed(log, fixtureText("loopback_cli_log.txt"));
      if (init && srv.ownOpen()) child.line(srv.initLine().trimEnd());
      return child;
    },
    settle: () => engine.ask("account", "status", {}),
    /** Moves the clock a poll at a time until @p done holds: advance, wait for the next poll timer, then for the poll's posts to be answered. */
    async drive(done, steps = DRIVE_STEPS) {
      for (let taken = 0; taken < steps; taken += 1) {
        if (done()) return true;
        const before = polls();
        engine.advance(POLL_MS);
        await engine.changed(() => done() || polls() > before, "the library's next poll timer or the end of the step");
        for (;;) {
          await engine.changed(() => done() || engine.postsInFlight() === 0, "the posts in flight to be answered");
          await rig.settle();
          if (done() || engine.postsInFlight() === 0) break;
        }
      }
      return done();
    },
    /** Moves the clock @p count polls, waiting after each for the library's next timer. */
    async tick(count) {
      for (let i = 0; i < count; i += 1) {
        const before = polls();
        engine.advance(POLL_MS);
        await engine.changed(() => polls() > before, "the library's next poll timer");
        for (;;) {
          await engine.changed(() => engine.postsInFlight() === 0, "the posts in flight to be answered");
          await rig.settle();
          if (engine.postsInFlight() === 0) break;
        }
      }
    },
    /** Moves the clock until the server has been messaged @p count times. */
    messaged: (count) => rig.drive(() => srv.acted("SendUserCascadeMessage") >= count),
    /** Moves the clock until the server has started @p count conversations. */
    started: (count) => rig.drive(() => srv.acted("StartCascade") >= count),
    /** Sends @p spec and moves the clock until the server has been messaged @p nth times; the first call also starts the process and names the log. */
    async sendAndOpen(spec, nth) {
      const call = rig.send(spec);
      if (nth === 1) await rig.up(0);
      assert.ok(await rig.messaged(nth), `the call number ${nth} was never messaged to its conversation`);
      return call;
    },
    /** The folder a one-shot call works in: the folder its command file was written in. */
    async textDir() {
      const writes = (await engine.folderLog()).writes.filter((path) => path.endsWith("/bvn_hook.cmd"));
      return writes.length === 0 ? "" : writes[0].slice(0, -"/bvn_hook.cmd".length);
    },
    /** The folder the process @p index was started in (its log's folder). */
    processDir: (index) => rig.logPath(index).replace(/\/agy\.log$/, ""),
    /** The folder the @p nth session works in: the folder its hooks file was written in (the process's own hooks sit in its stage). */
    async openDir(nth = 0) {
      const writes = (await engine.folderLog()).writes.filter((path) => path.endsWith("/.agents/hooks.json") && !path.startsWith("/ram/stage/"));
      return writes[nth] === undefined ? "" : writes[nth].slice(0, -"/.agents/hooks.json".length);
    },
    /** The text of the file at @p path of the plugin's disk, undefined when it was never written. */
    async file(path) { const read = await engine.folderRead(path); return read.text === undefined || read.text === null ? undefined : read.text; },
    /** What the hook command printed for @p input on relay key number @p key, naming the moment @p moment: { out, exit_code, body }. */
    async hookPrint(moment, input, key = 0) {
      const printed = await engine.hook(`run-key-${key + 1}`, typeof input === "string" ? input : JSON.stringify(input), moment);
      let body;
      try { body = JSON.parse(printed.out); } catch (failure) { body = undefined; void failure; }
      return { out: printed.out, exit_code: printed.exit_code, body };
    },
    topic: (name) => `plugin.${vendor.id}.${name}`,
    told: (name) => engine.bus.filter((line) => line.bus === rig.topic(name)).length,
    toldAbout: (name) => engine.bus.filter((line) => line.bus === rig.topic(name)).map((line) => JSON.stringify(line.payload)),
    ended: (index) => Boolean(spawnedAll[index]?.killed || spawnedAll[index]?.exited),
    /** The folder of the i-th session's open (its serve frame's key names its stage); the folder the conversation works in is the one its hooks sit in. */
    async writtenPaths(suffix) { return (await engine.folderLog()).writes.filter((path) => path.endsWith(suffix)); },
    async written(suffix, nth = 0) {
      const writes = await rig.writtenPaths(suffix);
      return writes[nth] === undefined ? undefined : (await engine.folderRead(writes[nth])).text;
    },
    noFaults() { assert.deepEqual(srv.faults(), []); },
  };
  try {
    return await body(rig);
  } finally {
    srv.release();
    for (const child of spawnedAll) if (!child.exited) child.exit(0);
    engine.stop();
  }
}

// ---- the text mode and the hooks -------------------------------------------------------------------------------------------------------

/** The moment word of a recorded hook input, read off its members: the hook before a model call names the call's number, the hook after a tool adds
 *  the tool's error text, and the hook before a tool has neither. */
export function momentOf(input) {
  if ("invocationNum" in input) return "pre_model";
  return "error" in input ? "post_tool" : "pre_tool";
}

/** The @p nth recorded input of moment @p moment (and, for a tool's moments, of tool @p tool), or undefined. */
export function findHook(inputs, moment, tool, nth = 0) {
  let left = nth;
  for (const input of inputs) {
    if (momentOf(input) !== moment) continue;
    if (moment !== "pre_model" && input.toolCall?.name !== tool) continue;
    if (left === 0) return input;
    left -= 1;
  }
  return undefined;
}

/** @p value with every "<session>" in its texts replaced by @p dir and every backslash by a slash (a recorded input names the folder the recording
 *  ran in, and a case names its own); a copy. */
export function nameTheSession(value, dir) {
  if (typeof value === "string") {
    let text = value.replaceAll("<session>", dir);
    if (text.includes(dir)) text = text.replaceAll("\\", "/");
    return text;
  }
  if (Array.isArray(value)) return value.map((one) => nameTheSession(one, dir));
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, nameTheSession(one, dir)]));
  return value;
}

/** The lines of the recorded file @p file, parsed, each a JSON object. */
export function recordedLines(file) {
  const lines = fixtureText(file).split(/\r?\n/).filter((line) => line.trim() !== "");
  assert.ok(lines.length > 0, `no recorded lines in ${file}`);
  return lines;
}
export const recordedObjects = (file) => recordedLines(file).map((line) => JSON.parse(line));

/** The tool hook of the recorded inputs @p hooks for the step of @p update in @p conversation, or one made of the step the stream shows. */
function hookForStep(hooks, update, conversation) {
  const step = update.step_index ?? -1;
  for (const input of hooks) {
    if (momentOf(input) === "pre_tool" && input.stepIdx === step && input.conversationId === conversation) return input;
  }
  return { conversationId: conversation, stepIdx: step, toolCall: { name: update.tool_name ?? "", args: update.tool_info?.parameters ?? {} } };
}

/** Plays the CLI's lines @p lines to the process @p child of a one-shot call. The hook before each tool step is sent before the line that first shows
 *  the step, as the CLI fires it before the tool starts; each answer is kept in @p answers. */
export async function playTextStream(rig, child, lines, hooks, answers = []) {
  const hooked = new Set();
  const dir = await rig.textDir();
  for (const text of lines) {
    let line;
    try { line = JSON.parse(text); } catch (failure) { line = undefined; void failure; }
    if (line && line.event === "step_update") {
      const update = line.step_update;
      if (update.step_type === "tool" && update.state === "ACTIVE" && !hooked.has(update.step_index ?? -1)) {
        hooked.add(update.step_index ?? -1);
        const input = nameTheSession(hookForStep(hooks, update, update.conversation_id ?? ""), dir);
        answers.push(await rig.hookPrint("pre_tool", input));
      }
    }
    child.raw(`${text}\n`);
    await rig.settle();
  }
  return answers;
}

/** The events the plugin's reader gives for the recorded stream @p file, line after line with the state carried. */
export async function eventsOf(engine, runVendor, file) {
  return runVendor(engine, `const lines = ${JSON.stringify(recordedLines(file))};\nconst events = [];\nlet state = {};\nfor (const line of lines) {\n  const read = v.cliLine({ line, state });\n  state = read.state;\n  for (const event of read.events) events.push(event);\n}\nglobalThis.bvnCase = JSON.stringify(events);\n`);
}
