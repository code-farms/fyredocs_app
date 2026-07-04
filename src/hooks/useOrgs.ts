import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  ApiMember,
  ApiOrg,
  OrgRole,
  addMember,
  createOrg,
  listMembers,
  listOrgs,
  removeMember,
  updateMemberRole,
} from '@/api/orgsApi';

export const useOrgs = (enabled = true) => useQuery({ queryKey: ['orgs'], queryFn: listOrgs, enabled });

export const useMembers = (orgId: string) =>
  useQuery({ queryKey: ['members', orgId], queryFn: () => listMembers(orgId), enabled: !!orgId });

export const useOrgMutations = (orgId?: string) => {
  const qc = useQueryClient();
  return {
    create: useMutation({
      mutationFn: (name: string) => createOrg(name),
      onSuccess: () => qc.invalidateQueries({ queryKey: ['orgs'] }),
    }),
    addMember: useMutation({
      mutationFn: ({ userId, role }: { userId: string; role: OrgRole }) => addMember(orgId!, userId, role),
      onSuccess: () => qc.invalidateQueries({ queryKey: ['members', orgId] }),
    }),
    updateRole: useMutation({
      mutationFn: ({ userId, role }: { userId: string; role: OrgRole }) => updateMemberRole(orgId!, userId, role),
      onSuccess: () => qc.invalidateQueries({ queryKey: ['members', orgId] }),
    }),
    removeMember: useMutation({
      mutationFn: (userId: string) => removeMember(orgId!, userId),
      onSuccess: () => qc.invalidateQueries({ queryKey: ['members', orgId] }),
    }),
  };
};

export type { ApiOrg, ApiMember, OrgRole };
