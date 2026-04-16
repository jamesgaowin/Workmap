import { Link } from 'react-router-dom';

type Props = {
  title: string;
  description: string;
};

/** English-only UI; used until Tasks / Statistics reach feature parity with PC 4.0. */
export function WorkspacePlaceholderPage({ title, description }: Props) {
  return (
    <div className="pc40-placeholder-page">
      <h1 className="pc40-placeholder-page__title">{title}</h1>
      <p className="pc40-placeholder-page__desc">{description}</p>
      <Link to="/app/projects" className="pc40-placeholder-page__link">
        Back to Projects
      </Link>
    </div>
  );
}
