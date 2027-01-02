import type { QuickAccessOpening } from "@open-gaming-tools/steam";
import { manualTime } from "@shelveslabs/quicklayer-core/testing";
import { describe, expect, it, vi } from "vitest";
import { panelBack } from "../src/panel-back";

function left(answer: QuickAccessOpening) {
  const heard = new Set<() => void>();
  let isOpen: boolean | undefined = false;
  const time = manualTime();
  const sideMenus = {
    openQuickAccess: vi.fn(async () => answer),
    shown: () => isOpen,
    subscribe: (listener: () => void) => {
      heard.add(listener);
      return () => void heard.delete(listener);
    },
  };
  const show = (shown: boolean | undefined) => {
    isOpen = shown;
    for (const listener of [...heard]) listener();
  };
  const page = vi.fn();
  const warn = vi.fn();
  const back = panelBack(sideMenus, page, warn, time.scheduler);
  return { back, sideMenus, page, warn, show, heard, time };
}

describe("the way back to the panel", () => {
  it("leaves the page, opens the Quick Access and then asks for the row's focus", async () => {
    const { back, sideMenus, page, warn, show } = left({ ok: true, wasOpen: false });
    const leaving = back.leave();
    expect(page).toHaveBeenCalledBefore(sideMenus.openQuickAccess);
    expect(back.state.get().row).toBeNull();
    await leaving;
    show(true);
    expect(back.state.get().row).toBe("data");
    expect(warn).not.toHaveBeenCalled();
  });

  it("asks no more once the Quick Access closes", async () => {
    const { back, show, heard } = left({ ok: true, wasOpen: false });
    await back.leave();
    show(true);
    expect(back.state.get().row).toBe("data");
    show(false);
    expect([back.state.get().row, heard.size]).toEqual([null, 0]);
  });

  it("counts from when the menu shows, with a panel kept drawn while it did not", async () => {
    const { back, show, time, heard } = left({ ok: true, wasOpen: false });
    await back.leave();
    time.advance(2_900);
    expect(back.state.get().row).toBeNull();
    show(true);
    back.state.set({ row: "data", drawn: true });
    time.advance(1_400);
    expect(back.state.get().row).toBe("data");
    show(false);
    await back.leave();
    time.advance(3_000);
    show(true);
    expect([back.state.get().row, heard.size]).toEqual([null, 0]);
  });

  it("asks at once where the client does not tell whether the menu shows", async () => {
    const { back, show } = left({ ok: true, wasOpen: false });
    show(undefined);
    await back.leave();
    expect(back.state.get().row).toBe("data");
  });

  it("only leaves the page where the Quick Access does not open", async () => {
    const { back, page, warn } = left({ ok: false, reason: "not-offered" });
    await back.leave();
    expect(page).toHaveBeenCalledOnce();
    expect(back.state.get().row).toBeNull();
    expect(warn).toHaveBeenCalledWith("the Quick Access was not opened again", "not-offered");
  });
});
