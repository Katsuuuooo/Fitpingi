CREATE TABLE `custom_exercises` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`aliases` text DEFAULT '' NOT NULL,
	`equipment` text,
	`primary_muscles_json` text NOT NULL,
	`secondary_muscles_json` text DEFAULT '[]' NOT NULL,
	`default_load_mode` text DEFAULT 'external_weight' NOT NULL,
	`default_side_mode` text DEFAULT 'bilateral' NOT NULL,
	`default_coupling_mode` text DEFAULT 'both' NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "chk_custom_exercises_name" CHECK(length(trim(name)) > 0),
	CONSTRAINT "chk_custom_exercises_primary_muscles" CHECK(json_valid(primary_muscles_json) AND json_type(primary_muscles_json) = 'array' AND json_array_length(primary_muscles_json) >= 1),
	CONSTRAINT "chk_custom_exercises_secondary_muscles" CHECK(json_valid(secondary_muscles_json) AND json_type(secondary_muscles_json) = 'array'),
	CONSTRAINT "chk_custom_exercises_default_load_mode" CHECK(default_load_mode IN ('external_weight', 'weighted_bodyweight', 'bodyweight', 'assisted_bodyweight')),
	CONSTRAINT "chk_custom_exercises_default_side_mode" CHECK(default_side_mode IN ('bilateral', 'unilateral_split')),
	CONSTRAINT "chk_custom_exercises_default_coupling_mode" CHECK(default_coupling_mode IN ('both', 'weight_only', 'reps_only', 'none'))
);
--> statement-breakpoint
CREATE INDEX `idx_custom_exercises_user` ON `custom_exercises` (`user_id`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `exercise_catalog` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text DEFAULT 'exercisedb_v1' NOT NULL,
	`external_id` text NOT NULL,
	`name_en` text NOT NULL,
	`body_part_en` text NOT NULL,
	`equipment` text NOT NULL,
	`gif_url` text,
	`primary_muscles_json` text NOT NULL,
	`secondary_muscles_json` text DEFAULT '[]' NOT NULL,
	`raw_target_muscles_json` text DEFAULT '[]' NOT NULL,
	`raw_secondary_muscles_json` text DEFAULT '[]' NOT NULL,
	`instructions_en_json` text DEFAULT '[]' NOT NULL,
	`suggested_load_mode` text DEFAULT 'external_weight' NOT NULL,
	`suggested_side_mode` text DEFAULT 'bilateral' NOT NULL,
	`catalog_version` integer DEFAULT 1 NOT NULL,
	CONSTRAINT "chk_exercise_catalog_primary_muscles" CHECK(json_valid(primary_muscles_json) AND json_type(primary_muscles_json) = 'array'),
	CONSTRAINT "chk_exercise_catalog_secondary_muscles" CHECK(json_valid(secondary_muscles_json) AND json_type(secondary_muscles_json) = 'array'),
	CONSTRAINT "chk_exercise_catalog_raw_target_muscles" CHECK(json_valid(raw_target_muscles_json) AND json_type(raw_target_muscles_json) = 'array'),
	CONSTRAINT "chk_exercise_catalog_raw_secondary_muscles" CHECK(json_valid(raw_secondary_muscles_json) AND json_type(raw_secondary_muscles_json) = 'array'),
	CONSTRAINT "chk_exercise_catalog_instructions_en" CHECK(json_valid(instructions_en_json) AND json_type(instructions_en_json) = 'array'),
	CONSTRAINT "chk_exercise_catalog_suggested_load_mode" CHECK(suggested_load_mode IN ('external_weight', 'weighted_bodyweight', 'bodyweight', 'assisted_bodyweight')),
	CONSTRAINT "chk_exercise_catalog_suggested_side_mode" CHECK(suggested_side_mode IN ('bilateral', 'unilateral_split'))
);
--> statement-breakpoint
CREATE TABLE `exercise_translations_de` (
	`exercise_id` text PRIMARY KEY NOT NULL,
	`name_de` text NOT NULL,
	`aliases_de` text DEFAULT '' NOT NULL,
	`instructions_de_json` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`exercise_id`) REFERENCES `exercise_catalog`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_exercise_translations_de_instructions" CHECK(json_valid(instructions_de_json))
);
--> statement-breakpoint
CREATE TABLE `food_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`seed_key` text,
	`barcode` text,
	`name` text NOT NULL,
	`brand` text,
	`kcal_per_100` real NOT NULL,
	`protein_per_100` real NOT NULL,
	`carbs_per_100` real NOT NULL,
	`fat_per_100` real NOT NULL,
	`unit_base` text DEFAULT '100g' NOT NULL,
	`serving_name` text,
	`serving_size_base_units` real,
	`source` text NOT NULL,
	`verification_status` text NOT NULL,
	`last_used_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "chk_food_items_name" CHECK(length(trim(name)) > 0),
	CONSTRAINT "chk_food_items_kcal_per_100" CHECK(kcal_per_100 >= 0),
	CONSTRAINT "chk_food_items_protein_per_100" CHECK(protein_per_100 >= 0),
	CONSTRAINT "chk_food_items_carbs_per_100" CHECK(carbs_per_100 >= 0),
	CONSTRAINT "chk_food_items_fat_per_100" CHECK(fat_per_100 >= 0),
	CONSTRAINT "chk_food_items_unit_base" CHECK(unit_base IN ('100g', '100ml')),
	CONSTRAINT "chk_food_items_serving_size" CHECK(serving_size_base_units IS NULL OR serving_size_base_units > 0),
	CONSTRAINT "chk_food_items_source" CHECK(source IN ('seed', 'open_food_facts', 'manual', 'ai')),
	CONSTRAINT "chk_food_items_verification_status" CHECK(verification_status IN ('verified', 'unverified_estimate'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_food_items_user_barcode` ON `food_items` (`user_id`,`barcode`) WHERE barcode IS NOT NULL AND deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_food_items_user_seed` ON `food_items` (`user_id`,`seed_key`) WHERE seed_key IS NOT NULL AND deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `idx_food_items_recent` ON `food_items` (`user_id`,"last_used_at" DESC) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `nutrition_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`food_item_id` text,
	`item_name` text NOT NULL,
	`brand_snapshot` text,
	`amount_value` real NOT NULL,
	`amount_unit` text NOT NULL,
	`grams_equivalent` real,
	`kcal` real NOT NULL,
	`protein_g` real NOT NULL,
	`carbs_g` real NOT NULL,
	`fat_g` real NOT NULL,
	`source` text NOT NULL,
	`verification_status` text NOT NULL,
	`logged_at` integer NOT NULL,
	`logical_date` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`food_item_id`) REFERENCES `food_items`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_nutrition_entries_item_name" CHECK(length(trim(item_name)) > 0),
	CONSTRAINT "chk_nutrition_entries_amount_value" CHECK(amount_value > 0),
	CONSTRAINT "chk_nutrition_entries_amount_unit" CHECK(amount_unit IN ('g', 'ml', 'serving')),
	CONSTRAINT "chk_nutrition_entries_grams_equivalent" CHECK(grams_equivalent IS NULL OR grams_equivalent >= 0),
	CONSTRAINT "chk_nutrition_entries_kcal" CHECK(kcal >= 0),
	CONSTRAINT "chk_nutrition_entries_protein_g" CHECK(protein_g >= 0),
	CONSTRAINT "chk_nutrition_entries_carbs_g" CHECK(carbs_g >= 0),
	CONSTRAINT "chk_nutrition_entries_fat_g" CHECK(fat_g >= 0),
	CONSTRAINT "chk_nutrition_entries_source" CHECK(source IN ('seed', 'open_food_facts', 'manual', 'ai')),
	CONSTRAINT "chk_nutrition_entries_verification_status" CHECK(verification_status IN ('verified', 'unverified_estimate'))
);
--> statement-breakpoint
CREATE INDEX `idx_nutrition_entries_day` ON `nutrition_entries` (`user_id`,`logical_date`,"logged_at" ASC) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `plan_overrides` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`training_plan_id` text NOT NULL,
	`revision_id` text NOT NULL,
	`logical_date` text NOT NULL,
	`override_type` text NOT NULL,
	`origin_date` text,
	`shift_days` integer,
	`swapped_with_date` text,
	`target_slot_index` integer,
	`target_template_id` text,
	`shift_batch_id` text,
	`reverted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`training_plan_id`) REFERENCES `training_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`revision_id`) REFERENCES `plan_revisions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_template_id`) REFERENCES `workout_templates`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chk_plan_overrides_override_type" CHECK(override_type IN ('auto_shift', 'manual_shift', 'missed', 'skipped', 'swap', 'pull_forward')),
	CONSTRAINT "chk_plan_overrides_target_slot_index" CHECK(target_slot_index IS NULL OR target_slot_index >= 0)
);
--> statement-breakpoint
CREATE INDEX `idx_plan_overrides_active` ON `plan_overrides` (`training_plan_id`,`logical_date`) WHERE deleted_at IS NULL AND reverted_at IS NULL;--> statement-breakpoint
CREATE TABLE `plan_revision_slots` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`plan_revision_id` text NOT NULL,
	`slot_index` integer NOT NULL,
	`slot_type` text NOT NULL,
	`template_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`plan_revision_id`) REFERENCES `plan_revisions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`template_id`) REFERENCES `workout_templates`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chk_plan_revision_slots_slot_index" CHECK(slot_index >= 0),
	CONSTRAINT "chk_plan_revision_slots_slot_type" CHECK(slot_type IN ('workout', 'rest')),
	CONSTRAINT "chk_plan_revision_slots_template_xor" CHECK((slot_type = 'workout' AND template_id IS NOT NULL) OR (slot_type = 'rest' AND template_id IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_plan_revision_slots_idx` ON `plan_revision_slots` (`plan_revision_id`,`slot_index`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `plan_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`training_plan_id` text NOT NULL,
	`revision_number` integer NOT NULL,
	`effective_from_date` text NOT NULL,
	`cycle_start_date` text NOT NULL,
	`planned_time_local` text,
	`cycle_length_days` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`training_plan_id`) REFERENCES `training_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_plan_revisions_revision_number" CHECK(revision_number >= 1),
	CONSTRAINT "chk_plan_revisions_cycle_length_days" CHECK(cycle_length_days >= 1),
	CONSTRAINT "chk_plan_revisions_planned_time_local" CHECK(planned_time_local IS NULL OR (length(planned_time_local) = 5 AND (planned_time_local GLOB '[01][0-9]:[0-5][0-9]' OR planned_time_local GLOB '2[0-3]:[0-5][0-9]')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_plan_revisions_number` ON `plan_revisions` (`training_plan_id`,`revision_number`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `idx_plan_revisions_lookup` ON `plan_revisions` (`training_plan_id`,"effective_from_date" DESC,"revision_number" DESC) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`display_name` text,
	`height_cm` real,
	`weight_kg` real,
	`birth_date` text,
	`birth_date_precision` text DEFAULT 'full' NOT NULL,
	`mifflin_variant` text DEFAULT 'unspecified' NOT NULL,
	`activity_level` text DEFAULT 'moderate' NOT NULL,
	`activity_factor` real DEFAULT 1.55 NOT NULL,
	`goal_type` text DEFAULT 'maintain' NOT NULL,
	`goal_offset_kcal` integer DEFAULT 0 NOT NULL,
	`calorie_target_kcal` integer,
	`is_calorie_manual_override` integer DEFAULT false NOT NULL,
	`protein_g` integer,
	`carbs_g` integer,
	`fat_g` integer,
	`is_protein_fixed` integer DEFAULT false NOT NULL,
	`is_carbs_fixed` integer DEFAULT false NOT NULL,
	`is_fat_fixed` integer DEFAULT false NOT NULL,
	`default_warmup_rest_sec` integer DEFAULT 120 NOT NULL,
	`default_working_rest_sec` integer DEFAULT 120 NOT NULL,
	`default_dropset_rest_sec` integer DEFAULT 60 NOT NULL,
	`default_failure_rest_sec` integer DEFAULT 150 NOT NULL,
	`onboarding_completed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "chk_profiles_height_cm" CHECK(height_cm IS NULL OR (height_cm > 0 AND height_cm <= 300)),
	CONSTRAINT "chk_profiles_weight_kg" CHECK(weight_kg IS NULL OR (weight_kg > 0 AND weight_kg <= 500)),
	CONSTRAINT "chk_profiles_birth_date_precision" CHECK(birth_date_precision IN ('full', 'year')),
	CONSTRAINT "chk_profiles_mifflin_variant" CHECK(mifflin_variant IN ('male', 'female', 'unspecified')),
	CONSTRAINT "chk_profiles_activity_level" CHECK(activity_level IN ('sedentary', 'light', 'moderate', 'active', 'very_active', 'custom')),
	CONSTRAINT "chk_profiles_activity_factor" CHECK(activity_factor >= 1.0 AND activity_factor <= 3.0),
	CONSTRAINT "chk_profiles_goal_type" CHECK(goal_type IN ('lose', 'maintain', 'gain')),
	CONSTRAINT "chk_profiles_calorie_target_kcal" CHECK(calorie_target_kcal IS NULL OR calorie_target_kcal >= 0),
	CONSTRAINT "chk_profiles_is_calorie_manual_override" CHECK(is_calorie_manual_override IN (0, 1)),
	CONSTRAINT "chk_profiles_protein_g" CHECK(protein_g IS NULL OR protein_g >= 0),
	CONSTRAINT "chk_profiles_carbs_g" CHECK(carbs_g IS NULL OR carbs_g >= 0),
	CONSTRAINT "chk_profiles_fat_g" CHECK(fat_g IS NULL OR fat_g >= 0),
	CONSTRAINT "chk_profiles_is_protein_fixed" CHECK(is_protein_fixed IN (0, 1)),
	CONSTRAINT "chk_profiles_is_carbs_fixed" CHECK(is_carbs_fixed IN (0, 1)),
	CONSTRAINT "chk_profiles_is_fat_fixed" CHECK(is_fat_fixed IN (0, 1)),
	CONSTRAINT "chk_profiles_default_warmup_rest_sec" CHECK(default_warmup_rest_sec >= 0),
	CONSTRAINT "chk_profiles_default_working_rest_sec" CHECK(default_working_rest_sec >= 0),
	CONSTRAINT "chk_profiles_default_dropset_rest_sec" CHECK(default_dropset_rest_sec >= 0),
	CONSTRAINT "chk_profiles_default_failure_rest_sec" CHECK(default_failure_rest_sec >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profiles_user_id_unique` ON `profiles` (`user_id`);--> statement-breakpoint
CREATE TABLE `session_exercises` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`session_id` text NOT NULL,
	`exercise_source` text NOT NULL,
	`catalog_exercise_id` text,
	`custom_exercise_id` text,
	`exercise_name_snapshot` text NOT NULL,
	`sort_order` integer NOT NULL,
	`load_mode` text DEFAULT 'external_weight' NOT NULL,
	`side_mode` text DEFAULT 'bilateral' NOT NULL,
	`coupling_mode` text DEFAULT 'both' NOT NULL,
	`rest_seconds` integer,
	`side_switch_rest_seconds` integer DEFAULT 0 NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`session_id`) REFERENCES `workout_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`catalog_exercise_id`) REFERENCES `exercise_catalog`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`custom_exercise_id`) REFERENCES `custom_exercises`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chk_session_exercises_source" CHECK(exercise_source IN ('catalog', 'custom')),
	CONSTRAINT "chk_session_exercises_ref_xor" CHECK((exercise_source = 'catalog' AND catalog_exercise_id IS NOT NULL AND custom_exercise_id IS NULL) OR (exercise_source = 'custom' AND custom_exercise_id IS NOT NULL AND catalog_exercise_id IS NULL)),
	CONSTRAINT "chk_session_exercises_sort_order" CHECK(sort_order >= 0),
	CONSTRAINT "chk_session_exercises_load_mode" CHECK(load_mode IN ('external_weight', 'weighted_bodyweight', 'bodyweight', 'assisted_bodyweight')),
	CONSTRAINT "chk_session_exercises_side_mode" CHECK(side_mode IN ('bilateral', 'unilateral_split')),
	CONSTRAINT "chk_session_exercises_coupling_mode" CHECK(coupling_mode IN ('both', 'weight_only', 'reps_only', 'none')),
	CONSTRAINT "chk_session_exercises_rest_seconds" CHECK(rest_seconds IS NULL OR rest_seconds >= 0),
	CONSTRAINT "chk_session_exercises_side_switch_rest" CHECK(side_switch_rest_seconds >= 0)
);
--> statement-breakpoint
CREATE INDEX `idx_session_exercises_order` ON `session_exercises` (`session_id`,`sort_order`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `idx_session_exercises_user_catalog` ON `session_exercises` (`user_id`,`catalog_exercise_id`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `idx_session_exercises_user_custom` ON `session_exercises` (`user_id`,`custom_exercise_id`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `sync_cursors` (
	`user_id` text NOT NULL,
	`table_name` text NOT NULL,
	`last_pulled_server_at` text,
	`last_sync_status` text DEFAULT 'idle' NOT NULL,
	`last_error` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `table_name`),
	CONSTRAINT "chk_sync_cursors_table_name" CHECK(table_name IN ('profiles', 'custom_exercises', 'workout_templates', 'training_plans', 'food_items', 'template_exercises', 'plan_revisions', 'nutrition_entries', 'template_sets', 'plan_revision_slots', 'plan_overrides', 'workout_sessions', 'session_exercises', 'workout_sets')),
	CONSTRAINT "chk_sync_cursors_last_sync_status" CHECK(last_sync_status IN ('idle', 'syncing', 'ok', 'error'))
);
--> statement-breakpoint
CREATE TABLE `sync_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`table_name` text NOT NULL,
	`record_id` text NOT NULL,
	`operation` text NOT NULL,
	`payload_json` text NOT NULL,
	`priority_rank` integer NOT NULL,
	`available_at_ms` integer NOT NULL,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`next_retry_at_ms` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "chk_sync_outbox_table_name" CHECK(table_name IN ('profiles', 'custom_exercises', 'workout_templates', 'training_plans', 'food_items', 'template_exercises', 'plan_revisions', 'nutrition_entries', 'template_sets', 'plan_revision_slots', 'plan_overrides', 'workout_sessions', 'session_exercises', 'workout_sets')),
	CONSTRAINT "chk_sync_outbox_operation" CHECK(operation IN ('upsert', 'delete')),
	CONSTRAINT "chk_sync_outbox_payload_json" CHECK(json_valid(payload_json)),
	CONSTRAINT "chk_sync_outbox_priority_rank" CHECK(priority_rank BETWEEN 0 AND 5),
	CONSTRAINT "chk_sync_outbox_status" CHECK(status IN ('pending', 'in_flight', 'failed_permanent'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_sync_outbox_pending` ON `sync_outbox` (`user_id`,`table_name`,`record_id`) WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX `idx_sync_outbox_drain` ON `sync_outbox` (`user_id`,`status`,`priority_rank`,`available_at_ms`,`created_at`);--> statement-breakpoint
CREATE TABLE `template_exercises` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`template_id` text NOT NULL,
	`exercise_source` text NOT NULL,
	`catalog_exercise_id` text,
	`custom_exercise_id` text,
	`sort_order` integer NOT NULL,
	`default_load_mode` text DEFAULT 'external_weight' NOT NULL,
	`default_side_mode` text DEFAULT 'bilateral' NOT NULL,
	`default_coupling_mode` text DEFAULT 'both' NOT NULL,
	`rest_seconds` integer,
	`side_switch_rest_seconds` integer DEFAULT 0 NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`template_id`) REFERENCES `workout_templates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`catalog_exercise_id`) REFERENCES `exercise_catalog`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`custom_exercise_id`) REFERENCES `custom_exercises`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chk_template_exercises_source" CHECK(exercise_source IN ('catalog', 'custom')),
	CONSTRAINT "chk_template_exercises_ref_xor" CHECK((exercise_source = 'catalog' AND catalog_exercise_id IS NOT NULL AND custom_exercise_id IS NULL) OR (exercise_source = 'custom' AND custom_exercise_id IS NOT NULL AND catalog_exercise_id IS NULL)),
	CONSTRAINT "chk_template_exercises_sort_order" CHECK(sort_order >= 0),
	CONSTRAINT "chk_template_exercises_default_load_mode" CHECK(default_load_mode IN ('external_weight', 'weighted_bodyweight', 'bodyweight', 'assisted_bodyweight')),
	CONSTRAINT "chk_template_exercises_default_side_mode" CHECK(default_side_mode IN ('bilateral', 'unilateral_split')),
	CONSTRAINT "chk_template_exercises_default_coupling_mode" CHECK(default_coupling_mode IN ('both', 'weight_only', 'reps_only', 'none')),
	CONSTRAINT "chk_template_exercises_rest_seconds" CHECK(rest_seconds IS NULL OR rest_seconds >= 0),
	CONSTRAINT "chk_template_exercises_side_switch_rest" CHECK(side_switch_rest_seconds >= 0)
);
--> statement-breakpoint
CREATE INDEX `idx_template_exercises_order` ON `template_exercises` (`template_id`,`sort_order`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `template_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`template_exercise_id` text NOT NULL,
	`set_number` integer NOT NULL,
	`side` text DEFAULT 'both' NOT NULL,
	`set_type` text DEFAULT 'working' NOT NULL,
	`target_weight_kg` real,
	`target_reps` integer,
	`rest_seconds_override` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`template_exercise_id`) REFERENCES `template_exercises`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_template_sets_set_number" CHECK(set_number >= 1),
	CONSTRAINT "chk_template_sets_side" CHECK(side IN ('both', 'left', 'right')),
	CONSTRAINT "chk_template_sets_set_type" CHECK(set_type IN ('warmup', 'working', 'dropset', 'failure')),
	CONSTRAINT "chk_template_sets_target_weight_kg" CHECK(target_weight_kg IS NULL OR target_weight_kg >= 0),
	CONSTRAINT "chk_template_sets_target_reps" CHECK(target_reps IS NULL OR target_reps >= 0),
	CONSTRAINT "chk_template_sets_rest_override" CHECK(rest_seconds_override IS NULL OR rest_seconds_override >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_template_sets_active_slot` ON `template_sets` (`template_exercise_id`,`set_number`,`side`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `training_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "chk_training_plans_name" CHECK(length(trim(name)) > 0),
	CONSTRAINT "chk_training_plans_is_active" CHECK(is_active IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_training_plans_one_active` ON `training_plans` (`user_id`) WHERE is_active = 1 AND deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `workout_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`template_id` text,
	`plan_revision_id` text,
	`plan_slot_index` integer,
	`title` text NOT NULL,
	`status` text DEFAULT 'in_progress' NOT NULL,
	`started_at` integer NOT NULL,
	`logical_date` text NOT NULL,
	`completed_at` integer,
	`timer_ends_at_ms` integer,
	`timer_total_seconds` integer,
	`timer_active_set_id` text,
	`timer_kind` text,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`template_id`) REFERENCES `workout_templates`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`plan_revision_id`) REFERENCES `plan_revisions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_workout_sessions_plan_slot_index" CHECK(plan_slot_index IS NULL OR plan_slot_index >= 0),
	CONSTRAINT "chk_workout_sessions_status" CHECK(status IN ('in_progress', 'completed', 'discarded')),
	CONSTRAINT "chk_workout_sessions_timer_total_seconds" CHECK(timer_total_seconds IS NULL OR timer_total_seconds >= 0),
	CONSTRAINT "chk_workout_sessions_timer_kind" CHECK(timer_kind IS NULL OR timer_kind IN ('rest', 'side_switch'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_workout_sessions_one_active` ON `workout_sessions` (`user_id`) WHERE status = 'in_progress' AND deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `idx_workout_sessions_user_date` ON `workout_sessions` (`user_id`,`logical_date`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `idx_workout_sessions_user_status_completed` ON `workout_sessions` (`user_id`,`status`,"completed_at" DESC) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `workout_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`session_exercise_id` text NOT NULL,
	`set_number` integer NOT NULL,
	`side` text DEFAULT 'both' NOT NULL,
	`set_type` text DEFAULT 'working' NOT NULL,
	`weight_kg` real,
	`reps` integer,
	`rest_seconds_override` integer,
	`is_completed` integer DEFAULT false NOT NULL,
	`completed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`session_exercise_id`) REFERENCES `session_exercises`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chk_workout_sets_set_number" CHECK(set_number >= 1),
	CONSTRAINT "chk_workout_sets_side" CHECK(side IN ('both', 'left', 'right')),
	CONSTRAINT "chk_workout_sets_set_type" CHECK(set_type IN ('warmup', 'working', 'dropset', 'failure')),
	CONSTRAINT "chk_workout_sets_weight_kg" CHECK(weight_kg IS NULL OR weight_kg >= 0),
	CONSTRAINT "chk_workout_sets_reps" CHECK(reps IS NULL OR reps >= 0),
	CONSTRAINT "chk_workout_sets_rest_override" CHECK(rest_seconds_override IS NULL OR rest_seconds_override >= 0),
	CONSTRAINT "chk_workout_sets_is_completed" CHECK(is_completed IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_workout_sets_active_slot` ON `workout_sets` (`session_exercise_id`,`set_number`,`side`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE TABLE `workout_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`is_archived` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "chk_workout_templates_name" CHECK(length(trim(name)) > 0),
	CONSTRAINT "chk_workout_templates_is_archived" CHECK(is_archived IN (0, 1))
);
--> statement-breakpoint
CREATE INDEX `idx_workout_templates_user` ON `workout_templates` (`user_id`) WHERE deleted_at IS NULL;