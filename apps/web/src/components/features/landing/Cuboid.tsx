import type { CSSProperties } from "react";
import styles from "./landing.module.css";

const faces = [styles.front, styles.back, styles.left, styles.right, styles.top, styles.bottom];

export function Cuboid({ className, size: [width, height, depth] }: {
  className: string;
  size: [number, number, number];
}) {
  return (
    <div
      className={`${styles.box3d} ${className}`}
      style={{ "--w": `${width}px`, "--h": `${height}px`, "--d": `${depth}px` } as CSSProperties}
    >
      {faces.map((face) => <span key={face} className={face} />)}
    </div>
  );
}
