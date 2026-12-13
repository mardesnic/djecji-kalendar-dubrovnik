-- "Kazalište i kino" is now two categories. Cinema sources become "kino", everything else "kazaliste";
-- the next daily scrape re-classifies every item it sees again anyway.
UPDATE events SET categories = REPLACE(categories, '"kazaliste-kino"', '"kino"')
  WHERE categories LIKE '%"kazaliste-kino"%' AND id IN (SELECT event_id FROM source_items WHERE source_id IN ('kino', 'cinestar'));
UPDATE events SET categories = REPLACE(categories, '"kazaliste-kino"', '"kazaliste"') WHERE categories LIKE '%"kazaliste-kino"%';
UPDATE source_items SET data = REPLACE(data, '"kazaliste-kino"', '"kino"')
  WHERE source_id IN ('kino', 'cinestar') AND data LIKE '%"kazaliste-kino"%';
UPDATE source_items SET data = REPLACE(data, '"kazaliste-kino"', '"kazaliste"') WHERE data LIKE '%"kazaliste-kino"%';
