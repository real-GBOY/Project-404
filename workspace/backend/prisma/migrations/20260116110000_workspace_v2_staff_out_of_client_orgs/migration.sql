-- Workspace v2: AURIC staff work only from the AURIC organization.
--
-- In v1, staff were added as members of every client organization they worked with, and the v2 role retirement
-- turned their old roles there (project_manager, …) into `team_member` inside the client's tenant. That grants
-- more than v2 intends: tenant isolation would let them read every project of that company, not only the ones
-- they are assigned to. In v2, staff reach client projects through the admin / assigned-staff policies alone.
--
-- This removes, for every client company, the roles and memberships of people who are members of the internal
-- AURIC organization. Project assignments (workspace_project_members) are untouched. Client users are untouched.

WITH staff AS (
  SELECT DISTINCT m.user_id
    FROM organization_members m
    JOIN organizations o ON o.id = m.organization_id
   WHERE o.settings ->> 'workspaceKind' = 'internal'
)
DELETE FROM user_roles ur
 USING workspace_companies c
 WHERE ur.organization_id = c.client_organization_id
   AND ur.user_id IN (SELECT user_id FROM staff);

WITH staff AS (
  SELECT DISTINCT m.user_id
    FROM organization_members m
    JOIN organizations o ON o.id = m.organization_id
   WHERE o.settings ->> 'workspaceKind' = 'internal'
)
DELETE FROM organization_members om
 USING workspace_companies c
 WHERE om.organization_id = c.client_organization_id
   AND om.user_id IN (SELECT user_id FROM staff);
