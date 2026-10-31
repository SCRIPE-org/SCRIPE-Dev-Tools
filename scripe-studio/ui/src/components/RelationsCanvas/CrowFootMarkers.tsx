"use client";

import React from "react";

/**
 * Crow's Foot SVG Markers for ERD Edges
 */
export function CrowFootMarkers() {
  return (
    <svg style={{ position: "absolute", top: 0, left: 0, width: 0, height: 0, pointerEvents: "none" }}>
      <defs>
        {/* Exactly One: || */}
        <marker
          id="marker-exactly-one"
          viewBox="0 0 20 20"
          refX="10"
          refY="10"
          markerWidth="12"
          markerHeight="12"
          orient="auto-start-reverse"
        >
          <line x1="6" y1="2" x2="6" y2="18" stroke="currentColor" strokeWidth="2" />
          <line x1="12" y1="2" x2="12" y2="18" stroke="currentColor" strokeWidth="2" />
        </marker>

        {/* Zero or One: o| */}
        <marker
          id="marker-zero-one"
          viewBox="0 0 24 20"
          refX="12"
          refY="10"
          markerWidth="14"
          markerHeight="12"
          orient="auto-start-reverse"
        >
          <circle cx="6" cy="10" r="4" fill="none" stroke="currentColor" strokeWidth="2" />
          <line x1="14" y1="2" x2="14" y2="18" stroke="currentColor" strokeWidth="2" />
        </marker>

        {/* Many: <{ */}
        <marker
          id="marker-crow-many"
          viewBox="0 0 20 20"
          refX="10"
          refY="10"
          markerWidth="14"
          markerHeight="14"
          orient="auto-start-reverse"
        >
          <path d="M 0 10 L 16 2 M 0 10 L 16 18 M 0 10 L 18 10" fill="none" stroke="currentColor" strokeWidth="2" />
        </marker>

        {/* Zero or Many: o{ */}
        <marker
          id="marker-zero-many"
          viewBox="0 0 28 20"
          refX="14"
          refY="10"
          markerWidth="18"
          markerHeight="14"
          orient="auto-start-reverse"
        >
          <circle cx="6" cy="10" r="3.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M 10 10 L 24 2 M 10 10 L 24 18 M 10 10 L 26 10" fill="none" stroke="currentColor" strokeWidth="2" />
        </marker>
      </defs>
    </svg>
  );
}
