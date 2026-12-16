// Screen pixels, independent of board zoom and press duration.
export const DRAG_DISTANCE = 5;
export const pastDragDistance = (dx: number, dy: number) => Math.hypot(dx, dy) > DRAG_DISTANCE;
