export default function WorkspaceSkeleton() {
  return <div className="workspace-loading" role="status" aria-label="Loading page">
    <div className="workspace-loading-title" />
    <div className="workspace-loading-toolbar"><span/><span/><span/></div>
    <div className="workspace-loading-table">{Array.from({length:6},(_,i)=><div key={i}><span/><span/><span/></div>)}</div>
    <span className="sr-only">Loading page…</span>
  </div>;
}
