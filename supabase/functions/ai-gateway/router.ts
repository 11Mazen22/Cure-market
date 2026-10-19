/**
 * ai-gateway — Auto routing engine.
 *
 * The UI never asks a user to pick a model. This module decides which
 * registered model serves a task, and which fallbacks are acceptable, based on:
 *
 *   1. capability match (task class + required features),
 *   2. current availability (evidence-based registry state),
 *   3. provider rate-limit class (rpm vs rpd — daily-quota models are reserved
 *      for tasks that REQUIRE them),
 *   4. priority within the task class,
 *   5. deterministic tie-breaks (priority, then id) so routing is testable.
 *
 * If nothing eligible exists the decision is `null` — the caller must return
 * an accurate "no eligible model" error. The router never fabricates an
 * available model and never silently substitutes a task it cannot perform.
 */

import { MODEL_REGISTRY, type RegistryState, type RegisteredModel } from "./registry.ts";
import type { AiTask, Locale } from "./types.ts";

export interface RoutingRequest {
  task: AiTask;
  locale: Locale;
  needsTools?: boolean;
  needsVision?: boolean;
  needsThinking?: boolean;
  stream?: boolean;
  /** Prefer lower-latency models (short interactive chat). Default: true. */
  preferLowLatency?: boolean;
}

export interface RouteCandidate {
  id: string;
  eligible: boolean;
  reason: string;
  priority: number;
}

export interface RouteDecision {
  primary: RegisteredModel | null;
  fallbacks: RegisteredModel[];
  reason: string;
  considered: RouteCandidate[];
}

const TASK_KIND: Record<AiTask, RegisteredModel["kind"]> = {
  assistant_chat: "chat",
  product_discovery: "chat",
  order_support: "chat",
  prescription_support: "chat",
  admin_summary: "chat",
  translation: "translation",
  moderation: "moderation",
  poetry: "poetry",
  image_generation: "image_generation",
  tts: "tts",
  stt: "stt",
  sadiq_validate: "validation",
  deep_research: "deep_research",
};

/** Tasks whose physical latency makes them unsuitable as interactive defaults. */
const SLOW_BY_DESIGN = new Set<string>(["Fanar-Diwan"]);

export function eligibleForTask(
  model: RegisteredModel,
  req: RoutingRequest,
  state: RegistryState,
): RouteCandidate {
  if (!state.available.has(model.id)) {
    return { id: model.id, eligible: false, reason: "not available for this account", priority: model.priority };
  }
  if (model.kind !== TASK_KIND[req.task]) {
    return { id: model.id, eligible: false, reason: `kind ${model.kind} does not serve ${req.task}`, priority: model.priority };
  }
  if (req.needsTools && !model.capabilities.includes("tools")) {
    return { id: model.id, eligible: false, reason: "tool calling not supported by this model", priority: model.priority };
  }
  if (req.needsVision && !model.capabilities.includes("vision")) {
    return { id: model.id, eligible: false, reason: "vision input not supported by this model", priority: model.priority };
  }
  if (req.needsThinking && !model.capabilities.includes("thinking")) {
    return { id: model.id, eligible: false, reason: "thinking mode not supported by this model", priority: model.priority };
  }
  if (req.stream && model.kind === "chat" && !model.capabilities.includes("streaming")) {
    return { id: model.id, eligible: false, reason: "streaming not supported by this model", priority: model.priority };
  }
  return { id: model.id, eligible: true, reason: "eligible", priority: model.priority };
}

function score(model: RegisteredModel, req: RoutingRequest): number {
  let value = model.priority;
  if (req.preferLowLatency !== false) {
    // Chat models with only a daily quota are expensive; demote them unless
    // the task cannot be served by a per-minute model.
    if (model.rateLimit.rpd !== undefined && model.rateLimit.rpm === undefined) value += 15;
    if (SLOW_BY_DESIGN.has(model.id)) value += 10;
    if (model.capabilities.includes("references")) value += 5; // Sadiq family: slower
  }
  return value;
}

export function routeTask(req: RoutingRequest, state: RegistryState): RouteDecision {
  const considered = MODEL_REGISTRY.map((model) => eligibleForTask(model, req, state));
  const byId = new Map(MODEL_REGISTRY.map((m) => [m.id, m]));
  const eligible = considered
    .filter((c) => c.eligible)
    .map((c) => byId.get(c.id)!)
    .sort((a, b) => {
      const diff = score(a, req) - score(b, req);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

  if (eligible.length === 0) {
    return {
      primary: null,
      fallbacks: [],
      reason: `No eligible model for ${req.task} (${req.needsTools ? "tools, " : ""}${req.needsVision ? "vision, " : ""}locale ${req.locale}) is currently available for this provider account.`,
      considered,
    };
  }

  const [primary, ...rest] = eligible;
  return {
    primary,
    // Fallbacks: same task kind, at most 2, to bound spend and latency.
    fallbacks: rest.slice(0, 2),
    reason: `Auto-selected ${primary.id} for ${req.task} (priority ${primary.priority}${req.needsTools ? ", tools required" : ""}).`,
    considered,
  };
}

/** Map a free-form gateway request to one or more task classes to try, in order. */
export function inferTasks(req: RoutingRequest): RoutingRequest[] {
  if (req.task === "assistant_chat" && req.needsTools) {
    // A tools-required assistant request may be served by the tool-calling
    // path; if no tool model is available the gateway falls back to grounded
    // retrieval + a plain chat model (the orchestration layer handles that),
    // so both task shapes are valid.
    return [req, { ...req, needsTools: false }];
  }
  return [req];
}
