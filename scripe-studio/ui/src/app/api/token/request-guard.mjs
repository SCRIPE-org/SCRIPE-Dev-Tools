const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function parseHttpUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * Only the local Studio UI may retrieve the engine's per-startup bearer token.
 * A Host allowlist also prevents DNS-rebinding hostnames from reaching this route.
 * @param {string | null} hostHeader
 * @param {string | null} originHeader
 */
export function isTrustedLocalStudioRequest(hostHeader, originHeader) {
  if (!hostHeader || /[\s/@\\?#]/.test(hostHeader)) return false;

  const requestUrl = parseHttpUrl(`http://${hostHeader}`);
  if (
    !requestUrl ||
    requestUrl.username ||
    requestUrl.password ||
    requestUrl.pathname !== "/" ||
    requestUrl.search ||
    requestUrl.hash ||
    !LOOPBACK_HOSTNAMES.has(requestUrl.hostname.toLowerCase())
  ) {
    return false;
  }

  if (originHeader === null) return true;
  if (!originHeader || originHeader === "null") return false;

  const originUrl = parseHttpUrl(originHeader);
  return Boolean(
    originUrl &&
      originUrl.protocol === requestUrl.protocol &&
      !originUrl.username &&
      !originUrl.password &&
      originUrl.pathname === "/" &&
      !originUrl.search &&
      !originUrl.hash &&
      originUrl.origin === originHeader &&
      originUrl.host.toLowerCase() === requestUrl.host.toLowerCase() &&
      LOOPBACK_HOSTNAMES.has(originUrl.hostname.toLowerCase()),
  );
}
