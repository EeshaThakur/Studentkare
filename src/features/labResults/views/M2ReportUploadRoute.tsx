import React, { useEffect, useState } from 'react';
import { useOnline } from '@/design-system';
import { useT } from '@/i18n';
import { navigate } from '@/lib/utils/workflowRouting';
import { STUDENT_NAV_ROUTES } from '@/features/phoneKit/studentNavRoutes';
import { ReportUploadViewModel } from '../viewmodel/ReportUploadViewModel';
import { M2ReportUploadView } from './M2ReportUploadView';
import { pickReportFile } from './pickReportFile.web';
import { useAsyncOwner } from '@/core/session/useAsyncOwner';

/**
 * Mobile 2.0 Add a lab report on the web: /health/report-upload for a
 * signed-in student. A photo or a PDF comes from the browser's file picker (on
 * a phone the camera is offered for a photo); the server checks and scans it.
 */
export function M2ReportUploadRoute({ wide = false }: { wide?: boolean } = {}): React.ReactElement {
  const t = useT();
  const [vm] = useState(() => new ReportUploadViewModel(t('m2v.up.documentTitle')));
  const online = useOnline();
  const captureOwner = useAsyncOwner();
  useEffect(() => () => vm.dispose(), [vm]);
  const pick = (kind: 'photo' | 'pdf') => () => {
    const current = captureOwner();
    if (!current() || !online) return;
    void pickReportFile(kind).then((file) => { if (file && current()) void vm.upload(file); });
  };
  return (
    <M2ReportUploadView
      vm={vm}
      sources={{ photo: pick('photo'), pdf: pick('pdf') }}
      online={online}
      wide={wide}
      links={{ back: () => navigate(STUDENT_NAV_ROUTES.health), trends: () => navigate('health/trends') }}
    />
  );
}
