-- Keep existing product schemas exposed after adding crm.
ALTER ROLE authenticator SET pgrst.db_schemas = 'public, graphql_public, workmap, crm';
NOTIFY pgrst, 'reload config';
