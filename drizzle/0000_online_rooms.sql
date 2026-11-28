CREATE TABLE `rooms` (
 `pin` text PRIMARY KEY NOT NULL,
 `owner_id` text NOT NULL,
 `title` text NOT NULL,
 `phase` text NOT NULL DEFAULT 'lobby',
 `current_index` integer NOT NULL DEFAULT -1,
 `deadline` integer,
 `remaining` integer,
 `questions_json` text NOT NULL,
 `capacity` integer NOT NULL DEFAULT 4,
 `version` integer NOT NULL DEFAULT 0,
 `created_at` integer NOT NULL,
 `expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rooms_owner_created` ON `rooms` (`owner_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `teams` (
 `id` text PRIMARY KEY NOT NULL,
 `room_pin` text NOT NULL REFERENCES `rooms`(`pin`),
 `name` text NOT NULL,
 `name_key` text NOT NULL,
 `token_hash` text NOT NULL,
 `joined_at` integer NOT NULL,
 UNIQUE(`room_pin`,`name_key`)
);
--> statement-breakpoint
CREATE INDEX `teams_room` ON `teams` (`room_pin`);
--> statement-breakpoint
CREATE TABLE `answers` (
 `room_pin` text NOT NULL REFERENCES `rooms`(`pin`),
 `team_id` text NOT NULL REFERENCES `teams`(`id`),
 `question_id` text NOT NULL,
 `selected` integer NOT NULL,
 `submitted_at` integer NOT NULL,
 `points` integer NOT NULL DEFAULT 0,
 PRIMARY KEY(`room_pin`,`team_id`,`question_id`)
);
--> statement-breakpoint
CREATE INDEX `answers_room_question` ON `answers` (`room_pin`,`question_id`);
