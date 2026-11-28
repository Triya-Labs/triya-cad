// The help pages' entry (M10-04): `help/index.html`, a page of its own in the build.
import { createRoot } from 'react-dom/client';
import { HelpApp } from './HelpApp';
import './help.css';

createRoot(document.getElementById('root')!).render(<HelpApp />);
