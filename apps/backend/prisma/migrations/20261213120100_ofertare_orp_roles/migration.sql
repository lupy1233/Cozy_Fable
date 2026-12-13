-- OR-P (D-OR-32): rolurile de catalog ale pieselor fara corp (picioare de mobilier, lamele, somiera, mecanism de
-- ridicare, sticla de oglinda, prinderea oglinzii) si ale produselor cumparate. Fara articole: firma isi adauga
-- articolele (fara preturi de platforma); motorul ia primul articol activ al rolului daca firma nu a ales altul.
INSERT INTO "catalog_roles" ("id", "code", "company_id", "group", "name_ro", "name_en", "default_unit", "is_active", "created_at", "updated_at") VALUES
  (gen_random_uuid()::text, 'FURNITURE_LEG', NULL, 'HARDWARE'::"catalog_item_group", 'Picior mobilier (masă, taburet)', 'Furniture leg (table, stool)', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'BED_SLATS', NULL, 'HARDWARE'::"catalog_item_group", 'Lamele pat (set)', 'Bed slats (set)', 'SET'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'BED_SPRING_BASE', NULL, 'HARDWARE'::"catalog_item_group", 'Somieră', 'Bed spring base', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'BED_LIFT', NULL, 'HARDWARE'::"catalog_item_group", 'Mecanism ridicare pat', 'Bed lift mechanism', 'SET'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'MIRROR_GLASS', NULL, 'HARDWARE'::"catalog_item_group", 'Sticlă oglindă (m²)', 'Mirror glass (m²)', 'M2'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'MIRROR_MOUNT', NULL, 'HARDWARE'::"catalog_item_group", 'Prindere oglindă', 'Mirror mount', 'SET'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PRODUCT_SOFA', NULL, 'PRODUCT'::"catalog_item_group", 'Canapea', 'Sofa', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PRODUCT_ARMCHAIR', NULL, 'PRODUCT'::"catalog_item_group", 'Fotoliu', 'Armchair', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PRODUCT_OTTOMAN', NULL, 'PRODUCT'::"catalog_item_group", 'Taburet tapițat', 'Upholstered ottoman', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PRODUCT_WASHBASIN', NULL, 'PRODUCT'::"catalog_item_group", 'Lavoar', 'Washbasin', 'PIECE'::"catalog_item_unit", true, now(), now())
ON CONFLICT DO NOTHING;
