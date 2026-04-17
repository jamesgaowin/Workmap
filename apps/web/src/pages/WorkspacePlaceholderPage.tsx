import { Link } from 'react-router-dom';

type Props = {
  title: string;
  description: string;
};

/** English-only UI; used until Tasks / Statistics reach feature parity with desktop web shell. */
export function WorkspacePlaceholderPage({ title, description }: Props) {
  return (
    <div className="aimlink-web-placeholder-page">
      <h1 className="aimlink-web-placeholder-page__title">{title}</h1>
      <p className="aimlink-web-placeholder-page__desc">{description}</p>
      <Link to="/app/projects" className="aimlink-web-placeholder-page__link">
        Back to Projects
      </Link>
    </div>
  );
}
