import { Ring } from "@/components/ouro/ring/ring";

// expect: role="slider"
// expect: aria-label="Ouro size"
// expect: aria-valuenow="2"
// expect: aria-valuetext="Medium"
export default function RingSection() {
  return (
    <Ring
      label="Ouro size"
      options={[
        { value: "small", label: "Small" },
        { value: "medium", label: "Medium" },
        { value: "large", label: "Large" },
      ]}
      defaultValue="medium"
    />
  );
}
