"use client";

import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";

import { callApi, tokenSource, type ApiRequest } from "./api";
import { useAuth } from "./auth-client";

const ApiContext = createContext<{ apiUrl: string; token: () => Promise<string> } | null>(null);

export function ApiProvider({ apiUrl, children }: { apiUrl: string; children: ReactNode }) {
  const { client, authUrl } = useAuth();
  const userId = client.useSession().data?.user.id;
  // Made again for each user, so nobody calls API with the last one's token.
  const value = useMemo(
    () => ({ apiUrl, userId, token: tokenSource(authUrl) }),
    [apiUrl, authUrl, userId],
  );
  return <ApiContext value={value}>{children}</ApiContext>;
}

export { ApiError } from "./api";

/** Calls API as the signed-in user. */
export function useApi() {
  const context = useContext(ApiContext);
  if (!context) throw new Error("useApi must be used inside ApiProvider");
  const { apiUrl, token } = context;
  return useCallback(
    <T,>(path: string, request?: ApiRequest): Promise<T> =>
      callApi<T>(token, apiUrl, path, request),
    [apiUrl, token],
  );
}
