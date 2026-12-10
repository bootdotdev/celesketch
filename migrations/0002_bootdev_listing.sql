-- The Discover listing has to match the bundled map in src/shared/bootdevDemo.ts.
UPDATE projects
SET description = NULL, components = 28, connections = 26, revision = 2,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id = 'bootdev';
