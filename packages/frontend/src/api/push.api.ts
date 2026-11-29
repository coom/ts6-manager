import api from './client';

export interface PushSettings {
  enabled: boolean;
  configured: boolean;
  projectId: string | null;
}

export interface PushDevice {
  id: number;
  label: string | null;
  platform: string;
  mutedServerIds: number[];
  createdAt: string;
  lastSeenAt: string | null;
}

export const pushApi = {
  getSettings: (): Promise<PushSettings> => api.get('/push/settings').then((r) => r.data),
  putSettings: (data: { enabled?: boolean; serviceAccountJson?: string }): Promise<PushSettings> =>
    api.put('/push/settings', data).then((r) => r.data),
  listDevices: (): Promise<PushDevice[]> => api.get('/push/devices').then((r) => r.data),
  deleteDevice: (id: number): Promise<{ success: boolean }> =>
    api.delete(`/push/devices/${id}`).then((r) => r.data),
  sendTest: (): Promise<{ sent: number }> => api.post('/push/test').then((r) => r.data),
};
