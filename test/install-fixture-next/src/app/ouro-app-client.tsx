"use client";

import { OuroApp } from "@/components/ouro/ouro-app/ouro-app";

const makeWorker = () => new Worker(URL.createObjectURL(new Blob([""], { type: "text/javascript" })));

export function OuroAppClient() {
  return <OuroApp name="install-fixture" appVersion="1" worker={makeWorker} opening={<p>ouro app opening</p>} />;
}
