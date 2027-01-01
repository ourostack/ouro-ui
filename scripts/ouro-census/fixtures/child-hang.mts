// A child whose walker never finishes. It says when that walker has begun.
import { runChild } from "../child.mts";

await runChild(process.argv[2]!, {
  fixture: () => {
    process.stderr.write("child-hang: begun\n");
    setInterval(() => {}, 1000);
    return new Promise(() => {});
  },
});
