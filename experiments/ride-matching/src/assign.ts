/**
 * Gives each row its own column, so that the costs add up to the least (the Hungarian method).
 * There must be at least as many columns as rows. Returns the column of each row.
 */
export function assign(rows: number, columns: number, cost: (row: number, column: number) => number): number[] {
  // Row 0 and column 0 are helpers. The real ones start at 1.
  const rowPrice = new Float64Array(rows + 1);
  const columnPrice = new Float64Array(columns + 1);
  const rowOf = new Int32Array(columns + 1);
  const cameFrom = new Int32Array(columns + 1);

  for (let row = 1; row <= rows; row++) {
    const least = new Float64Array(columns + 1).fill(Infinity);
    const seen = new Uint8Array(columns + 1);
    rowOf[0] = row;
    let column = 0;
    do {
      seen[column] = 1;
      const current = rowOf[column]!;
      let step = Infinity;
      let nextColumn = 0;
      for (let other = 1; other <= columns; other++) {
        if (seen[other]) continue;
        const extra = cost(current - 1, other - 1) - rowPrice[current]! - columnPrice[other]!;
        if (extra < least[other]!) {
          least[other] = extra;
          cameFrom[other] = column;
        }
        if (least[other]! < step) {
          step = least[other]!;
          nextColumn = other;
        }
      }
      for (let other = 0; other <= columns; other++) {
        if (seen[other]) {
          rowPrice[rowOf[other]!]! += step;
          columnPrice[other]! -= step;
        } else least[other]! -= step;
      }
      column = nextColumn;
    } while (rowOf[column] !== 0);
    // Every row on the path moves to its new column.
    while (column !== 0) {
      const before = cameFrom[column]!;
      rowOf[column] = rowOf[before]!;
      column = before;
    }
  }

  const chosen = new Array<number>(rows);
  for (let column = 1; column <= columns; column++) if (rowOf[column]) chosen[rowOf[column]! - 1] = column - 1;
  return chosen;
}
