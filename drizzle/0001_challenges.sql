ALTER TABLE `rooms` ADD `challenges_json` text NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE `rooms` ADD `challenge_interval` integer NOT NULL DEFAULT 3;
--> statement-breakpoint
ALTER TABLE `rooms` ADD `agenda_json` text;
--> statement-breakpoint
CREATE TABLE `challenge_results` (
 `room_pin` text NOT NULL REFERENCES `rooms`(`pin`),
 `challenge_id` text NOT NULL,
 `scores_json` text NOT NULL,
 `submission_id` text NOT NULL,
 `submitted_at` integer NOT NULL,
 PRIMARY KEY (`room_pin`,`challenge_id`)
);
