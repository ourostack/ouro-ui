"use client";

import { createContext, createElement, useCallback, useContext, useSyncExternalStore, type JSX, type ReactNode } from "react";
import { checkPicture } from "@/registry/ouro/lib/ouro/picture-bytes";

/** An app's saved files, as its pictures read them. */
export interface AppFiles {
  /** Gives the file's bytes. Rejects when the file isn't there. */
  read(path: string): Promise<Uint8Array>;
  /** Calls `changed` once a write or delete of a file has finished. Returns what stops it. */
  watch(changed: (path: string, change: "written" | "deleted") => void): () => void;
}

const FilesContext = createContext<AppFiles | null>(null);

/**
 * Gives the `Picture`s and `Reaction`s inside it the app's files. Pass the same object on every render: what the pictures
 * have shown is remembered by it.
 *
 * An `OuroScreen` with `files` does this itself, so use this only for a picture outside one.
 */
export function AppFilesProvider({ files, children }: { files?: AppFiles | undefined; children: ReactNode }): JSX.Element {
  const outer = useContext(FilesContext);
  return createElement(FilesContext.Provider, { value: files ?? outer }, children);
}

/** One file's picture. `image` holds the decoded picture, so the browser draws it in the frame it's asked for. */
interface Entry {
  image?: HTMLImageElement | undefined;
  looking?: boolean;
  /** A write finished while it was looking. */
  again?: boolean;
}

/** The first frame alone, as a picture of its own. */
async function firstFrame(blob: Blob): Promise<Blob> {
  const frame = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(frame.width, frame.height);
  canvas.getContext("2d")!.drawImage(frame, 0, 0);
  frame.close();
  return canvas.convertToBlob();
}

/** Decodes the picture. Undefined when it can't be shown. */
async function decode(bytes: Uint8Array): Promise<HTMLImageElement | undefined> {
  const kind = checkPicture(bytes);
  // Stryker disable next-line ConditionalExpression: without this, reading the kind throws, which is also no picture.
  if (!kind) return;
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: kind.type });
  const image = new Image();
  image.src = URL.createObjectURL(kind.animated ? await firstFrame(blob) : blob);
  try {
    await image.decode();
    return image;
  } catch {
    URL.revokeObjectURL(image.src);
    return;
  }
}

const nothing = (): undefined => undefined;

/** What an app's files have shown. A picture stays as first shown until its file is deleted. */
class PictureMemory {
  private readonly files: AppFiles;
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(files: AppFiles) {
    this.files = files;
    files.watch((path, change) => {
      if (change === "deleted") this.forget(path);
      // A look goes on after its last listener has gone, and a later one may join it.
      else if (this.listeners.has(path) || this.entries.get(path)?.looking) this.look(path, true);
    });
  }

  src(path: string): string | undefined {
    return this.entries.get(path)?.image?.src;
  }

  listen(path: string, listener: () => void): () => void {
    const listeners = this.listeners.get(path) ?? new Set();
    this.listeners.set(path, listeners.add(listener));
    this.look(path, false);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) this.listeners.delete(path);
    };
  }

  private look(path: string, written: boolean): void {
    const entry = this.entries.get(path) ?? {};
    this.entries.set(path, entry);
    if (entry.image) return;
    if (entry.looking) entry.again ||= written;
    else void this.find(path, entry);
  }

  private async find(path: string, entry: Entry): Promise<void> {
    entry.looking = true;
    do {
      entry.again = false;
      const image = await this.files.read(path).then(decode).catch(nothing);
      // Deleted meanwhile, so these bytes are gone.
      if (this.entries.get(path) !== entry) {
        if (image) URL.revokeObjectURL(image.src);
        return;
      }
      entry.image = image;
    } while (!entry.image && entry.again);
    entry.looking = false;
    this.tell(path);
  }

  private forget(path: string): void {
    const src = this.src(path);
    this.entries.delete(path);
    if (!src) return;
    this.tell(path);
    URL.revokeObjectURL(src);
  }

  private tell(path: string): void {
    this.listeners.get(path)?.forEach((listener) => listener());
  }
}

const memories = new WeakMap<AppFiles, PictureMemory>();

function memoryOf(files: AppFiles): PictureMemory {
  const memory = memories.get(files) ?? new PictureMemory(files);
  memories.set(files, memory);
  return memory;
}

const stay = (): void => {};

/**
 * The address of the picture in an app's file, or undefined while it has nothing to show.
 *
 * @internal
 */
export function useAppPicture(path: string | undefined): string | undefined {
  const files = useContext(FilesContext);
  const memory = files && path !== undefined ? memoryOf(files) : undefined;
  const listen = useCallback((listener: () => void) => memory ? memory.listen(path!, listener) : stay, [memory, path]);
  return useSyncExternalStore(listen, () => memory?.src(path!), nothing);
}
