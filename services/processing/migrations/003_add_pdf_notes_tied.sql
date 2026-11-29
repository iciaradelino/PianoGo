-- Marks notes a tie holds on from the note before them, so the piano does
-- not strike them again.
--
-- Existing rows get 0: notes read before ties were detected are all played,
-- as they were. Generating a sheet's labels again reads its ties.
ALTER TABLE pdf_notes
  ADD tied BIT NOT NULL
    CONSTRAINT df_pdf_notes_tied DEFAULT 0;
