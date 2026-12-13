"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface Cuboid3DProps {
  width: number;
  height: number;
  depth: number;
  className?: string;
  faceClassName?: string;
  topClassName?: string;
  sideClassName?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

/**
 * Pure CSS-3D box rendered with `preserve-3d` faces and Stitch tokens.
 */
export function Cuboid3D({
  width,
  height,
  depth,
  className,
  faceClassName,
  topClassName,
  sideClassName,
  style,
  children,
}: Cuboid3DProps) {
  const halfW = width / 2;
  const halfH = height / 2;
  const halfD = depth / 2;

  const baseFace =
    "absolute left-1/2 top-1/2 border border-border/70";

  return (
    <div
      className={cn("pointer-events-none relative", className)}
      style={{
        width: 0,
        height: 0,
        transformStyle: "preserve-3d",
        ...style,
      }}
      aria-hidden="true"
    >
      {/* Front */}
      <div
        className={cn(baseFace, faceClassName)}
        style={{
          width,
          height,
          marginLeft: -halfW,
          marginTop: -halfH,
          backfaceVisibility: "visible",
          transform: `translateZ(${halfD}px)`,
        }}
      >
        {children}
      </div>
      {/* Back */}
      <div
        className={cn(baseFace, faceClassName)}
        style={{
          width,
          height,
          marginLeft: -halfW,
          marginTop: -halfH,
          backfaceVisibility: "visible",
          transform: `rotateY(180deg) translateZ(${halfD}px)`,
        }}
      />
      {/* Left */}
      <div
        className={cn(baseFace, sideClassName ?? faceClassName)}
        style={{
          width: depth,
          height,
          marginLeft: -halfD,
          marginTop: -halfH,
          backfaceVisibility: "visible",
          transform: `rotateY(-90deg) translateZ(${halfW}px)`,
        }}
      />
      {/* Right */}
      <div
        className={cn(baseFace, sideClassName ?? faceClassName)}
        style={{
          width: depth,
          height,
          marginLeft: -halfD,
          marginTop: -halfH,
          backfaceVisibility: "visible",
          transform: `rotateY(90deg) translateZ(${halfW}px)`,
        }}
      />
      {/* Top */}
      <div
        className={cn(baseFace, topClassName ?? faceClassName)}
        style={{
          width,
          height: depth,
          marginLeft: -halfW,
          marginTop: -halfD,
          backfaceVisibility: "visible",
          transform: `rotateX(90deg) translateZ(${halfH}px)`,
        }}
      />
      {/* Bottom */}
      <div
        className={cn(baseFace, sideClassName ?? faceClassName)}
        style={{
          width,
          height: depth,
          marginLeft: -halfW,
          marginTop: -halfD,
          backfaceVisibility: "visible",
          transform: `rotateX(-90deg) translateZ(${halfH}px)`,
        }}
      />
    </div>
  );
}

interface Tilt3DCardProps {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
}

/**
 * Pointer-reactive subtle 3D perspective tilt wrapper (respects prefers-reduced-motion).
 */
export function Tilt3DCard({
  children,
  className,
  maxTilt = 6,
}: Tilt3DCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, active: false });
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || e.pointerType === "touch") return;
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-py * maxTilt * 2).toFixed(2)),
      ry: Number((px * maxTilt * 2).toFixed(2)),
      active: true,
    });
  };

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0, active: false });
  };

  return (
    <div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn("h-full", className)}
      style={{ perspective: "1000px" }}
    >
      <div
        className="h-full transition-transform duration-200 ease-out motion-reduce:transform-none motion-reduce:transition-none"
        style={
          reducedMotion
            ? undefined
            : {
                transform: tilt.active
                  ? `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(4px)`
                  : "rotateX(0deg) rotateY(0deg) translateZ(0px)",
                transformStyle: "preserve-3d",
              }
        }
      >
        {children}
      </div>
    </div>
  );
}
