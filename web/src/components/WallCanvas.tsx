"use client";

import { useEffect, useRef } from "react";

import { PALETTE } from "@/lib/data";
import type { TemplateDef } from "@/lib/types";

export interface Ghost {
  template: TemplateDef;
  x: number;
  y: number;
  crewId: number;
  crewColor: string;
}

interface WallCanvasProps {
  wall: number[];
  ghost?: Ghost | null;
  onHoverCell?: (cell: { x: number; y: number } | null) => void;
  onClickCell?: (cell: { x: number; y: number }) => void;
  className?: string;
  label?: string;
}

const SIZE = 640;
const CELL = SIZE / 32;
const BG = "#15130f";

export function WallCanvas({ wall, ghost, onHoverCell, onClickCell, className, label }: WallCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    // Exposed brick-concrete wall
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = "rgba(244,239,228,0.035)";
    for (let row = 0; row < 32; row += 4) {
      const offset = (row / 4) % 2 === 0 ? 0 : 4;
      for (let col = offset; col < 32; col += 12) {
        ctx.fillRect(col * CELL + 1, row * CELL + 1, Math.min(11, 32 - col) * CELL - 2, 4 * CELL - 2);
      }
    }

    // Painted cells
    for (let y = 0; y < 32; y++) {
      const rowStart = y * 32;
      for (let x = 0; x < 32; x++) {
        const code = wall[rowStart + x];
        if (code === 0) continue;
        ctx.fillStyle = PALETTE[code % 16];
        ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
      }
    }

    // Subtle pixel seams
    ctx.strokeStyle = "rgba(10,9,7,0.2)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 32; i++) {
      ctx.beginPath();
      ctx.moveTo(i * CELL + 0.5, 0);
      ctx.lineTo(i * CELL + 0.5, SIZE);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * CELL + 0.5);
      ctx.lineTo(SIZE, i * CELL + 0.5);
      ctx.stroke();
    }

    // Stencil ghost preview
    if (ghost) {
      const { template, x, y, crewColor } = ghost;
      ctx.save();
      ctx.globalAlpha = 0.78;
      for (let ty = 0; ty < template.height; ty++) {
        for (let tx = 0; tx < template.width; tx++) {
          const byte = template.cells[ty * template.width + tx];
          if (byte === 0) continue;
          ctx.fillStyle = PALETTE[byte - 1];
          ctx.fillRect((x + tx) * CELL, (y + ty) * CELL, CELL, CELL);
        }
      }
      ctx.restore();

      // Corner brackets around the target footprint
      const px = x * CELL;
      const py = y * CELL;
      const pw = template.width * CELL;
      const ph = template.height * CELL;
      ctx.save();
      ctx.strokeStyle = crewColor;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.strokeRect(px + 1.5, py + 1.5, pw - 3, ph - 3);
      ctx.setLineDash([]);
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#f5f0e6";
      const corner = 10;
      ctx.beginPath();
      ctx.moveTo(px, py + corner);
      ctx.lineTo(px, py);
      ctx.lineTo(px + corner, py);
      ctx.moveTo(px + pw - corner, py);
      ctx.lineTo(px + pw, py);
      ctx.lineTo(px + pw, py + corner);
      ctx.moveTo(px + pw, py + ph - corner);
      ctx.lineTo(px + pw, py + ph);
      ctx.lineTo(px + pw - corner, py + ph);
      ctx.moveTo(px + corner, py + ph);
      ctx.lineTo(px, py + ph);
      ctx.lineTo(px, py + ph - corner);
      ctx.stroke();
      ctx.restore();
    }
  }, [wall, ghost]);

  const handlePointer = (event: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(31, Math.floor(((event.clientX - rect.left) / rect.width) * 32)));
    const y = Math.max(0, Math.min(31, Math.floor(((event.clientY - rect.top) / rect.height) * 32)));
    return { x, y };
  };

  return (
    <canvas
      ref={canvasRef}
      className={`wall-canvas ${className ?? ""}`}
      style={{ width: "100%", height: "auto", aspectRatio: "1 / 1" }}
      role="img"
      aria-label={label ?? "PIXO district wall"}
      onPointerMove={onHoverCell ? (e) => onHoverCell(handlePointer(e)) : undefined}
      onPointerLeave={onHoverCell ? () => onHoverCell(null) : undefined}
      onClick={onClickCell ? (e) => onClickCell(handlePointer(e)) : undefined}
      data-interactive={onClickCell ? "true" : undefined}
    />
  );
}
