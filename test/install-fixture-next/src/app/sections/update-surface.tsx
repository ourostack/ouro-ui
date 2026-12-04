import { UpdateSurface } from "@/components/ouro/update-surface/update-surface";

// expect: data-ouro="update-surface"
// expect: Update 1.4 is available.
export default function UpdateSurfaceSection() {
  return <UpdateSurface state="updateAvailable" appName="Ouro" version="1.4" />;
}
