-- Plot grids are stored in the documents table with doc_type values
-- 'series_plot_grid' (series scope) and 'project_plot_grid' (standalone
-- project scope). The legacy check constraint on documents.doc_type only
-- allows the original hard-coded type list, so remove it.
--
-- Doc types are managed in the document_types table (Settings > document
-- types), which is where the allowed list lives now.
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_doc_type_check;
