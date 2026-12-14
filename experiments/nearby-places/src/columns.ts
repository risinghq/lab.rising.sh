/** The files of a snapshot, one for each column, so that each stays under the 4 GB that Bun can map. */
export const COLUMNS = {
  /** For each row of the grid, the position of its first occupied cell. */
  rowStarts: Uint32Array,
  /** For each occupied cell, its column in the grid. */
  cellColumns: Uint32Array,
  /** For each occupied cell, the position of its first place. */
  cellStarts: Uint32Array,
  lat: Int32Array,
  lng: Int32Array,
  id: Uint32Array,
  category: Uint16Array,
  /** For each place, where its name starts in the file of names, in units of `NAME_UNIT`. */
  nameStarts: Uint32Array,
} as const;

export type ColumnName = keyof typeof COLUMNS;

/** Names start at even bytes, so 32 bits reach 8 GB of them. */
export const NAME_UNIT = 2;

export interface Manifest {
  geohashLength: number;
  places: number;
  categories: string[];
  /** The replication slot that holds every change since the snapshot was taken. */
  slot: string | null;
}

export const columnFile = (directory: string, name: ColumnName) =>
  `${directory}/${name}.bin`;
export const namesFile = (directory: string) => `${directory}/names.bin`;
export const manifestFile = (directory: string) => `${directory}/manifest.json`;
