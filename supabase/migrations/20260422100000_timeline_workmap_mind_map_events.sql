-- Append workspace timeline rows when Canvas mind maps (workmap.mind_maps) are created or renamed.

CREATE OR REPLACE FUNCTION public.trg_timeline_after_workmap_mind_map_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, workmap
AS $$
BEGIN
  PERFORM public.internal_append_timeline(
    NEW.workspace_id,
    NULL,
    NULL,
    NEW.created_by,
    'workmap.mind_map.created',
    'Mind map created: ' || left(coalesce(NEW.name, ''), 200),
    jsonb_build_object(
      'mind_map_id', NEW.id,
      'mind_map_name', NEW.name
    )
  );
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.trg_timeline_after_workmap_mind_map_insert() IS
  'Appends workmap.mind_map.created with mind_map_id / mind_map_name in detail for Timeline deep links.';

DROP TRIGGER IF EXISTS trg_timeline_workmap_mind_map_insert ON workmap.mind_maps;
CREATE TRIGGER trg_timeline_workmap_mind_map_insert
  AFTER INSERT ON workmap.mind_maps
  FOR EACH ROW EXECUTE FUNCTION public.trg_timeline_after_workmap_mind_map_insert();

CREATE OR REPLACE FUNCTION public.trg_timeline_after_workmap_mind_map_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, workmap
AS $$
DECLARE
  actor uuid := coalesce(auth.uid(), NEW.created_by);
BEGIN
  IF NEW.name IS DISTINCT FROM OLD.name THEN
    PERFORM public.internal_append_timeline(
      NEW.workspace_id,
      NULL,
      NULL,
      actor,
      'workmap.mind_map.renamed',
      'Mind map renamed to: ' || left(coalesce(NEW.name, ''), 200),
      jsonb_build_object(
        'mind_map_id', NEW.id,
        'mind_map_name', NEW.name,
        'prior_name', OLD.name
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.trg_timeline_after_workmap_mind_map_update() IS
  'Appends workmap.mind_map.renamed when mind_maps.name changes.';

DROP TRIGGER IF EXISTS trg_timeline_workmap_mind_map_update ON workmap.mind_maps;
CREATE TRIGGER trg_timeline_workmap_mind_map_update
  AFTER UPDATE ON workmap.mind_maps
  FOR EACH ROW EXECUTE FUNCTION public.trg_timeline_after_workmap_mind_map_update();
