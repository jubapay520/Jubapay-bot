// Roda uma coleta completa agora, pelo terminal: npm run coletar
import { runCollection } from '../src/pipeline.js';
import { seedIgnoredPages } from '../src/config.js';

seedIgnoredPages();
const r = await runCollection('manual');
console.log(JSON.stringify(r, null, 2));
process.exit(r.status === 'erro' ? 1 : 0);
