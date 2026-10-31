"use client";

import React, { type ReactNode } from "react";
import { isCapabilitySupported, PLATFORM_CAPABILITIES, type CapabilityId } from "@scripe/codegen";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export interface CapabilityProps {
  id: CapabilityId | string;
  mode?: "hide" | "soon";
  fallback?: ReactNode;
  children: ReactNode;
}

/**
 * Platform Capability Gate
 *
 * Controls visibility or disabled state of UI elements based on PLATFORM_CAPABILITIES.
 * - mode="hide" (default): Renders null (or fallback) if the capability is unsupported.
 * - mode="soon": Renders children with disabled styling and a tooltip explaining capability status.
 */
export function Capability({
  id,
  mode = "hide",
  fallback = null,
  children,
}: CapabilityProps) {
  const supported = isCapabilitySupported(id);

  if (supported) {
    return <>{children}</>;
  }

  if (mode === "hide") {
    return <>{fallback}</>;
  }

  const cap = PLATFORM_CAPABILITIES[id as CapabilityId];
  const tooltipText = cap
    ? `Capability "${cap.name}" is currently ${cap.status}: ${cap.description ?? "Coming in future release."}`
    : `Capability "${id}" is not supported yet.`;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="opacity-50 pointer-events-none cursor-not-allowed select-none">
            {children}
          </div>
        </TooltipTrigger>
        <TooltipContent>
          <p className="text-xs">{tooltipText}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
