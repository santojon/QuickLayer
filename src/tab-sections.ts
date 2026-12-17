// The plugin's sections inside the client's own Quick Access tabs, placed by the steam package. A
// place whose tab is not drawn yet counts as offered: the section is drawn each time the tab shows.
// The place draws no title, so the edition frames each section with its own.
import type {
  QamAnchorReason,
  QamAnchors,
  QamSection,
  QamSectionAnchor,
  QamSectionHandle,
  QamTab,
  TabSectionsPort,
} from "@shelveslabs/quicklayer-core";
import type { QuickAccessSectionMiss, QuickAccessSections } from "@open-gaming-tools/steam";
import { createElement } from "react";

const ANCHORS: readonly QamSectionAnchor[] = [
  "top",
  "before-overlay-level",
  "after-overlay-level",
  "end",
];

// A tab the edition does not follow offers nothing, whatever the client draws in it.
const NOTHING: QamAnchors = {
  anchors: [],
  reasons: Object.fromEntries(ANCHORS.map((anchor) => [anchor, "unsupported"])),
};

// What each miss means for the panel; null for a place whose tab is not drawn yet.
const REASONS: Readonly<Record<QuickAccessSectionMiss, QamAnchorReason | null>> = {
  "not-read": null,
  gone: null,
  "not-mounted": null,
  unverified: "unsupported",
  "not-in-strip": "unsupported",
  "not-found": "not-found",
  "no-level-control": "not-found",
  lost: "not-found",
};

const reasonOf = (offer: true | QuickAccessSectionMiss) => (offer === true ? null : REASONS[offer]);

/** What one tab offers now. */
export function anchorsOf(sections: QuickAccessSections, tab: QamTab): QamAnchors {
  const reasons: Partial<Record<QamSectionAnchor, QamAnchorReason>> = {};
  const anchors = ANCHORS.filter((anchor) => {
    const reason = reasonOf(sections.offer(tab, anchor));
    if (reason) reasons[anchor] = reason;
    return reason === null;
  });
  return { anchors, reasons };
}

// A section's content is a node or a function giving one, called only while the tab shows it.
function Given(props: { readonly give: () => unknown }) {
  return props.give() as ReturnType<typeof createElement>;
}

const nodeOf = (content: unknown) =>
  typeof content === "function"
    ? createElement(Given, { give: content as () => unknown })
    : content;

/** Draws a section's title above its content, as the section's tab wants it. */
export type SectionFrame = (label: string, body: unknown, tab: QamTab) => unknown;

function placed(
  sections: QuickAccessSections,
  section: QamSection,
  frame: SectionFrame,
): QamSectionHandle {
  const { tab, anchor, order, label } = section;
  let live = true;
  const draw = (content: unknown) =>
    sections.draw(tab, anchor, frame(label, nodeOf(content), tab), { order });
  draw(section.content);
  return {
    update(content) {
      if (live) draw(content);
      return live;
    },
    remove() {
      if (live) sections.draw(tab, anchor, null);
      live = false;
    },
  };
}

/** The port over the steam package's sections; `tabs` are the ones the panel follows. */
export function tabSectionsPort(
  sections: QuickAccessSections,
  tabs: readonly QamTab[],
  frame: SectionFrame = (_, body) => body,
): TabSectionsPort {
  const anchors = (tab: QamTab) => (tabs.includes(tab) ? anchorsOf(sections, tab) : NOTHING);
  return {
    anchors,
    onChange: (listener) =>
      sections.subscribe(() => {
        for (const tab of tabs) listener(tab, anchorsOf(sections, tab));
      }),
    add(section) {
      if (!anchors(section.tab).anchors.includes(section.anchor))
        throw new Error(`the ${section.tab} tab does not offer ${section.anchor}`);
      return placed(sections, section, frame);
    },
  };
}
