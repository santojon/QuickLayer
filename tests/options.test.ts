import type { QuickAccessOpening } from "@open-gaming-tools/steam";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cardOptions } from "../src/options";

const OPENED: QuickAccessOpening = { ok: true, wasOpen: false };
const refused = (reason: "closing" | "other-menu"): QuickAccessOpening => ({ ok: false, reason });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  document.body.innerHTML = "";
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

/** The cards' options over a client with the Quick Access open or not. */
function client(isOpen = true) {
  const menu = { isOpen };
  const list = document.createElement("div");
  list.setAttribute("role", "menu");
  const openQuickAccess = vi.fn(async () => OPENED);
  const listeners = new Set<() => void>();
  const shows = (isShown: boolean) => {
    menu.isOpen = isShown;
    for (const listener of [...listeners]) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const closeSideMenus = vi.fn(() => {
    menu.isOpen = false;
    return { ok: true } as const;
  });
  const warn = vi.fn();
  const returnToCard = vi.fn(() => true);
  const keepPlace = vi.fn((_card: unknown) => returnToCard);
  const options = cardOptions({
    window: { closeSideMenus, view: () => window },
    sideMenus: { shown: () => menu.isOpen, subscribe, openQuickAccess },
    keepPlace,
    warn,
  });
  const open = vi.fn(() => void document.body.append(list));
  return {
    options,
    open,
    closeSideMenus,
    openQuickAccess,
    keepPlace,
    returnToCard,
    warn,
    listeners,
    /** The Quick Access opens or closes by the user's button. */
    shows,
    show: () => options.over(open)("the list", "the card"),
    /** The list goes, by a choice or by B. */
    async goes() {
      await vi.advanceTimersByTimeAsync(0);
      list.remove();
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

type Client = ReturnType<typeof client>;

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("a card's options", () => {
  it("come with the Quick Access closed before them, at the card", async () => {
    const c = client();
    c.show();
    expect(c.closeSideMenus).toHaveBeenCalledBefore(c.open);
    expect(c.open).toHaveBeenCalledWith("the list", "the card");
    await advance(5000);
    expect(c.openQuickAccess).not.toHaveBeenCalled();
    c.options.leave();
    await c.goes();
    await advance(100);
  });

  it("give the Quick Access back once when canceled", async () => {
    const c = client();
    c.show();
    await c.goes();
    await advance(1000);
    expect(c.openQuickAccess).toHaveBeenCalledOnce();
    expect(c.warn).not.toHaveBeenCalled();
  });

  it("take the focus back to their card once the cards are there again", async () => {
    const c = client();
    c.returnToCard.mockReturnValueOnce(false).mockReturnValueOnce(false);
    c.show();
    expect(c.keepPlace).toHaveBeenCalledWith("the card");
    expect(c.keepPlace).toHaveBeenCalledBefore(c.closeSideMenus);
    await c.goes();
    expect(c.returnToCard).not.toHaveBeenCalled();
    await advance(1000);
    expect(c.returnToCard).toHaveBeenCalledTimes(3);
  });

  it("stop looking for cards that do not come, or once the edition stops", async () => {
    for (const stops of [false, true]) {
      const c = client();
      c.returnToCard.mockReturnValue(false);
      c.show();
      await c.goes();
      await advance(100);
      if (stops) c.options.stop();
      await advance(5000);
      expect(c.returnToCard).toHaveBeenCalledTimes(stops ? 1 : 30);
    }
  });

  it.each(["before", "after"])(
    "leave it closed for what leads away, told %s they go",
    async (at) => {
      const c = client();
      c.show();
      if (at === "before") c.options.leave();
      await c.goes();
      if (at === "after") c.options.leave();
      await advance(1000);
      expect(c.openQuickAccess).not.toHaveBeenCalled();
    },
  );

  it("give it back after a choice that stays, whatever the last one was", async () => {
    const c = client();
    c.options.leave();
    c.show();
    await c.goes();
    await advance(1000);
    expect(c.openQuickAccess).toHaveBeenCalledOnce();
  });

  it("leave it closed when no list is seen, which may be there all the same", async () => {
    const c = client();
    c.options.over(() => null)("the list");
    await advance(5000);
    expect(c.openQuickAccess).not.toHaveBeenCalled();
    expect(c.listeners.size).toBe(0);
  });

  it("leave it to the user who opened it over them, closed again or not", async () => {
    for (const closes of [true, false]) {
      const c = client();
      c.show();
      await advance(200);
      c.shows(true);
      if (closes) c.shows(false);
      await c.goes();
      await advance(1000);
      expect(c.openQuickAccess).not.toHaveBeenCalled();
    }
  });

  it("do not take a menu late to close for one the user opened", async () => {
    const c = client();
    c.closeSideMenus.mockImplementation(() => ({ ok: true }));
    c.show();
    c.shows(true);
    c.shows(false);
    await c.goes();
    await advance(1000);
    expect(c.openQuickAccess).toHaveBeenCalledOnce();
    expect(c.listeners.size).toBe(0);
  });

  it("ask for a menu still closing again, and for no other refusal", async () => {
    const c = client();
    c.openQuickAccess.mockResolvedValueOnce(refused("closing"));
    c.show();
    await c.goes();
    await advance(1000);
    expect(c.openQuickAccess).toHaveBeenCalledTimes(2);
    expect(c.warn).not.toHaveBeenCalled();
    const other = client();
    other.openQuickAccess.mockResolvedValue(refused("other-menu"));
    other.show();
    await other.goes();
    await advance(1000);
    expect(other.openQuickAccess).toHaveBeenCalledOnce();
    expect(other.warn).toHaveBeenCalledOnce();
  });

  it("stop asking for a menu that never ends closing", async () => {
    const c = client();
    c.openQuickAccess.mockResolvedValue(refused("closing"));
    c.show();
    await c.goes();
    await advance(5000);
    expect(c.openQuickAccess).toHaveBeenCalledTimes(5);
  });

  it("are the client's alone with no menu open", async () => {
    const c = client(false);
    c.show();
    await c.goes();
    await advance(1000);
    expect(c.open).toHaveBeenCalledOnce();
    expect(c.closeSideMenus).not.toHaveBeenCalled();
    expect(c.openQuickAccess).not.toHaveBeenCalled();
  });

  const stages = {
    "with the list open": [async () => {}, 0],
    "once it went": [(c: Client) => c.goes(), 0],
    "as it asks": [(c: Client) => c.goes().then(() => advance(100)), 1],
  } as const;

  it.each(Object.entries(stages))(
    "give nothing back after the edition stops %s",
    async (_when, [reached, asks]) => {
      const c = client();
      c.openQuickAccess.mockImplementation(async () => {
        await new Promise((done) => setTimeout(done, 50));
        return refused("closing");
      });
      c.show();
      await reached(c);
      c.options.stop();
      await c.goes();
      await advance(1000);
      expect(c.openQuickAccess).toHaveBeenCalledTimes(asks);
      expect(c.warn).not.toHaveBeenCalled();
      expect(c.listeners.size).toBe(0);
    },
  );
});
