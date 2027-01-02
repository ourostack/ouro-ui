import { useState, type JSX } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Picture } from "@/registry/ouro/components/ouro/picture/picture";
import { AppFilesProvider, type AppFiles } from "@/registry/ouro/lib/ouro/app-files";

const drawing = "iVBORw0KGgoAAAANSUhEUgAAAGAAAABgBAMAAAAQtmoLAAAAHlBMVEUrJBwrJBwrJBwrJBwAAAAAAAAAAAAAAAAAAAAAAAAIRu3bAAAACHRSTlMA/a0pAAAAANsdRv0AAAIDSURBVHja7VdRjoQgDK16AQsXAOcCKPe/2wICi9gWJ9lkfySZxKm8Ukr7eAK84x3Dsbjv7GCVY+yMI0RN2Q9E2tGMiIb0Q5kzgFjcsoDo6h5UdCMB+nBPowTogtoFAKR3+LkFxGUpALS9vl3i/0MCdJmKAX0mFmBDjvY24hMeTMADljao83kSAcmrbgICcQXVnuyS97OjEgHpOAJKFeQIUHJfC4UH5DdHB7ADQDP/PHYJgJeAchXxgJjwdA64eQC/5TKydCNmQMy98k0laRng43x3qT2HLGBO+W+LP50d4soD+iY9UyYC1J0CZIB5zAEh4rhlgmU+HFVGd5pI3cqy8U6sviB70Gn5h0aJjXeWA+IWVtJq+NJwaYYpU41wC/wuXss5P1gBoDJjOmge7Kine4BEAvqSx/zA81Le3VwIPD9MAhmfWfXF4EteB4D7QfwjQAsFwKeV5Dfp4MJSa6zDOTt+AtAhjPBzAGNuTVP0jvEHA0DdXUCqvbTmIjKfqZ1Uu2nmWeDXV5RaRW5NfMdBJYgo2opws3xPk/0u0sxE6yUNAs8ogpYMSExm7iJKUK4TJbC0JHV7bp9RjOjUI53AUrKavlyKggS9LFEQ6RJVI8Ge7rl05xwWxwtUqbFtiKTwpYOqQ8GDrwjbzHePvjuO7+ZDETLq883XjfcO3vGOd/z1+AFvs0S08AsYoAAAAABJRU5ErkJggg==";

/** An app's files, kept in memory. A host app gives its own: `files={host.files}` on its `OuroScreen`. */
function memoryFiles() {
  const saved = new Map<string, Uint8Array>();
  const watchers = new Set<Parameters<AppFiles["watch"]>[0]>();
  return {
    read: async (path: string) => {
      const bytes = saved.get(path);
      if (!bytes) throw new Error("There is no such file.");
      return bytes;
    },
    watch: (changed: Parameters<AppFiles["watch"]>[0]) => {
      watchers.add(changed);
      return () => { watchers.delete(changed); };
    },
    write: (path: string, bytes: Uint8Array) => {
      saved.set(path, bytes);
      watchers.forEach((changed) => changed(path, "written"));
    },
    delete: (path: string) => {
      saved.delete(path);
      watchers.forEach((changed) => changed(path, "deleted"));
    },
  };
}

export default function PictureDemo(): JSX.Element {
  const [files] = useState(memoryFiles);
  const [saved, setSaved] = useState(false);

  const toggle = () => {
    if (saved) files.delete("cat.png");
    else files.write("cat.png", Uint8Array.from(atob(drawing), (letter) => letter.charCodeAt(0)));
    setSaved(!saved);
  };

  return (
    <AppFilesProvider files={files}>
      <div className="flex items-center gap-4">
        <Picture label="A cat from Sam" file="cat.png" emoji="🐱" paper="#f4e6d0" />
        <Button variant="outline" onClick={toggle}>{saved ? "Delete the drawing" : "Save the drawing"}</Button>
      </div>
    </AppFilesProvider>
  );
}
