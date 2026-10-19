/**
 * Unit tests for features/assistant/api.ts — the native ai-gateway client.
 *
 * The service is the app's ONLY path to AI: we assert it always posts to the
 * `ai-gateway` Edge Function with Auto mode implied (no model field from the
 * client), the native surface + locale, bounded history, and merchant display
 * context — and that every failure shape maps to a typed, localized error.
 */

import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import {
  AssistantError,
  describeAssistantError,
  sendAssistantMessage,
  type AssistantChatMessage,
} from "../api";

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
  removeItem: jest.fn(async () => {}),
}));

jest.mock("@/i18n", () => ({
  getStoredLanguage: () => "ar",
}));

jest.mock("@/lib/supabase", () => ({
  supabase: {
    functions: {
      invoke: jest.fn(),
    },
  },
}));

const mockInvoke = supabase.functions.invoke as unknown as jest.Mock;

function httpErrorWithBody(body: unknown): FunctionsHttpError {
  return new FunctionsHttpError({
    status: 429,
    json: async () => body,
  });
}

function userMessage(content: string): AssistantChatMessage {
  return { role: "user", content };
}

describe("sendAssistantMessage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("posts to ai-gateway with Auto mode, native surface and merchant context", async () => {
    mockInvoke.mockResolvedValueOnce({
      data: {
        reply: "أهلًا بك!",
        route: { task: "assistant_chat", model: "Fanar-S-1", providerModel: "p/Fanar-S-1", auto: true, fallbackUsed: false },
        tools: [{ tool: "catalog_search", ok: true, ms: 12 }],
        correlationId: "cid-1",
      },
      error: null,
    });

    const result = await sendAssistantMessage({
      messages: [userMessage("مرحبا")],
      locale: "ar",
    });

    expect(mockInvoke).toHaveBeenCalledTimes(1);
    const [fnName, options] = mockInvoke.mock.calls[0];
    expect(fnName).toBe("ai-gateway");
    expect(options.body.action).toBe("chat");
    expect(options.body.surface).toBe("native");
    expect(options.body.locale).toBe("ar");
    expect(options.body.stream).toBe(false);
    // Auto mode: the client never sends a model/route choice.
    expect(options.body.model).toBeUndefined();
    expect(options.body.messages).toEqual([{ role: "user", content: "مرحبا" }]);
    // Merchant context is display facts only.
    expect(typeof options.body.merchant.nameAr).toBe("string");
    expect(options.body.merchant.nameAr.length).toBeGreaterThan(0);
    expect(options.signal).toBeDefined();

    expect(result.reply).toBe("أهلًا بك!");
    expect(result.route.auto).toBe(true);
    expect(result.route.model).toBe("Fanar-S-1");
    expect(result.tools).toHaveLength(1);
    expect(result.correlationId).toBe("cid-1");
  });

  it("defaults a missing route object to an Auto/no-fallback placeholder", async () => {
    mockInvoke.mockResolvedValueOnce({ data: { reply: "ok" }, error: null });

    const result = await sendAssistantMessage({ messages: [userMessage("hi")], locale: "en" });

    expect(result.route).toEqual({
      task: "assistant_chat",
      model: "unknown",
      providerModel: "",
      auto: true,
      fallbackUsed: false,
    });
    expect(result.tools).toEqual([]);
    expect(result.correlationId).toBe("");
  });

  it("caps the conversation history to the last 12 non-empty messages", async () => {
    mockInvoke.mockResolvedValueOnce({ data: { reply: "ok" }, error: null });

    const history: AssistantChatMessage[] = Array.from({ length: 15 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `msg-${i}`,
    }));

    await sendAssistantMessage({ messages: history, locale: "ar" });

    const sent = mockInvoke.mock.calls[0][1].body.messages as AssistantChatMessage[];
    expect(sent).toHaveLength(12);
    expect(sent[0].content).toBe("msg-3");
    expect(sent[11].content).toBe("msg-14");
  });

  it("drops blank messages before sending", async () => {
    mockInvoke.mockResolvedValueOnce({ data: { reply: "ok" }, error: null });

    await sendAssistantMessage({
      messages: [userMessage("  "), userMessage("ابحث عن بنادول"), { role: "assistant", content: "" }],
      locale: "ar",
    });

    const sent = mockInvoke.mock.calls[0][1].body.messages as AssistantChatMessage[];
    expect(sent).toEqual([{ role: "user", content: "ابحث عن بنادول" }]);
  });

  it("rejects an empty conversation without calling the gateway", async () => {
    await expect(sendAssistantMessage({ messages: [], locale: "ar" })).rejects.toMatchObject({
      code: "bad_response",
    });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it("maps a structured 429 body to rate_limited with retryAfterMs", async () => {
    mockInvoke.mockResolvedValueOnce({
      data: null,
      error: httpErrorWithBody({
        error: { code: "rate_limited", message: "Too many requests", retryAfterMs: 1500 },
      }),
    });

    const failure = await sendAssistantMessage({ messages: [userMessage("hi")], locale: "en" }).catch((e) => e);

    expect(failure).toBeInstanceOf(AssistantError);
    expect(failure.code).toBe("rate_limited");
    expect(failure.retryAfterMs).toBe(1500);
  });

  it("maps an HTTP error with a non-JSON body to the generic http code", async () => {
    mockInvoke.mockResolvedValueOnce({
      data: null,
      error: new FunctionsHttpError({
        status: 502,
        json: async () => {
          throw new Error("not json");
        },
      }),
    });

    const failure = await sendAssistantMessage({ messages: [userMessage("hi")], locale: "en" }).catch((e) => e);

    expect(failure).toBeInstanceOf(AssistantError);
    expect(failure.code).toBe("http");
  });

  it("maps relay/fetch errors to network", async () => {
    mockInvoke.mockResolvedValueOnce({ data: null, error: new FunctionsRelayError({ region: "x" }) });
    const relay = await sendAssistantMessage({ messages: [userMessage("hi")], locale: "en" }).catch((e) => e);
    expect(relay.code).toBe("network");

    mockInvoke.mockResolvedValueOnce({ data: null, error: new FunctionsFetchError({}) });
    const fetchFail = await sendAssistantMessage({ messages: [userMessage("hi")], locale: "en" }).catch((e) => e);
    expect(fetchFail.code).toBe("network");
  });

  it("treats an empty or whitespace reply as bad_response", async () => {
    mockInvoke.mockResolvedValueOnce({ data: { reply: "   " }, error: null });

    const failure = await sendAssistantMessage({ messages: [userMessage("hi")], locale: "en" }).catch((e) => e);

    expect(failure).toBeInstanceOf(AssistantError);
    expect(failure.code).toBe("bad_response");
  });
});

describe("describeAssistantError", () => {
  it("localizes known error codes in both languages", () => {
    expect(describeAssistantError(new AssistantError("rate_limited", "x"), "ar")).toContain("حاول مرة أخرى");
    expect(describeAssistantError(new AssistantError("rate_limited", "x"), "en")).toContain("try again");
    expect(describeAssistantError(new AssistantError("not_configured", "x"), "ar")).toContain("غير مُفعّل");
    expect(describeAssistantError(new AssistantError("not_configured", "x"), "en")).toContain("not enabled");
  });

  it("falls back to the network copy for unknown throwables", () => {
    expect(describeAssistantError(new Error("boom"), "ar")).toContain("تعذّر الوصول");
    expect(describeAssistantError(undefined, "en")).toContain("Could not reach");
  });
});
