import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { supabase } from "./supabase";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) {
      console.warn('Failed to get auth session:', error.message);
      return {};
    }
    if (session?.access_token) {
      return { Authorization: `Bearer ${session.access_token}` };
    }
    console.log('No active session - API calls will be unauthenticated');
  } catch (err) {
    console.warn('Error getting auth headers:', err);
  }
  return {};
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  const authHeaders = await getAuthHeaders();
  const isFormData = typeof FormData !== "undefined" && data instanceof FormData;

  const res = await fetch(url, {
    method,
    headers: {
      ...authHeaders,
      ...(data && !isFormData ? { "Content-Type": "application/json" } : {}),
      ...extraHeaders,
    },
    body: isFormData ? (data as FormData) : (data ? JSON.stringify(data) : undefined),
    credentials: "include",
  });

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const authHeaders = await getAuthHeaders();
    
    const res = await fetch(queryKey.join("/") as string, {
      headers: authHeaders,
      credentials: "include",
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: 1,
      networkMode: "offlineFirst",
    },
    mutations: {
      retry: false,
    },
  },
});
