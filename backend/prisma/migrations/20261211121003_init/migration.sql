-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "booking_status" AS ENUM ('CONFIRMED', 'CANCELLED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "user_role" NOT NULL DEFAULT 'USER',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "venue" VARCHAR(200) NOT NULL,
    "category" VARCHAR(100) NOT NULL,
    "date_time" TIMESTAMPTZ NOT NULL,
    "ticket_price" DECIMAL(10,2) NOT NULL,
    "total_capacity" INTEGER NOT NULL,
    "available_seats" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "ticket_price_at_booking" DECIMAL(10,2) NOT NULL,
    "total_price" DECIMAL(10,2) NOT NULL,
    "status" "booking_status" NOT NULL DEFAULT 'CONFIRMED',
    "booked_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMPTZ,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_events_date_time" ON "events"("date_time");

-- CreateIndex
CREATE INDEX "idx_bookings_user_booked_at" ON "bookings"("user_id", "booked_at" DESC);

-- CreateIndex
CREATE INDEX "idx_bookings_event_id" ON "bookings"("event_id");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Normalized unique indexes
-- Prevent duplicate emails and event codes regardless of case or surrounding whitespace.

CREATE UNIQUE INDEX "idx_users_email_normalized"
ON "users" (LOWER(BTRIM("email")));

CREATE UNIQUE INDEX "idx_events_code_normalized"
ON "events" (UPPER(BTRIM("event_code")));

-- Event integrity constraints

ALTER TABLE "events"
ADD CONSTRAINT "events_ticket_price_nonnegative"
CHECK ("ticket_price" >= 0);

ALTER TABLE "events"
ADD CONSTRAINT "events_total_capacity_nonnegative"
CHECK ("total_capacity" >= 0);

ALTER TABLE "events"
ADD CONSTRAINT "events_available_seats_valid"
CHECK (
    "available_seats" >= 0
    AND "available_seats" <= "total_capacity"
);

-- Booking integrity constraints

ALTER TABLE "bookings"
ADD CONSTRAINT "bookings_quantity_positive"
CHECK ("quantity" >= 1);

ALTER TABLE "bookings"
ADD CONSTRAINT "bookings_ticket_price_nonnegative"
CHECK ("ticket_price_at_booking" >= 0);

ALTER TABLE "bookings"
ADD CONSTRAINT "bookings_total_price_nonnegative"
CHECK ("total_price" >= 0);

ALTER TABLE "bookings"
ADD CONSTRAINT "bookings_total_price_consistent"
CHECK ("total_price" = "quantity" * "ticket_price_at_booking");

ALTER TABLE "bookings"
ADD CONSTRAINT "bookings_cancellation_state_consistent"
CHECK (
    ("status" = 'CONFIRMED' AND "cancelled_at" IS NULL)
    OR
    ("status" = 'CANCELLED' AND "cancelled_at" IS NOT NULL)
);
ALTER TABLE "users"
ADD CONSTRAINT "users_email_not_blank"
CHECK (LENGTH(BTRIM("email")) > 0);

ALTER TABLE "events"
ADD CONSTRAINT "events_event_code_not_blank"
CHECK (LENGTH(BTRIM("event_code")) > 0);

-- Required text fields must not be blank

ALTER TABLE "users"
ADD CONSTRAINT "users_name_not_blank"
CHECK (LENGTH(BTRIM("name")) > 0);

ALTER TABLE "users"
ADD CONSTRAINT "users_password_hash_not_blank"
CHECK (LENGTH(BTRIM("password_hash")) > 0);

ALTER TABLE "events"
ADD CONSTRAINT "events_name_not_blank"
CHECK (LENGTH(BTRIM("name")) > 0);

ALTER TABLE "events"
ADD CONSTRAINT "events_venue_not_blank"
CHECK (LENGTH(BTRIM("venue")) > 0);

ALTER TABLE "events"
ADD CONSTRAINT "events_category_not_blank"
CHECK (LENGTH(BTRIM("category")) > 0);
