-- Counts how many times a scan has been handed to Audiveris (ADR-10).
--
-- A scan runs in the background for minutes, so the replica can stop under
-- it (scale to zero, a deploy). On startup processing resumes every scan
-- still marked 'processing', and this count stops it from retrying forever a
-- scan that itself brings the container down.
--
-- Unlike sheets.updated_at in library's 002, adding this NOT NULL column with
-- a default in one step is right: SQL Server fills existing rows with 0, and
-- "never handed to Audiveris by this version" is true of every one of them.
ALTER TABLE annotations
  ADD scan_attempts INT NOT NULL
    CONSTRAINT df_annotations_scan_attempts DEFAULT 0
    CONSTRAINT ck_annotations_scan_attempts CHECK (scan_attempts >= 0);
