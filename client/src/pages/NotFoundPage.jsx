import { ArrowLeft, SearchX } from 'lucide-react';
import { Button } from '../components/Button.jsx';

export function NotFoundPage() {
  return <section className="not-found section-wrap"><span className="not-found-icon"><SearchX size={25} /></span><span className="section-kicker">ERROR 404</span><h1>This page isn’t<br />on the incident path.</h1><p>The address may have changed, or the page may not exist yet.</p><Button to="/"><ArrowLeft size={16} /> Return to overview</Button></section>;
}
