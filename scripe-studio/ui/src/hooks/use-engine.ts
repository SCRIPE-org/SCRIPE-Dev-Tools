"use client";

// ─── useEngine Hook ───────────────────────────────────────────────
// Shared hook for engine connection state + WebSocket integration
// FIX: Uses useState for socket so consumers re-render when socket connects

import { useEffect, useState, useRef, useCallback } from "react";
import { io as socketIO, type Socket } from "socket.io-client";
import { engineApi, getEnginePort, type ActivityItem } from "@/lib/engine-client";

const ENGINE_URL = process.env.NEXT_PUBLIC_ENGINE_URL ?? "http://127.0.0.1:4201";

interface CommandOutput {
  id: string;
  line: string;
  done?: boolean;
  exitCode?: number;
}

interface UseEngineOptions {
  /** Enable WebSocket connection (for terminal, monitoring) */
  enableSocket?: boolean;
  /** Polling interval for data refresh (ms). 0 = no polling */
  pollInterval?: number;
}

interface UseEngineResult {
  connected: boolean;
  socket: Socket | null;
  enginePort: string;
  /** Re-check connection */
  retry: () => void;
  /** Subscribe to command output events */
  onCommandOutput: (handler: (data: CommandOutput) => void) => () => void;
  /** Subscribe to new activity events */
  onActivity: (handler: (activity: ActivityItem) => void) => () => void;
}

export function useEngine(options: UseEngineOptions = {}): UseEngineResult {
  const { enableSocket = false, pollInterval = 0 } = options;
  const [connected, setConnected] = useState(false);
  // FIX(BUG-5): Use useState instead of useRef so socket changes trigger re-renders
  const [socket, setSocket] = useState<Socket | null>(null);
  const socketInstanceRef = useRef<Socket | null>(null);
  const mountedRef = useRef(true);

  const checkConnection = useCallback(async () => {
    try {
      await engineApi.health();
      if (mountedRef.current) setConnected(true);
    } catch {
      if (mountedRef.current) setConnected(false);
    }
  }, []);

  // Connection check + polling
  useEffect(() => {
    mountedRef.current = true;
    let ignore = false;

    const check = () => {
      engineApi
        .health()
        .then(() => {
          if (mountedRef.current && !ignore) setConnected(true);
        })
        .catch(() => {
          if (mountedRef.current && !ignore) setConnected(false);
        });
    };

    check();

    const interval = pollInterval > 0
      ? setInterval(check, pollInterval)
      : null;

    return () => {
      ignore = true;
      mountedRef.current = false;
      if (interval) clearInterval(interval);
    };
  }, [pollInterval]);

  // WebSocket connection
  useEffect(() => {
    if (!enableSocket || !connected) return;

    const fetchTokenAndConnect = async () => {
      let token = "";
      try {
        // Read token from local Next.js API route (same as engine-client.ts)
        const res = await fetch(`/api/token`);
        if (res.ok) {
          const data = await res.json();
          token = data.token;
        }
      } catch {}

      const sock = socketIO(ENGINE_URL, {
        auth: { token },
        transports: ["websocket", "polling"],
      });

      sock.on("connect", () => {
        if (mountedRef.current) {
          socketInstanceRef.current = sock;
          setSocket(sock); // triggers re-render in consumers
        }
      });

      sock.on("disconnect", () => {
        if (mountedRef.current) {
          socketInstanceRef.current = null;
          setSocket(null);
        }
      });

      // Set immediately so it's available even before "connect" event
      socketInstanceRef.current = sock;
      setSocket(sock);
    };

    fetchTokenAndConnect();

    return () => {
      socketInstanceRef.current?.disconnect();
      socketInstanceRef.current = null;
      setSocket(null);
    };
  }, [enableSocket, connected]);

  const onCommandOutput = useCallback((handler: (data: CommandOutput) => void) => {
    const sock = socketInstanceRef.current;
    if (!sock) return () => {};

    sock.on("command:output", handler);
    return () => { sock.off("command:output", handler); };
  }, []);

  const onActivity = useCallback((handler: (activity: ActivityItem) => void) => {
    const sock = socketInstanceRef.current;
    if (!sock) return () => {};

    sock.on("activity:new" as any, handler);
    return () => { sock.off("activity:new" as any, handler); };
  }, []);

  return {
    connected,
    socket,
    enginePort: getEnginePort(),
    retry: checkConnection,
    onCommandOutput,
    onActivity,
  };
}
