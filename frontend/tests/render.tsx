import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { onTestFinished } from "vitest";
import { App } from "../src/App";

/** Render real feature code with a private query cache and the generated HTTP client. */
export function renderPage(path: string, view = <App />) {
  history.replaceState(null, "", path);
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
    },
  });
  const user = userEvent.setup();
  const result = render(<QueryClientProvider client={client}>{view}</QueryClientProvider>);
  onTestFinished(() => client.clear());
  return { ...result, user };
}
