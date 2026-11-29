import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { BellRing, Trash2 } from 'lucide-react';
import { useAuthStore } from '@/stores/auth.store';
import {
  useDeletePushDevice,
  usePushDevices,
  usePushSettings,
  useSendPushTest,
  useUpdatePushSettings,
} from '@/hooks/use-push';
import { PageLoader } from '@/components/shared/LoadingSpinner';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function MobilePushTab() {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  return (
    <div className="max-w-2xl space-y-4">
      {isAdmin && <FirebaseCard />}
      <DevicesCard />
    </div>
  );
}

function FirebaseCard() {
  const { t } = useTranslation();
  const { data: settings, isLoading } = usePushSettings();
  const update = useUpdatePushSettings();
  const [enabled, setEnabled] = useState(false);
  const [json, setJson] = useState('');

  const [seeded, setSeeded] = useState<typeof settings>(undefined);
  if (settings && settings !== seeded) {
    setSeeded(settings);
    setEnabled(settings.enabled);
  }

  const save = () => {
    const body: { enabled: boolean; serviceAccountJson?: string } = { enabled };
    if (json.trim()) body.serviceAccountJson = json.trim();
    update.mutate(body, {
      onSuccess: () => {
        setJson('');
        toast.success(t('push.toastSaved'));
      },
      onError: (err: any) => toast.error(err.response?.data?.error || t('push.toastSaveFailed')),
    });
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    file.text().then(setJson, () => toast.error(t('push.toastFileFailed')));
  };

  if (isLoading || !settings) return <PageLoader />;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm flex items-center gap-2">
          {t('push.firebaseTitle')}
          <Badge variant={settings.configured ? 'default' : 'secondary'}>
            {settings.configured ? t('push.configured') : t('push.notConfigured')}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="text-[11px] text-muted-foreground space-y-1">
          <p className="font-medium">{t('push.helpTitle')}</p>
          <ol className="list-decimal pl-4 space-y-0.5">
            <li>{t('push.helpStep1')}</li>
            <li>{t('push.helpStep2')}</li>
            <li>{t('push.helpStep3')}</li>
          </ol>
        </div>

        {settings.projectId && (
          <p className="text-xs">
            {t('push.projectId')}: <span className="font-mono">{settings.projectId}</span>
          </p>
        )}

        <div className="flex items-center gap-2">
          <Switch checked={enabled} onCheckedChange={setEnabled} />
          <Label className="text-xs">{t('push.enable')}</Label>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{t('push.serviceAccount')}</Label>
          <Textarea
            className="font-mono text-xs min-h-[120px]"
            placeholder={t('push.serviceAccountPlaceholder')}
            value={json}
            onChange={(e) => setJson(e.target.value)}
            spellCheck={false}
            autoComplete="off"
          />
          <input
            type="file"
            accept=".json,application/json"
            aria-label={t('push.chooseFile')}
            className="block text-xs"
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        <Button size="sm" onClick={save} disabled={update.isPending}>
          {update.isPending ? t('push.saving') : t('push.save')}
        </Button>
      </CardContent>
    </Card>
  );
}

function DevicesCard() {
  const { t } = useTranslation();
  const { data: devices, isLoading } = usePushDevices();
  const remove = useDeletePushDevice();
  const test = useSendPushTest();
  const [revokeId, setRevokeId] = useState<number | null>(null);

  const sendTest = () =>
    test.mutate(undefined, {
      onSuccess: (res) => toast.success(t('push.toastTestSent', { count: res.sent })),
      onError: (err: any) => toast.error(err.response?.data?.error || t('push.toastTestFailed')),
    });

  const confirmRevoke = () => {
    if (revokeId === null) return;
    remove.mutate(revokeId, {
      onSuccess: () => {
        setRevokeId(null);
        toast.success(t('push.toastRevoked'));
      },
      onError: (err: any) => toast.error(err.response?.data?.error || t('push.toastRevokeFailed')),
    });
  };

  if (isLoading || !devices) return <PageLoader />;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{t('push.devicesTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {devices.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('push.noDevices')}</p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-1 pr-2 font-medium">{t('push.colLabel')}</th>
                <th className="py-1 pr-2 font-medium">{t('push.colPlatform')}</th>
                <th className="py-1 pr-2 font-medium">{t('push.colLastSeen')}</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id} className="border-t">
                  <td className="py-1.5 pr-2">{d.label || '-'}</td>
                  <td className="py-1.5 pr-2">{d.platform}</td>
                  <td className="py-1.5 pr-2">
                    {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : '-'}
                  </td>
                  <td className="py-1.5 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setRevokeId(d.id)}>
                      <Trash2 className="h-3.5 w-3.5 mr-1" /> {t('push.revoke')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <Button size="sm" variant="outline" onClick={sendTest} disabled={test.isPending}>
          <BellRing className="h-3.5 w-3.5 mr-1" /> {t('push.sendTest')}
        </Button>
      </CardContent>

      <ConfirmDialog
        open={revokeId !== null}
        onOpenChange={(o) => !o && setRevokeId(null)}
        title={t('push.revokeConfirmTitle')}
        description={t('push.revokeConfirmDescription')}
        confirmLabel={t('push.revoke')}
        destructive
        onConfirm={confirmRevoke}
        loading={remove.isPending}
      />
    </Card>
  );
}
