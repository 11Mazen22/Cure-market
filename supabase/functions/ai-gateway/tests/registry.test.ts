import test from "node:test";
import assert from "node:assert/strict";
import {
  MODEL_REGISTRY,
  SEEDED_AVAILABLE_IDS,
  createRegistryState,
  findModel,
  refreshAvailability,
  registryView,
} from "../registry.ts";

test("the registry carries the full documented Fanar catalog with unique ids", () => {
  const ids = MODEL_REGISTRY.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(MODEL_REGISTRY.length, 23);
  for (const model of MODEL_REGISTRY) {
    assert.ok(model.apiModel.length > 0, model.id);
    assert.ok(model.label.length > 0, model.id);
    assert.ok(model.endpoint.startsWith("/v1/"), model.id);
    assert.ok(model.rateLimit.rpm !== undefined || model.rateLimit.rpd !== undefined, model.id);
  }
});

test("every documented specialist capability has a registered model", () => {
  const kinds = new Set(MODEL_REGISTRY.map((m) => m.kind));
  for (const kind of ["chat", "translation", "moderation", "poetry", "image_generation", "tts", "stt", "streaming_transcription", "validation", "deep_research"]) {
    assert.ok(kinds.has(kind as never), `missing kind ${kind}`);
  }
});

test("seeded availability equals the live-probe verdicts only", () => {
  assert.equal(SEEDED_AVAILABLE_IDS.length, 14);
  const seeded = new Set(SEEDED_AVAILABLE_IDS);
  for (const id of ["Fanar-S-1-7B", "Fanar-C-1-8.7B", "Fanar-C-2-27B", "Fanar", "Fanar-Sadiq", "Islamic-RAG", "Fanar-Oryx-IVU-2", "Fanar-Guard-2", "Fanar-Diwan", "Fanar-Oryx-IG-2", "Fanar-Aura-TTS-2", "Fanar-Aura-STT-1", "Fanar-3.0-Shaheen-Translate", "Fanar-Shaheen-MT-1"]) {
    assert.ok(seeded.has(id), `expected ${id} routable`);
  }
  for (const id of ["Fanar-2.0-Tools", "Fanar-Agentic", "Fanar-Sadiq-Agentic", "Fanar-Sadiq-2", "Fanar-Sadiq-2-Validate", "Fanar-Sadiq-TTS-1", "Fanar-Aura-STT-LF-1", "Fanar-3.0-Aura-Transcribe", "Fanar-Sadiq-2-DeepResearch"]) {
    assert.ok(!seeded.has(id), `expected ${id} NOT routable`);
  }
});

test("unauthorized models stay registered and visible with their reason", () => {
  const view = registryView(createRegistryState());
  const tools = view.find((m) => m.id === "Fanar-2.0-Tools")!;
  assert.equal(tools.availability, "not_authorized");
  assert.equal(tools.routable, false);
  assert.match(tools.availabilityDetail ?? "", /not authorized/i);
});

test("createRegistryState honors operator disables and force-enables", () => {
  const disabled = createRegistryState(["Fanar-S-1-7B"]);
  assert.ok(!disabled.available.has("Fanar-S-1-7B"));
  const view = registryView(disabled);
  assert.equal(view.find((m) => m.id === "Fanar-S-1-7B")!.availability, "disabled");
  assert.equal(view.find((m) => m.id === "Fanar-S-1-7B")!.routable, false);

  const forced = createRegistryState([], ["Fanar-2.0-Tools"]);
  assert.ok(forced.available.has("Fanar-2.0-Tools"));
});

test("refresh never downgrades live-verified models omitted from provider listing", () => {
  const state = createRegistryState();
  const refreshed = refreshAvailability(state, { providerModelIds: ["Some-Unknown-Model"], now: 1234 });
  assert.ok(refreshed.available.has("Fanar-S-1-7B"));
  assert.ok(refreshed.available.has("Fanar-Aura-TTS-2"));
  assert.equal(refreshed.refreshedAt, 1234);
  assert.ok(refreshed.providerListed!.has("Some-Unknown-Model"));
});

test("provider listing upgrades not_probed models but never not_authorized ones", () => {
  const state = createRegistryState();
  const refreshed = refreshAvailability(state, {
    providerModelIds: ["Fanar-Sadiq-TTS-1", "Fanar-2.0-Tools", "Fanar-S-1-7B", "Fanar-3.0-Aura-Transcribe"],
    now: 1,
  });
  assert.ok(refreshed.available.has("Fanar-Sadiq-TTS-1")); // not_probed + listed → routable
  assert.ok(refreshed.available.has("Fanar-3.0-Aura-Transcribe"));
  assert.ok(!refreshed.available.has("Fanar-2.0-Tools")); // not_authorized stays out even when listed
});

test("refresh applies operator overrides last", () => {
  const state = createRegistryState();
  const refreshed = refreshAvailability(state, { disable: ["Fanar-S-1-7B"], forceEnable: ["Fanar-2.0-Tools"], now: 5 });
  assert.ok(!refreshed.available.has("Fanar-S-1-7B"));
  assert.ok(refreshed.available.has("Fanar-2.0-Tools"));
  // Disable wins over force-enable.
  const both = refreshAvailability(createRegistryState(), { disable: ["Fanar-2.0-Tools"], forceEnable: ["Fanar-2.0-Tools"], now: 6 });
  assert.ok(!both.available.has("Fanar-2.0-Tools"));
});

test("registryView is honest about routability and provider listing", () => {
  const view = registryView(createRegistryState());
  assert.equal(view.length, MODEL_REGISTRY.length);
  for (const model of view) {
    assert.equal(model.routable, model.availability === "available");
    assert.equal(model.providerListed, null); // no refresh yet
  }
});

test("findModel matches both registry id and api model id", () => {
  assert.equal(findModel("Fanar-S-1-7B")?.id, "Fanar-S-1-7B");
  assert.equal(findModel("Islamic-RAG")?.id, "Islamic-RAG");
  assert.equal(findModel("nope"), undefined);
});
