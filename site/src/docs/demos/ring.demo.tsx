import { useState, type JSX } from "react";
import { Ring, type RingOption } from "@/registry/ouro/components/ouro/ring/ring";

const sizes: RingOption[] = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
  { value: "family", label: "Family" },
];

export default function RingDemo(): JSX.Element {
  const [size, setSize] = useState("medium");
  const selected = sizes.find((option) => option.value === size)?.label;
  return (
    <div className="grid justify-items-center gap-3">
      <Ring label="Size" options={sizes} value={size} onValueChange={setSize} />
      <output aria-live="polite">Selected size: {selected}</output>
    </div>
  );
}
