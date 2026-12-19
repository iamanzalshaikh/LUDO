/** 15×15 Ludo track. Coordinates are [x, y], origin top-left. */

export const START_INDEX = [0, 13, 26, 39] as const;

export const PATH: ReadonlyArray<readonly [number, number]> = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7],
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14],
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7],
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0],
  [6, 0],
];

export const HOME: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]],
];

/** The four resting spots in each yard, evenly spaced around the middle of its box. */
export const YARDS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = ([[0, 0], [0, 9], [9, 9], [9, 0]] as const).map(([x, y]) => [
  [x + 1.4, y + 1.4],
  [x + 3.6, y + 1.4],
  [x + 1.4, y + 3.6],
  [x + 3.6, y + 3.6],
]);

export const SAFE_CELLS = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

export const SEAT_COLORS = ["#1f8a4c", "#c5383a", "#2a6fdb", "#e0a106"] as const;

export function globalCell(seat: number, pos: number): number | null {
  if (pos < 0 || pos > 50) return null;
  return (START_INDEX[seat] + pos) % 52;
}

export function tokenXY(seat: number, tokenIndex: number, pos: number): { x: number; y: number } {
  if (pos < 0) {
    const yard = YARDS[seat][tokenIndex] ?? YARDS[seat][0];
    return { x: yard[0], y: yard[1] };
  }
  if (pos <= 50) {
    const cell = PATH[globalCell(seat, pos)!];
    return { x: cell[0], y: cell[1] };
  }
  if (pos < 56) {
    const cell = HOME[seat][pos - 51];
    return { x: cell[0], y: cell[1] };
  }
  // Finished pawns line up in their own colour's triangle: top, left, bottom, right.
  // The first one home sits in the middle of the triangle, later ones beside it.
  const along = 7 + [-0.22, 0.22, -0.66, 0.66][tokenIndex];
  const [x, y] = [[along, 5.85], [5.85, along], [along, 8.15], [8.15, along]][seat];
  return { x, y };
}
