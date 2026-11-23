import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The checkout component — the only place a customer can give us money, and
 * until now the largest untested file in the repo.
 *
 * What these pin down is the behaviour that costs real money when it breaks:
 * that no price is ever invented, that a sold-out plan cannot be bought, that
 * a signed-out visitor is not dropped into Razorpay, and that one click
 * cannot become two charges.
 */
vi.mock("@/lib/payments", () => ({
  getPlans: vi.fn(),
  startCheckout: vi.fn(),
  validateCoupon: vi.fn(),
}));
vi.mock("@/lib/checkoutIntent", () => ({ rememberIntent: vi.fn(), takeIntent: vi.fn(() => null) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: { post: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { getPlans, startCheckout, validateCoupon } = await import("@/lib/payments");
const { api } = await import("@/lib/api");
const { useAuth } = await import("@/context/AuthContext");
const pricingModule = await import("./pricing");
const Pricing = pricingModule.default;
const { couponMessage } = pricingModule;

const PLAN_A = {
  id: "pa",
  code: "PLAN_A",
  name: "Outreach & Jobs",
  amount: 99900,
  currency: "INR",
  list_amount: 149900,
  launchPlacesTotal: 1000,
  launchPlacesLeft: 1000,
};
const PLAN_B = {
  id: "pb",
  code: "PLAN_B",
  name: "Outreach, Jobs & Mentorship",
  amount: 499900,
  currency: "INR",
  max_seats: 25,
  seatsRemaining: 25,
};

beforeEach(() => {
  vi.clearAllMocks();
  // `--localstorage-file` (required by this repo's test setup, see CLAUDE.md)
  // persists localStorage to disk ACROSS separate test runs, not just within
  // one file — so a "joined the waitlist" flag set by a previous run survives
  // into this one unless explicitly cleared here.
  window.localStorage.clear();
  useAuth.mockReturnValue({ isAuthenticated: true, refreshUser: vi.fn() });
  getPlans.mockResolvedValue([PLAN_A, PLAN_B]);
  startCheckout.mockResolvedValue({ ok: true });
});

describe("pricing — every number comes from the API", () => {
  it("renders the price the API returned, not a hardcoded one", async () => {
    render(<Pricing />);
    expect(await screen.findByText("₹999")).toBeInTheDocument();
    expect(screen.getByText("₹4,999")).toBeInTheDocument();
  });

  it("shows the struck-through list price only when there is a real one", async () => {
    getPlans.mockResolvedValue([{ ...PLAN_A, list_amount: null }, PLAN_B]);
    render(<Pricing />);
    await screen.findByText("₹999");
    // A struck price that never applied is misleading reference pricing.
    expect(screen.queryByText("₹1,499")).not.toBeInTheDocument();
  });

  it("says so when plans cannot be loaded, rather than rendering a guess", async () => {
    getPlans.mockRejectedValue(new Error("network down"));
    render(<Pricing />);
    expect(await screen.findByText(/could not load our plans/i)).toBeInTheDocument();
    expect(screen.queryByText("₹999")).not.toBeInTheDocument();
  });
});

describe("pricing — who can buy", () => {
  it("asks a signed-out visitor to sign in instead of opening checkout", async () => {
    useAuth.mockReturnValue({ isAuthenticated: false, refreshUser: vi.fn() });
    render(<Pricing />);
    const buttons = await screen.findAllByRole("button", { name: /sign in to continue/i });
    await userEvent.click(buttons[0]);
    expect(startCheckout).not.toHaveBeenCalled();
  });

  it("disables a sold-out plan and never sends it to checkout", async () => {
    getPlans.mockResolvedValue([PLAN_A, { ...PLAN_B, seatsRemaining: 0 }]);
    render(<Pricing />);
    const soldOut = await screen.findByRole("button", { name: /fully subscribed/i });
    expect(soldOut).toBeDisabled();
    await userEvent.click(soldOut);
    expect(startCheckout).not.toHaveBeenCalled();
  });
});

// Clicks the nth "Get it" button, then fills and submits the billing-state
// modal that now gates checkout (GST, live 2026-11-05) — the one extra step
// every one-click-charge test has to go through before startCheckout fires.
async function clickBuyAndPickState(index = 0, state = "Rajasthan") {
  const buy = (await screen.findAllByRole("button", { name: /^get it$/i }))[index];
  await userEvent.click(buy);
  await userEvent.selectOptions(await screen.findByLabelText(/billing state/i), state);
  await userEvent.click(screen.getByRole("button", { name: /continue to payment/i }));
}

describe("pricing — the billing-state gate", () => {
  it("does not call startCheckout until a state is picked and confirmed", async () => {
    render(<Pricing />);
    const buy = (await screen.findAllByRole("button", { name: /^get it$/i }))[0];
    await userEvent.click(buy);
    expect(await screen.findByLabelText(/billing state/i)).toBeInTheDocument();
    expect(startCheckout).not.toHaveBeenCalled();
  });

  it("cancelling the modal never opens checkout", async () => {
    render(<Pricing />);
    const buy = (await screen.findAllByRole("button", { name: /^get it$/i }))[0];
    await userEvent.click(buy);
    await userEvent.click(await screen.findByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByLabelText(/billing state/i)).not.toBeInTheDocument();
    expect(startCheckout).not.toHaveBeenCalled();
  });
});

describe("pricing — one click, one charge", () => {
  it("passes the plan the user actually clicked, and the state they picked", async () => {
    render(<Pricing />);
    await clickBuyAndPickState(0, "Rajasthan");
    await waitFor(() =>
      expect(startCheckout).toHaveBeenCalledWith(
        expect.objectContaining({ planId: "pa", billingState: "Rajasthan" })
      )
    );
  });

  it("locks every buy button while a checkout is in flight", async () => {
    // The Razorpay modal is theirs; once it closes we are still waiting on our
    // own /verify call, and that gap is where a second click becomes a second
    // order.
    let release;
    startCheckout.mockImplementation(
      () =>
        new Promise((r) => {
          release = r;
        })
    );
    render(<Pricing />);
    await clickBuyAndPickState();
    const buy = (await screen.findAllByRole("button", { name: /^get it$/i }))[0];
    await waitFor(() => expect(buy).toBeDisabled());
    for (const b of screen.getAllByRole("button")) {
      if (/get it|take a seat|fully subscribed/i.test(b.textContent)) expect(b).toBeDisabled();
    }
    release?.({ ok: true });
  });

  it("tells the user which phase it is in, so a pause is not read as a hang", async () => {
    startCheckout.mockImplementation(() => new Promise(() => {}));
    render(<Pricing />);
    await clickBuyAndPickState();
    expect(await screen.findByRole("button", { name: /opening/i })).toBeInTheDocument();
  });
});

describe("pricing — the all-in claim", () => {
  it("states that the displayed price is the total", async () => {
    // Showing ₹999 and charging more at checkout is drip pricing, which the
    // CCPA's 2023 dark-pattern guidelines name directly.
    render(<Pricing />);
    expect(await screen.findByText(/inclusive of all taxes/i)).toBeInTheDocument();
    expect(screen.getByText(/no fees added at\s+checkout/i)).toBeInTheDocument();
  });
});

// OUT-246: mentorship is shown but not sold yet — a "Coming soon" click must
// register interest, never open checkout, regardless of auth state.
describe("pricing — a coming-soon plan", () => {
  it("shows Coming soon instead of a buy button, and never starts checkout", async () => {
    getPlans.mockResolvedValue([PLAN_A, { ...PLAN_B, comingSoon: true }]);
    useAuth.mockReturnValue({
      isAuthenticated: true,
      user: { display_name: "Ananya", email: "ananya@example.com" },
      refreshUser: vi.fn(),
    });
    api.post.mockResolvedValue({ data: { ok: true } });
    render(<Pricing />);

    // PLAN_A (₹999) is still on sale — only PLAN_B's own button changes.
    const comingSoon = await screen.findByRole("button", { name: /coming soon/i });
    expect(screen.getByRole("button", { name: /^get it$/i })).toBeInTheDocument();

    await userEvent.click(comingSoon);
    expect(startCheckout).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledWith(
      "/api/contact",
      expect.objectContaining({ role: "Mentorship interest", email: "ananya@example.com" }),
      expect.anything()
    );
    expect(await screen.findByRole("button", { name: /you're on the list/i })).toBeInTheDocument();
  });

  it("asks a signed-out visitor for an email instead of submitting immediately", async () => {
    getPlans.mockResolvedValue([PLAN_A, { ...PLAN_B, comingSoon: true }]);
    useAuth.mockReturnValue({ isAuthenticated: false, user: null, refreshUser: vi.fn() });
    api.post.mockResolvedValue({ data: { ok: true } });
    render(<Pricing />);

    const comingSoon = await screen.findByRole("button", { name: /coming soon/i });
    await userEvent.click(comingSoon);
    expect(api.post).not.toHaveBeenCalled();

    const emailInput = await screen.findByLabelText(/email for mentorship waitlist/i);
    await userEvent.type(emailInput, "visitor@example.com");
    await userEvent.click(screen.getByRole("button", { name: /notify me/i }));

    expect(api.post).toHaveBeenCalledWith(
      "/api/contact",
      expect.objectContaining({ role: "Mentorship interest", email: "visitor@example.com" }),
      expect.anything()
    );
    expect(startCheckout).not.toHaveBeenCalled();
  });
});

// Campus GTM (2026-11-23): a session shares /pricing?code=KIET999. The code
// must fill itself in, survive Google sign-in, and show the live seat count,
// so the "first 30 students" cap is something students can see, not a claim.
describe("pricing — a college's founding-cohort code", () => {
  const setSearch = (search) => window.history.replaceState({}, "", `/pricing${search}`);
  beforeEach(() => {
    sessionStorage.clear();
    setSearch("");
  });

  it("states the live seat count and the college", () => {
    expect(
      couponMessage({ finalAmount: 99900, spotsLeft: 18, maxUses: 30, institutionName: "KIET" })
    ).toBe("Applied: ₹999 · 18 of 30 founding seats left for KIET");
    expect(couponMessage({ finalAmount: 99900, spotsLeft: null })).toBe("Applied: ₹999");
  });

  it("fills in and checks the code from the link for a signed-in student", async () => {
    setSearch("?code=kiet999");
    validateCoupon.mockResolvedValue({
      valid: true,
      finalAmount: 99900,
      spotsLeft: 18,
      maxUses: 30,
      institutionName: "KIET",
    });
    render(<Pricing />);
    await waitFor(() =>
      expect(validateCoupon).toHaveBeenCalledWith({ code: "KIET999", planId: "pa" })
    );
    expect(
      await screen.findByText("Applied: ₹999 · 18 of 30 founding seats left for KIET")
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/have a college code/i)).toHaveValue("KIET999");
  });

  it("keeps the code through sign-in, and only checks it once signed in", async () => {
    setSearch("?code=KIET999");
    useAuth.mockReturnValue({ isAuthenticated: false, refreshUser: vi.fn() });
    const { unmount } = render(<Pricing />);
    expect(
      await screen.findByText("Sign in to see how many seats are left with KIET999.")
    ).toBeInTheDocument();
    expect(validateCoupon).not.toHaveBeenCalled();
    unmount();

    // back from Google: no ?code= in the URL any more
    setSearch("");
    useAuth.mockReturnValue({ isAuthenticated: true, refreshUser: vi.fn() });
    validateCoupon.mockResolvedValue({
      valid: true,
      finalAmount: 99900,
      spotsLeft: 30,
      maxUses: 30,
    });
    render(<Pricing />);
    await waitFor(() =>
      expect(validateCoupon).toHaveBeenCalledWith({ code: "KIET999", planId: "pa" })
    );
  });

  it("reports begin_checkout and purchase to analytics with the real amount", async () => {
    window.gtag = vi.fn();
    startCheckout.mockResolvedValue({ ok: true, amount: 99900, razorpayOrderId: "order_9" });
    render(<Pricing />);
    await clickBuyAndPickState(0, "Rajasthan");
    await waitFor(() =>
      expect(window.gtag).toHaveBeenCalledWith(
        "event",
        "purchase",
        expect.objectContaining({ value: 999, transaction_id: "order_9", currency: "INR" })
      )
    );
    expect(window.gtag).toHaveBeenCalledWith(
      "event",
      "begin_checkout",
      expect.objectContaining({ value: 999 })
    );
    delete window.gtag;
  });
});
