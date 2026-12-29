import "@/app.css";
import { createRoot } from "react-dom/client";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Popover } from "@/registry/ouro/components/ouro/popover/popover";

createRoot(document.getElementById("root")!).render(
  <Popover title="Filters" presentation="auto" trigger={<Button>Open</Button>}>
    Some filters
  </Popover>,
);
