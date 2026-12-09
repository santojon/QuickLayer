// The simulator's page: the scenario and the speed from the address, the panel at the Quick Access
// menu's width and the statistics page beside it.
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Panel, Statistics } from "../src/panel";
import { SCENARIO_IDS, type Simulation, simulate } from "./compose";
import { browserFiles } from "./files";

const query = new URLSearchParams(location.search);
const scenario = query.get("scenario") ?? "week-of-play";
const locale = query.get("lang") ?? navigator.language;
// Scenario minutes that pass in one real second.
const speed = Math.max(0, Number(query.get("speed") ?? "1"));

function Controls(props: { readonly description: string }) {
  const choose = (next: string) => {
    query.set("scenario", next);
    location.search = query.toString();
  };
  return (
    <header className="sim-controls">
      <select value={scenario} onChange={(event) => choose(event.target.value)}>
        {SCENARIO_IDS.map((id) => (
          <option key={id} value={id}>
            {id}
          </option>
        ))}
      </select>
      <span>{props.description}</span>
    </header>
  );
}

function Simulator(props: { readonly simulation: Simulation; readonly page: boolean }) {
  const { ctx } = props.simulation;
  return (
    <>
      <Controls description={props.simulation.description} />
      <main className="sim-stage">
        <aside className="sim-panel">
          <Panel ctx={ctx} />
        </aside>
        {props.page ? (
          <section className="sim-page">
            <Statistics ctx={ctx} />
          </section>
        ) : null}
      </main>
    </>
  );
}

function App() {
  const [page, setPage] = useState(false);
  const [simulation] = useState(() =>
    simulate({
      scenario,
      locale,
      startAt: Date.now(),
      page: setPage,
      files: browserFiles,
      warn: (what, detail) => console.warn("QuickLayer", what, detail ?? ""),
    }),
  );
  useEffect(() => {
    void simulation.start();
    const tick = setInterval(() => simulation.advance(speed * 60_000), 1000);
    return () => clearInterval(tick);
  }, [simulation]);
  return <Simulator simulation={simulation} page={page} />;
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
