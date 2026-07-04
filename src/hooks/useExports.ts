import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiExport, CreateExportInput, createExport, listExports } from '@/api/exportsApi';

export const useExports = (enabled = true) =>
  useQuery({ queryKey: ['exports'], queryFn: listExports, refetchInterval: 5000, enabled });

export const useCreateExport = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateExportInput) => createExport(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['exports'] }),
  });
};

export type { ApiExport };
