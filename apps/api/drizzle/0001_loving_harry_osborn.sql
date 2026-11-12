CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"name" text NOT NULL,
	"key_hash" text NOT NULL,
	"key_prefix" text NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "endpoint_cors" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"origin" text NOT NULL,
	"allow_credentials" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "endpoint_cors_endpoint_origin_unique" UNIQUE("endpoint_id","origin"),
	CONSTRAINT "endpoint_cors_wildcard_credentials_check" CHECK (NOT ("endpoint_cors"."origin" = '*' AND "endpoint_cors"."allow_credentials" = true))
);
--> statement-breakpoint
CREATE TABLE "endpoints" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" varchar(50) NOT NULL,
	"public_id" text NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "endpoints_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "endpoints_name_length_check" CHECK (char_length("endpoints"."name") >= 3 AND char_length("endpoints"."name") <= 50)
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_history" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"route_id" uuid,
	"scenario_id" uuid,
	"scenario_name" text,
	"http_method" text NOT NULL,
	"path" text NOT NULL,
	"status_code" integer,
	"duration_ms" integer NOT NULL,
	"delay_ms" integer DEFAULT 0 NOT NULL,
	"matched" boolean NOT NULL,
	"failure_type" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_history_failure_type_check" CHECK ("request_history"."failure_type" IS NULL OR "request_history"."failure_type" IN ('http_error', 'timeout', 'connection_reset')),
	CONSTRAINT "request_history_duration_check" CHECK ("request_history"."duration_ms" >= 0),
	CONSTRAINT "request_history_delay_check" CHECK ("request_history"."delay_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "routes" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routes_endpoint_method_path_unique" UNIQUE("endpoint_id","method","path"),
	CONSTRAINT "routes_method_check" CHECK ("routes"."method" IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS')),
	CONSTRAINT "routes_path_check" CHECK ("routes"."path" ~ '^/')
);
--> statement-breakpoint
CREATE TABLE "scenario_conditions" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"scenario_id" uuid NOT NULL,
	"source" text NOT NULL,
	"property" text NOT NULL,
	"operator" text NOT NULL,
	"value" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scenario_conditions_source_check" CHECK ("scenario_conditions"."source" IN ('query', 'body', 'header', 'path_param')),
	CONSTRAINT "scenario_conditions_operator_check" CHECK ("scenario_conditions"."operator" IN ('equals', 'not_equals', 'exists', 'not_exists')),
	CONSTRAINT "scenario_conditions_value_check" CHECK (("scenario_conditions"."operator" IN ('exists', 'not_exists') AND "scenario_conditions"."value" IS NULL) OR ("scenario_conditions"."operator" IN ('equals', 'not_equals') AND "scenario_conditions"."value" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "scenarios" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"route_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"priority" integer,
	"status_code" integer NOT NULL,
	"response_body" text,
	"response_headers" jsonb,
	"delay_ms" integer DEFAULT 0 NOT NULL,
	"failure_type" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scenarios_route_name_unique" UNIQUE("route_id","name"),
	CONSTRAINT "scenarios_priority_check" CHECK (("scenarios"."is_default" = true AND "scenarios"."priority" IS NULL) OR ("scenarios"."is_default" = false AND "scenarios"."priority" IS NOT NULL AND "scenarios"."priority" BETWEEN 1 AND 1000)),
	CONSTRAINT "scenarios_status_code_check" CHECK ("scenarios"."status_code" BETWEEN 200 AND 599),
	CONSTRAINT "scenarios_delay_ms_check" CHECK ("scenarios"."delay_ms" BETWEEN 0 AND 30000),
	CONSTRAINT "scenarios_failure_type_check" CHECK ("scenarios"."failure_type" IS NULL OR "scenarios"."failure_type" IN ('http_error', 'timeout', 'connection_reset')),
	CONSTRAINT "scenarios_bodyless_status_check" CHECK ("scenarios"."status_code" NOT IN (204, 205, 304) OR "scenarios"."response_body" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "usage_records" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"request_count" integer DEFAULT 0 NOT NULL,
	"quota_limit" integer DEFAULT 10000 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_records_project_period_unique" UNIQUE("project_id","period_start"),
	CONSTRAINT "usage_records_request_count_check" CHECK ("usage_records"."request_count" >= 0),
	CONSTRAINT "usage_records_quota_limit_check" CHECK ("usage_records"."quota_limit" >= 0)
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_endpoint_id_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "endpoint_cors" ADD CONSTRAINT "endpoint_cors_endpoint_id_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "endpoints" ADD CONSTRAINT "endpoints_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_history" ADD CONSTRAINT "request_history_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_history" ADD CONSTRAINT "request_history_endpoint_id_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_history" ADD CONSTRAINT "request_history_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_history" ADD CONSTRAINT "request_history_scenario_id_scenarios_id_fk" FOREIGN KEY ("scenario_id") REFERENCES "public"."scenarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_endpoint_id_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scenario_conditions" ADD CONSTRAINT "scenario_conditions_scenario_id_scenarios_id_fk" FOREIGN KEY ("scenario_id") REFERENCES "public"."scenarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scenarios" ADD CONSTRAINT "scenarios_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_keys_endpoint_id_idx" ON "api_keys" USING btree ("endpoint_id");--> statement-breakpoint
CREATE INDEX "endpoint_cors_endpoint_id_idx" ON "endpoint_cors" USING btree ("endpoint_id");--> statement-breakpoint
CREATE INDEX "endpoints_project_id_idx" ON "endpoints" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "projects_owner_id_idx" ON "projects" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "request_history_project_created_at_idx" ON "request_history" USING btree ("project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "request_history_endpoint_created_at_idx" ON "request_history" USING btree ("endpoint_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "request_history_route_id_idx" ON "request_history" USING btree ("route_id");--> statement-breakpoint
CREATE INDEX "request_history_scenario_id_idx" ON "request_history" USING btree ("scenario_id");--> statement-breakpoint
CREATE INDEX "request_history_created_at_idx" ON "request_history" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "scenario_conditions_scenario_id_idx" ON "scenario_conditions" USING btree ("scenario_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scenarios_route_default_idx" ON "scenarios" USING btree ("route_id") WHERE "scenarios"."is_default" = true;--> statement-breakpoint
CREATE INDEX "scenarios_route_id_idx" ON "scenarios" USING btree ("route_id");