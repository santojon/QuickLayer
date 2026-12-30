import { afterEach, describe, expect, it, vi } from "vitest";
import { version } from "../package.json";
import { counted, GLOBALS, libraryAccess } from "../src/library-access";

const thrownBy = (attempt: () => unknown) => {
  try {
    attempt();
  } catch (error) {
    return error;
  }
};

afterEach(() => vi.restoreAllMocks());

describe("the count of the library's reads", () => {
  it("counts each read by capability and by member", () => {
    const access = libraryAccess("count", 1_798_000_000_000);
    for (const member of [GLOBALS, "Focusable", "Focusable", "GamepadButton", "showModal"])
      access.read(member);
    expect(access.report()).toEqual({
      detector: 1,
      plugin: "quicklayer",
      version,
      mode: "count",
      denies: [],
      since: 1_798_000_000_000,
      lib_access_count: 5,
      lib_denied_count: 0,
      capabilities: {
        global: { count: 1, denied: 0, members: { [GLOBALS]: 1 } },
        focus: { count: 3, denied: 0, members: { Focusable: 2, GamepadButton: 1 } },
        "menus-modals": { count: 1, denied: 0, members: { showModal: 1 } },
      },
    });
  });

  it("counts a member outside its table as other, whatever the name", () => {
    const access = libraryAccess("count");
    for (const member of ["findModule", "constructor", "__proto__", "constructor"])
      access.read(member);
    const { other } = access.report().capabilities;
    expect(other?.count).toBe(4);
    expect(Object.entries(other?.members ?? {})).toEqual([
      ["findModule", 1],
      ["constructor", 2],
      ["__proto__", 1],
    ]);
  });

  it("counts the labeled row, the dropdown and the section as one capability", () => {
    const access = libraryAccess("count");
    for (const member of ["Field", "DropdownItem", "PanelSection"]) access.read(member);
    expect(access.report().capabilities).toEqual({
      "rows-dropdowns-sections": {
        count: 3,
        denied: 0,
        members: { Field: 1, DropdownItem: 1, PanelSection: 1 },
      },
    });
  });

  it("answers plain JSON", () => {
    const access = libraryAccess("count");
    access.read("Navigation");
    const report = access.report();
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  it("refuses every read under deny, telling the console once for each member", () => {
    const told = vi.spyOn(console, "error").mockImplementation(() => {});
    const access = libraryAccess("deny");
    const errors = [GLOBALS, "Focusable", "Focusable"].map((member) =>
      thrownBy(() => access.read(member)),
    );
    for (const error of errors) expect(error).toMatchObject({ name: "LibraryAccessDenied" });
    expect(String(errors[1])).toContain("Focusable (focus)");
    expect(told).toHaveBeenCalledTimes(2);
    expect(access.report()).toMatchObject({
      mode: "deny",
      denies: ["*"],
      lib_access_count: 3,
      lib_denied_count: 3,
      capabilities: { focus: { count: 2, denied: 2, members: { Focusable: 2 } } },
    });
  });

  it("refuses only the capabilities a build lists, and counts the rest", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const access = libraryAccess("deny:navigation,menus-modals");
    access.read(GLOBALS);
    access.read("Focusable");
    expect(() => access.read("Navigation")).toThrow("Navigation (navigation)");
    expect(() => access.read("showModal")).toThrow("showModal (menus-modals)");
    expect(access.report()).toMatchObject({
      mode: "deny",
      denies: ["navigation", "menus-modals"],
      lib_access_count: 4,
      lib_denied_count: 2,
    });
  });

  it("takes no other value", () => {
    for (const flag of ["1", "on", "deny:", "deny:focus,", "deny:focus,nothing", "count,deny"])
      expect(() => libraryAccess(flag), flag).toThrow("count, deny or deny:<capability>");
  });
});

describe("the counted library", () => {
  const library = () => ({
    Focusable: () => null,
    showModal: vi.fn(),
    Navigation: { Navigate: vi.fn() },
    [Symbol.toStringTag]: "Module",
  });

  it("hands each member out as the library holds it", () => {
    const lent = library();
    const view = counted(lent, libraryAccess("count")) as typeof lent;
    expect(view.Focusable).toBe(lent.Focusable);
    expect(view.showModal).toBe(lent.showModal);
    expect(view.Navigation).toBe(lent.Navigation);
  });

  it("counts a read by name, of a member the library has or not", () => {
    const access = libraryAccess("count");
    const view = counted(library(), access) as Record<string, unknown>;
    expect(view.Focusable).toBeDefined();
    expect(view.Carousel).toBeUndefined();
    expect(view[Symbol.toStringTag as never]).toBe("Module");
    expect(access.report()).toMatchObject({
      lib_access_count: 2,
      capabilities: { focus: { members: { Focusable: 1 } }, other: { members: { Carousel: 1 } } },
    });
  });

  it("gives nothing of a refused capability", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const lent = library();
    const view = counted(lent, libraryAccess("deny:menus-modals")) as typeof lent;
    expect(view.Focusable).toBe(lent.Focusable);
    expect(thrownBy(() => view.showModal)).toMatchObject({ name: "LibraryAccessDenied" });
    expect(lent.showModal).not.toHaveBeenCalled();
  });

  it("leaves the library itself as it is", () => {
    const lent = library();
    const before = Object.getOwnPropertyDescriptors(lent);
    const view = counted(lent, libraryAccess("count")) as typeof lent;
    view.showModal("a dialog");
    expect(view).not.toBe(lent);
    expect(Object.getOwnPropertyDescriptors(lent)).toEqual(before);
    expect(Object.isExtensible(lent)).toBe(true);
  });

  it("answers what is no object as it is", () => {
    const access = libraryAccess("count");
    expect(counted(undefined, access)).toBeUndefined();
    expect(counted("library", access)).toBe("library");
  });
});
