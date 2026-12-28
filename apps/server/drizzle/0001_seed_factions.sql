-- Стартовые фракции: идемпотентно, повторный накат ничего не меняет.
INSERT INTO "factions" ("id") VALUES ('crystal'), ('vortex'), ('shadow') ON CONFLICT ("id") DO NOTHING;
