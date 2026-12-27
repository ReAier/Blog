import '../styles/editor.css';

export function MetadataHeading({ title, section = 'Frontmatter' }: { title: string; section?: string }) {
  return (
    <summary className="panel-heading">
      <span aria-hidden="true">01</span>
      <div><p lang="en">{section}</p><h1>{title}</h1></div>
      <span className="metadata-toggle" aria-hidden="true">
        <span className="collapse-label">收起</span>
        <span className="expand-label">展开</span>
        <svg viewBox="0 0 16 16"><path d="m3 6 5 5 5-5" /></svg>
      </span>
    </summary>
  );
}
