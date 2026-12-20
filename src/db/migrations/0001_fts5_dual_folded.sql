-- Custom SQL migration file: Dual-folded German FTS5 virtual tables and all 10 triggers.
-- Use single-line comments only and delimit every statement with the Drizzle breakpoint marker.
CREATE VIRTUAL TABLE IF NOT EXISTS exercises_fts USING fts5(
  exercise_key UNINDEXED,
  source UNINDEXED,
  user_id UNINDEXED,
  name_de,
  name_en,
  aliases,
  equipment,
  muscles_text,
  search_folded,
  tokenize='unicode61 remove_diacritics 2'
);
--> statement-breakpoint
-- Catalog triggers (exercise_translations_de + exercise_catalog).
CREATE TRIGGER trg_ex_de_ai AFTER INSERT ON exercise_translations_de BEGIN
  INSERT INTO exercises_fts(exercise_key, source, user_id, name_de, name_en, aliases, equipment, muscles_text, search_folded)
  SELECT c.id, 'catalog', '', NEW.name_de, c.name_en, NEW.aliases_de, c.equipment,
         c.primary_muscles_json || ' ' || c.secondary_muscles_json,
         replace(replace(NEW.name_de || ' ' || NEW.aliases_de || ' ' || c.name_en, 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
         replace(replace(replace(replace(replace(replace(replace(replace(NEW.name_de || ' ' || NEW.aliases_de, 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  FROM exercise_catalog c WHERE c.id = NEW.exercise_id;
END;
--> statement-breakpoint
CREATE TRIGGER trg_ex_de_au AFTER UPDATE ON exercise_translations_de BEGIN
  DELETE FROM exercises_fts WHERE exercise_key = OLD.exercise_id AND source = 'catalog';
  INSERT INTO exercises_fts(exercise_key, source, user_id, name_de, name_en, aliases, equipment, muscles_text, search_folded)
  SELECT c.id, 'catalog', '', NEW.name_de, c.name_en, NEW.aliases_de, c.equipment,
         c.primary_muscles_json || ' ' || c.secondary_muscles_json,
         replace(replace(NEW.name_de || ' ' || NEW.aliases_de || ' ' || c.name_en, 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
         replace(replace(replace(replace(replace(replace(replace(replace(NEW.name_de || ' ' || NEW.aliases_de, 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  FROM exercise_catalog c WHERE c.id = NEW.exercise_id;
END;
--> statement-breakpoint
CREATE TRIGGER trg_ex_de_ad AFTER DELETE ON exercise_translations_de BEGIN
  DELETE FROM exercises_fts WHERE exercise_key = OLD.exercise_id AND source = 'catalog';
END;
--> statement-breakpoint
CREATE TRIGGER trg_ex_cat_au AFTER UPDATE ON exercise_catalog BEGIN
  DELETE FROM exercises_fts WHERE exercise_key = OLD.id AND source = 'catalog';
  INSERT INTO exercises_fts(exercise_key, source, user_id, name_de, name_en, aliases, equipment, muscles_text, search_folded)
  SELECT NEW.id, 'catalog', '', d.name_de, NEW.name_en, d.aliases_de, NEW.equipment,
         NEW.primary_muscles_json || ' ' || NEW.secondary_muscles_json,
         replace(replace(d.name_de || ' ' || d.aliases_de || ' ' || NEW.name_en, 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
         replace(replace(replace(replace(replace(replace(replace(replace(d.name_de || ' ' || d.aliases_de, 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  FROM exercise_translations_de d WHERE d.exercise_id = NEW.id;
END;
--> statement-breakpoint
-- Custom exercise triggers (automatically remove soft-delete tombstones).
CREATE TRIGGER trg_custom_ex_ai AFTER INSERT ON custom_exercises WHEN NEW.deleted_at IS NULL BEGIN
  INSERT INTO exercises_fts(exercise_key, source, user_id, name_de, name_en, aliases, equipment, muscles_text, search_folded)
  VALUES (
    NEW.id, 'custom', NEW.user_id, NEW.name, '', NEW.aliases, coalesce(NEW.equipment, ''),
    NEW.primary_muscles_json || ' ' || NEW.secondary_muscles_json,
    replace(replace(NEW.name || ' ' || NEW.aliases, 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
    replace(replace(replace(replace(replace(replace(replace(replace(NEW.name || ' ' || NEW.aliases, 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  );
END;
--> statement-breakpoint
CREATE TRIGGER trg_custom_ex_au AFTER UPDATE ON custom_exercises BEGIN
  DELETE FROM exercises_fts WHERE exercise_key = OLD.id AND source = 'custom';
  INSERT INTO exercises_fts(exercise_key, source, user_id, name_de, name_en, aliases, equipment, muscles_text, search_folded)
  SELECT NEW.id, 'custom', NEW.user_id, NEW.name, '', NEW.aliases, coalesce(NEW.equipment, ''),
         NEW.primary_muscles_json || ' ' || NEW.secondary_muscles_json,
         replace(replace(NEW.name || ' ' || NEW.aliases, 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
         replace(replace(replace(replace(replace(replace(replace(replace(NEW.name || ' ' || NEW.aliases, 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  WHERE NEW.deleted_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER trg_custom_ex_ad AFTER DELETE ON custom_exercises BEGIN
  DELETE FROM exercises_fts WHERE exercise_key = OLD.id AND source = 'custom';
END;
--> statement-breakpoint
-- Food items FTS5 table and triggers.
CREATE VIRTUAL TABLE IF NOT EXISTS food_items_fts USING fts5(
  food_item_id UNINDEXED,
  user_id UNINDEXED,
  name,
  brand,
  search_folded,
  tokenize='unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE TRIGGER trg_food_ai AFTER INSERT ON food_items WHEN NEW.deleted_at IS NULL BEGIN
  INSERT INTO food_items_fts(food_item_id, user_id, name, brand, search_folded)
  VALUES (
    NEW.id, NEW.user_id, NEW.name, coalesce(NEW.brand, ''),
    replace(replace(NEW.name || ' ' || coalesce(NEW.brand, ''), 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
    replace(replace(replace(replace(replace(replace(replace(replace(NEW.name || ' ' || coalesce(NEW.brand, ''), 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  );
END;
--> statement-breakpoint
CREATE TRIGGER trg_food_au AFTER UPDATE ON food_items BEGIN
  DELETE FROM food_items_fts WHERE food_item_id = OLD.id;
  INSERT INTO food_items_fts(food_item_id, user_id, name, brand, search_folded)
  SELECT NEW.id, NEW.user_id, NEW.name, coalesce(NEW.brand, ''),
         replace(replace(NEW.name || ' ' || coalesce(NEW.brand, ''), 'ß', 'ss'), 'ẞ', 'ss') || ' ' ||
         replace(replace(replace(replace(replace(replace(replace(replace(NEW.name || ' ' || coalesce(NEW.brand, ''), 'ä', 'ae'), 'Ä', 'ae'), 'ö', 'oe'), 'Ö', 'oe'), 'ü', 'ue'), 'Ü', 'ue'), 'ß', 'ss'), 'ẞ', 'ss')
  WHERE NEW.deleted_at IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER trg_food_ad AFTER DELETE ON food_items BEGIN
  DELETE FROM food_items_fts WHERE food_item_id = OLD.id;
END;