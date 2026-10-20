/**
 * Thin, TTY-safe wrapper over @clack/prompts — the single prompt/spinner dependency of the CLI.
 * Replaces inquirer (prompts) and ora (spinners).
 */
import * as clack from "@clack/prompts";

/** Thrown-free cancel handling: Ctrl+C in a prompt resolves to `undefined`. */
function unwrap<T>(value: T): Exclude<T, symbol> | undefined {
      if (typeof value === "symbol" || clack.isCancel(value)) return undefined;
      return value as Exclude<T, symbol>;
}

export async function confirmPrompt(message: string, initialValue = false): Promise<boolean> {
      if (!process.stdout.isTTY) return initialValue;
      return unwrap(await clack.confirm({ message, initialValue })) ?? false;
}

export async function selectPrompt<T extends string>(
      message: string,
      options: { value: T; label: string }[],
      initialValue?: T
): Promise<T | undefined> {
      if (!process.stdout.isTTY) return initialValue;
      return unwrap(await clack.select<T>({ message, options: options as never, initialValue }));
}

export async function textPrompt(
      message: string,
      opts: { initialValue?: string; placeholder?: string; validate?: (value: string) => string | undefined } = {}
): Promise<string | undefined> {
      if (!process.stdout.isTTY) return opts.initialValue;
      return unwrap(await clack.text({
            message,
            initialValue: opts.initialValue,
            placeholder: opts.placeholder,
            validate: opts.validate ? (v) => opts.validate!(v ?? "") : undefined,
      }));
}

/** ora-compatible surface used by the CLI: `.text`, `.succeed()`, `.fail()`, `.stop()`. */
export interface CliSpinner {
      text: string;
      succeed(message?: string): void;
      fail(message?: string): void;
      stop(message?: string): void;
}

export function createSpinner(text: string): CliSpinner {
      const tty = Boolean(process.stdout.isTTY);
      const s = tty ? clack.spinner() : undefined;
      let finished = false;
      let current = text;
      if (s) s.start(text);
      else console.log(`  … ${text}`);
      return {
            get text() { return current; },
            set text(value: string) {
                  current = value;
                  if (s && !finished) s.message(value);
            },
            succeed(message?: string) {
                  if (finished) return;
                  finished = true;
                  if (s) s.stop(message ?? current);
                  else console.log(`  ✓ ${message ?? current}`);
            },
            fail(message?: string) {
                  if (finished) return;
                  finished = true;
                  if (s) s.stop(`✗ ${message ?? current}`);
                  else console.log(`  ✗ ${message ?? current}`);
            },
            stop(message?: string) {
                  if (finished) return;
                  finished = true;
                  if (s) s.stop(message ?? current);
            },
      };
}
