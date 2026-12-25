import { injectPill } from './pill';

injectPill();

// claude.ai changes pages without a reload and can remove the button, so put it back
setInterval(injectPill, 2000);
