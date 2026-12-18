import { build } from "vite";
import { tracePlugin } from "./instrument.mjs";
await build({configFile:"site/vite.config.ts", plugins:[tracePlugin()]});
