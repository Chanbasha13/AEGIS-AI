import {defineConfig} from '@playwright/test'
export default defineConfig({
  testDir: './tests', workers: 1, retries: 0, timeout: 65000,
  use: {baseURL:'http://127.0.0.1:8041', channel:'chrome', viewport:{width:1440,height:960}, reducedMotion:'reduce'},
  webServer:{
    env:{AEGIS_DEMO_PASSWORD:'',HINDSIGHT_API_KEY:'',GROQ_API_KEY:'',PYTHON_DOTENV_DISABLED:'1'},
    command:'cd .. && AEGIS_CLOUD=false AEGIS_ORG=browser-tests AEGIS_ENV=sandbox AEGIS_DB=.runtime/browser-tests.db .venv/bin/python -m uvicorn aegis.main:app --app-dir backend --host 127.0.0.1 --port 8041',
    url:'http://127.0.0.1:8041/api/health',reuseExistingServer:false
  }
})
