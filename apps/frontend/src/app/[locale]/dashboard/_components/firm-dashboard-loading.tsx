import { Loading } from '../../admin/_ui';

/** Forma panoului firmei cat se incarca. In fisierul ei, fiindca panoul (firm-dashboard.tsx) vine separat: vezi page.tsx. */
export function FirmDashboardLoading() {
  return (
    <div className="adm-col">
      <Loading rows={3} />
      <div className="adm-columns">
        <Loading rows={5} />
        <Loading rows={5} />
      </div>
    </div>
  );
}
