import { ContextMeter } from "@/components/ouro/context-meter/context-meter";

// expect: data-ouro="context-meter"
// expect: role="meter"
// expect: aria-valuetext="48K of 200K tokens \(24%\)"
export default function ContextMeterSection() {
  return <ContextMeter used={48000} limit={200000} label="Ouro context meter" />;
}
