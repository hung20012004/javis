import type { Point2D } from '../../types/scene';
import { dist2D, lerp } from '../../utils/math';

/**
 * Real-time hand-stroke smoothing using Exponential Moving Average
 * and minimum segment filtering to eliminate webcam hand jitter.
 */
export class StrokeSmoother {
  private lastPoint: Point2D | null = null;
  private minDistance: number;
  private smoothing: number; // 0.15 (smooth) .. 0.75 (direct)

  constructor(smoothing = 0.35, minDistance = 3.5) {
    this.smoothing = smoothing;
    this.minDistance = minDistance;
  }

  public setSmoothing(smoothing: number): void {
    this.smoothing = Math.max(0.12, Math.min(0.85, smoothing));
  }

  public reset(): void {
    this.lastPoint = null;
  }

  public addPoint(raw: Point2D): Point2D | null {
    if (!this.lastPoint) {
      this.lastPoint = { x: raw.x, y: raw.y };
      return this.lastPoint;
    }

    const smoothed: Point2D = {
      x: lerp(this.lastPoint.x, raw.x, this.smoothing),
      y: lerp(this.lastPoint.y, raw.y, this.smoothing),
    };

    if (dist2D(this.lastPoint.x, this.lastPoint.y, smoothed.x, smoothed.y) < this.minDistance) {
      return null;
    }

    this.lastPoint = smoothed;
    return smoothed;
  }
}

/**
 * Renders a smooth quadratic curve through stroke points on a 2D canvas.
 */
export function drawSmoothPath(
  ctx: CanvasRenderingContext2D,
  points: Point2D[]
): void {
  if (points.length === 0) return;
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, Math.max(1.5, ctx.lineWidth * 0.5), 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);

  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) * 0.5;
    const midY = (points[i].y + points[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
  }

  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
}

/**
 * Computes centroid and re-centers stroke points relative to their centroid
 * so freehand drawings become first-class movable/rotatable/scalable SceneObjects.
 */
export function normalizeStrokeToObject(worldPoints: Point2D[]): {
  center: Point2D;
  localPoints: Point2D[];
  width: number;
  height: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const p of worldPoints) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const centerX = (minX + maxX) * 0.5;
  const centerY = (minY + maxY) * 0.5;

  return {
    center: { x: centerX, y: centerY },
    localPoints: worldPoints.map((p) => ({
      x: p.x - centerX,
      y: p.y - centerY,
    })),
    width: Math.max(24, maxX - minX),
    height: Math.max(24, maxY - minY),
  };
}
