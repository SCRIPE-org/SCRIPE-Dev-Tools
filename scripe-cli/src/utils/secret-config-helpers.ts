/**
 * JSONC-safe configuration upserter and cross-platform PKCS#12 (.pfx)
 * self-signed certificate generator for `scripe secrets generate`.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface ObjectSpan {
  openBrace: number;
  closeBrace: number;
}

interface PropertySpan {
  key: string;
  valueStart: number;
  valueEnd: number;
  isObject: boolean;
}

/** Skip whitespace and JSONC (`//` and `/* ... *\/`) comments starting at `pos`. */
function skipTrivia(src: string, pos: number): number {
  let i = pos;
  while (i < src.length) {
    const ch = src[i];
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      i += 2;
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    break;
  }
  return i;
}

/** Scan a JSON string literal starting at opening `"` and return `{ value, nextIndex }`. */
function scanString(src: string, startQuote: number): { value: string; nextIndex: number } {
  let i = startQuote + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === '"') {
      const raw = src.slice(startQuote, i + 1);
      let decoded = raw.slice(1, -1);
      try {
        decoded = JSON.parse(raw);
      } catch {
        // Keep unescaped slice if literal contains unusual escape
      }
      return { value: decoded, nextIndex: i + 1 };
    }
    i++;
  }
  return { value: "", nextIndex: src.length };
}

/** Find the end index (exclusive) of a brace/bracket block starting at `openIdx`. */
function findMatchingContainerEnd(src: string, openIdx: number): number {
  const openChar = src[openIdx];
  const closeChar = openChar === "{" ? "}" : "]";
  let depth = 0;
  let i = openIdx;

  while (i < src.length) {
    i = skipTrivia(src, i);
    if (i >= src.length) break;
    const ch = src[i];
    if (ch === '"') {
      i = scanString(src, i).nextIndex;
      continue;
    }
    if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return src.length;
}

/** Scan top-level properties directly inside `{ ... }` spanned by `span`. */
function listDirectProperties(src: string, span: ObjectSpan): PropertySpan[] {
  const props: PropertySpan[] = [];
  let i = span.openBrace + 1;

  while (i < span.closeBrace) {
    i = skipTrivia(src, i);
    if (i >= span.closeBrace || src[i] === "}") break;
    if (src[i] === ",") {
      i++;
      continue;
    }
    if (src[i] !== '"') {
      i++;
      continue;
    }

    const { value: key, nextIndex } = scanString(src, i);
    i = skipTrivia(src, nextIndex);
    if (src[i] !== ":") {
      continue;
    }
    i = skipTrivia(src, i + 1);
    if (i >= span.closeBrace) break;

    const valueStart = i;
    let valueEnd = i;
    let isObject = false;

    if (src[i] === "{") {
      isObject = true;
      valueEnd = findMatchingContainerEnd(src, i);
    } else if (src[i] === "[") {
      valueEnd = findMatchingContainerEnd(src, i);
    } else if (src[i] === '"') {
      valueEnd = scanString(src, i).nextIndex;
    } else {
      while (valueEnd < span.closeBrace && !",}\r\n".includes(src[valueEnd])) {
        if (src[valueEnd] === "/" && (src[valueEnd + 1] === "/" || src[valueEnd + 1] === "*")) break;
        valueEnd++;
      }
      valueEnd = src.slice(valueStart, valueEnd).trimEnd().length + valueStart;
    }

    props.push({ key, valueStart, valueEnd, isObject });
    i = valueEnd;
  }

  return props;
}

function detectIndentUnit(src: string): string {
  const match = src.match(/^\{\r?\n([ \t]+)"/m);
  if (match && match[1].length > 0) return match[1];
  return "  ";
}

function detectLineEnding(src: string): string {
  return src.includes("\r\n") ? "\r\n" : "\n";
}

function buildNestedBlock(remainingParts: string[], newValue: string, baseDepth: number, indentUnit: string, eol: string): string {
  const pad = indentUnit.repeat(baseDepth);
  if (remainingParts.length === 1) {
    return `${pad}${JSON.stringify(remainingParts[0])}: ${JSON.stringify(newValue)}`;
  }
  const inner = buildNestedBlock(remainingParts.slice(1), newValue, baseDepth + 1, indentUnit, eol);
  return `${pad}${JSON.stringify(remainingParts[0])}: {${eol}${inner}${eol}${pad}}`;
}

/**
 * Safely updates or inserts a dot-delimited JSON/JSONC configuration path
 * without disturbing comments, sibling sections, or formatting.
 */
export function upsertJsonValue(content: string, keyPath: string, newValue: string): string {
  const parts = keyPath.split(".").filter(Boolean);
  if (parts.length === 0) return content;

  const firstBrace = skipTrivia(content, 0);
  if (content[firstBrace] !== "{") return content;

  const rootEnd = findMatchingContainerEnd(content, firstBrace) - 1;
  let currentSpan: ObjectSpan = { openBrace: firstBrace, closeBrace: rootEnd };
  const indentUnit = detectIndentUnit(content);
  const eol = detectLineEnding(content);

  for (let idx = 0; idx < parts.length; idx++) {
    const segment = parts[idx];
    const props = listDirectProperties(content, currentSpan);
    const matched = props.find((p) => p.key.toLowerCase() === segment.toLowerCase());

    if (matched) {
      if (idx === parts.length - 1) {
        return content.slice(0, matched.valueStart) + JSON.stringify(newValue) + content.slice(matched.valueEnd);
      }
      if (matched.isObject) {
        currentSpan = { openBrace: matched.valueStart, closeBrace: matched.valueEnd - 1 };
        continue;
      }
      // Existing scalar/null at intermediate path — replace it with nested object
      const block = buildNestedBlock(parts.slice(idx), newValue, idx + 1, indentUnit, eol);
      const colonIdx = content.lastIndexOf(":", matched.valueStart);
      const propStart = content.lastIndexOf('"', colonIdx);
      const lineStart = content.lastIndexOf("\n", propStart);
      const indentStart = lineStart === -1 ? 0 : lineStart + 1;
      const before = content.slice(0, indentStart);
      const after = content.slice(matched.valueEnd);
      return before + block + after;
    }

    // Missing property — insert inside `currentSpan` before `currentSpan.closeBrace`
    const depth = idx + 1;
    const block = buildNestedBlock(parts.slice(idx), newValue, depth, indentUnit, eol);
    const parentPad = indentUnit.repeat(depth - 1);

    if (props.length > 0) {
      const last = props[props.length - 1];
      const between = content.slice(last.valueEnd, currentSpan.closeBrace);
      const hasComma = /^\s*,/.test(between);
      const insertionPrefix = hasComma ? "" : ",";
      const trailingWsMatch = between.match(/(\r?\n[ \t]*)$/);
      const tailSliceStart = trailingWsMatch ? currentSpan.closeBrace - trailingWsMatch[1].length : currentSpan.closeBrace;

      return (
        content.slice(0, last.valueEnd) +
        insertionPrefix +
        content.slice(last.valueEnd, tailSliceStart) +
        `${eol}${block}${eol}${parentPad}` +
        content.slice(currentSpan.closeBrace)
      );
    }

    // Empty `{}` object
    return (
      content.slice(0, currentSpan.openBrace + 1) +
      `${eol}${block}${eol}${parentPad}` +
      content.slice(currentSpan.closeBrace)
    );
  }

  return content;
}

function resolveOpenSslBinary(): string | null {
  const candidates = process.platform === "win32"
    ? [
        "openssl",
        "C:\\Program Files\\Git\\usr\\bin\\openssl.exe",
        "C:\\Program Files (x86)\\Git\\usr\\bin\\openssl.exe",
      ]
    : ["openssl"];

  for (const bin of candidates) {
    if (bin !== "openssl" && !existsSync(bin)) continue;
    try {
      execFileSync(bin, ["version"], { stdio: ["ignore", "pipe", "pipe"] });
      return bin;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/**
 * Generates an RSA-2048 self-signed PKCS#12 (.pfx) certificate protected by `password`
 * and returns its Base64 payload compatible with .NET `X509CertificateLoader.LoadPkcs12`.
 */
export function generateSelfSignedPfxBase64(subjectName: string, password: string): string {
  const openSsl = resolveOpenSslBinary();
  if (openSsl) {
    const dir = mkdtempSync(join(tmpdir(), "scripe-pfx-"));
    try {
      const safeCn = subjectName.replace(/^CN=/i, "").replace(/[^A-Za-z0-9 ._-]/g, "").trim() || "SCRIPE Certificate";
      const cnfPath = join(dir, "openssl.cnf");
      const keyPath = join(dir, "cert.key");
      const crtPath = join(dir, "cert.crt");
      const pfxPath = join(dir, "cert.pfx");
      const passPath = join(dir, "pass.txt");
      writeFileSync(passPath, `${password}\n`, "utf-8");
      writeFileSync(
        cnfPath,
        [
          "[req]",
          "distinguished_name = req_distinguished_name",
          "x509_extensions = v3_req",
          "prompt = no",
          "[req_distinguished_name]",
          `CN = ${safeCn}`,
          "[v3_req]",
          "basicConstraints = critical, CA:FALSE",
          "keyUsage = critical, digitalSignature, keyEncipherment",
          "",
        ].join("\n"),
        "utf-8"
      );

      const childEnv = { ...process.env, OPENSSL_CONF: cnfPath };

      execFileSync(
        openSsl,
        [
          "req", "-x509", "-newkey", "rsa:2048", "-nodes",
          "-keyout", keyPath,
          "-out", crtPath,
          "-sha256", "-days", "730",
          "-config", cnfPath,
          "-extensions", "v3_req",
        ],
        { stdio: ["ignore", "pipe", "pipe"], env: childEnv }
      );

      execFileSync(
        openSsl,
        [
          "pkcs12", "-export",
          "-out", pfxPath,
          "-inkey", keyPath,
          "-in", crtPath,
          "-passout", `file:${passPath}`,
        ],
        { stdio: ["ignore", "pipe", "pipe"], env: childEnv }
      );

      return readFileSync(pfxPath).toString("base64");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  if (process.platform === "win32") {
    const psScript = [
      "$rsa = [System.Security.Cryptography.RSA]::Create(2048);",
      "try {",
      "  $req = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new($env:SCRIPE_PFX_SUBJECT, $rsa, [System.Security.Cryptography.HashAlgorithmName]::SHA256, [System.Security.Cryptography.RSASignaturePadding]::Pkcs1);",
      "  $req.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new([System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment, $true));",
      "  $now = [DateTimeOffset]::UtcNow;",
      "  $cert = $req.CreateSelfSigned($now.AddMinutes(-5), $now.AddYears(2));",
      "  try { [Convert]::ToBase64String($cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pfx, $env:SCRIPE_PFX_PASS)) } finally { $cert.Dispose() }",
      "} finally { $rsa.Dispose() }",
    ].join(" ");

    const b64 = execFileSync(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", psScript],
      {
        encoding: "utf-8",
        env: {
          ...process.env,
          SCRIPE_PFX_SUBJECT: `CN=${subjectName.replace(/^CN=/i, "")}`,
          SCRIPE_PFX_PASS: password,
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    ).trim();

    if (b64.length > 0) return b64;
  }

  throw new Error(
    "Unable to generate PKCS#12 PFX certificate: neither OpenSSL nor Windows .NET CertificateRequest is available."
  );
}
