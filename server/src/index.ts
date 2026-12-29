import { loadEnv } from './utils/env.js';
loadEnv();
import { createApp } from './app.js';

const port = Number(process.env.PORT || 5000);
const app = createApp();
app.listen(port, () => {
  console.log(`ProdGuide API running on http://localhost:${port}`);
});
