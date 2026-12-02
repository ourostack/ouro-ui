import { createRoot } from "react-dom/client";
import NavigationRailDemo from "./site/src/docs/demos/navigation-rail.demo";
import "./app.css";

createRoot(document.getElementById("root")!).render(
  <main style={{ padding: 32, background: "var(--background)", minHeight: "100vh" }}>
    <NavigationRailDemo />
  </main>,
);
