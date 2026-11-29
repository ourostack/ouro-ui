import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./fixture.css";
import { Changed } from "../../registry/ouro/components/ouro/agent-change/agent-change.stories";
import { Journey } from "./journey";

const story = new URLSearchParams(location.search).get("story");
if (story !== "changed" && story !== "journey") throw new Error("Choose ?story=changed or ?story=journey");
const Example = story === "journey" ? Journey : Changed.render;
if (typeof Example !== "function") throw new Error(`The ${story} story has no render function`);
const root = document.getElementById("root");
if (root === null) throw new Error("The fixture has no root");

function Fixture() {
  useEffect(() => {
    root.setAttribute("data-app-ready", "true");
  }, []);
  return <div className="p-4"><Example /></div>;
}

createRoot(root).render(<Fixture />);
