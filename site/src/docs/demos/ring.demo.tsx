import type { JSX } from "react";
import { Ring } from "@/registry/ouro/components/ouro/ring/ring";

export default function RingDemo(): JSX.Element {
  return (
    <Ring
      label="Size"
      options={[
        { value: "small", label: "Small" },
        { value: "medium", label: "Medium" },
        { value: "large", label: "Large" },
        { value: "family", label: "Family" },
      ]}
      defaultValue="medium"
    />
  );
}
