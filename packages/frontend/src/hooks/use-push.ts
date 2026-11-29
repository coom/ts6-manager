import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { pushApi } from '../api/push.api';

export function usePushSettings(enabled = true) {
  return useQuery({ queryKey: ['push', 'settings'], queryFn: pushApi.getSettings, enabled });
}

export function useUpdatePushSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: pushApi.putSettings,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['push', 'settings'] }),
  });
}

export function usePushDevices() {
  return useQuery({ queryKey: ['push', 'devices'], queryFn: pushApi.listDevices });
}

export function useDeletePushDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: pushApi.deleteDevice,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['push', 'devices'] }),
  });
}

export function useSendPushTest() {
  return useMutation({ mutationFn: pushApi.sendTest });
}
