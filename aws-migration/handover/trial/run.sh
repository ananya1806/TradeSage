#!/bin/bash
# Trial only: each Lambda instance gets its own throwaway embedded database.
# The deployment zip loses empty folders and the runtime has no tar, so recreate them here.
if [ ! -d /tmp/db ]; then
  cp -r /var/task/seed-db /tmp/db
  for d in pg_snapshots pg_commit_ts pg_stat pg_stat_tmp pg_notify pg_serial pg_replslot pg_tblspc pg_twophase pg_dynshmem pg_wal/archive_status pg_wal/summaries pg_logical/snapshots pg_logical/mappings; do
    mkdir -p "/tmp/db/$d"
  done
fi
exec node server.js
