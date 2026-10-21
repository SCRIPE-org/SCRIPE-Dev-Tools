/**
 * Deterministic GUID Generator (UUID v5)
 * Pure, browser-safe, zero external dependencies.
 */

function sha1(bytes: Uint8Array): Uint8Array {
  // Pure SHA-1 implementation
  let h0 = 0x67452301;
  let h1 = 0xEFCDAB89;
  let h2 = 0x98BADCFE;
  let h3 = 0x10325476;
  let h4 = 0xC3D2E1F0;

  const totalBits = bytes.length * 8;
  let padZeros = (56 - ((bytes.length + 1) % 64)) % 64;
  if (padZeros < 0) padZeros += 64;

  const totalLength = bytes.length + 1 + padZeros + 8;
  const padded = new Uint8Array(totalLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
  view.setBigUint64(totalLength - 8, BigInt(totalBits), false);

  const words = new Uint32Array(80);
  for (let i = 0; i < padded.length; i += 64) {
    for (let j = 0; j < 16; j++) {
      words[j] = view.getUint32(i + j * 4, false);
    }
    for (let j = 16; j < 80; j++) {
      const x = words[j - 3] ^ words[j - 8] ^ words[j - 14] ^ words[j - 16];
      words[j] = (x << 1) | (x >>> 31);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let j = 0; j < 80; j++) {
      let f: number;
      let k: number;
      if (j < 20) {
        f = (b & c) | ((~b) & d);
        k = 0x5A827999;
      } else if (j < 40) {
        f = b ^ c ^ d;
        k = 0x6ED9EBA1;
      } else if (j < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8F1BBCDC;
      } else {
        f = b ^ c ^ d;
        k = 0xCA62C1D6;
      }

      const temp = (((a << 5) | (a >>> 27)) + f + e + k + words[j]) >>> 0;
      e = d;
      d = c;
      c = ((b << 30) | (b >>> 2)) >>> 0;
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const result = new Uint8Array(20);
  const resultView = new DataView(result.buffer);
  resultView.setUint32(0, h0, false);
  resultView.setUint32(4, h1, false);
  resultView.setUint32(8, h2, false);
  resultView.setUint32(12, h3, false);
  resultView.setUint32(16, h4, false);
  return result;
}

function parseUuid(uuidStr: string): Uint8Array {
  const hex = uuidStr.replace(/-/g, "");
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function stringToBytes(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i);
  }
  return bytes;
}

export function uuidv5(name: string, namespace: string): string {
  const nsBytes = parseUuid(namespace);
  const nameBytes = stringToBytes(name);
  const combined = new Uint8Array(nsBytes.length + nameBytes.length);
  combined.set(nsBytes);
  combined.set(nameBytes, nsBytes.length);

  const hash = sha1(combined);

  // Set version 5 (bits 4-7 of time_hi_and_version to 0101)
  hash[6] = (hash[6] & 0x0f) | 0x50;
  // Set variant RFC 4122 (bits 6-7 of clock_seq_hi_and_reserved to 10)
  hash[8] = (hash[8] & 0x3f) | 0x80;

  const hex: string[] = [];
  for (let i = 0; i < 16; i++) {
    hex.push(hash[i].toString(16).padStart(2, "0"));
  }

  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join(""),
  ].join("-");
}

const SCRIPE_NAMESPACE = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

const NAMESPACES = {
  solutionFolder: uuidv5("solution-folder", SCRIPE_NAMESPACE),
  domainProject: uuidv5("domain-project", SCRIPE_NAMESPACE),
  applicationProject: uuidv5("application-project", SCRIPE_NAMESPACE),
  infrastructureProject: uuidv5("infrastructure-project", SCRIPE_NAMESPACE),
  testsProject: uuidv5("tests-project", SCRIPE_NAMESPACE),
};

export function solutionFolderGuid(moduleName: string): string {
  return uuidv5(moduleName, NAMESPACES.solutionFolder).toUpperCase();
}

export function domainProjectGuid(moduleName: string): string {
  return uuidv5(moduleName, NAMESPACES.domainProject).toUpperCase();
}

export function applicationProjectGuid(moduleName: string): string {
  return uuidv5(moduleName, NAMESPACES.applicationProject).toUpperCase();
}

export function infrastructureProjectGuid(moduleName: string): string {
  return uuidv5(moduleName, NAMESPACES.infrastructureProject).toUpperCase();
}

export function testsProjectGuid(moduleName: string): string {
  return uuidv5(moduleName, NAMESPACES.testsProject).toUpperCase();
}

export const SLN_GUIDS = {
  csharpProject: "FAE04EC0-301F-11D3-BF4B-00C04F79EFBC",
  solutionFolder: "2150E333-8FDC-42A3-9474-1A3956D46DE8",
  modulesSolutionFolder: "A1B2C3D4-0003-0000-0000-000000000003",
  srcSolutionFolder: "A1B2C3D4-0001-0000-0000-000000000001",
  testsSolutionFolder: "0AB3BF05-4346-4AA6-1389-037BE0695223",
};
