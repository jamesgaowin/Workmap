-- PostgREST expose list sometimes resets to public/graphql_public only
-- (same class of wipe as Portalflow). Hub product-ops needs `crm`; app needs `workmap`.
ALTER ROLE authenticator SET pgrst.db_schemas = 'public, graphql_public, workmap, crm';
NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
