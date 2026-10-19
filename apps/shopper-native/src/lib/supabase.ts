import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";

/**
 * Supabase client configuration.
 *
 * Credentials must be explicitly configured via Expo public env vars
 * (EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY) or
 * Constants.expoConfig.extra.
 *
 * Automatic fallbacks to production projects have been removed to prevent
 * accidental connection to remote production databases.
 */

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;

const rawUrl =
  (process.env["EXPO_PUBLIC_SUPABASE_URL"] as string | undefined)?.trim() ||
  extra["supabaseUrl"]?.trim() ||
  "";

const rawAnon =
  (process.env["EXPO_PUBLIC_SUPABASE_ANON_KEY"] as string | undefined)?.trim() ||
  extra["supabaseAnonKey"]?.trim() ||
  "";

function validateConfig(url: string, anonKey: string): string | null {
  if (!url || !anonKey) {
    return "Supabase configuration is missing. EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY must be set.";
  }
  try {
    const parsed = new URL(url);
    if (!parsed.protocol.startsWith("http")) {
      return "EXPO_PUBLIC_SUPABASE_URL must be a valid HTTP/HTTPS URL.";
    }
  } catch {
    return "EXPO_PUBLIC_SUPABASE_URL is not a valid URL.";
  }
  return null;
}

export const supabaseConfigError: string | null = validateConfig(rawUrl, rawAnon);

export function getSupabaseConfigError(): string | null {
  return supabaseConfigError;
}

export const SUPABASE_URL = rawUrl;
export const SUPABASE_ANON = rawAnon;

export const SUPABASE_AUTH_STORAGE_KEY = (() => {
  if (!rawUrl) return "sb-unconfigured-auth-token";
  try {
    return `sb-${new URL(rawUrl).hostname.split(".")[0]}-auth-token`;
  } catch {
    return "sb-invalid-auth-token";
  }
})();

function createFailClosedClient(diagnostic: string): SupabaseClient {
  const configError = new Error(`[Supabase Disabled] ${diagnostic}`);

  // Query builder proxy for supabase.from(...) and supabase.rpc(...)
  const createQueryBuilder = () => {
    const failureResult = {
      data: null,
      error: {
        message: `[Supabase Disabled] Database operations unavailable: ${diagnostic}`,
        details: diagnostic,
        hint: "Configure EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.",
        code: "SUPABASE_UNCONFIGURED",
      },
      count: null,
      status: 503,
      statusText: "Service Unavailable",
    };

    const builder: any = new Proxy(() => {}, {
      get(_target, prop) {
        if (prop === "then") {
          return (resolve: (val: typeof failureResult) => void) => resolve(failureResult);
        }
        if (prop === "catch") {
          return () => Promise.resolve(failureResult);
        }
        if (prop === "single" || prop === "maybeSingle" || prop === "csv") {
          return () => Promise.resolve(failureResult);
        }
        return () => builder;
      },
      apply() {
        return builder;
      },
    });

    return builder;
  };

  // Safe channel handle for supabase.channel(...)
  const createChannelMock = () => {
    const channelMock: any = {
      on: () => channelMock,
      subscribe: () => channelMock,
      unsubscribe: () => Promise.resolve("ok"),
    };
    return channelMock;
  };

  // Safe storage bucket mock for supabase.storage.from(...)
  const createStorageBucketMock = () => ({
    upload: async () => ({ data: null, error: configError }),
    download: async () => ({ data: null, error: configError }),
    getPublicUrl: () => ({ data: { publicUrl: "" } }),
    createSignedUrl: async () => ({ data: null, error: configError }),
    createSignedUrls: async () => ({ data: null, error: configError }),
    list: async () => ({ data: null, error: configError }),
    remove: async () => ({ data: null, error: configError }),
  });

  return new Proxy({} as SupabaseClient, {
    get(_target, prop) {
      if (prop === "auth") {
        return new Proxy({}, {
          get(_authTarget, authProp) {
            if (authProp === "onAuthStateChange") {
              return () => ({ data: { subscription: { unsubscribe: () => {} } } });
            }
            if (authProp === "getSession") {
              return async () => ({ data: { session: null }, error: configError });
            }
            if (authProp === "getUser") {
              return async () => ({ data: { user: null }, error: configError });
            }
            if (authProp === "signOut") {
              return async () => ({ error: null });
            }
            return async () => ({
              data: null,
              error: new Error(`[Supabase Disabled] Cannot call auth.${String(authProp)}: ${diagnostic}`),
            });
          },
        });
      }

      if (prop === "channel") {
        return () => createChannelMock();
      }

      if (prop === "removeChannel" || prop === "removeAllChannels") {
        return () => Promise.resolve("ok");
      }

      if (prop === "getChannels") {
        return () => [];
      }

      if (prop === "storage") {
        return {
          from: () => createStorageBucketMock(),
        };
      }

      if (prop === "functions") {
        return {
          invoke: async (functionName: string) => ({
            data: null,
            error: new Error(`[Supabase Disabled] Cannot invoke function "${functionName}": ${diagnostic}`),
          }),
        };
      }

      if (prop === "from" || prop === "rpc") {
        return () => createQueryBuilder();
      }

      return () => {
        throw new Error(`[Supabase Disabled] Cannot access client.${String(prop)}: ${diagnostic}`);
      };
    },
  });
}

export const supabase: SupabaseClient = supabaseConfigError
  ? createFailClosedClient(supabaseConfigError)
  : createClient(SUPABASE_URL, SUPABASE_ANON, {
      auth: {
        storage:          AsyncStorage,
        storageKey:       SUPABASE_AUTH_STORAGE_KEY,
        autoRefreshToken: true,
        persistSession:   true,
        // RN has no window.location for supabase-js to inspect; we handle the
        // incoming deep link manually in AuthProvider via exchangeCodeForSession.
        detectSessionInUrl: false,
        // PKCE issues a `?code=` redirect we can exchange for a session — the
        // implicit/token-hash flow doesn't survive an app deep link cleanly on
        // mobile because there's no fragment parser. Stick to PKCE.
        flowType: "pkce",
      },
    });
