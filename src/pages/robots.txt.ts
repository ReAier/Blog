import { SITE } from '../config';
import { robotsText } from '../lib/robots';

export function GET() {
  return new Response(robotsText(SITE.url), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
