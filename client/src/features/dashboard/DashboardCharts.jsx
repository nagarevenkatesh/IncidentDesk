function shortDate(value) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
}

export function TrendChart({ trends }) {
  const points = trends?.created ?? [];
  const completed = trends?.resolved ?? [];
  const values = [...points.map((item) => item.count), ...completed.map((item) => item.count)];
  const max = Math.max(1, ...values);
  const pathFor = (series) => series.map((point, index) => `${index === 0 ? 'M' : 'L'} ${(series.length === 1 ? 300 : index / (series.length - 1) * 560 + 20).toFixed(1)} ${(170 - point.count / max * 145).toFixed(1)}`).join(' ');
  if (!values.some(Boolean)) return <div className="chart-empty">No incident activity in this date range.</div>;
  const labelIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  return <div className="trend-chart"><svg viewBox="0 0 600 205" role="img" aria-label="Daily incident creation and resolution trends"><title>Incidents reported and resolved by UTC date</title>{[25, 73, 121, 169].map((y) => <line key={y} x1="20" x2="580" y1={y} y2={y} className="chart-grid-line" />)}<path d={pathFor(points)} className="chart-line chart-line-created" />{points.map((point, index) => <circle key={`created-${point.date}`} cx={points.length === 1 ? 300 : index / (points.length - 1) * 560 + 20} cy={170 - point.count / max * 145} r="2.8" className="chart-point-created"><title>{`${shortDate(point.date)}: ${point.count} created`}</title></circle>)}<path d={pathFor(completed)} className="chart-line chart-line-resolved" />{completed.map((point, index) => <circle key={`resolved-${point.date}`} cx={completed.length === 1 ? 300 : index / (completed.length - 1) * 560 + 20} cy={170 - point.count / max * 145} r="2.8" className="chart-point-resolved"><title>{`${shortDate(point.date)}: ${point.count} resolved`}</title></circle>)}{labelIndexes.map((index) => points[index] && <text key={points[index].date} x={points.length === 1 ? 300 : index / (points.length - 1) * 560 + 20} y="196" textAnchor="middle" className="chart-axis-label">{shortDate(points[index].date)}</text>)}</svg><div className="chart-legend"><span><i className="legend-created" /> Created <strong>{points.reduce((sum, point) => sum + point.count, 0)}</strong></span><span><i className="legend-resolved" /> Resolved <strong>{completed.reduce((sum, point) => sum + point.count, 0)}</strong></span></div><p className="sr-only">{points.length} UTC daily buckets. {points.reduce((sum, point) => sum + point.count, 0)} incidents created and {completed.reduce((sum, point) => sum + point.count, 0)} resolved.</p></div>;
}

export function DistributionChart({ title, items, palette = 'teal' }) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  if (!total) return <div className="chart-empty">No incident data for this view.</div>;
  return <div className="distribution-chart">{items.map((item, index) => <div className="distribution-row" key={item.key}><div className="distribution-label"><span>{item.key.replaceAll('_', ' ')}</span><strong>{item.count}</strong></div><div className="distribution-track" role="img" aria-label={`${title}: ${item.key.replaceAll('_', ' ')}, ${item.count} of ${total}`}><span className={`distribution-fill ${palette}-${index % 5}`} style={{ width: `${Math.max(item.count ? 2 : 0, item.count / total * 100)}%` }} /></div><small>{Math.round(item.count / total * 100)}%</small></div>)}</div>;
}

export function WorkloadChart({ technicians }) {
  if (!technicians?.length) return <div className="chart-empty">No technicians are available for workload reporting.</div>;
  const max = Math.max(1, ...technicians.map((item) => item.active));
  return <div className="workload-list">{technicians.map((person) => <div className="workload-row" key={person.id}><span className="workload-avatar">{person.name.slice(0, 1).toUpperCase()}</span><span className="workload-person"><strong>{person.name}</strong><small>{person.isActive ? `${person.active} active · ${person.awaitingWork} waiting · ${person.inProgress} in progress` : 'Inactive account'}</small></span><span className="workload-meter" role="img" aria-label={`${person.name}: ${person.active} active assigned incidents`}><i style={{ width: `${person.active ? Math.max(5, person.active / max * 100) : 0}%` }} /></span><b>{person.active}</b></div>)}</div>;
}
