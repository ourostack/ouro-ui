export { centerClass, controlClass, rotorClass, stopClass, trackClass };

const controlClass =
  "relative mx-auto box-border aspect-square w-full max-w-64 select-none touch-none cursor-grab outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid aria-disabled:cursor-not-allowed";

const rotorClass = "pointer-events-none absolute inset-0 [transform:rotate(var(--ouro-ring-rotation))]";

const trackClass = "absolute inset-[12%] rounded-full border-2 border-solid border-border bg-muted/25";

const stopClass = [
  "absolute flex min-h-ouro-11 min-w-ouro-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-solid border-border bg-background px-2",
  "text-xs font-medium text-foreground shadow-(--shadow-sm) transition-colors duration-(--ouro-duration-fast) ease",
  "[rotate:calc(0deg_-_var(--ouro-ring-rotation))]",
  "data-[selected=true]:border-primary data-[selected=true]:bg-primary data-[selected=true]:text-primary-foreground",
  "forced-colors:border-solid",
].join(" ");

const centerClass = "pointer-events-none absolute inset-0 flex items-center justify-center text-center text-sm font-medium text-foreground";
