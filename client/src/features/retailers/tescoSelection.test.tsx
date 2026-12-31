import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PlannerPage } from "../../pages/PlannerPage";
import { HouseholdProfileProvider } from "../profile/useHouseholdProfile";
import { loadProfile } from "../profile/profileStorage";
import { PlanProvider } from "../weeklyPlan/usePlan";
import { CATALOGUE_STATUS } from "../../testing/fixtures";

const ALDI = {
  id: "000000000000000000000a1d",
  slug: "aldi-uk",
  name: "Aldi UK",
  countryCode: "GB",
  currency: "GBP",
  logoUrl: null,
  catalogueScope: "store",
  selectable: true,
  requiresStoreSelection: true,
};

const TESCO = {
  id: "000000000000000000000e5c",
  slug: "tesco-uk",
  name: "Tesco UK",
  countryCode: "GB",
  currency: "GBP",
  logoUrl: null,
  catalogueScope: "national",
  selectable: true,
  requiresStoreSelection: false,
};

const requestedUrls: string[] = [];

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function renderPlanner() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <HouseholdProfileProvider>
        <PlanProvider>
          <PlannerPage />
        </PlanProvider>
      </HouseholdProfileProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  requestedUrls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("/stores")) throw new Error("The MVP must not request stores");
      if (url.includes("/api/retailers")) return json({ retailers: [ALDI, TESCO] });
      if (url.includes("/api/catalogue/status")) return json(CATALOGUE_STATUS);
      throw new Error(`Unexpected request to ${url}`);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("planner supermarket choice", () => {
  it("starts fresh instead of preselecting the retailer saved last time", async () => {
    window.localStorage.setItem(
      "thriftchef.household-profile",
      JSON.stringify({ defaultRetailerId: TESCO.id }),
    );
    window.localStorage.setItem("thriftchef.current-plan-id", "old-plan");

    renderPlanner();

    expect(await screen.findByRole("radio", { name: /Tesco UK/ })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: /Aldi UK/ })).not.toBeChecked();
    await waitFor(() =>
      expect(window.localStorage.getItem("thriftchef.current-plan-id")).toBeNull(),
    );
  });

  it("shows Aldi and Tesco before the constraints", async () => {
    renderPlanner();

    expect(await screen.findByRole("radio", { name: /Aldi UK/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Tesco UK/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /plan your week/i })).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: /weekly budget/i })).not.toBeInTheDocument();
  });

  it("remembers Tesco without opening a store flow", async () => {
    renderPlanner();

    await userEvent.click(await screen.findByRole("radio", { name: /Tesco UK/ }));

    await waitFor(() => {
      expect(loadProfile().defaultRetailerId).toBe(TESCO.id);
      expect(screen.getByRole("radio", { name: /Tesco UK/ })).toBeChecked();
    });

    expect(loadProfile().defaultStoreId).toBeNull();
    expect(requestedUrls.some((url) => url.includes("/stores"))).toBe(false);
  });

  it("switches directly from Tesco to Aldi", async () => {
    renderPlanner();

    await userEvent.click(await screen.findByRole("radio", { name: /Tesco UK/ }));
    await userEvent.click(await screen.findByRole("radio", { name: /Aldi UK/ }));

    await waitFor(() => expect(loadProfile().defaultRetailerId).toBe(ALDI.id));
    expect(loadProfile().defaultStoreId).toBeNull();
  });

  it("keeps entered planner answers when the retailer changes after going back", async () => {
    renderPlanner();

    await userEvent.click(await screen.findByRole("radio", { name: /Tesco UK/ }));
    await userEvent.click(screen.getByRole("button", { name: /continue/i }));

    const budget = screen.getByRole("spinbutton", { name: /weekly budget/i });
    await userEvent.clear(budget);
    await userEvent.type(budget, "91");
    await userEvent.click(screen.getByRole("button", { name: /continue/i }));

    await userEvent.click(screen.getByRole("button", { name: /back/i }));
    await userEvent.click(screen.getByRole("button", { name: /back/i }));

    await userEvent.click(screen.getByRole("radio", { name: /Aldi UK/ }));
    await userEvent.click(screen.getByRole("button", { name: /continue/i }));

    expect(screen.getByRole("spinbutton", { name: /weekly budget/i })).toHaveValue(91);
    expect(loadProfile().defaultRetailerId).toBe(ALDI.id);
  });
});
