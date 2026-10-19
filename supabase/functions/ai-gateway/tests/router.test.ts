import test from "node:test";
import assert from "node:assert/strict";
import { MODEL_REGISTRY, createRegistryState } from "../registry.ts";
import { eligibleForTask, inferTasks, routeTask } from "../router.ts";

const state = () => createRegistryState();

test("plain chat routes to the fast price-free default with bounded fallbacks", () => {
  const decision = routeTask({ task: "assistant_chat", locale: "ar" }, state());
  assert.equal(decision.primary?.id, "Fanar-S-1-7B");
  assert.deepEqual(decision.fallbacks.map((m) => m.id), ["Fanar-C-1-8.7B", "Fanar-Oryx-IVU-2"]);
  assert.equal(decision.fallbacks.length <= 2, true);
  assert.ok(decision.reason.includes("Fanar-S-1-7B"));
});

test("routing is deterministic across repeated calls", () => {
  const req = { task: "product_discovery" as const, locale: "en" as const };
  const a = routeTask(req, state());
  const b = routeTask(req, state());
  assert.deepEqual(a.primary?.id, b.primary?.id);
  assert.deepEqual(a.fallbacks.map((m) => m.id), b.fallbacks.map((m) => m.id));
});

test("vision requests route only to the vision-capable model", () => {
  const decision = routeTask({ task: "assistant_chat", locale: "ar", needsVision: true }, state());
  assert.equal(decision.primary?.id, "Fanar-Oryx-IVU-2");
  assert.deepEqual(decision.fallbacks, []);
});

test("tool-required chat honestly reports no eligible model for this account", () => {
  const decision = routeTask({ task: "assistant_chat", locale: "ar", needsTools: true }, state());
  assert.equal(decision.primary, null);
  assert.match(decision.reason, /No eligible model/);
  const toolsReason = decision.considered.find((c) => c.id === "Fanar-2.0-Tools");
  assert.ok(toolsReason && !toolsReason.eligible);
  assert.match(toolsReason.reason, /not available/);
});

test("translation, moderation, poetry, image and speech tasks use their specialist models", () => {
  assert.equal(routeTask({ task: "translation", locale: "ar" }, state()).primary?.id, "Fanar-3.0-Shaheen-Translate");
  assert.equal(routeTask({ task: "moderation", locale: "ar" }, state()).primary?.id, "Fanar-Guard-2");
  assert.equal(routeTask({ task: "poetry", locale: "ar" }, state()).primary?.id, "Fanar-Diwan");
  assert.equal(routeTask({ task: "image_generation", locale: "ar" }, state()).primary?.id, "Fanar-Oryx-IG-2");
  assert.equal(routeTask({ task: "tts", locale: "ar" }, state()).primary?.id, "Fanar-Aura-TTS-2");
  assert.equal(routeTask({ task: "stt", locale: "ar" }, state()).primary?.id, "Fanar-Aura-STT-1");
});

test("translation falls back to the second Shaheen model only", () => {
  const decision = routeTask({ task: "translation", locale: "en" }, state());
  assert.deepEqual(decision.fallbacks.map((m) => m.id), ["Fanar-Shaheen-MT-1"]);
});

test("disabled models drop out and the next eligible model promotes", () => {
  const decision = routeTask({ task: "assistant_chat", locale: "ar" }, createRegistryState(["Fanar-S-1-7B", "Fanar-C-1-8.7B"]));
  assert.equal(decision.primary?.id, "Fanar-Oryx-IVU-2");
  assert.deepEqual(decision.fallbacks.map((m) => m.id), ["Fanar", "Fanar-C-2-27B"]);
});

test("no-eligible cases stay honest instead of fabricating a model", () => {
  const validation = routeTask({ task: "sadiq_validate", locale: "ar" }, state());
  assert.equal(validation.primary, null);
  const research = routeTask({ task: "deep_research", locale: "ar" }, state());
  assert.equal(research.primary, null);
  const disabledAll = routeTask({ task: "translation", locale: "ar" }, createRegistryState(["Fanar-3.0-Shaheen-Translate", "Fanar-Shaheen-MT-1"]));
  assert.equal(disabledAll.primary, null);
});

test("eligibleForTask explains every rejection reason", () => {
  const registryState = state();
  const s17b = MODEL_REGISTRY.find((m) => m.id === "Fanar-S-1-7B")!;
  const wrongKind = eligibleForTask(s17b, { task: "translation", locale: "ar" }, registryState);
  assert.equal(wrongKind.eligible, false);
  assert.match(wrongKind.reason, /does not serve/);

  const unauthorized = eligibleForTask(MODEL_REGISTRY.find((m) => m.id === "Fanar-2.0-Tools")!, { task: "assistant_chat", locale: "ar" }, registryState);
  assert.equal(unauthorized.eligible, false);
  assert.match(unauthorized.reason, /not available/);

  const vision = eligibleForTask(s17b, { task: "assistant_chat", locale: "ar", needsVision: true }, registryState);
  assert.equal(vision.eligible, false);
  assert.match(vision.reason, /vision/);

  const tools = eligibleForTask(s17b, { task: "assistant_chat", locale: "ar", needsTools: true }, registryState);
  assert.equal(tools.eligible, false);
  assert.match(tools.reason, /tool calling/);

  const ok = eligibleForTask(s17b, { task: "assistant_chat", locale: "ar" }, registryState);
  assert.equal(ok.eligible, true);
});

test("inferTasks offers a grounded fallback shape for tools-required chat", () => {
  const shapes = inferTasks({ task: "assistant_chat", locale: "ar", needsTools: true });
  assert.equal(shapes.length, 2);
  assert.equal(shapes[0].needsTools, true);
  assert.equal(shapes[1].needsTools, false);
  assert.deepEqual(inferTasks({ task: "product_discovery", locale: "ar" }).length, 1);
});
