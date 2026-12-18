// What agents write with update-surface: snippets whose cases are in update-surface.cases.ts.
import { UpdateSurface } from "@/registry/ouro/components/ouro/update-surface/update-surface";

export const updateSurface01 = <UpdateSurface appName="Tandem" state="failed" onRetry={() => {}} />;
export const updateSurface02 = <UpdateSurface appName="Tandem" state="current" status="current" />;
export const updateSurfaceOk01 = <UpdateSurface appName="Tandem" state="updateAvailable" current="1.3" version="1.4" progress={0.4} whatsNew={{ text: "Faster" }} presentation="prominent" onDownload={() => {}} className="mt-2" />;
