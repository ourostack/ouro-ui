// What agents write with context-meter: snippets whose cases are in context-meter.cases.ts.
import { ContextMeter } from "@/registry/ouro/components/ouro/context-meter/context-meter";

export const contextMeter01 = <ContextMeter used={48000} limit={200000} max={200000} />;
export const contextMeter02 = <ContextMeter used={48000} limit={200000} estimate />;
export const contextMeterOk01 = <ContextMeter used={48000} limit={200000} label="Context" estimated breakdown={[{ label: "Tools", tokens: 9000 }]} className="ms-1" />;
