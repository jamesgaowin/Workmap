-- One JSON file per work map: tree, schedule, and predecessor links.
-- Fold any leftover draft rows from public.workspace_project_maps into workmap.mind_maps, then drop that table.

CREATE OR REPLACE FUNCTION workmap.merge_map_documents(mind jsonb, proc jsonb, title text)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  tree jsonb;
  items jsonb;
  links jsonb;
  schedule jsonb := '{}'::jsonb;
  scale integer;
  item jsonb;
  item_id text;
  start_u integer;
  end_u integer;
  root_id text;
  section_id text;
  known text[];
BEGIN
  IF mind ? 'schedule' OR mind ? 'flowchartView' OR (mind ? 'links' AND mind ? 'tree') THEN
    RETURN mind;
  END IF;

  tree := CASE WHEN jsonb_typeof(mind -> 'tree') = 'array' THEN mind -> 'tree' ELSE '[]'::jsonb END;
  items := CASE WHEN jsonb_typeof(proc -> 'items') = 'array' THEN proc -> 'items' ELSE '[]'::jsonb END;
  links := CASE WHEN jsonb_typeof(proc -> 'links') = 'array' THEN proc -> 'links' ELSE '[]'::jsonb END;
  scale := CASE WHEN proc ->> 'timeScale' = 'calendar' THEN 1 ELSE 1440 END;

  SELECT COALESCE(array_agg(node ->> 'id'), ARRAY[]::text[])
    INTO known
  FROM jsonb_array_elements(tree) AS node;

  IF cardinality(known) = 0 AND jsonb_array_length(items) > 0 THEN
    root_id := 'root';
    section_id := 'section-migrated';
    tree := jsonb_build_array(
      jsonb_build_object('id', root_id, 'label', COALESCE(NULLIF(btrim(title), ''), 'Untitled'), 'parentId', NULL, 'collapsed', false),
      jsonb_build_object('id', section_id, 'label', 'Section 1', 'parentId', root_id, 'collapsed', false)
    );
    known := ARRAY[root_id, section_id];
  ELSE
    SELECT node ->> 'id' INTO root_id
    FROM jsonb_array_elements(tree) AS node
    WHERE node -> 'parentId' = 'null'::jsonb OR node ->> 'parentId' IS NULL
    LIMIT 1;
    SELECT node ->> 'id' INTO section_id
    FROM jsonb_array_elements(tree) AS node
    WHERE node ->> 'parentId' = root_id
    LIMIT 1;
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(items)
  LOOP
    item_id := item ->> 'id';
    IF item_id IS NULL OR item_id = '' THEN
      CONTINUE;
    END IF;
    start_u := GREATEST(0, COALESCE((item ->> 'start')::integer, 0));
    end_u := GREATEST(start_u + 1, COALESCE((item ->> 'end')::integer, start_u + 1));
    schedule := schedule || jsonb_build_object(
      item_id,
      jsonb_build_object(
        'lane', GREATEST(0, COALESCE((item ->> 'lane')::integer, 0)),
        'start', start_u * scale,
        'end', end_u * scale
      )
    );
    IF NOT (item_id = ANY (known)) AND section_id IS NOT NULL THEN
      tree := tree || jsonb_build_array(jsonb_build_object(
        'id', item_id,
        'label', COALESCE(item ->> 'name', ''),
        'parentId', section_id,
        'collapsed', false
      ));
      known := known || item_id;
    END IF;
  END LOOP;

  RETURN jsonb_strip_nulls(jsonb_build_object(
    'schemaVersion', 1,
    'tree', tree,
    'layout', mind -> 'layout',
    'timeScale', 'calendar',
    'timeGrain', COALESCE(proc -> 'timeGrain', '"day"'::jsonb),
    'flowchartView', COALESCE(proc -> 'viewMode', '"schedule"'::jsonb),
    'originDate', CASE WHEN jsonb_typeof(proc -> 'originDate') = 'string' THEN proc -> 'originDate' ELSE NULL END,
    'schedule', schedule,
    'links', links
  ));
END;
$$;

INSERT INTO workmap.mind_maps (
  workspace_id,
  folder_id,
  name,
  created_by,
  doc_id,
  map_kind,
  mind_map_document,
  process_map_document
)
SELECT
  d.workspace_id,
  NULL,
  COALESCE(NULLIF(btrim(d.title), ''), 'Untitled map'),
  d.created_by_user_id,
  'draft-' || d.id::text,
  'mind',
  workmap.merge_map_documents(d.mind_map_document, d.process_map_document, d.title),
  '{}'::jsonb
FROM public.workspace_project_maps d
WHERE NOT EXISTS (
  SELECT 1 FROM workmap.mind_maps m WHERE m.doc_id = 'draft-' || d.id::text
);

UPDATE workmap.mind_maps
SET mind_map_document = workmap.merge_map_documents(mind_map_document, process_map_document, name);

ALTER TABLE workmap.mind_maps DROP COLUMN process_map_document;

DROP FUNCTION workmap.merge_map_documents(jsonb, jsonb, text);

COMMENT ON COLUMN workmap.mind_maps.mind_map_document IS
  'One work map file: tree (parent/child), schedule (minutes from originDate), and links (predecessor/successor).';

COMMENT ON COLUMN workmap.mind_maps.map_kind IS
  'Canvas last opened: mind or flowchart. Both relationships live in mind_map_document.';

DROP TABLE IF EXISTS public.workspace_project_maps;
DROP TYPE IF EXISTS public.workspace_project_map_status;
