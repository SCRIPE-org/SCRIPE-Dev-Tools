/**
 * Capture-aware file emission.
 *
 * Generators call `emitFile` instead of `writeFileSync`. In capture mode (used by
 * `scripe gen-preview`, i.e. SCRIPE Studio's live preview) nothing touches the disk —
 * every file the generator would write is collected with its exact content instead.
 */
import { writeFileSync } from "node:fs";

export interface CapturedFile {
      path: string;
      content: string;
}

let sink: CapturedFile[] | null = null;

export function beginCapture(): void {
      sink = [];
}

export function endCapture(): CapturedFile[] {
      const out = sink ?? [];
      sink = null;
      return out;
}

export function isCapturing(): boolean {
      return sink !== null;
}

export function emitFile(path: string, content: string, _encoding: string = "utf-8"): void {
      if (sink) {
            // last write wins (wiring may rewrite the same file)
            const existing = sink.findIndex((f) => f.path === path);
            if (existing >= 0) sink[existing] = { path, content };
            else sink.push({ path, content });
            return;
      }
      writeFileSync(path, content, "utf-8");
}
