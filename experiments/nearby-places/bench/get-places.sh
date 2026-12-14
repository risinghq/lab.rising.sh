#!/bin/sh
# Downloads the places of Overture Maps (about 1.4 GB) into the file named first.
# Needs duckdb. The data comes from overturemaps.org and keeps its licences.
set -eu
duckdb -c "
INSTALL httpfs; LOAD httpfs;
SET s3_region = 'us-west-2';
SET enable_progress_bar = false;
COPY (
  SELECT
    (bbox.ymin + bbox.ymax) / 2 AS lat,
    (bbox.xmin + bbox.xmax) / 2 AS lng,
    names.primary AS name,
    basic_category AS category
  FROM read_parquet('s3://overturemaps-us-west-2/release/2026-11-18.0/theme=places/type=place/*')
) TO '$1' (FORMAT parquet, COMPRESSION zstd);"
