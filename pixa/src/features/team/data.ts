import { useRpcMutation, useRpcQuery } from '@/backend';
import type { CatalogPermission, PermissionInput, Role } from './model';

/*
 * What «الفريق والأدوار» reads and runs (contracts M0). The role commands
 * make `list_roles` stale (INVALIDATES); `update_role` the session too, as
 * the members in the role see new permissions.
 */

/** `api.list_roles`: the built-in roles, then the shop's own by name. The owner's role is not one of them. */
export function useRoles() {
  return useRpcQuery<{ roles: Role[] }>('list_roles', {});
}

/** `api.get_permission_catalog`, for `roles.manage`. It changes only with a release. */
export function usePermissionCatalog(enabled: boolean) {
  return useRpcQuery<{ permissions: CatalogPermission[] }>('get_permission_catalog', {}, { enabled, staleTime: Infinity });
}

export type CreateRoleInput = { name: string; permissions: PermissionInput[] };
export type UpdateRoleInput = { role_id: string; version: number; name: string; permissions: PermissionInput[] };

export function useCreateRole() {
  return useRpcMutation<{ role_id: string }, CreateRoleInput>('create_role');
}

export function useUpdateRole() {
  return useRpcMutation<{ role_id: string; version: number; affected_members: number }, UpdateRoleInput>('update_role');
}

export function useDeleteRole() {
  return useRpcMutation<{ deleted: true }, { role_id: string }>('delete_role');
}
