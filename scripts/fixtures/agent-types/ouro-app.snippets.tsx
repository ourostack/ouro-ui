import { OuroApp } from "@/registry/ouro/components/ouro/ouro-app/ouro-app";

const makeWorker = () => new Worker("/groceries.js", { type: "module" });

export const ouroAppOk01 = <OuroApp name="groceries" appVersion="1.4.0" worker={makeWorker} />;
