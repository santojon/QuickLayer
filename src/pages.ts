// The statistics page, a route of the loader's router, opened through the client's navigation.
import { methodOf } from "./shape";

export const STATS_PATH = "/quicklayer/stats";

export interface StatsRoute {
  register(page: () => unknown): () => void;
  open(): void;
  back(): void;
}

/** The route, or none when the loader gives no router hook or the library no navigation. */
export function statsRoute(
  routerHook: unknown,
  navigation: unknown,
  warn: (what: string, error: unknown) => void,
): StatsRoute | undefined {
  const add = methodOf(routerHook, "addRoute");
  const remove = methodOf(routerHook, "removeRoute");
  const navigate = methodOf(navigation, "Navigate");
  if (!add || !remove || !navigate) return undefined;
  const guarded = (what: string, run: () => unknown) => {
    try {
      run();
    } catch (error) {
      warn(what, error);
    }
  };
  return {
    register(page) {
      guarded("the page was not registered", () => add(STATS_PATH, page));
      return () => guarded("the page was not removed", () => remove(STATS_PATH));
    },
    open() {
      // The Quick Access menu left open would cover the page.
      guarded("the menus were not closed", () => methodOf(navigation, "CloseSideMenus")?.());
      guarded("the page was not opened", () => navigate(STATS_PATH));
    },
    back: () => guarded("the page was not left", () => methodOf(navigation, "NavigateBack")?.()),
  };
}
