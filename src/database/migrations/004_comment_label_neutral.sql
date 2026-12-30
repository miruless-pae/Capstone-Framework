-- Migration 004: label "neutral" untuk komentar tanpa sentimen yang jelas.
-- Jalankan SEBELUM API versi baru dinyalakan. Aman dijalankan berulang.
ALTER TYPE comment_labels_label_enum ADD VALUE IF NOT EXISTS 'neutral';
