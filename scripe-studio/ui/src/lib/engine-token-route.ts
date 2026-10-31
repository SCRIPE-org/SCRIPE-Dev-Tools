import { NextResponse } from "next/server";
import { isAllowedStudioTokenRequest } from "./token-access";

/** Build the local token handler with an injectable reader for security tests. */
export function createEngineTokenHandler(readToken: () => string) {
  return async function handleEngineTokenRequest(request: Request) {
    const responseHeaders = {
      "Cache-Control": "private, no-store",
      Vary: "Host, Origin",
    };

    if (!isAllowedStudioTokenRequest(request.headers.get("host"), request.headers.get("origin"))) {
      return NextResponse.json({ token: "" }, { status: 403, headers: responseHeaders });
    }

    try {
      return NextResponse.json({ token: readToken() }, { headers: responseHeaders });
    } catch {
      return NextResponse.json({ token: "" }, { status: 500, headers: responseHeaders });
    }
  };
}
