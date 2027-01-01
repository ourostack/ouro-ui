import { ImmersiveControls } from "@/components/ouro/immersive-controls/immersive-controls";

// expect: data-ouro="immersive-controls"
// expect: aria-label="Ouro immersive top"
// expect: Ouro immersive content
export default function ImmersiveControlsSection() {
  return (
    <div style={{ contain: "layout" }}>
      <ImmersiveControls presented topLabel="Ouro immersive top" top={<span>Ouro immersive control</span>}>
        <p>Ouro immersive content</p>
      </ImmersiveControls>
    </div>
  );
}
