-- Migration: Add calibration_method to atlas_maps
-- Date: 2026-12-11
-- Phase 1: Core Atlas framework
--
-- Spec 5.2 keeps the calibration METHOD alongside its value
-- (dimensions | line | schematic) so the UI can restore how a map was
-- calibrated, not just the number. Purely additive; the column has a
-- safe default for existing rows (schematic = unscaled).

ALTER TABLE atlas_maps ADD COLUMN IF NOT EXISTS calibration_method TEXT NOT NULL DEFAULT 'schematic';

-- Tell PostgREST to drop its schema cache so the column is visible
-- to clients immediately after applying this file.
NOTIFY pgrst, 'reload schema';
